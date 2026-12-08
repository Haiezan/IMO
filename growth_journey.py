"""A child's growth journal. Source records stay in their existing subject tables."""
from collections import defaultdict
from datetime import date, timedelta
from functools import lru_cache
from hashlib import sha256
import json
import re
import sqlite3

import growth_awards
import growth_trial
import growth_math
from admin_console import audit, rows
from family_growth import (Invalid, already_saved, busy_response, choice, date_value,
                           integer, require, student_owner, text_value)
from family_overview import level_progress, progress_data
from english_engine import badges as english_badges
from homework import today
from progress_validation import matches
from reward_wallet import ROOT, practice_awards


SCHEMA = """
CREATE TABLE IF NOT EXISTS growth_goals(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
 target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 14), started TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('active','paused','complete','closed')),
 version INTEGER NOT NULL DEFAULT 1, ended TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS growth_goal_open ON growth_goals(owner)
 WHERE state IN ('active','paused');
CREATE INDEX IF NOT EXISTS growth_goal_history ON growth_goals(owner,id);
CREATE TABLE IF NOT EXISTS growth_goal_pauses(
 goal INTEGER NOT NULL REFERENCES growth_goals(id), version INTEGER NOT NULL,
 paused TEXT NOT NULL, resumed TEXT, PRIMARY KEY(goal,version));
CREATE TABLE IF NOT EXISTS growth_pages(
 owner TEXT NOT NULL REFERENCES users(id), period TEXT NOT NULL, start TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('student','parent')), note TEXT NOT NULL,
 version INTEGER NOT NULL, actor TEXT NOT NULL REFERENCES users(id), updated TEXT NOT NULL,
 PRIMARY KEY(owner,period,start,role));
CREATE TABLE IF NOT EXISTS growth_display_titles(
 owner TEXT PRIMARY KEY REFERENCES users(id), stage INTEGER NOT NULL);
"""
STAGES = ((1,"林间起步","叶芽"),(11,"沿溪观察","水纹"),(21,"入林寻路","路标"),
          (31,"越岭求证","山脊"),(41,"高地探问","云层"),(51,"群峰联想","山群"),
          (61,"远行分享","灯火"),(81,"自绘学径","罗盘"),(100,"学径留光","林冠"))


def level_card(db,owner):
    xp, = db.execute("SELECT coalesce(sum(xp),0) FROM family_ledger WHERE owner=?",(owner,)).fetchone()
    level,start,end = level_progress(max(0,xp))
    options = {n:title+" · "+mark for n,title,mark in STAGES if n<=level}
    saved = db.execute("SELECT stage FROM growth_display_titles WHERE owner=?",(owner,)).fetchone()
    active = saved[0] if saved and saved[0] in options else max(options)
    return dict(level=level,xp=xp,start=start,end=end,stage=active,title=options[active],options=options,
                rings=max(0,(level-100)//10))
GOALS = {"math":"做一道原题并核对", "english":"完成英语客观练习", "life":"完成家务或生活习惯任务",
         "reflect":"跨日再试或到期复习"}
DIMENSIONS = {
    "math":("数学思维","道不同原题","按题库答案核对过的原题。例子标明作答年级。"),
    "english":("英语学习","个教材知识点","客观练习按教材和知识点去重。口语课堂单独列出。"),
    "habit":("学习习惯","天","有已确认家庭任务的日期，同日多项只算一天。"),
    "life":("生活能力","项","已确认的家务和生活习惯任务。旧记录没有独立完成标记。"),
    "explore":("探索","项","家长安排、已确认的自定义任务。点开可查看具体活动。"),
    "reflect":("坚持与反思","天","曾在较早日期答错的原题在复习中首试答对，或教材到期后独立答对。"),
}


def initialize(db):
    db.executescript(SCHEMA)
    growth_awards.initialize(db)


@lru_cache(maxsize=1)
def math_bank():
    raw = (ROOT / "bank.js").read_text(encoding="utf8").strip()
    return {q["id"]: q for q in json.loads(raw.removeprefix("window.BANK=").removesuffix(";"))
            if q["answer"] is not None}


def bounds(period, anchor):
    """Calendar weeks use Mondays. Family semesters follow the February/August textbook terms."""
    if period == "week":
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=6)
    if period == "month":
        start = anchor.replace(day=1)
        return start, (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    if period == "year":
        return date(anchor.year, 1, 1), date(anchor.year, 12, 31)
    if 2 <= anchor.month <= 7:
        return date(anchor.year, 2, 1), date(anchor.year, 7, 31)
    year = anchor.year - int(anchor.month == 1)
    return date(year, 8, 1), date(year + 1, 1, 31)


def period_of(data, day):
    period = choice({"period":data.get("period","week")}, "period", ("week","month","semester","year"))
    anchor = date.fromisoformat(date_value({"day":data.get("day",day)},"day"))
    require(date(2000,1,1) <= anchor <= date.fromisoformat(day), "请选择已经开始的回顾周期。")
    start, end = bounds(period,anchor)
    return period, start.isoformat(), end.isoformat()


class Evidence:
    def __init__(self):
        self.observations = []
        self.goal_days = defaultdict(set)
        self.oral = []
        self.mastery = []

    def add(self, dimension, day, key, label, source):
        self.observations.append((dimension,day,key,label,source))
        if dimension in GOALS:
            self.goal_days[dimension].add(day)

    def cards(self, start, end):
        items = {key:{} for key in DIMENSIONS}
        for dim, day, key, label, source in self.observations:
            if start <= day <= end:
                item = {"day":day,"label":label,"source":source}
                if key not in items[dim] or day >= items[dim][key]["day"]:
                    items[dim][key] = item
        cards = []
        for key, (title,unit,caption) in DIMENSIONS.items():
            examples = sorted(items[key].values(), key=lambda item:item["day"], reverse=True)
            cards.append(dict(key=key,title=title,unit=unit,caption=caption,count=len(examples),examples=examples[:5]))
        return cards

    def page(self,start,end):
        cards = self.cards(start,end)
        active = {d for _,d,*_ in self.observations if start <= d <= end}
        oral = [o for o in self.oral if start <= o["day"] <= end]
        active.update(o["day"] for o in oral)
        return dict(cards=cards,activeDays=len(active),oral=len(oral),oralExamples=oral[:5],
                    mastered=sum(start <= d <= end for d in self.mastery))


def collect(db, owner, start, end):
    evidence = Evidence()
    wrong_since = {}
    bank = math_bank()
    # Only compact answer fields are read, never ink strokes or student media.
    attempts = db.execute("""SELECT json_extract(value,'$.id'),json_extract(value,'$.day'),
        json_extract(value,'$.input'),json_extract(value,'$.grade'),json_extract(value,'$.key'),
        coalesce(json_extract(value,'$.tryNo'),1) FROM progress
        WHERE owner=? AND name LIKE 'attempt:%' AND json_valid(value)
        AND json_extract(value,'$.id') NOT LIKE 'basic-%' AND json_extract(value,'$.day')<=?
        ORDER BY stamp,name""",(owner,end))
    for qid, day, answer, grade, mode, attempt in attempts:
        q = bank.get(qid)
        if not q or grade != q["grade"] or not isinstance(answer,str) or not isinstance(day,str):
            continue
        correct = matches(answer,q["answer"])
        if day >= start:
            title = f"{grade}年级 · {q['topic']} · {q['source']} 第{q['num']}题"
            evidence.add("math",day,qid,title,"原题作答 · " + ("答对" if correct else "已核对答案"))
            if (correct and attempt == 1 and wrong_since.get(qid,"9999") < day
                    and str(mode).startswith(("review-","daily-"))):
                evidence.add("reflect",day,day,title,"跨日重练 · 首试答对")
        if not correct:
            wrong_since[qid] = min(day,wrong_since.get(qid,day))
    for day,book,item,correct,hint,reviewed,mastered in db.execute("""
        SELECT day,book,item,correct,hint,reviewed,mastered FROM english_answers
        WHERE owner=? AND day BETWEEN ? AND ? AND skipped=0 AND correct IS NOT NULL ORDER BY at,session,idx""",
        (owner,start,end)):
        label = f"{book} · {item}"
        evidence.add("english",day,(book,item),label,"教材客观练习")
        if mastered:
            evidence.mastery.append(day)
        if reviewed and correct and not hint:
            evidence.add("reflect",day,day,label,"英语教材 · 到期独立答对")
    for day,topic,grade in db.execute("""SELECT coalesce(json_extract(review,'$.completedOn'),day) AS done,
        json_extract(turns,'$[0].title'),grade FROM oral_lessons WHERE owner=? AND review IS NOT NULL
        AND coalesce(json_extract(review,'$.completedOn'),day) BETWEEN ? AND ? ORDER BY done DESC""",
        (owner,start,end)):
        evidence.oral.append({"day":day,"label":topic or f"{grade}年级口语课堂","source":"已结课"})
    completed = db.execute("""SELECT c.day,t.id,t.title,t.category FROM family_checkins c JOIN family_tasks t
        ON t.id=c.task WHERE t.owner=? AND c.status='approved' AND c.day BETWEEN ? AND ? ORDER BY c.day,t.id""",
        (owner,start,end))
    for day,tid,title,category in completed:
        evidence.add("habit",day,day,title,"已确认家庭任务")
        if category in ("chore","habit"):
            evidence.add("life",day,(tid,day),title,"家务" if category == "chore" else "生活习惯")
        if category == "custom":
            evidence.add("explore",day,(tid,day),title,"已确认自定义任务")
    return evidence


def current_goal(db, owner):
    items = rows(db,"""SELECT * FROM growth_goals WHERE owner=? AND state IN ('active','paused')""",(owner,))
    return items[0] if items else None


def goal_view(db, goal, evidence, day):
    pauses = db.execute("SELECT paused,coalesce(resumed,?) FROM growth_goal_pauses WHERE goal=?",
                        (day + "Z",goal["id"])).fetchall()
    dates = sorted(d for d in evidence.goal_days[goal["kind"]] if goal["started"] <= d <= day
                   and not any(a < d < b for a,b in pauses))
    return {**goal, "title":GOALS[goal["kind"]], "days":dates[:goal["target"]],
            "done":min(goal["target"],len(dates))}


def snapshot(db, account, data):
    owner = student_owner(db,account,data)
    day = today()
    if data.get("view") == "preview":
        require(account[2],"规则预演仅供家长查看。",403)
        return preview(db,owner,day)
    period, start, end = period_of(data,day)
    now = date.fromisoformat(day)
    recent = (now - timedelta(days=27)).isoformat()
    previous = (now - timedelta(days=55)).isoformat()
    goal = current_goal(db,owner)
    evidence = collect(db,owner,min(start,previous,goal["started"] if goal else day),day)
    cards = evidence.cards(recent,day)
    prior = evidence.cards(previous,(date.fromisoformat(recent)-timedelta(days=1)).isoformat())
    for card, old in zip(cards,prior):
        card["previous"] = old["count"]
    notes = {entry["role"]:entry for entry in rows(db,"""SELECT role,note,version FROM growth_pages
        WHERE owner=? AND period=? AND start=?""",(owner,period,start))}
    _, badges, _, _ = progress_data(db,owner,[day],day)
    badges.extend(english_badges(db,owner))
    history = rows(db,"""SELECT kind,target,started,state,ended FROM growth_goals WHERE owner=?
        AND state IN ('complete','closed') ORDER BY id DESC LIMIT 10""",(owner,))
    return dict(owner=owner,today=day,period=period,start=start,end=end,cards=cards,
                report=evidence.page(start,end),notes=notes,goal=goal_view(db,goal,evidence,day) if goal else None,
                goalTypes=GOALS,history=history,badges=badges,trial=growth_trial.is_active(db,owner,day),
                level=level_card(db,owner))


def preview(db, owner, day):
    """A counterfactual for four closed weeks. A used source facts; B had no reserved slots."""
    from english_engine import editable_prefs
    from family_growth import POINTS, current_grade, point_scale
    from growth_budget import DAILY_POINTS, DAILY_XP, category_rates
    from reward_rules import overrides,priced
    enrolled = db.execute("SELECT start_day FROM growth_enrolments WHERE owner=?",(owner,)).fetchone()
    anchor = date.fromisoformat(min(day,enrolled[0]) if enrolled else day)
    end = anchor - timedelta(days=anchor.weekday()+1)
    start = end - timedelta(days=27)
    lo, hi = start.isoformat(), end.isoformat()
    learn = growth_trial.price(db,owner,"learn")
    breakthrough = growth_trial.price(db,owner,"break")
    original = overrides(db,owner,"trial.original")
    family_scale = point_scale(db,owner)
    family_rates = category_rates(db,owner)
    mapped_family = {"chore","habit","sport","art","music"}
    incomplete = []
    # Stage reviews, optional family work and retained activities lack the evidence needed
    # to price them as new B agreements. Custom stars can change the derived XP.
    for rule,p,x in db.execute("""SELECT rule,points,coalesce(xp,5*stars) FROM household_reward_rules"""):
        if rule=="trial.stage" and (p not in (None,5) or x not in (None,5)):
            incomplete.append("每周挑战回顾")
        elif rule.startswith("family.") and rule.split(".")[1] not in mapped_family:
            incomplete.append("另行约定的家庭或学科成果")
        elif rule.startswith(("homework.","oral.","checkin.")) and (p or x):
            incomplete.append({"homework":"作业打卡","oral":"口语结课","checkin":"每日签到"}[rule.split(".")[0]])
    weeks = []
    by_day = {}
    for i in range(4):
        monday = start + timedelta(days=i*7)
        week = dict(start=monday.isoformat(),end=(monday+timedelta(days=6)).isoformat(),
                    actualP=0,actualXp=0,practiceP=0,ledgerP=0,taskMax=0,taskMaxXp=0,studySlots=0,originalFirst=0,originalXp=0,
                    breakthroughDays=0,unmappedTasks=0,legacyBasic=0)
        weeks.append(week)
        for d in range(7):
            by_day[(monday+timedelta(days=d)).isoformat()] = week
    opportunities = defaultdict(lambda:defaultdict(set))
    first_originals = defaultdict(set)
    bank = math_bank()
    # A late import may affect the old replay; preserve ordering through today's complete snapshot.
    for grade in range(1,9):
        records = growth_math.attempts(db,owner,grade)
        for a, first, metric, points, _ in practice_awards(records,grade):
            d = a.get("growthDay",a["day"])
            w = by_day.get(d)
            if w is None:
                continue
            w["actualP"] += points
            w["practiceP"] += points
            if metric == "basic":
                w["legacyBasic"] += 1
            elif a["id"] in bank and isinstance(a.get("input"),str) and matches(a["input"],bank[a["id"]]["answer"]):
                if first:
                    first_originals[d].add(a["id"])
                if a.get("tryNo") == 1:
                    kind = "new" if first else "review"
                    opportunities[d][kind].add(("math",a["id"]))
    # Earned income excludes purchases/refunds. Corrections to earned income retain their sign.
    for d,p,xp in db.execute("""SELECT day,sum(coalesce(earned_delta,xp)),sum(xp)
        FROM family_ledger WHERE owner=? AND day BETWEEN ? AND ? GROUP BY day""",(owner,lo,hi)):
        w = by_day[d]
        w["actualP"] += p
        w["ledgerP"] += p
        w["actualXp"] += xp
    cfg = editable_prefs(db,owner,current_grade(db,owner))
    standard_english = (not cfg["unlimitedPoints"] and
                        (cfg["firstPoints"],cfg["reviewPoints"],cfg["masterPoints"],cfg["cap"]) == (1,1,3,10))
    if not standard_english:
        incomplete.append("教材英语的原有分值或每日上限")
    breakthroughs = set()
    if standard_english:
        for d,book,item,intro,reviewed,mastered in db.execute("""SELECT day,book,item,introduced,reviewed,mastered
            FROM english_answers WHERE owner=? AND day BETWEEN ? AND ? AND correct=1 AND hint=0 AND skipped=0""",
            (owner,lo,hi)):
            if intro or reviewed:
                opportunities[d]["review" if reviewed else "new"].add((book,item))
            if mastered:
                breakthroughs.add(d)
    for d,kinds in opportunities.items():
        groups = [v for v in kinds.values() if v]
        # Two different purposes need two distinct underlying items.
        by_day[d]["studySlots"] += min(len(groups),len(set.union(*groups))) if groups else 0
    for d in breakthroughs:
        by_day[d]["breakthroughDays"] += 1
    for d,items in first_originals.items():
        by_day[d]["originalFirst"] += min(5,len(items))
        by_day[d]["originalXp"] += sum(priced(original,0,0,bank[q]["difficulty"])["xp"] for q in items)
    reachable = defaultdict(lambda:{0:0})
    for d,category,difficulty in db.execute("""SELECT c.day,t.category,t.difficulty FROM family_checkins c
        JOIN family_tasks t ON t.id=c.task WHERE t.owner=? AND c.status='approved' AND c.day BETWEEN ? AND ?""",
        (owner,lo,hi)):
        if category not in mapped_family:
            by_day[d]["unmappedTasks"] += 1
            continue
        rate = family_rates.get(category,{})
        terms=priced(rate,family_scale[difficulty-1],POINTS[difficulty-1],0)
        p,x=terms["points"],terms["xp"]
        options = reachable[d]
        for used,experience in list(options.items()):
            if used+p<=DAILY_POINTS:
                options[used+p]=max(options.get(used+p,0),experience+x)
    for d,possible in reachable.items():
        by_day[d]["taskMax"] += max(possible)
        by_day[d]["taskMaxXp"] += max(possible.values())
    for w in weeks:
        for field,task,candidate in (("points","taskMax","candidateP"),("xp","taskMaxXp","candidateXp")):
            w[candidate] = None if incomplete else (w[task] + learn[field]*w["studySlots"]
                + breakthrough[field]*w["breakthroughDays"] + (w["originalXp"] if field=="xp" else original.get("points",0)*w["originalFirst"]))
    pending, locked = db.execute("""SELECT count(*),coalesce(sum(coalesce(s.points,
        json_extract(q.terms,'$.points'),t.contractPoints,t.points)),0) FROM family_checkins c
        JOIN family_tasks t ON t.id=c.task
        LEFT JOIN growth_family_slots s ON s.task=t.id AND s.day=c.day
        LEFT JOIN activity_reward_terms q ON q.owner=t.owner AND q.source='family_day'
            AND q.ref=CAST(t.id AS TEXT)||':'||c.day WHERE t.owner=? AND c.status='pending'""",(owner,)).fetchone()
    repeat, = db.execute("SELECT count(*) FROM family_tasks WHERE owner=? AND repeat='daily' AND archivedOn IS NULL",
                        (owner,)).fetchone()
    return dict(owner=owner,start=lo,end=hi,weeks=weeks,standardEnglish=standard_english,
                pendingTasks=pending,pendingPrice=locked,recurringTasks=repeat,incomplete=sorted(set(incomplete)),
                rates=dict(learn=learn,breakthrough=breakthrough,original=dict(points=original.get("points",0),xp=original.get("xp"))),
                budget=dict(points=DAILY_POINTS,xp=DAILY_XP))


def read(db, account, params):
    try:
        with db:
            if not db.in_transaction:
                db.execute("BEGIN")
            return 200,snapshot(db,account,params)
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)


def change(db,account,owner,data,day):
    action = choice(data,"action",("selectGoal","pause","resume","finish","close","savePage","wearTitle"))
    if action=="wearTitle":
        require(not account[2],"展示称号由学生本人选择。",403)
        stage = integer(data,"stage",1,100)
        require(stage in level_card(db,owner)["options"],"这个阶段称号还未解锁。",409)
        db.execute("""INSERT INTO growth_display_titles VALUES(?,?) ON CONFLICT(owner)
            DO UPDATE SET stage=excluded.stage""",(owner,stage))
        db.execute("UPDATE profile_style SET hide_title=0 WHERE owner=?",(owner,))
        db.execute("UPDATE student_profiles SET version=version+1 WHERE owner=?",(owner,))
        return
    if action == "savePage":
        period,start,_ = period_of(data,day)
        role = "parent" if account[2] else "student"
        note = text_value(data,"note",240,optional=True)
        version = integer(data,"version",0)
        key = (owner,period,start,role)
        old = db.execute("SELECT version,note FROM growth_pages WHERE owner=? AND period=? AND start=? AND role=?",key).fetchone()
        require(version == (old[0] if old else 0),"这页刚更新，请刷新后再写。",409)
        db.execute("""INSERT INTO growth_pages(owner,period,start,role,note,version,actor,updated)
            VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,period,start,role) DO UPDATE SET note=excluded.note,
            version=excluded.version,actor=excluded.actor,updated=excluded.updated""",(*key,note,version+1,account[0],day))
        if account[2]:
            audit(db,account[0],"更新成长册观察",owner,period+" "+start)
        elif period=="week" and note.strip() and (not old or old[1].strip()!=note.strip()) and not db.execute("""SELECT 1 FROM growth_pages
            WHERE owner=? AND role='student' AND start<>? AND trim(note)=?""",(owner,start,note.strip())).fetchone():
            growth_trial.reflect_stage(db,owner,start,note,day)
        return
    require(not account[2],"自选挑战由孩子本人操作。",403)
    goal = current_goal(db,owner)
    if action == "selectGoal":
        require(not goal,"请先结束当前挑战。",409)
        kind = choice(data,"kind",GOALS)
        target = integer(data,"target",1,14)
        entry = db.execute("INSERT INTO growth_goals(owner,kind,target,started,state) VALUES(?,?,?,?,'active')",
                           (owner,kind,target,day))
        growth_trial.reserve_stage(db,owner,entry.lastrowid,target,day)
        return
    require(goal and goal["id"] == integer(data,"id") and goal["version"] == integer(data,"version"),
            "挑战已更新，请刷新。",409)
    if action == "pause":
        require(goal["state"] == "active","挑战已暂停。",409)
        db.execute("INSERT INTO growth_goal_pauses(goal,version,paused) VALUES(?,?,?)",(goal["id"],goal["version"],day))
        state = "paused"
    elif action == "resume":
        require(goal["state"] == "paused","挑战正在进行。",409)
        db.execute("UPDATE growth_goal_pauses SET resumed=? WHERE goal=? AND resumed IS NULL",(day,goal["id"]))
        state = "active"
    elif action == "finish":
        evidence = collect(db,owner,goal["started"],day)
        view = goal_view(db,goal,evidence,day)
        require(view["done"] == goal["target"],"还没有足够的有效记录。",409)
        growth_trial.finish_stage(db,owner,goal,view["days"],day)
        state = "complete"
    else:
        state = "closed"
    db.execute("UPDATE growth_goals SET state=?,version=version+1,ended=? WHERE id=?",
               (state,day if state in ("closed","complete") else None,goal["id"]))


def write(db, account, data):
    try:
        require(isinstance(data,dict),"请检查提交内容。")
        if data.get("action") == "syncAwards":
            return growth_awards.sync(db,account,data)
        with db:
            db.execute("BEGIN IMMEDIATE")
            owner = student_owner(db,account,data)
            token = text_value(data,"requestId",80)
            require(re.fullmatch(r"[A-Za-z0-9_-]{8,80}",token),"请求标识无效。")
            digest = sha256(json.dumps(["journey",data],sort_keys=True).encode()).hexdigest()
            if not already_saved(db,account[0],token,digest):
                change(db,account,owner,data,today())
                db.execute("INSERT INTO family_receipts(actor,token,fingerprint) VALUES(?,?,?)",(account[0],token,digest))
            return 200,{"ok":True}
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
