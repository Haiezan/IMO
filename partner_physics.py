"""Server simulation for two players in the forest. No clocks, I/O or account state.

Both seats move and take defensive actions before checking either attack. Both
attacks are committed before applying damage, so a mutual knockout is possible.
All timers are in seconds; everything needed to resume is in the JSON snapshot.
"""
from math import atan2, ceil, hypot, isfinite, pi
from typing import NamedTuple


class _Stats(NamedTuple):
    hp: int
    attack: int
    defense: int
    speed: float
    range: float
    strong: str
    power: float
    burst: float


# Level 1 with no gear. The contract test checks these against combat.js.
ROSTER = {
    "fire": _Stats(86, 13, 4, 4.4, 2.5, "grass", 1.25, 2.4),
    "water": _Stats(94, 10, 6, 4, 3.7, "fire", 1.2, 2.05),
    "grass": _Stats(93, 11, 5, 4.3, 3.3, "water", 1.3, 2.45),
    "thunder": _Stats(80, 12, 3, 4.6, 3.4, "ice", 1.34, 2.5),
    "ice": _Stats(88, 11, 5, 4.4, 3.7, "crystal", 1.38, 2.5),
    "rock": _Stats(109, 10, 10, 3.7, 2.6, "thunder", 1.16, 2.3),
    "light": _Stats(87, 11, 4, 4.6, 3.6, "dark", 1.2, 2.25),
    "dark": _Stats(84, 13, 4, 4.5, 2.8, "light", 1.35, 2.55),
    "wind": _Stats(82, 11, 4, 4.8, 3.8, "rock", 1.26, 2.32),
    "crystal": _Stats(102, 10, 8, 3.9, 2.9, "wind", 1.18, 2.2),
}
LIMIT = 120
RADIUS = 6.85
POSTS = ((-3.4, 2.4), (3.4, -2.4))
COOLDOWN = dict(attack=1.1, skill=4, ultimate=9, guard=2.9, dodge=2.3, swap=3.8)
ACTIONS = frozenset(COOLDOWN)
COST = dict(skill=25, ultimate=75)
_TIMERS = ("lock", "guard", "dodge", "stun", "slow", "boost", "ward", "burn", "grow")


def _hero(key):
    hp = ROSTER[key].hp
    return dict(id=key, hp=hp, maxHp=hp, energy=51 if key == "light" else 36,
                cd={k: 0 for k in COOLDOWN if k != "swap"}, shield=0, **dict.fromkeys(_TIMERS, 0))


def new_match(teams):
    if not isinstance(teams, (list, tuple)) or len(teams) != 2:
        raise ValueError("需要两支队伍。")
    players = []
    for team, x in zip(teams, (-2.6, 2.6)):
        if not (isinstance(team, (list, tuple)) and len(team) == 2 and team[0] != team[1]
                and all(isinstance(k, str) and k in ROSTER for k in team)):
            raise ValueError("请为每支队伍选择两位不同的伙伴。")
        players.append(dict(team=[_hero(k) for k in team], active=0, x=x, z=0,
                            facing=pi/2 if x < 0 else -pi/2, pose="idle", t=0, hold=0,
                            swap=0, chain=0, chainTime=0, link=0, blocks=0, dx=0, dz=0))
    return dict(time=0, limit=LIMIT, players=players, events=[], result=None,
                orbs=[dict(kind="heal", x=-.45, z=-2.15, cd=0),
                      dict(kind="energy", x=.45, z=2.15, cd=0)])


def _active(p):
    return p["team"][p["active"]]


def _emit(state, side, kind, value=0):
    events = state["events"]
    events.append(dict(id=events[-1]["id"] + 1 if events else 1, side=side, kind=kind, value=value))
    del events[:-6]


def _pose(p, pose, hold=0):
    if p["pose"] != pose or hold:
        p.update(pose=pose, t=0, hold=hold)


def _energy(hero, amount):
    hero["energy"] = min(100, hero["energy"] + amount)


def _shield(hero, amount):
    hero.update(ward=5, shield=max(amount, hero["shield"]))


def _heal(state, side, hero, amount):
    amount = min(hero["maxHp"] - hero["hp"], amount)
    if amount > 0 and hero["hp"]:
        hero["hp"] += amount
        if hero is _active(state["players"][side]):
            _emit(state, side, "heal", amount)


def _damage(state, side, hero, amount):
    """Resolve armor and shields. Defense commands are handled by the exchange."""
    amount *= 1 - ROSTER[hero["id"]].defense * .025
    if hero["id"] == "dark" and hero["hp"] * 2 < hero["maxHp"]:
        amount *= .75
    points = int(amount + .5)
    absorbed = min(hero["shield"], points)
    hero["shield"] -= absorbed
    lost = min(hero["hp"], points - absorbed)
    hero["hp"] -= lost
    p = state["players"][side]
    if hero is _active(p):
        if lost:
            _emit(state, side, "hurt", lost)
            if not p["hold"]:
                _pose(p, "hit", .19)
        elif absorbed:
            _emit(state, side, "block", absorbed)
    return lost


def _remaining(value, dt):
    return value - dt if value > dt + 1e-9 else 0


def _tick(state, side, dt):
    p = state["players"][side]
    p["t"] += dt
    for key in ("hold", "swap", "chainTime", "link"):
        p[key] = _remaining(p[key], dt)
    if not p["chainTime"]:
        p["chain"] = 0
    active = _active(p)
    for hero in p["team"]:
        if not hero["hp"]:
            continue
        _energy(hero, dt * (2.8 if hero is active else 4 if active["id"] == "grass" else 2))
        for key in hero["cd"]:
            hero["cd"][key] = _remaining(hero["cd"][key], dt)
        burn, grow = ceil(hero["burn"]), ceil(hero["grow"])
        for key in _TIMERS:
            hero[key] = _remaining(hero[key], dt)
        if not hero["ward"]:
            hero["shield"] = 0
        if ceil(hero["burn"]) < burn:
            _damage(state, side, hero, 4)
        if ceil(hero["grow"]) < grow:
            _heal(state, side, hero, 3)


def _swap(state, side, forced=False):
    p = state["players"][side]
    hero, other = _active(p), p["team"][1-p["active"]]
    if not other["hp"] or (not forced and p["swap"]):
        return
    if not forced:
        if other["id"] == "light":
            _energy(other, 15)
        if hero["id"] == "crystal" and hero["shield"]:
            gift = min(hero["shield"], 28 - other["shield"])
            _shield(other, other["shield"] + gift)
            hero["shield"] -= gift
    hero["guard"] = 0
    p.update(active=1-p["active"], swap=COOLDOWN["swap"], chain=0, chainTime=0,
             link=3 if not forced and p["chain"] >= 2 else 0)
    _pose(p, "jump", .35)
    _emit(state, side, "swap")


def _move(p, dx, dz):
    x, z = p["x"] + dx, p["z"] + dz
    for cx, cz in POSTS:
        d = hypot(x-cx, z-cz)
        if d < 1.06:
            x, z = (cx+1.06*(x-cx)/d, cz+1.06*(z-cz)/d) if d else (cx+1.06, cz)
    factor = RADIUS / max(RADIUS, hypot(x, z))
    p.update(x=x*factor, z=z*factor)


def _distance(a, b):
    return hypot(a["x"] - b["x"], a["z"] - b["z"])


def _separate(a, b):
    if _active(a)["dodge"] or _active(b)["dodge"]:
        return
    # Transfer blocked movement to the other player. Sliding around a curved
    # boundary rotates the contact normal, especially at the end of a dodge.
    for _ in range(4):
        distance = _distance(a, b)
        if distance >= 1.48 - 1e-9:
            return
        x, z = ((a["x"]-b["x"])/distance, (a["z"]-b["z"])/distance) if distance else (-1, 0)
        for p, sign, fraction in ((a, 1, .5), (b, -1, 1), (a, 1, 1)):
            push = max(0, 1.48-_distance(a, b)) * fraction * sign
            _move(p, x*push, z*push)


def _intent(raw):
    if not isinstance(raw, dict):
        return 0, 0, None
    x, z, key = raw.get("x", 0), raw.get("z", 0), raw.get("action")
    if not all(type(v) in (int, float) and -1e6 <= v <= 1e6 for v in (x, z)):
        x = z = 0
    length = max(1, hypot(x, z))
    return x / length, z / length, key if isinstance(key, str) and key in ACTIONS else None


def _pilot(state, side, intent, dt, enemy):
    p = state["players"][side]
    hero = _active(p)
    if hero["stun"]:
        return
    x, z, key = intent
    if not hero["dodge"]:
        if key == "swap":
            _swap(state, side)
            hero = _active(p)
        elif key in ("guard", "dodge") and not hero["cd"][key]:
            hero["cd"][key] = COOLDOWN[key]
            if key == "guard":
                hero["guard"] = .98
            else:
                if hypot(x, z) < .05:
                    x, z = p["z"] - enemy[1], enemy[0] - p["x"]
                length = hypot(x, z) or 1
                p.update(dx=x/length, dz=z/length)
                hero.update(guard=0, dodge=.36)
                if hero["id"] == "wind":
                    hero["slow"] = 0
            _pose(p, key, hero[key])
            _emit(state, side, key)
    speed = ROSTER[hero["id"]].speed
    if hero["dodge"]:
        x, z, speed = p["dx"], p["dz"], 8.7
    else:
        speed *= (.55 if hero["slow"] else 1) * (.48 if hero["guard"] or hero["lock"] else 1)
    length = hypot(x, z)
    if length > .02:
        _move(p, x*speed*dt, z*speed*dt)
        p["facing"] = atan2(x, z)
    elif not p["hold"]:
        p["facing"] = atan2(enemy[0]-p["x"], enemy[1]-p["z"])
    if not p["hold"]:
        _pose(p, "idle" if length <= .02 else "walk" if length*speed < 2.25 else "run")


def _orbs(state, dt):
    for orb in state["orbs"]:
        orb["cd"] = _remaining(orb["cd"], dt)
        if orb["cd"]:
            continue
        heal = orb["kind"] == "heal"
        eligible = []
        for side, p in enumerate(state["players"]):
            h = _active(p)
            if (h["hp"] < h["maxHp"] if heal else h["energy"] < 100) and _distance(orb, p) <= 1.03:
                eligible.append((_distance(orb, p), side))
        if not eligible or (len(eligible) == 2 and abs(eligible[0][0]-eligible[1][0]) < 1e-8):
            continue
        _, side = min(eligible)
        h = _active(state["players"][side])
        if heal:
            _heal(state, side, h, 30 if h["id"] == "water" else 20)
        else:
            _energy(h, 32)
        orb["cd"] = 10


def _attack(state, side, key):
    if key not in ("attack", "skill", "ultimate"):
        return
    p, enemy = state["players"][side], state["players"][1-side]
    h, target = _active(p), _active(enemy)
    spec = ROSTER[h["id"]]
    basic, ult = key == "attack", key == "ultimate"
    reach = spec.range if basic else 6.5 if ult else 5.3
    if (h["guard"] or h["dodge"] or h["lock"] or h["stun"] or h["cd"][key]
            or h["energy"] < COST.get(key, 0) or _distance(p, enemy) > reach):
        return
    p["facing"] = atan2(enemy["x"] - p["x"], enemy["z"] - p["z"])
    h["cd"][key] = COOLDOWN[key]
    h["lock"] = .3 if basic else .7 if ult else .46
    _pose(p, "cast" if key == "skill" else key, h["lock"])
    damage = spec.attack * (1.35 if h["boost"] else 1)
    damage *= 1.23 if spec.strong == target["id"] else .91 if ROSTER[target["id"]].strong == h["id"] else 1
    ignite = h["id"] == "fire" and target["burn"]
    if ignite:
        damage *= 1.2
    if basic:
        p.update(chain=p["chain"] % 3 + 1, chainTime=2.05)
        _energy(h, 10)
        if p["chain"] == 3:
            damage *= 1.35
    else:
        h["energy"] -= COST[key]
        damage *= spec.burst if ult else spec.power
        if p["link"]:
            p["link"] = 0
            damage += 13
            key = "link"
    _emit(state, side, key)
    return damage + (10 if ult and ignite else 0)


def _hit(state, side, amount):
    defender = state["players"][1-side]
    target = _active(defender)
    if target["dodge"]:
        _energy(target, 25 if target["id"] == "thunder" else 10)
        _emit(state, 1-side, "block")
        return 0
    if target["guard"]:
        perfect = target["guard"] > .72
        defender["blocks"] += 1
        _energy(target, 24 if perfect else 12)
        _emit(state, 1-side, "block")
        if perfect:
            _damage(state, side, _active(state["players"][side]), 16 if target["id"] == "rock" else 10)
            return 0
        amount *= .2
    return _damage(state, 1-side, target, amount)


def _effect(state, side, ult, dealt):
    p, enemy = state["players"][side], state["players"][1-side]
    h, target = _active(p), _active(enemy)
    key = h["id"]
    if not h["hp"]:
        return
    exposed = target["hp"] and not (target["guard"] or target["dodge"])
    stun = 0
    if key == "fire" and exposed:
        target["burn"] = 4
    elif key == "water":
        for ally in p["team"] if ult else (h,):
            _heal(state, side, ally, 24 if ult else 13)
    elif key in ("ice", "grass"):
        if key == "grass":
            h["grow"] = 4
        if exposed and target["id"] != "ice":
            target["slow"] = 4
        if ult:
            stun = 1.7 if key == "grass" else 1.6
    elif key == "thunder":
        stun = 2.2 if ult else .8
    elif key == "rock":
        _shield(h, 32 if ult else 16)
        if ult:
            stun = .9
    elif key == "light":
        for ally in p["team"]:
            ally["boost"] = 5
            if ult:
                _shield(ally, 14)
    elif key == "dark":
        _heal(state, side, h, (dealt + 1) // 2)
        if ult:
            _shield(h, 12)
    elif key == "wind":
        for ally in p["team"] if ult else (h,):
            ally["cd"]["dodge"] = 0
        if exposed:
            # Short steps prevent knockback from crossing a pillar.
            d = _distance(p, enemy) or 1
            steps = 10 if ult else 5
            scale = (2.4 if ult else 1.15) / (d * steps)
            dx, dz = (enemy["x"]-p["x"])*scale, (enemy["z"]-p["z"])*scale
            for _ in range(steps):
                _move(enemy, dx, dz)
        if ult:
            stun = .85
    elif key == "crystal":
        if ult:
            for ally in p["team"]:
                _shield(ally, 18)
            p["swap"] = 0
        else:
            _shield(h, min(20, 12+2*p["blocks"]))
    if stun and exposed:
        target["stun"] = stun
        _pose(enemy, "hit", stun)


def _finish(state, timeout=False):
    players = state["players"]
    hp = [sum(h["hp"] for h in p["team"]) for p in players]
    if min(hp) and not timeout:
        return False
    # Compare remaining team HP percentages exactly, without favoring tanks.
    totals = [sum(h["maxHp"] for h in p["team"]) for p in players]
    diff = hp[0]*totals[1] - hp[1]*totals[0]
    winner = 0 if diff > 0 else 1 if diff < 0 else -1
    state["result"] = dict(winner=winner, reason="timeout" if min(hp) else "ko")
    for side, p in enumerate(players):
        _pose(p, "idle" if winner == -1 else "win" if winner == side else "lose")
    return True


def _step(state, dt, intents):
    players = state["players"]
    state["time"] += dt
    timeout = state["time"] >= LIMIT - 1e-8
    if timeout:
        state["time"] = LIMIT
    for side in range(2):
        _tick(state, side, dt)
    if _finish(state):
        return
    start = [(p["x"], p["z"]) for p in players]
    for side, p in enumerate(players):
        if not _active(p)["hp"]:
            _swap(state, side, forced=True)
            intents[side] = (0, 0, None)
        _pilot(state, side, intents[side], dt, start[1-side])
    _separate(*players)
    _orbs(state, dt)
    attacks = [_attack(state, i, intents[i][2]) for i in range(2)]
    dealt = [_hit(state, i, damage) if damage else 0 for i, damage in enumerate(attacks)]
    for i, damage in enumerate(attacks):
        key = intents[i][2]
        if damage and key != "attack":
            _effect(state, i, key == "ultimate", dealt[i])
    if not _finish(state, timeout):
        for side, p in enumerate(players):
            if not _active(p)["hp"]:
                _swap(state, side, forced=True)


def advance(state, dt, inputs):
    """Advance in place. Movement persists within dt; actions fire only once."""
    if state["result"] or not isfinite(dt) or dt <= 0:
        return
    intents = [_intent(raw) for raw in inputs]
    while dt > 1e-9 and not state["result"]:
        step = min(dt, 1/30)
        _step(state, step, intents)
        dt -= step
        if dt > 1e-9:
            intents = [(x, z, None) for x, z, _ in intents]
