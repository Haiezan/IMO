"""Read models and permanent growth milestones for the family ledger."""
from collections import Counter
from datetime import timedelta
import json

from admin_console import rows
from english_memory import date_at, level, LEVELS
from english_questions import KINDS

BADGES = (
    ("first", "英语启航", 1, "first", "次英语练习"),
    ("word10", "单词小达人", 10, "words", "个基本掌握的单词"),
    ("word50", "单词探险家", 50, "words", "个基本掌握的单词"),
    ("word100", "百词勇士", 100, "words", "个基本掌握的单词"),
    ("word1000", "千词大师", 1000, "words", "个基本掌握的单词"),
    ("listen", "听力小侦探", 100, "listen", "道听力题"),
    ("speak", "口语小明星", 50, "speak", "节达标口语课"),
    ("reader", "课文朗读家", 10, "reader", "篇不同课文听读（自评）"),
    ("review", "记忆大师", 100, "review", "次到期后独立答对"),
    ("resolve", "错题终结者", 50, "resolve", "个克服的易错点"),
    ("unit", "单元征服者", 1, "unit", "个学完且词句达标的单元"),
    ("book", "教材探险家", 1, "book", "本学完且词句达标的书"),
    ("days", "坚持之星", 30, "days", "天英语学习"),
)
THRESHOLDS = {key: n for key, _, n, _, _ in BADGES}


def oral_stats(db, owner):
    return rows(db, """SELECT COUNT(*) AS done,coalesce(sum(stars),0) AS stars,
       coalesce(sum(json_extract(review,'$.level') IN ('优秀','熟练','达标')),0) AS passed
       FROM oral_lessons WHERE owner=? AND review IS NOT NULL""", (owner,))[0]


def earned(db, owner, session=None):
    sql = "SELECT badge id,title,at FROM english_badges WHERE owner=?"
    params = [owner]
    if session:
        sql += " AND session=?"
        params.append(session)
    return rows(db, sql + " ORDER BY at DESC,rowid DESC", params)


def metrics(db, owner, thresholds, unlocked):
    # Each indexed seek only counts as far as the largest still relevant
    # threshold. Do not replay a learner's complete history on every answer.
    limits = {}
    for key,_,_,metric,_ in BADGES:
        if key not in unlocked:
            limits[metric] = max(limits.get(metric,0),thresholds[key])
    values = {}
    for metric,limit in limits.items():
        if metric=="speak":
            values[metric] = oral_stats(db, owner)["passed"]
        else:
            values[metric], = db.execute("""SELECT count(*) FROM
                (SELECT 1 FROM english_events WHERE owner=? AND metric=? LIMIT ?)""",
                (owner,metric,limit)).fetchone()
    return values


def badges(db, owner, thresholds):
    unlocked = {r["id"]:date_at(r["at"]).isoformat() for r in earned(db, owner)}
    values = metrics(db,owner,thresholds,unlocked)
    if not unlocked and not any(values.values()):
        return []
    result = []
    for key, title, _, metric, condition in BADGES:
        target = thresholds[key]
        n = target if key in unlocked else min(target, values.get(metric, 0))
        result.append(dict(key="en-" + key, title=title, category="英语", target=target, progress=n,
                           condition=f"累计 {target} {condition}", unlockedOn=unlocked.get(key)))
    return result


def unlock(db, owner, settings, now, session=None):
    unlocked = {r["id"] for r in earned(db,owner)}
    values = metrics(db,owner,settings["thresholds"],unlocked)
    for key, title, _, metric, _ in BADGES:
        if key not in unlocked and values.get(metric, 0) >= settings["thresholds"][key]:
            db.execute("INSERT OR IGNORE INTO english_badges VALUES (?,?,?,?,?)",
                       (owner,key,title,now,session))


def unit_complete(unit, states):
    return bool(unit["items"]) and all(
        states.get(i["id"], {}).get("attempts" if i["kind"] == "text" else "ever")
        for i in unit["items"])


def milestones(ctx, session, idx, unit, item, state, facts):
    slot = [session, idx]
    concept = [ctx.book_id, item["id"]]
    events = dict(first=slot, days=ctx.day)
    if state["mode"] in ("listen", "dictation"):
        events["listen"] = slot
    if item["kind"] == "text" and state["mode"] in ("reader", "shadow"):
        events["reader"] = concept
    if facts["reviewed"] and facts["independent"]:
        events["review"] = slot
    if facts["mastered"] and item["kind"] == "word":
        events["words"] = concept
    if state["resolved"]:
        events["resolve"] = concept
    if facts["mastered"] or (item["kind"] == "text" and facts["first"]):
        if unit_complete(unit, ctx.states):
            events["unit"] = [ctx.book_id, unit["id"]]
            if all(unit_complete(u, ctx.states) for u in ctx.book["units"]):
                events["book"] = ctx.book_id
    ctx.db.executemany("INSERT OR IGNORE INTO english_events VALUES (?,?,?)",
                       [(ctx.owner,name,json.dumps(value)) for name,value in events.items()])
    unlock(ctx.db, ctx.owner, ctx.settings, ctx.now, session)


def unit_views(ctx):
    result = []
    lessons_filter = set(ctx.lessons)
    positions = {u["id"]:n for n,u in enumerate((ctx.book or {}).get("units",[]),1)}
    for unit in ctx.units.values():
        counts = dict.fromkeys(KINDS, 0)
        modes = {kind:set() for kind in KINDS}
        scoped_counts = dict.fromkeys(KINDS, 0)
        scoped_modes = {kind:set() for kind in KINDS}
        learned = mastered = 0
        for item in unit["items"]:
            kind = item["kind"]
            counts[kind] += 1
            modes[kind].update(ctx.available(item))
            if not lessons_filter or item["lesson"] in lessons_filter:
                scoped_counts[kind] += 1
                scoped_modes[kind].update(ctx.available(item))
            state = ctx.states.get(item["id"], {})
            learned += bool(state)
            mastered += level(state,kind,ctx.now) in LEVELS[3:5]
        completed = unit_complete(unit, ctx.states)
        stars = 3 if completed else 2 if learned and learned == sum(counts.values()) else int(learned > 0)
        lesson_counts = dict(Counter(i["lesson"] for i in unit["items"]))
        result.append(dict(id=unit["id"], title=unit["title"], counts=counts, learned=learned,
                           number=positions[unit["id"]], mastered=mastered, stars=stars,
                           lessons=list(lesson_counts), lessonCounts=lesson_counts,
                           selectedCounts=scoped_counts, selectedModes={k:sorted(v) for k,v in scoped_modes.items()},
                           modes={k:sorted(v) for k, v in modes.items()}))
    return result


TOTALS = ("done", "graded", "correct", "ms", "points", "goalPoints", "goalXp", "reviewed", "mastered", "introduced",
          "word", "phrase", "sentence", "text", "listen", "shadow", "game")


def daily_counts(ctx, length):
    dates = [(date_at(ctx.now) - timedelta(days=i)).isoformat() for i in reversed(range(length))]
    records = {r["day"]:r for r in rows(ctx.db, """
        SELECT day, count(*) done,count(correct) graded,coalesce(sum(correct),0) correct,sum(ms) ms,
          sum(points) points, sum(coalesce(json_extract(feedback,'$.growthTarget.points'),0)) goalPoints,
          sum(coalesce(json_extract(feedback,'$.growthTarget.xp'),0)) goalXp,
          sum(reviewed) reviewed,sum(mastered AND kind='word') mastered,
          sum(introduced AND kind='word') introduced, sum(kind='word') word,sum(kind='phrase') phrase,
          sum(kind='sentence') sentence,sum(kind='text') text,sum(mode IN ('listen','dictation')) listen,
          sum(mode='shadow') shadow,sum(game<>'') game
        FROM english_answers WHERE owner=? AND skipped=0 AND day BETWEEN ? AND ? GROUP BY day""",
        (ctx.owner, dates[0], dates[-1]))}
    return [records.get(d, dict(day=d, **dict.fromkeys(TOTALS,0))) for d in dates]


def report(ctx):
    upcoming = Counter()
    levels = dict.fromkeys(LEVELS, 0)
    for key, (_, item) in ctx.items.items():
        state = ctx.states.get(key,{})
        if item["kind"] == "word":
            levels[level(state,"word",ctx.now)] += 1
        if state:
            upcoming[max(0,(date_at(state["due"])-date_at(ctx.now)).days)] += 1
    future = [dict(day=(date_at(ctx.now)+timedelta(days=i)).isoformat(),count=upcoming[i]) for i in range(7)]
    return dict(days=daily_counts(ctx, 30), future=future, levels=levels, units=unit_views(ctx),
                achievements=earned(ctx.db,ctx.owner), oral=oral_stats(ctx.db,ctx.owner))
