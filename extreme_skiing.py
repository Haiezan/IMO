"""Family ski passes, isolated equipment/XP and per-course personal records."""

import json
import math
import random
import secrets
import time
from datetime import datetime

import game_time
import ski_rooms
from park_rules import require

APP = "extreme-skiing"
SCHEMA = """
CREATE TABLE IF NOT EXISTS ski_profiles(owner TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ski_runs(
 ticket TEXT PRIMARY KEY,owner TEXT NOT NULL,client TEXT NOT NULL,grade INTEGER NOT NULL,
 course INTEGER NOT NULL,mode TEXT NOT NULL,variant INTEGER NOT NULL,
 started REAL NOT NULL,used INTEGER NOT NULL,day TEXT NOT NULL,result TEXT);
CREATE INDEX IF NOT EXISTS ski_history ON ski_runs(owner,course,mode);
"""
MODES = ("race", "gate", "park", "escape", "endless", "roam", "quiz")
# Name, preferred event, length, secondary and gold objectives, weather, hour.
ROUTES = [
    ("新手训练", 0, 2200, "coins", 5, "time", 155, 0, 1),
    ("基础转向", 1, 2540, "turns", 4, "gates", 14, 0, 0),
    ("基础刹车", 0, 2440, "brakes", 2, "hits", 1, 1, 1),
    ("初次跳跃", 2, 2510, "jumps", 2, "style", 500, 2, 1),
    ("第一次速降比赛", 0, 3210, "rank", 3, "time", 165, 0, 2),
    ("松林穿梭", 0, 2940, "coins", 35, "hits", 1, 0, 0),
    ("连续弯道", 1, 3100, "gates", 18, "combo", 9, 1, 1),
    ("障碍挑战", 0, 3020, "hits", 2, "time", 165, 5, 1),
    ("林间跳跃", 2, 3450, "tricks", 4, "style", 3200, 2, 1),
    ("森林竞速", 0, 3600, "rank", 3, "rank", 1, 0, 2),
    ("冰面滑行", 0, 3100, "top", 75, "hits", 2, 0, 1),
    ("峡谷急转", 1, 3240, "gates", 22, "combo", 11, 2, 0),
    ("穿越冰洞", 0, 3350, "coins", 50, "hits", 1, 1, 1),
    ("飞跃冰河", 2, 3500, "air", 1.6, "style", 3800, 0, 1),
    ("冰川挑战赛", 0, 3750, "rank", 3, "time", 176, 2, 2),
    ("高山陡坡", 0, 3800, "top", 90, "time", 167, 0, 1),
    ("连续跳台", 2, 3360, "tricks", 6, "perfect", 3, 1, 0),
    ("高空特技", 2, 3400, "spin", 360, "style", 6000, 0, 2),
    ("极限速降", 0, 3900, "time", 182, "hits", 0, 6, 1),
    ("山巅冠军赛", 0, 4020, "rank", 2, "rank", 1, 0, 0),
    ("大雪天气", 0, 3240, "hits", 3, "coins", 66, 3, 1),
    ("强风挑战", 2, 3390, "tricks", 5, "style", 5500, 6, 1),
    ("低能见度滑行", 1, 3170, "gates", 19, "combo", 13, 5, 0),
    ("雪崩逃生", 3, 3460, "hits", 2, "time", 161, 3, 1),
    ("暴风雪极限挑战", 3, 3550, "time", 181, "hits", 0, 4, 2),
    ("夜间滑雪", 0, 3270, "coins", 55, "time", 160, 0, 3),
    ("极光森林", 1, 3500, "gates", 24, "combo", 15, 2, 4),
    ("梦幻冰宫", 0, 3600, "coins", 75, "hits", 1, 0, 4),
    ("星空飞跃", 2, 3730, "spin", 540, "style", 7200, 6, 4),
    ("极光终极冠军赛", 0, 4160, "rank", 2, "rank", 1, 2, 4),
]
LEVELS = [
    dict(
        id=i,
        name=name,
        mode=MODES[m],
        length=length,
        zone=i // 5,
        seed=3119 + i * 4817,
        goals=[[a, x], [b, y]],
        weather=w,
        time=h,
    )
    for i, (name, m, length, a, x, b, y, w, h) in enumerate(ROUTES)
]
DEFAULT = [0, 0, 7, 4, 6, 1, 0, 7, 1, 7]
# Read-only bridges. Daily grants never call the family wallet.
STUDY = {"奥数练习": 8, "英语练习": 12, "语文练习": 8, "错题复习": 10, "每日达标": 16}


def study(db, uid, grade, day):
    count, daily, review = db.execute(
        """SELECT count(*),
        count(distinct case when json_extract(value,'$.key')=? then json_extract(value,'$.id') end),
        max(json_extract(value,'$.tryNo')>1) FROM progress WHERE owner=? AND name LIKE 'attempt:%'
        AND json_extract(value,'$.day')=? AND json_extract(value,'$.grade')=?""",
        (f"daily-{grade}-{day}", uid, day, grade),
    ).fetchone()
    target = db.execute(
        "SELECT value FROM progress WHERE owner=? AND name=?", (uid, f"target:{grade}")
    ).fetchone()
    english = db.execute(
        "SELECT 1 FROM english_answers WHERE owner=? AND day=? AND skipped=0 LIMIT 1", (uid, day)
    ).fetchone()
    chinese = db.execute(
        """SELECT 1 FROM chinese_answers a JOIN chinese_sessions s ON a.session=s.id
                            WHERE s.owner=? AND a.day=? LIMIT 1""",
        (uid, day),
    ).fetchone()
    return [
        k
        for k, v in zip(STUDY, (count, english, chinese, review, daily >= (int(target[0]) if target else 5)))
        if v
    ]


def questions(db, uid, grade, seed, literary=False):
    import english_engine

    rng = random.Random(seed)
    pool = []

    def add(prompt, answers, explain, lang="zh-CN"):
        choices = list(map(str, answers))
        answer = choices[0]
        rng.shuffle(choices)
        pool.append(
            dict(prompt=prompt, choices=choices, correct=choices.index(answer), explain=explain, lang=lang)
        )

    for _ in range(14):
        a, b = rng.randint(2, min(15, 4 + grade * 2)), rng.randint(2, 9)
        op = "＋" if grade < 3 else "×"
        v = a + b if grade < 3 else a * b
        add(f"{a} {op} {b} = ?", [v, v + 1, v - 2], f"{a} {op} {b} = {v}")
    for start in (2, 5, 9):
        d = grade + 1
        add(
            f"找规律  {start}、{start+d}、{start+2*d}、？",
            [start + 3 * d, start + 4 * d, start + 2 * d + 1],
            f"每次加 {d}，下一项是 {start+3*d}",
        )
    add(
        "白日依山尽，下一句是？",
        ["黄河入海流", "春眠不觉晓", "低头思故乡"],
        "《登鹳雀楼》白日依山尽，黄河入海流",
    )
    add("一鸣惊＿", ["人", "山", "风"], "一鸣惊人，指突然做出惊人的成绩")
    add("雪融化后变成什么？", ["水", "沙", "盐"], "冰雪受热融化为水")
    add("哪个字读 shān？", ["山", "水", "石"], "山读 shān，山峰的山")
    ctx = english_engine.Context(db, uid, grade)
    if "games" not in ctx.settings["disabled"]:
        items = [
            (item["en"], item.get("zh", ""))
            for key, (_, item) in ctx.items.items()
            if len(item["en"]) <= 14
            and 0 < len(item.get("zh", "")) <= 6
            and ctx.states.get(key, {}).get("attempts")
        ]
        meanings = sorted(set(v for _, v in items))
        if len(meanings) >= 3:
            for word, zh in items[:12]:
                add(word, [zh] + rng.sample([v for v in meanings if v != zh], 2), word + " · " + zh, "en-US")
    rng.shuffle(pool)
    if literary:
        extra = pool
        pool = []
        for line, answer, author in [
            ("床前明月光", "疑是地上霜", "李白"),
            ("春眠不觉晓", "处处闻啼鸟", "孟浩然"),
            ("千山鸟飞绝", "万径人踪灭", "柳宗元"),
            ("锄禾日当午", "汗滴禾下土", "李绅"),
            ("独坐幽篁里", "弹琴复长啸", "王维"),
            ("好雨知时节", "当春乃发生", "杜甫"),
        ]:
            add(
                line + "，下一句是？",
                [answer, "黄河入海流", "粒粒皆辛苦"],
                author + " · " + line + "，" + answer,
            )
        rng.shuffle(pool)
        pool.extend(extra)
    return pool


def profile(db, uid):
    r = db.execute("SELECT data FROM ski_profiles WHERE owner=?", (uid,)).fetchone()
    return (
        json.loads(r[0])
        if r
        else dict(
            coins=0,
            xp=0,
            outfit=DEFAULT,
            owned=[],
            settings={},
            stars={},
            best={},
            badges=[],
            runs=0,
            distance=0,
            drop=0,
            elapsed=0,
            top=0,
            air=0,
            height=0,
            spin=0,
            score=0,
            found={},
            claims=[],
        )
    )


def save(db, uid, p):
    db.execute("INSERT OR REPLACE INTO ski_profiles VALUES(?,?)", (uid, json.dumps(p)))


def number(v, lo, hi):
    require(type(v) in (float, int) and lo <= v <= hi and math.isfinite(v), "滑雪记录超出范围。")
    return v


def settle(db, uid, p, row, a, clock, now):
    ticket, _, client, grade, i, mode, variant, started, used, day, result = row
    if result:
        return dict(profile=p, receipt=json.loads(result))
    require(isinstance(a, dict), "缺少滑雪记录。")
    level = LEVELS[i]
    elapsed = number(a.get("elapsed"), 1, 3602)
    require(elapsed <= now - started + 2, "请核对赛局用时。")
    if day == clock["day"]:
        cap = clock["limitMinutes"]
        measured = clock["usedSeconds"] if cap is None else min(clock["usedSeconds"], cap * 60)
        require(elapsed <= measured - used + 18, "游戏计时中断，请重新进入。")
    length = level["length"]
    distance = number(a.get("distance"), 0, elapsed * 46 + 1)
    sections = math.ceil(distance / 100) + 1
    bounds = dict(
        won=1,
        rank=9,
        top=230,
        air=10,
        height=65,
        spin=1080,
        perfectSpin=1080,
        hits=elapsed * 3 + 2,
        gates=sections * 3,
        miss=sections * 3,
        combo=sections * 3,
        coins=sections * 20,
        questions=sections,
        correct=sections,
        found=255,
        style=sections * 20000,
        score=sections * 3000,
        drop=distance * 2 + 20,
        time=elapsed * 6 + 60,
        turns=elapsed * 12,
        brakes=elapsed * 60,
        jumps=elapsed * 5,
        tricks=elapsed * 5,
        perfect=elapsed * 5,
    )
    r = {k: number(a.get(k), 0, v) for k, v in bounds.items()}
    for k in set(bounds) - {"top", "air", "height", "drop", "time"}:
        require(type(r[k]) is int, "计数无效。")
    require(
        r["rank"] >= 1
        and r["correct"] <= r["questions"]
        and r["combo"] <= r["gates"]
        and r["time"] >= elapsed - (sections * 2 if mode == "gate" else 0) - 0.01,
        "成绩不一致。",
    )
    require(
        (mode == "gate" or not r["gates"])
        and (mode == "quiz" or not r["questions"])
        and (mode != "quiz" or not r["coins"]),
        "赛制不一致。",
    )
    won = bool(r["won"])
    require(not won or (mode != "endless" and distance >= length - 0.1), "尚未通过终点。")
    require(distance >= 20 or elapsed >= 5, "滑行时间太短。")
    require(
        r["style"] <= 12000 * r["tricks"] + 150 * sections
        and r["spin"] % 180 == 0
        and r["perfectSpin"] <= r["spin"]
        and r["score"] <= sections * 1550
        and (mode != "quiz" or r["score"] == 200 * r["correct"]),
        "成绩与动作不一致。",
    )
    if mode == "quiz" and won:
        require(r["questions"] == len(range(153, length - 25, 221)), "答题旗门数不符。")
    r.update(distance=distance, elapsed=elapsed)
    r["score"] = int(r["score"] + distance + r["style"] + r["coins"] * 5)
    r["accuracy"] = round(100 * r["correct"] / max(1, r["questions"]))
    key = f"{i}:{mode}:{variant}"
    prev = p["best"].get(key)
    metric = {"endless": "distance", "park": "style", "roam": "score", "quiz": "accuracy"}.get(mode, "time")
    valid = won or mode in ("endless", "roam")
    record = valid and (prev is None or (r[metric] < prev if metric == "time" else r[metric] > prev))
    if record:
        p["best"][key] = r[metric]
    stars = 0
    if won and mode == level["mode"] and not variant:
        stars = 1 + sum(r[k] <= v if k in ("rank", "hits", "time") else r[k] >= v for k, v in level["goals"])
        p["stars"][str(i)] = max(stars, p["stars"].get(str(i), 0))
    for k in ("distance", "drop", "elapsed"):
        p[k] += r[k]
    for k in ("top", "air", "height", "spin", "score"):
        p[k] = max(p[k], r[k])
    p["runs"] += 1
    zone = str(i // 5)
    p["found"][zone] = p["found"].get(zone, 0) | r["found"]
    badges = {
        "初出茅庐": won,
        "风驰电掣": r["top"] >= 100,
        "雪山飞人": r["air"] >= 3,
        "旋转大师": r["spin"] >= 720,
        "空中传奇": r["perfectSpin"] >= 1080,
        "完美主义者": r["perfect"] >= 10,
        "森林精灵": won and i // 5 == 1 and not r["hits"],
        "旗门专家": r["combo"] >= 30,
        "雪崩幸存者": won and mode == "escape",
        "雪山旅行家": len(p["found"]) == 6,
        "百公里挑战": p["distance"] >= 100000,
        "千里雪痕": p["distance"] >= 1e6,
        "珠峰之巅": p["drop"] >= 8848.86,
        "冲出云端": p["drop"] >= 10000,
        "环游世界": p["distance"] >= 40075000,
    }
    new = [name for name, ok in badges.items() if ok and name not in p["badges"]]
    p["badges"].extend(new)
    today = clock["day"]
    week = datetime.fromisoformat(today).strftime("%G-W%V")
    if p.get("day") != today:
        p.update(day=today, claims=[])
    if p.get("week") != week:
        p.update(week=week, weekly=0, weeklyPaid=False)
    p["weekly"] += distance
    tasks = study(db, uid, grade, today)
    if won:
        tasks.append("每日完赛")
    if stars == 3:
        tasks.append("三星挑战")
    if won and level["weather"] in (3, 4, 6):
        tasks.append("风雪完赛")
    if record and prev is not None:
        tasks.append("突破纪录")
    if won and i == daily_level(today):
        tasks.append("今日限定")
    rewards = [k for k in tasks if k not in p["claims"]]
    p["claims"] += rewards
    gifts = []
    if "英语练习" in rewards:
        p["englishDays"] = p.get("englishDays", 0) + 1
        if p["englishDays"] >= 3 and "5-5" not in p["owned"]:
            p["owned"].append("5-5")
            gifts.append("玫瑰背包")
    if "每日达标" in rewards and "1-3" not in p["owned"]:
        p["owned"].append("1-3")
        gifts.append("紫晶雪衣")
    if "错题复习" in rewards:
        p["found"][zone] |= 1 << 7
        gifts.append("雪兔坡图鉴")
    if "语文练习" in rewards:
        p["literary"] = today
        gifts.append("诗词挑战")
    p["streak"] = p.get("streak", 0) + 1 if won else 0
    if p["streak"] >= 3 and "连续三次完赛" not in p["claims"]:
        p["claims"].append("连续三次完赛")
        rewards.append("连续三次完赛")
    if p["weekly"] >= 10000 and not p["weeklyPaid"]:
        p["weeklyPaid"] = True
        rewards.append("每周十公里")
    coins = min(r["coins"], 500) + sum(STUDY.get(k, 20) for k in rewards)
    xp = int(min(450, distance / 32) + stars * 30 + len(new) * 25 + len(rewards) * 15 + 30 * record)
    p["coins"] += coins
    p["xp"] += xp
    medal = (3 if r["rank"] == 1 else 2 if r["rank"] <= 3 else 1) if mode == "race" and won else 0
    receipt = dict(
        stats=r,
        medal=medal,
        gifts=gifts,
        stars=stars,
        record=record,
        previous=prev,
        metric=metric,
        coins=coins,
        xp=xp,
        badges=new,
        rewards=rewards,
    )
    save(db, uid, p)
    db.execute("UPDATE ski_runs SET result=? WHERE ticket=?", (json.dumps(receipt), ticket))
    return dict(profile=p, receipt=receipt)


def daily_level(day):
    return datetime.fromisoformat(day).toordinal() % len(LEVELS)


def ranking(db, uid, i, mode, variant, metric, personal):
    require(metric in ("time", "score", "style", "distance", "accuracy"), "榜单无效。")
    expr = "json_extract(result,'$.stats." + metric + "')"
    best = "MIN" if metric == "time" else "MAX"
    sql = f"""SELECT owner,{expr if personal else best+'('+expr+')'} AS value FROM ski_runs
        WHERE course=? AND mode=? AND variant=? AND result IS NOT NULL
        AND (json_extract(result,'$.stats.won')=1 OR mode IN ('endless','roam') OR ?)
        AND (? OR owner=?) {'' if personal else 'GROUP BY owner'} ORDER BY value {'ASC' if metric=='time' else 'DESC'} LIMIT 10"""
    return [
        dict(name="我" if owner == uid else "雪友 " + str(j + 1), value=v)
        for j, (owner, v) in enumerate(
            db.execute(sql, (i, mode, variant, mode == "escape" and metric == "distance", not personal, uid))
        )
    ]


def command(db, uid, grade, d, allowed):
    now = time.time()
    if d.get("action") == "room":
        return ski_rooms.command(db, uid, grade, d, allowed, LEVELS, now)
    p = profile(db, uid)
    action = d.get("action")
    clock = game_time.status(db, uid)
    if action == "status":
        if p.get("day") != clock["day"]:
            p["claims"] = []
        if p.get("week") != datetime.fromisoformat(clock["day"]).strftime("%G-W%V"):
            p["weekly"] = 0
        return dict(
            profile=p,
            levels=LEVELS,
            daily=daily_level(clock["day"]),
            clock=clock,
            study=study(db, uid, grade, clock["day"]),
        )
    if action == "save":
        outfit, settings = d.get("outfit"), d.get("settings")
        require(
            isinstance(outfit, list)
            and len(outfit) == 10
            and isinstance(settings, dict)
            and len(json.dumps(settings)) <= 2400,
            "装扮数据无效。",
        )
        for j, v in enumerate(outfit):
            require(type(v) is int and 0 <= v < (3 if j == 0 else 8), "装扮不存在。")
            key = f"{j}-{v}"
            if v not in (0, 1, DEFAULT[j]) and key not in p["owned"]:
                price = 20 + v * 5
                require(p["coins"] >= price, "雪花不足。")
                p["coins"] -= price
                p["owned"].append(key)
        p.update(outfit=outfit, settings=settings)
        save(db, uid, p)
        return dict(profile=p)
    i, mode, variant = d.get("level"), d.get("mode"), d.get("variant", 0)
    require(
        type(i) is int
        and 0 <= i < len(LEVELS)
        and mode in MODES
        and type(variant) is int
        and 0 <= variant <= (2 if mode == "gate" else 0),
        "请选择雪道。",
    )
    if action == "rank":
        return dict(rows=ranking(db, uid, i, mode, variant, d.get("metric"), d.get("personal") is True))
    client = d.get("parkClient")
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏。")
    if action == "start":
        game_time.allow_next(db, uid)
        require(allowed(), "请先完成今天的入园任务。")
        game_time.visit(db, uid, grade, APP)
        game_time.pulse(db, uid, client, source=(grade, APP))
        ticket = secrets.token_urlsafe(24)
        db.execute("DELETE FROM ski_runs WHERE owner=? AND result IS NULL", (uid,))
        db.execute(
            "INSERT INTO ski_runs VALUES(?,?,?,?,?,?,?,?,?,?,NULL)",
            (ticket, uid, client, grade, i, mode, variant, now, clock["usedSeconds"], clock["day"]),
        )
        return dict(
            ticket=ticket,
            clock=clock,
            questions=(
                questions(db, uid, grade, LEVELS[i]["seed"], p.get("literary") == clock["day"])
                if mode == "quiz"
                else []
            ),
        )
    require(isinstance(d.get("ticket"), str), "缺少雪票。")
    row = db.execute(
        """SELECT * FROM ski_runs WHERE ticket=? AND owner=? AND client=? AND grade=?
                   AND course=? AND mode=? AND variant=?""",
        (d["ticket"], uid, client, grade, i, mode, variant),
    ).fetchone()
    require(row, "本局已失效，请检查其他设备是否开局。")
    if action == "resume":
        game_time.allow_next(db, uid)
        require(not row[-1] and allowed(), "请重新进入雪场。")
        game_time.pulse(db, uid, client, source=(grade, APP))
        return dict(clock=clock)
    require(action == "finish", "未知操作。")
    return settle(db, uid, p, row, d.get("stats"), clock, now)
