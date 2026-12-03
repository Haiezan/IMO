"""Cooperative expedition. The room transaction owns all state."""
import json
import secrets
import time

import expedition_field
import expedition_combo
import expedition_mirror
import expedition_tower

from park_rules import require

MAX_HP = expedition_combo.MAX_HP
ENEMIES = {
    "scout": ("林间哨兵", 10, 3, "pokemon-27"),
    "camp": ("溪谷守卫", 13, 3, "pokemon-8"),
    "elite": ("赤岩精英", 19, 5, "pokemon-75"),
    "boss": ("镜甲兽", 24, 6, "pokemon-76"),
    "spire": ("风桥巡卫", 15, 4, "pokemon-17"),
    "ridge": ("雷脊猎手", 20, 5, "pokemon-26"),
    "gate": ("塔门守卫", 18, 4, "pokemon-67"),
    "thunder": ("鸣雷翼龙", 32, 8, "pokemon-6"),
    "lagoon": ("浅湾巡游者", 16, 4, "pokemon-55"),
    "reef": ("暗礁猎手", 22, 6, "pokemon-73"),
    "sluice": ("水闸守卫", 19, 5, "pokemon-62"),
    "tide": ("双印潮灵", 28, 4, "pokemon-9"),
    "gallery": ("石廊巡星兽", 18, 4, "pokemon-35"),
    "quarry": ("矿道碎星兽", 24, 6, "pokemon-28"),
    "orrery": ("星盘守卫", 22, 5, "pokemon-64"),
    "bell": ("星钟守望者", 38, 5, "pokemon-65"),
}
CHAPTERS = {
    1: dict(routes=("camp", "elite"), boss="boss"),
    2: dict(routes=("spire", "ridge"), middle="gate", boss="thunder", arrival="已抵达风雷高塔，选择登塔路线。"),
    3: dict(routes=("lagoon", "reef"), middle="sluice", boss="tide", arrival="已抵达潮汐神殿，选择渡海路线。"),
    4: dict(routes=("gallery", "quarry"), middle="orrery", boss="bell", arrival="已抵达鸣星钟楼，选择登楼路线。"),
}
BOONS = {
    "echo": ("回响护符", "成功护援额外回复 1 能量"),
    "chase": ("追击徽章", "两人击中首领弱点时追加 3 点伤害"),
    "blade": ("磨亮的剑", "每次普攻伤害 +1"),
    "ward": ("守望披风", "每次护援多抵挡 2 点"),
    "spring": ("泉水瓶", "每场战斗开始时，存活伙伴回复 3 生命"),
    "flame": ("星火石", "每次专属技能伤害 +2"),
}
TIDE_BOONS = {
    "shell": ("贝壳护腕", "守护自己时额外抵挡 2 点"),
    "lantern": ("深海灯", "攻击首领弱点时，每位命中者额外造成 1 点伤害"),
    "conch": ("回声海螺", "每场战斗开始时，两人各回 1 能量"),
}
CLOCK_BOONS = {
    "mallet": ("星纹钟槌", "双人合击额外造成 2 点团队伤害"),
    "ribbon": ("守望绸带", "成功护援时，施放护援者回复 1 点生命"),
    "pendulum": ("同心钟摆", "每场战斗开始时，队伍回复 1 格默契"),
}
BOON_POOLS = {1: BOONS, 2: BOONS, 3: {**BOONS, **TIDE_BOONS}}
BOON_DESCRIPTIONS = {**BOON_POOLS[3], **CLOCK_BOONS}
BOON_POOLS[4] = BOON_DESCRIPTIONS
SIGNALS = ("我来挡", "一起打", "留技能")
ACTIONS = ("attack", "guard", "cover", "skill", "combo", "revive")


def advance(e, screen):
    e.update(screen=screen, step=e["step"] + 1, choices=[None, None],
             locked=[False, False], signals=["", ""])


def encounter(g, enemy):
    e = g["expedition"]
    name, hp, _, card = ENEMIES[enemy]
    e.update(enemy=enemy, enemyName=name, enemyCard=card, enemyHp=hp, enemyMax=hp,
             turn=1, exposed=False, revived=False, fracture=False, comboShields=[0, 0])
    expedition_combo.begin_report(e)
    if enemy == "tide":
        e.update(sealSteps=0, sealsOpened=0)
    elif enemy == "bell":
        e.update(beat=1, bellsBroken=0)
    if "pendulum" in e["boons"]:
        e["bond"] = min(2, e["bond"] + 1)
    if "conch" in e["boons"]:
        for p in g["players"]:
            p["energy"] = min(3, p["energy"] + 1)
    if "spring" in e["boons"]:
        for p in g["players"]:
            if p["hp"]:
                p["hp"] = min(MAX_HP, p["hp"] + 3)
    advance(e, "battle")
    if g.get("combatMode")=="realtime":
        e["field"] = expedition_field.new_field(e["step"], time.time())
        expedition_mirror.setup(e)
        expedition_tower.setup(e)
    telegraph(g)


def telegraph(g):
    e = g["expedition"]
    target = (e["turn"] - 1) % 2
    if not g["players"][target]["hp"]:
        target = 1 - target
    damage = ENEMIES[e["enemy"]][2]
    special = expedition_mirror.intent(e) or expedition_tower.intent(e)
    if special:
        kind, label, damage = special
        e["intent"] = dict(label=label, damage=damage, target=target, pattern=kind)
        return
    if e["enemy"] == "bell":
        if e["exposed"]:
            label, damage = "停摆 · 星核显露", 0
        elif e["beat"] == 3:
            label, damage = "长鸣 · 星钟重击", 8
        else:
            label = f"短鸣 · 第 {e['beat']} 拍"
    elif e["enemy"] == "tide":
        label = "退潮 · 核心显露" if e["exposed"] else "换位接印" if e["sealSteps"] else "涨潮点印"
        if e["exposed"]:
            damage = 0
    elif e["enemy"] == "thunder":
        if e["exposed"]:
            label, damage = "雷核破绽", 0
        elif e["turn"] % 2:
            label, damage = "雷核蓄能", 0
        else:
            label = "落雷重击"
    elif e["exposed"]:
        label, damage = "镜甲破绽", 0
    elif e["enemy"] == "boss":
        label = "镜甲冲撞"
    else:
        label = "蓄力扑击" if e["turn"] % 3 == 0 else "点名突袭"
        damage += 2 if e["turn"] % 3 == 0 else 0
    e["intent"] = dict(label=label, damage=damage, target=target)


def start(g):
    for p in g["players"]:
        p.update(hp=MAX_HP, energy=2)
    g["expedition"] = dict(chapter=1, stamps=[], interrupts=0, step=0, stage=1, cleared=0, rounds=0, route=None, bond=0,
                           boons=[], covers=0, combos=0, breaks=0, report="先看看敌人瞄准了谁。")
    encounter(g, "scout")


def offer_boons(e, picks):
    pool = BOON_POOLS[e.get("chapter", 1)]
    available = [key for key in pool if key not in e["boons"]]
    e["offers"] = secrets.SystemRandom().sample(available, min(len(available), 3))
    e["picks"] = min(len(e["offers"]), picks)
    advance(e, "reward")


def keepsakes(db, owner, grade=None):
    cards = []
    for source,raw in db.execute("SELECT grade,card FROM expedition_keepsakes WHERE owner=? ORDER BY grade",(owner,)):
        if grade is None or grade==source:
            saved = json.loads(raw)
            # The first release stored its single chapter card directly.
            cards.extend(saved if isinstance(saved,list) else [saved])
    return cards


def settle(g, reason):
    chapters = len(g["expedition"].get("stamps", []))
    g.update(phase="done", result=f"{reason}本次远征已通关 {chapters} 章。")


def save_boss_history(db, g, roster, ended=None):
    e = g.get("expedition")
    if not e or g["phase"] != "done":
        return
    boss_chapters = {ENEMIES[rules["boss"]][0]: chapter for chapter, rules in CHAPTERS.items()}
    reports = {b.get("chapter", boss_chapters.get(b["enemy"])): b for b in e.get("comboReports", [])
               if b.get("stage") == 3 or ("stage" not in b and b["enemy"] in boss_chapters)}
    stamps = {s.get("chapter", 1): s for s in e.get("stamps", [])}
    team = []
    for p in g["players"]:
        entry = roster.get(p["card"])
        skill = entry[0] if entry else p["card"]
        profile = entry[2] if entry and len(entry) > 2 else {}
        team.append(dict(card=p["card"], skill=skill, profile={"link": profile.get("link", skill)}))
    for chapter, rules in CHAPTERS.items():
        enemy = rules["boss"]
        name = ENEMIES[enemy][0]
        battle = reports.get(chapter)
        current = e.get("chapter", 1) == chapter and e["stage"] == 3 and e["enemy"] == enemy
        won = chapter in stamps or (current and e["cleared"] == 3)
        if not (won or current or battle):
            continue
        if battle is None:
            # Older chapter stamps count every encounter. Only a zero proves the boss count.
            known_zero = stamps.get(chapter, {}).get("combos") == 0 or e.get("combos") == 0
            battle = dict(enemy=name, casts=0, fractureDamage=0, shieldBlocked=0, healed=0, partial=not known_zero)
        outcome = "通关" if won else "战败" if all(p["hp"] == 0 for p in g["players"]) else "收队"
        record = dict(battle=battle, team=team, outcome=outcome, solo=bool(g.get("solo")))
        dodges = stamps.get(chapter, {}).get("dodges") or (e.get("chapterDodges") if current else None)
        if dodges:
            record["dodges"] = dodges
        snapshot = json.dumps(record, ensure_ascii=False)
        for p in g["players"]:
            if p["owner"] is not None:
                db.execute("""INSERT INTO expedition_boss_history(owner,grade,chapter,room,ended,snapshot)
                              VALUES(?,?,?,?,?,?) ON CONFLICT(owner,grade,chapter,room) DO NOTHING""",
                           (p["owner"], p["grade"], chapter, g["id"], ended, snapshot))


def initialize_boss_history(db, roster):
    # Schema and backfill commit together, including records from superseded room memberships.
    with db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='expedition_boss_history'").fetchone():
            return
        db.execute("""CREATE TABLE expedition_boss_history(
            id INTEGER PRIMARY KEY, owner TEXT NOT NULL, grade INTEGER NOT NULL, chapter INTEGER NOT NULL,
            room TEXT NOT NULL, ended INTEGER, snapshot TEXT NOT NULL, UNIQUE(owner,grade,chapter,room))""")
        db.execute("CREATE INDEX expedition_history_page ON expedition_boss_history(owner,grade,chapter,id DESC)")
        for (state,) in db.execute("""SELECT state FROM games WHERE json_extract(state,'$.kind')='expedition'
                                      AND json_extract(state,'$.phase')='done' ORDER BY rowid"""):
            save_boss_history(db, json.loads(state), roster())


def boss_history_page(db, owner, grade, chapter, before=None):
    require(type(chapter) is int and chapter in CHAPTERS, "请选择有效章节。")
    require(before is None or (type(before) is int and 0 < before < 2**63), "无效的战报页码。")
    rows = db.execute("""SELECT id,room,ended,snapshot FROM expedition_boss_history
                         WHERE owner=? AND chapter=? AND id<=? ORDER BY id DESC LIMIT 11""",
                      (owner, chapter, before-1 if before is not None else 2**63-1)).fetchall()
    return dict(reports=[dict(room=room, ended=ended, **json.loads(snapshot)) for _, room, ended, snapshot in rows[:10]],
                nextCursor=rows[9][0] if len(rows)>10 else None)


def victory(db, g):
    e = g["expedition"]
    tower = e.get("field", {}).get("windTower")
    if tower:
        reinforced = expedition_mirror.next_wave(e, expedition_field.PULSE, expedition_tower.REINFORCEMENTS,
                                                  (780,350), "从塔侧风道切入，留意回风扇击。")
    else:
        reinforced = expedition_mirror.next_wave(e, expedition_field.PULSE)
    if reinforced:
        e["field"].pop("shape", None)
        e["field"].pop("dodgeOpportunity", None)
        telegraph(g)
        return
    e["cleared"] = e["stage"]
    if e["stage"] < 3:
        offer_boons(e, 2 if e["enemy"] in ("elite", "ridge", "reef", "quarry") else 1)
        return
    chapter = e.get("chapter", 1)
    stamps = e.setdefault("stamps", [])
    card = dict(room=g["id"], chapter=chapter, route=e["route"], interrupts=e.get("interrupts", 0),
                team=[dict(card=p["card"], name=p["name"]) for p in g["players"]])
    if g.get("combatMode")=="realtime":
        card["realtime"] = True
        if e.get("chapterDodges"):
            card["dodges"] = list(e["chapterDodges"])
    if chapter == 3:
        card["sealsOpened"] = e["sealsOpened"]
    elif chapter == 4:
        card["bellsBroken"] = e["bellsBroken"]
    for stat in ("rounds", "covers", "combos", "breaks"):
        card[stat] = e[stat] - sum(previous[stat] for previous in stamps)
    stamps.append(card)
    for p in g["players"]:
        if p["owner"] is None:
            continue
        if not any(saved.get("chapter",1)==chapter for saved in keepsakes(db,p["owner"])):
            album = keepsakes(db,p["owner"],p["grade"])
            db.execute("INSERT OR REPLACE INTO expedition_keepsakes VALUES(?,?,?)",
                       (p["owner"], p["grade"], json.dumps([*album, card])))
    if chapter + 1 in CHAPTERS:
        advance(e, "checkpoint")
    else:
        settle(g, e["enemyName"] + "已被击败！")


def take_hit(e, team, i, damage, protection):
    received = max(0, damage - protection)
    absorbed = expedition_combo.absorb(e, i, received)
    received = min(team[i]["hp"], received - absorbed)
    team[i]["hp"] -= received
    return received, absorbed


def resolve(db, g, skill_type, *, field=None, incoming=None):
    e, team = g["expedition"], g["players"]
    target = e["intent"]["target"]
    enemy_damage = e["intent"]["damage"] if incoming is None else incoming
    hits, shields = [0, 0], [0, 0]
    if field:
        shields[target] = field["barrier"]
    moves = e["choices"]
    was_exposed = e["exposed"]
    boons = e["boons"]
    notes = []
    combo = moves == ["combo", "combo"]
    for i, move in enumerate(moves):
        p = team[i]
        if move in ("attack", "combo") and (not field or combo):
            hits[i] = 5 if combo else 3 + int("blade" in boons)
        elif move == "skill" and not field:
            kind = skill_type(p["card"])
            p["energy"] -= 2
            hits[i] = {"a": 6, "g": 3, "p": 5 if i == target or e["exposed"] else 4}[kind] + 2 * ("flame" in boons)
            if kind == "g":
                shields[target] += 3
        elif move in ("guard", "cover"):
            guarded = i if move == "guard" else 1-i
            shields[guarded] += 4 + 2 * ("shell" in boons) if move == "guard" else 5 + 2 * ("ward" in boons)
            p["energy"] = min(3, p["energy"] + 1)
        elif move == "revive":
            team[1-i]["hp"] = 6
            e["revived"] = True
            notes.append(p["name"] + "扶起了伙伴")
    if combo:
        e["bond"] = 0
        notes.append("双人合击")
    covered = moves[1-target] == "cover" and enemy_damage > 0
    if covered:
        e["covers"] += 1
        ally = team[1-target]
        notes.append(team[1-target]["name"] + "护住了" + team[target]["name"])
        if "echo" in boons:
            ally["energy"] = min(3, ally["energy"] + 1)
        if "ribbon" in boons:
            ally["hp"] = min(MAX_HP, ally["hp"] + 1)
    damage = sum(hits) + (2 if combo and "mallet" in boons else 0)
    pattern = e["intent"].get("pattern")
    shape = field.get("shape") if field else None
    other = 1-target
    other_hit = bool(shape and team[other]["hp"] and expedition_field.in_strike_zone(e, other))
    missed = not enemy_damage and not other_hit
    if shape and field.get("dodgeOpportunity") and missed and all(p["hp"] for p in team):
        dodges = e.setdefault("chapterDodges", [])
        move_name = expedition_field.DODGE_NAMES[shape["kind"]]
        if move_name not in dodges:
            dodges.append(move_name)
            notes.append("协同闪避 · " + move_name)
    elif field and e["intent"]["damage"] and missed:
        notes.append(team[target]["name"] + "已避开攻击")
    contact = field["strikes"] if field and not combo else hits
    weak_hit = e["exposed"] and all(contact)
    if e["exposed"] and (not field or combo):
        damage += sum(hit > 0 for hit in hits) * (1 + ("lantern" in boons)) + 3 * (weak_hit and "chase" in boons)
    if e["enemy"] == "boss":
        if not e["exposed"]:
            damage = min(damage, 2)
        e["exposed"] = covered
        if pattern == "outward":
            field["returnPath"] = [shape["end"], shape["start"]]
            e["exposed"] = False
        elif pattern == "return":
            field.pop("returnPath", None)
            e["exposed"] = covered or missed
        if e["exposed"]:
            e["breaks"] += 1
            notes.append("镜甲裂开，下回合可攻击弱点")
    elif pattern in ("cone", "charge", "ring", "rest"):
        e["exposed"] = pattern != "rest" and missed
        if e["exposed"]:
            notes.append("雷环落空，猎手露出破绽" if pattern == "ring" else "对手扑空，侧翼露出破绽")
    elif e["enemy"] == "thunder":
        e["exposed"] = bool(e["turn"] % 2 and all(contact) and ("skill" in moves or combo or (field and "skill" in contact)))
        if e["exposed"]:
            e["interrupts"] += 1
            notes.append("双人击穿雷核，落雷被打断！下回合攻击弱点")
        elif e["turn"] % 2:
            notes.append("雷核已充满，下回合将释放落雷重击")
    elif e["enemy"] == "tide":
        if e["exposed"]:
            e["exposed"] = False
        else:
            damage = 0
            if moves[target] == "guard" and moves[1-target] in ("attack", "skill"):
                e["sealSteps"] += 1
                if e["sealSteps"] == 2:
                    e.update(exposed=True, sealSteps=0, sealsOpened=e["sealsOpened"] + 1)
                    notes.append("接印成功，双印已解！下回合攻击潮核")
                else:
                    notes.append("第一道潮印亮起，下回合交换攻守")
            else:
                e["sealSteps"] = 0
                notes.append("潮印闭合。下一轮由被点名者守护自己，队友普攻或使用专属技能")
    elif e["enemy"] == "bell":
        if e["exposed"]:
            e["exposed"] = False
        else:
            long_note = e["beat"] == 3
            e["beat"] = 1 if long_note else e["beat"] + 1
            if long_note and combo:
                enemy_damage = 0
                e["exposed"] = True
                e["bellsBroken"] += 1
                notes.append("合击震停星钟，重击已取消！下一回合星核显露")
            else:
                damage = 0
                notes.append("长鸣落下，星钟重新起拍" if long_note else "钟罩吸收了攻击，保留默契等待长鸣")
    if covered or weak_hit:
        e["bond"] = min(2, e["bond"] + 1)
    if not field and not combo and any(move in ("attack", "skill") for move in moves):
        bonus = expedition_combo.consume_fracture(e, was_exposed, damage)
        if bonus:
            damage += bonus
            notes.append(f"破甲追击 +{bonus}")
    effect = expedition_combo.trigger(e, team, skill_type, damage) if combo else None
    if effect:
        notes.append(effect["text"])
    e["enemyHp"] = max(0, e["enemyHp"] - damage)
    if pattern == "band" and field and field.get("band"):
        for i,marked in enumerate(field["band"]["touched"]):
            if marked and team[i]["hp"]:
                hit, blocked = take_hit(e, team, i, 2, shields[i])
                expedition_field.event(field, "impact", 2, i, hit, absorbed=blocked, label="雷带放电", hazard=True)
                notes.append(f"{team[i]['name']}的雷印放电，受到 {hit} 点伤害")
    if other_hit:
        hit, blocked = take_hit(e, team, other, e["intent"]["damage"], shields[other])
        expedition_field.event(field, "impact", 2, other, hit, absorbed=blocked, label=e["intent"]["label"])
        notes.append(f"{team[other]['name']}也在攻击范围内，受到 {hit} 点伤害")
    received, absorbed = take_hit(e, team, target, enemy_damage, shields[target])
    if absorbed:
        notes.append(f"合击护盾抵消 {absorbed} 点伤害")
    e["rounds"] += 1
    reported = damage + (field["dealt"] if field else 0)
    if pattern == "band":
        notes.append(f"队伍造成 {reported} 点伤害")
    else:
        notes.append(f"队伍造成 {reported} 点伤害，{team[target]['name']}受到 {received} 点伤害")
    e["report"] = "。".join(notes) + "。"
    if not any(p["hp"] for p in team):
        settle(g, "伙伴们已倒下。")
    elif not e["enemyHp"]:
        victory(db, g)
    else:
        e["turn"] += 1
        advance(e, "battle")
        telegraph(g)
    return received, absorbed, effect


def play(db, g, i, d, skill_type):
    e, team = g["expedition"], g["players"]
    if e["screen"]=="battle" and "field" in e:
        if d.get("action") == "plan":
            field = e["field"]
            require(g.get("solo") and d.get("battle") == field["battle"] and type(d.get("value")) is bool,
                    "只有当前单人战场可以切换战术暂停。")
            if d["value"] and not field.get("planning"):
                field["planRemainder"] = max(0, min(0.1, time.time() - field["clock"]))
            elif not d["value"]:
                field.pop("planRemainder", None)
            field["planning"] = field["paused"] = d["value"]
            return
        if d.get("action")=="signal":
            require(d.get("battle")==e["field"]["battle"] and d.get("value") in SIGNALS,"请选择当前战场的队伍提示。")
            e["signals"][i]=d["value"]
            return
        expedition_field.order(g,i,d)
        return
    require(d.get("step") == e["step"], "队伍已进入下一步，请按当前提示操作。")
    action, value = d.get("action"), d.get("value")
    chapter = e.get("chapter", 1)
    if e["screen"] == "checkpoint":
        require(action == "vote" and value in ("continue", "return"), "请选择继续或收队。")
        if value == "return":
            settle(g, team[i]["name"] + "选择收队。")
        else:
            e["choices"][i] = "continue"
            if g.get("solo") or e["choices"] == ["continue", "continue"]:
                e.update(chapter=chapter + 1, stage=1, cleared=0, route=None,
                         report=CHAPTERS[chapter + 1]["arrival"])
                e.pop("chapterDodges", None)
                if chapter == 1:
                    e["interrupts"] = 0
                advance(e, "route")
        return
    if e["screen"] == "battle":
        if action == "signal":
            require(value in SIGNALS, "请选择队伍提示。")
            e["signals"][i] = value
            return
        require(action in ("choose", "lock") and team[i]["hp"] and not e["locked"][i],
                "请等待队友行动。")
        require(value in ACTIONS, "请选择战斗行动。")
        require(value != "skill" or team[i]["energy"] >= 2, "专属技能需要 2 能量。")
        require(value != "combo" or (e["bond"] == 2 and team[1-i]["hp"]), "合击需要两格默契和两位在场伙伴。")
        require(value != "revive" or (not team[1-i]["hp"] and not e["revived"]), "本场无法再次扶起伙伴。")
        if action == "lock":
            require(e["choices"][i] == value, "请先选择要锁定的行动。")
            e["locked"][i] = True
        e["choices"][i] = value
        if all(e["locked"][j] or not p["hp"] for j, p in enumerate(team)):
            resolve(db, g, skill_type)
        return
    routes = CHAPTERS[chapter]["routes"]
    options = routes if e["screen"] == "route" else e["offers"]
    require(action in ("choose", "confirm") and value in options, "请选择当前可用的选项。")
    if action == "choose":
        e["choices"][i] = value
        return
    require(i == 0 and e["choices"][0] == value, "由队长确认已标记的选择。")
    if e["screen"] == "route":
        e.update(route=value, stage=2 if chapter == 1 else 1)
        if value == "camp":
            for p in team:
                p["hp"] = min(MAX_HP, p["hp"] + 5)
        elif value == "spire":
            for p in team:
                p["energy"] = min(3, p["energy"] + 1)
        elif value == "lagoon":
            patient = min(team, key=lambda p: p["hp"])
            patient["hp"] = min(MAX_HP, patient["hp"] + 6)
        elif value == "gallery":
            e["bond"] = min(2, e["bond"] + 1)
        encounter(g, value)
        return
    e["boons"].append(value)
    e["offers"].remove(value)
    e["picks"] -= 1
    if e["picks"]:
        advance(e, "reward")
    elif chapter > 1 and e["stage"] == 1:
        e["stage"] = 2
        encounter(g, CHAPTERS[chapter]["middle"])
    elif e["stage"] == 1:
        advance(e, "route")
    else:
        e["stage"] = 3
        encounter(g, CHAPTERS[chapter]["boss"])
