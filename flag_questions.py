"""Read-only selection of family practice items for the flag race."""
from collections import defaultdict
from functools import lru_cache
import json
import os
from pathlib import Path
import random
import re
import shutil
import subprocess
import tempfile

import basic_grading
from park_rules import Rule, require

SUBJECTS = dict(math="数学", en="英语", zh="语文", life="常识")
COMPILER = Path(__file__).parent / "tools" / "flag_catalog.cjs"
WORDS = "教材词义"
CHINESE = "教材字词"


def numeric(value):
    if value in ("<", ">", "="):
        return ["<", "=", ">"]
    if not re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        return []
    places = len(value.partition(".")[2])
    unit = 10 ** places
    v = int(value.replace(".", ""))
    offsets = [-1, 1, -2, 2, -10, 10]
    choices = [v + d for d in offsets if v < 0 or v + d >= 0]
    return [value] + [f"{x / unit:.{places}f}" for x in random.sample(choices, 2)]


def make(subject, topic, text, answer, options, why, source):
    if (not answer or not why or not text.strip() or len(options) != 3 or
            len({x.strip().casefold() for x in options}) != 3 or answer not in options or
            max(map(len, options)) > 58 or len(text) > 170):
        return None
    return dict(subject=subject, topic=topic, text=text.strip(), answer=answer,
                options=options, why=why, source=source)


def compile_bank(grade, path):
    node = shutil.which("node")
    if not node:
        raise Rule("请在家庭主机上运行 python flag_questions.py 准备题库。")
    data = subprocess.check_output([node, str(COMPILER), str(grade)], timeout=12,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    rows = json.loads(data)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    os.replace(f.name, path)
    return rows


@lru_cache(maxsize=8)
def bank(grade, digest):
    path = basic_grading.cache_dir() / "flag-v1" / digest / f"{grade}.json"
    try:
        try:
            rows = json.loads(path.read_bytes())
        except (FileNotFoundError, ValueError):
            rows = compile_bank(grade, path)
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        raise Rule("当前年级题库准备失败，请重新生成夺旗题库。") from e
    groups = {s: defaultdict(list) for s in SUBJECTS}
    seen = set()
    for row in rows:
        s, answer = row["subject"], row.get("answer")
        if not answer or row.get("diagram") or row["grade"] != grade:
            continue
        if s == "math":
            opts = numeric(answer)
        elif row.get("kind") == "choice":
            opts = row["options"]
        else:
            continue
        q = make(s, row["topic"], row["text"], answer, opts,
                 row.get("explanation") or row.get("hint"), row["id"])
        if q and q["text"] not in seen:
            groups[s][q["topic"]].append(q)
            seen.add(q["text"])
    return groups


def restriction(db, uid):
    raw = db.execute("SELECT prefs FROM english_prefs WHERE owner=?", (uid,)).fetchone()
    return raw[0] if raw else "{}"


def vocab(db, uid, grade):
    import english_engine
    ctx = english_engine.Context(db, uid, grade)
    if not ctx.book or "games" in ctx.settings["disabled"]:
        return {}, None
    words = defaultdict(set)
    for unit, item in ctx.items.values():
        en, zh = item.get("en", "").strip(), item.get("zh", "").strip()
        if (unit["id"] in ctx.selected and item.get("kind") != "text"
                and 0 < len(zh) <= 14 and 0 < len(en) <= 28):
            words[en.casefold()].add(zh)
    return {k: next(iter(v)) for k, v in words.items() if len(v) == 1}, (ctx.book_id, ctx.revision)


def textbook_words(db, players):
    data = [vocab(db, uid, grade) for uid, grade in players]
    words = dict(set.intersection(*(set(w.items()) for w, _ in data)))
    meanings = set(words.values())
    if len(meanings) < 3:
        return []
    return [make("en", WORDS, word + " 的中文意思是？", meaning,
                 [meaning] + random.sample(sorted(meanings - {meaning}), 2),
                 word + " · " + meaning, "en-book") for word, meaning in words.items()]


def chinese_words(db, grade):
    import chinese_catalog
    pool = {}
    for key, revision in db.execute("SELECT book,live FROM chinese_books WHERE live IS NOT NULL"):
        if not revision:
            continue
        book = chinese_catalog.lookup(db, key, revision)
        if book["grade"] != grade:
            continue
        for lesson in chinese_catalog.lesson_list(book):
            for row in lesson["questions"]:
                if row.get("format", "choice") != "choice" or row["kind"] not in ("词语", "拼音", "识字"):
                    continue
                opts = row["options"]
                if len(opts) < 3 or re.search("文中|课文|如图|上文|这段|材料|短文", row["prompt"]):
                    continue
                ans = opts[row["correct"]]
                q = make("zh", CHINESE, row["prompt"], ans,
                         [ans] + [o for o in opts if o != ans][:2], row["explanation"], "zh-book")
                if q:
                    pool[q["text"]] = q
    return list(pool.values())


def topics_for(grade):
    return bank(grade, basic_grading.signature())


def catalog(db, uid, grade):
    basic = topics_for(grade)
    result = {s: {name: len(pool) for name, pool in rows.items() if len(pool) >= 8}
              for s, rows in basic.items()}
    prefs = json.loads(restriction(db, uid))
    if "games" in prefs.get("disabled", []):
        result["en"] = {}
    else:
        if prefs.get("locked"):
            result["en"] = {}
        size = len(textbook_words(db, [(uid, grade)]))
        if size:
            result["en"][WORDS] = size
    size = len(chinese_words(db, grade))
    if size:
        result["zh"][CHINESE] = size
    return result


def scope(db, players, subjects):
    # A publication change invalidates a running textbook match before another item can be served.
    parts = []
    if "en" in subjects:
        for uid, grade in players:
            raw = restriction(db, uid)
            cfg = json.loads(raw)
            require("games" not in cfg.get("disabled", []), "当前成员的英语游戏范围不可用，请重新选科。")
            require(not cfg.get("locked") or subjects["en"] == WORDS, "请选用共同开放的教材词义。")
            parts.append(raw)
        if subjects["en"] == WORDS:
            parts.extend(db.execute("SELECT id,live_revision FROM english_books ORDER BY id").fetchall())
    if subjects.get("zh") == CHINESE:
        parts.extend(db.execute("SELECT book,live FROM chinese_books ORDER BY book").fetchall())
    return parts


def weight(q):
    return len(q["text"]) + sum(map(len, q["options"])) // 2


def round_limit(settings):
    return (8 if settings["mode"] == "rush" else 6) + (2 if settings.get("game") == "town" else 0)


def deck(db, players, grades, settings):
    selected, rush = settings["subjects"], settings["mode"] == "rush"
    require(not rush or len(set(grades)) == 1, "抢答需要同一年级，不同年级可以轮流答题。")
    order = list(selected)
    random.shuffle(order)
    n = round_limit(settings)
    playoffs = 0 if settings.get("game") == "town" else 2
    needed = [order[i % len(order)] for i in range(n + playoffs)]
    used, result, prepared = set(), [], {}
    for grade in set(grades):
        for subject, topic in selected.items():
            if topic == WORDS and subject == "en":
                pools = {topic: textbook_words(db, players)}
            elif topic == CHINESE and subject == "zh":
                pools = {topic: chinese_words(db, grade)}
            else:
                pools = topics_for(grade)[subject]
            prepared[grade, subject] = {
                name: sorted((q for q in pool if not rush or len(q["text"]) <= 120), key=weight)
                for name, pool in pools.items() if not topic or topic == name
            }
    for index, subject in enumerate(needed):
        cards = {}
        for grade in sorted(set(grades)):
            seats = [0] if rush else [k for k, g in enumerate(grades) if g == grade]
            groups = prepared[grade, subject]
            candidates = []
            for topic, pool in groups.items():
                remaining = [q for q in pool if q["text"] not in used]
                if len(remaining) >= len(seats):
                    candidates.append(remaining)
            require(candidates, SUBJECTS[subject] + "所选范围可用题不足，请改选综合范围、减少人数或换科目。")
            pool = random.choice(candidates)
            # Pick a small window of similar reading loads; reserve the harder end for playoffs.
            level = "hard" if index >= n else settings["difficulty"]
            span = min(len(pool), max(len(seats), 10))
            stop = len(pool) - span
            lo, hi = {"easy": (0, stop // 2), "normal": (0, stop), "hard": (stop // 2, stop)}[level]
            start = random.randint(lo, hi)
            for seat, q in zip(seats, random.sample(pool[start:start+span], len(seats))):
                used.add(q["text"])
                cards[seat] = dict(q, options=random.sample(q["options"], 3))
        result.append(cards)
    return result


if __name__ == "__main__":
    for grade in range(1, 9):
        print(grade, {s: sum(map(len, groups.values())) for s, groups in topics_for(grade).items()})
