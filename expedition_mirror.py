"""First-chapter realtime encounters. A field without the marker keeps its original rules."""
import math

HEALTH = {"scout": 43, "camp": 49, "elite": 180, "boss": 187}
REINFORCEMENTS = {
    "scout": ("溪谷守卫", "pokemon-8", 59),
    "camp": ("溪谷巡卫长", "pokemon-9", 70),
}
CONE_RANGE = 235
CONE_ANGLE = math.pi / 4
LANE_RADIUS = 42


def setup(e):
    if e.get("chapter", 1) == 1 and e["enemy"] in HEALTH:
        f = e["field"]
        f["mirrorValley"] = True
        e["enemyHp"] = e["enemyMax"] = HEALTH[e["enemy"]]
        if e["enemy"] in REINFORCEMENTS:
            f["wave"] = 1


def next_wave(e, pulse, reinforcements=REINFORCEMENTS, entry=(805,85), warning="从溪岸赶来，留意正面的扇形扑击。"):
    f = e.get("field", {})
    if f.get("wave") != 1:
        return False
    name, card, hp = reinforcements[e["enemy"]]
    f.update(wave=2, waveName=name, enemy=list(entry), aim=None, strikes=[None, None],
             barrier=0, dealt=0, chip=0, impact=f["tick"] + pulse)
    e.update(enemyCard=card, enemyHp=hp, enemyMax=hp, turn=1, exposed=False, fracture=False,
             report=f"第二波 · {name}{warning}")
    return True


def intent(e):
    f = e.get("field", {})
    if not f.get("mirrorValley"):
        return None
    if f.get("wave") == 2:
        return ("cone", "溪岸扇形扑击", 3) if not e["exposed"] else ("rest", "扑空 · 侧翼显露", 0)
    if e["enemy"] == "elite" and e["enemyHp"] * 2 <= e["enemyMax"]:
        return ("charge", "赤岩直线冲锋", 4) if not e["exposed"] else ("rest", "撞壁 · 弱点显露", 0)
    if e["enemy"] == "boss":
        if f.get("returnPath"):
            return ("return", "折返冲撞 · 原路返回", 4)
        if e["breaks"] and not e["exposed"]:
            return ("outward", "镜甲突进 · 准备折返", 4)
    return None


def lock_shape(f, kind, target):
    if kind == "ring":
        center = list(f["enemy"])
        return dict(kind=kind, start=center, end=center, inner=95, radius=235)
    if kind == "return":
        start, end = f["returnPath"]
    else:
        start = list(f["enemy"])
        dx, dy = target[0]-start[0], target[1]-start[1]
        length = math.hypot(dx, dy)
        dx, dy = (dx/length, dy/length) if length else (1, 0)
        if kind == "cone":
            travel = CONE_RANGE
        else:
            edges = [((hi if v > 0 else lo)-p)/v for p,v,lo,hi in
                     zip(start, (dx,dy), (20,30), (880,410)) if abs(v)>1e-8]
            travel = min(edges)
        end = [start[0]+dx*travel, start[1]+dy*travel]
    return dict(kind=kind, start=start, end=end, radius=LANE_RADIUS, angle=CONE_ANGLE, reach=CONE_RANGE)


def threatens(shape, x, y):
    ax, ay = shape["start"]
    if shape["kind"] == "ring":
        return shape["inner"] <= math.hypot(x-ax,y-ay) <= shape["radius"]
    bx, by = shape["end"]
    dx, dy = bx-ax, by-ay
    length = math.hypot(dx, dy)
    x, y = x-ax, y-ay
    if length < 1e-6:
        return math.hypot(x, y) <= shape["radius"]
    along = (x*dx+y*dy)/length
    if shape["kind"] == "cone":
        return math.hypot(x,y) <= shape["reach"] and along >= math.hypot(x,y)*math.cos(shape["angle"])
    closest = min(length, max(0, along))/length
    return math.hypot(x-closest*dx, y-closest*dy) <= shape["radius"]


def dodge_goal(shape, unit):
    # Prefer the nearest safe step, including at the edges of the playable area.
    x, y = unit["x"], unit["y"]
    if not threatens(shape, x, y):
        return None
    for radius in (85, 155, 240, 300):
        options = []
        for i in range(8):
            a = math.pi*i/4
            px = max(20, min(880, round(x+radius*math.cos(a))))
            py = max(30, min(410, round(y+radius*math.sin(a))))
            if not threatens(shape, px, py):
                options.append((math.hypot(px-x,py-y), px, py))
        if options:
            _, px, py = min(options)
            return [px, py]
