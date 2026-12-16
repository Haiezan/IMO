"""Private, versioned paper dictation. No model or network operations here."""
import base64
import hashlib
import json
import sqlite3
import time

from admin_console import audit, rows
from family_growth import Invalid, busy_response, choice, integer, require, text_value
from homework import prepare_photo

MAX_PHOTOS = 12
MAX_UPLOAD = MAX_PHOTOS * 1_600_000 + 16_384
MAX_PENDING = 5
MAX_PENDING_TOTAL = 64
ADMIN_ACTIONS = {"papers","paperDetail","paperGrade","paperReturn","paperDiscard"}

SCHEMA = """
CREATE TABLE IF NOT EXISTS english_papers(
 session TEXT PRIMARY KEY REFERENCES english_sessions(id),
 status TEXT NOT NULL CHECK(status IN ('writing','pending','returned','graded','discarded')),
 position INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
 lang TEXT NOT NULL, sources TEXT NOT NULL, created INTEGER NOT NULL, submitted INTEGER, ms INTEGER NOT NULL DEFAULT 0,
 digest TEXT, note TEXT NOT NULL DEFAULT '', ai TEXT, tries INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS english_papers_pending ON english_papers(status,submitted);
CREATE TABLE IF NOT EXISTS english_paper_photos(
 session TEXT NOT NULL REFERENCES english_papers(session), page INTEGER NOT NULL,
 jpeg BLOB NOT NULL, PRIMARY KEY(session,page));
"""


def create(ctx,key,exercise):
    items = []
    for q in exercise:
        unit,item = ctx.items[q["item"]]
        source = {k:item[k] for k in ("id","kind","en","zh","zhSource","lesson","page")}
        items.append(dict(source,unit=unit["title"],aliases=q["aliases"]))
    ctx.db.execute("""INSERT INTO english_papers(session,status,lang,sources,created)
        VALUES (?,'writing',?,?,?)""",(key,exercise[0]["lang"],json.dumps(items,ensure_ascii=False),ctx.now))


def find(db,key):
    result = rows(db,"SELECT * FROM english_papers WHERE session=?",(key,))
    return result[0] if result else None


def scope(ctx):
    # Older English engines require an exact plain scope match. Keep paper
    # sessions inaccessible to their keyboard-only grading path after rollback.
    return "paper-v1:" + ctx.scope


def recent(ctx):
    return rows(ctx.db,"""SELECT s.id,s.book,s.total,s.updated at,p.position AS 'index',
        p.lang,p.status,p.version,p.note FROM english_sessions s JOIN english_papers p ON s.id=p.session
        WHERE s.owner=? AND s.book=? AND s.scope=? AND s.revision=? AND p.status<>'discarded'
        ORDER BY s.updated DESC,s.rowid DESC LIMIT 20""",(ctx.owner,ctx.book_id,scope(ctx),ctx.revision))


def results(db,key,owner):
    marks = rows(db,"""SELECT idx AS 'index',correct,answer,expected,points FROM english_answers
        WHERE session=? AND owner=? ORDER BY idx""",(key,owner))
    for mark in marks:
        mark["correct"] = bool(mark["correct"])
    return marks


def preliminary(ai):
    # Transcriptions are deliberately held back until parent review.
    return [dict(index=row["index"],correct=row["correct"]) for row in ai]


def student_view(ctx,s):
    p = s["paper"]
    result = {k:p[k] for k in ("lang","status","version","note","ms")}
    result["ai"] = preliminary(json.loads(p["ai"])) if p["ai"] else []
    if p["status"]=="graded":
        marks = results(ctx.db,s["id"],ctx.owner)
        for mark in marks:
            _,item = ctx.items[s["plan"][mark["index"]]["item"]]
            mark["item"] = item
        result["results"] = marks
    return result


def current(p,version):
    require(type(version) is int and p["version"]==version,"这份听写有更新，请刷新后再试。",409)


def touch(db,key,at):
    db.execute("UPDATE english_sessions SET updated=? WHERE id=?",(at,key))


def elapsed(p,data,now):
    """Preserve elapsed time across devices without trusting an unbounded client clock."""
    ms = integer(data,"ms",0,2**53-1) if "ms" in data else 0
    return max(p["ms"],min(ms,3600000,max(0,1000*(now-p["created"]+1))))


def move(ctx,s,data):
    from english_engine import view
    p = s["paper"]
    require(p and p["status"] in ("writing","returned"),"这份听写暂时不能修改。",409)
    current(p,data.get("version"))
    idx = integer(data,"index",0,s["total"])
    p["version"] += 1
    p["position"] = idx
    p["ms"] = elapsed(p,data,ctx.now)
    ctx.db.execute("UPDATE english_papers SET version=?,position=?,ms=? WHERE session=?",
                   (p["version"],idx,p["ms"],s["id"]))
    touch(ctx.db,s["id"],ctx.now)
    return view(ctx,s)


def grade_of(db,owner):
    row = db.execute("""SELECT grade FROM users WHERE id=? AND NOT EXISTS
        (SELECT 1 FROM administrators WHERE owner=users.id)""",(owner,)).fetchone()
    require(row,"找不到学生账号。",404)
    return row[0]


def pictures(values):
    require(isinstance(values,list) and 1<=len(values)<=MAX_PHOTOS and all(isinstance(x,str) for x in values),
            f"请上传 1 至 {MAX_PHOTOS} 张听写照片。")
    try:
        packed = [prepare_photo(value) for value in values]
    except ImportError:
        raise Invalid(503,"家庭主机无法处理照片，请先安装 Pillow。") from None
    except (OSError,ValueError,SyntaxError,OverflowError):
        raise Invalid(400,"请上传清晰的 JPEG 照片，最长边不超过 2400 像素。") from None
    photos,keys = zip(*packed)
    require(len(set(keys))==len(keys),"请去掉重复的照片。")
    require(sum(map(len,photos))<=MAX_PHOTOS*1_600_000,"照片太大，请压缩后上传。",413)
    return photos,hashlib.sha256("".join(keys).encode()).hexdigest()


def submit(db,owner,data):
    from english_engine import Context, session, view
    key = text_value(data,"id",64)
    version = integer(data,"version",0)
    # Authenticate before decoding; do image work outside the write transaction.
    found = db.execute("""SELECT 1 FROM english_papers p JOIN english_sessions s ON p.session=s.id
                          WHERE s.owner=? AND p.session=?""",(owner,key)).fetchone()
    require(found,"未找到这个账号的纸笔听写。",404)
    photos,digest = pictures(data.get("photos"))
    with db:
        db.execute("BEGIN IMMEDIATE")
        ctx = Context(db,owner,grade_of(db,owner))
        s = session(ctx,key)
        require(data.get("book",s["book"])==s["book"],"请重新打开这次听写。",409)
        p = s["paper"]
        if p["status"]=="pending" and p["version"]==version+1 and p["digest"]==digest:
            return view(ctx,s)
        current(p,version)
        require(p["status"] in ("writing","returned") and p["position"]==s["total"],
                "请先完成听写，再提交整卷照片。",409)
        total,own = db.execute("""SELECT count(*),coalesce(sum(s.owner=?),0)
            FROM english_papers p JOIN english_sessions s ON s.id=p.session
            WHERE p.status='pending'""",(owner,)).fetchone()
        require(total<MAX_PENDING_TOTAL and own<MAX_PENDING,"待批改的听写较多，请家长先处理一份。",429)
        ms = elapsed(p,data,ctx.now)
        db.executemany("INSERT INTO english_paper_photos VALUES(?,?,?)",
                       [(key,i,photo) for i,photo in enumerate(photos)])
        db.execute("""UPDATE english_papers SET status='pending',submitted=?,version=version+1,
            ms=?,digest=?,note='',ai=NULL,tries=0 WHERE session=?""",(ctx.now,ms,digest,key))
        touch(db,key,ctx.now)
        s["paper"] = find(db,key)
        return view(ctx,s)


def is_parent(db,actor):
    return bool(db.execute("SELECT 1 FROM administrators WHERE owner=?",(actor,)).fetchone())


def authorize(db,actor,owner,key):
    parent = is_parent(db,actor)
    require(parent or actor==owner,"只能查看自己的纸笔听写。",403)
    found = db.execute("""SELECT s.book FROM english_papers p JOIN english_sessions s ON s.id=p.session
                          WHERE s.owner=? AND s.id=?""",(owner,key)).fetchone()
    require(found,"未找到这个账号的纸笔听写。",404)
    return parent,found[0]


def review_context(db,owner,book,key):
    from english_engine import Context, session
    ctx = Context(db,owner,grade_of(db,owner),review_book=book)
    return ctx,session(ctx,key)


def photos_for(db,key):
    return ["data:image/jpeg;base64,"+base64.b64encode(photo).decode("ascii") for photo, in db.execute(
        "SELECT jpeg FROM english_paper_photos WHERE session=? ORDER BY page",(key,))]


def waiting(p,version):
    current(p,version)
    require(p["status"]=="pending","当前已不在待批改状态，请刷新。",409)


def begin_ai(db,actor,owner,key,version,*,budget=12):
    """Reserve an attempt on a specific version; callers release SQL before inference."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        _,book = authorize(db,actor,owner,key)
        _,s = review_context(db,owner,book,key)
        p = s["paper"]
        waiting(p,version)
        require(not p["ai"],"已有辅助批改建议，请刷新查看。",409)
        require(p["tries"]<3,"这份作业已尝试三次，请家长直接批改。",429)
        photos = photos_for(db,key)
        require(photos,"没有找到听写照片。",409)
        require(len(photos)<=budget,"今天的 AI 听写批改额度不足，请家长批改或明天再试。",429)
        db.execute("UPDATE english_papers SET tries=tries+1 WHERE session=?",(key,))
        return 200,dict(qs=s["plan"],photos=photos,lang=p["lang"])


def finish_ai(db,actor,owner,key,version,results):
    with db:
        db.execute("BEGIN IMMEDIATE")
        parent,book = authorize(db,actor,owner,key)
        _,s = review_context(db,owner,book,key)
        p = s["paper"]
        waiting(p,version)
        require(p["tries"] and not p["ai"],"批改状态已变化，请刷新。",409)
        require(isinstance(results,list) and len(results)==s["total"],"识别结果不完整。")
        ai = []
        for i,result in enumerate(results):
            require(isinstance(result,dict) and type(result.get("index")) is int and result["index"]==i
                    and "correct" in result and (result["correct"] is None or type(result["correct"]) is bool),
                    "识别结果格式有误。")
            heard = text_value(result,"heard",400,optional=True)
            ai.append(dict(index=i,heard=heard,correct=result["correct"] if heard else None))
        db.execute("UPDATE english_papers SET ai=? WHERE session=?",(json.dumps(ai,ensure_ascii=False),key))
        return 200,dict(ai=ai if parent else preliminary(ai))


def admin_rows(db,owner="",key=""):
    where,args = ["p.status IN ('pending','returned','graded')"],[]
    if owner:
        where.append("s.owner=?")
        args.append(owner)
    if key:
        where.append("s.id=?")
        args.append(key)
    records = rows(db,"""SELECT s.id,s.book,s.total,s.owner,u.name,s.updated at,p.position AS 'index',
        p.lang,p.status,p.version,p.note,p.ai IS NOT NULL AS hasAI,
        (SELECT count(*) FROM english_paper_photos WHERE session=p.session) photoCount
        FROM english_papers p JOIN english_sessions s ON p.session=s.id JOIN users u ON u.id=s.owner
        WHERE """+" AND ".join(where)+"""
        ORDER BY (p.status='pending') DESC,s.updated DESC,s.rowid DESC LIMIT 100""",args)
    for row in records:
        row["hasAI"] = bool(row["hasAI"])
    return records


def grade_paper(ctx,s,data):
    from english_engine import record
    marks = data.get("marks")
    require(isinstance(marks,list) and len(marks)==s["total"] and s["cursor"]==0,
            "请对照照片逐题批改，再提交整卷结果。")
    ms,extra = divmod(s["paper"]["ms"],len(marks))
    for i,mark in enumerate(marks):
        require(isinstance(mark,dict) and type(mark.get("correct")) is bool,"请为每题选择对错。")
        answer = text_value(mark,"answer",400,optional=True) or "（纸笔作答，未转录）"
        record(ctx,s,answer,ms+int(i<extra),False,mark=mark["correct"])


def review(db,actor,data,action):
    owner = text_value(data,"owner",128,optional=action=="papers")
    if action=="papers":
        return dict(papers=admin_rows(db,owner))
    key = text_value(data,"id",64)
    _,book = authorize(db,actor,owner,key)
    p = find(db,key)
    if action!="paperDetail":
        version = integer(data,"version",0)
        digest = hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
        if p["version"]==version+1 and p["digest"]==digest:
            return {"ok":True}
        current(p,version)

    expired = False
    try:
        ctx,s = review_context(db,owner,book,key)
    except Invalid as exc:
        if exc.status!=409:
            raise
        expired = True
    if action=="paperDetail":
        matches = admin_rows(db,owner,key)
        require(matches,"这份听写尚未上传或已经作废。",404)
        return dict(paper=dict(matches[0],expired=expired), items=json.loads(p["sources"]),
                    photos=photos_for(db,key), ai=json.loads(p["ai"]) if p["ai"] else [],
                    results=results(db,key,owner))

    note = text_value(data,"note",300,optional=True)
    if action=="paperDiscard":
        require(expired and p["status"] in ("pending","returned"),"只有失效且未批改的听写可以作废。",409)
        status,label = "discarded","作废失效听写"
    else:
        require(not expired,"教材版本或允许的范围有变化，请作废此听写并安排新的练习。",409)
        waiting(p,version)
        if action=="paperGrade":
            grade_paper(ctx,s,data)
            status,label = "graded","批改英语听写"
        else:
            status,label = "returned","退回英语听写"
            note = note or "请把整份作业拍清楚，再提交一次。"
    # Keep only the final marks and optional parent transcription. Delete
    # photos and provisional AI text together with the state transition.
    db.execute("DELETE FROM english_paper_photos WHERE session=?",(key,))
    db.execute("""UPDATE english_papers SET status=?,version=version+1,note=?,ai=NULL,digest=?
                  WHERE session=?""",(status,note,digest,key))
    touch(db,key,int(time.time()))
    audit(db,actor,label,owner,key)
    return {"ok":True}


def admin(db,actor,data):
    try:
        action = choice(data,"action",ADMIN_ACTIONS)
        with db:
            db.execute("BEGIN" if action in ("papers","paperDetail") else "BEGIN IMMEDIATE")
            require(is_parent(db,actor),"只有家长可以查看照片和批改听写。",403)
            return 200,review(db,actor,data,action)
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
