"""Reviewable Chinese skills and dictation terms, derived from existing student records."""
from datetime import date, timedelta
import json

import chinese_catalog as catalog
import chinese_learning as learning
import chinese_units as units
from family_growth import require
from homework import today


def due_skills(db, owner, day):
    """Count once per book, skill and exercise kind, using the same scope as start()."""
    pending = {}
    for key, revision, skill, kind, stage, due in db.execute("""
        SELECT m.book,b.live,m.skill,m.kind,m.stage,m.due FROM chinese_mastery m
        JOIN chinese_books b ON b.book=m.book AND b.live IS NOT NULL
        WHERE m.owner=? AND m.due<=?""", (owner, day)):
        pending.setdefault((key, revision), {})[skill, kind] = (stage, due)
    locked = learning.settings(db, owner).get("book")
    for (key, revision), skills in pending.items():
        if locked and key != locked:
            continue
        lessons = learning.allowed(db, owner, catalog.lookup(db, key, revision))
        active = skills.keys() & {(q["skill"], q["kind"]) for l in lessons for q in l["questions"]}
        for identity in active:
            yield key, *skills[identity]


def _pool(db, owner, book, revision, source, sections):
    """Resolve the original exercise against the currently permitted pages or lesson."""
    if source.get("unit"):
        if book not in sections:
            sections[book] = units.sections(db, owner, dict(book=book, revision=revision))
        lessons = [l for u in sections[book] if u["id"] == source["unit"] for l in u["lessons"]
                   if source.get("first") is None or l["first"] == source["first"]]
    else:
        _, lessons = units.selected(db, owner, dict(book=book, revision=revision,
                                                   lesson=source["lesson"], lessonOnly=True))
    if not lessons:
        return {}
    items = units.targets(lessons, source["mode"])
    return {i["text"]: dict(cue=i["cue"], kinds=i.get("kinds") or [i["kind"]],
                            chars=i.get("chars", []), source=dict(source, lesson=lessons[0]["anchor"]))
            for i in items}


def _attempts(db, owner, only_book):
    # Read neither attachments nor the general AI commentary. The original targets
    # stay authoritative when a delayed photo assessment supplies the answers.
    rows = db.execute("""
        SELECT w.book,b.live,w.lesson,w.kind,v.day,v.detail,
               CASE WHEN a.state='done' AND v.media IS NOT NULL THEN a.payload END
        FROM chinese_works w JOIN chinese_work_versions v ON v.work=w.id
        JOIN chinese_books b ON b.book=w.book AND b.live IS NOT NULL
        LEFT JOIN chinese_assessments a ON a.owner=w.owner AND a.work=w.id AND a.version=v.version
        WHERE w.owner=? AND w.kind IN ('课内字词默写','生字默写') AND (?='' OR w.book=?)
        ORDER BY v.day,v.rowid""", (owner, only_book, only_book))
    pools, sections = {}, {}
    for key, revision, lesson, kind, day, raw, graded in rows:
        detail = json.loads(raw)
        if kind == "生字默写":
            entries = [dict(target=detail["char"], correct=detail.get("correct"))]
        else:
            entries = detail["rows"]
        feedback = json.loads(graded).get("rows", []) if graded else []
        for index, entry in enumerate(entries):
            if entry.get("skipped"):
                continue
            term = entry["target"]
            ok = entry.get("correct")
            if ok is None and index < len(feedback):
                mark = feedback[index]
                if mark.get("target") == term and mark.get("answer") not in ("", "待复核", "需复核", None):
                    ok = mark.get("correct")
            if type(ok) is not bool:
                continue
            # Review rounds retain the original scope per term, even if an older
            # work is subsequently deleted. Legacy rounds encoded one shared scope.
            source = entry.get("source") or dict(lesson=lesson, unit=detail.get("unit"),
                                                 first=detail.get("first"), mode=detail.get("mode", "字"))
            cache_key = (key, catalog.encode(source))
            if cache_key not in pools:
                try:
                    pools[cache_key] = _pool(db, owner, key, revision, source, sections)
                except (OSError, ValueError):
                    # With a missing private index or restricted lesson the original
                    # record remains in the portfolio, but cannot start a new round.
                    pools[cache_key] = {}
            target = pools[cache_key].get(term)
            if target:
                yield key, term, target, day, ok, bool(entry.get("hinted"))


def words(db, owner, only_book=""):
    """Replay confirmed results so retries, deletions and old portfolios need no migration."""
    locked = learning.settings(db, owner).get("book")
    if locked and only_book and locked != only_book:
        return []
    states = {}
    for key, term, target, day, ok, hinted in _attempts(db, owner, locked or only_book):
        item = states.setdefault((key, term), dict(book=key, text=term, attempts=0, correct=0,
                                                  stage=0, due=day, last=""))
        item.update(target)
        item["attempts"] += 1
        item["correct"] += int(ok)
        item["wrong"] = not ok
        if not ok or hinted:
            item["stage"] = max(0, item["stage"]-1) if ok else 0
            delay = 1
        elif day >= item["due"] and day != item["last"]:
            item["stage"] = min(len(learning.INTERVALS), item["stage"]+1)
            delay = learning.INTERVALS[item["stage"]-1]
        else:
            delay = None
        if delay:
            item["due"] = (date.fromisoformat(day) + timedelta(days=delay)).isoformat()
        item["last"] = day
    return sorted(states.values(), key=lambda x: (x["due"], x["book"], x["text"]))


def review_pool(db, owner, book, lesson, expected):
    require(isinstance(expected, list) and 1 <= len(expected) <= 20 and
            all(isinstance(w, str) for w in expected), "请选择 1 至 20 个字词。")
    by_text = {item["text"]: item for item in words(db, owner, book)}
    require(all(w in by_text for w in expected), "可复习的字词已变化，请重新打开生字词本。", 409)
    items = [by_text[w] for w in expected]
    require(items[0]["source"]["lesson"] == lesson, "复习课文已变化，请重新选择。", 409)
    return items


def summary(db, owner):
    day = today()
    skills, due = {}, {}
    oldest, weak = day, 0
    for book, stage, deadline in due_skills(db, owner, day):
        skills[book] = skills.get(book, 0) + 1
        oldest = min(oldest, deadline)
        weak += int(stage < 2)
    terms = words(db, owner)
    for item in terms:
        if item["due"] <= day:
            due[item["book"]] = due.get(item["book"], 0) + 1
            oldest = min(oldest, item["due"])
            weak += int(item["stage"] < 2)
    return dict(skills=skills, words=due, total=sum(skills.values())+sum(due.values()),
                weak=weak, overdue=(date.fromisoformat(day)-date.fromisoformat(oldest)).days,
                wordCount=len(terms), wrong=sum(w["wrong"] for w in terms),
                mastered=sum(w["stage"] >= 3 for w in terms),
                todayWords=sum(w["last"] == day for w in terms))
