"""Family Chinese study. Answers, first-correct claims and ledger entries commit together."""
from datetime import date, timedelta
import json
import hashlib
import secrets
import sqlite3
import time

import activity_rewards
import chinese_catalog as catalog
import growth_trial
import chinese_sources as sources
import chinese_learning as learning
import chinese_review
import chinese_portfolio as portfolio
import chinese_coach as coach
import chinese_assessment as assessment
import chinese_generation as generation
import game_time
import unicodedata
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
    db.executescript("BEGIN IMMEDIATE;\n" + catalog.SCHEMA + sources.SCHEMA + SCHEMA + learning.SCHEMA + portfolio.SCHEMA + coach.SCHEMA + generation.SCHEMA + assessment.SCHEMA + "\nCOMMIT;")


def questions(book):
    return {q["id"]: q for lesson in catalog.lesson_list(book) for q in lesson["questions"]}


def available_reviews(db, owner):
    """Count actionable skills and due dictation terms without assembling the full report."""
    return chinese_review.summary(db, owner)["total"]


def learning_days(db, owner):
    rows = db.execute("""SELECT a.day,count(*) FROM chinese_sessions s
        JOIN chinese_answers a ON a.session=s.id WHERE s.owner=? GROUP BY a.day ORDER BY a.day""",(owner,))
    counts = dict(rows)
    for day,n in db.execute("SELECT v.day,count(DISTINCT w.id) FROM chinese_work_versions v JOIN chinese_works w ON w.id=v.work WHERE w.owner=? GROUP BY v.day",(owner,)):
        counts[day]=counts.get(day,0)+n
    since = (date.fromisoformat(today()) - timedelta(days=6)).isoformat()
    return {"days":sorted(counts), "week":{day:n for day,n in counts.items() if day >= since}}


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
    bonus=dict(db.execute("""SELECT l.day,sum(l.points) FROM growth_learning_goals g JOIN family_ledger l ON l.id=g.ledger
        WHERE g.owner=? AND g.domain='chinese' AND g.state='earned' AND l.day>=? GROUP BY l.day""",(owner,since)))
    rows=[(d,n,c,p+bonus.pop(d,0)) for d,n,c,p in rows]
    rows=sorted(rows+[(d,0,0,p) for d,p in bonus.items()])
    mistakes=[]
    books={}
    for key,qid,skill,live in missed:
        if live and key not in books:
            book=catalog.lookup(db,key,live)
            try: ids={l["id"] for l in learning.allowed(db,owner,book)}
            except Invalid: ids=set()
            books[key]={(q["id"]):(u["title"],l["title"],l["id"],q["kind"]) for u in book["units"]
                        for l in u["lessons"] if l["id"] in ids for q in l["questions"]}
        u,l,lid,k=books.get(key,{}).get(qid,("","","",""))
        mistakes.append(dict(book=key,question=qid,skill=skill,unit=u,lesson=l,lessonId=lid,kind=k,available=bool(lid)))
    return dict(learning=learning.snapshot(db,owner),works=portfolio.works(db,owner),assessments=assessment.recent(db,owner),days=[dict(day=d, done=n, correct=c, points=p) for d,n,c,p in rows],
                done=sum(r[1] for r in rows), correct=sum(r[2] for r in rows), points=sum(r[3] for r in rows),
                mistakes=mistakes)


def session_view(db, owner, sid):
    catalog.identifier(sid)
    row = db.execute("""SELECT book,revision,plan,total,cursor,draft,version,grade FROM chinese_sessions
                      WHERE id=? AND owner=?""", (sid, owner)).fetchone()
    require(row, "找不到这份题单。", 404)
    key, rev, plan, total, cursor, draft, version, grade = row
    catalog.published(db, key)
    book = catalog.lookup(db, key, rev)
    ids = json.loads(plan)
    permitted={q["id"] for l in learning.allowed(db,owner,book) for q in l["questions"]}
    require(all(qid in permitted for qid in ids),"题单范围已由家长调整。",403)
    q = questions(book)[ids[cursor]] if cursor < total else None
    mode=db.execute("SELECT mode,game FROM chinese_session_modes WHERE session=?",(sid,)).fetchone() or ("顺序","")
    if q and q.get("format") in ("order","pairs") and isinstance(draft,str): draft=json.loads(draft)
    if q and q.get("format")=="fill" and draft is not None: draft=str(draft).removeprefix("text:")
    view = dict(id=sid, book=key, title=book["title"], revision=rev, total=total, cursor=cursor,
                draft=draft, version=version, grade=grade,
                mode=mode[0],game=mode[1],question={k:q[k] for k in ("id","kind","skill","prompt","options","format","audio","difficulty","picture","pairs") if k in q and not(k=="options" and q.get("format")=="fill")} if q else None)
    if q and q["kind"] in ("阅读","古诗词"):
        lesson=next(l for l in catalog.lesson_list(book) if any(i["id"]==q["id"] for i in l["questions"]))
        view["passage"]=catalog.readable_lesson(db,book,lesson)["paragraphs"]
    return view, book, ids


def _scope(key, revision, lesson_ids, kind, count, review, data):
    parts=[key,revision,sorted(set(lesson_ids)),kind,count,review]
    extras={k:data[k] for k in ("mode","game","difficulty","skill","reserve","variantOf") if k in data}
    return catalog.encode(parts+([extras] if extras else []))


def _daily_signature(scope, cfg):
    plan={k:v for k,v in cfg.items() if k!="preferredBook"}
    return hashlib.sha256((scope+catalog.encode(plan)).encode()).hexdigest()


def match_book(books, grade, cfg, day):
    term="下册" if 2<=date.fromisoformat(day).month<=7 else "上册"
    same_grade=[b for b in books if b["grade"]==grade and b["id"]!="primary-recitations"]
    recommended=min(same_grade,key=lambda b:(b["term"]!=term,b["rights"]!="家庭本地学习",b["id"]),default=None)
    default=recommended["id"] if recommended else None
    source="locked" if cfg["book"] else "manual" if cfg.get("preferredBook") else "auto"
    chosen=cfg["book"] or cfg.get("preferredBook") or default
    return dict(source=source,grade=grade,term=term,defaultBook=default,
                book=next((b["id"] for b in books if b["id"]==chosen),None))


def daily_card(db, owner, selected, cfg, day):
    """Read the exact homepage set, including completions omitted by the resume list."""
    if not selected or selected.get("skills")==[]:
        return None
    book=catalog.lookup(db,selected["id"],selected["revision"])
    lessons=learning.allowed(db,owner,book)
    if not any(l["questions"] for l in lessons):
        return None
    kind=cfg["goal"]
    scope=_scope(book["id"],selected["revision"],[l["id"] for l in lessons],
                 kind,cfg["count"],None,{"mode":"每日"})
    existing=db.execute("""SELECT s.id,s.cursor,s.total FROM chinese_daily_sets d
        JOIN chinese_sessions s ON s.id=d.session AND s.owner=d.owner
        WHERE d.owner=? AND d.day=? AND d.signature=?""",
        (owner,day,_daily_signature(scope,cfg))).fetchone()
    if existing:
        sid,cursor,total=existing
    else:
        sid,cursor=None,0
        candidates=sum(1 for l in lessons for q in l["questions"] if kind=="综合" or q["kind"]==kind)
        total=min(learning.daily_limit(cfg),candidates)
    return dict(session=sid,cursor=cursor,total=total,complete=total>0 and cursor==total)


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
    scope=_scope(key,data.get("revision"),lesson_ids,kind,count,review,data)
    old = db.execute("SELECT id,scope FROM chinese_sessions WHERE owner=? AND request=?", (owner,request)).fetchone()
    if old:
        require(old[1] == scope, "开题请求已用于另一范围。", 409)
        return session_view(db, owner, old[0])[0]
    require(rev == data.get("revision"), "教材已更新，请重新选课。", 409)
    book = catalog.lookup(db, key, rev)
    lessons = learning.allowed(db,owner,book)
    if review:
        allowed = report(db, owner)["mistakes"]
        require(any(m["book"]==key and m["question"]==review for m in allowed), "这道题已完成复习。", 409)
    else:
        require(lesson_ids and set(lesson_ids) <= {l["id"] for l in lessons}, "请选择本册课文。")
    daily_signature=None
    if data.get("mode")=="每日":
        daily_signature=_daily_signature(scope,learning.settings(db,owner))
        existing=db.execute("SELECT session FROM chinese_daily_sets WHERE owner=? AND day=? AND signature=?",(owner,today(),daily_signature)).fetchone()
        if existing: return session_view(db,owner,existing[0])[0]
    candidates = [q for l in lessons if review or l["id"] in lesson_ids for q in l["questions"]
                  if (kind=="综合" or q["kind"]==kind) and (not review or review==q["id"])]
    source_question=data.get("variantOf")
    if source_question:
        require(any(m["book"]==key and m["question"]==source_question and m["available"] for m in report(db,owner)["mistakes"]),"请选择待巩固的原题。")
        base=questions(book)[source_question]
        same=[q for q in candidates if q["id"]!=source_question and q["prompt"]!=base["prompt"] and q["skill"]==base["skill"]]
        if not same and base.get("target"):
            same=[q for q in candidates if q["id"]!=source_question and q["prompt"]!=base["prompt"] and q.get("target")==base["target"]]
        require(same,"目前没有已审核的同类题，可回课文换一种练法。")
        candidates=same
    chosen=learning.pick(db,owner,book,candidates,data)[:count]
    plan=[q["id"] for q in chosen]
    require(plan, "所选范围没有可用题，请调整范围。")
    sid = secrets.token_hex(16)
    db.execute("""INSERT INTO chinese_sessions(id,owner,grade,book,revision,request,scope,plan,total,updated)
               VALUES(?,?,?,?,?,?,?,?,?,?)""", (sid,owner,grade,key,rev,request,scope,catalog.encode(plan),len(plan),time.time_ns()))
    # Reuse the household's existing basic Chinese price. B-contract goals have separate eligibility.
    terms = activity_rewards.price(db, owner, "basic.zh", points=1, xp=1)
    terms["policy"] = "B" if growth_trial.is_active(db,owner) else "A"
    activity_rewards.lock(db,owner,"chinese",sid,terms)
    mode=data.get("mode","顺序")
    game=data.get("game","") if mode=="游戏" else ""
    db.execute("INSERT INTO chinese_session_modes VALUES(?,?,?,?)",(sid,mode,game,int(time.time())))
    db.execute("INSERT INTO chinese_item_times VALUES(?,0,?,NULL)",(sid,time.time()))
    if daily_signature:
        db.execute("INSERT INTO chinese_daily_sets VALUES(?,?,?,?)",(owner,today(),daily_signature,sid))
    if mode=="游戏":
        game_time.visit(db,owner,grade,"chinese")
        game_time.pulse(db,owner,sid,source=(grade,"chinese"))
    if data.get("reserve") is True: learning.reserve(db,owner,grade,sid,key,chosen,"review" if mode=="到期" or review else "new")
    return session_view(db,owner,sid)[0]


def evaluate(q, choice):
    fmt=q.get("format","choice")
    if fmt=="fill":
        require(isinstance(choice,str) and 0<len(choice.strip())<=200,"请填写答案。")
        clean=lambda a: unicodedata.normalize("NFC",a.strip()).casefold()
        return "text:"+choice.strip(), clean(choice) in {clean(v) for v in q["accepted"]}, q["accepted"][0]
    if fmt in ("order","pairs"):
        require(isinstance(choice,list) and all(type(n) is int for n in choice) and
                sorted(choice)==list(range(len(q["options"]))),"请将所有词块排好。")
        expected="、".join(label+"—"+q["options"][i] for label,i in zip(q.get("pairs",[]),q["order"])) if fmt=="pairs" else "".join(q["options"][i] for i in q["order"])
        return catalog.encode(choice),choice in [q["order"],*q.get("alternatives",[])],expected
    require(type(choice) is int and 0<=choice<len(q["options"]),"请选择本题的一个答案。")
    return choice,choice==q["correct"],q["options"][q["correct"]]


def answer(db, owner, data):
    sid = data.get("session")
    view, book, ids = session_view(db, owner, sid)
    slot, choice = data.get("slot"), data.get("choice")
    require(type(slot) is int and 0 <= slot < len(ids), "题号无效。")
    q = questions(book)[ids[slot]]
    choice, ok, expected = evaluate(q,choice)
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
        if view["mode"]=="游戏":
            game_time.allow_next(db,owner)
            game_time.pulse(db,owner,sid,stop=slot+1==view["total"],source=(view["grade"],"chinese"))
        points = 0
        day = today()
        db.execute("INSERT INTO chinese_answers VALUES(?,?,?,?,?,?,?,0,NULL)", (sid,slot,q["id"],q["skill"],day,choice,ok))
        terms = activity_rewards.saved(db,owner,"chinese",sid)
        assisted=db.execute("SELECT 1 FROM chinese_hints WHERE session=? AND slot=?",(sid,slot)).fetchone()
        if ok and not assisted:
            first = db.execute("INSERT OR IGNORE INTO chinese_claims VALUES(?,?,?,?,?)",
                               (owner,view["book"],q["id"],sid,slot)).rowcount
            eligible = first and terms["policy"] == "A" and not growth_trial.is_active(db,owner)
            if eligible and any(terms[k] for k in ("points","xp","stars")):
                points = terms["points"]
                ledger(db,owner,owner,day,"语文教材 · "+q["skill"],"教材练习首次答对",points,view["grade"],
                       xp=terms["xp"],stars=terms["stars"])
                db.execute("UPDATE chinese_answers SET points=?,ledger=last_insert_rowid() WHERE session=? AND slot=?",
                           (points,sid,slot))
        now=time.time()
        db.execute("""UPDATE chinese_item_times SET elapsed=CASE WHEN ?-opened BETWEEN 1 AND 180
                   THEN CAST(?-opened AS INTEGER) END WHERE session=? AND slot=?""",(now,now,sid,slot))
        if slot+1<view["total"]:
            db.execute("INSERT OR IGNORE INTO chinese_item_times VALUES(?,?,?,NULL)",(sid,slot+1,now))
        learning.observe(db,owner,view["book"],q,ok,sid,slot)
        db.execute("UPDATE chinese_sessions SET cursor=cursor+1,draft=NULL,version=version+1,updated=? WHERE id=?",
                   (time.time_ns(),sid))
    if not previous:
        token=data.get("inputToken")
        if token:
            require(isinstance(token,str) and db.execute("UPDATE chinese_answer_inputs SET confirmed=1 WHERE session=? AND slot=? AND token=?",(sid,slot,token)).rowcount,
                    "识读答案已更新，请重新确认。",409)
        else:db.execute("DELETE FROM chinese_answer_inputs WHERE session=? AND slot=? AND confirmed=0",(sid,slot))
    db.execute("INSERT OR IGNORE INTO chinese_assessments(owner,title,session,slot) VALUES(?,?,?,?)",(owner,q["prompt"],sid,slot))
    review_id=db.execute("SELECT id FROM chinese_assessments WHERE session=? AND slot=?",(sid,slot)).fetchone()[0]
    return {"session":session_view(db,owner,sid)[0], "feedback":{"assessment":review_id,"correct": bool(ok),"points":points,
            "expected":expected,"explanation":q["explanation"]}}


def student_action(db, account, data):
    owner = account[0]
    require(data.get("owner") == owner, "请重新登录当前学生。", 403)
    action = data.get("action")
    if action == "report":
        return report(db,owner)
    if action == "wordbook":
        return dict(day=today(),items=chinese_review.words(db,owner))
    if action in ("unitContents", "unitAudio", "unitTargets", "unitInkInput"):
        import chinese_units
        return chinese_units.action(db,owner,data)
    if action == "selectBook":
        cfg=learning.settings(db,owner)
        require(not cfg["book"],"家长已指定教材。",403)
        key=data.get("book")
        if key is None:
            cfg.pop("preferredBook",None)
        else:
            catalog.published(db,catalog.identifier(key))
            cfg["preferredBook"]=key
        db.execute("INSERT OR REPLACE INTO chinese_plans VALUES(?,?)",(owner,catalog.encode(cfg)))
        return {"ok":True}
    if action == "home":
        cfg=learning.settings(db,owner)
        rows = db.execute("""SELECT s.id FROM chinese_sessions s JOIN chinese_books b ON s.book=b.book
                 WHERE s.owner=? AND s.cursor<s.total AND b.live IS NOT NULL ORDER BY s.updated DESC LIMIT 8""",(owner,))
        active=[]
        for r in rows:
            try: active.append(session_view(db,owner,r[0])[0])
            except Invalid as exc:
                if exc.status!=403: raise
        books=[b for b in catalog.library(db) if not cfg["book"] or cfg["book"]==b["id"]]
        import chinese_units
        for b in books:
            path=chinese_units.index_path(db,b["id"])
            b["unitIndex"]=bool(path and path.is_file())
        if cfg["units"]:
            for b in books:
                b["units"]=[u for u in b["units"] if u["id"] in cfg["units"]]
                permitted=learning.allowed(db,owner,catalog.lookup(db,b["id"],b["revision"]))
                b["skills"]=sorted({q["skill"] for l in permitted for q in l["questions"]})
        bookmark=db.execute("SELECT book,lesson,page FROM chinese_bookmarks WHERE owner=?",(owner,)).fetchone()
        visible=bookmark and any(b["id"]==bookmark[0] and any(l["id"]==bookmark[1] for u in b["units"] for l in u["lessons"]) for b in books)
        day=today()
        match=match_book(books,account[3],cfg,day)
        match["cover"]=bool(match["book"] and not cfg["units"] and db.execute(
            "SELECT 1 FROM chinese_sources WHERE 'src-'||substr(id,1,20)=? AND extension IN ('.pdf','.jpg','.jpeg','.png')",
            (match["book"],)).fetchone())
        selected=next((b for b in books if b["id"]==match["book"]),None)
        return {"books":books,"match":match,"day":day,"daily":daily_card(db,owner,selected,cfg,day),
                "active":active,"bookmark":dict(zip(("book","lesson","page"),bookmark)) if visible else None,
                "report":report(db,owner)}
    if action=="bookmark":
        key,rev,l=portfolio.scope(db,owner,data)
        page=data.get("page",0)
        require(type(page) is int and (page==0 or l.get("pages",[0,0])[0]<=page<=l.get("pages",[0,0])[1]),"页码超出本课。")
        db.execute("INSERT OR REPLACE INTO chinese_bookmarks VALUES(?,?,?,?)",(owner,key,l["id"],page))
        return {"ok":True}
    if action=="unitReader":
        key=catalog.identifier(data.get("book"))
        rev=catalog.published(db,key)
        require(data.get("revision")==rev,"教材已更新，请重新选课。",409)
        book=catalog.lookup(db,key,rev)
        allowed={l["id"] for l in learning.allowed(db,owner,book)}
        unit=next((u for u in book["units"] if u["id"]==data.get("unit")),None)
        require(unit and book.get("layout")!="pages" and any(l["id"] in allowed for l in unit["lessons"]),"单元不在当前学习范围。",403)
        return {"title":unit["title"],"lessons":[{"title":l["title"],"paragraphs":l["paragraphs"]} for l in unit["lessons"] if l["id"] in allowed]}
    if action == "lesson":
        key = catalog.identifier(data.get("book"))
        rev=catalog.published(db,key)
        if data.get("work"):
            prior=portfolio.stored(db,owner,data["work"])
            require((prior[3],prior[5])==(key,data.get("lesson")),"作品来源不匹配。",403)
            rev=prior[4]
        book = catalog.lookup(db,key,rev)
        lesson = next((l for l in learning.allowed(db,owner,book) if l["id"] == data.get("lesson")),None)
        require(lesson, "课文不存在。", 404)
        lesson=catalog.readable_lesson(db,book,lesson)
        result={k:lesson[k] for k in ("id","title","paragraphs","cards","pages","characters","attribution") if k in lesson}
        if book.get("source"):
            result["extension"],result["pageCount"]=db.execute("SELECT extension,pages FROM chinese_sources WHERE id=?",(book["source"],)).fetchone()
        try:
            from pypinyin import lazy_pinyin, Style
            def annotate(line):
                sounds=lazy_pinyin(line,style=Style.TONE,errors=lambda s:list(s))
                return [[c,v if c!=v else ""] for c,v in zip(line,sounds)]
            result["annotation"]=[annotate(p) for p in lesson["paragraphs"]]
        except ImportError:
            sounds={c["text"]:c["pinyin"] for c in lesson["cards"]}
            result["annotation"]=[[[c,sounds.get(c,"")] for c in p] for p in lesson["paragraphs"]]
        result["interpretationCount"]=len(coach.interpretation_lines(lesson))
        result["interpretationGroupSize"]=coach.INTERPRET_GROUP_SIZE
        result["dictationCharacters"]=portfolio.dictation_characters(lesson)
        result["skills"]=sorted({q["skill"] for q in lesson["questions"]})
        return result
    if action=="studioGame":
        game=data.get("game")
        require(game in ("笔顺小画家","听写挑战","故事创造家"),"游戏无效。")
        game_time.allow_next(db,owner)
        game_time.visit(db,owner,account[3],"chinese")
        game_time.pulse(db,owner,"zh-studio-"+game,source=(account[3],"chinese"))
        return {"ok":True}
    if action=="glyph":
        ch=data.get("char")
        return dict(strokes=portfolio.reference(ch),info=sources.characters().get(ch,{}))
    if action=="workSave": return portfolio.save(db,account,data)
    if action=="workList": return {"works":portfolio.works(db,owner)}
    if action=="workRead": return portfolio.read_work(db,owner,data.get("id"))
    if action in ("workDelete","mediaDelete"): return portfolio.erase(db,owner,data,action=="mediaDelete")
    if action=="saveWord":
        key,rev,l=portfolio.scope(db,owner,data)
        word=data.get("word")
        require(any(c["text"]==word for c in l["cards"]),"请选择课内字词。")
        if data.get("saved") is True:
            db.execute("INSERT OR IGNORE INTO chinese_saved VALUES(?,?,?,?,?)",(owner,key,l["id"],word,today()))
            if db.execute("SELECT count(DISTINCT word) FROM chinese_saved WHERE owner=?",(owner,)).fetchone()[0]>=5:
                learning.badge(db,owner,"词语收藏家")
        else: db.execute("DELETE FROM chinese_saved WHERE owner=? AND book=? AND lesson=? AND word=?",(owner,key,l["id"],word))
        return {"saved":data.get("saved") is True}
    if action in ("hint","gamePulse"):
        view,b,ids=session_view(db,owner,data.get("session"))
        require(view["cursor"]<len(ids),"本组已完成。")
        if action=="gamePulse":
            require(view["mode"]=="游戏","请选择游戏题单。")
            game_time.allow_next(db,owner)
            game_time.pulse(db,owner,view["id"],source=(view["grade"],"chinese"))
            return {"ok":True}
        db.execute("INSERT OR IGNORE INTO chinese_hints VALUES(?,?)",(view["id"],view["cursor"]))
        q=questions(b)[ids[view["cursor"]]]
        return {"hint":q.get("evidence") or "这道题练的是“"+q["skill"]+"”。再读一遍题目，先排除一个不合适的答案。"}

    if action == "start":
        return start(db,account,data)
    if action == "resume":
        return session_view(db,owner,data.get("session"))[0]
    require(action in ("draft","answer"), "语文学习操作无效。")
    return answer(db,owner,data)


def handle(db, account, data, admin=False):
    try:
        require(bool(account[2]) == admin, "请选择对应的家庭入口。", 403)
        action=data.get("action")
        if action in ("assessmentStatus","assessmentRetry","readAnswer"):
            require(not admin and account[0]==data.get("owner"),"请使用自己的学习账号。",403)
            if action=="readAnswer":return 200,assessment.read_answer(db,account[0],data)
            return 200,assessment.status(db,account[0],data.get("id"),action=="assessmentRetry")
        if action=="pageText":
            require(not admin and account[0]==data.get("owner"),"请重新登录。",403)
            key,rev,l=portfolio.scope(db,account[0],data)
            b=catalog.lookup(db,key,rev)
            require(b.get("layout")=="pages","请选择按页阅读的教材。")
            return 200,sources.extract_page(db,b["source"],l["pages"][0])
        if action in ("coach","generate","critique","photoText","transcribe","interpret","background"):
            return 200,coach.reply(db,account,data,admin)
        if admin and action=="batchGenerate": return 200,generation.submit(db,account,data)
        if admin and action=="jobs":
            rows=db.execute("SELECT id,title,status,done,pages,error FROM chinese_sources ORDER BY created DESC")
            return 200,{"generation":generation.listing(db),"jobs":[dict(id=k,title=t,status=s,done=d,pages=p,error=e) for k,t,s,d,p,e in rows]}
        if admin and action=="retryJob":
            with db:
                require(db.execute("UPDATE chinese_sources SET status='queued',error='' WHERE id=? AND status='failed'",(data.get("id"),)).rowcount,"仅失败任务可重试。")
            return 200,{"ok":True}
        read = data.get("action") in ("home","report","library","draft","lesson","resume","sample","recitationSample","unitReader",
                                      "wordbook","workRead","workList","unitContents","unitAudio","unitTargets","unitInkInput")
        if not admin and data.get("action")=="draft":
            read = False
        with db:
            db.execute("BEGIN" if read else "BEGIN IMMEDIATE")
            if admin and data.get("action") in ("report","configure","workRead","workReview","workDelete","mediaDelete"):
                uid = catalog.identifier(data.get("student"))
                require(db.execute("SELECT 1 FROM users WHERE id=? AND id NOT IN (SELECT owner FROM administrators)",(uid,)).fetchone(),
                        "学生不存在。", 404)
                action=data["action"]
                if action=="configure": return 200,learning.configure(db,uid,data)
                if action=="workRead": return 200,portfolio.read_work(db,uid,data.get("id"))
                if action in ("workDelete","mediaDelete"): return 200,portfolio.erase(db,uid,data,action=="mediaDelete")
                if action=="workReview":
                    row=portfolio.stored(db,uid,data.get("id"))
                    require(row[2]==data.get("version"),"作品已更新，请重新核对。",409)
                    note=catalog.string(data.get("review"),500)
                    db.execute("UPDATE chinese_works SET review=? WHERE id=?",(note,data["id"]))
                    if data.get("approved") is True:
                        if row[0]=="写作" and db.execute("SELECT count(*) FROM chinese_works WHERE owner=? AND kind='写作' AND review IS NOT NULL",(uid,)).fetchone()[0]>=5:
                            learning.badge(db,uid,"小小文学家")
                        learning.badge(db,uid,{"写作":"故事创作家","朗读":"朗读小明星","背诵":"背诵小能手","书写":"书写小能手"}.get(row[0],"认真表达"))
                    return 200,{"ok":True}
                return 200, report(db,uid)
            return 200, catalog.admin_action(db,account[0],data) if admin else student_action(db,account,data)
    except Invalid as error:
        return error.status, {"error":str(error)}
    except (ValueError, RecursionError):
        return 400, {"error":"教材内容无法读取。"}
    except sqlite3.OperationalError as error:
        return busy_response(error)
