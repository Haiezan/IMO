"""Wind Tower realtime reinforcements, thunder rings and the moving charge hazard."""

HEALTH = {"spire": 64, "gate": 64, "ridge": 195, "thunder": 324}
REINFORCEMENTS = {"spire": ("回风斥候", "pokemon-18", 72), "gate": ("塔顶戍卫", "pokemon-68", 70)}


def setup(e):
    if e.get("chapter") == 2 and e["enemy"] in HEALTH:
        f = e["field"]
        f["windTower"] = True
        e["enemyHp"] = e["enemyMax"] = HEALTH[e["enemy"]]
        if e["enemy"] in REINFORCEMENTS:
            f["wave"] = 1


def intent(e):
    f = e.get("field", {})
    if not f.get("windTower"):
        return None
    if f.get("wave") == 2:
        return ("rest", "风势消散 · 侧翼显露", 0) if e["exposed"] else ("cone", "回风扇击", 4)
    if e["enemy"] == "ridge" and e["enemyHp"]*2 <= e["enemyMax"]:
        return ("rest", "雷环消散 · 弱点显露", 0) if e["exposed"] else ("ring", "雷脊震环", 5)
    if e["enemy"] == "thunder" and not e["exposed"] and e["turn"]%2:
        return ("band", "雷核蓄能 · 移动雷带", 0)
    return None


def advance_band(e, pulse):
    f = e["field"]
    if e["intent"].get("pattern") != "band":
        return
    band = f.get("band")
    if not band:
        descending = e["turn"]%4 == 1
        target = f["units"][e["intent"]["target"]]
        gap = target["x"] + (100 if descending else -100)
        band = f["band"] = dict(begin=f["impact"]-pulse+10, end=f["impact"], direction=1 if descending else -1,
                                gapX=max(90,min(810,gap)), halfGap=55, halfWidth=16, touched=[False,False])
    progress = max(0,min(1,(f["tick"]-band["begin"])/(band["end"]-band["begin"])))
    y = -20+480*progress
    band["y"] = y if band["direction"]==1 else 440-y


def band_goal(f, unit, i):
    band = f.get("band")
    if not band or band["touched"][i]:
        return None
    ahead = (unit["y"]-band["y"])*band["direction"]
    if -band["halfWidth"] <= ahead <= 105 and abs(unit["x"]-band["gapX"]) > band["halfGap"]-12:
        return [round(band["gapX"]), round(unit["y"])]
    return None


def mark_contacts(f, team):
    band = f.get("band")
    if band and f["tick"] >= band["begin"]:
        for i,u in enumerate(f["units"]):
            if team[i]["hp"] and abs(u["y"]-band["y"]) <= band["halfWidth"] and abs(u["x"]-band["gapX"]) > band["halfGap"]:
                band["touched"][i] = True
