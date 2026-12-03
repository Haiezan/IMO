"""Account-wide rewards. Grade on a source row identifies the learning activity or receipt."""
from collections import defaultdict
from functools import lru_cache
from itertools import groupby
import json
from pathlib import Path
import re

import games
import growth_math
import oral
from practice_rewards import awarded_attempts

ROOT = Path(__file__).resolve().parent / "dist" / "client"


def family_balances(db, owner):
    return {grade: {"net":net, "earned":earned} for grade,net,earned in db.execute(
        "SELECT grade,sum(points),sum(coalesce(earned_delta,xp)) FROM family_ledger WHERE owner=? GROUP BY grade", (owner,))}


def available_points(db, owner, grade=None):
    return account_snapshot(db,owner)["points"]


@lru_cache(maxsize=1)
def question_assets():
    bank = (ROOT / "bank.js").read_text(encoding="utf8").strip()
    questions = json.loads(bank.removeprefix("window.BANK=").removesuffix(";"))
    return ({q["id"]: (q["grade"], q["difficulty"]) for q in questions},
            {q["id"]: (q["grade"], q["answer"]) for q in questions})


@lru_cache(maxsize=1)
def reward_assets():
    cards = json.loads((ROOT / "stickers/catalog.json").read_text(encoding="utf8"))
    return question_assets()[0], cards


@lru_cache(maxsize=1)
def growth_rules():
    script = (ROOT / "growth-data.js").read_text(encoding="utf8").strip()
    return json.loads(script.split("=", 1)[1].strip().removesuffix(";"))


def practice_awards(rows, grade):
    questions, _ = reward_assets()
    legacy, settled = [], []
    for a in rows:
        (settled if a.get("growthManaged") or a.get("growthPolicy") == "B" else legacy).append(a)
    for a, first in awarded_attempts(legacy):
        q = a["id"]
        if q in questions and questions[q][0] == grade:
            yield a, first, "originals", 10, questions[q][1]
        elif (re.fullmatch(rf"basic-\d{{4}}-\d{{2}}-\d{{2}}-{grade}-(?:[1-9]|1\d|20)",q)
              or re.fullmatch(rf"basic-(?:math|en|zh|life)-{grade}-[a-z]+[0-9]+",q)):
            yield a, first, "basic", 1, 0
    for a in settled:
        metric = "originals" if a["id"] in questions else "basic"
        if a.get("growthManaged") and a.get("growthAwarded"):
            yield a, a["growthFirst"], metric, a["growthPoints"], a["growthStars"]
        elif a.get("growthPolicy") == "B" and a.get("growthFirst"):
            yield a, True, metric, a.get("growthPoints",0), a["growthStars"]


def practice_facts(rows,grade,family_earned=0):
    facts = dict(originals=0, basic=0, points=0, practiceStars=0, days=practice_days(rows))
    for _, first, metric, points, stars in practice_awards(rows, grade):
        facts[metric] += first
        facts["points"] += points
        facts["practiceStars"] += stars
    facts["points"] += family_earned
    return facts


def practice_totals(rows, grade, exchanged, family_points=None):
    family_points = family_points or {"net":0, "earned":0}
    facts = practice_facts(rows,grade,family_points["earned"])
    bonus = sum(5 for group in growth_rules().values() for _,metric,n in group if facts[metric] >= n)
    net = facts["points"] - family_points["earned"] + family_points["net"]
    redeemed = min(net//5, exchanged)
    return dict(points=net, earnedPoints=facts["points"], stars=facts["practiceStars"] + bonus + redeemed,
                redeemed=redeemed, attempts=len(rows), correct=sum(bool(a.get("ok")) for a in rows))


def practice_days(rows):
    return len(active_days(rows))


def active_days(rows):
    return {a.get("growthDay",a["day"]) for a in rows if a.get("growthPolicy")!="B" or a.get("growthVerified")}


def paid_exchanges(db,owner,grade,maximum,source_net):
    record = db.execute("SELECT paid FROM account_exchanges WHERE owner=? AND grade=?",(owner,grade)).fetchone()
    return record[0] if record else min(max(0,source_net)//5,maximum)


def grade_wallet(db, owner, grade):
    rows = list(growth_math.attempts(db,owner,grade))
    exchanged = max((int(r[0].rsplit(":",1)[1]) for r in db.execute(
        "SELECT name FROM progress WHERE owner=? AND name LIKE ?", (owner,f"exchange:{grade}:%"))), default=0)
    wallet = practice_totals(rows, grade, exchanged, family_balances(db, owner).get(grade))
    paid = paid_exchanges(db,owner,grade,exchanged,wallet["points"])
    wallet["stars"] += paid-wallet["redeemed"]
    wallet["redeemed"] = paid
    homework_stars, = db.execute("SELECT coalesce(sum(coalesce(effective_stars,stars)),0) FROM homework_checkins WHERE owner=? AND grade=?",
                                 (owner,grade)).fetchone()
    ledger_stars, = db.execute("SELECT coalesce(sum(stars),0) FROM family_ledger WHERE owner=? AND grade=?", (owner,grade)).fetchone()
    wallet["stars"] += games.paper_flight.rewards(db,owner,grade) + homework_stars + oral.totals(db,owner).get(grade,0) + ledger_stars
    wallet["revivalSpent"] = games.revival_spent(db, owner, grade)
    return wallet


def snapshot(db, owner, grade):
    """Historical source breakdown used by reconciliation, including the legacy grade-based bonus."""
    wallet = grade_wallet(db, owner, grade)
    ticket_cost = games.spent(db, owner, grade)
    collect_cost = games.sticker_spent(db, owner, grade)
    xp, = db.execute("SELECT coalesce(sum(xp),0) FROM family_ledger WHERE owner=? AND grade=?",
                     (owner,grade)).fetchone()
    spent,=db.execute("SELECT coalesce(-sum(stars),0) FROM family_ledger WHERE owner=? AND grade=? AND redemption IS NOT NULL",(owner,grade)).fetchone()
    return dict(grade=grade, points=wallet["points"] - wallet["redeemed"] * 5 - ticket_cost,
                earnedPoints=wallet["earnedPoints"], earnedStars=wallet["stars"]+spent, xp=xp,
                stars=wallet["stars"] - wallet["revivalSpent"] - collect_cost,
                redeemed=wallet["redeemed"], ticketCost=ticket_cost, stickerCost=collect_cost,
                revivalCost=wallet["revivalSpent"])


def account_snapshots(db,owner=None):
    """Read one account or the parent list in a bounded number of queries, under the caller's transaction."""
    params = () if owner is None else (owner,)
    where = "" if owner is None else " WHERE owner=?"
    people = db.execute("""SELECT u.id,u.name,u.grade,coalesce(a.bonus_offsets,'{}') FROM users u
        LEFT JOIN account_reward_carry a ON a.owner=u.id """ +
        ("WHERE NOT EXISTS(SELECT 1 FROM administrators WHERE owner=u.id)" if owner is None else "WHERE u.id=?"),params)
    results = {uid:dict(id=uid,name=name,grade=grade,scope="account",accountScope=True,points=0,earnedPoints=0,
                        stars=0,xp=0,attempts=0,correct=0,draws=0,homeworkStars=0,oralStars=0,flightStars=0,ledgerStars=0,shopStarSpent=0,
                        ticketCost=0,stickerCost=0,revivalCost=0,bonusOffsets=json.loads(offsets))
               for uid,name,grade,offsets in people}
    family = {}
    for uid,g,net,earned,xp,stars,spent in db.execute("""SELECT owner,grade,sum(points),sum(coalesce(earned_delta,xp)),sum(xp),sum(stars),sum(CASE WHEN redemption IS NOT NULL THEN -stars ELSE 0 END)
        FROM family_ledger"""+where+" GROUP BY owner,grade",params):
        family[uid,g] = (net,earned)
        if uid in results:
            results[uid]["xp"] += xp
            results[uid]["ledgerStars"] += stars+spent
            results[uid]["shopStarSpent"] += spent
    for table,column in (("homework_checkins","homeworkStars"),("oral_lessons","oralStars")):
        star_value = "coalesce(effective_stars,stars)" if table=="homework_checkins" else "stars"
        for uid,amount in db.execute(f"SELECT owner,sum({star_value}) FROM {table}"+where+" GROUP BY owner",params):
            if uid in results:
                results[uid][column] = amount
    paid = {(uid,g):n for uid,g,n in db.execute("SELECT owner,grade,paid FROM account_exchanges"+where,params)}
    economics = ("attempt","exchange","gamecost","flightstar","flightrevive","draw","drawbatch")
    types = " OR ".join(f"p.name GLOB '{k}:*'" for k in economics)
    records = db.execute("""SELECT p.owner,p.name,p.value,r.value FROM progress p LEFT JOIN progress r
        ON r.owner=p.owner AND r.name='growth-math:'||p.name WHERE ("""+types+")"+
        (" AND p.owner=?" if owner is not None else "")+" ORDER BY p.owner,p.stamp,p.name",params)
    processed = set()

    def finish(uid,records):
        w = results[uid]
        attempts,slots = defaultdict(list),{}
        for _,name,raw,receipt in records:
            kind = name.split(":",1)[0]
            if kind=="attempt":
                a = growth_math.economic_attempt(raw,receipt)
                if a.get("grade") in range(1,9):
                    attempts[a["grade"]].append(a)
            elif kind=="exchange":
                _,g,n = name.split(":")
                slots[int(g)] = max(slots.get(int(g),0),int(n))
            elif kind=="gamecost":
                w["ticketCost"] += int(raw)
            elif kind=="flightstar":
                w["flightStars"] += int(raw)
            elif kind=="flightrevive":
                w["revivalCost"] += int(raw)
            elif kind=="draw":
                w["draws"] += 1
                w["stickerCost"] += 10
            elif kind=="drawbatch":
                w["stickerCost"] += json.loads(raw).get("extra",0)
        days = set()
        by_grade,redeemed = {},{}
        facts = dict(originals=0,basic=0,practiceStars=0,points=0)
        for g in range(1,9):
            rows = attempts[g]
            net,earned = family.get((uid,g),(0,0))
            part = by_grade[g] = practice_facts(rows,g,earned)
            for key in facts:
                facts[key] += part[key]
            days.update(active_days(rows))
            w["attempts"] += len(rows)
            w["correct"] += sum(bool(a.get("ok")) for a in rows)
            gross = part["points"]-earned+net
            w["points"] += gross
            redeemed[g] = paid.get((uid,g),min(max(0,gross)//5,slots.get(g,0)))
        facts["days"] = len(days)
        rules = [rule for group in growth_rules().values() for rule in group]
        counts = {title:max(0,int(facts[metric]>=limit)+w["bonusOffsets"].get(title,0))
                  for title,metric,limit in rules}
        w.update(facts=facts,earnedPoints=facts["points"],originals=facts["originals"],basic=facts["basic"],
                 practiceStars=facts["practiceStars"],days=facts["days"],bonus=5*sum(counts.values()),
                 bonusCounts=counts,exchangeSlots=slots,redeemedByGrade=redeemed,redeemed=sum(redeemed.values()))
        w["points"] -= w["ticketCost"] + 5*w["redeemed"]
        w["earnedStars"] = sum(w[k] for k in ("practiceStars","bonus","homeworkStars","oralStars","flightStars","ledgerStars","redeemed"))
        w["stars"] = w["earnedStars"] - w["shopStarSpent"] - w["stickerCost"] - w["revivalCost"]
        return by_grade

    for uid,group in groupby(records,lambda row:row[0]):
        if uid in results:
            results[uid]["sourceFacts"] = finish(uid,group)
            processed.add(uid)
    for uid in results.keys()-processed:
        results[uid]["sourceFacts"] = finish(uid,())
    return results


def account_snapshot(db,owner):
    """Canonical spendable wallet. The current grade is informational."""
    wallet = account_snapshots(db,owner)[owner]
    wallet.pop("sourceFacts")
    return wallet


def initialize_accounts(db):
    """Freeze historical milestone entitlements and effective exchanges once, preserving opening balances."""
    with db:
        db.execute("BEGIN IMMEDIATE")
        installed = db.execute("SELECT 1 FROM sqlite_master WHERE name='account_reward_carry'").fetchone()
        if installed:
            return
        db.execute("""CREATE TABLE account_reward_carry(owner TEXT PRIMARY KEY REFERENCES users(id),
            bonus_offsets TEXT NOT NULL)""")
        db.execute("""CREATE TABLE account_exchanges(owner TEXT NOT NULL REFERENCES users(id),
            grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 8),paid INTEGER NOT NULL CHECK(paid>=0),
            inherited_high INTEGER NOT NULL DEFAULT 0, inherited_paid INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(owner,grade))""")
        for uid,w in account_snapshots(db).items():
            offsets = {}
            for group in growth_rules().values():
                for title,metric,limit in group:
                    prior = sum(f[metric]>=limit for f in w["sourceFacts"].values())
                    delta = prior-int(w["facts"][metric]>=limit)
                    if delta:
                        offsets[title] = delta
            if offsets:
                db.execute("INSERT INTO account_reward_carry VALUES(?,?)",(uid,json.dumps(offsets,ensure_ascii=False)))
            db.executemany("INSERT INTO account_exchanges VALUES(?,?,?,?,?)",
                           ((uid,g,w["redeemedByGrade"][g],n,w["redeemedByGrade"][g]) for g,n in w["exchangeSlots"].items()))


def exchange(db,owner,grade,slot,stamp,*,imported=False):
    """The source grade namespaces historical receipt numbers. Payment always uses confirmed account funds."""
    w = account_snapshot(db,owner)
    previous = w["exchangeSlots"].get(grade,0)
    if slot<=previous:
        opening = db.execute("SELECT inherited_high,inherited_paid FROM account_exchanges WHERE owner=? AND grade=?",
                             (owner,grade)).fetchone()
        return (slot<=opening[1] or slot>opening[0]) if opening else slot<=w["redeemedByGrade"][grade]
    count = slot-previous
    if (not imported and count!=1) or count*5>w["points"]:
        return False
    db.execute("INSERT INTO progress VALUES(?,?,?,?)",(owner,f"exchange:{grade}:{slot}",stamp,str(slot)))
    before = w["redeemedByGrade"][grade]
    db.execute("""INSERT INTO account_exchanges VALUES(?,?,?,?,?) ON CONFLICT(owner,grade)
        DO UPDATE SET paid=excluded.paid""",(owner,grade,before+count,previous,before))
    return True
