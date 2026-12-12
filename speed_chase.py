"""Account-wide training records. Only the English engine may award wallet credit."""
from datetime import datetime, timedelta
import json
import math
import re
import secrets
import time

import game_time
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS chase_runs(
 owner TEXT NOT NULL REFERENCES users(id), id TEXT NOT NULL, grade INTEGER NOT NULL,
 started REAL NOT NULL, config TEXT NOT NULL, contract TEXT, finished REAL, receipt TEXT,
 PRIMARY KEY(owner,id));
CREATE INDEX IF NOT EXISTS chase_history ON chase_runs(owner,finished DESC);
CREATE TABLE IF NOT EXISTS chase_profiles(
 owner TEXT PRIMARY KEY REFERENCES users(id), state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chase_badges(
 owner TEXT NOT NULL REFERENCES users(id), badge TEXT NOT NULL, grade INTEGER NOT NULL,
 day TEXT NOT NULL, PRIMARY KEY(owner,badge));
"""
INPUT_MODES = ("keyboard", "touch")
MODES = ("chase", "escape", "training", "story", "race", "test", "practice")
MAPS = ("city", "park", "forest", "snow", "desert", "future")
CHALLENGES = ("", "clean", "timed", "extreme", "combo", "left", "right", "weak", "review", "boss", "record", "words")
BADGES = {
    "first": ("初出茅庐", "完成第一局有效练习", lambda p, s: p["runs"] >= 1),
    "letters": ("键盘探索者", "正确输入过全部 26 个字母", lambda p, s: len(p["letters"]) == 26),
    "caught": ("实习警员", "第一次成功抓捕", lambda p, s: p["captures"] >= 1),
    "detective": ("神探", "累计成功抓捕 50 次", lambda p, s: p["captures"] >= 50),
    "escape": ("逃脱大师", "累计成功逃脱 50 次", lambda p, s: p["escapes"] >= 50),
    "clean": ("百发百中", "一局无误输入至少 30 个字符", lambda p, s: s["correct"] >= 30 and not s["errors"]),
    "combo": ("行云流水", "连续正确输入 100 个字符", lambda p, s: s["maxCombo"] >= 100),
    "fast": ("键盘飞人", "有效速度达到 60 WPM", lambda p, s: p["bestWpm"] >= 60),
    "flash": ("闪电之手", "有效速度达到 100 WPM", lambda p, s: p["bestWpm"] >= 100),
    "words": ("单词猎人", "累计输入 1000 个英文单词", lambda p, s: p["words"] >= 1000),
    "all": ("全能选手", "完成九段全部 27 节训练", lambda p, s: len(p["lessons"]) == 27),
    "maps": ("世界旅行家", "在全部六张地图中获胜", lambda p, s: len(p["maps"]) == len(MAPS)),
    "record": ("超越自我", "刷新有效个人速度纪录", lambda p, s: s["record"]),
}


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def input_mode(data):
    mode = data.get("inputMode", "keyboard")
    require(mode in INPUT_MODES, "请选择实体键盘或触屏输入。")
    return mode


def empty_profile():
    return dict(
        stage=1, bestWpm=0, levels={}, lessons={}, ghosts={}, keys={}, pairs={}, missed={},
        runs=0, wins=0, captures=0, escapes=0, words=0, maps=[], mastery={})


def profiles(db, owner):
    # Keep keyboard fields at their legacy JSON paths. No database migration
    # or copy of existing history is needed when touch is first selected.
    row = db.execute("SELECT state FROM chase_profiles WHERE owner=?", (owner,)).fetchone()
    keyboard = json.loads(row[0]) if row else empty_profile()
    touch = keyboard.pop("touch", None) or empty_profile()
    coins = keyboard.pop("coins", 0)
    return dict(keyboard=keyboard, touch=touch, coins=coins)


def save_profiles(db, owner, account):
    raw = dict(account["keyboard"], touch=account["touch"], coins=account["coins"])
    db.execute("INSERT OR REPLACE INTO chase_profiles VALUES(?,?)", (owner, encode(raw)))


def summary(db, owner):
    row = db.execute("""SELECT json_extract(state,'$.stage'),json_extract(state,'$.bestWpm'),
                               coalesce(json_extract(state,'$.touch.stage'),1),
                               coalesce(json_extract(state,'$.touch.bestWpm'),0)
                        FROM chase_profiles WHERE owner=?""", (owner,)).fetchone()
    return dict(zip(("stage", "bestWpm", "touchStage", "touchBestWpm"), row or (1, 0, 1, 0)))


def status(db, owner, mode="keyboard"):
    account = profiles(db, owner)
    p = dict(account[mode], coins=account["coins"], inputMode=mode)
    earned = dict(db.execute("SELECT badge,day FROM chase_badges WHERE owner=?", (owner,)))
    p["achievements"] = [dict(id=key, title=rule[0], condition=rule[1], day=earned.get(key))
                         for key, rule in BADGES.items()]
    records = db.execute("""SELECT receipt FROM chase_runs WHERE owner=? AND finished IS NOT NULL
                            AND coalesce(json_extract(config,'$.inputMode'),'keyboard')=?
                            ORDER BY finished DESC,rowid DESC LIMIT 200""", (owner, mode))
    p["history"] = [dict(json.loads(raw)["stats"], inputMode=mode) for raw, in records][::-1]
    # Aggregate by the household calendar even when more than 200 short runs
    # fit in a month. Never stream all the old receipts to a student device.
    now = datetime.fromtimestamp(time.time(), game_time.ZONE)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    p["periods"] = {}
    for period, since in (("month", today.replace(day=1)), ("week", today-timedelta(days=today.weekday()))):
        values = db.execute("""
            SELECT COUNT(*), TOTAL(json_extract(receipt,'$.stats.active')),
                   TOTAL(json_extract(receipt,'$.stats.elapsed')),
                   TOTAL(json_extract(receipt,'$.stats.correct')),
                   TOTAL(json_extract(receipt,'$.stats.errors'))
            FROM chase_runs WHERE owner=? AND finished>=? AND finished<=?
            AND coalesce(json_extract(config,'$.inputMode'),'keyboard')=?
        """, (owner, since.timestamp(), now.timestamp(), mode)).fetchone()
        p["periods"][period] = dict(zip(("runs","active","elapsed","correct","errors"), values),
                                    since=since.date().isoformat())
    return p


def number(value, low, high, *, integer=False):
    require((type(value) is int or (not integer and type(value) is float)) and low <= value <= high,
            "游戏数据超出范围，请核对本局记录。")
    return value


def settings(data, p):
    config = {}
    for name, choices in (("mode", MODES), ("role", ("police", "thief")), ("map", MAPS),
                          ("challenge", CHALLENGES), ("cue", ("copy", "zh", "listen", "picture"))):
        value = data.get(name, choices[0])
        require(value in choices, "请重新选择玩法、角色或地图。")
        config[name] = value
    for name, maximum in (("stage", 9), ("lesson", 3), ("level", 18)):
        config[name] = number(data.get(name, 1), 1, maximum, integer=True)
    config["distance"] = number(data.get("distance", 100), 0, 100000)
    config["book"] = data.get("book") or ""
    require(isinstance(config["book"], str), "教材编号无效。")
    mode = config["mode"]
    if config["challenge"] == "words":
        require(mode == "chase" and config["role"] == "police" and config["cue"] == "copy"
                and config["stage"] == 3, "单词追捕需要警察角色和第三阶段照打训练。")
    if mode in ("training", "test", "story"):
        require(config["cue"] == "copy", "请按课程提示进行训练。")
    if mode == "training":
        require(config["stage"] <= p["stage"], "请先完成前一阶段训练或参加测级。")
    if mode == "story":
        require(config["level"] == 1 or str(config["level"]-1) in p["levels"], "请先通过上一关。")
    if mode == "race":
        require(config["distance"] in (100, 200, 400), "请选择有效赛程。")
    return config


def start(db, owner, grade, data, allowed):
    import chase_english
    game_time.allow_next(db, owner)
    require(allowed(), "请先完成今天的每日练习。")
    mode = input_mode(data)
    config = settings(data, profiles(db, owner)[mode])
    config["inputMode"] = mode
    contract = chase_english.contract(db, owner, grade, config)
    run, now = secrets.token_hex(16), time.time()
    db.execute("DELETE FROM chase_runs WHERE owner=? AND finished IS NULL AND started<?",
               (owner, now - 7*86400))
    db.execute("""INSERT INTO chase_runs(owner,id,grade,started,config,contract) VALUES(?,?,?,?,?,?)""",
               (owner, run, grade, now, encode(config), encode(contract)))
    game_time.visit(db, owner, grade, "chase")
    # The first key sends parkPulse. Waiting on the ready screen is free.
    game_time.register_source(db, owner, data.get("parkClient", "legacy"), (grade, "chase"), int(now))
    return dict(id=run, seed=secrets.randbits(32))


def statistics(result, config, now, started):
    require(isinstance(result, dict) and type(result.get("won")) is bool, "请核对追逐结果。")
    seconds = max(0, now-started)
    elapsed = number(result.get("elapsed"), 0, seconds + 2)
    active = number(result.get("active"), 0, elapsed + .1)
    correct = number(result.get("correct"), 0, 10**7, integer=True)
    errors = number(result.get("errors"), 0, 10**7, integer=True)
    require(correct + errors <= 30 * min(seconds, elapsed + 2) + 10, "输入速度超过计时范围。")
    score = dict(config, day=datetime.fromtimestamp(now, game_time.ZONE).date().isoformat(), at=int(now),
                 elapsed=round(elapsed, 3), active=round(active, 3), correct=correct, errors=errors,
                 words=number(result.get("words", 0), 0, correct, integer=True),
                 maxCombo=number(result.get("maxCombo", 0), 0, correct, integer=True),
                 rank=number(result.get("rank", 0), 0, 20, integer=True),
                 peakWpm=number(result.get("peakWpm", 0), 0, 360),
                 coins=number(result.get("coins", 0), 0, 2*math.ceil((elapsed*12+16)/37), integer=True),
                 won=bool(correct and result["won"]))
    # Mirror the positive Math.round used by Typing at half tenths.
    def tenth(value):
        return math.floor(value*10 + .5)/10
    score["accuracy"] = tenth(correct*100/max(1, correct+errors))
    score["cpm"] = tenth(correct*60/max(1, elapsed))
    score["wpm"] = tenth(correct*12/max(1, elapsed))
    if score["mode"] == "training":
        score["won"] = correct >= 20 + 3*(score["stage"]-1) and score["accuracy"] >= 80
    if score["challenge"] == "words":
        score["won"] = score["won"] and score["words"] >= 5 and elapsed <= 60
    score["stars"] = (1 + int(score["accuracy"] >= 90)
                      + int(score["accuracy"] >= 96 and score["maxCombo"] >= 8)) if score["won"] else 0
    return score


def merge_samples(p, result, stats):
    for field, size in (("keys", 1), ("pairs", 2)):
        table = result.get(field, {})
        require(isinstance(table, dict) and len(table) <= 95**size, "键位统计格式不正确。")
        correct = errors = 0
        for key, sample in table.items():
            require(len(key) == size and key.isascii() and key.isprintable() and isinstance(sample, dict),
                    "请检查键位记录。")
            good = number(sample.get("correct"), 0, stats["correct"], integer=True)
            bad = number(sample.get("errors"), 0, stats["errors"], integer=True)
            ms = number(sample.get("ms"), 0, 10**10)
            correct += good
            errors += bad
            value = p[field].setdefault(key, dict(correct=0, errors=0, ms=0))
            value["correct"] += good
            value["errors"] += bad
            value["ms"] += round(ms)
        require(correct <= stats["correct"] and errors <= stats["errors"], "键位次数超过本局记录。")
    missed = result.get("missed", {})
    require(isinstance(missed, dict), "请检查易错词记录。")
    total = 0
    for word, count in missed.items():
        if re.fullmatch(r"[a-zA-Z'-]{1,64}", word):
            total += number(count, 0, stats["errors"], integer=True)
            require(total <= stats["errors"], "易错词次数超过本局错误数。")
            p["missed"][word] = p["missed"].get(word, 0) + count
    for field, limit in (("missed", 200), ("pairs", 1024)):
        if len(p[field]) > limit:
            weight = (lambda k: p[field][k]) if field == "missed" else (
                lambda k: (p[field][k]["errors"], p[field][k]["correct"]))
            top = sorted(p[field], key=weight, reverse=True)[:limit]
            p[field] = {key:p[field][key] for key in top}


def letters(p):
    return {k.lower() for k, counts in p.get("keys", {}).items() if k.isalpha() and counts["correct"]}


def train(p, s, result):
    if s["mode"] == "test" and s["elapsed"] >= 29.9 and s["accuracy"] >= 80:
        # Placement also needs a varied sample and a sustained sequence.
        distinct = len(letters(result))
        for tier, target in enumerate((3, 5, 8, 12, 16, 21, 28, 36), start=2):
            if (s["wpm"] >= target and s["maxCombo"] >= tier
                    and distinct >= tier and s["accuracy"] >= 78 + 2*tier):
                p["stage"] = max(p["stage"], tier)
    if s["mode"] != "training" or not s["won"]:
        return
    stage = s["stage"]
    key = f'{stage}-{s["lesson"]}'
    p["lessons"][key] = max(s["stars"], p["lessons"].get(key, 0))
    # Count each skill once across historical bests; players can improve on a retry.
    known = sum(v["correct"] > v["errors"] for v in result.get("keys", {}).values())
    if known >= 2 and s["maxCombo"] >= 3 + stage and s["wpm"] >= (stage-1)*2:
        p["mastery"][key] = True
    tasks = [f"{stage}-{i}" for i in range(1, 4)]
    if all(k in p["lessons"] for k in tasks) and any(k in p["mastery"] for k in tasks):
        p["stage"] = min(9, max(p["stage"], stage + 1))


def race(p, s, result):
    distance, elapsed = s["distance"], s["elapsed"]
    key = str(int(distance))
    if number(result.get("pos", 0), 0, 10**7) < distance or not elapsed:
        s.update(won=False, stars=0)
        return
    previous = p["ghosts"].get(key)
    if previous and previous["elapsed"] <= elapsed:
        return
    trace = result.get("trace")
    require(isinstance(trace, list) and len(trace) == math.ceil(elapsed)+1 and trace[0] == 0,
            "缺少有效的竞速轨迹。")
    ghost = []
    for pos in trace:
        previous_pos = ghost[-1] if ghost else 0
        ghost.append(number(pos, previous_pos, min(distance, previous_pos+12.01)))
    if ghost[-1] == distance and len(ghost) <= 3601:
        p["ghosts"][key] = dict(elapsed=elapsed, trace=ghost)


def badge_totals(account, mode):
    # Aggregate only for the account's badges, never for training or records.
    # Speed and personal records are always evaluated within one input mode.
    k, t = account["keyboard"], account["touch"]
    return dict(account[mode], captures=k["captures"] + t["captures"], escapes=k["escapes"] + t["escapes"],
                words=k["words"] + t["words"], maps=set(k["maps"]) | set(t["maps"]),
                letters=letters(k) | letters(t), lessons=k["lessons"] | t["lessons"])


def progress(db, owner, grade, account, s, result):
    p = account[s["inputMode"]]
    s["record"] = False
    if s["cue"] == "copy":
        merge_samples(p, result, s)
    else:
        merge_samples(p, dict(missed=result.get("missed", {})), s)
    if not s["correct"]:
        s["coins"] = 0
        if s["errors"]:
            save_profiles(db, owner, account)
        return []
    if s["mode"] == "race":
        race(p, s, result)
    train(p, s, result)
    valid = s["elapsed"] >= 8 and s["active"] >= 5 and s["correct"] >= 20 and s["accuracy"] >= 80
    if valid and p["bestWpm"] < s["wpm"] <= 300:
        s["record"] = bool(p["bestWpm"])
        p["bestWpm"] = s["wpm"]
    p["runs"] += 1
    p["words"] += s["words"]
    account["coins"] += s["coins"]
    if s["won"]:
        p["wins"] += 1
        if s["mode"] in ("chase", "escape", "story") and s["challenge"] not in ("record", "combo"):
            p["captures" if s["role"] == "police" else "escapes"] += 1
        if s["mode"] == "story":
            level = str(s["level"])
            p["levels"][level] = max(p["levels"].get(level, 0), s["stars"])
        if s["mode"] not in ("practice", "test") and s["map"] not in p["maps"]:
            p["maps"].append(s["map"])
    unlocked = []
    totals = badge_totals(account, s["inputMode"])
    for badge, (title, _, earned) in BADGES.items():
        if earned(totals, s) and db.execute("INSERT OR IGNORE INTO chase_badges VALUES(?,?,?,?)",
                                      (owner, badge, grade, s["day"])).rowcount:
            unlocked.append(title)
    save_profiles(db, owner, account)
    return unlocked


def settle(db, owner, grade, data):
    import chase_english
    run = data.get("id")
    require(isinstance(run, str) and re.fullmatch("[a-f0-9]{32}", run), "请确认本局编号。")
    row = db.execute("""SELECT started,config,contract,receipt FROM chase_runs
                        WHERE owner=? AND id=? AND grade=?""", (owner, run, grade)).fetchone()
    require(row, "未找到本账号的追逐记录。")
    config = json.loads(row[1])
    # Retries and late submissions must use the original run's input mode.
    mode = config["inputMode"] = input_mode(config)
    if row[3]:
        receipt = json.loads(row[3])
        receipt["stats"]["inputMode"] = mode
        return dict(receipt, status=status(db, owner, mode))
    now, result = time.time(), data.get("result")
    stats = statistics(result, config, now, row[0])
    stats["id"] = run
    unlocked = progress(db, owner, grade, profiles(db, owner), stats, result)
    reward = chase_english.grade_attempts(db, owner, grade, config, stats,
                                         result.get("attempts"), json.loads(row[2]))
    stats["points"] = reward["points"]
    receipt = dict(reward, stats=stats, unlocked=unlocked, stars=stats["stars"])
    db.execute("UPDATE chase_runs SET finished=?,receipt=? WHERE owner=? AND id=?",
               (now, encode(receipt), owner, run))
    game_time.pulse(db, owner, data.get("parkClient", "legacy"), stop=True, source=(grade, "chase"))
    return dict(receipt, status=status(db, owner, mode))


def command(db, owner, grade, data, allowed):
    op = data["op"]
    if op == "chaseStatus":
        return status(db, owner, input_mode(data))
    if op == "chaseEnglish":
        import chase_english
        return chase_english.materials(db, owner, grade, data.get("book"))
    if op == "chaseStart":
        return start(db, owner, grade, data, allowed)
    return settle(db, owner, grade, data)
