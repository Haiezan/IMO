"""Versioned family-authored Chinese units. Only a parent can publish a draft."""
import hashlib
import json
from pathlib import Path
import re

from admin_console import audit
from family_growth import require

SAMPLE = Path(__file__).with_name("chinese_original.json")
SCHEMA = """
CREATE TABLE IF NOT EXISTS chinese_versions(
 book TEXT NOT NULL, revision TEXT NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(book, revision));
CREATE TABLE IF NOT EXISTS chinese_books(
 book TEXT PRIMARY KEY, draft TEXT NOT NULL, live TEXT, version INTEGER NOT NULL,
 FOREIGN KEY(book,draft) REFERENCES chinese_versions(book,revision),
 FOREIGN KEY(book,live) REFERENCES chinese_versions(book,revision));
"""
KINDS = ("识字", "拼音", "词语")


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value), "编号须为 1 至 64 个字母、数字、下划线或短横线。")
    return value


def string(value, limit=200):
    require(isinstance(value, str) and 0 < len(value.strip()) <= limit, "教材字段为空或过长。")
    value.encode("utf-8")
    return value.strip()


def items(obj, key, limit):
    values = obj.get(key)
    require(isinstance(values, list) and 1 <= len(values) <= limit, f"请检查 {key} 的条目数量。")
    return values


def fields(item, keys):
    require(isinstance(item, dict) and set(item) == set(keys.split()), "教材字段缺失或不在导入格式内。")


def unique(item, seen):
    key = identifier(item["id"])
    require(key not in seen, "教材内有重复编号：" + key)
    seen.add(key)


def validate(book):
    fields(book, "id title author rights grade term units")
    identifier(book["id"])
    for k in ("author", "title"):
        string(book[k], 80)
    require(book["rights"] == "家庭原创" and type(book["grade"]) is int and 1 <= book["grade"] <= 6
            and book["term"] in ("上册", "下册"), "请填写原创来源、教材年级和册别。")
    units, lessons, questions = set(), set(), set()
    for unit in items(book, "units", 24):
        fields(unit, "id title lessons")
        unique(unit, units)
        string(unit["title"])
        for lesson in items(unit, "lessons", 32):
            fields(lesson, "id title paragraphs cards questions")
            unique(lesson, lessons)
            string(lesson["title"])
            for line in items(lesson, "paragraphs", 64):
                string(line, 1000)
            for card in items(lesson, "cards", 64):
                fields(card, "text pinyin note")
                for k in card:
                    string(card[k])
            for q in items(lesson, "questions", 80):
                fields(q, "id kind skill prompt options correct explanation")
                unique(q, questions)
                require(q["kind"] in KINDS, "仅支持识字、拼音、词语三类练习。")
                for k in ("prompt", "skill", "explanation"):
                    string(q[k], 500)
                opts = [string(opt) for opt in items(q, "options", 6)]
                require(len(opts) >= 2 and len(opts) == len(set(opts)) and type(q["correct"]) is int
                        and 0 <= q["correct"] < len(opts), "选项重复或标准答案无效。")
    require(len(questions) <= 1500, "一个教材包最多收录 1500 道题。")


def lesson_list(book):
    return [lesson for unit in book["units"] for lesson in unit["lessons"]]


def lookup(db, key, revision):
    row = db.execute("SELECT body FROM chinese_versions WHERE book=? AND revision=?", (key, revision)).fetchone()
    require(row, "找不到此教材版本。", 404)
    return json.loads(row[0])


def published(db, key):
    identifier(key)
    row = db.execute("SELECT live FROM chinese_books WHERE book=?", (key,)).fetchone()
    require(row and row[0], "教材尚未发布或已撤回。", 404)
    return row[0]


def library(db, admin=False):
    books = []
    for key, draft, live, version in db.execute("SELECT book,draft,live,version FROM chinese_books ORDER BY book"):
        if not admin and not live:
            continue
        rev = draft if admin else live
        b = lookup(db, key, rev)
        info = {k: b[k] for k in ("id", "title", "author", "grade", "term")}
        info["revision"] = rev
        if admin:
            info.update(version=version, live=live)
        info["units"] = [{"id": u["id"], "title": u["title"],
                          "lessons": [{"id": l["id"], "title": l["title"], "count": len(l["questions"])}
                                      for l in u["lessons"]]} for u in b["units"]]
        books.append(info)
    return books


def admin_action(db, actor, data):
    action = data.get("action")
    if action == "library":
        return {"books": library(db, True)}
    if action == "sample":
        return {"book": json.loads(SAMPLE.read_text("utf-8"))}
    key = identifier(data.get("bookId"))
    row = db.execute("SELECT draft,live,version FROM chinese_books WHERE book=?", (key,)).fetchone()
    if action == "draft":
        require(row, "教材不存在。", 404)
        return {"book": lookup(db, key, row[0]), "version": row[2]}
    expected = data.get("version")
    require(type(expected) is int and expected == (row[2] if row else 0), "教材已变更，请刷新后重试。", 409)
    if action == "import":
        require(data.get("original") is True, "请确认有权在家庭版使用该原创材料。")
        b = data.get("book")
        validate(b)
        require(b["id"] == key, "教材编号不一致。")
        body = encode(b)
        require(len(body.encode()) <= 1_000_000, "请将教材包拆分至 1 MB 内。")
        rev = hashlib.sha256(body.encode()).hexdigest()
        if row and row[0] == rev:
            return {"revision": rev, "version": expected}
        db.execute("INSERT OR IGNORE INTO chinese_versions VALUES(?,?,?)", (key, rev, body))
        db.execute("""INSERT INTO chinese_books VALUES(?,?,NULL,1) ON CONFLICT(book)
                      DO UPDATE SET draft=excluded.draft,version=version+1""", (key, rev))
    else:
        require(row and action in ("publish", "withdraw"), "操作或教材无效。")
        require(data.get("revision") == row[0], "请重新核对草稿。", 409)
        rev = row[0]
        db.execute("UPDATE chinese_books SET live=?,version=version+1 WHERE book=?",
                   (rev if action == "publish" else None, key))
    audit(db, actor, "语文教材"+ {"import":"导入","publish":"发布","withdraw":"撤回"}[action], key, rev[:12])
    return {"revision": rev, "version": expected + 1}
