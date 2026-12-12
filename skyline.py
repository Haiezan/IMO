"""Street contracts, authoritative crane simulation and the first Skyline Odyssey collection."""
import json
import math
import secrets
import time
from pathlib import Path

from park_rules import require
import game_time
import skyline_plaques
import skyline_district
import skyline_honors

SCHEMA = skyline_plaques.SCHEMA + skyline_district.SCHEMA + """
CREATE TABLE IF NOT EXISTS skyline_cities(
 owner TEXT, grade INTEGER, state TEXT NOT NULL, PRIMARY KEY(owner, grade));
CREATE TABLE IF NOT EXISTS skyline_clocks(
 owner TEXT, grade INTEGER, elapsed INTEGER NOT NULL, stamp INTEGER NOT NULL, PRIMARY KEY(owner, grade));
CREATE TABLE IF NOT EXISTS skyline_requests(
 owner TEXT, grade INTEGER, token TEXT, PRIMARY KEY(owner, grade, token));
CREATE TABLE IF NOT EXISTS skyline_mode_requests(
 owner TEXT, grade INTEGER, mode TEXT, token TEXT, PRIMARY KEY(owner, grade, mode, token));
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

HOOK_PERIOD = 2.7
SITES = (
    dict(name="河畔住宅", target=10, minimum=6, quality=20, period=HOOK_PERIOD, unit="居民", capacity=4),
    dict(name="风口办公楼", target=16, minimum=8, quality=30, period=HOOK_PERIOD, unit="岗位", capacity=3),
    dict(name="海湾观景楼", target=24, minimum=12, quality=35, period=HOOK_PERIOD, unit="参观名额", capacity=2),
)
KINDS = ("brace", "damper")
LANDMARK = 3
TOWER_SITE = dict(name="摩天大楼", period=HOOK_PERIOD)
TOWER_WIND_FLOORS = 12
TOWER_HOOK_TRAVEL = 1.16  # Half stroke, in floor widths.
TROLLEY_SPEED = .26  # Floor widths per second, in foundation coordinates.
# The suspended load is a damped pendulum driven by trolley acceleration and wind.
# Send the same coefficients to the renderer; wind also acts during free fall.
SUSPENSION = dict(stiffness=12., damping=2.4, coupling=.105, windDrag=.0035)
LANDING_LIMIT = .50
CHALLENGE_VERSION = 1
# Hundredths avoid rounding the inclusive landing edge down on special floors.
CHALLENGES = {
    "pro": dict(period=(270, 246, 228, 214), limit=(36, 33, 30, 28), focus=2),
    "master": dict(period=(242, 222, 208, 196), limit=(29, 26, 23, 21), focus=1),
}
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


def tower_peak(city):
    """Highest verified, stable tower roof in metres, including pre-split saves."""
    if "towerPeak" in city:
        return city["towerPeak"]
    records = city.get("towerRecords") or {}
    heights = [3 * (records.get("floors") or {}).get("floors", 0)]
    for run in (city.get("towerRun"), city.get("run")):
        if run and run.get("site") == LANDMARK:
            heights.append(3 * len(run["floors"]))
    if city.get("landmark"):
        heights.append(3 * len(city["landmark"]["floors"]))
    heights.extend(b.get("height", 0) for b in city.get("badges", {}).values() if b.get("site") == LANDMARK)
    # At most 72 m can come from a street contract. Shorter shared peaks
    # without tower evidence cannot be attributed to either game.
    if city.get("peak", 0) > 3 * max(site["target"] for site in SITES):
        heights.append(city["peak"])
    return max(heights)


def migrate_modes(city, saved):
    if city.get("modeVersion") == 1:
        return False
    city["towerPeak"] = tower_peak(city)
    old = city.get("run")
    old_tower = old and old["site"] == LANDMARK
    city["legacyWind"] = bool(saved and (landmark_unlocked(city) or "B08" in city["badges"] or
                              (old_tower and (old.get("windSpeed") or old.get("strong")))))
    if old_tower:
        if old["phase"] == "play":
            # Only the half-share already earned under the old contract is owed.
            old["legacyPayout"] = old["coins"] // 2
            old["legacyCarry"] = old.get("carry")
            if "residents" not in old:
                old.pop("stageEnd", None)
                city.pop("landmark", None)
        old.setdefault("residents", residents(old["floors"]))
        city["towerRun"], city["run"] = old, None
    city["lastMode"] = "tower" if old_tower else "district"
    city["modeVersion"] = 1
    return True


def request_mode(city, d):
    op = d["op"]
    if op == "skyStart":
        required = "tower" if d.get("site") == LANDMARK else "district"
    elif op.startswith("skyVoyage"):
        required = "tower"
    elif op in ("skyDistrict", "skyBuyLot", "skyLight"):
        required = "district"
    else:
        required = None
    if "mode" in d:
        mode = d["mode"]
        require(mode in ("district", "tower") and (not required or required == mode), "请选择对应玩法的工地。")
        return mode
    if required:
        return required
    # Older clients identify a run only by id. Resuming or refreshing their
    # last game still works after the other game has been started elsewhere.
    for mode, slot in (("district", "run"), ("tower", "towerRun")):
        if city.get(slot) and city[slot]["id"] == d.get("id"):
            return mode
    if op == "skyStatus":
        active = [(mode, city[slot]) for mode, slot in (("district", "run"), ("tower", "towerRun"))
                  if city.get(slot) and city[slot]["phase"] == "play"]
        if len(active) == 1:
            return active[0][0]
        controlled = [mode for mode, run in active if run.get("client") == d.get("client")]
        if len(controlled) == 1:
            return controlled[0]
    return city["lastMode"]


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
    run["earned"].append(badge)


def set_drop_timing(run, extended, hoist_sway=False):
    # Negotiate on opening/taking control so an older page can still animate its own lift.
    run["hoistSway"] = extended and hoist_sway and not run["tutorial"]
    if extended and not run["tutorial"]:
        run.update(dropTicks=27, driftTime=.09)
    else:
        run.update(dropTicks=21, driftTime=.07)


def new_run(site, client, carry, tutorial, leader, extended=True, hoist_sway=True, difficulty="classic"):
    require(difficulty in ("classic", "pro", "master"), "请选择有效的施工难度。")
    run = dict(id=secrets.token_hex(10), version=0, rules=3, site=site, client=client,
                phase="play", tutorial=tutorial, leader=leader, seed=secrets.randbelow(360), floors=[],
                log=[], earned=[], inv=[carry] if carry else [], offer=[], coins=0,
                damage=0, danger=False, chances=3, lostFloors=0, combo=0, skill=False,
                x=0., v=0., age=0, clock=0, brace=0, damper=0, ready=time.time())
    set_drop_timing(run, extended, hoist_sway)
    if not tutorial and difficulty != "classic":
        require(run["hoistSway"], "请刷新游戏后再开始挑战。")
        run.update(difficulty=difficulty, hookPhase=math.radians(run["seed"]),
                   focusLeft=CHALLENGES[difficulty]["focus"])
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


def lift_wind(run, floor=None):
    if floor is None:
        floor = len(run["floors"]) + 1
    return run.get("windSpeed", 0) or wind(LANDMARK,floor,0,run.get("strong",False))


def challenge_wind(run, floor):
    """The banner, load and roof use one signed wind throughout the lift."""
    if run["site"] == LANDMARK:
        return lift_wind(run, floor)
    if run["site"] == 1 and floor >= 7:
        return (8, 8, 10, 12)[(floor-7) % 4] + (2 if run["difficulty"] == "master" else 0)
    if run["site"] == 2:
        gust = (0, 0, 0, 0, 6, -6, 9, -9, 12, 8, -8, -12)[(floor-1) % 12]
        if gust and run["difficulty"] == "master":
            gust += 3 if gust > 0 else -3
        return gust
    return 0


def safe_landing_range(floors, single_limit=LANDING_LIMIT):
    """Inclusive contact offsets that keep this floor and the newest triple."""
    if len(floors) < 2:
        return [-single_limit, single_limit]
    # Contacts are saved to nine decimal places. Use the same precision at
    # the endpoints so a landing exactly on the band always survives.
    unit = 10**9
    limit = round(LANDING_LIMIT*unit)
    single = round(single_limit*unit)
    prior = sum(round(f["offset"]*unit) for f in floors[-2:])
    return [max(-single, -limit-prior)/unit, min(single, limit-prior)/unit]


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
    amplitude = (.085 + .025*height + .91*(-math.expm1(-exposure))) if n else 0.
    # Contract winds vary during the lift; their floor-specific peak sets the sway envelope.
    tower = run["site"] == LANDMARK
    challenge = CHALLENGES.get(run.get("difficulty"))
    if challenge:
        stage = min(3, n//4)
        special = (n+1) % 4 == 0
        hook_period = (challenge["period"][stage] + (18 if special else 0))/100
        limit = (challenge["limit"][stage] - (4 if special else 0))/100
        gust = challenge_wind(run, n+1)
    else:
        hook_period, limit = HOOK_PERIOD, LANDING_LIMIT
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
    safe = safe_landing_range(run["floors"], limit)
    if safe[1] < 0 or safe[0] > 0:
        zone = [-.24,-.12] if safe[1] < 0 else [.12,.24]
    if zone:
        zone = [max(zone[0],safe[0]), min(zone[1],safe[1])]
        if zone[0] > zone[1]:
            zone = None
    # Old street contracts retain the correction bonuses offered when they opened.
    rules = run.get("rules", 1)
    if not tower and (rules < 2 or (rules == 2 and run["site"] == 0)):
        zone = None
    # Reposition the trolley only if the return swing would be out of reach.
    resting_roof = position + lean + .025*gust*abs(gust)/k
    reach = TOWER_HOOK_TRAVEL + .13 + .65*amplitude
    overhang = max(0.,abs(resting_roof)-reach)
    # As a very tall tower leans farther out, give the return stroke enough
    # room to cross the corrective band, not just touch the edge of the roof.
    goal = math.copysign(overhang+min(overhang,.55*TOWER_HOOK_TRAVEL),resting_roof)
    return dict(center=center, top=position, zone=zone, wind=gust if tower or challenge else None, safe=safe, stiffness=k,
                nextWind=challenge_wind(run, n+2) if challenge else None, period=hook_period,
                limit=limit, bias=k*lean, swing=swing,
                phaseStep=omega/60, phaseStart=phase % math.tau,
                phase0=(phase-run["clock"]*omega/60) % math.tau, dampingRatio=ratio,
                trolleyStart=run.get("trolley",goal), trolleyGoal=goal,
                trolleySpeed=TROLLEY_SPEED, travel=TOWER_HOOK_TRAVEL,
                suspension=SUSPENSION if run.get("hoistSway") else None)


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
    suspension = balance and balance["suspension"]
    speed = math.tau/(balance["period"] if balance else HOOK_PERIOD)
    # Absolute ticks remain the classic clock. A challenge carries the phase
    # across speed changes instead of multiplying all prior ticks by the new rate.
    clock = 0 if "hookPhase" in run else run["clock"]
    seed = run["hookPhase"] if "hookPhase" in run else math.radians(run["seed"])
    amp = (.0 if n == 0 else .35) if run["tutorial"] else .65
    extension = balance["travel"]-amp if balance else 0.
    contact = ticks+run.get("dropTicks",21)
    sway = sway_rate = wind_drift = 0.
    x, v = run["x"], run["v"]
    for step in range(1, contact+1):
        w = balance["wind"] if balance and balance["wind"] is not None else wind(run["site"], n+1, run["age"]+step)
        if suspension:
            wind_accel = suspension["windDrag"]*w*abs(w)
            if step <= ticks:
                s = math.sin((step+clock)*speed/60+seed)
                # Second derivative of amp*sin(angle) + extension*sin(angle)^3.
                accel = speed*speed*s*(extension*(6-9*s*s)-amp)
                sway_rate += (wind_accel - suspension["coupling"]*accel
                              - suspension["damping"]*sway_rate - suspension["stiffness"]*sway)/60
                sway += sway_rate/60
            else:
                # An impulse earlier in the descent acts for more of the remaining flight.
                wind_drift += wind_accel*(contact-step+.5)/3600
            if not n:
                x = v = 0.  # A load can swing over a stationary foundation.
                continue
        force = .025*w*abs(w)
        if balance:
            phase = balance["phaseStart"] + step*balance["phaseStep"]
            force += balance["bias"] + balance["swing"]*math.sin(phase)
        v += (force-damping*v-stiffness*x)/(60*mass)
        x += v/60
    angle = (ticks+clock)*speed/60+seed
    s = math.sin(angle)
    hook, velocity = amp*s, amp*speed*math.cos(angle)
    if balance:
        station, travel_speed = trolley_pose(balance,ticks)
        # Retain the familiar crossing speed at the foundation centreline;
        # the outer portion of the stroke provides reach for recovery.
        hook += station + extension*s**3
        velocity += travel_speed + 3*extension*s*s*speed*math.cos(angle)
    roof = x + (balance["top"] if balance else 0.)
    offset = hook+sway+run.get("driftTime",.07)*(velocity+sway_rate)+wind_drift-roof
    return round(offset, 9), x, v


def grade_offset(offset):
    for limit, label in ((.05, "PERFECT"), (.15, "GREAT"), (.35, "GOOD"), (.6, "BAD")):
        if abs(offset) <= limit:
            return label
    return "MISS"


OCCUPANCY = {"PERFECT":8, "GREAT":6, "GOOD":4, "BAD":2}
LANDING_COINS = {"PERFECT":100, "GREAT":60, "GOOD":30, "BAD":10}
LANDING_DAMAGE = {"PERFECT":-6, "GREAT":-4, "GOOD":0, "BAD":22}
STEADY_VELOCITY = .60
TARGET_COINS_PER_FLOOR = 10


def residents(floors):
    return sum(6 if f.get("steadied") else OCCUPANCY[grade_offset(f["offset"])] for f in floors)


def district_windows(floors):
    return residents(floors)//2


def district_forecast(district):
    """Compare one new full-height lot, with every storey settled at GOOD."""
    current = [district["homes"], district["jobs"], district["services"]]
    forecasts = []
    for site, contract in enumerate(SITES):
        target = contract["target"]
        windows = target * (OCCUPANCY["GOOD"] // 2)
        combined = current.copy()
        combined[site] += windows
        forecasts.append(dict(windows=windows,
                              gain=skyline_district.population(*combined)-district["population"],
                              payout=target*(LANDING_COINS["GOOD"]+TARGET_COINS_PER_FLOOR)))
    return forecasts


def record_landing(city, run, mark, offset):
    log = run["log"]
    marks = [e["mark"] for e in log[-10:]]
    n = len(run["floors"])
    perfect = mark == "PERFECT"
    city["perfects"] += int(perfect)
    city["peak"] = max(city["peak"], n*3)
    if run["site"] == LANDMARK:
        city["towerPeak"] = max(city.get("towerPeak", 0), n*3)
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


def contract_stamps(run):
    site=run["site"]
    stamps=["达标"]
    if run["damage"]<=SITES[site]["quality"]:
        stamps.append("质量")
    if run["skill"] or (site==0 and sum(e["mark"]=="PERFECT" for e in run["log"])>=3):
        stamps.append("技巧")
    return stamps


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
        run["payout"] = run.get("legacyPayout", 0)
        city["coins"] += run["payout"]
        return
    sealed = reason in ("target", "early")
    run["payout"] = run["coins"] if sealed else run["coins"]//2
    if "lot" in run:
        # District deliveries reuse the crane contract, but never replace an
        # original plot or advance the original street's contract badge gates.
        if reason=="target":
            run["payout"]+=n*TARGET_COINS_PER_FLOOR
            run["stamps"]=contract_stamps(run)
        city["coins"]+=run["payout"]
        return
    plot = city["plots"][site]
    if sealed:
        if reason == "early":
            award(city, run, "C07")
            if run["damage"] >= 80:
                award(city, run, "C08")
        if city["lastStop"] and n*3 > city["record"]:
            award(city, run, "C10")
        city["record"] = max(city["record"], n*3)
        taller = n > plot["height"]
        brighter = n == plot["height"] and district_windows(run["floors"]) > district_windows(plot["floors"])
        if taller or brighter:
            if taller and plot["height"]:
                award(city, run, "D07")
            plot.update(height=n, floors=run["floors"], contract=run["id"], sealMs=run["sealMs"])
        if all(p["height"] for p in city["plots"]):
            award(city, run, "C04")
    city["lastStop"] = reason == "stop"
    if reason == "target":
        city["deliveries"] += 1
        run["payout"] += n*TARGET_COINS_PER_FLOOR
        stamps = contract_stamps(run)
        award(city, run, f"C0{site+1}")
        if "质量" in stamps:
            award(city, run, f"D0{site+1}")
        marks = [e["mark"] for e in run["log"]]
        if "技巧" in stamps and site:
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


def next_card(city, run):
    """Fixed special floors take precedence over leftover materials from older saves."""
    if run["tutorial"] or run["phase"] != "play":
        return "normal"
    floor = len(run["floors"]) + 1
    if floor % 4 == 0:
        return KINDS[(floor // 4 - 1) % len(KINDS)]
    if run["inv"]:
        return run["inv"][0]
    if run["site"] != LANDMARK and city["stock"]:
        return city["stock"][0]
    return "normal"


def drop(city, run, ticks, card="normal", focus=False):
    require(type(ticks) is int and 0 <= ticks <= 3600 and ticks <= (time.time()-run["ready"]+1)*60,
            "吊装计时已变化，请继续当前工地。")
    require(card == "normal" or card in KINDS, "未知的楼层构件。")
    require(not (run["tutorial"] and len(run["floors"]) == 3), "教学已完成，请封顶。")
    require(type(focus) is bool and (not focus or run.get("focusLeft", 0) > 0), "本局没有可用的专注次数。")
    card = next_card(city, run)
    if card in run["inv"]:
        run["inv"].remove(card)
    elif run["site"] != LANDMARK and card in city["stock"]:
        city["stock"].remove(card)
    offset, x, v = simulate(run, ticks)
    mark = grade_offset(offset)
    contact_tick = ticks+run.get("dropTicks",21)
    limit = LANDING_LIMIT
    if not run["tutorial"]:
        balance = building_balance(run)
        limit = balance["limit"]
        run["trolley"] = trolley_pose(balance,contact_tick)[0]
        run["swayPhase"] = (balance["phaseStart"] + contact_tick*balance["phaseStep"]) % math.tau
        if "hookPhase" in run:
            run["hookPhase"] = (run["hookPhase"] + contact_tick*math.tau/(60*balance["period"])) % math.tau
    if abs(offset) > limit:
        mark = "MISS"
    run["clock"] += contact_tick
    run["age"] += contact_tick
    run.update(x=x, v=v)
    run["log"].append(dict(mark=mark, offset=offset, card=card))
    # Focus only slows the client's pre-release clock. Physics still receives
    # simulation ticks, and a failed release also spends one use.
    if focus:
        run["focusLeft"] -= 1
        run["log"][-1]["focus"] = True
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
    if not run["tutorial"]:
        zone = balance["zone"]
        if zone and zone[0] <= offset <= zone[1]:
            floor["steadied"] = run["log"][-1]["steadied"] = True
            quality = "GREAT"
    if run["site"] == LANDMARK:
        run["residents"] += OCCUPANCY[quality]
    run["floors"].append(floor)
    n, site = len(run["floors"]), run["site"]
    if floor.get("steadied"):
        run["v"] *= STEADY_VELOCITY
    else:
        run["v"] += .45*offset
    if site != 1 or n <= 6:
        run["age"] = 0
    if run["tutorial"]:
        return
    if site != LANDMARK:
        run["coins"] += LANDING_COINS[quality]
        if run["combo"] and run["combo"] % 3 == 0:
            run["coins"] += 30
    run["damage"] = max(0,min(100,run["damage"]+LANDING_DAMAGE[quality]))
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
    return captured


def voyage_open(city):
    # The peak also covers towers built before landmark badges were introduced.
    return "H15" in city["badges"] or tower_peak(city) >= 828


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
    if "tutorialComplete" not in city:
        run = city.get("run")
        city["tutorialComplete"] = bool(city["peak"] or city.get("landmark") or
            (run and run["tutorial"] and run.get("reason") == "early"))
    migrated = migrate_modes(city, saved=row is not None)
    mode = request_mode(city, d)
    segment = d.get("segment")
    if "segment" in d:
        require(mode == "district" and type(segment) is int and segment >= 0, "请选择有效的街段。")
    focus_sale = d.get("focusSale", False)
    if "focusSale" in d:
        require(type(focus_sale) is bool and d["op"] == "skyDistrict" and segment is not None
                and "focusLot" not in d, "请选择一处要定位的地块。")
    slot = "towerRun" if mode == "tower" else "run"
    run = city.get(slot)
    if run:
        run.setdefault("lostFloors", 3-run["chances"])
        if run.get("offer"):
            # Each historical offer granted one item, including when all three old slots were full.
            preferred = "damper" if run["site"] == 2 else "brace"
            run["inv"].append(preferred if preferred in run["offer"] else run["offer"][0])
            run["offer"] = []
            migrated = True
    captured = []
    op = d["op"]
    client = d.get("client")
    compatible = type(d.get("challengeVersion")) is int and d["challengeVersion"] == CHALLENGE_VERSION
    full_rig = d.get("dropTiming") is True and d.get("hoistSway") is True
    require(isinstance(client,str) and 1 <= len(client) <= 80, "请重新打开街区。")
    reads=("skyStatus","skyDistrict")
    if op not in reads:
        token = d.get("token")
        require(isinstance(token,str) and 1 <= len(token) <= 80, "请重试本次操作。")
        # Historical tokens were global. New tokens are scoped to one game so
        # two simultaneously saved projects cannot consume each other's receipt.
        replay = db.execute("""SELECT 1 FROM skyline_mode_requests WHERE owner=? AND grade=? AND mode=? AND token=?
                         UNION ALL SELECT 1 FROM skyline_requests WHERE owner=? AND grade=? AND token=? LIMIT 1""",
                            (*key, mode, token, *key, token)).fetchone()
        if replay:
            op = "skyStatus"
    if op in ("skyStart", "skyDrop", "skyVoyageStart", "skyVoyageDock", "skyBuyLot"):
        game_time.allow_next(db, uid)
        if op in ("skyStart", "skyVoyageStart"):
            game_time.visit(db, uid, grade, "skyline")
    if op == "skyBuyLot":
        require(unlocked,"请先完成今天的每日练习。")
        skyline_district.purchase(db,key,city,d)
    elif op == "skyStart":
        site, tutorial, leader = d.get("site"), d.get("tutorial") is True, d.get("leader") or ""
        if run and run["phase"] != "done":
            # Another tab may have opened a contract since the map last refreshed.
            if mode == "tower":
                name = "摩天大楼"
            elif run["tutorial"]:
                name = "街区吊装教学"
            else:
                location = f"扩建 {run['lot']} 号" if run.get("lot") else "原街"
                name = f"{location} · {SITES[run['site']]['name']}"
            require(False, f"{name}已在施工，请重新读取进度查看工地。")
        require(unlocked and type(site) is int and 0 <= site <= LANDMARK, "请完成每日练习并选择地块。")
        require(not tutorial or site == 0, "教学从住宅开始。")
        if "lot" in d:
            require(not tutorial and site!=LANDMARK,"请选择扩建地块的正式施工合同。")
            skyline_district.check_site(db,key,d["lot"],site)
        anchor = city.get("landmark") if site == LANDMARK else None
        difficulty = d.get("difficulty", "classic")
        require(difficulty in ("classic", "pro", "master"), "请选择有效的施工难度。")
        if tutorial or anchor:
            difficulty = "classic"
        if difficulty != "classic":
            require(compatible and full_rig, "请刷新游戏后再开始挑战。")
        if site == LANDMARK:
            require("anchor" not in d, "地标工地已升级为摩天大楼，请刷新游戏。")
            strong = d.get("strong", False)
            speed = d.get("windSpeed", 0)
            require(type(speed) is int and abs(speed) in WIND_SPEEDS and type(strong) is bool
                    and not (strong and speed), "请选择有效风况。")
            require(not (strong or speed) or city["legacyWind"] or city["towerPeak"] >= 3*TOWER_WIND_FLOORS,
                    f"摩天大楼落稳第 {TOWER_WIND_FLOORS} 层后开放有风挑战。")
        else:
            require(site == 0 or "达标" in city["plots"][site-1]["stamps"], "请先完成上一份合同。")
        cost = 0 if tutorial or anchor else fee
        require(d.get("fee") == cost and (not cost or balance >= cost), "票价或积分余额已变化。")
        require(not leader or owns_card(db,uid,grade,leader), "请选择已收藏的领班。")
        carry = d.get("carry")
        if site == LANDMARK and carry:
            # Pre-split clients automatically attach a street card. Leave it
            # in their warehouse and start the tower with its own supplies.
            require("mode" not in d and carry in city["stock"], "摩天大楼使用本局工程补给。")
            carry = None
        if carry:
            require(site and carry in city["stock"], "当前合同无法携带这张工程卡。")
            city["stock"].remove(carry)
        run = city[slot] = new_run(site, client, carry, tutorial, leader,
                                   d.get("dropTiming") is True, d.get("hoistSway") is True, difficulty)
        run["carry"] = carry
        if "lot" in d:
            run["lot"]=d["lot"]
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
    elif op not in reads:
        require(run and run["phase"] == "play" and d.get("id") == run["id"] and
                type(d.get("version")) is int and d["version"] == run["version"], "工地进度已更新，请重新读取。")
        if run.get("difficulty") in CHALLENGES:
            require(compatible and (op != "skyResume" or full_rig), "此工地使用挑战规则，请刷新游戏后继续。")
        if op == "skyResume":
            run["client"] = client
            set_drop_timing(run, d.get("dropTiming") is True, d.get("hoistSway") is True)
        else:
            require(run["client"] == client, "请先接管工地再继续。")
            if op == "skyDrop":
                captured = drop(city, run, d.get("ticks"), d.get("card","normal"), d.get("focus",False)) or []
                if run.get("inherited"):
                    city.pop("landmark", None)
            elif op == "skySeal":
                require(run["site"] != LANDMARK, "摩天大楼可持续向上建造。")
                minimum = 3 if run["tutorial"] else SITES[run["site"]]["minimum"]
                require(len(run["floors"]) >= minimum, "尚未达到可封顶高度。")
                settle(city, run, "early")
            elif op == "skyLeave":
                if not run["log"]:
                    db.execute("DELETE FROM progress WHERE owner=? AND name=?", (uid,f"gamecost:{grade}:sky-{run['id']}"))
                    returned_card = run.get("legacyCarry") if mode == "tower" else run.get("carry")
                    if returned_card:
                        city["stock"].append(returned_card)
                    settle(city, run, "cancel")
                else:
                    settle(city, run, "abandon")
            elif op != "skySupply":
                require(False, "未知施工操作。")
        # Older clients may still acknowledge a pending pre-upgrade offer.
        if op != "skySupply":
            run["version"] += 1
            run["ready"] = time.time()
    newly_done=op in ("skyDrop","skySeal","skyLeave") and run and run["phase"]=="done"
    district=None
    delivered=None
    legacy_town = "mode" not in d and op == "skyStatus"
    if legacy_town or (mode == "district" and (op in (*reads,"skyBuyLot") or newly_done)):
        delivered=run if newly_done and not run["tutorial"] and run["reason"] in ("target","early") else None
        focus=None
        if d["op"]=="skyDistrict" and "focusLot" in d:
            focus=d["focusLot"]
            require(type(focus) is int,"请输入有效的已购地号。")
        elif d["op"]=="skyBuyLot":
            focus=d.get("lot")
        elif d["op"] in ("skyDrop","skySeal","skyLeave") and run and d.get("id")==run["id"] and run["phase"]=="done":
            focus=run.get("lot")
            if focus is None and segment is not None:
                segment = 0
        district=skyline_district.summary(db,key,city,district_windows,d.get("page",0),focus,delivered,
                                          segment=segment,focus_sale=focus_sale)
        district["forecast"]=district_forecast(district)
    honors_changed = district is not None and skyline_honors.record(city, district["population"], delivered)
    # Replayed receipts became reads above. Only an accepted action can change
    # which mode is using this tab's family play-time allowance.
    if op in ("skyStart","skyResume","skyDrop","skySeal","skyLeave","skyVoyageStart","skyVoyageResume","skyVoyageDock"):
        activity = "skyline-" + mode if "mode" in d else "skyline"
        project = city["voyage"] if op.startswith("skyVoyage") else run
        game_time.pulse(db, uid, d.get("parkClient","legacy"), stop=project["phase"] != "play", source=(grade, activity))
    if op not in reads:
        if op in ("skyStart","skyResume","skyDrop","skySeal","skyLeave") or op.startswith("skyVoyage"):
            city["lastMode"] = mode
        db.execute("INSERT INTO skyline_mode_requests VALUES(?,?,?,?)", (*key,mode,token))
    if op not in reads or honors_changed or (row and migrated):
        db.execute("INSERT OR REPLACE INTO skyline_cities VALUES(?,?,?)", (*key,json.dumps(city,ensure_ascii=False)))
    # Keep the trusted client and ready timestamp in each saved slot. Only
    # project the selected slot for the existing renderer and older clients.
    if mode == "district" and segment is not None:
        skyline_plaques.attach(db, key, city, district, district_windows, grade_offset)
    city.pop("towerRun", None)
    city["run"] = run
    if run:
        run["control"] = run.pop("client") == client and (compatible or run.get("difficulty") not in CHALLENGES)
        run.pop("ready",None)
        if "dropTicks" not in run:
            set_drop_timing(run, False)
        run["nextCard"] = next_card(city, run)
        run["inv"] = [] if run["nextCard"] == "normal" else [run["nextCard"]]
        if not run["tutorial"]:
            run["balance"] = building_balance(run)
        else:
            run["practiceLanding"] = dict(safe=safe_landing_range(run["floors"]), limit=LANDING_LIMIT)
    if mode == "district" and "mode" in d:
        city.pop("voyage", None)
    trip = city.get("voyage")
    if trip:
        trip["control"] = trip.pop("client") == client
        trip.pop("ready",None)
        station = VOYAGE_STATIONS[trip["station"]]
        if trip["phase"] == "play" and station.get("drift"):
            trip["drift"] = voyage_drift(trip,station)
            if "H24" in city["badges"]:
                trip["nextDrift"] = voyage_drift(trip,station,1)
    wind_open = city["legacyWind"] or city["towerPeak"] >= 3*TOWER_WIND_FLOORS
    catalog = {**BADGES, **skyline_honors.CATALOG}
    if wind_open:
        catalog["B08"] = WIND_BADGE
    return dict(mode=mode, autoFloors=True, challengeVersion=CHALLENGE_VERSION, city=city, district=district, voyageOpen=voyage_open(city), mountains=MOUNTAINS, voyageStations=VOYAGE_STATIONS, catalog=catalog, captured=captured, landmarks=LANDMARKS, sites=SITES, towerSite={**TOWER_SITE,
                "open":True, "strongOpen":wind_open, "windFloors":TOWER_WIND_FLOORS},
                fee=fee, unlocked=unlocked)
