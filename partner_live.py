"""Two-seat friend arena. games.command holds BEGIN IMMEDIATE for every transition.

Only the host clock drives the simulation. Clients submit movement and a single
edge-triggered action per sequence number. The latest snapshot survives restart.
"""
import json
import math
import secrets
import time

import game_time
import partner_physics
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS partner_live_rooms (
 id TEXT PRIMARY KEY, code TEXT NOT NULL, host TEXT NOT NULL, guest TEXT,
 phase TEXT NOT NULL, updated REAL NOT NULL, state TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS partner_live_invites ON partner_live_rooms(code) WHERE phase='waiting';
CREATE INDEX IF NOT EXISTS partner_live_host ON partner_live_rooms(host,phase);
CREATE INDEX IF NOT EXISTS partner_live_guest ON partner_live_rooms(guest,phase);
"""
STEP = 1 / 30
STALE = 2.5
GRACE = 60
EMPTY = {"x": 0, "z": 0, "action": None}


def _source(room, player):
    return player["grade"], room["id"]


def _store(db, room, now):
    players = room["seats"]
    db.execute("""INSERT INTO partner_live_rooms VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET guest=excluded.guest,phase=excluded.phase,
        updated=excluded.updated,state=excluded.state""",
        (room["id"], room["code"], players[0]["uid"], players[1]["uid"] if len(players)>1 else None,
         room["phase"], now, json.dumps(room, separators=(",",":"), allow_nan=False)))


def _clock(db, room, stop=False):
    for p in room["seats"]:
        game_time.pulse(db, p["uid"], p["client"], stop=stop, source=_source(room,p), stop_room=stop)


def _stop(db, room, reason, winner=-1):
    if room["match"]:
        room["match"]["result"] = dict(winner=winner, reason=reason)
        room["phase"] = "done"
        _clock(db, room, True)
    else:
        room["phase"] = "closed"


def _pause(db, room, now):
    if room["phase"] == "running":
        room.update(phase="paused", until=now+GRACE)
        _clock(db,room,True)
        for p in room["seats"]:
            p["input"] = EMPTY.copy()


def _advance(db, room, now):
    phase, seats = room["phase"], room["seats"]
    if phase in ("done","closed"):
        return
    if phase == "waiting":
        for p in seats:
            if now-p["seen"] >= 5:
                p["ready"] = False
        if now >= room["until"] or any(now-p["seen"] > GRACE for p in seats):
            _stop(db,room,"expired")
        return
    last = min(p["seen"] for p in seats)
    if now-last >= GRACE or phase == "paused" and now>=room["until"]:
        _stop(db,room,"expired")
        return
    if any(game_time.status(db,p["uid"],now)["remainingSeconds"] == 0 for p in seats):
        _stop(db,room,"limit")
        return
    for p in seats:
        if now-p["seen"] > STALE:
            p["paused"] = True
            _pause(db,room,now)
    if room["phase"] == "paused":
        return
    _clock(db,room)
    # Do not burst through a long absence or keep moving on stale input.
    dt = min(STALE, now-room["tick"])
    if dt < STEP:
        return
    steps = int(dt/STEP)
    room["tick"] = now - (dt-steps*STEP)
    for i in range(steps):
        at = room["tick"] - (steps-i-1)*STEP
        inputs = [p["input"] if at-p.get("intent",0) <= .45 else EMPTY for p in seats]
        partner_physics.advance(room["match"], STEP, inputs)
        for p in seats:
            p["input"]["action"] = None
        result = room["match"]["result"]
        if result:
            _stop(db,room,result["reason"],result["winner"])
            break


def _active(db, uid, now):
    row = db.execute("""SELECT state FROM partner_live_rooms
        WHERE (host=? OR guest=?) AND phase IN ('running','waiting','paused') LIMIT 1""",(uid,uid)).fetchone()
    if row:
        room = json.loads(row[0])
        _advance(db,room,now)
        _store(db,room,now)
        if room["phase"] not in ("done","closed"):
            return room


def _seat(db, uid, grade, client, team, now, loan, roster):
    game_time.allow_next(db,uid)
    current = db.execute("SELECT state FROM partner_profiles WHERE owner=?", (uid,)).fetchone()
    unlocked = json.loads(current[0])["roster"] if current else ["fire","water"]
    require(isinstance(team,list) and len(team)==2 and team[0]!=team[1] and
            all(k in unlocked for k in team), "请选两位已经结识的伙伴。")
    require(loan or any(json.loads(row[0]) in roster() for row in db.execute(
        "SELECT value FROM progress WHERE owner=? AND name GLOB 'draw:[1-8]:*' AND json_type(value)='text'",
        (uid,))), "先收藏第一位伙伴，再开始切磋。")
    return dict(uid=uid, grade=grade, client=client, team=team, ready=False, paused=False,
                seen=now, ack=0, input=EMPTY.copy())


def _start(db, room, now, price, check):
    seats = room["seats"]
    for p in seats:
        require(now-p["seen"] < 5, "请等待双方重新连接后准备。")
        game_time.allow_next(db,p["uid"])
        ok, balance = check(p["uid"],p["grade"])
        require(ok and balance >= price, "有一方的学习任务或积分不足，暂时不能开始。")
        require(price == p["fee"], "票价已变，请重新准备。")
        db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                   (p["uid"], f'gamecost:{p["grade"]}:{room["id"]}', str(time.time_ns()), str(price)))
        game_time.visit(db,p["uid"],p["grade"],"friend")
    room.update(phase="running", tick=now+1.5,
                match=partner_physics.new_match([p["team"] for p in seats]))
    _clock(db,room)


def _input(p, d, now):
    seq = d.get("seq")
    require(type(seq) is int and 0<seq<2**31, "操作序号无效。")
    if seq<=p["ack"]:
        return
    x,z,key = d.get("x"),d.get("z"),d.get("key")
    require(all(type(k) in (int,float) and -1<=k<=1 for k in (x,z))
            and (key is None or isinstance(key,str) and key in partner_physics.ACTIONS), "这次操作无效。")
    length = max(1,math.hypot(x,z))
    p.update(ack=seq,intent=now,input=dict(x=x/length,z=z/length,action=p["input"]["action"] or key))


def command(db, uid, grade, d, price, check, spent, roster, loan):
    cmd,client,now = d.get("cmd"),d.get("parkClient"),time.time()
    require(type(client) is str and 1<=len(client)<=80, "请重新打开伙伴群岛。")
    require(cmd in ("status","create","join","poll","ready","wait","input","pause","resume","cancel","leave"),
            "无法识别房间操作。")
    if cmd in ("status","create","join"):
        room = _active(db,uid,now)
        if not room and cmd=="status":
            return {"room":None}
        if not room:
            me = _seat(db,uid,grade,client,d.get("team"),now,loan,roster)
            if cmd=="create":
                for _ in range(20):
                    code = str(100000+secrets.randbelow(900000))
                    if not db.execute("SELECT 1 FROM partner_live_rooms WHERE code=? AND phase='waiting'",
                                      (code,)).fetchone():
                        break
                else:
                    require(False,"请稍后再创建房间。")
                room = dict(id="live-"+secrets.token_hex(12), code=code, seats=[me],
                            phase="waiting", match=None, until=now+300)
            else:
                code = d.get("code")
                require(type(code) is str and len(code)==6 and code.isdigit(), "请填六位房间号。")
                row = db.execute("SELECT state FROM partner_live_rooms WHERE code=? AND phase='waiting'",
                                 (code,)).fetchone()
                require(row, "房间已关闭或房间号有误。")
                room = json.loads(row[0])
                _advance(db,room,now)
                require(room["phase"]=="waiting" and len(room["seats"])==1, "房间已满或已过期。")
                room["seats"].append(me)
    else:
        ident = d.get("id")
        require(type(ident) is str, "请选择房间。")
        row = db.execute("SELECT state FROM partner_live_rooms WHERE id=? AND (host=? OR guest=?)",
                         (ident,uid,uid)).fetchone()
        require(row, "你没有加入这个房间。")
        room = json.loads(row[0])
        _advance(db,room,now)

    seats = room["seats"]
    side = next(i for i,p in enumerate(seats) if p["uid"]==uid)
    p = seats[side]
    if room["phase"] not in ("closed","done") and cmd not in ("status","create","join"):
        if cmd=="resume":
            if room["phase"]=="waiting" and client!=p["client"]:
                p["ready"] = False
            p.update(client=client, paused=False, input=EMPTY.copy())
            if room["phase"]=="paused" and not any(q["paused"] for q in seats):
                room.update(phase="running",tick=now+.5)
                _clock(db,room)
        if p["client"] == client:
            p["seen"] = now
            if cmd=="leave" or cmd=="cancel" and room["phase"]=="waiting":
                _stop(db,room,"left",1-side)
            elif room["phase"]=="waiting" and cmd in ("ready","wait"):
                if cmd=="ready":
                    require(len(seats)==2, "等好友到齐再准备。")
                    require(d.get("fee")==price, "票价已变，请刷新游戏乐园。")
                    game_time.allow_next(db,uid)
                    ok, balance = check(uid,p["grade"])
                    require(ok and balance>=price, "请先完成学习任务并备足积分。")
                    p.update(ready=True,fee=price)
                    if all(q["ready"] for q in seats):
                        _start(db,room,now,price,check)
                else:
                    p["ready"] = False
            elif cmd=="pause" and room["match"]:
                p["paused"] = True
                _pause(db,room,now)
            elif cmd=="input" and room["phase"]=="running":
                _input(p,d,now)
    _store(db,room,now)
    view = dict(id=room["id"],code=room["code"],phase=room["phase"],side=side,
                mine=p["client"]==client,ack=p["ack"],match=room["match"],
                players=[{k:q[k] for k in ("team","ready","paused")} for q in seats])
    result = dict(room=view)
    if room["match"] and (cmd!="input" or room["phase"]!="running" or d.get("wallet")):
        result["playTime"] = game_time.status(db,uid)
        if cmd in ("ready","resume","leave") or room["phase"]=="done" or d.get("wallet"):
            result.update(balance=check(uid,grade)[1],spent=spent(db,uid,grade))
    return result
