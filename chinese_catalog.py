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
KINDS = ("识字", "拼音", "词语", "句子", "阅读", "古诗词", "拓展")
LEVELS = ("基础巩固","能力提升","拓展挑战")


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


def fields(item, keys, optional=""):
    required = set(keys.split())
    require(isinstance(item, dict) and required <= set(item) <= required | set(optional.split()), "教材字段缺失或不在导入格式内。")


def unique(item, seen):
    key = identifier(item["id"])
    require(key not in seen, "教材内有重复编号：" + key)
    seen.add(key)


def validate(book):
    fields(book, "id title author rights grade term units", "source edition publisher isbn layout")
    private = book["rights"] == "家庭本地学习"
    require((private and isinstance(book.get("source"),str) and re.fullmatch("[0-9a-f]{64}",book["source"])) or
            (not private and "source" not in book), "请从私有来源库导入原书。")
    if "layout" in book: require(private and book["layout"]=="pages","原页模式只适用于家庭私有资源。")
    identifier(book["id"])
    for k in ("edition","publisher","isbn"):
        if k in book:string(book[k],100)
    for k in ("author", "title"):
        string(book[k], 80)
    require(book["rights"] in ("家庭原创","古代公版诗文","家庭本地学习") and type(book["grade"]) is int and 1 <= book["grade"] <= 6
            and book["term"] in ("上册", "下册"), "请填写原创来源、教材年级和册别。")
    units, lessons, questions = set(), set(), set()
    for unit in items(book, "units", 24):
        fields(unit, "id title lessons")
        unique(unit, units)
        string(unit["title"])
        for lesson in items(unit, "lessons", 32):
            fields(lesson, "id title paragraphs cards questions", "pages characters attribution")
            if "attribution" in lesson: string(lesson["attribution"],160)
            if "characters" in lesson:
                table=lesson["characters"]
                require(isinstance(table,dict) and set(table)<={"recognize","write"} and all(isinstance(v,list) and len(v)<=80 and
                        all(isinstance(ch,str) and re.fullmatch(r"[\u3400-\u9fff]",ch) for ch in v) for v in table.values()),"字表无效。")
            if "pages" in lesson:
                p=lesson["pages"]
                require(private and isinstance(p,list) and len(p)==2 and all(type(n) is int for n in p) and 1<=p[0]<=p[1]<=500,"原页范围无效。")
            if book.get("layout")=="pages":
                require("pages" in lesson and lesson["pages"][0]==lesson["pages"][1],"原页模式每项须对应一个原书页码。")
            unique(lesson, lessons)
            string(lesson["title"])
            for line in ([] if book.get("layout")=="pages" and lesson["paragraphs"]==[] else items(lesson, "paragraphs", 64)):
                string(line, 1000)
            for card in ([] if (private or book["rights"]=="古代公版诗文") and lesson["cards"]==[] else items(lesson, "cards", 64)):
                fields(card, "text pinyin note")
                for k in card:
                    string(card[k])
            for q in ([] if private and lesson["questions"]==[] else items(lesson, "questions", 80)):
                fields(q, "id kind skill prompt options correct explanation", "format accepted order difficulty game evidence audio target picture pairs alternatives")
                unique(q, questions)
                require(q["kind"] in KINDS and q.get("difficulty",LEVELS[0]) in LEVELS, "专项或难度无效。")
                fmt=q.get("format","choice")
                require(fmt in ("choice","fill","order","listen","match","picture","pairs"),"题型无效。")
                if fmt=="picture": string(q.get("picture"),16)
                if fmt=="fill":
                    for a in items(q,"accepted",12): string(a,100)
                if fmt in ("order","pairs"):
                    order=items(q,"order",6)
                    require(all(type(n) is int for n in order) and sorted(order)==list(range(len(q["options"]))),"排序答案无效。")
                    if fmt=="pairs":
                        pairs=items(q,"pairs",6)
                        require(len(pairs)==len(order),"配对两侧条目数应相同。")
                        for label in pairs:string(label,80)
                    if "alternatives" in q:
                        for seq in items(q,"alternatives",10):
                            require(isinstance(seq,list) and all(type(i) is int for i in seq) and sorted(seq)==sorted(order),"备选顺序无效。")
                for attr in ("audio","evidence","game","target"):
                    if attr in q: string(q[attr],400)
                if "evidence" in q: require(q["evidence"] in "\n".join(lesson["paragraphs"]),"证据须出自课文。")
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


def readable_lesson(db, book, lesson):
    if book.get("layout") != "pages" or (lesson["paragraphs"] and lesson["paragraphs"] != ["请对照教材原页阅读。"]):
        return lesson
    row = db.execute("SELECT body FROM chinese_source_pages WHERE source=? AND page=?",
                     (book["source"], lesson["pages"][0])).fetchone()
    return dict(lesson, paragraphs=row[0].splitlines() if row and row[0] else [])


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
        info.update({k:b[k] for k in ("edition","publisher","isbn","layout") if k in b})
        info["revision"] = rev
        info["rights"] = b["rights"]
        info["skills"] = sorted({q["skill"] for l in lesson_list(b) for q in l["questions"]})
        if admin:
            info.update(version=version, live=live)
        info["units"] = [{"id": u["id"], "title": u["title"],
                          "lessons": [{"id": l["id"], "title": l["title"], "count": len(l["questions"]),
                                       **({"page":l["pages"][0]} if b.get("layout")=="pages" else {})}
                                      for l in u["lessons"]]} for u in b["units"]]
        books.append(info)
    return books


def admin_action(db, actor, data):
    action = data.get("action")
    if action == "library":
        return {"books": library(db, True),"workshop":True}
    if action == "recitationSample":
        from chinese_recitation import anthology
        return {"book": anthology()}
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
        b = data.get("book")
        validate(b)
        if b["rights"] == "家庭本地学习":
            require(key=="src-"+b["source"][:20] and db.execute("SELECT 1 FROM chinese_sources WHERE id=?",(b["source"],)).fetchone(),"原书来源不存在。")
        else:
            require(data.get("original") is True, "请确认原创教材来源。")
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
