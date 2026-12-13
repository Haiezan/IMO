"""Read models for the authenticated family administration console."""
from datetime import date, datetime, time, timedelta, timezone
import csv
import io
import json

BEIJING = timezone(timedelta(hours=8))
PENDING_HOMEWORK = "ai_graded=0 AND parent_score IS NULL"
SCHEMA = """
CREATE TABLE IF NOT EXISTS account_labels(owner TEXT PRIMARY KEY REFERENCES users(id));
CREATE TABLE IF NOT EXISTS admin_audit(id INTEGER PRIMARY KEY, actor TEXT REFERENCES users(id),
    action TEXT NOT NULL, target TEXT, detail TEXT NOT NULL, stamp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS call_links(call_id INTEGER PRIMARY KEY REFERENCES model_calls(id),
    batch TEXT NOT NULL, question TEXT);
CREATE INDEX IF NOT EXISTS call_links_batch ON call_links(batch);
"""


def rows(db, sql, args=()):
    cursor = db.execute(sql, args)
    keys = [item[0] for item in cursor.description]
    return [dict(zip(keys, row)) for row in cursor]


def period(params):
    today = datetime.now(BEIJING).date()
    days = params.get("days", "7")
    if days == "custom":
        start, end = (date.fromisoformat(params[k]) for k in ("start", "end"))
        if end < start:
            raise ValueError
    elif days in ("1", "7", "30", "0"):
        start = today - timedelta(days=int(days)-1) if days != "0" else None
        end = today
    else:
        raise ValueError
    def midnight(day):
        return int(datetime.combine(day, time(), BEIJING).timestamp())
    return (midnight(start) if start else 0, midnight(end + timedelta(days=1)),
            [start.isoformat() if start else "", end.isoformat()])


def page_number(params):
    page = int(params.get("page", 1))
    if not 1 <= page <= 10000000:
        raise ValueError
    return page


def accounts(db, params):
    today = datetime.now(BEIJING).date()
    since = (today - timedelta(days=6)).isoformat()
    base = """WITH activity AS (
        SELECT owner,json_extract(value,'$.day') AS day,json_extract(value,'$.ok') AS ok,
            json_extract(value,'$.inkPending') AS pending
        FROM progress WHERE name LIKE 'attempt:%'
    ), accounts AS (
        SELECT u.id,u.name,u.grade,c.student_name AS studentName,coalesce(photo.allowed,0) AS allowPhoto,coalesce(c.version,0) AS profileVersion,CASE WHEN a.owner IS NOT NULL THEN 'admin'
            WHEN l.owner IS NOT NULL THEN 'test' ELSE 'student' END AS role,
            MAX(day) AS lastDay,COUNT(CASE WHEN day BETWEEN ? AND ? THEN 1 END) AS attempts,
            COUNT(CASE WHEN day BETWEEN ? AND ? AND ok THEN 1 END) AS correct,
            COUNT(CASE WHEN day BETWEEN ? AND ? AND pending THEN 1 END) AS pending,
            COUNT(CASE WHEN day=? THEN 1 END) AS todayAttempts
        FROM users u LEFT JOIN administrators a ON a.owner=u.id LEFT JOIN account_labels l ON l.owner=u.id
        LEFT JOIN profile_photo_access photo ON photo.owner=u.id LEFT JOIN student_profile_controls c ON c.owner=u.id LEFT JOIN activity t ON t.owner=u.id GROUP BY u.id)
        SELECT * FROM accounts WHERE instr(lower(name || char(10) || coalesce(studentName,'')),lower(?))>0"""
    args = [since, today.isoformat()] * 3 + [today.isoformat(), params.get("search","")]
    for key in ("role","grade","id"):
        if params.get(key):
            base += f" AND {key}=?"
            args.append(params[key])
    if params.get("active"):
        base += " AND todayAttempts>0"
    order = {"name":"name COLLATE NOCASE","recent":"lastDay DESC,name","attempts":"attempts DESC,name"}.get(params.get("sort"),"lastDay DESC,name")
    total = db.execute("SELECT COUNT(*) FROM ("+base+")", args).fetchone()[0]
    return dict(items=rows(db,base+" ORDER BY "+order+" LIMIT 25 OFFSET ?",[*args,(page_number(params)-1)*25]),total=total)


def pending_reviews(db):
    """All outstanding work, including older submissions, for ordinary students."""
    return rows(db, f"""WITH pending(owner,kind) AS (
        SELECT t.owner,'checkin' FROM family_checkins c JOIN family_tasks t ON t.id=c.task
            WHERE c.status='pending'
        UNION ALL SELECT owner,'homework' FROM homework_checkins WHERE {PENDING_HOMEWORK}
        UNION ALL SELECT owner,'ink' FROM progress
            WHERE name LIKE 'attempt:%' AND json_extract(value,'$.inkPending')=1
        UNION ALL SELECT buyer,'redemption' FROM family_redemptions WHERE status='pending'
    )
    SELECT u.id,u.name,s.student_name AS studentName,u.grade,
        sum(p.kind='checkin') AS checkins,sum(p.kind='homework') AS homework,
        sum(p.kind='ink') AS ink,sum(p.kind='redemption') AS redemptions
    FROM pending p JOIN users u ON p.owner=u.id
    LEFT JOIN student_profile_controls s ON s.owner=u.id
    WHERE NOT EXISTS (SELECT 1 FROM administrators WHERE owner=u.id)
      AND NOT EXISTS (SELECT 1 FROM account_labels WHERE owner=u.id)
    GROUP BY u.id ORDER BY count(*) DESC,u.name COLLATE NOCASE,u.id""")


METRICS = """COUNT(c.id) calls,COUNT(CASE WHEN status='failed' THEN 1 END) failed,
 COUNT(CASE WHEN status='truncated' THEN 1 END) truncated,SUM(input_tokens) input,SUM(output_tokens) output,
 SUM(cached_tokens) cached,COUNT(input_tokens) inputKnown,COUNT(output_tokens) outputKnown,COUNT(cached_tokens) cachedKnown,
 SUM(CASE WHEN cached_tokens IS NOT NULL THEN input_tokens END) cacheBase,
 SUM(CASE WHEN input_tokens IS NOT NULL THEN cached_tokens END) cacheHits"""
DETAIL = """SELECT c.id,c.owner,u.name,c.provider,c.model,c.feature,c.status,c.finished,c.elapsed_ms,
 c.input_tokens input,c.output_tokens output,c.cached_tokens cached,l.batch,l.question,
 (SELECT machine FROM model_machines WHERE call_id=c.id) machine
 FROM model_calls c JOIN users u ON u.id=c.owner LEFT JOIN call_links l ON l.call_id=c.id """


def usage(db, params, export=False):
    start,end,dates = period(params)
    clauses = ["c.finished>=?", "c.finished<?"]
    args = [start,end]
    for key in ("owner","provider","feature","model","status"):
        if params.get(key):
            clauses.append(f"c.{key}=?")
            args.append(params[key])
    condition = " AND ".join(clauses)
    detail = DETAIL+" WHERE "+condition+" ORDER BY c.finished DESC,c.id DESC"
    if export:
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(["统计起日","统计止日","账号","提供方","模型","用途","结果","北京时间","耗时(ms)","输入 Token","输出 Token","缓存命中 Token","调用 ID","服务机器"])
        for r in rows(db, detail, args):
            cells = [dates[0] or "全部",dates[1],r["name"],r["provider"],r["model"],r["feature"],r["status"],
                     datetime.fromtimestamp(r["finished"],BEIJING).isoformat(),r["elapsed_ms"],r["input"],r["output"],r["cached"],r["id"],r["machine"]]
            writer.writerow(["'"+v if isinstance(v,str) and v.lstrip().startswith(("=","+","-","@")) else v for v in cells])
        return stream.getvalue().encode("utf-8-sig")
    base = " FROM model_calls c WHERE "+condition
    account_args = args.copy()
    account_sql = f"SELECT u.id,u.name,{METRICS} FROM users u LEFT JOIN model_calls c ON c.owner=u.id AND "+condition
    if params.get("owner"):
        account_sql += " WHERE u.id=?"
        account_args.append(params["owner"])
    return dict(dates=dates,total=rows(db,"SELECT "+METRICS+base,args)[0],
        accounts=rows(db,account_sql+" GROUP BY u.id ORDER BY calls DESC,u.name",account_args),
        models=rows(db,"SELECT provider,model,"+METRICS+base+" GROUP BY provider,model ORDER BY calls DESC",args),
        trend=rows(db,"SELECT date(finished,'unixepoch','+8 hours') day,COUNT(*) calls"+base+" GROUP BY day ORDER BY day",args),
        items=rows(db,detail+" LIMIT 25 OFFSET ?",[*args,(page_number(params)-1)*25]))


def audit(db, actor, action, target, detail):
    db.execute("INSERT INTO admin_audit(actor,action,target,detail,stamp) VALUES(?,?,?,?,unixepoch())",
               (actor,action,target,detail))


def read(db, name, params):
    if name == "game-time":
        import game_time
        return game_time.read(db, params.get("id"))
    if name == "homework":
        from homework import FIELDS, with_rates
        where = " FROM homework_checkins WHERE owner=?"
        args = [params.get("id")]
        if params.get("level"):
            where += " AND grade=?"
            args.append(params["level"])
        if params.get("status") == "pending":
            where += " AND " + PENDING_HOMEWORK
        items = rows(db,"SELECT "+FIELDS+where+" ORDER BY day DESC,slot DESC LIMIT 25 OFFSET ?",
                     [*args,(page_number(params)-1)*25])
        for item in items:
            with_rates(item)
        return dict(total=db.execute("SELECT COUNT(*)"+where,args).fetchone()[0], items=items)
    if name == "accounts":
        return accounts(db,params)
    if name == "config":
        from explanation import CODEX_MODEL, MODEL
        return dict(codex=CODEX_MODEL,local=MODEL)
    if name == "options":
        return dict(users=rows(db,"SELECT id,name FROM users ORDER BY name"),
                    models=rows(db,"SELECT DISTINCT provider,model FROM model_calls ORDER BY provider,model"),
                    features=[r[0] for r in db.execute("SELECT DISTINCT feature FROM model_calls ORDER BY feature")])
    if name == "history":
        base = """WITH records AS (SELECT name,stamp,value,json_extract(value,'$.id') q,
            json_extract(value,'$.ok') ok,json_extract(value,'$.day') day,json_extract(value,'$.grade') grade
            FROM progress WHERE owner=? AND name LIKE 'attempt:%')
            SELECT name,value FROM records WHERE 1=1"""
        args=[params.get("id")]
        if params.get("result") == "0":
            base+=" AND coalesce(json_extract(value,'$.inkPending'),0)=0"
        if params.get("ink") == "pending":
            base+=" AND json_extract(value,'$.inkPending')=1"
        elif params.get("ink") == "all":
            base+=" AND json_type(value,'$.ink')='array'"
        for key,clause in (("level","grade=CAST(? AS INTEGER)"),("from","day>=?"),("to","day<=?"),("result","ok=CAST(? AS INTEGER)")):
            if params.get(key):
                base+=" AND "+clause
                args.append(params[key])
        subject=params.get("subject")
        if subject in ("en","zh","life"):
            base+=" AND q LIKE ?"
            args.append("basic-"+subject+"-%")
        elif subject=="math":
            base+=" AND q NOT LIKE 'basic-en-%' AND q NOT LIKE 'basic-zh-%' AND q NOT LIKE 'basic-life-%'"
        total=db.execute("SELECT COUNT(*) FROM ("+base+")",args).fetchone()[0]
        page = [(name,json.loads(value)) for name,value in db.execute(
            base+" ORDER BY stamp DESC,name DESC LIMIT 25 OFFSET ?",[*args,(page_number(params)-1)*25])]
        questions = {a["id"] for _,a in page}
        amounts = {}
        if questions:
            from collections import defaultdict
            from growth_math import economic_attempt
            from reward_wallet import practice_awards
            marks = ",".join("?" for _ in questions)
            history = db.execute(f"""SELECT p.name,p.value,r.value FROM progress p LEFT JOIN progress r
                ON r.owner=p.owner AND r.name='growth-math:'||p.name
                WHERE p.owner=? AND p.name LIKE 'attempt:%' AND json_extract(p.value,'$.id') IN ({marks})
                ORDER BY p.stamp,p.name""", (params["id"],*questions))
            per_grade = defaultdict(list)
            for name, raw, receipt in history:
                a = economic_attempt(raw,receipt)
                if a.get("grade") in range(1,9):
                    per_grade[a["grade"]].append(dict(a, row_name=name))
            for grade, records in per_grade.items():
                for a,_,_,points,stars in practice_awards(records,grade):
                    amounts[a["row_name"]] = dict(points=points,stars=stars,xp=a.get("growthXp",0))
        zero = dict(points=0,stars=0,xp=0)
        return dict(total=total,items=[{**a,**amounts.get(name,zero),"rowName":name} for name,a in page])
    if name == "usage":
        return usage(db,params)
    if name == "call":
        result=rows(db,DETAIL+" WHERE c.id=?",(params.get("id"),))
        if not result:
            return {}
        r=result[0]
        r["related"]=rows(db,"SELECT call_id id FROM call_links WHERE batch=? ORDER BY call_id",(r["batch"],))
        return r
    if name == "lesson":
        import review_cards
        return review_cards.history(db,(params.get("owner"),params.get("question")))
    if name == "dashboard":
        today=datetime.now(BEIJING).date().isoformat()
        english = db.execute("SELECT count(*) FROM english_answers WHERE day=? AND skipped=0",(today,)).fetchone()[0]
        counts=rows(db,"""SELECT COUNT(*) attempts,COUNT(DISTINCT owner) students FROM progress
            WHERE name LIKE 'attempt:%' AND json_extract(value,'$.day')=?""",(today,))[0]
        return dict(**counts, english=english, usage=usage(db,{"days":"1"})["total"],recent=accounts(db,{"active":"1"})["items"][:8],
                    failures=usage(db,{"days":"1","status":"failed"})["items"][:8],today=today,
                    reviews=pending_reviews(db))
    if name == "audit":
        return dict(total=db.execute("SELECT COUNT(*) FROM admin_audit").fetchone()[0],
            items=rows(db,"""SELECT a.action,a.detail,a.stamp,u.name actor,t.name target FROM admin_audit a
                JOIN users u ON a.actor=u.id LEFT JOIN parent_student_labels t ON t.id=a.target ORDER BY a.id DESC LIMIT 25 OFFSET ?""",
                ((page_number(params)-1)*25,)))
    raise KeyError(name)

