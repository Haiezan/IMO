"""Partner Isles. The caller owns a single SQLite transaction.

The browser simulates movement and combat. Only the host spends tickets, advances
story prerequisites and grants bounded game-only materials. No spendable awards.
"""
import json
import secrets
import time
from datetime import datetime

import game_time
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS partner_profiles(
 owner TEXT PRIMARY KEY, version INTEGER NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS partner_badges(
 owner TEXT, badge TEXT, grade INTEGER, day TEXT, PRIMARY KEY(owner,badge));
CREATE TABLE IF NOT EXISTS partner_tickets(
 owner TEXT, token TEXT, run TEXT, PRIMARY KEY(owner,token));
"""
IDS = ("fire", "water", "grass", "thunder", "ice", "rock", "light", "dark", "wind", "crystal")
PREREQUISITES = {
    "guide": (), "seed": ("guide",), "dew": ("guide",), "rescue": ("seed","dew"),
    "chest": ("rescue",), "beacon": ("rescue",), "owl": ("beacon",),
    "forkSun": ("beacon",), "forkMoon": ("beacon",), "sluice": ("beacon",),
    "chime": ("sluice",), "secret": ("guide",), "wind": ("rescue",), "crystal": ("sluice",)
}
DISCOVER = {"rescue":"grass", "chime":"ice", "owl":"thunder", "secret":"dark", "crown":"rock",
            "wind":"wind", "crystal":"crystal"}
BADGES = {"first":"擂台初胜", "trio":"三波不倒", "boss":"首领克星", "streak":"三连胜",
          "rescue":"林间救援", "crown":"重鸣星钟", "secret":"月影来客",
          "wind":"乘风逐帆", "crystal":"晶洞回声"}
REGIONS = ("forest", "ice", "lava")


def beginner():
    return dict(level=1, bond=0, skin=False, gear="power")


def fresh():
    return dict(schema=1, roster=["fire","water"], shards=0, flags=[], discoveries=[],
                wins=0, streak=0, best=0, matches=0, history=[], badges=[], rewards=[],
                heroes={k:beginner() for k in IDS},
                runs={}, team=["fire","water"])


def pack(value):
    try:
        return json.dumps(value, separators=(",",":"), allow_nan=False)
    except (TypeError, ValueError, RecursionError):
        require(False, "无法保存这份进度。")


def snapshot(data):
    value = data.get("saved")
    require(value is None or (type(value) is dict and len(pack(value)) <= 18000), "本局进度不完整。")
    return value


def command(db, uid, grade, data, prices, check, spent, roster, loan):
    action = data.get("action")
    client = data.get("parkClient","legacy")
    row = db.execute("SELECT version,state FROM partner_profiles WHERE owner=?", (uid,)).fetchone()
    version, state = (row[0], json.loads(row[1])) if row else (0, fresh())
    # Old saves keep their active run, rewards and trained companions intact.
    for key in IDS:
        if key not in state["heroes"]:
            state["heroes"][key] = beginner()
    runs = state["runs"]
    response = {}
    day = datetime.now(game_time.ZONE).date().isoformat()
    added = 0

    def result():
        return dict(response, version=version, profile=state, earned=added,
                    playTime=game_time.status(db,uid))

    def earn(key, amount):
        nonlocal added
        if key not in state["rewards"]:
            state["rewards"].append(key)
            state["shards"] += amount
            added += amount

    def badge(key):
        if key not in state["badges"]:
            state["badges"].append(key)
            db.execute("INSERT OR IGNORE INTO partner_badges VALUES(?,?,?,?)", (uid,key,grade,day))

    def discover(flag):
        if flag not in state["flags"]:
            state["flags"].append(flag)
        if flag not in state["discoveries"]:
            state["discoveries"].append(flag)
            if flag in BADGES:
                badge(flag)
            if flag in DISCOVER and DISCOVER[flag] not in state["roster"]:
                state["roster"].append(DISCOVER[flag])
            if flag != "guide":
                earn("story:"+flag, 5 if flag in DISCOVER else 3)

    def collection():
        cards = sorted({json.loads(v) for (v,) in db.execute(
            "SELECT value FROM progress WHERE owner=? AND name GLOB 'draw:[1-8]:*' AND json_type(value)='text'", (uid,))
            if json.loads(v) in roster()})
        response.update(collection=cards, available=bool(cards or loan))

    if action == "status":
        collection()
        return result()
    token = data.get("token")
    require(isinstance(token,str) and 1 <= len(token) <= 80, "请重新打开伙伴群岛。")
    if row and state.get("receipt") == token:
        return result()
    if action == "start":
        prior = db.execute("SELECT run FROM partner_tickets WHERE owner=? AND token=?", (uid,token)).fetchone()
        if prior:
            require(any(r["id"] == prior[0] for r in runs.values()), "这张门票已使用，请刷新。")
            return result()
    require(data.get("version") == version, "进度已在另一页面更新，请重新进入伙伴群岛。")
    slot = data.get("slot")
    require(slot in ("duel","expedition"), "请选择游戏。")
    run = runs.get(slot)
    if action == "train":
        key = data.get("hero")
        require(key in state["roster"], "先在冒险中找到这位伙伴。")
        hero = state["heroes"][key]
        item = data.get("item")
        if item == "level":
            cost = hero["level"]
            require(cost < 5 and state["shards"] >= cost, "已满级或星砂不足。")
            state["shards"] -= cost
            hero["level"] += 1
        elif item == "skin":
            require(hero["level"] >= 3, "进化到 3 级解锁星辉外观。")
            hero["skin"] = not hero["skin"]
        else:
            require(item in ("power","guard","speed"), "请选择有效的装备。")
            hero["gear"] = item
    elif action == "start":
        game_time.allow_next(db,uid)
        require(not run, "还有未完成的旅程，请先继续。")
        collection()
        require(response["available"], "收藏第一位伙伴后就能进入群岛。")
        ok,balance = check()
        fee = prices["ai" if slot == "duel" else slot]
        require(ok, "请先完成今天的学习任务。")
        require(data.get("fee") == fee, "票价已更新，请重新进入游戏乐园。")
        require(not fee or balance >= fee, "当前积分不足。")
        mode, region = data.get("mode"), data.get("map")
        require(mode in (("duel","survival","boss") if slot=="duel" else ("explore",))
                and region in REGIONS and data.get("level") in ("easy","hard")
                and data.get("control") in ("manual","assist","auto"), "请选择有效玩法。")
        team = data.get("team")
        require(isinstance(team,list) and len(team)==2 and team[0]!=team[1] and
                all(k in state["roster"] for k in team), "请选两位已结识的不同伙伴。")
        state["team"] = team
        if slot == "expedition":
            state["flags"] = []
        ident = "isles-"+secrets.token_hex(10)
        runs[slot] = dict(id=ident, team=team, mode=mode, map=region, level=data["level"],
                          control=data["control"], saved=None, grade=grade)
        db.execute("INSERT INTO partner_tickets VALUES(?,?,?)",(uid,token,ident))
        db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                   (uid,f"gamecost:{grade}:{ident}",str(time.time_ns()),str(fee)))
        response.update(balance=balance-fee, spent=spent(db,uid,grade))
        game_time.visit(db,uid,grade,slot)
        game_time.pulse(db,uid,client,source=(grade,ident))
    else:
        require(run and data.get("run")==run["id"], "本次旅程已经结束，请刷新。")
        source = (grade,run["id"])
        if action in ("resume","save","pause"):
            if action != "resume":
                run["saved"] = snapshot(data)
            if action == "resume":
                game_time.allow_next(db,uid)
                game_time.visit(db,uid,grade,slot)
            game_time.pulse(db,uid,client,stop=action=="pause",source=source)
        elif action == "event":
            game_time.allow_next(db,uid)
            flag = data.get("flag")
            flags = state["flags"]
            require(slot=="expedition" and isinstance(flag,str) and flag in PREREQUISITES
                    and all(k in flags for k in PREREQUISITES[flag]), "先完成上一项任务。")
            fork = set(flags).intersection(("forkSun","forkMoon"))
            require((flag!="secret" or state["wins"]>0) and (flag!="sluice" or fork)
                    and (flag not in ("forkSun","forkMoon") or not fork or flag in fork),
                    "这里的通道还没开启。")
            discover(flag)
            run["saved"] = snapshot(data)
        elif action == "result":
            stats = data.get("stats")
            require(isinstance(stats,dict) and type(stats.get("win")) is bool
                    and stats.get("rank") in ("S","A","B","C") and stats.get("mvp") in run["team"],
                    "战报不完整，请重试。")
            win = stats["win"]
            fields = ("waves","damage","heal","guard","skills","dodges","swaps","seconds")
            require(all(type(stats.get(k)) is int and 0<=stats[k]<=1000000 for k in fields),
                    "战报数值无效。")
            waves = 3 if run["mode"]=="survival" else 1
            require(0<=stats["waves"]<=waves and win==(stats["waves"]==waves)
                    and (not win or stats["damage"]>0), "请先打完本局。")
            if slot=="expedition":
                require("chime" in state["flags"] and "crown" not in state["flags"], "先敲响三声钟。")
                if win:
                    discover("crown")
                run["saved"] = snapshot(data)
            else:
                state["matches"] += 1
                state["streak"] = state["streak"]+1 if win else 0
                state["best"] = max(state["best"],state["streak"])
                if win:
                    state["wins"] += 1
                    badge("first")
                    if state["streak"]>=3:
                        badge("streak")
                    if run["mode"]=="survival":
                        badge("trio")
                    if run["mode"]=="boss":
                        badge("boss")
                        if "light" not in state["roster"]:
                            state["roster"].append("light")
                    earn("clear:"+run["mode"]+":"+run["map"]+":"+run["level"],3)
                del runs[slot]
                game_time.pulse(db,uid,client,stop=True,source=source)
            for key in run["team"]:
                hero = state["heroes"][key]
                hero["bond"] = min(15,hero["bond"]+int(win))
            record = {k:stats[k] for k in (*fields,"mvp","rank","win")}
            state["history"] = [dict(record,mode=run["mode"],map=run["map"],day=day)] + state["history"][:9]
        elif action == "leave":
            if slot=="duel":
                state["streak"]=0
            del runs[slot]
            game_time.pulse(db,uid,client,stop=True,source=source)
        else:
            require(False, "无法识别这项操作。")
    version += 1
    state["receipt"] = token
    db.execute("INSERT OR REPLACE INTO partner_profiles VALUES(?,?,?)",(uid,version,pack(state)))
    return result()
