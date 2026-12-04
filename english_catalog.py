"""Local English textbook drafts and teacher-reviewed releases.

No textbook parsing, filesystem discovery or remote calls on the request path.
Except for initialize(), callers own authentication and the SQLite transaction.
"""
import hashlib
import json
import logging
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent / "english_data"
MEDIA = DATA / "media"
ID = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}")
NAME = re.compile(r"[0-9a-f]{64}\.(png|jpg|webp|mp3|wav|ogg)")
MEDIA_LIMIT = 8 * 1024 * 1024
SYMBOL = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27bf\u231a]\ufe0f?")
SCHEMA = """
CREATE TABLE IF NOT EXISTS english_books(
    id TEXT PRIMARY KEY, draft TEXT NOT NULL, revision TEXT NOT NULL, summary TEXT NOT NULL,
    seed TEXT, live TEXT, live_revision TEXT, live_summary TEXT
);
CREATE TABLE IF NOT EXISTS english_releases(
    sequence INTEGER PRIMARY KEY, book TEXT NOT NULL REFERENCES english_books(id),
    revision TEXT NOT NULL, reviewer TEXT NOT NULL, stamp TEXT DEFAULT CURRENT_TIMESTAMP,
    action TEXT NOT NULL, snapshot TEXT
);
"""


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True, allow_nan=False)


def _require(condition, label):
    if not condition:
        raise ValueError(f"教材字段 {label} 缺失、重复或格式不正确")


def _text(value, field, maximum=400):
    _require(isinstance(value, str) and 0 < len(value.strip()) <= maximum
             and not re.search(r"[<>\x00-\x1f\ud800-\udfff]", value), field)


def _fields(obj, required, optional=""):
    _require(isinstance(obj, dict), required)
    missing = set(required.split()).difference(obj)
    unknown = set(obj).difference((required + " " + optional).split())
    _require(not missing and not unknown, ", ".join(sorted(missing | unknown)))


def _array(values, label, low, high):
    _require(isinstance(values, list) and low <= len(values) <= high, label)
    return values


def _integer(n, label, maximum):
    _require(type(n) is int and 1 <= n <= maximum, label)


def _identifier(value, seen):
    _require(isinstance(value, str) and ID.fullmatch(value) and value not in seen, "id")
    seen.add(value)


def _attachments(book):
    if 'cover' in book:
        yield 'cover', book['cover']
    for unit in book['units']:
        for item in unit['items']:
            for target in [item, *item.get('lines', [])]:
                for field in ('audio', 'image'):
                    if field in target:
                        yield field, target[field]


def media_name(path):
    """Content-address resources so changing a picture/recording requires review."""
    _require(path.is_file() and 12 <= path.stat().st_size <= MEDIA_LIMIT, '资源大小')
    with path.open('rb') as src:
        data = src.read(MEDIA_LIMIT + 1)
    _require(12 <= len(data) <= MEDIA_LIMIT, '资源大小')
    head = data[:12]
    suffix = path.suffix.lower().replace('.jpeg', '.jpg')
    valid = {
        ".png": head.startswith(b"\x89PNG\r\n\x1a\n"),
        ".jpg": head.startswith(b"\xff\xd8\xff"),
        ".webp": head.startswith(b"RIFF") and head[8:] == b"WEBP",
        ".wav": head.startswith(b"RIFF") and head[8:] == b"WAVE",
        ".ogg": head.startswith(b"OggS"),
        ".mp3": head.startswith(b"ID3") or (head[0] == 255 and head[1] & 0xe0 == 0xe0),
    }
    _require(valid.get(suffix), '资源类型')
    return hashlib.sha256(data).hexdigest() + suffix


def _resource(book_id, filename):
    if not ID.fullmatch(book_id) or not NAME.fullmatch(filename):
        return None
    path = MEDIA / book_id / filename
    try:
        if path.resolve() == path and media_name(path) == filename:
            return path
    except (OSError, ValueError, RuntimeError):
        pass
    return None


def _check_item(item, pages, ids):
    _fields(item, "id kind lesson page en zh zhSource",
            "ipa example examplePage audio image symbol aliases lines questions confidence grammar")
    _identifier(item["id"], ids)
    _integer(item["page"], "page", pages)
    _require(item["kind"] in ("word", "phrase", "sentence", "text"), "kind")
    _require(item["zhSource"] in ("教材", "AI译注", "人工译注"), "zhSource")
    for field in ("lesson", "en", "zh", "ipa", "example", "grammar"):
        if field in item:
            _text(item[field], field)
    _require(bool(re.search("[a-zA-Z]", item["en"])), "en")
    if "symbol" in item:
        _require(isinstance(item["symbol"], str) and SYMBOL.fullmatch(item["symbol"]), "symbol")
    if "example" in item or "examplePage" in item:
        _text(item.get("example"), "example")
        _integer(item.get("examplePage"), "examplePage", pages)
    conf = item.get("confidence")
    _require(conf is None or type(conf) in (float, int) and 0 <= conf <= 1, "confidence")
    for alt in _array(item.get("aliases", []), "aliases", 0, 20):
        _text(alt, "aliases")
    if item["kind"] != "text":
        _require("lines" not in item and "questions" not in item, "kind")
        return
    previous = ""
    for line in _array(item.get("lines"), "lines", 1, 120):
        _fields(line, "en", "zh audio page reply speaker")
        if "speaker" in line:
            _text(line["speaker"], "speaker", 32)
        _text(line["en"], "line")
        _require(type(line.get("reply",False)) is bool and
                 (not line.get("reply") or previous.endswith("?")), "reply")
        previous = line["en"]
        if "zh" in line:
            _text(line["zh"], "zh")
        if "page" in line:
            _integer(line["page"], "page", pages)
    for q in _array(item.get("questions", []), "questions", 0, 12):
        _fields(q, "en answer options")
        _text(q["en"], "question")
        for option in _array(q["options"], "options", 2, 6):
            _text(option, "option")
        _require(len(q['options']) == len(set(q['options'])) and q['answer'] in q['options'], "answer")


def validate(book, *, check_files=False):
    """Validate untrusted structured drafts, including every nested field."""
    _fields(book, "id title edition volume publisher grade pages source method units",
            "cover sourceHash")
    _identifier(book["id"], set())
    for field in ("title", "edition", "volume", "publisher", "source"):
        _text(book[field], field, 160)
    source = book['source']
    _require(not source.startswith("/") and ":" not in source and "\\" not in source
             and ".." not in source.split("/"), "source")
    _require(book['method'] in ('OCR', '文本层', '手工'), "method")
    if "sourceHash" in book:
        _require(isinstance(book['sourceHash'], str) and re.fullmatch('[0-9a-f]{64}', book['sourceHash']), 'sourceHash')
    _integer(book["pages"], "pages", 5000)
    _integer(book["grade"], "grade", 12)
    units, ids = set(), set()
    for unit in _array(book["units"], "units", 1, 100):
        _fields(unit, "id title items")
        _identifier(unit["id"], units)
        _text(unit["title"], "unit.title", 140)
        content = set()
        for item in _array(unit["items"], "items", 1, 500):
            _check_item(item, book['pages'], ids)
            key = (item['kind'], item['en'].strip().casefold(), item['zh'].strip())
            _require(key not in content, "同单元知识点")
            content.add(key)
    _require(len(ids) <= 3000, "items")
    prefix = f"/api/english/media/{book['id']}/"
    checked = set()
    for field, url in _attachments(book):
        _require(isinstance(url, str) and url.startswith(prefix), field)
        filename = url[len(prefix):]
        _require(NAME.fullmatch(filename) and (field == 'audio') ==
                 filename.endswith(('.mp3', '.wav', '.ogg')), field)
        if check_files and url not in checked:
            _require(_resource(book['id'], filename), filename)
            checked.add(url)
    return {**{k: v for k, v in book.items() if k != 'units'},
            'unitsCount': len(units), 'itemsCount': len(ids)}


def initialize(db):
    db.executescript(SCHEMA)
    with db:
        db.execute("BEGIN IMMEDIATE")
        for path in sorted(DATA.glob("*.json")):
            row = db.execute("SELECT revision, seed FROM english_books WHERE id=?", (path.stem,)).fetchone()
            # Never overwrite local edits or publish on startup.
            if row and row[0] != row[1]:
                continue
            try:
                _require(path.stat().st_size <= 6_000_000, "seed size")
                book = json.loads(path.read_text("utf-8"))
                _require(isinstance(book, dict) and book.get('id') == path.stem, "seed")
                rev = save(db, book, row[0] if row else None)
            except (OSError, ValueError, RecursionError) as exc:
                logging.warning("Skipping invalid English textbook %s (%s)", path.name, ascii(str(exc))[:160])
                continue
            if not row or row[1] != rev:
                db.execute("UPDATE english_books SET seed=? WHERE id=?", (rev, path.stem))


def save(db, book, revision=None):
    summary = _json(validate(book))
    payload = _json(book)
    _require(len(payload.encode()) <= 2_000_000, "教材大小")
    rev = hashlib.sha256(payload.encode()).hexdigest()
    args = (payload, rev, summary, book["id"])
    if revision is None:
        changed = db.execute("INSERT OR IGNORE INTO english_books(draft,revision,summary,id) VALUES(?,?,?,?)", args)
    else:
        changed = db.execute("""UPDATE english_books SET draft=?,revision=?,summary=?
                                WHERE id=? AND revision=? AND revision!=?""", (*args, revision, rev))
    if not changed.rowcount and not db.execute(
            "SELECT 1 FROM english_books WHERE id=? AND revision=?", (book['id'], rev)).fetchone():
        raise ValueError("教材已更新，请重新打开核对")
    return rev


def drafts(db):
    return [{**json.loads(summary), 'revision': rev, 'live': bool(live), 'published': rev == live}
            for summary, rev, live in db.execute("SELECT summary,revision,live_revision FROM english_books ORDER BY id")]


def draft(db, book_id):
    row = db.execute("SELECT revision,draft FROM english_books WHERE id=?", (book_id,)).fetchone()
    if not row:
        raise ValueError("教材不存在")
    return {"revision": row[0], "book": json.loads(row[1])}


def _release(db, book_id, revision, reviewer, publishing):
    _text(reviewer, "reviewer")
    if not db.in_transaction:
        db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT revision,live_revision,draft FROM english_books WHERE id=?", (book_id,)).fetchone()
    if not row or row[0] != revision:
        raise ValueError("教材已更新，请重新核对")
    if publishing:
        validate(json.loads(row[2]), check_files=True)
        if row[1] == revision:
            return
        db.execute("UPDATE english_books SET live=draft,live_summary=summary,live_revision=revision WHERE id=?", (book_id,))
    else:
        if not row[1]:
            return
        db.execute("UPDATE english_books SET live=NULL,live_summary=NULL,live_revision=NULL WHERE id=?", (book_id,))
    db.execute("INSERT INTO english_releases(book,revision,reviewer,action,snapshot) VALUES(?,?,?,?,?)",
               (book_id, revision if publishing else row[1], reviewer,
                'publish' if publishing else 'withdraw', row[2] if publishing else None))


def publish(db, book_id, revision, reviewer):
    _release(db, book_id, revision, reviewer, True)


def withdraw(db, book_id, revision, reviewer):
    _release(db, book_id, revision, reviewer, False)


def books(db):
    return [json.loads(row[0]) for row in db.execute(
        "SELECT live_summary FROM english_books WHERE live_revision IS NOT NULL ORDER BY id")]


def revision(db, book_id):
    row = db.execute("SELECT live_revision FROM english_books WHERE id=?", (book_id,)).fetchone()
    return row[0] if row else None


def load(db, book_id):
    row = db.execute("SELECT live FROM english_books WHERE id=?", (book_id,)).fetchone()
    return json.loads(row[0]) if row and row[0] else None


def media(db, book_id, filename, draft=False):
    column = 'draft' if draft else 'live'
    row = db.execute(f"SELECT {column} FROM english_books WHERE id=?", (book_id,)).fetchone()
    if row and row[0]:
        target = f"/api/english/media/{book_id}/{filename}"
        if any(url == target for _, url in _attachments(json.loads(row[0]))):
            return _resource(book_id, filename)
    return None
