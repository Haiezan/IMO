"""Ranked paper flights. Reconstruct each segment from its fixed-step flap inputs."""
import json
import secrets
import time
import game_time
from datetime import datetime, timedelta, timezone
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS flight_runs(owner TEXT, grade INTEGER, id TEXT, state TEXT,
 PRIMARY KEY(owner,grade,id));
CREATE TABLE IF NOT EXISTS flight_records(owner TEXT, grade INTEGER, score INTEGER,
 PRIMARY KEY(owner,grade));
CREATE TABLE IF NOT EXISTS flight_precision(owner TEXT, grade INTEGER, streak INTEGER,
 PRIMARY KEY(owner,grade));
"""
ZONE = timezone(timedelta(hours=8))
# Untagged saves were flown with these values. Keep them fixed. Future changes
# affecting ranked scores also need a separate board before they go live.
RULES_V1 = dict(gravity=635, flapVelocity=-220, speed=140, speedStep=2, speedGain=52,
                gap=177, minGap=127, gapStep=3, spacing=226, precisionFraction=.12)
RULES = RULES_V1.copy()  # Defaults copied into the authoritative row at takeoff.


def boards(db, owner, grade):
    def board(level=None):
        query = """SELECT u.id,max(r.score) AS best FROM flight_records r
                   JOIN users u ON u.id=r.owner """
        rows = db.execute(query + ("WHERE r.grade=? " if level else "") +
                          "GROUP BY u.id ORDER BY best DESC,u.id", (level,) if level else ())
        entries, mine, last, rank = [], None, None, 0
        for i, (uid, score) in enumerate(rows, 1):
            if score != last:
                rank, last = i, score
            entry = dict(name="我" if uid == owner else "飞行伙伴", score=score, rank=rank, me=uid == owner)
            entries.append(entry)
            if uid == owner:
                mine = entry
        return dict(entries=entries, mine=mine)
    local = board(grade)
    row = db.execute("SELECT streak FROM flight_precision WHERE owner=? AND grade=?", (owner,grade)).fetchone()
    local["bestPrecision"] = row[0] if row else 0
    overall = board()
    overall["bestPrecision"] = db.execute("SELECT coalesce(max(streak),0) FROM flight_precision WHERE owner=?",(owner,)).fetchone()[0]
    return dict(grade=local, overall=overall)


def center(seed, index):
    wave = abs((index * 39 + seed) % 260 - 130) - 65
    return 240 + (wave if index >= 3 else int(wave * index / 6))


def star_offset(seed, gate, gap, version):
    """Shared unsigned 32-bit hash with the browser. Gate zero is the first gate."""
    if version == 1:
        return 0 if gate >= 3 and (gate + seed) % 3 == 0 else None
    word = (seed + (gate + 1) * 0x9e3779b9) & 0xffffffff
    word = ((word ^ (word >> 16)) * 0x85ebca6b) & 0xffffffff
    word = ((word ^ (word >> 13)) * 0xc2b2ae35) & 0xffffffff
    word ^= word >> 16
    return ((word >> 16) % 101 - 50) * gap / 200 if word % 30 == 0 else None


def replay(run, ticks, flaps):
    require(type(ticks) is int and 1 <= ticks <= 432000 and isinstance(flaps, list)
            and len(flaps) <= ticks and all(type(f) is int and 0 <= f < ticks for f in flaps)
            and flaps == sorted(set(flaps)), "飞行操作记录无效。")
    require(ticks <= 120*(time.time()-run["started"]+2), "飞行计时尚未完成。")
    inputs = set(flaps)
    rules = run.get("rules", RULES_V1)
    score, seed = run["score"], run["seed"]
    offset = 155 if run["segment"] else 250
    y = center(seed, score) if run["segment"] else 480*.57
    v = -145 if run["segment"] else rules["flapVelocity"]
    collected = set(run["collected"])
    stats = dict(precise=0, best=0)
    streak, through_center = 0, False
    dt = 1/120
    for t in range(ticks):
        if t in inputs:
            v = rules["flapVelocity"]
        v += rules["gravity"]*dt
        y += v*dt
        prev_offset = offset
        offset -= (rules["speed"]+min(rules["speedGain"], score*rules["speedStep"]))*dt
        mid = center(seed, score)
        gap = max(rules["minGap"], rules["gap"]-max(0, score-2)*rules["gapStep"])
        half = gap/2
        if y <= 6 or y >= 474 or (offset < 12 and offset+46 > -12 and abs(y-mid) > half-6):
            require(t == ticks-1, "飞行结束时间不匹配。")
            stats["crash"] = ("ceiling" if y <= 6 else "ground" if y >= 474
                              else "upperGate" if y < mid else "lowerGate")
            return score, sorted(collected), stats
        # Sample once at the gate midline, then credit only a fully cleared gate.
        if prev_offset > -23 >= offset:
            through_center = abs(y-mid) <= gap*rules["precisionFraction"]
        star = star_offset(seed, score, half*2, run.get("starVersion",1)) if abs(offset+23)<=22 else None
        if (star is not None and len(collected)<run["limit"]
                and (offset+23)**2 + (y-(mid+star))**2 <= 22**2):
            collected.add(score)
        if offset+46 < -23:
            streak = streak+1 if through_center else 0
            stats["precise"] += int(through_center)
            stats["best"] = max(stats["best"], streak)
            through_center = False
            score += 1
            offset += rules["spacing"]
    require(False, "飞行尚未结束。")


def rewards(db, uid, grade=None, day=None):
    pattern = f"flightstar:{grade if grade else '%'}:{day or '%'}:%"
    return db.execute("SELECT coalesce(sum(CAST(value AS INTEGER)),0) FROM progress WHERE owner=? AND name LIKE ?",
                      (uid,pattern)).fetchone()[0]


def command(db, uid, grade, d, wallet, eligibility, revive_flight):
    op = d["op"]
    if op == "flightBoards":
        return boards(db, uid, grade)
    key = d.get("run")
    require(isinstance(key,str) and key.isalnum() and 1 <= len(key) <= 64, "飞行编号无效。")
    args = (uid,grade,key)
    row = db.execute("SELECT state FROM flight_runs WHERE owner=? AND grade=? AND id=?",args).fetchone()
    run = json.loads(row[0]) if row else None
    if op == "flightResume":
        require(run is not None, "主机上找不到这次飞行，可重新起飞。")
        fields = ("seed","segment","score","collected","limit","done")
        require(all(key in run for key in fields), "这份旧飞行缺少接续资料，可以重新起飞。")
        return dict(**{key:run[key] for key in fields}, rules=run.get("rules", RULES_V1),
                    starVersion=run.get("starVersion",1),recordOnly=run.get("rewardPolicy")=="B")
    today = datetime.now(ZONE).date().isoformat()
    if op == "flightStart":
        if not run:
            game_time.allow_next(db, uid)
            require(eligibility(db,uid,grade,wallet)[0], "请先完成每日练习。")
            require(d.get("starVersion")==2, "拾星规则已更新，请刷新游戏页面后起飞。")
            import growth_math
            record_only = growth_math.active(db,uid,today)
            run = dict(segment=0, score=0, collected=[], starVersion=2, seed=secrets.randbelow(2**32), started=time.time(),
                       limit=3 if record_only else min(3,max(0,10-rewards(db,uid,day=today))),
                       rewardPolicy="B" if record_only else "A",done=False,rules=RULES.copy())
            game_time.visit(db, uid, grade, "flight")
        else:
            # Replaying an existing start receipt cannot create a new segment or reward.
            if not run["done"]:
                game_time.allow_next(db, uid)
        result = dict(seed=run["seed"], starVersion=run.get("starVersion",1), limit=run["limit"],
                      recordOnly=run.get("rewardPolicy")=="B",boards=boards(db,uid,grade), rules=run.get("rules", RULES_V1))
    else:
        require(run is not None and type(d.get("segment")) is int and d["segment"] >= 0, "找不到这次飞行。")
        seg = d["segment"]
        if op == "flightContinue" and seg+1 == run["segment"]:
            return run["payment"]
        require(seg == run["segment"], "本段飞行已结束。")
        if op == "flightContinue":
            require(run["done"], "请先结算本次飞行。")
            game_time.allow_next(db, uid)
            result = revive_flight(db,uid,grade,"ranked-"+key+"-"+str(seg),wallet)
            if result["paid"]:
                run.update(segment=seg+1,done=False,started=time.time(),payment=result)
        else:
            require(op == "flightSettle", "未知飞行操作。")
            if run["done"]:
                # Older settlement receipts kept the display names from that day's board.
                for board in run["receipt"].get("boards", {}).values():
                    for entry in board["entries"]:
                        entry["name"] = "我" if entry.get("me") else "飞行伙伴"
                    if board.get("mine"):
                        board["mine"]["name"] = "我"
                return run["receipt"]
            score, found, stats = replay(run,d.get("ticks"),d.get("flaps"))
            collected = len(found)-len(run["collected"])
            record_only = run.get("rewardPolicy")=="B"
            award = 0 if record_only else min(collected,max(0,10-rewards(db,uid,day=today)))
            if award:
                db.execute("INSERT INTO progress VALUES(?,?,?,?)",(uid,f"flightstar:{grade}:{today}:{key}:{seg}",str(time.time_ns()),str(award)))
            before = boards(db,uid,grade)
            if score:
                db.execute("""INSERT INTO flight_records VALUES(?,?,?) ON CONFLICT(owner,grade)
                              DO UPDATE SET score=max(score,excluded.score)""",(uid,grade,score))
            if stats["best"]:
                db.execute("""INSERT INTO flight_precision VALUES(?,?,?) ON CONFLICT(owner,grade)
                              DO UPDATE SET streak=max(streak,excluded.streak)""",(uid,grade,stats["best"]))
            after = boards(db,uid,grade)
            funds = wallet(db,uid)
            result = dict(score=score, award=award, collected=collected,recordOnly=record_only,
                          earned=rewards(db,uid,grade), boards=after, precision=stats,
                          previousBest=(before["overall"]["mine"] or {}).get("score",0),
                          stars=max(0,funds["stars"]),
                          records=[k for k in after if score > max((e["score"] for e in before[k]["entries"]),default=0)])
            run.update(score=score,collected=found,done=True,receipt=result,
                       limit=run["limit"] if record_only else min(run["limit"],len(found)+max(0,10-rewards(db,uid,day=today))))
            result["limit"] = run["limit"]
    db.execute("INSERT OR REPLACE INTO flight_runs VALUES(?,?,?,?)",(*args,json.dumps(run)))
    return result
