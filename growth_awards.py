"""Reconcile display-only achievements with verified historical records for one child."""
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import json
import sqlite3

from family_growth import Invalid, busy_response, require, student_owner
from homework import today
from practice_rewards import awarded_attempts
from progress_validation import matches
import skyline
import skyline_honors


SCHEMA = """
CREATE TABLE IF NOT EXISTS growth_awards(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), series TEXT NOT NULL, stage INTEGER NOT NULL,
 grade INTEGER NOT NULL CHECK(grade BETWEEN 0 AND 8), period TEXT NOT NULL, rule_version INTEGER NOT NULL,
 first_earned TEXT NOT NULL, current_proof TEXT NOT NULL, witness TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
 UNIQUE(owner,series,stage,grade,period));
CREATE TABLE IF NOT EXISTS growth_award_history(
 id INTEGER PRIMARY KEY, award INTEGER NOT NULL REFERENCES growth_awards(id), action TEXT NOT NULL,
 changed_at TEXT NOT NULL, proof_day TEXT NOT NULL, witness TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS growth_award_changes ON growth_award_history(award,id);
CREATE TABLE IF NOT EXISTS growth_award_origins(
 award INTEGER PRIMARY KEY REFERENCES growth_awards(id), grade INTEGER NOT NULL, first_earned TEXT NOT NULL,
 proof_day TEXT NOT NULL, witness TEXT NOT NULL, active INTEGER NOT NULL,
 retained INTEGER NOT NULL DEFAULT 0 CHECK(retained IN (0,1)));
"""


@dataclass(frozen=True)
class Rule:
    key: str
    category: str
    scope: str
    condition: str
    stages: tuple


# Stage IDs are permanent. Append revised thresholds to the tuple so a receipt
# can always be checked against the threshold in effect when it was earned.
RULES = (
    Rule("review.math", "数学", "account", "不同原题曾答错，按到期日分别首试通过三轮",
         ((1,(1,),"重逢一道题","普通"),(5,(5,),"错题再会","稀有"),(20,(20,),"反思手记","史诗"))),
    Rule("oral.topics", "英语", "account", "不同口语主题已结课，四项评分合计至少 4 分",
         ((3,(3,),"用英语聊三件事","稀有"),)),
    Rule("active.days", "习惯", "account", "按天累计经核对的原题、教材客观练习、达标口语或已确认家庭任务",
         ((7,(7,),"七日成长","普通"),(30,(30,),"一个月的足迹","稀有"),(100,(100,),"百日探索","史诗"))),
    Rule("chore.weeks", "生活", "account", "不同自然周各有一次已确认家务",
         ((4,(4,),"四周有我","稀有"),)),
    Rule("journal.year", "成长回顾", "year", "在本年度成长页写下一段自己的回顾",
         ((1,(1,),"年度成长之星","传奇"),)),
)


def initialize(db):
    db.executescript(SCHEMA)


def valid_day(value, end):
    if not isinstance(value,str) or not ("2000-01-01" <= value <= end):
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def observations(db, owner, end, *, math_events=None):
    from growth_journey import math_bank
    facts = defaultdict(dict)

    def note(series, grade, period, distinct, day, label):
        key = (series,grade,period)
        first = facts[key].get(distinct)
        if first is None or (day,label) < first:
            facts[key][distinct] = (day,label)

    def active(day, label, confirmed=None):
        note("active.days",0,"",day,confirmed or day,label)

    bank = math_bank()
    def attempts():
        for qid,grade,day,answer,key,number,pending in db.execute("""SELECT json_extract(value,'$.id'),
                json_extract(value,'$.grade'),json_extract(value,'$.day'),json_extract(value,'$.input'),
                json_extract(value,'$.key'),json_extract(value,'$.tryNo'),json_extract(value,'$.inkPending')
                FROM progress WHERE owner=? AND name LIKE 'attempt:%' AND json_valid(value)
                AND json_extract(value,'$.id') NOT LIKE 'basic-%' ORDER BY stamp,name""",(owner,)):
            q = bank.get(qid)
            if not q or grade != q["grade"] or not isinstance(answer,str) or not isinstance(key,str) or pending or not valid_day(day,end):
                continue
            if math_events is not None:
                math_events.append((day,qid,key))
            active(day, f"{grade} 年级 · 原题 {qid}")
            yield dict(id=qid,grade=grade,day=day,key=key,tryNo=number,ok=matches(answer,q["answer"]))

    def mastered(row):
        note("review.math",0,"",row["id"],row["day"],f"{row['grade']} 年级 · 已复习原题 {row['id']}")

    for _ in awarded_attempts(attempts(), on_mastered=mastered):
        pass
    for day, book, item in db.execute("""SELECT day,book,item FROM english_answers WHERE owner=?
            AND skipped=0 AND correct IS NOT NULL AND day<=? GROUP BY day,book,item""",(owner,end)):
        if valid_day(day,end):
            active(day,f"教材客观练习 · {book} / {item}")
    for lesson,grade,topic,day,scores in db.execute("""SELECT id,grade,topic,
            coalesce(json_extract(review,'$.completedOn'),day),json_extract(review,'$.scores')
            FROM oral_lessons WHERE owner=? AND review IS NOT NULL AND json_valid(review)""",(owner,)):
        values = json.loads(scores) if isinstance(scores,str) and scores.startswith("[") else None
        if (not valid_day(day,end) or not isinstance(values,list) or len(values)!=4 or
                any(type(s) is not int or not 0<=s<=2 for s in values) or sum(values)<4 or not 1<=grade<=8):
            continue
        # A legacy free-talk slot counts as one topic. Don't infer additional
        # distinct themes from a student's text or from teacher-generated titles.
        from oral import TOPICS
        topic_key=TOPICS[grade-1][topic] if topic in (0,1) else topic
        label = f"口语结课 · {grade} 年级 · 话题 {topic_key} · 记录 {lesson}"
        note("oral.topics",0,"",topic_key,day,label)
        active(day,label)
    for tid,day,approved,category,title in db.execute("""SELECT t.id,c.day,c.approvedOn,t.category,t.title
            FROM family_tasks t JOIN family_checkins c ON c.task=t.id WHERE t.owner=? AND c.status='approved'""",(owner,)):
        if not valid_day(day,end):
            continue
        if valid_day(approved,end):
            active(day,f"{day} · 已确认任务 {title}",max(day,approved))
        if category=="chore":
            d = date.fromisoformat(day)
            monday = (d-timedelta(days=d.weekday())).isoformat()
            # Without a known approval date the household record remains visible,
            # but an exact unlock day for this award cannot be established.
            if valid_day(approved,end):
                note("chore.weeks",0,"",monday,max(day,approved),f"{day} · 已确认家务 {title}（任务 {tid}）")
    for start,updated in db.execute("""SELECT start,updated FROM growth_pages WHERE owner=?
            AND period='year' AND role='student' AND trim(note)<>''""", (owner,)):
        if valid_day(updated,end) and valid_day(start,end):
            note("journal.year",0,start[:4],start,updated,f"{start[:4]} 年 · 我的成长册")
    return facts


def game_keepsakes(db, owner):
    result = []
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='metro_honors'").fetchone():
        for title,grade,day in db.execute("SELECT badge,grade,day FROM metro_honors WHERE owner=? ORDER BY rowid",(owner,)):
            result.append(dict(title=title,grade=grade,source="地铁之城",unlockedOn=day))
    from speed_chase import BADGES as chase_badges
    for badge,grade,day in db.execute("SELECT badge,grade,day FROM chase_badges WHERE owner=? ORDER BY day,badge",(owner,)):
        if badge in chase_badges:
            result.append(dict(title=chase_badges[badge][0],grade=grade,source="生死时速",unlockedOn=day))
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='magic_badges'").fetchone():
        from magic_policy import BADGES
        for badge,grade,day in db.execute("SELECT badge,grade,day FROM magic_badges WHERE owner=? ORDER BY day,badge",(owner,)):
            if badge in BADGES:
                result.append(dict(title=BADGES[badge],grade=grade,source="神笔马良",unlockedOn=day))
    if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='partner_badges'").fetchone():
        from partner_game import BADGES as partner_badges
        for badge,grade,day in db.execute("SELECT badge,grade,day FROM partner_badges WHERE owner=? ORDER BY day,badge",(owner,)):
            if badge in partner_badges:
                result.append(dict(title=partner_badges[badge],grade=grade,source="伙伴群岛",unlockedOn=day))
    duel = {"riposte":"守后反攻","pierce":"穿盾手","reader":"读招手"}
    for grade,badge in db.execute("SELECT grade,badge FROM duel_badges WHERE owner=? ORDER BY grade,badge",(owner,)):
        if badge in duel:
            result.append(dict(title=duel[badge],grade=grade,source="伙伴对决",unlockedOn=None))
    for grade,raw in db.execute("SELECT grade,card FROM expedition_keepsakes WHERE owner=? ORDER BY grade",(owner,)):
        data = json.loads(raw)
        for card in data if isinstance(data,list) else [data]:
            chapter = card.get("chapter",1)
            result.append(dict(title=f"第 {chapter} 章首通纪念",grade=grade,source="伙伴远征",unlockedOn=None))
    titles = {**skyline.BADGES,**skyline_honors.CATALOG,"B08":skyline.WIND_BADGE}
    for grade,raw in db.execute("""SELECT grade,json_extract(state,'$.badges') FROM skyline_cities
                                    WHERE owner=? ORDER BY grade""",(owner,)):
        for badge,record in sorted(json.loads(raw or "{}").items()):
            if badge in titles:
                when = record.get("at") if isinstance(record,dict) else None
                day = (datetime.fromtimestamp(when,timezone(timedelta(hours=8))).date().isoformat()
                       if type(when) is int and 0 < when < 32503680000 else None)
                result.append(dict(title=titles[badge][0],grade=grade,source="摩天之城",unlockedOn=day))
    return result


def reconcile(db, owner, day, *, math_events=None):
    facts = observations(db,owner,day,math_events=math_events)
    # Reuse the earliest receipt as the account receipt. Other old receipts keep their IDs and audit links.
    saved={}
    old_receipts=defaultdict(list)
    for series,grade,period,stage,*row in db.execute("""SELECT series,grade,period,stage,id,first_earned,
            current_proof,witness,active,rule_version FROM growth_awards WHERE owner=?
            ORDER BY first_earned,id""",(owner,)):
        key=(series,0,period,stage)
        saved.setdefault(key,row)
        if grade:
            old_receipts[key].append((grade,row))
    output = []
    changed_at = datetime.now(timezone.utc).isoformat()
    for rule in RULES:
        groups = {(g,p) for s,g,p in facts if s==rule.key} | {(g,p) for s,g,p,_ in saved if s==rule.key}
        groups.add((0,day[:4] if rule.scope=="year" else ""))
        for g,period in sorted(groups,reverse=True):
            entries = sorted(facts.get((rule.key,g,period),{}).values())
            for stage,thresholds,title,rarity in rule.stages:
                key=(rule.key,g,period,stage)
                row = saved.get(key)
                version = row[5] if row else len(thresholds)
                target = thresholds[version-1]
                qualified = len(entries)>=target
                proof,label = entries[target-1] if qualified else (None,None)
                origins=[]
                for source_grade,source in old_receipts[key]:
                    db.execute("""INSERT OR IGNORE INTO growth_award_origins
                        (award,grade,first_earned,proof_day,witness,active,retained) VALUES(?,?,?,?,?,?,?)""",
                        (source[0],source_grade,*source[1:5],int(bool(source[4]) and not qualified)))
                    if qualified:
                        db.execute("UPDATE growth_award_origins SET retained=0 WHERE award=? AND retained=1",(source[0],))
                    origin=db.execute("""SELECT grade,first_earned,proof_day,witness,active,retained
                        FROM growth_award_origins WHERE award=?""",(source[0],)).fetchone()
                    origins.append(dict(grade=origin[0],firstEarned=origin[1],proofDay=origin[2],witness=origin[3],
                                        wasActive=bool(origin[4]),retained=bool(origin[5])))
                retained=next((o for o in origins if o["retained"]),None)
                if retained:
                    # Keep an already issued badge when the pre-upgrade source details were not retained.
                    # After it can be verified again, the regular correction process applies.
                    qualified=True
                    proof,label=retained["proofDay"],retained["witness"]
                first = row[1] if row else proof
                change = None
                if qualified and row is None:
                    aid = db.execute("""INSERT INTO growth_awards(owner,series,stage,grade,period,rule_version,
                                first_earned,current_proof,witness,active) VALUES(?,?,?,?,?,?,?,?,?,1)""",
                                (owner,rule.key,stage,g,period,version,proof,proof,label)).lastrowid
                    change = "earned"
                elif row and row[4] != int(qualified):
                    aid = row[0]
                    proof,label = (proof,label) if qualified else (row[2],row[3])
                    db.execute("UPDATE growth_awards SET active=?,current_proof=?,witness=? WHERE id=?",
                               (qualified,proof,label,aid))
                    change = "restored" if qualified else "corrected"
                elif row and qualified and (proof,label)!=(row[2],row[3]):
                    aid = row[0]
                    db.execute("UPDATE growth_awards SET current_proof=?,witness=? WHERE id=?", (proof,label,aid))
                    change = "proof_updated"
                if change:
                    db.execute("INSERT INTO growth_award_history(award,action,changed_at,proof_day,witness) VALUES(?,?,?,?,?)",
                               (aid,change,changed_at,proof,label))
                output.append(dict(key=f"{rule.key}/{stage}/{g}/{period}",title=title,category=rule.category,
                                   ruleVersion=version,
                                   rarity=rarity,condition=f"{rule.condition} · {target}",grade=g,period=period,
                                   progress=min(target,len(entries)),target=target,firstEarned=first,
                                   origins=origins,retained=bool(retained),
                                   unlockedOn=proof if qualified else None,corrected=bool(row and not qualified),
                                   source=label if qualified else (row[3] if row else None)))
    return dict(awards=output,gameKeepsakes=game_keepsakes(db,owner))


def sync(db, account, data):
    try:
        require(isinstance(data,dict) and data.get("action")=="syncAwards","请选择有效操作。")
        with db:
            db.execute("BEGIN IMMEDIATE")
            owner = student_owner(db,account,data)
            return 200,reconcile(db,owner,today())
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
