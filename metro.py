"""Family Metro City API. Optimistic per-slot revisions and host-timed simulation."""
import json
import secrets
import time
from datetime import datetime

import game_time
import metro_city as city
import metro_network as network
from metro_sim import assess, frame, tick, view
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
TITLES = ["实习规划师", "地铁工程师", "高级工程师", "交通规划专家", "城市交通总设计师", "世界级交通规划大师"]


def medals(db, owner):
    return [row[0] for row in db.execute("SELECT badge FROM metro_honors WHERE owner=? ORDER BY rowid", (owner,))]


def status(db, owner):
    saves = [dict(slot=i, rev=r, title=t, delivered=n, end=e, mode=m) for i,r,t,n,e,m in db.execute(
        """SELECT slot,rev,json_extract(state,'$.title'),json_extract(state,'$.delivered'),
        json_extract(state,'$.end'),json_extract(state,'$.mode') FROM metro_cities WHERE owner=? ORDER BY updated DESC""", (owner,))]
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
    return dict(saves=saves, stars=stars, history=history, board=board, best=best,
                levels=city.LEVELS, cities=list(city.CITIES), badges=medals(db, owner), catalog=BADGES, titles=TITLES)


def record(db, uid, grade, s, result, day, now):
    info = result["info"]
    win = s["mode"] == "challenge" and s["end"] == "通关"
    paid = 0
    if win and not db.execute("""SELECT 1 FROM metro_runs WHERE owner=? AND mode='challenge'
            AND level=? AND stars>0""", (uid, s["level"])).fetchone():
        if db.execute("SELECT count(*) FROM metro_runs WHERE owner=? AND day=? AND paid=1", (uid, day)).fetchone()[0] < 2:
            import family_growth
            family_growth.ledger(db, uid, uid, day, "地铁之城 · "+s["title"], "挑战首次通关", 1, grade, xp=1)
            paid = 1
    db.execute("""INSERT INTO metro_runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET delivered=excluded.delivered,elapsed=excluded.elapsed,
        size=excluded.size,score=excluded.score,result=excluded.result,stars=excluded.stars,
        day=excluded.day,paid=excluded.paid,updated=excluded.updated""",
        (s["run"], uid, s["mode"], s["title"], s["level"], info["score"], s["delivered"], s["t"],
         info["size"], s["end"], result["stars"], day, paid, now))
    total, high = db.execute("""SELECT sum(delivered),count(distinct case when mode='challenge'
        and level>=7 and stars>0 then level end) FROM metro_runs WHERE owner=?""", (uid,)).fetchone()
    checks = [s["lines"], info["connected"] >= 10, info["hubs"] >= 5, info["cross"], info["loop"],
              s["cleared"], total >= 1000000, s["calm"] >= 90, info["connected"] > 100,
              high == 4, s["delivered"] >= 100 and info["efficiency"] >= 6 and info["cover"] >= 80,
              win and s["level"] >= 8 and s["cash"] >= 0]
    earned = [badge for badge, ok in zip(BADGES, checks) if ok]
    prior = medals(db, uid)
    count = len(set(prior+earned).intersection(BADGES))
    earned += TITLES[:1+sum(count >= k for k in (2, 4, 6, 8, 10))]
    unlocked = [b for b in earned if b not in prior]
    db.executemany("INSERT INTO metro_honors VALUES(?,?,?,?)", [(uid, b, grade, day) for b in unlocked])
    return paid, unlocked


def command(db, uid, grade, d, allowed):
    action = d.get("action")
    if action == "status":
        return status(db, uid)
    slot = city.integer(d.get("slot"), 1, 6)
    client = d.get("parkClient")
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏。")
    row = db.execute("SELECT rev,state,updated,client,speed,fraction FROM metro_cities WHERE owner=? AND slot=?",
                     (uid, slot)).fetchone()
    rev = row[0] if row else 0
    require(action == "load" or d.get("rev") == rev, "另一台设备已更新城市，请返回选城后继续。")
    game_time.allow_next(db, uid)
    now = time.time()
    day = datetime.fromtimestamp(now, game_time.ZONE).date().isoformat()
    speed, fraction, frames = 0, 0, []
    if action in ("new", "load"):
        require(allowed(), "请先完成今天的入园任务。")
        game_time.visit(db, uid, grade, "metro")
        if action == "new":
            s = city.new_city(d, secrets.randbits(31))
            s["run"] = secrets.token_hex(16)
            if row:
                db.execute("UPDATE metro_runs SET result='换城' WHERE id=? AND result=''", (json.loads(row[1])["run"],))
        else:
            require(row, "未找到这座城市。")
            s = json.loads(row[1])
        db.execute("UPDATE metro_cities SET speed=0,client='' WHERE owner=?", (uid,))
        game_time.register_source(db, uid, client, (grade, "metro"), int(now))
    else:
        require(row and row[3] == client, "城市已在别处打开，请重新进入。")
        s = json.loads(row[1])
        require(not s["end"], "本局已结束，请查看记录。")
        if datetime.fromtimestamp(row[2], game_time.ZONE).date().isoformat() != day:
            require(allowed(), "请先完成今天的入园任务。")
        if action == "clock":
            speed = city.integer(d.get("speed"), 0, 8)
            require(speed in (0, 1, 2, 4, 8), "请选择运行速度。")
            elapsed = min(2, max(0, now-row[2])) if now-row[2] < 5 else 0
            steps, fraction = divmod(elapsed*row[4]+row[5], 1)
            routes = None
            for _ in range(int(steps)):
                routes = tick(s, routes)
                frames.append(frame(s))
                if s["end"]:
                    speed = 0
                    break
        elif action == "finish":
            s["end"] = "收官"
        elif action != "save":
            network.edit(s, d)
            assess(s)
        game_time.pulse(db, uid, client, source=(grade, "metro"))
    result = view(s)
    paid, unlocked = (0, []) if action == "load" else record(db, uid, grade, s, result, day, now)
    db.execute("INSERT OR REPLACE INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
               (uid, slot, rev+1, json.dumps(s, separators=(",",":"), ensure_ascii=False), now, client, speed, fraction))
    return dict(city=result, rev=rev+1, slot=slot, frames=frames or [frame(s)], paid=paid, unlocked=unlocked)
