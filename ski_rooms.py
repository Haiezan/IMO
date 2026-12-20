"""Short-lived, account-bound friendly races in the threaded family server."""

import math
import secrets
import threading

import game_time
from park_rules import require

APP = "extreme-skiing"
NAMES = ("雪豹", "冰狐", "飞鹰", "云雀", "星鹿", "白鲸", "雪兔", "松鼠")
LOCK = threading.Lock()
ROOMS = {}
# Distance downhill, lateral position, clearance, edge, steering, tuck, spin,
# flip, remaining fall, fall duration, direction, speed rollover flag and lateral speed.
BOUNDS = (
    (-120, 120),
    (0, 120),
    (-2, 2),
    (-1, 1),
    (0, 1),
    (-20, 20),
    (-13, 13),
    (0, 3),
    (0, 3),
    (-1, 1),
    (0, 48),
    (0, 1),
    (-48, 48),
)


def retire(room, uid):
    players = room["players"]
    if room["phase"] == "waiting":
        players.pop(uid)
    else:
        p = players[uid]
        if p["finish"] is None:
            p["out"] = True
        p["left"] = True
    if uid == room["host"]:
        room["host"] = next((key for key, p in players.items() if not p["left"]), None)


def maintain(now):
    for key, room in list(ROOMS.items()):
        players = room["players"]
        for uid, p in list(players.items()):
            if not p["left"] and now - p["seen"] > 20:
                retire(room, uid)
        if room["host"] is None or now - room["created"] > 4200:
            del ROOMS[key]
            continue
        active = [p for p in players.values() if not p["out"]]
        if room["phase"] == "loading":
            if len(active) < len(players) or len(active) < 2 or now - room["loading"] > 30:
                room["phase"] = "waiting"
                room["players"] = {u: p for u, p in players.items() if not p["out"]}
                for p in active:
                    p["ready"] = p["loaded"] = False
            elif all(p["loaded"] for p in active):
                room.update(phase="race", go=now + 4)
        if room["phase"] == "race":
            if now - room["go"] > 600:
                for p in active:
                    if p["finish"] is None:
                        p["out"] = True
            if all(p["finish"] is not None or p["out"] for p in players.values()):
                room.update(phase="results", end=now)


# Compare only the common time interval of two fresh segments. In
# particular, never sweep across a respawn, disconnect or pause.
def segment(p, now):
    if p["paused"] or p["out"] or p["finish"] is not None or not p.get("previous") or now - p["last"] > 0.5:
        return None
    start, a = p["previous"]
    b = p["frame"]
    dt = p["last"] - start
    if (
        not 0 < dt <= 0.55
        or a[8]
        or b[8]
        or not -0.1 <= b[0] - a[0] <= 46 * dt + 3
        or abs(b[1] - a[1]) > 32 * dt + 2
    ):
        return None

    def position(t):
        f = (t - start) / dt
        return tuple(a[i] + (b[i] - a[i]) * f for i in (0, 1, 2))

    return start, p["last"], position


def contact(room, p, q, first, second, now):
    start, end = max(first[0], second[0]), min(first[1], second[1])
    if start >= end:
        return

    def delta(t):
        return tuple(x - y for x, y in zip(first[2](t), second[2](t)))

    s, x, h = delta(start)
    s1, x1, h1 = delta(end)
    a, b = p["seat"], q["seat"]
    pair = tuple(sorted((a, b)))
    locked = room["pairs"].get(pair)
    if locked is not None:
        if now - locked >= 0.85 and (abs(s1) > 2.1 or abs(x1) > 1.17 or abs(h1) > 1.6):
            del room["pairs"][pair]
        return
    # Scale for ski length vs shoulder width. Include contacts that begin and
    # end between reports, e.g. two racers carving across one another.
    ds, dx = s1 - s, x1 - x
    scale = (0.91 / 1.65) ** 2
    t = min(1, max(0, -(s * ds * scale + x * dx) / max(1e-9, ds * ds * scale + dx * dx)))
    if (s + t * ds) ** 2 * scale + (x + t * dx) ** 2 > 0.91**2 or abs(h + t * (h1 - h)) > 1.18:
        return
    rear = (a if s < 0 else b) if abs(s) > 0.72 and abs(x) < 0.86 else None
    side = (1 if x > 0 else -1) if abs(x) > 0.04 else (1 if a > b else -1)
    # The follower may have braked against the predicted leader already.
    # Include the pre-contact velocity when estimating the closing speed.
    closing = 0
    for left, right in ((p["previous"][1], q["previous"][1]), (p["frame"], q["frame"])):
        closing = max(closing, -(left[13] - right[13]) * side)
        if rear is not None:
            closing = max(closing, (left[11] - right[11]) * (1 if rear == a else -1))
    room["pairs"][pair] = now
    room["serial"] += 1
    room["contacts"].append(
        dict(
            id=room["serial"],
            at=round(now - room["go"], 3),
            a=a,
            b=b,
            side=side,
            rear=rear,
            power=round(min(1, 0.23 + closing / 16), 3),
        )
    )
    del room["contacts"][:-32]


def receive(room, p, data, now):
    if p["finish"] is not None or p["out"]:
        return
    frame = data.get("frame")
    elapsed = now - room["go"]
    if elapsed < 0 or frame is None:
        return
    length = room["length"]
    require(isinstance(frame, list) and len(frame) == len(BOUNDS) + 1, "位置数据不完整。")
    for value, (lo, hi) in zip(frame, ((0, length + 1),) + BOUNDS):
        require(type(value) in (int, float) and lo <= value <= hi and math.isfinite(value), "位置数据无效。")
    # Only server time counts. Pauses do not shorten a lap. A distance budget
    # permits ordinary packet jitter without granting a fresh bonus each packet.
    budget = min(p["budget"] + 46 * (now - p.get("last", room["go"])), 46 * 21)
    travelled = max(0, frame[0] - (p["frame"] or [0])[0])
    require(travelled <= budget and frame[0] <= elapsed * 46 + 2, "滑行进度异常。")
    p["previous"] = (p["last"], p["frame"]) if p["frame"] and not p["paused"] else None
    p.update(frame=frame, last=now, budget=min(15, budget - travelled))
    if frame[0] >= length:
        p["finish"] = round(elapsed, 3)
    elif elapsed >= 1 and (first := segment(p, now)):
        for q in room["players"].values():
            if q is not p and (second := segment(q, now)):
                contact(room, p, q, first, second, now)


def snapshot(r, me, now):
    return dict(
        code=r["code"],
        contacts=[e for e in r["contacts"] if me["seat"] in (e["a"], e["b"]) and now - r["go"] - e["at"] < 1],
        level=r["level"],
        bots=r["bots"],
        phase=r["phase"],
        me=me["seat"],
        host=r["players"][r["host"]]["seat"],
        clockTime=round(r.get("end", now) - r.get("go", now), 3),
        players=[
            dict(
                seat=p["seat"],
                name=NAMES[p["seat"]],
                ready=p["ready"],
                loaded=p["loaded"],
                out=p["out"],
                finish=p["finish"],
                paused=p["paused"] or now - p["seen"] > 3,
                age=round(max(0, now - p.get("last", now)), 3),
                frame=p["frame"],
            )
            for p in r["players"].values()
        ],
    )


def command(db, uid, grade, d, allowed, levels, now):
    client = d.get("parkClient")
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏。")
    cmd = d.get("cmd")
    code = d.get("code", "")
    require(isinstance(code, str) and len(code) <= 6, "请输入六位房间号。")
    scope = db.execute("PRAGMA database_list").fetchone()[2]
    with LOCK:
        maintain(now)
        if cmd in ("create", "join"):
            game_time.allow_next(db, uid)
            require(allowed(), "请先完成今天的入园任务。")
            previous = next(
                (
                    r
                    for (path, _), r in ROOMS.items()
                    if path == scope and uid in r["players"] and not r["players"][uid]["left"]
                ),
                None,
            )
            if previous:
                require(
                    previous["players"][uid]["client"] == client
                    and (cmd == "create" or previous["code"] == code),
                    "此账号已在其他房间或设备参赛，请先退出或等待 20 秒。",
                )
                require(previous["phase"] == "waiting", "本场比赛已开始。")
                return snapshot(previous, previous["players"][uid], now)
            if cmd == "create":
                level = d.get("level")
                require(type(level) is int and 0 <= level < len(levels), "请选择雪道。")
                require(len(ROOMS) < 256, "房间已满，请稍后再试。")
                code = str(100000 + secrets.randbelow(900000))
                while (scope, code) in ROOMS:
                    code = str(100000 + secrets.randbelow(900000))
                ROOMS[scope, code] = dict(
                    code=code,
                    created=now,
                    phase="waiting",
                    level=level,
                    length=levels[level]["length"],
                    bots=0,
                    host=uid,
                    players={},
                    serial=0,
                    contacts=[],
                    pairs={},
                )
            r = ROOMS.get((scope, code))
            require(r and r["phase"] == "waiting", "房间不存在或已开赛。")
            players = r["players"]
            require(len(players) + r["bots"] < 8, "房间已满，请房主减少 AI。")
            seat = next(i for i in range(8) if all(p["seat"] != i for p in players.values()))
            players[uid] = dict(
                client=client,
                grade=grade,
                seat=seat,
                ready=False,
                loaded=False,
                seen=now,
                paused=False,
                frame=None,
                finish=None,
                out=False,
                left=False,
                budget=2,
            )
        r = ROOMS.get((scope, code))
        require(r, "房间已关闭，请重新加入。")
        players = r["players"]
        p = players.get(uid)
        require(
            p and p["client"] == client and p["grade"] == grade and not p["left"], "已离开比赛，请重新加入。"
        )
        if cmd == "leave":
            retire(r, uid)
            maintain(now)
            return {}
        p["seen"] = now
        if cmd == "bots":
            count = d.get("bots")
            require(r["phase"] == "waiting" and r["host"] == uid, "只有房主可以配置选手。")
            require(
                type(count) is int and 0 <= count <= min(6, 8 - len(players)), "真人与 AI 合计最多 8 人。"
            )
            r["bots"] = count
        elif cmd == "ready":
            require(r["phase"] == "waiting" and type(d.get("ready")) is bool, "当前无法更改准备状态。")
            game_time.allow_next(db, uid)
            require(allowed(), "请先完成今天的入园任务。")
            p["ready"] = d["ready"]
        elif cmd == "launch":
            require(r["phase"] == "waiting" and r["host"] == uid, "仅房主可以开始比赛。")
            require(
                len(players) >= 2 and all(v["ready"] and now - v["seen"] < 5 for v in players.values()),
                "需要至少两名真人，且全员在线并准备。",
            )
            r.update(phase="loading", loading=now)
        elif cmd == "loaded":
            require(r["phase"] in ("loading", "race"), "本次出发已取消。")
            game_time.allow_next(db, uid)
            require(allowed(), "入园资格已变更。")
            p["loaded"] = True
            maintain(now)
        elif cmd == "sync":
            if r["phase"] == "race" and p["finish"] is None and not p["out"]:
                clock = game_time.status(db, uid)
                if clock["remainingSeconds"] == 0:
                    p["out"] = True
                elif d.get("paused") is True:
                    p["paused"] = True
                else:
                    resuming = not p.get("started") or p["paused"]
                    if resuming:
                        require(allowed(), "入园资格已变更。")
                    receive(r, p, d, now)
                    if resuming:
                        game_time.visit(db, uid, grade, APP)
                        p["started"] = True
                    game_time.pulse(db, uid, client, source=(grade, APP))
                    p["paused"] = False
                maintain(now)
        else:
            require(cmd in ("poll", "create", "join"), "未知房间操作。")
        return snapshot(r, p, now)
