"""Partner-type combinations shared by expedition combat and the selection screen."""

FRACTURE = 3
SHIELD = 4
HEAL = 3
MAX_HP = 16

RULES = {
    "pairs": {"aa": "fracture", "ap": "fracture", "ag": "shield", "gg": "shield", "gp": "heal", "pp": "heal"},
    "effects": {
        "fracture": dict(name="破甲", amount=FRACTURE,
                         description=f"合击造成伤害后标记敌人。本场下一次普攻或专属技能额外造成 {FRACTURE} 点穿甲伤害。标记不可叠加，潮印和钟罩封闭时保留。"),
        "shield": dict(name="护盾", amount=SHIELD,
                       description=f"合击时，两人各获得 {SHIELD} 点护盾，当次即可抵伤。本场有效，再次发动时刷新至 {SHIELD} 点。"),
        "heal": dict(name="治疗", amount=HEAL,
                     description=f"合击时，两名伙伴各回复最多 {HEAL} 点生命，先治疗再承伤，生命上限为 {MAX_HP}。"),
    }
}


def begin_report(e, *, midway=False):
    if "comboReports" not in e:
        e["comboReports"] = []
        e["untrackedComboCasts"] = e.get("combos", 0)
    report = dict(chapter=e.get("chapter", 1), stage=e["stage"], enemy=e["enemyName"],
                  casts=0, fractureDamage=0, shieldBlocked=0, healed=0)
    if midway and e["untrackedComboCasts"]:
        report["partial"] = True
    e["comboReports"].append(report)
    return report


def current_report(e):
    reports = e.get("comboReports")
    return reports[-1] if reports else begin_report(e, midway=True)


def trigger(e, team, skill_type, damage):
    key = "".join(sorted(skill_type(p["card"]) for p in team))
    kind = RULES["pairs"][key]
    outcome = dict(kind=kind, amount=RULES["effects"][kind]["amount"])
    report = current_report(e)
    report["casts"] += 1
    e["combos"] += 1
    if kind == "fracture":
        outcome["applied"] = damage > 0
        if damage:
            e["fracture"] = True
        outcome["text"] = "已施加破甲" if damage else "敌方免伤，未施加破甲"
    elif kind == "shield":
        e["comboShields"] = [SHIELD, SHIELD]
        outcome["text"] = f"双方护盾刷新至 {SHIELD}"
    else:
        gains = [min(HEAL, MAX_HP - p["hp"]) if p["hp"] else 0 for p in team]
        for p, gain in zip(team, gains):
            p["hp"] += gain
        report["healed"] += sum(gains)
        outcome.update(gains=gains, text=f"治疗 · {team[0]['name']} +{gains[0]}，{team[1]['name']} +{gains[1]}")
    return outcome


def consume_fracture(e, exposed, base_damage):
    if not e.get("fracture") or (e["enemy"] in ("tide", "bell") and not exposed):
        return 0
    e["fracture"] = False
    extra = min(FRACTURE, max(0, e["enemyHp"] - base_damage))
    current_report(e)["fractureDamage"] += extra
    return extra


def absorb(e, target, damage):
    shields = e.get("comboShields")
    if not shields:
        return 0
    absorbed = min(shields[target], damage)
    shields[target] -= absorbed
    if absorbed:
        current_report(e)["shieldBlocked"] += absorbed
    return absorbed
