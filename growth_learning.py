"""Reserved learning goals for an opted-in family trial. Settlement uses the caller's SQLite transaction."""
from datetime import date, timedelta
from hashlib import sha256
import json
import re
import secrets
import sqlite3
import unicodedata

from admin_console import rows
import basic_grading
from family_growth import Invalid, already_saved, busy_response, choice, current_grade, require, student_owner, text_value
from homework import today
from progress_validation import matches


SCHEMA = """
CREATE TABLE IF NOT EXISTS growth_learning_goals(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), grade INTEGER NOT NULL,
 day TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('new','review')), domain TEXT NOT NULL,
 session_key TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('open','cancelled','earned')),
 ledger INTEGER REFERENCES family_ledger(id));
CREATE UNIQUE INDEX IF NOT EXISTS growth_learning_slot ON growth_learning_goals(owner,day,purpose)
 WHERE state<>'cancelled';
CREATE INDEX IF NOT EXISTS growth_learning_session ON growth_learning_goals(owner,day,session_key);
CREATE TABLE IF NOT EXISTS growth_learning_items(
 goal TEXT NOT NULL REFERENCES growth_learning_goals(id), item TEXT NOT NULL, content_key TEXT NOT NULL,
 stage INTEGER NOT NULL, idx INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, passed INTEGER NOT NULL DEFAULT 0,
 proof TEXT, PRIMARY KEY(goal,item), UNIQUE(goal,content_key));
CREATE TABLE IF NOT EXISTS growth_learning_claims(
 owner TEXT NOT NULL REFERENCES users(id), content_key TEXT NOT NULL, purpose TEXT NOT NULL, stage INTEGER NOT NULL,
 goal TEXT NOT NULL REFERENCES growth_learning_goals(id), PRIMARY KEY(owner,content_key,purpose,stage));
CREATE TABLE IF NOT EXISTS growth_learning_reviews(
 owner TEXT NOT NULL REFERENCES users(id), content_key TEXT NOT NULL, item TEXT NOT NULL,
 grade INTEGER NOT NULL, domain TEXT NOT NULL, due TEXT NOT NULL, passed INTEGER NOT NULL DEFAULT 0,
 last_day TEXT NOT NULL, PRIMARY KEY(owner,content_key));
CREATE INDEX IF NOT EXISTS growth_learning_due ON growth_learning_reviews(owner,grade,due);
CREATE TABLE IF NOT EXISTS growth_learning_seen(
 owner TEXT NOT NULL REFERENCES users(id), row_name TEXT NOT NULL, PRIMARY KEY(owner,row_name));
CREATE TABLE IF NOT EXISTS growth_learning_exposures(
 owner TEXT NOT NULL REFERENCES users(id), content_key TEXT NOT NULL, session_key TEXT NOT NULL,
 PRIMARY KEY(owner,content_key));
CREATE TABLE IF NOT EXISTS growth_learning_breakthroughs(
 owner TEXT NOT NULL REFERENCES users(id), content_key TEXT NOT NULL, day TEXT NOT NULL,
 proof TEXT NOT NULL, ledger INTEGER REFERENCES family_ledger(id), PRIMARY KEY(owner,content_key));
CREATE UNIQUE INDEX IF NOT EXISTS growth_breakthrough_day ON growth_learning_breakthroughs(owner,day)
 WHERE ledger IS NOT NULL;
"""


def initialize(db):
    db.executescript(SCHEMA)


def math_content(qid,grade,domain):
    if domain == "original":
        from growth_journey import math_bank
        q = math_bank().get(qid)
        return "math:"+qid if q and q["grade"]==grade else None
    identity = basic_grading.identity(qid,grade)
    return "basic:"+identity if identity else None


def english_key(item):
    parts = [unicodedata.normalize("NFKC",str(item.get(k) or "")).strip().lower() for k in ("kind","en","zh")]
    return "english:"+sha256(json.dumps(parts,ensure_ascii=False).encode()).hexdigest()


def eligible_stage(db,owner,key,purpose):
    if purpose=="new":
        return 0
    row = db.execute("""SELECT passed FROM growth_learning_reviews WHERE owner=? AND content_key=?
        AND passed<3 AND due<=? AND last_day<?""",(owner,key,today(),today())).fetchone()
    return row[0]+1 if row else None


def unclaimed(db,owner,key,purpose,stage):
    return not db.execute("""SELECT 1 FROM growth_learning_claims
        WHERE owner=? AND content_key=? AND purpose=? AND stage=?""",(owner,key,purpose,stage)).fetchone()


def math_choices(db,owner,grade,day):
    from growth_journey import math_bank
    seen = {x[0] for x in db.execute("""SELECT DISTINCT json_extract(value,'$.id') FROM progress
        WHERE owner=? AND name LIKE 'attempt:%' AND json_valid(value)""",(owner,))}
    new = []
    for q in math_bank().values():
        if q["grade"]==grade and q["id"] not in seen:
            new.append(dict(ids=[q["id"]],label=q["topic"]+" · "+q["source"]+" 第"+str(q["num"])+"题",domain="original"))
            if len(new)==3:
                break
    known = {x[0] for x in db.execute("SELECT content_key FROM growth_learning_exposures WHERE owner=?",(owner,))}
    for subject,label in (("math","数学"),("zh","语文"),("en","英语"),("life","生活")):
        catalog=basic_grading.identities(grade,subject)
        used={catalog[q] for q in seen if q in catalog}
        basic=[]
        core=basic_grading.core_catalog()
        for qid,content in catalog.items():
            if core and not basic_grading.core_question(qid):
                continue
            if content in used or "basic:"+content in known:
                continue
            used.add(content)
            basic.append(qid)
            if len(basic)==3:
                new.append(dict(ids=basic,label="基础"+label+" · 三道练习",domain="basic"))
                break
    review = []
    due = rows(db,"""SELECT item,domain,content_key,passed FROM growth_learning_reviews WHERE owner=?
        AND grade=? AND due<=? AND last_day<? AND passed<3 AND domain IN ('basic','original') ORDER BY due,item""",
        (owner,grade,day,day))
    basics = {}
    for item in due:
        if not unclaimed(db,owner,item["content_key"],"review",item["passed"]+1):
            continue
        if item["domain"]=="original" and len(review)<3:
            q=math_bank().get(item["item"])
            if q:
                review.append(dict(ids=[q["id"]],label=q["topic"]+" · 第 "+str(item["passed"]+1)+" 轮",domain="original"))
        if item["domain"]=="basic":
            # Reserve a single subject per group so the ordinary daily slot UI remains available.
            mat = basic_grading.STABLE.fullmatch(item["item"])
            subject = mat[1] if mat else "math"
            group = basics.setdefault(subject,[])
            if len(group)<3:
                group.append(item["item"])
    for subject,ids in basics.items():
        if len(ids)==3:
            review.append(dict(ids=ids,label="基础题 · 三道到期复习",domain="basic"))
    return {"new":new,"review":review}


def english_candidates(db,owner,grade,session_id=None):
    import english_engine as engine
    import growth_trial
    ctx = engine.Context(db,owner,grade)
    if not ctx.book or not ctx.settings["cap"]:
        return []
    if session_id:
        ids=[session_id]
    else:
        ids=[r[0] for r in db.execute("""SELECT id FROM english_sessions WHERE owner=? AND book=? AND cursor=0
            AND total>0 ORDER BY updated DESC LIMIT 8""",(owner,ctx.book_id))]
    result=[]
    for key in ids:
        try:
            s=engine.session(ctx,key)
        except Invalid:
            continue
        if s["cursor"] or s["paper"] or not growth_trial.use_b_english(ctx,s):
            continue
        for purpose in ("new","review"):
            selected=[]
            keys=set()
            for idx,q in enumerate(s["plan"]):
                if q.get("mode") in engine.questions.SELF or q.get("supplemental") or q["item"] not in ctx.items:
                    continue
                _,item=ctx.items[q["item"]]
                state=ctx.states.get(q["item"],{})
                ck=english_key(item)
                if ck in keys or not item.get("en") or not item.get("zh"):
                    continue
                if purpose=="new":
                    if state.get("attempts") or not ctx.settings["firstPoints"]:
                        continue
                    stage=0
                else:
                    if not ctx.settings["reviewPoints"] or not state or state["due"]>ctx.now:
                        continue
                    # The source appointment and the B reward node must both be due.
                    last=engine.memory.date_at(state["at"]).isoformat()
                    if last>=ctx.day:
                        continue
                    stage=state["stage"]+1
                    intervals=ctx.settings["intervals"]
                    if stage>=len(intervals) or stage<=engine.memory.highest_stage(state,intervals):
                        continue
                if not unclaimed(db,owner,ck,purpose,stage):
                    continue
                keys.add(ck)
                selected.append((q["item"],ck,stage,idx))
                if len(selected)==3:
                    break
            if selected:
                result.append(dict(purpose=purpose,domain="english",session=key,items=selected,
                                   label="教材 "+ctx.book_id+" · "+str(len(selected))+" 个客观知识点"))
    return result


def reserved_basic_ids(db,owner):
    return {r[0] for r in db.execute("""SELECT i.item FROM growth_learning_items i JOIN growth_learning_goals g
        ON g.id=i.goal WHERE g.owner=? AND g.day=? AND g.state='open' AND g.domain='basic'""",(owner,today()))}


def completed_today(db,owner,day=None):
    return bool(db.execute("SELECT 1 FROM growth_learning_goals WHERE owner=? AND day=? AND state='earned'",
                           (owner,day or today())).fetchone())


def document(db,owner):
    import growth_trial
    day,grade=today(),current_grade(db,owner)
    active=growth_trial.is_active(db,owner,day)
    base=dict(active=bool(active),day=day,grade=grade,goals=[],choices={"new":[],"review":[]})
    if not active:
        return base
    base["reward"]=growth_trial.price(db,owner,"learn")
    goals=rows(db,"""SELECT id,day,purpose,domain,session_key session,state,ledger FROM growth_learning_goals
        WHERE owner=? AND day=? AND state<>'cancelled' ORDER BY rowid""",(owner,day))
    for g in goals:
        g["reward"]=growth_trial.locked_price(db,owner,"learn",g["id"])
        g["items"]=rows(db,"SELECT item,seen,passed FROM growth_learning_items WHERE goal=? ORDER BY idx",(g["id"],))
    opts=math_choices(db,owner,grade,day)
    for option in english_candidates(db,owner,grade):
        opts[option["purpose"]].append({k:option[k] for k in ("session","label","domain")})
    awarded=rows(db,"SELECT proof,ledger FROM growth_learning_breakthroughs WHERE owner=? AND day=?",
                 (owner,day))
    base.update(goals=goals,choices=opts,breakthroughs=awarded)
    return base


def read(db,account,data):
    try:
        with db:
            if not db.in_transaction:
                db.execute("BEGIN")
            return 200,document(db,student_owner(db,account,data))
    except Invalid as exc:
        return exc.status,{"error":str(exc)}
    except sqlite3.OperationalError as exc:
        return busy_response(exc)


def reserve(db,owner,data,day):
    purpose=choice(data,"purpose",("new","review"))
    domain=choice(data,"domain",("original","basic","english"))
    grade=current_grade(db,owner)
    occupied=db.execute("""SELECT id FROM growth_learning_goals WHERE owner=? AND day=? AND purpose=?
        AND state<>'cancelled'""",(owner,day,purpose)).fetchone()
    require(not occupied,"今天的这类目标已预约或已完成。",409)
    token=secrets.token_hex(16)
    if domain=="english":
        key=text_value(data,"session",64)
        options=english_candidates(db,owner,grade,key)
        found=next((o for o in options if o["purpose"]==purpose),None)
        require(found,"请选择未开始答题且有符合条件客观题的新教材会话。",409)
        # A mixed worksheet is a single body of work.
        require(not db.execute("""SELECT 1 FROM growth_learning_goals WHERE owner=? AND domain='english'
            AND session_key=? AND state<>'cancelled'""",(owner,key)).fetchone(),"这组教材已有目标。",409)
        items=found["items"]
    else:
        ids=data.get("ids")
        low,high=(3,5) if domain=="basic" else (1,3)
        require(isinstance(ids,list) and low<=len(ids)<=high and all(isinstance(v,str) and len(v)<130 for v in ids)
                and len(set(ids))==len(ids),"请选择规定数量的不同题目。")
        items=[]
        units=set()
        subjects=set()
        previous_by_subject={}
        for i,qid in enumerate(ids):
            dated=basic_grading.DAILY.fullmatch(qid)
            if dated and purpose=="new":
                require(dated[1]==day,"日期基础题须从今天的题组选择。")
            if dated and purpose=="review":
                require(db.execute("SELECT 1 FROM growth_learning_reviews WHERE owner=? AND item=?",(owner,qid)).fetchone(),
                        "请使用主机已记录的到期题。",409)
            ck=math_content(qid,grade,domain)
            require(ck and ck not in units,"题目无主机判据、年级不符或与组内其他题相同。")
            units.add(ck)
            if domain=="basic":
                stable=basic_grading.STABLE.fullmatch(qid)
                subjects.add(stable[1] if stable else "math")
            stage=eligible_stage(db,owner,ck,purpose)
            if purpose=="new":
                previous=db.execute("""SELECT 1 FROM progress WHERE owner=? AND name LIKE 'attempt:%'
                    AND json_extract(value,'$.id')=? LIMIT 1""",(owner,qid)).fetchone()
                exposed=db.execute("SELECT 1 FROM growth_learning_exposures WHERE owner=? AND content_key=?",(owner,ck)).fetchone()
                require(not previous and not exposed,"这道题已有作答，不能再次作为新学。",409)
                if domain=="basic" and stable:
                    subject=stable[1]
                    if subject not in previous_by_subject:
                        catalog=basic_grading.identities(grade,subject)
                        prior=db.execute("""SELECT DISTINCT json_extract(value,'$.id') FROM progress
                            WHERE owner=? AND name GLOB 'attempt:*' AND json_extract(value,'$.id') GLOB ?""",
                            (owner,f"basic-{subject}-{grade}-*"))
                        previous_by_subject[subject]={"basic:"+catalog[q] for q, in prior if q in catalog}
                    require(ck not in previous_by_subject[subject],"相同内容已有题目记录。",409)
            require(stage is not None and unclaimed(db,owner,ck,purpose,stage),"这个阶段已结算或尚未到期。",409)
            items.append((qid,ck,stage,i))
        require(len(subjects)<=1,"请为同一科目的基础题预约一组。")
        key=f"basic-{day}-{grade}-goal-{token}" if domain=="basic" else "goal-"+token
    db.execute("INSERT INTO growth_learning_goals(id,owner,grade,day,purpose,domain,session_key,state) VALUES(?,?,?,?,?,?,?,'open')",
               (token,owner,grade,day,purpose,domain,key))
    import growth_trial
    growth_trial.lock_price(db,owner,"learn",token)
    db.executemany("INSERT INTO growth_learning_items(goal,item,content_key,stage,idx) VALUES(?,?,?,?,?)",
                   [(token,*i) for i in items])


def write(db,account,data):
    import growth_trial
    try:
        require(isinstance(data,dict),"请检查目标设置。")
        with db:
            db.execute("BEGIN IMMEDIATE")
            owner=student_owner(db,account,data)
            require(not account[2],"请由学生预约自己的学习目标。",403)
            token=text_value(data,"requestId",80)
            require(re.fullmatch("[A-Za-z0-9_-]{8,80}",token),"请求标识无效。")
            digest=sha256(json.dumps(["learning",data],sort_keys=True).encode()).hexdigest()
            if already_saved(db,account[0],token,digest):
                return 200,{"ok":True}
            require(growth_trial.is_active(db,owner),"当前账号尚未启用 B 档。",409)
            action=choice(data,"action",("reserve","cancel"))
            day=today()
            if action=="reserve":
                reserve(db,owner,data,day)
            else:
                changed=db.execute("""UPDATE growth_learning_goals SET state='cancelled' WHERE id=? AND owner=?
                    AND day=? AND state='open'""",(text_value(data,"id",64),owner,day))
                require(changed.rowcount,"只有今天尚未结算的本人目标可以撤销。",409)
            db.execute("INSERT INTO family_receipts(actor,token,fingerprint) VALUES(?,?,?)",(account[0],token,digest))
            return 200,{"ok":True}
    except Invalid as exc:
        return exc.status,{"error":str(exc)}
    except sqlite3.OperationalError as exc:
        return busy_response(exc)


def observe_item(db,goal,qid,ok,proof):
    import growth_trial
    db.execute("""UPDATE growth_learning_items SET seen=1,passed=max(passed,?),proof=CASE
        WHEN passed=0 THEN ? ELSE proof END WHERE goal=? AND item=?""",(int(ok),proof,goal["id"],qid))
    items=rows(db,"SELECT * FROM growth_learning_items WHERE goal=? ORDER BY idx",(goal["id"],))
    if not all(i["seen"] for i in items) or not any(i["passed"] for i in items):
        return
    for i in items:
        if not unclaimed(db,goal["owner"],i["content_key"],goal["purpose"],i["stage"]):
            return
    evidence=[dict(source=i["proof"],item=i["item"],stage=i["stage"]) for i in items]
    receipt=growth_trial.settle_learning(db,goal["owner"],goal["grade"],"learn:"+goal["id"],goal["day"],5,4,evidence)
    db.executemany("INSERT INTO growth_learning_claims VALUES(?,?,?,?,?)",
                   [(goal["owner"],i["content_key"],goal["purpose"],i["stage"],goal["id"]) for i in items
                    if goal["domain"]!="english" or goal["purpose"]!="review" or i["passed"]])
    db.execute("UPDATE growth_learning_goals SET state='earned',ledger=? WHERE id=? AND state='open'",(receipt,goal["id"]))
    from growth_budget import sync_subject
    sync_subject(db,goal["owner"],goal["id"])
    return receipt


def breakthrough(db,owner,grade,key,proof):
    """Record verified first mastery once, including a day where the single bonus was already used."""
    import growth_trial
    day=today()
    record=db.execute("INSERT OR IGNORE INTO growth_learning_breakthroughs VALUES(?,?,?,?,NULL)",(owner,key,day,proof))
    if not record.rowcount or db.execute("""SELECT 1 FROM growth_learning_breakthroughs
        WHERE owner=? AND day=? AND ledger IS NOT NULL""",(owner,day)).fetchone():
        return None
    receipt=growth_trial.settle_learning(db,owner,grade,"break:"+key,day,0,3,[{"source":proof,"concept":key}])
    db.execute("UPDATE growth_learning_breakthroughs SET ledger=? WHERE owner=? AND content_key=?",(receipt,owner,key))
    return receipt


def observe_math(db,owner,name):
    """Call only after a newly accepted progress row, in its write transaction."""
    import growth_trial
    if not growth_trial.is_active(db,owner):
        return
    row=db.execute("SELECT value FROM progress WHERE owner=? AND name=?",(owner,name)).fetchone()
    if not row:
        return
    a=json.loads(row[0])
    day=today()
    if (a.get("day")!=day or a.get("growthDay")!=day or a.get("growthPolicy")!="B" or a.get("inkPending")
            or not isinstance(a.get("input"),str)):
        return
    grade,qid=a["grade"],a["id"]
    domain="basic" if qid.startswith("basic-") else "original"
    if domain=="basic" and not a.get("basicVerified"):
        return
    ck=math_content(qid,grade,domain)
    if ck is None:
        return
    fresh=db.execute("INSERT OR IGNORE INTO growth_learning_seen VALUES(?,?)",(owner,name))
    if not fresh.rowcount:
        return
    ok=bool(a["ok"])
    if domain=="original":
        from growth_journey import math_bank
        ok=matches(a["input"],math_bank()[qid]["answer"])
    review=db.execute("""SELECT due,passed,last_day FROM growth_learning_reviews WHERE owner=? AND content_key=?""",
                      (owner,ck)).fetchone()
    db.execute("INSERT OR IGNORE INTO growth_learning_exposures VALUES(?,?,?)",(owner,ck,a["key"]))
    first_session,=db.execute("SELECT session_key FROM growth_learning_exposures WHERE owner=? AND content_key=?",(owner,ck)).fetchone()
    goals=rows(db,"""SELECT g.*,i.seen,i.stage FROM growth_learning_goals g JOIN growth_learning_items i ON i.goal=g.id
        WHERE g.owner=? AND g.session_key=? AND g.day=? AND g.grade=? AND i.item=? AND g.state='open'""",
        (owner,a["key"],day,grade,qid))
    if goals:
        g=goals[0]
        valid = (first_session==g["session_key"]) if g["purpose"]=="new" else (
            g["seen"] or (review and review[0]<=day and review[2]<day and review[1]+1==g["stage"]))
        if valid:
            observe_item(db,g,qid,ok,name)
    if review and review[1]==3:
        return
    if not ok:
        stage=0
    elif review and review[0]<=day and review[2]<day and a.get("tryNo",1)==1:
        stage=review[1]+1
    else:
        return
    due=(date.fromisoformat(day)+timedelta(days=(1,3,7,7)[stage])).isoformat()
    db.execute("""INSERT INTO growth_learning_reviews(owner,content_key,item,grade,domain,due,passed,last_day)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,content_key) DO UPDATE SET item=excluded.item,
        due=excluded.due,passed=excluded.passed,last_day=excluded.last_day,grade=excluded.grade""",
        (owner,ck,qid,grade,domain,due,stage,day))
    if stage==3:
        breakthrough(db,owner,grade,ck,name)


def observe_english(db,owner,session,idx):
    """Called after the server has stored the graded answer. Only a reserved session can match."""
    import growth_trial
    if not growth_trial.is_active(db,owner):
        return
    result=rows(db,"""SELECT g.*,i.stage,a.item,a.correct,a.hint,a.skipped,a.reviewed,a.introduced,
        json_extract(a.feedback,'$.reviewNode') reviewNode FROM growth_learning_goals g
        JOIN growth_learning_items i ON i.goal=g.id JOIN english_answers a ON a.owner=g.owner
        AND a.session=g.session_key AND a.idx=i.idx AND a.item=i.item WHERE g.owner=? AND g.day=?
        AND g.session_key=? AND i.idx=? AND g.state='open'""",(owner,today(),session,idx))
    if result:
        r=result[0]
        eligible=r["introduced"] if r["purpose"]=="new" else (r["reviewed"] and r["stage"]==r["reviewNode"])
        if eligible and not r["skipped"] and r["correct"] is not None:
            return observe_item(db,r,r["item"],r["correct"] and not r["hint"],f"english:{session}:{idx}")
