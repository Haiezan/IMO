"""Server-clock movement, independent weapon cooldowns and enemy wind-ups."""
import math
import expedition_combo
import expedition_mirror
import expedition_tower

from park_rules import require

WIDTH, HEIGHT = 900, 440
PULSE = 55                 # 100 ms ticks
PRESENCE = 6               # seconds without a heartbeat pauses the battlefield
REACH, AID, BLAST = 195, 145, 80
LOCK_TICKS = 18
DODGE_NAMES = {"cone":"扇击", "charge":"直线冲锋", "outward":"突进", "return":"折返", "ring":"雷环"}


def new_field(step, now):
    units = [dict(x=265, y=y, goal=[265,y], order="guard", ready=0) for y in (170,265)]
    return dict(battle=step, clock=now, tick=0, impact=PULSE, pulse=PULSE, lockTicks=LOCK_TICKS, units=units,
                enemy=[600,212], aim=None, strikes=[None,None], barrier=0, chip=0, dealt=0,
                events=[], seq=0, reach=REACH, aid=AID, radius=BLAST, paused=False)


def distance(unit, point):
    return math.hypot(unit["x"]-point[0], unit["y"]-point[1])


def in_strike_zone(e, seat):
    """None until an actual damaging strike locks. Use the collision geometry for the HUD too."""
    f = e["field"]
    if f["aim"] is None or not e["intent"]["damage"]:
        return None
    u = f["units"][seat]
    if f.get("shape"):
        return expedition_mirror.threatens(f["shape"], u["x"], u["y"])
    return seat == e["intent"]["target"] and distance(u, f["aim"]) <= f["radius"]


def walk(unit, point, stop):
    length = distance(unit, point)
    if length > stop:
        fraction = min(18, length-stop) / length
        unit["x"] += (point[0]-unit["x"]) * fraction
        unit["y"] += (point[1]-unit["y"]) * fraction


def event(f, kind, source, dest, amount, **details):
    f["seq"] += 1
    f["events"].append(dict(id=f["seq"], tick=f["tick"], kind=kind, src=source, dest=dest, amount=amount, **details))
    f["events"] = f["events"][-12:]


def order(g, i, d):
    e, team = g["expedition"], g["players"]
    f, move = e["field"], d.get("value")
    require(d.get("battle")==f["battle"] and d.get("action")=="order","战场已更新。")
    require((not f["paused"] or (g.get("solo") and f.get("planning"))) and team[i]["hp"]>0,
            "等待队友重连或救援。")
    require(move in ("move","attack","guard","cover","skill","combo","revive"),"无效的战场指令。")
    unit = f["units"][i]
    if move == "move":
        x,y = d.get("x"), d.get("y")
        require(type(x) is int and type(y) is int and 0<=x<=WIDTH and 0<=y<=HEIGHT,"请选择战场内的坐标。")
        unit["goal"] = [max(20,min(WIDTH-20,x)),max(30,min(HEIGHT-20,y))]
    if move == "skill":
        require(team[i]["energy"]>=2,"专属技能需要 2 能量。")
    if move == "combo":
        require(e["bond"]==2 and team[1-i]["hp"],"合击需要满格默契和两位在场伙伴。")
    if move == "revive":
        require(not team[1-i]["hp"] and not e["revived"],"本场无法扶起该伙伴。")
    unit["order"] = move


def fire(g, i, skill_type):
    e, team = g["expedition"], g["players"]
    f = e["field"]
    u, p = f["units"][i], team[i]
    skill = u["order"]=="skill" and p["energy"]>=2
    damage = 3 + ("blade" in e["boons"])
    if skill:
        p["energy"] -= 2
        kind = skill_type(p["card"])
        damage = {"a":6,"g":3,"p":5 if e["intent"]["target"]==i or e["exposed"] else 4}[kind]
        damage += 2 * ("flame" in e["boons"])
        if kind=="g":
            f["barrier"] += 3
        u["order"] = "attack"
    previous = f["strikes"][i]
    f["strikes"][i] = "skill" if skill or previous=="skill" else "attack"
    if e["exposed"]:
        damage += 1 + ("lantern" in e["boons"])
        if not previous and f["strikes"][1-i] and "chase" in e["boons"]:
            damage += 3
    elif e["enemy"] in ("bell","tide"):
        damage = 0
    elif e["enemy"]=="boss":
        damage = min(damage, 2-f["chip"])
        f["chip"] += damage
    bonus = expedition_combo.consume_fracture(e, e["exposed"], damage)
    damage = min(e["enemyHp"], damage + bonus)
    f["dealt"] += damage
    e["enemyHp"] -= damage
    e["engaged"] = True
    u["ready"] = f["tick"] + (24 if skill else 18)
    event(f,"skill" if skill else "shot",i,2,damage,fractureBonus=bonus)


def teammate_order(e, team):
    """Choose a normal field order. Movement, range and cooldowns still apply."""
    f=e["field"]
    human, bot=f["units"]
    if not team[0]["hp"] and not e["revived"]:
        return "revive"
    goal = expedition_tower.band_goal(f, bot, 1)
    if goal:
        bot["goal"] = goal
        return "move"
    shape = f.get("shape")
    if shape:
        goal = expedition_mirror.dodge_goal(shape, bot)
        if goal:
            bot["goal"] = goal
            return "move"
        # Hold the safe flank through impact; fire only from weapon range.
        if distance(bot, f["enemy"]) > REACH-18:
            return "guard"
        if human["order"] == "combo" and e["bond"] == 2 and team[0]["hp"]:
            return "combo"
        return "skill" if team[1]["energy"] >= 2 and e["signals"][0] != "留技能" else "attack"
    shielded=not e["exposed"]
    enemy=e["enemy"]
    target=e["intent"]["target"]
    signal=e["signals"][0]
    can_combo=e["bond"]==2 and team[0]["hp"]>0
    if can_combo and (human["order"]=="combo" or (shielded and enemy=="bell" and e["beat"]==3)):
        return "combo"
    if f.get("windTower") and enemy=="thunder" and e["exposed"] and team[1]["energy"]<2 and f["impact"]-f["tick"]<=10:
        return "guard"
    if shielded and enemy=="tide":
        return "guard" if target==1 else "attack"
    # Start approaching early enough to reach the player before the impact.
    ticks_left=f["impact"]-f["tick"]
    travel=max(0,distance(bot,[human["x"],human["y"]])-AID)/18
    if e["intent"]["damage"] and ticks_left<=18+travel:
        if target==0 and team[0]["hp"]:
            if enemy in ("boss","bell") or signal not in ("我来挡","一起打") or team[0]["hp"]<=5:
                return "cover"
        if target==1 and human["order"]!="cover" and team[1]["hp"]<=e["intent"]["damage"]+2:
            return "guard"
    if team[1]["energy"]>=2 and signal!="留技能" and (not shielded or enemy not in ("boss","bell")):
        return "skill"
    return "attack"


def tick(db, g, skill_type, victory, resolve):
    e, team = g["expedition"], g["players"]
    f = e["field"]
    f["tick"] += 1
    units = f["units"]
    target = e["intent"]["target"]
    left = f["impact"] - f["tick"]
    pattern = e["intent"].get("pattern")
    if pattern == "band":
        expedition_tower.advance_band(e, PULSE)
    if pattern == "return" or left <= LOCK_TICKS:
        if f["aim"] is None:
            f["aim"] = [units[target]["x"],units[target]["y"]]
            if pattern in DODGE_NAMES:
                f["shape"] = expedition_mirror.lock_shape(f, pattern, f["aim"])
                f["dodgeOpportunity"] = all(p["hp"] for p in team) and any(in_strike_zone(e,i) for i in (0,1))
    else:
        # Enemies track the marked partner, then stop to telegraph the impact.
        foe = dict(x=f["enemy"][0],y=f["enemy"][1])
        point = [units[target]["x"],units[target]["y"]]
        length = distance(foe,point)
        if length>155:
            f["enemy"] = [v+(p-v)*min(3,length-155)/length for v,p in zip(f["enemy"],point)]
    if g.get("solo") and team[1]["hp"]:
        units[1]["order"]=teammate_order(e, team)
    for i,u in enumerate(units):
        if not team[i]["hp"]:
            continue
        move = u["order"]
        mate = units[1-i]
        if move=="move":
            walk(u,u["goal"],0)
        elif move in ("attack","skill","combo"):
            walk(u,f["enemy"],REACH-18)
            if move!="combo" and distance(u,f["enemy"])<=REACH and f["tick"]>=u["ready"]:
                fire(g,i,skill_type)
                if not e["enemyHp"]:
                    e["report"] = team[i]["name"]+"击败了"+e["enemyName"]+"。"
                    victory(db,g)
                    return
        elif move in ("cover","revive"):
            point = [mate["x"],mate["y"]]
            walk(u,point,AID-35 if move=="cover" else 45)
            if move=="revive" and distance(u,point)<=50 and not team[1-i]["hp"] and not e["revived"]:
                team[1-i]["hp"] = 6
                e["revived"] = True
                u["order"] = mate["order"] = "guard"
                event(f,"heal",i,1-i,6)
    if f.get("band"):
        expedition_tower.mark_contacts(f, team)
    if left>0:
        return
    moves = []
    for i,u in enumerate(units):
        move = u["order"] if team[i]["hp"] else None
        if move=="revive":
            move = None  # Rescue resolves on reaching the ally, independently of the pulse.
        if move=="cover" and distance(u,[units[1-i]["x"],units[1-i]["y"]])>AID:
            move = None
        if move=="combo" and distance(u,f["enemy"])>REACH:
            move = None
        if move in ("skill","attack"):
            move = f["strikes"][i]
        moves.append(move)
    e["choices"] = moves
    shape = f.get("shape")
    threatened = in_strike_zone(e, target)
    incoming = e["intent"]["damage"] if threatened else 0
    if shape and pattern in ("charge", "outward", "return"):
        f["enemy"] = list(shape["end"])
    label = e["intent"]["label"]
    foe_before = e["enemyHp"]
    wave_before = f.get("wave")
    received, absorbed, effect = resolve(db,g,skill_type,field=f,incoming=incoming)
    event(f,"impact",2,target,received,absorbed=absorbed,label=label)
    if moves==["combo","combo"]:
        remaining = e["enemyHp"] if f.get("wave")==wave_before else 0
        event(f,"combo",0,2,foe_before-remaining,effect=effect)
    for u in units:
        if u["order"]=="combo":
            u["order"] = "attack"
    f.update(impact=f["tick"]+PULSE,aim=None,strikes=[None,None],chip=0,barrier=0,dealt=0)
    f.pop("shape", None)
    f.pop("dodgeOpportunity", None)
    f.pop("band", None)


def advance(db, g, now, skill_type, victory, resolve):
    e = g["expedition"]
    f = e["field"]
    # Planning may span a reload. Discard this wall time before the resume order.
    if f.get("planning"):
        f["clock"] = now - f.get("planRemainder", 0)
        return
    # Only human participants need to send heartbeats.
    until = min(now, min(p["seen"] for p in g["players"] if p["owner"] is not None)+PRESENCE)
    steps = min(PRESENCE*10,max(0,int((until-f["clock"])*10+1e-6)))
    for _ in range(steps):
        tick(db,g,skill_type,victory,resolve)
        if g["phase"]!="play" or e["screen"]!="battle":
            break
    f["clock"] = now if until<now else f["clock"]+steps/10
