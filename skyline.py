"""Street contracts, authoritative crane simulation and the first Skyline Odyssey collection."""
import json
import math
import secrets
import time
from pathlib import Path

from park_rules import require
import game_time

SCHEMA = """
CREATE TABLE IF NOT EXISTS skyline_cities(
 owner TEXT, grade INTEGER, state TEXT NOT NULL, PRIMARY KEY(owner, grade));
CREATE TABLE IF NOT EXISTS skyline_clocks(
 owner TEXT, grade INTEGER, elapsed INTEGER NOT NULL, stamp INTEGER NOT NULL, PRIMARY KEY(owner, grade));
CREATE TABLE IF NOT EXISTS skyline_requests(
 owner TEXT, grade INTEGER, token TEXT, PRIMARY KEY(owner, grade, token));
"""
BADGES = json.loads(Path(__file__).with_name("skyline_badges.json").read_text("utf8"))
# Reference heights come from the Skyline Odyssey design table. IDs are album order.
LANDMARKS = [
    dict(id=key, title=title, name=name, metres=m, floor=(m+2)//3, measure=measure)
    for key, title, name, m, measure in (
        ("H05", "金茂的肩线", "上海金茂大厦", 421, "建筑高度"),
        ("H06", "东方明珠", "东方明珠", 468, "广播塔总高"),
        ("H07", "世纪开瓶器", "上海环球金融中心", 492, "建筑高度"),
        ("H08", "广州第一高楼的剪影", "广州周大福金融中心", 530, "建筑高度"),
        ("H09", "云端平安", "深圳平安金融中心", 599, "建筑高度"),
        ("H10", "广州塔尖", "广州塔", 600, "含天线总高"),
        ("H11", "上海之巅", "上海中心大厦", 632, "建筑高度"),
        ("H12", "铁塔来信", "埃菲尔铁塔", 330, "含天线总高"),
        ("H13", "帝国之光", "帝国大厦", 443, "含天线总高"),
        ("H14", "晴空一线", "东京晴空塔", 634, "广播塔总高"),
        ("H15", "沙漠之巅", "哈利法塔", 828, "建筑高度"),
    )
]
HEIGHT_FLOORS = {**dict(zip(("H01","H02","H03","H04"), (1,10,16,24))),
                 **{item["id"]: item["floor"] for item in LANDMARKS}}
for item in LANDMARKS:
    BADGES[item["id"]] = [item["title"], f'{item["name"]} · {item["measure"]}约 {item["metres"]} 米 · 第 {item["floor"]} 层']

MOUNTAINS = [
    dict(id=badge, name=name, title=title, mm=mm, period=period)
    for badge, name, title, mm, period in (
        ("H16","泰山玉皇顶","五岳独尊",1532700,180),
        ("H17","华山南峰","华山南峰",2154900,168),
        ("H18","富士山","富士雪冠",3776000,156),
        ("H19","乞力马扎罗山","赤道雪顶",5895000,144),
        ("H20","珠穆朗玛峰","世界屋脊",8848860,132),
    )
]
SKY_STATIONS = [
    dict(id=badge, name=name, title=title, mm=mm, period=period, drift=drift)
    for badge,name,title,mm,period,drift in (
        ("H21","民航巡航高度","舷窗平齐",10000000,174,18),
        ("H22","平流层","平流层见",12000000,166,24),
        ("H23","高空气球","气球的明信片",35000000,158,30),
        ("H24","卡门线","卡门线",100000000,150,36),
    )
]
VOYAGE_STATIONS = MOUNTAINS + SKY_STATIONS
MODULES_PER_STATION = 8
for station in VOYAGE_STATIONS:
    BADGES[station["id"]] = [station["title"], f'{station["name"]} · 交付全部 8 个观测站模块']

SITES = (
    dict(name="河畔住宅", target=10, minimum=6, quality=20, period=3.2, unit="居民", capacity=4),
    dict(name="风口办公楼", target=16, minimum=8, quality=30, period=2.8, unit="岗位", capacity=3),
    dict(name="海湾观景楼", target=24, minimum=12, quality=35, period=2.5, unit="参观名额", capacity=2),
)
KINDS = ("brace", "damper")
LANDMARK = 3
TOWER_SITE = dict(name="摩天大楼", period=2.9)
TOWER_HOOK_TRAVEL = 1.16  # Half stroke, in floor widths.
TROLLEY_SPEED = .26  # Floor widths per second, in foundation coordinates.
LANDING_LIMIT = .50
WIND_SPEEDS = (0, 5, 10, 15)
WIND_BADGE = ["风中屹立", "强风挑战达到 40 层，第 36～40 层均在持续 15 m/s 风中落座"]
ANCHOR_FIELDS = ("floors", "damage", "chances", "brace", "damper", "inv", "x", "v", "age", "clock", "seed", "danger")
GUSTS = {9: 12, 15: -12, 21: 12}


def scene_clock(db, uid, grade, proposed=None):
    """Merge absolute foreground play times without counting overlapping tabs twice."""
    now = time.time_ns()//1_000_000
    row = db.execute("SELECT elapsed,stamp FROM skyline_clocks WHERE owner=? AND grade=?", (uid,grade)).fetchone()
    if row is None:
        db.execute("INSERT INTO skyline_clocks VALUES(?,?,0,?)", (uid,grade,now))
        return 0
    elapsed, stamp = row
    if type(proposed) is int and proposed > elapsed:
        elapsed = min(proposed, elapsed+max(0,now-stamp))
        db.execute("UPDATE skyline_clocks SET elapsed=?,stamp=? WHERE owner=? AND grade=?", (elapsed,now,uid,grade))
    return elapsed


def new_city():
    return dict(tutorialComplete=False, coins=0, badges={}, pins=[], points=0, perfects=0, deliveries=0,
                peak=0, record=0, lastStop=False, stock=[], run=None,
                plots=[dict(height=0, stamps=[], light="", floors=[]) for _ in SITES])


def landmark_unlocked(city):
    return all("达标" in plot["stamps"] for plot in city["plots"])


def grant_badge(city, badge, **evidence):
    if badge in city["badges"]:
        return False
    value = (25 if badge in ("C11","H11","H15","H20","H24") else 10 if badge=="B08" or badge.startswith("H") or
             "隐藏" in BADGES[badge][1] else 5)
    city["points"] += value
    city["badges"][badge] = dict(at=int(time.time()), value=value, **evidence)
    return True


def award(city, run, badge):
    if not grant_badge(city, badge, site=run["site"], run=run["id"], height=len(run["floors"])*3):
        return
    if badge in ("B01", "B02"):
        city["stock"].append("brace" if badge == "B01" else "damper")
    run["earned"].append(badge)


def new_run(site, client, carry, tutorial, leader):
    run = dict(id=secrets.token_hex(10), version=0, rules=1, site=site, client=client,
                phase="play", tutorial=tutorial, leader=leader, seed=secrets.randbelow(360), floors=[],
                log=[], earned=[], inv=[carry] if carry else [], offer=[], coins=0,
                damage=0, danger=False, chances=3, lostFloors=0, combo=0, five=False, skill=False,
                x=0., v=0., age=0, clock=0, brace=0, damper=0, ready=time.time())
    if site == LANDMARK:
        run["residents"] = 0
        run["trolley"] = 0.
    return run


def wind(site, floor, age, strong=False):
    if site == LANDMARK and strong and 36 <= floor <= 40:
        return 15.
    if site == 1 and floor >= 7:
        return 8*min(1, age/120)
    if site == 2 and floor in GUSTS and age < 60:
        return GUSTS[floor]*math.sin(math.pi*age/60)
    return 0.


def lift_wind(run):
    return run.get("windSpeed", 0) or wind(LANDMARK,len(run["floors"])+1,0,run.get("strong",False))


def safe_landing_range(floors):
    """Inclusive contact offsets that keep this floor and the newest triple."""
    if len(floors) < 2:
        return [-LANDING_LIMIT, LANDING_LIMIT]
    # Contacts are saved to nine decimal places. Use the same precision at
    # the endpoints so a landing exactly on the band always survives.
    unit = 10**9
    limit = round(LANDING_LIMIT*unit)
    prior = sum(round(f["offset"]*unit) for f in floors[-2:])
    return [max(-limit, -limit-prior)/unit, min(limit, limit-prior)/unit]


def building_balance(run):
    # Each storey has equal weight. Its centre is measured from the foundation,
    # whereas the saved placement offset is relative to the previous storey.
    n = len(run["floors"])
    position = total = 0.
    for floor in run["floors"]:
        position += floor["offset"]
        total += position
    center = total/n if n else 0.
    # The bearing core extends 0.72 floor widths either side of the foundation.
    # Treat eccentric weight and roof overhang separately, even on an S-shaped tower.
    height = 1.6*n/(n+12)
    # Overhang responds to a corrective landing immediately. The centre of
    # mass still carries the history of the lower storeys.
    exposure = height*(.30*(center/.72)**2 + .78*(position/1.5)**2)
    brace, damper = run["brace"], run["damper"]
    amplitude = (.065 + .83*(-math.expm1(-exposure))) if n else 0.
    # Contract winds vary during the lift; their floor-specific peak sets the sway envelope.
    tower = run["site"] == LANDMARK
    gust = lift_wind(run) if tower else wind(run["site"], n+1, 120 if run["site"]==1 else 30)
    amplitude = (amplitude + (.08*abs(gust)/15 if n else 0)) * .85**damper
    lean = .14*math.tanh(center/.72 + position/1.5)*height*.85**brace
    mass = 1+min(n,40)/20
    k = 40/mass*(1-.35*run["damage"]/100)/.85**brace
    ratio = .20+.09*damper
    centered_period = 5.5 + .30*height
    period = centered_period + (6.8-centered_period)*(-math.expm1(-.68*exposure))
    omega = math.tau/period
    # Older saves used a fixed 5.8 s sway clock. Resume that phase, including
    # on a miss, then advance at the current tower's rate for this lift.
    phase = run.get("swayPhase")
    if phase is None:
        phase = math.radians(run["seed"])/2 + run["clock"]*math.tau/(60*5.8)
    # Scale the harmonic load by the spring's dynamic stiffness. The designed
    # excursion survives changes in mass, while impacts still decay naturally.
    swing = amplitude*math.hypot(k-mass*omega**2, 2*ratio*math.sqrt(k*mass)*omega)
    zone = None
    if abs(position) >= .18 and (abs(position)>=.42 or abs(center)>=.15):
        zone = [-.24,-.12] if position > 0 else [.12,.24]
    safe = safe_landing_range(run["floors"])
    if safe[1] < 0 or safe[0] > 0:
        zone = [-.24,-.12] if safe[1] < 0 else [.12,.24]
    if zone:
        zone = [max(zone[0],safe[0]), min(zone[1],safe[1])]
        if zone[0] > zone[1]:
            zone = None
    # Reposition the trolley only if the return swing would be out of reach.
    resting_roof = position + lean + .025*gust*abs(gust)/k
    reach = TOWER_HOOK_TRAVEL + .13 + .65*amplitude
    goal = math.copysign(max(0.,abs(resting_roof)-reach),resting_roof)
    return dict(center=center, top=position, zone=zone if tower else None, wind=gust if tower else None, safe=safe, stiffness=k,
                limit=LANDING_LIMIT, bias=k*lean, swing=swing,
                phaseStep=omega/60, phaseStart=phase % math.tau,
                phase0=(phase-run["clock"]*omega/60) % math.tau, dampingRatio=ratio,
                trolleyStart=run.get("trolley",goal), trolleyGoal=goal,
                trolleySpeed=TROLLEY_SPEED, travel=TOWER_HOOK_TRAVEL)


def trolley_pose(balance, ticks):
    start, goal = balance["trolleyStart"], balance["trolleyGoal"]
    speed = math.copysign(balance["trolleySpeed"], goal-start)
    if abs(goal-start) <= abs(speed)*ticks/60:
        return goal, 0.
    return start+speed*ticks/60, speed


def simulate(run, ticks):
    """The client sends a release tick. Rebuild the moving roof through contact."""
    n = len(run["floors"])
    mass = 1+min(n,40)/20
    balance = None if run["tutorial"] else building_balance(run)
    stiffness = balance["stiffness"] if balance else 40/mass*(1+.30*run["brace"])*(1-.35*run["damage"]/100)
    ratio = balance["dampingRatio"] if balance else .025+.025*run["damper"]
    damping = 2*ratio*math.sqrt(stiffness*mass)
    x, v = run["x"], run["v"]
    for step in range(1, ticks+22):
        w = balance["wind"] if balance and balance["wind"] is not None else wind(run["site"], n+1, run["age"]+step)
        force = .025*w*abs(w)
        if balance:
            phase = balance["phaseStart"] + step*balance["phaseStep"]
            force += balance["bias"] + balance["swing"]*math.sin(phase)
        v += (force-damping*v-stiffness*x)/(60*mass)
        x += v/60
    site = TOWER_SITE if run["site"] == LANDMARK else SITES[run["site"]]
    speed = 2*math.pi/site["period"]
    angle = (ticks+run["clock"])*speed/60+math.radians(run["seed"])
    amp = (.0 if n == 0 else .35) if run["tutorial"] else .65
    s = math.sin(angle)
    hook, velocity = amp*s, amp*speed*math.cos(angle)
    if balance:
        station, travel_speed = trolley_pose(balance,ticks)
        # Retain the familiar crossing speed at the foundation centreline;
        # the outer portion of the stroke provides reach for recovery.
        extension = balance["travel"]-amp
        hook += station + extension*s**3
        velocity += travel_speed + 3*extension*s*s*speed*math.cos(angle)
    roof = x + (balance["top"] if balance else 0.)
    offset = hook+.07*velocity-roof
    return round(offset, 9), x, v


def grade_offset(offset):
    for limit, label in ((.05, "PERFECT"), (.15, "GREAT"), (.35, "GOOD"), (.6, "BAD")):
        if abs(offset) <= limit:
            return label
    return "MISS"


OCCUPANCY = {"PERFECT":8, "GREAT":6, "GOOD":4, "BAD":2}


def residents(floors):
    return sum(6 if f.get("steadied") else OCCUPANCY[grade_offset(f["offset"])] for f in floors)


def record_landing(city, run, mark, offset):
    log = run["log"]
    marks = [e["mark"] for e in log[-10:]]
    n = len(run["floors"])
    perfect = mark == "PERFECT"
    city["perfects"] += int(perfect)
    city["peak"] = max(city["peak"], n*3)
    ms = city.get("sceneMs", 0)
    season = str(ms//480000 % 4)
    captured = []
    for badge, floor in HEIGHT_FLOORS.items():
        if n < floor:
            continue
        award(city, run, badge)
        if n != floor:
            continue
        views = city["badges"][badge].setdefault("views", {})
        if season in views:
            continue
        captured.append(badge)
        if n <= 24:
            views[season] = dict(ms=ms, site=run["site"], floors=list(run["floors"]))
        elif badge == "H10":
            # Both badges open the same seasonal photograph of the 600 m skyline.
            views[season] = dict(shared="H09")
        else:
            views[season] = dict(ms=ms, site=run["site"], height=n,
                                 offsets=[round(f["offset"]*1000) for f in run["floors"]])
    checks = {
        "A01": mark in ("GOOD", "GREAT", "PERFECT"), "A02": perfect, "A03": abs(offset) <= .01,
        "A04": run["combo"] >= 3, "A05": run["combo"] >= 5, "A06": run["combo"] >= 10,
        "A07": len(log) == 5 and all(m in ("GREAT", "PERFECT") for m in marks),
        "A08": marks[-2:] == ["BAD", "PERFECT"], "A09": marks[-7:] == ["MISS"]*2+["PERFECT"]*5,
        "A10": len(log) >= 10 and "MISS" not in marks[-10:],
        "A11": marks[-2:] == ["GREAT"]*2 and log[-2]["offset"] < 0 < offset,
        "A12": city["perfects"] >= 100, "B01": run["brace"] > 0, "B02": run["damper"] > 0,
        "B05": min(run["brace"], run["damper"]) > 0, "B06": run["brace"] == 2, "B07": run["damper"] == 2,
        "C09": run["danger"] and run["damage"] <= 59,
    }
    for badge, matched in checks.items():
        if matched:
            award(city, run, badge)
    return captured


def settle(city, run, reason):
    run.update(phase="done", reason=reason, offer=[], payout=0)
    if reason in ("target","early"):
        run["sealMs"] = city.get("sceneMs",0)
    if run["tutorial"] and reason == "early":
        city["tutorialComplete"] = True
    if run["tutorial"] or reason == "cancel":
        return
    n, site = len(run["floors"]), run["site"]
    if site == LANDMARK:
        scores = city.setdefault("towerRecords", {})
        score = dict(floors=n, residents=run["residents"])
        for key, other in (("floors","residents"), ("residents","floors")):
            best = scores.get(key)
            if not best or (score[key],score[other]) > (best[key],best[other]):
                scores[key] = score
        run["payout"] = run["coins"]//2
        city["coins"] += run["payout"]
        return
    plot = city["plots"][site]
    sealed = reason in ("target", "early")
    run["payout"] = run["coins"] if sealed else run["coins"]//2
    if sealed:
        if reason == "early":
            award(city, run, "C07")
            if run["damage"] >= 80:
                award(city, run, "C08")
        if city["lastStop"] and n*3 > city["record"]:
            award(city, run, "C10")
        city["record"] = max(city["record"], n*3)
        if n > plot["height"]:
            if plot["height"]:
                award(city, run, "D07")
            plot.update(height=n, floors=run["floors"], contract=run["id"], sealMs=run["sealMs"])
        if all(p["height"] for p in city["plots"]):
            award(city, run, "C04")
    city["lastStop"] = reason == "stop"
    if reason == "target":
        city["deliveries"] += 1
        run["payout"] += n*10
        stamps = ["达标"]
        award(city, run, f"C0{site+1}")
        if run["damage"] <= SITES[site]["quality"]:
            stamps.append("质量")
            award(city, run, f"D0{site+1}")
        marks = [e["mark"] for e in run["log"]]
        if run["skill"] or (site == 0 and marks.count("PERFECT") >= 3):
            stamps.append("技巧")
            if site:
                award(city, run, f"B0{site+2}")
        if len(stamps) == 3 and not plot["stamps"]:
            award(city, run, "C12")
        plot["stamps"] = list(dict.fromkeys(plot["stamps"]+stamps))
        run["stamps"] = stamps
        if all(len(p["stamps"]) == 3 for p in city["plots"]):
            award(city, run, "C11")
        if ("MISS" not in marks, not {"MISS","BAD"}.intersection(marks), run["damage"] == 0)[site]:
            award(city, run, f"D0{site+4}")
        if city["deliveries"] >= 10:
            award(city, run, "D08")
    city["coins"] += run["payout"]


def lose_floors(city, run, count):
    run["lostFloors"] += count
    run["chances"] = max(0, 3-run["lostFloors"])
    if run["lostFloors"] >= 3:
        settle(city, run, "stop")


def drop(city, run, ticks, card):
    require(type(ticks) is int and 0 <= ticks <= 3600 and ticks <= (time.time()-run["ready"]+1)*60,
            "吊装计时已变化，请继续当前工地。")
    require(card == "normal" or card in run["inv"], "工程卡已用完。")
    require(not run["offer"] and not (run["tutorial"] and len(run["floors"]) == 3), "请先完成当前选择。")
    if card != "normal":
        run["inv"].remove(card)
    offset, x, v = simulate(run, ticks)
    mark = grade_offset(offset)
    if abs(offset) > LANDING_LIMIT:
        mark = "MISS"
    if not run["tutorial"]:
        balance = building_balance(run)
        run["trolley"] = trolley_pose(balance,ticks+21)[0]
        run["swayPhase"] = (balance["phaseStart"] + (ticks+21)*balance["phaseStep"]) % math.tau
    run["clock"] += ticks+21
    run["age"] += ticks+21
    run.update(x=x, v=v)
    run["log"].append(dict(mark=mark, offset=offset, card=card))
    run["combo"] = run["combo"]+1 if mark == "PERFECT" else 0
    if mark == "MISS":
        if not run["tutorial"]:
            lose_floors(city, run, 1)
        return
    floor = dict(offset=offset, card=card)
    quality = mark
    floors = run["floors"]
    lo, hi = safe_landing_range(floors) if run["tutorial"] else balance["safe"]
    if len(floors) >= 2 and not lo <= offset <= hi:
        cut = len(floors)-2
        run["log"][-1].update(collapsed=3, support=cut, side=1 if offset>hi else -1)
        del floors[cut:]
        for kind in KINDS:
            run[kind] = min(2, sum(f.get("card")==kind for f in floors))
        if run["site"] == LANDMARK:
            run["residents"] = residents(floors)
        run.update(x=0., v=0., age=0, combo=0)
        if not run["tutorial"]:
            lose_floors(city, run, 3)
        return
    if run["site"] == LANDMARK:
        zone = balance["zone"]
        if zone and zone[0] <= offset <= zone[1]:
            floor["steadied"] = run["log"][-1]["steadied"] = True
            quality = "GREAT"
        run["residents"] += OCCUPANCY[quality]
    run["floors"].append(floor)
    n, site = len(run["floors"]), run["site"]
    if floor.get("steadied"):
        run["v"] *= .60
    else:
        run["v"] += .45*offset
    if site != 1 or n <= 6:
        run["age"] = 0
    if run["tutorial"]:
        return
    run["coins"] += {"PERFECT":100, "GREAT":60, "GOOD":30, "BAD":10}[quality]
    if run["combo"] and run["combo"] % 3 == 0:
        run["coins"] += 30
    run["damage"] = max(0,min(100,run["damage"]+{"PERFECT":-6,"GREAT":-4,"GOOD":0,"BAD":22}[quality]))
    run["danger"] |= run["damage"] >= 80
    if site == 2 and n in GUSTS and run["damper"] and mark in ("GREAT", "PERFECT"):
        run["skill"] = True
    if card in KINDS:
        run[card] = min(2, run[card]+1)
        if site == 1 and card == "brace" and n < 7:
            run["skill"] = True
    captured = record_landing(city, run, mark, offset)
    if site == LANDMARK and n == 40 and (run.get("strong") or abs(run.get("windSpeed",0))==15):
        award(city, run, "B08")
    if site != LANDMARK and n == SITES[site]["target"]:
        settle(city, run, "target")
        return captured
    five = run["combo"] == 5 and not run["five"]
    run["five"] |= five
    gift = {(1,5):"brace",(2,7):"damper"}.get((site,n))
    if site and (gift or five or n % 10 == 0):
        available = [k for k in KINDS if run[k] < 2]
        run["offer"] = [gift] if gift in available else available
        if not available:
            run["coins"] += 30
    return captured


def voyage_open(city):
    # The peak also covers towers built before landmark badges were introduced.
    return "H15" in city["badges"] or city["peak"] >= 828


def voyage_drift(trip, station, ahead=0):
    """Signed drift in percent of a module width, fixed for the entire approach."""
    strength = station.get("drift",0)
    if not strength:
        return 0
    lift = trip["modules"] + trip["misses"] + ahead
    direction = (trip["seed"] % 8 + lift) % 8
    return strength if direction in (0,2,3,5) else -strength


def voyage_command(db, uid, grade, city, d, fee, unlocked, balance):
    require(voyage_open(city), "摩天大楼第 276 层落稳后开放屋顶启航。")
    trip = city.get("voyage")
    require(d.get("tripId") == (trip and trip["id"]) and
            d.get("tripVersion") == (trip and trip["version"]), "航段进度已更新，请重新读取。")
    op, client = d["op"], d["client"]
    if op == "skyVoyageStart":
        i = d.get("station")
        require(type(i) is int and 0 <= i < len(VOYAGE_STATIONS), "请选择航图站点。")
        require(not i or VOYAGE_STATIONS[i-1]["id"] in city["badges"], "请先交付上一站。")
        require(not trip or trip["phase"] != "play", "请先完成当前航段。")
        require(unlocked and d.get("fee") == fee and balance >= fee, "请核对开工资格、票价和积分。")
        trip = city["voyage"] = dict(id=secrets.token_hex(10), station=i, version=0,
            modules=0, misses=0, phase="play", seed=secrets.randbelow(360), mark=None,
            scaleMm=828000 if i==0 else VOYAGE_STATIONS[i-1]["mm"])
        if fee:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)", (uid,f"gamecost:{grade}:sky-voyage-{trip['id']}",str(time.time_ns()),str(fee)))
    else:
        require(trip and trip["phase"]=="play", "当前航段已经结束。")
        if op == "skyVoyageDock":
            require(trip["client"] == client, "请先接续航段。")
            ticks = d.get("ticks")
            require(type(ticks) is int and 0 <= ticks <= (time.time()-trip["ready"]+1)*60,
                    "对接计时已变化，请接续航段。")
            i = trip["station"]
            target = VOYAGE_STATIONS[i]
            angle = trip["seed"] + 137*(trip["modules"]+trip["misses"])
            release = round(1.18*math.sin(math.radians(angle) + math.tau*(ticks%target["period"])/target["period"]),9)
            drift = voyage_drift(trip,target)
            offset = round(release+drift/100,9)
            if target.get("drift"):
                trip["contact"] = dict(release=release, drift=drift, offset=offset)
            mark = trip["mark"] = grade_offset(offset)
            if mark == "MISS":
                trip["misses"] += 1
                if trip["misses"] == 3:
                    trip["phase"] = "failed"
            else:
                trip["modules"] += 1
                start = VOYAGE_STATIONS[i-1]["mm"] if i else 828000
                trip["scaleMm"] = start + (target["mm"]-start)*trip["modules"]//MODULES_PER_STATION
                if trip["modules"] == MODULES_PER_STATION:
                    trip["phase"] = "delivered"
                    grant_badge(city,target["id"],station=i,modules=trip["modules"],scaleMm=target["mm"],
                                run=trip["id"],sceneMs=city["sceneMs"])
        trip["version"] += 1
    trip.update(client=client,ready=time.time())


def command(db, uid, grade, d, fee, unlocked, balance, owns_card):
    key = (uid, grade)
    row = db.execute("SELECT state FROM skyline_cities WHERE owner=? AND grade=?", key).fetchone()
    city = json.loads(row[0]) if row else new_city()
    city["sceneMs"] = scene_clock(db,uid,grade,d.get("sceneMs"))
    run = city["run"]
    if run:
        run.setdefault("lostFloors", 3-run["chances"])
    if "tutorialComplete" not in city:
        city["tutorialComplete"] = bool(city["peak"] or city.get("landmark") or
            (run and run["tutorial"] and run.get("reason") == "early"))
    if run and run["site"] == LANDMARK and "residents" not in run:
        run["residents"] = residents(run["floors"])
        if run["phase"] == "play":
            run.pop("stageEnd", None)
            city.pop("landmark", None)
    captured = []
    op = d["op"]
    client = d.get("client")
    require(isinstance(client,str) and 1 <= len(client) <= 80, "请重新打开街区。")
    if op != "skyStatus":
        token = d.get("token")
        require(isinstance(token,str) and 1 <= len(token) <= 80, "请重试本次操作。")
        replay = db.execute("SELECT 1 FROM skyline_requests WHERE owner=? AND grade=? AND token=?", (*key,token)).fetchone()
        if replay:
            op = "skyStatus"
    if op in ("skyStart", "skyDrop", "skyVoyageStart", "skyVoyageDock"):
        game_time.allow_next(db, uid)
        if op in ("skyStart", "skyVoyageStart"):
            game_time.visit(db, uid, grade, "skyline")
    if op == "skyStart":
        site, tutorial, leader = d.get("site"), d.get("tutorial") is True, d.get("leader") or ""
        require(not run or run["phase"] == "done", "请继续已有工地。")
        require(unlocked and type(site) is int and 0 <= site <= LANDMARK, "请完成每日练习并选择地块。")
        require(not tutorial or site == 0, "教学从住宅开始。")
        anchor = city.get("landmark") if site == LANDMARK else None
        if site == LANDMARK:
            require("anchor" not in d, "地标工地已升级为摩天大楼，请刷新游戏。")
            require(city["tutorialComplete"] or landmark_unlocked(city), "完成三层教学后开放摩天大楼。")
            strong = d.get("strong", False)
            speed = d.get("windSpeed", 0)
            require(type(speed) is int and abs(speed) in WIND_SPEEDS and type(strong) is bool
                    and not (strong and speed), "请选择有效风况。")
            require(not (strong or speed) or landmark_unlocked(city), "三份街区合同达标后开放有风挑战。")
        else:
            require(site == 0 or "达标" in city["plots"][site-1]["stamps"], "请先完成上一份合同。")
        cost = 0 if tutorial or anchor else fee
        require(d.get("fee") == cost and (not cost or balance >= cost), "票价或积分余额已变化。")
        require(not leader or owns_card(db,uid,grade,leader), "请选择已收藏的领班。")
        carry = d.get("carry")
        if carry:
            require(site and carry in city["stock"], "当前合同无法携带这张工程卡。")
            city["stock"].remove(carry)
        run = city["run"] = new_run(site, client, carry, tutorial, leader)
        run["carry"] = carry
        if site == LANDMARK:
            run.update(strong=strong, windSpeed=speed)
            if anchor:
                require(not carry, "接续旧楼时沿用楼内的工程补给。")
                run.update({k:anchor[k] for k in ANCHOR_FIELDS})
                run["trolley"] = building_balance(run)["trolleyGoal"]
                run["inherited"] = True
            run.update(residents=residents(run["floors"]), lostFloors=3-run["chances"])
        if cost:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)", (uid,f"gamecost:{grade}:sky-{run['id']}",str(time.time_ns()),str(cost)))
    elif op in ("skyVoyageStart","skyVoyageResume","skyVoyageDock"):
        voyage_command(db,uid,grade,city,d,fee,unlocked,balance)
    elif op == "skyLight":
        site, color = d.get("site"), d.get("color")
        require(type(site) is int and 0 <= site < 3 and color in ("amber","aqua","rose"), "请选择地块和灯色。")
        plot = city["plots"][site]
        require(plot["height"] and not plot["light"] and city["coins"] >= 200, "安装窗灯需要已封顶地块及 200 金币。")
        city["coins"] -= 200
        plot["light"] = color
        building = dict(site=site, id=plot["contract"], floors=plot["floors"], earned=[])
        award(city, building, "C05")
        if all(p["light"] for p in city["plots"]):
            award(city, building, "C06")
    elif op == "skyPin":
        badge = d.get("badge")
        require(isinstance(badge,str) and badge in city["badges"], "请选择已获得的徽章。")
        if badge in city["pins"]:
            city["pins"].remove(badge)
        else:
            require(len(city["pins"]) < 3, "最多置顶三张，请先取消一张。")
            city["pins"].append(badge)
    elif op != "skyStatus":
        require(run and run["phase"] == "play" and d.get("id") == run["id"] and d.get("version") == run["version"], "工地进度已更新，请重新读取。")
        if op == "skyResume":
            run["client"] = client
        else:
            require(run["client"] == client, "请先接管工地再继续。")
            if op == "skyDrop":
                captured = drop(city, run, d.get("ticks"), d.get("card","normal")) or []
                if run.get("inherited"):
                    city.pop("landmark", None)
            elif op == "skySupply":
                kind, slot = d.get("kind"), d.get("slot")
                require(run["offer"] and (kind is None or kind in run["offer"]), "请选择本次补给。")
                if kind and len(run["inv"]) == 3:
                    require(type(slot) is int and 0 <= slot < 3, "请选择要替换的工程卡。")
                    run["inv"][slot] = kind
                elif kind:
                    run["inv"].append(kind)
                run["offer"] = []
            elif op == "skySeal":
                require(run["site"] != LANDMARK, "摩天大楼可持续向上建造。")
                minimum = 3 if run["tutorial"] else SITES[run["site"]]["minimum"]
                require(len(run["floors"]) >= minimum, "尚未达到可封顶高度。")
                settle(city, run, "early")
            elif op == "skyLeave":
                if not run["log"]:
                    db.execute("DELETE FROM progress WHERE owner=? AND name=?", (uid,f"gamecost:{grade}:sky-{run['id']}"))
                    if run["carry"]:
                        city["stock"].append(run["carry"])
                    settle(city, run, "cancel")
                else:
                    settle(city, run, "abandon")
            else:
                require(False, "未知施工操作。")
        run["version"] += 1
        run["ready"] = time.time()
    if op != "skyStatus":
        db.execute("INSERT INTO skyline_requests VALUES(?,?,?)", (*key,token))
        db.execute("INSERT OR REPLACE INTO skyline_cities VALUES(?,?,?)", (*key,json.dumps(city,ensure_ascii=False)))
    if run:
        run["control"] = run.pop("client") == client
        run.pop("ready",None)
        if not run["tutorial"]:
            run["balance"] = building_balance(run)
        else:
            run["practiceLanding"] = dict(safe=safe_landing_range(run["floors"]), limit=LANDING_LIMIT)
    trip = city.get("voyage")
    if trip:
        trip["control"] = trip.pop("client") == client
        trip.pop("ready",None)
        station = VOYAGE_STATIONS[trip["station"]]
        if trip["phase"] == "play" and station.get("drift"):
            trip["drift"] = voyage_drift(trip,station)
            if "H24" in city["badges"]:
                trip["nextDrift"] = voyage_drift(trip,station,1)
    landmark_open = landmark_unlocked(city)
    catalog = {**BADGES, "B08":WIND_BADGE} if landmark_open else BADGES
    return dict(city=city, voyageOpen=voyage_open(city), mountains=MOUNTAINS, voyageStations=VOYAGE_STATIONS, catalog=catalog, captured=captured, landmarks=LANDMARKS, sites=SITES, towerSite={**TOWER_SITE,
                "open":city["tutorialComplete"] or landmark_open, "strongOpen":landmark_open},
                fee=fee, unlocked=unlocked)
