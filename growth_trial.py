"""Family policy consent and economic limits. All dates use the family host's Beijing day."""
from datetime import date, timedelta
from hashlib import sha256
import json
import sqlite3
import activity_rewards as awards

from admin_console import audit
from family_growth import Invalid, busy_response, current_grade, ledger, require, student_owner
from homework import today


SCHEMA = """
CREATE TABLE IF NOT EXISTS growth_enrolments(
 owner TEXT PRIMARY KEY REFERENCES users(id), start_day TEXT NOT NULL,
 actor TEXT NOT NULL REFERENCES users(id), approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS growth_english_contracts(
 session TEXT PRIMARY KEY REFERENCES english_sessions(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS growth_trial_claims(
 owner TEXT NOT NULL REFERENCES users(id), claim_key TEXT NOT NULL, kind TEXT NOT NULL,
 grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 8), budget_day TEXT NOT NULL,
 period TEXT NOT NULL, points INTEGER NOT NULL, xp INTEGER NOT NULL, evidence TEXT NOT NULL,
 ledger INTEGER UNIQUE REFERENCES family_ledger(id), PRIMARY KEY(owner,claim_key));
CREATE INDEX IF NOT EXISTS growth_trial_quota ON growth_trial_claims(owner,kind,period);
CREATE TABLE IF NOT EXISTS growth_stage_contracts(
 goal INTEGER PRIMARY KEY REFERENCES growth_goals(id), owner TEXT NOT NULL REFERENCES users(id),
 grade INTEGER NOT NULL, week TEXT NOT NULL, finished TEXT, days TEXT, UNIQUE(owner,week));
"""


def initialize(db):
    db.executescript(SCHEMA)
    if "uses_slot" not in {r[1] for r in db.execute("PRAGMA table_info(growth_trial_claims)")}:
        db.execute("ALTER TABLE growth_trial_claims ADD COLUMN uses_slot INTEGER")
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='english_sessions'").fetchone():
        db.execute("""CREATE TRIGGER IF NOT EXISTS growth_english_sign AFTER INSERT ON english_sessions
            WHEN EXISTS(SELECT 1 FROM growth_enrolments WHERE owner=NEW.owner
                        AND start_day<=date(NEW.updated,'unixepoch','+8 hours'))
            BEGIN INSERT INTO growth_english_contracts VALUES(NEW.id); END""")


def is_active(db, owner, day=None):
    return bool(db.execute("SELECT 1 FROM growth_enrolments WHERE owner=? AND start_day<=?",
                           (owner,day or today())).fetchone())


def use_b_english(ctx, session):
    return bool(session and ctx.db.execute("""SELECT 1 FROM growth_english_contracts c
        JOIN english_sessions s ON s.id=c.session WHERE s.owner=? AND c.session=?""",
        (ctx.owner,session["id"])).fetchone())


def monday(day):
    d = date.fromisoformat(day)
    return (d - timedelta(days=d.weekday())).isoformat()


def reserve_stage(db,owner,goal,target,day):
    if 2<=target<=7 and is_active(db,owner,day):
        created=db.execute("INSERT OR IGNORE INTO growth_stage_contracts(goal,owner,grade,week) VALUES(?,?,?,?)",
                           (goal,owner,current_grade(db,owner),monday(day)))
        if created.rowcount:
            lock_price(db,owner,"stage",goal)


def finish_stage(db,owner,goal,days,day):
    contract = db.execute("SELECT week FROM growth_stage_contracts WHERE goal=? AND owner=?",
                          (goal["id"],owner)).fetchone()
    if not contract:
        return
    if goal["kind"]=="life":
        found = db.execute("""SELECT c.day FROM family_checkins c JOIN family_tasks t ON t.id=c.task
            WHERE t.owner=? AND c.status='approved' AND t.category IN ('chore','habit')
            AND t.growthPolicy='B1' AND t.settlementSource='household' AND c.day>=?""",(owner,goal["started"]))
    elif goal["kind"]=="math":
        found = db.execute("""SELECT json_extract(r.value,'$.growthDay') FROM progress p
            JOIN progress r ON r.owner=p.owner AND r.name='growth-math:'||p.name WHERE p.owner=?
            AND p.name LIKE 'attempt:%' AND json_extract(r.value,'$.growthVerified')=1
            AND json_extract(p.value,'$.id') NOT LIKE 'basic-%' AND json_extract(p.value,'$.ok')=1""",(owner,))
    elif goal["kind"]=="english":
        found = db.execute("""SELECT a.day FROM english_answers a JOIN growth_english_contracts c ON c.session=a.session
            WHERE a.owner=? AND a.day>=? AND a.skipped=0 AND a.correct IS NOT NULL""",(owner,goal["started"]))
    else:
        # Only the independently checked textbook branch currently has a host-dated review receipt.
        found = db.execute("""SELECT a.day FROM english_answers a JOIN growth_english_contracts c ON c.session=a.session
            WHERE a.owner=? AND a.day>=? AND a.reviewed=1 AND a.skipped=0 AND a.correct=1 AND a.hint=0""",
            (owner,goal["started"]))
    verified = sorted(set(days).intersection(d for d, in found))
    if len(verified)>=2:
        db.execute("UPDATE growth_stage_contracts SET finished=?,days=? WHERE goal=?",
                   (day,json.dumps(verified),goal["id"]))


def reflect_stage(db,owner,week,note,day):
    # A new reflection can close a completed stage. The immutable claim prevents duplicate awards.
    if not note.strip() or week!=monday(day):
        return
    row = db.execute("""SELECT goal,grade,week,days FROM growth_stage_contracts
        WHERE owner=? AND finished BETWEEN ? AND ? AND days IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM growth_trial_claims WHERE owner=? AND claim_key='stage:'||goal)
        ORDER BY goal LIMIT 1""",(owner,week,day,owner)).fetchone()
    if row:
        goal,grade,locked_week,days = row
        # Use the original budget week across pauses. Dates and text remain in their source records.
        settle_learning(db,owner,grade,"stage:"+str(goal),locked_week,5,5,
                        {"goal":goal,"days":json.loads(days),"page":week})


TERMS = {"learn":(5,4,2,"学习小目标"), "break":(0,3,1,"学习突破"), "stage":(5,5,1,"周挑战")}


def price(db,owner,kind):
    p,xp=TERMS[kind][:2]
    return awards.price(db,owner,"trial."+kind,p,xp)


def locked_price(db,owner,kind,ref):
    agreed=awards.saved(db,owner,"trial."+kind,ref)
    return agreed or dict(points=TERMS[kind][0],xp=TERMS[kind][1],stars=0)


def lock_price(db,owner,kind,ref):
    awards.lock(db,owner,"trial."+kind,ref,price(db,owner,kind))


def settle_learning(db,owner,grade,claim_key,budget_day,points,xp,evidence):
    """Called by a trusted evidence handler under its write lock. Zero-entitlement claims stay closed."""
    kind = claim_key.partition(":")[0]
    if not db.in_transaction or kind not in TERMS or (points,xp) != TERMS[kind][:2]:
        raise ValueError("无效的成长结算")
    prior = db.execute("SELECT ledger FROM growth_trial_claims WHERE owner=? AND claim_key=?",
                       (owner,claim_key)).fetchone()
    if prior is not None:
        return prior[0]
    if not is_active(db,owner,budget_day) or budget_day > today():
        return None
    period = monday(budget_day) if kind=="stage" else budget_day
    used, = db.execute("""SELECT count(*) FROM growth_trial_claims WHERE owner=? AND kind=?
        AND period=? AND coalesce(uses_slot,ledger IS NOT NULL)""",(owner,kind,period)).fetchone()
    cap,title = TERMS[kind][2:]
    row_id = None
    rate=(price(db,owner,kind) if kind=="break" else locked_price(db,owner,kind,claim_key.partition(":")[2]))
    if used < cap and any(rate.values()):
        ledger(db,owner,owner,today(),title,"B1 · "+budget_day,rate["points"],grade,rate["xp"],stars=rate["stars"])
        row_id, = db.execute("SELECT last_insert_rowid()").fetchone()
    db.execute("""INSERT INTO growth_trial_claims(owner,claim_key,kind,grade,budget_day,period,points,xp,evidence,ledger,uses_slot)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""",(owner,claim_key,kind,grade,budget_day,period,rate["points"] if row_id else 0,
                rate["xp"] if row_id else 0,json.dumps(evidence,sort_keys=True,ensure_ascii=False),row_id,int(used<cap)))
    return row_id


def preview(db, owner):
    from growth_journey import preview as history
    from reward_wallet import grade_wallet
    day = today()
    report = history(db,owner,day)
    row = db.execute("SELECT start_day FROM growth_enrolments WHERE owner=?",(owner,)).fetchone()
    next_day = (date.fromisoformat(monday(day)) + timedelta(days=7)).isoformat()
    pending, = db.execute("SELECT count(*) FROM english_sessions WHERE owner=? AND cursor<total",(owner,)).fetchone()
    gaps = []
    for grade,slot in db.execute("""SELECT CAST(substr(name,10,1) AS INTEGER),max(CAST(substr(name,12) AS INTEGER))
        FROM progress WHERE owner=? AND name GLOB 'exchange:[1-8]:[0-9]*' GROUP BY substr(name,10,1)""",(owner,)):
        if slot>grade_wallet(db,owner,grade)["redeemed"]:
            gaps.append(grade)
    state = "A" if not row else ("B1" if row[0]<=day else "scheduled")
    info = dict(owner=owner,day=day,nextStart=next_day,start=row[0] if row else None,state=state,
                report=report,openEnglish=pending,exchangeGaps=gaps)
    info["review"] = sha256(json.dumps(info,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    return info


def manage(db, account, data, write=False):
    try:
        require(account and account[2],"仅家长可调整试点。",403)
        with db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            owner = student_owner(db,account,data)
            result = preview(db,owner)
            if write:
                require(data.get("review")==result["review"],"预演或状态已更新，请重新核对后确认。",409)
                if data.get("action")=="schedule":
                    require(result["state"]=="A" and data.get("agreed") is True,"请确认试点约定。",409)
                    require(result["report"]["standardEnglish"],"英语自定义计奖尚未映射，继续沿用原协议。",409)
                    require(not result["exchangeGaps"],"旧换星序号与实付不符，核对历史前继续沿用 A 档。",409)
                    db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES(?,?,?)",
                               (owner,result["nextStart"],account[0]))
                    audit(db,account[0],"预约 B1 成长试点",owner,result["nextStart"])
                elif data.get("action")=="cancel":
                    require(result["state"]=="scheduled","只有尚未生效的试点可撤销。",409)
                    db.execute("DELETE FROM growth_enrolments WHERE owner=?",(owner,))
                    audit(db,account[0],"撤销 B1 成长试点",owner,result["start"])
                else:
                    raise Invalid(400,"无效的试点操作。")
                result = preview(db,owner)
            return 200,result
    except Invalid as exc:
        return exc.status,{"error":str(exc)}
    except sqlite3.OperationalError as exc:
        return busy_response(exc)
