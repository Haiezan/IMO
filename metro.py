"""Family Metro City API. Optimistic per-slot revisions and host-timed simulation."""
import json
import secrets
import re
import metro_ops as ops
import metro_research as research
import time
from datetime import datetime

import game_time
import metro_city as city
import metro_network as network
from metro_sim import assess, clear_resolved_jams, frame, tick, view, walking_groups
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS metro_cities(
 owner TEXT NOT NULL REFERENCES users(id), slot INTEGER NOT NULL, rev INTEGER NOT NULL,
 state TEXT NOT NULL, updated REAL NOT NULL, client TEXT NOT NULL, speed INTEGER NOT NULL,
 fraction REAL NOT NULL, PRIMARY KEY(owner,slot));
CREATE TABLE IF NOT EXISTS metro_runs(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), mode TEXT NOT NULL,
 title TEXT NOT NULL, level INTEGER NOT NULL, score INTEGER NOT NULL, delivered INTEGER NOT NULL,
 elapsed INTEGER NOT NULL, size INTEGER NOT NULL, result TEXT NOT NULL, stars INTEGER NOT NULL,
 day TEXT NOT NULL, paid INTEGER NOT NULL, updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS metro_owner ON metro_runs(owner, updated);
CREATE TABLE IF NOT EXISTS metro_honors(
 owner TEXT NOT NULL REFERENCES users(id), badge TEXT NOT NULL, grade INTEGER NOT NULL,
 day TEXT NOT NULL, PRIMARY KEY(owner,badge));
"""
BADGES = ["初级规划师", "城市连接者", "换乘大师", "跨江工程师", "环线设计师", "早高峰终结者",
          "百万乘客", "零拥堵城市", "地下交通帝国", "世界级规划大师", "绿色交通先锋", "极限运营大师"]
BADGES += ["地铁新手","百人运输","千人运输","万人运输","隧道专家","超级交通枢纽","每日之星","三星规划师","数学调度员","首次换乘","刷新纪录"]
TITLES = ["实习规划师", "地铁工程师", "高级工程师", "交通规划专家", "城市交通总设计师", "世界级交通规划大师"]


def medals(db, owner):
    return [row[0] for row in db.execute("SELECT badge FROM metro_honors WHERE owner=? ORDER BY rowid", (owner,))]


def status(db, owner):
    today = datetime.fromtimestamp(time.time(),game_time.ZONE).date().isoformat()
    daily = [dict(name=name, score=score, me=uid==owner) for uid,name,score in db.execute(
        """SELECT r.owner,u.name,max(r.score) FROM metro_runs r JOIN users u ON u.id=r.owner
        WHERE r.mode='daily' AND day=? AND result IN ('到时','停运') AND score>0
        GROUP BY r.owner ORDER BY max(r.score) DESC LIMIT 10""",(today,))]
    total=db.execute("SELECT coalesce(sum(delivered),0) FROM metro_runs WHERE owner=? AND mode!='sandbox'",(owner,)).fetchone()[0]
    saves = [dict(slot=i, rev=r, title=t, delivered=n, end=e, mode=m,
                  stage=city.STAGES[stage or 0][0] if m=="business" else "", elapsed=elapsed)
             for i,r,t,n,e,m,stage,elapsed in db.execute(
        """SELECT slot,rev,coalesce(json_extract(state,'$.alias'),json_extract(state,'$.title')),json_extract(state,'$.delivered'),
        json_extract(state,'$.end'),json_extract(state,'$.mode'),json_extract(state,'$.growth.stage'),
        json_extract(state,'$.t') FROM metro_cities WHERE owner=? ORDER BY updated DESC""", (owner,))]
    history = [dict(title=t, score=sc, stars=stars, day=d, result=e, count=n, mode=m) for t,sc,stars,d,e,n,m in db.execute(
        """SELECT title,score,stars,day,result,delivered,mode FROM metro_runs
        WHERE owner=? AND result!='' ORDER BY updated DESC LIMIT 20""", (owner,))]
    stars = dict(db.execute("SELECT level,max(stars) FROM metro_runs WHERE mode='challenge' AND owner=? GROUP BY level", (owner,)))
    board = [dict(name=name, score=sc, delivered=n, elapsed=t, size=size, me=uid==owner)
             for uid,name,sc,n,t,size in db.execute("""SELECT u.id,u.name,r.score,r.delivered,r.elapsed,r.size
             FROM (SELECT *,row_number() OVER(PARTITION BY owner ORDER BY score DESC,updated) AS pos
                   FROM metro_runs WHERE mode='endless' AND result!='' AND score>0) r
             JOIN users u ON u.id=r.owner WHERE pos=1 ORDER BY r.score DESC LIMIT 10""")]
    best = dict(db.execute("SELECT mode,max(score) FROM metro_runs WHERE owner=? AND result!='' GROUP BY mode", (owner,)))
    return dict(saves=saves, daily=daily, today=today, total=total, modes=ops.MODES, research=ops.RESEARCH, events=city.EVENTS, stars=stars, history=history, board=board, best=best,
                researchRules=dict(costs=research.COSTS,branches=research.BRANCHES,requires=research.PREREQ),
                levels=city.LEVELS, cities=list(city.CITIES), businessMaps=city.business_maps(), badges=medals(db, owner), catalog=BADGES, titles=TITLES)


def record(db, uid, grade, s, result, day, now):
    info = result["info"]
    prior_best=db.execute("SELECT coalesce(max(score),0) FROM metro_runs WHERE owner=? AND mode=? AND level=? AND id!=? AND result!=''",
                          (uid,s["mode"],s["level"],s["run"])).fetchone()[0]
    result["best"]=max(prior_best,info["score"])
    win = s["mode"] == "challenge" and s["end"] == "通关"
    paid = 0
    if win and not db.execute("""SELECT 1 FROM metro_runs WHERE owner=? AND mode='challenge'
            AND level=? AND (stars>0 OR paid=1)""", (uid, s["level"])).fetchone():
        if db.execute("SELECT count(*) FROM metro_runs WHERE owner=? AND day=? AND paid=1", (uid, day)).fetchone()[0] < 2:
            import family_growth
            family_growth.ledger(db, uid, uid, day, "地铁大亨 · "+s["title"], "挑战首次通关", 1, grade, xp=1)
            paid = 1
    db.execute("""INSERT INTO metro_runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET delivered=excluded.delivered,elapsed=excluded.elapsed,
        size=excluded.size,score=excluded.score,result=excluded.result,stars=excluded.stars,
        day=excluded.day,paid=excluded.paid,updated=excluded.updated""",
        (s["run"], uid, s["mode"], s["title"], s["level"], info["score"], s["delivered"], s["t"],
         info["size"], s["end"], result["stars"], day, paid, now))
    total, high = db.execute("""SELECT sum(delivered),count(distinct case when mode='challenge'
        and level>=7 and stars>0 then level end) FROM metro_runs WHERE owner=? AND mode!='sandbox'""", (uid,)).fetchone()
    if s["mode"]=="sandbox":
        return 0, []
    checks = [s["lines"], info["connected"] >= 10, info["hubs"] >= 5, info["cross"], info["loop"],
              s["cleared"], total >= 1000000, s["calm"] >= 90, info["connected"] > 100,
              high >= 6, s["delivered"] >= 100 and info["efficiency"] >= 6 and info["cover"] >= 80,
              win and s["level"] >= 8 and s["cash"] >= 0]
    checks += [s["mode"]=="tutorial" and s["end"]=="通关",total>=100,total>=1000,total>=10000,
               any(l.get("mountains") or l["water"]>len(l["bridges"]) for l in s["lines"]),
               any(p["hub"] and p["cap"]>=72 for p in s["places"]),
               s["mode"]=="daily" and s["end"]=="到时" and s["delivered"]>0,
               result["stars"]==3, bool(s["quizzes"]),s["transfers"]>0,
               bool(s["end"]) and info["score"]>prior_best>0]
    earned = [badge for badge, ok in zip(BADGES, checks) if ok]
    prior = medals(db, uid)
    count = len(set(prior+earned).intersection(BADGES))
    earned += TITLES[:1+sum(count >= k for k in (2, 4, 6, 8, 10))]
    unlocked = [b for b in earned if b not in prior]
    db.executemany("INSERT INTO metro_honors VALUES(?,?,?,?)", [(uid, b, grade, day) for b in unlocked])
    return paid, unlocked


def service_warning(s):
    """Interrupt fast-forward before the remaining recovery time runs out."""
    if s["mode"] != "business" or s["end"]:
        return False
    if s["happy"] >= 50:
        s.pop("serviceWarned", None)
    critical = s.get("critical", 0)
    if not critical:
        s.pop("serviceRescue", None)
    if s["happy"] <= 40 and (not s.get("serviceWarned") or critical in (1, 7)):
        s["serviceWarned"] = True
        return True
    if 1 < critical < 7 and not s.get("serviceRescue"):
        # If the latest loss repeats, can +1 per second still reach 20 in time?
        loss = s.get("serviceLoss", {})
        margin = s["happy"] + (10-critical) - 20
        if loss.get("t") == s["t"] and 0 <= margin <= loss["points"]:
            s["serviceRescue"] = s["t"]
            return True
    return False


def load_city(raw):
    s = ops.migrate(json.loads(raw))
    if not s["end"]:
        network.sync_hubs(s)
        if s["mode"] == "tutorial" and s["lesson"] == 6 and any(p["hub"] for p in s["places"]):
            s["lesson"] = 7
    return s


def command(db, uid, grade, d, allowed):
    action = d.get("action")
    require(isinstance(action,str), "请选择操作。")
    if action == "status":
        return status(db, uid)
    slot = city.integer(d.get("slot"), 1, 6)
    client = d.get("parkClient")
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏。")
    row = db.execute("SELECT rev,state,updated,client,speed,fraction FROM metro_cities WHERE owner=? AND slot=?",
                     (uid, slot)).fetchone()
    rev = row[0] if row else 0
    require(action == "load" or d.get("rev") == rev, "另一台设备已更新城市，请返回选城后继续。")
    if action in ("rename","delete"):
        require(row,"未找到存档。")
        state=json.loads(row[1])
        if action=="rename":
            name=d.get("name")
            require(isinstance(name,str) and re.fullmatch(r"[一-鿿A-Za-z0-9 ·-]{1,16}",name) and name.strip(),"存档名限 16 个汉字、字母或数字。")
            state["alias"]=name.strip()
            db.execute("UPDATE metro_cities SET rev=rev+1,state=?,speed=0 WHERE owner=? AND slot=?",(json.dumps(state),uid,slot))
        else:
            db.execute("DELETE FROM metro_cities WHERE owner=? AND slot=?", (uid,slot))
            db.execute("UPDATE metro_runs SET result='归档' WHERE id=? AND result=''",(state["run"],))
        return status(db,uid)
    game_time.allow_next(db, uid)
    now = time.time()
    day = datetime.fromtimestamp(now, game_time.ZONE).date().isoformat()
    speed, fraction, frames, walks = 0, 0, [], []
    # Ephemeral voice cues for this response only, never saved or replayed.
    journeys, speakers = set(), set()
    slowed = False
    service_pause = False
    if action in ("new", "load"):
        require(allowed(), "请先完成今天的入园任务。")
        game_time.visit(db, uid, grade, "metro")
        if action == "new":
            seed=int(day.replace("-","")) if d.get("mode")=="daily" else secrets.randbits(31)
            s = city.new_city(d,seed)
            s["options"]={k:d[k] for k in ("mode","level","city","terrain","size","fleet","rate","population","events") if k in d and type(d[k]) in (str,int,bool) and len(str(d[k]))<40}
            s["day"]=day
            # Avoid a stale delete/rename matching revision 1 of a reused slot.
            if not row:
                rev=secrets.randbits(42)+1
            s["run"] = secrets.token_hex(16)
            if row:
                db.execute("UPDATE metro_runs SET result='换城' WHERE id=? AND result=''", (json.loads(row[1])["run"],))
        else:
            require(row, "未找到这座城市。")
            s = load_city(row[1])
            if s["mode"] == "business" and not s["end"] and s["happy"] <= 40:
                s["serviceWarned"] = service_pause = True
        db.execute("UPDATE metro_cities SET speed=0,client='' WHERE owner=?", (uid,))
        game_time.register_source(db, uid, client, (grade, "metro"), int(now))
    else:
        require(row and row[3] == client, "城市已在别处打开，请重新进入。")
        s = load_city(row[1])
        if action in ("practice","replay"):
            require(s["end"],"请先结束本局。")
            if action=="practice":
                s.update(mode="sandbox",end="",reason="",undo=None,redo=None,critical=0)
                network.sync_hubs(s)
                s.pop("serviceWarned",None)
                s.pop("serviceRescue",None)
                s.pop("serviceLoss",None)
                s.pop("options",None)
            else:
                require("options" in s,"此存档不支持重开。")
                require(s["mode"]!="daily" or day==s["day"],"请从选城页开始今天的挑战。")
                s=city.new_city(s["options"],s["seed"]) | {"options":s["options"],"day":day}
            s["run"]=secrets.token_hex(16)
        require(not s["end"], "本局已结束，请查看记录。")
        require(s["mode"]!="daily" or day==s["day"],"每日挑战已换日，请返回选城。")
        if datetime.fromtimestamp(row[2], game_time.ZONE).date().isoformat() != day:
            require(allowed(), "请先完成今天的入园任务。")
        if action == "clock":
            speed = city.integer(d.get("speed"), 0, 8)
            require(speed in (0, 1, 2, 4, 8), "请选择运行速度。")
            if s["mode"] == "business" and s["happy"] < 20:
                speed = min(speed, 1)
            elapsed = min(2, max(0, now-row[2])) if now-row[2] < 5 else 0
            steps, fraction = divmod(round(elapsed*row[4]+row[5],6), 1)
            fraction=round(fraction,6)
            routes = None
            for _ in range(int(steps)):
                prior=s["event"]
                routes = tick(s, routes, journeys, speakers)
                frames.append(frame(s))
                walks.extend(w for w in walking_groups(s) if w[2]==s["t"])
                if service_warning(s):
                    service_pause = True
                    speed = fraction = 0
                    break
                incident=s["event"]
                if not s["end"] and incident and incident is not prior and incident["name"] in city.MAJOR_EVENTS:
                    slowed=speed>1 or row[4]>1
                    speed=min(speed,1)
                    fraction=0
                    break
                warning = (s["notice"] and s["nextEvent"]-s["t"]==15 and
                           s["notice"]["name"] not in city.MAJOR_EVENTS and s["mode"]!="business")
                briefing = s["mode"]!="daily" and (warning or s["t"]==60)
                if s["end"] or briefing or (s["mode"]=="tutorial" and s["lesson"]==3 and not s.get("seenTrain")):
                    s["seenTrain"]=True
                    speed = 0
                    break
        elif action == "finish":
            s["end"] = "收官"
        elif action not in ("save","practice","replay"):
            ops.modify(s,d,network)
            assess(s)
        game_time.pulse(db, uid, client, source=(grade, "metro"))
    if action != "clock" and not s["end"]:
        clear_resolved_jams(s)
    result = view(s)
    result["speed"]=speed
    result["servicePause"]=service_pause
    result["slowed"]=slowed
    result["badges"]=medals(db,uid)
    if s["lines"]:
        result["questions"]=[q for q,_ in ops.questions(s,network)]
    paid, unlocked = (0, []) if action == "load" else record(db, uid, grade, s, result, day, now)
    if action=="load":
        receipt=db.execute("SELECT paid,score FROM metro_runs WHERE id=? AND owner=?",(s["run"],uid)).fetchone()
        result["paid"]=receipt[0] if receipt else 0
        result["best"]=db.execute("SELECT max(score) FROM metro_runs WHERE owner=? AND mode=? AND level=?",(uid,s["mode"],s["level"])).fetchone()[0]
    else:
        result["paid"]=paid
    result["badges"].extend(unlocked)
    db.execute("INSERT OR REPLACE INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
               (uid, slot, rev+1, json.dumps(s, separators=(",",":"), ensure_ascii=False), now, client, speed, fraction))
    return dict(city=result, rev=rev+1, slot=slot, walks=walks, frames=frames or [frame(s)],
                journeys=sorted(journeys), speakers=sorted(speakers), paid=paid, unlocked=unlocked)
