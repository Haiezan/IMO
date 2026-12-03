"""Shared per-grade reward accounting for practice, family tasks and purchases."""
from functools import lru_cache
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


def available_points(db, owner, grade):
    wallet = grade_wallet(db, owner, grade)
    return wallet["points"] - 5 * wallet["redeemed"] - games.spent(db, owner, grade)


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
    legacy, trial = [], []
    for a in rows:
        (trial if a.get("growthPolicy") == "B" else legacy).append(a)
    for a, first in awarded_attempts(legacy):
        q = a["id"]
        if q in questions and questions[q][0] == grade:
            yield a, first, "originals", 10, questions[q][1]
        elif (re.fullmatch(rf"basic-\d{{4}}-\d{{2}}-\d{{2}}-{grade}-(?:[1-9]|1\d|20)",q)
              or re.fullmatch(rf"basic-(?:math|en|zh|life)-{grade}-[a-z]+[0-9]+",q)):
            yield a, first, "basic", 1, 0
    for a in trial:
        if a.get("growthFirst"):
            yield a, True, "originals" if a["id"] in questions else "basic", 0, a["growthStars"]


def practice_totals(rows, grade, exchanged, family_points=None):
    facts = dict(originals=0, basic=0, points=0, practiceStars=0, days=practice_days(rows))
    for _, first, metric, points, stars in practice_awards(rows, grade):
        facts[metric] += first
        facts["points"] += points
        facts["practiceStars"] += stars
    family_points = family_points or {"net":0, "earned":0}
    facts["points"] += family_points["earned"]
    bonus = sum(5 for group in growth_rules().values() for _,metric,n in group if facts[metric] >= n)
    net = facts["points"] - family_points["earned"] + family_points["net"]
    redeemed = min(net//5, exchanged)
    return dict(points=net, earnedPoints=facts["points"], stars=facts["practiceStars"] + bonus + redeemed,
                redeemed=redeemed, attempts=len(rows), correct=sum(bool(a.get("ok")) for a in rows))


def practice_days(rows):
    return len({a.get("growthDay",a["day"]) for a in rows if a.get("growthPolicy")!="B" or a.get("growthVerified")})


def grade_wallet(db, owner, grade):
    rows = list(growth_math.attempts(db,owner,grade))
    exchanged = max((int(r[0].rsplit(":",1)[1]) for r in db.execute(
        "SELECT name FROM progress WHERE owner=? AND name LIKE ?", (owner,f"exchange:{grade}:%"))), default=0)
    wallet = practice_totals(rows, grade, exchanged, family_balances(db, owner).get(grade))
    homework_stars, = db.execute("SELECT COALESCE(SUM(stars),0) FROM homework_checkins WHERE owner=? AND grade=?",
                                 (owner,grade)).fetchone()
    wallet["stars"] += games.paper_flight.rewards(db,owner,grade) + homework_stars + oral.totals(db,owner).get(grade,0)
    wallet["revivalSpent"] = games.revival_spent(db, owner, grade)
    return wallet


def snapshot(db, owner, grade):
    wallet = grade_wallet(db, owner, grade)
    ticket_cost = games.spent(db, owner, grade)
    collect_cost = games.sticker_spent(db, owner, grade)
    xp, = db.execute("SELECT coalesce(sum(xp),0) FROM family_ledger WHERE owner=? AND grade=?",
                     (owner,grade)).fetchone()
    return dict(grade=grade, points=wallet["points"] - wallet["redeemed"] * 5 - ticket_cost,
                earnedPoints=wallet["earnedPoints"], earnedStars=wallet["stars"], xp=xp,
                stars=wallet["stars"] - wallet["revivalSpent"] - collect_cost,
                redeemed=wallet["redeemed"], ticketCost=ticket_cost, stickerCost=collect_cost,
                revivalCost=wallet["revivalSpent"])
