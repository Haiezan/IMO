"""Read-only textbook counts for the student's daily plan.

The client already has the math and foundation logs, including drafts and
unsynced answers. Keep their scheduling in the existing reviewPlan().
"""
import math

import chinese_learning
import chinese_review
import chinese_study
import english_engine
import english_progress
from homework import today


def _english(db, owner, grade):
    ctx = english_engine.Context(db, owner, grade)
    current = english_progress.daily_counts(ctx, 1)[0]
    seconds = english_engine.seconds_per_item(ctx, current)
    # Match the mixed, due-only session's permitted book, units and lessons.
    due, next_in = [], None
    if ctx.book and "mixed" not in ctx.settings["disabled"]:
        for item in ctx.concepts(ctx.selected, ctx.lessons):
            state = ctx.states.get(item["id"])
            if not state or state["due"] > ctx.now + 86400 or not ctx.available(item):
                continue
            if state["due"] <= ctx.now:
                due.append(state)
            elif next_in is None or state["due"]-ctx.now < next_in:
                next_in = state["due"] - ctx.now
    return dict(done=current["done"], goal=ctx.settings["goal"] if ctx.book else 0,
                reviewed=current["reviewed"], due=len(due), nextIn=next_in, seconds=math.ceil(seconds),
                limit=max(1, min(100, int(ctx.settings["minutes"]*60/seconds))),
                weak=sum(bool(s.get("weak")) for s in due),
                overdue=max(((ctx.now-s["due"])//86400 for s in due), default=0))


def _chinese(db, owner, grade, day):
    cfg = chinese_learning.settings(db, owner)
    due = chinese_review.summary(db, owner)
    # Load matching metadata only. The daily session, not a count of all
    # answers in all books, determines whether the selected plan is finished.
    books = [dict(zip(("id", "revision", "grade", "term", "rights"), row))
             for row in db.execute("""SELECT b.book,b.live,json_extract(v.body,'$.grade'),
                    json_extract(v.body,'$.term'),json_extract(v.body,'$.rights')
                FROM chinese_books b JOIN chinese_versions v ON b.book=v.book AND b.live=v.revision
                WHERE ?='' OR b.book=?""", (cfg["book"], cfg["book"]))]
    match = chinese_study.match_book(books, grade, cfg, day)
    selected = next((b for b in books if b["id"] == match["book"]), None)
    daily = chinese_study.daily_card(db, owner, selected, cfg, day) or {}
    # A single review session covers one book and one type of exercise.
    largest = max([*due["skills"].values(), *due["words"].values()], default=0)
    return dict(done=daily.get("cursor", 0), goal=daily.get("total", 0),
                todayWords=due["todayWords"], due=due["total"], weak=due["weak"], overdue=due["overdue"],
                seconds=max(15, min(120, math.ceil(60*cfg["minutes"]/cfg["count"]))),
                limit=min(20, cfg["count"], largest))


def summary(db, account):
    owner, grade = account[0], account[3]
    day = today()
    return dict(owner=owner, day=day, english=_english(db, owner, grade),
                chinese=_chinese(db, owner, grade, day))
