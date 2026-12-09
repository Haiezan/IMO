"""Family Chinese study. Answers, first-correct claims and ledger entries commit together."""
from datetime import date, timedelta
import json
import secrets
import sqlite3
import time

import activity_rewards
import chinese_catalog as catalog
import growth_trial
from family_growth import Invalid, busy_response, ledger, require
from homework import today


SCHEMA = """
CREATE TABLE IF NOT EXISTS chinese_sessions(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), grade INTEGER NOT NULL,
 book TEXT NOT NULL, revision TEXT NOT NULL, request TEXT NOT NULL, scope TEXT NOT NULL,
 plan TEXT NOT NULL, total INTEGER NOT NULL, cursor INTEGER NOT NULL DEFAULT 0,
 draft INTEGER, version INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
 UNIQUE(owner,request), FOREIGN KEY(book,revision) REFERENCES chinese_versions(book,revision));
CREATE INDEX IF NOT EXISTS chinese_active ON chinese_sessions(owner,updated) WHERE cursor<total;
CREATE TABLE IF NOT EXISTS chinese_answers(
 session TEXT NOT NULL REFERENCES chinese_sessions(id), slot INTEGER NOT NULL,
 qid TEXT NOT NULL, skill TEXT NOT NULL, day TEXT NOT NULL, choice INTEGER NOT NULL,
 correct INTEGER NOT NULL, points INTEGER NOT NULL, ledger INTEGER REFERENCES family_ledger(id),
 PRIMARY KEY(session,slot));
CREATE INDEX IF NOT EXISTS chinese_days ON chinese_answers(day,session);
CREATE TABLE IF NOT EXISTS chinese_claims(
 owner TEXT NOT NULL REFERENCES users(id), book TEXT NOT NULL, qid TEXT NOT NULL,
 session TEXT NOT NULL, slot INTEGER NOT NULL, PRIMARY KEY(owner,book,qid),
 FOREIGN KEY(session,slot) REFERENCES chinese_answers(session,slot));
"""


def initialize(db):
    db.executescript("BEGIN IMMEDIATE;\n" + catalog.SCHEMA + SCHEMA + "\nCOMMIT;")


def questions(book):
    return {q["id"]: q for lesson in catalog.lesson_list(book) for q in lesson["questions"]}


def learning_days(db, owner):
    rows = db.execute("""SELECT a.day,count(*) FROM chinese_sessions s
        JOIN chinese_answers a ON a.session=s.id WHERE s.owner=? GROUP BY a.day ORDER BY a.day""",(owner,))
    counts = dict(rows)
    since = (date.fromisoformat(today()) - timedelta(days=6)).isoformat()
    return {"days":list(counts), "week":{day:n for day,n in counts.items() if day >= since}}


def report(db, owner):
    since = (date.fromisoformat(today()) - timedelta(days=6)).isoformat()
    rows = db.execute("""SELECT a.day,count(*),sum(a.correct),sum(a.points) FROM chinese_answers a
        JOIN chinese_sessions s ON s.id=a.session WHERE s.owner=? AND a.day>=?
        GROUP BY a.day ORDER BY a.day""", (owner, since)).fetchall()
    missed = db.execute("""SELECT s.book,a.qid,a.skill,b.live FROM chinese_answers a
        JOIN chinese_sessions s ON s.id=a.session JOIN chinese_books b ON b.book=s.book
        WHERE s.owner=? AND a.correct=0 AND NOT EXISTS(
        SELECT 1 FROM chinese_answers newer JOIN chinese_sessions n ON n.id=newer.session
        WHERE n.owner=s.owner AND n.book=s.book AND newer.qid=a.qid AND newer.rowid>a.rowid)
        ORDER BY a.rowid DESC LIMIT 100""", (owner,)).fetchall()
    return dict(days=[dict(day=d, done=n, correct=c, points=p) for d,n,c,p in rows],
                done=sum(r[1] for r in rows), correct=sum(r[2] for r in rows), points=sum(r[3] for r in rows),
                mistakes=[dict(book=b, question=q, skill=k, available=bool(live)) for b,q,k,live in missed])


def session_view(db, owner, sid):
    catalog.identifier(sid)
    row = db.execute("""SELECT book,revision,plan,total,cursor,draft,version,grade FROM chinese_sessions
                      WHERE id=? AND owner=?""", (sid, owner)).fetchone()
    require(row, "找不到这份题单。", 404)
    key, rev, plan, total, cursor, draft, version, grade = row
    catalog.published(db, key)
    book = catalog.lookup(db, key, rev)
    ids = json.loads(plan)
    q = questions(book)[ids[cursor]] if cursor < total else None
    view = dict(id=sid, book=key, title=book["title"], revision=rev, total=total, cursor=cursor,
                draft=draft, version=version, grade=grade,
                question={k:q[k] for k in ("id","kind","skill","prompt","options")} if q else None)
    return view, book, ids


def start(db, account, data):
    owner, grade = account[0], account[3]
    key = catalog.identifier(data.get("book"))
    request = catalog.identifier(data.get("request"))
    rev = catalog.published(db, key)
    lesson_ids = data.get("lessons", [])
    require(isinstance(lesson_ids,list) and len(lesson_ids)<=768
            and all(isinstance(x,str) for x in lesson_ids), "请重新选择课文。")
    kind = data.get("kind", "综合")
    require(kind in (*catalog.KINDS, "综合"), "请选择练习类型。")
    review = data.get("review")
    if review is not None:
        catalog.identifier(review)
    count = data.get("count", 20)
    require(type(count) is int and 1 <= count <= 80, "题量应为 1 至 80。")
    scope = catalog.encode([key, data.get("revision"), sorted(set(lesson_ids)), kind, count, review])
    old = db.execute("SELECT id,scope FROM chinese_sessions WHERE owner=? AND request=?", (owner,request)).fetchone()
    if old:
        require(old[1] == scope, "开题请求已用于另一范围。", 409)
        return session_view(db, owner, old[0])[0]
    require(rev == data.get("revision"), "教材已更新，请重新选课。", 409)
    book = catalog.lookup(db, key, rev)
    lessons = catalog.lesson_list(book)
    if review:
        allowed = report(db, owner)["mistakes"]
        require(any(m["book"]==key and m["question"]==review for m in allowed), "这道题已完成复习。", 409)
    else:
        require(lesson_ids and set(lesson_ids) <= {l["id"] for l in lessons}, "请选择本册课文。")
    plan = [q["id"] for l in lessons if review or l["id"] in lesson_ids for q in l["questions"]
            if (kind == "综合" or q["kind"] == kind) and (not review or review == q["id"])][:count]
    require(plan, "所选范围没有可用题，请调整范围。")
    sid = secrets.token_hex(16)
    db.execute("""INSERT INTO chinese_sessions(id,owner,grade,book,revision,request,scope,plan,total,updated)
               VALUES(?,?,?,?,?,?,?,?,?,?)""", (sid,owner,grade,key,rev,request,scope,catalog.encode(plan),len(plan),time.time_ns()))
    # Reuse the household's existing basic Chinese price. B-contract goals have separate eligibility.
    terms = activity_rewards.price(db, owner, "basic.zh", points=1, xp=1)
    terms["policy"] = "B" if growth_trial.is_active(db,owner) else "A"
    activity_rewards.lock(db,owner,"chinese",sid,terms)
    return session_view(db,owner,sid)[0]


def answer(db, owner, data):
    sid = data.get("session")
    view, book, ids = session_view(db, owner, sid)
    slot, choice = data.get("slot"), data.get("choice")
    require(type(slot) is int and 0 <= slot < len(ids), "题号无效。")
    q = questions(book)[ids[slot]]
    require(type(choice) is int and 0 <= choice < len(q["options"]), "请选择本题的一个答案。")
    previous = db.execute("SELECT choice,correct,points FROM chinese_answers WHERE session=? AND slot=?", (sid,slot)).fetchone()
    if previous and data["action"]=="answer":
        require(choice == previous[0], "另一台设备已提交本题，请恢复题单。", 409)
        ok, points = previous[1:]
    else:
        require(slot == view["cursor"] and type(data.get("version")) is int and data["version"] == view["version"],
                "题单已在其他设备更新，请恢复题单。", 409)
        if data["action"] == "draft":
            db.execute("UPDATE chinese_sessions SET draft=?,version=version+1,updated=? WHERE id=?",
                       (choice,time.time_ns(),sid))
            return {"session":session_view(db,owner,sid)[0]}
        ok = choice == q["correct"]
        points = 0
        day = today()
        db.execute("INSERT INTO chinese_answers VALUES(?,?,?,?,?,?,?,0,NULL)", (sid,slot,q["id"],q["skill"],day,choice,ok))
        terms = activity_rewards.saved(db,owner,"chinese",sid)
        if ok:
            first = db.execute("INSERT OR IGNORE INTO chinese_claims VALUES(?,?,?,?,?)",
                               (owner,view["book"],q["id"],sid,slot)).rowcount
            eligible = first and terms["policy"] == "A" and not growth_trial.is_active(db,owner)
            if eligible and any(terms[k] for k in ("points","xp","stars")):
                points = terms["points"]
                ledger(db,owner,owner,day,"语文教材 · "+q["skill"],"原创练习首次答对",points,view["grade"],
                       xp=terms["xp"],stars=terms["stars"])
                db.execute("UPDATE chinese_answers SET points=?,ledger=last_insert_rowid() WHERE session=? AND slot=?",
                           (points,sid,slot))
        db.execute("UPDATE chinese_sessions SET cursor=cursor+1,draft=NULL,version=version+1,updated=? WHERE id=?",
                   (time.time_ns(),sid))
    return {"session":session_view(db,owner,sid)[0], "feedback":{"correct": bool(ok),"points":points,
            "expected":q["options"][q["correct"]],"explanation":q["explanation"]}}


def student_action(db, account, data):
    owner = account[0]
    require(data.get("owner") == owner, "请重新登录当前学生。", 403)
    action = data.get("action")
    if action == "report":
        return report(db,owner)
    if action == "home":
        rows = db.execute("""SELECT s.id FROM chinese_sessions s JOIN chinese_books b ON s.book=b.book
                 WHERE s.owner=? AND s.cursor<s.total AND b.live IS NOT NULL ORDER BY s.updated DESC LIMIT 8""",(owner,))
        return {"books":catalog.library(db),"active":[session_view(db,owner,r[0])[0] for r in rows],
                "report":report(db,owner)}
    if action == "lesson":
        key = catalog.identifier(data.get("book"))
        book = catalog.lookup(db,key,catalog.published(db,key))
        lesson = next((l for l in catalog.lesson_list(book) if l["id"] == data.get("lesson")),None)
        require(lesson, "课文不存在。", 404)
        return {k:lesson[k] for k in ("id","title","paragraphs","cards")}
    if action == "start":
        return start(db,account,data)
    if action == "resume":
        return session_view(db,owner,data.get("session"))[0]
    require(action in ("draft","answer"), "语文学习操作无效。")
    return answer(db,owner,data)


def handle(db, account, data, admin=False):
    try:
        require(bool(account[2]) == admin, "请选择对应的家庭入口。", 403)
        read = data.get("action") in ("home","report","library","draft","lesson","resume","sample")
        if not admin and data.get("action")=="draft":
            read = False
        with db:
            db.execute("BEGIN" if read else "BEGIN IMMEDIATE")
            if admin and data.get("action") == "report":
                uid = catalog.identifier(data.get("student"))
                require(db.execute("SELECT 1 FROM users WHERE id=? AND id NOT IN (SELECT owner FROM administrators)",(uid,)).fetchone(),
                        "学生不存在。", 404)
                return 200, report(db,uid)
            return 200, catalog.admin_action(db,account[0],data) if admin else student_action(db,account,data)
    except Invalid as error:
        return error.status, {"error":str(error)}
    except (UnicodeError, RecursionError):
        return 400, {"error":"教材内容无法读取。"}
    except sqlite3.OperationalError as error:
        return busy_response(error)
