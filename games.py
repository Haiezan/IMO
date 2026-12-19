"""Persistent family game rooms. All commands run inside one SQLite transaction."""
import json
import secrets
import time
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
import expedition
import paper_flight
import skyline
import expedition_field
import expedition_combo
import duel_strategy
import game_time
import speed_chase
import metro
import extreme_skiing
import flag_race
import chase_match
import park_puzzles
import partner_game
import partner_live
from park_puzzles import PAIR_COUNTS, maze_board
from park_rules import Rule, require

ASSETS = Path(__file__).parent / "dist/client"
PRICE = {"pairs": 3, "maze": 5, "ai": 3, "friend": 3, "lesson": 0, "challenge": 3, "expedition": 3}
ROOM_KINDS = ("friend", "expedition")
DUEL_RULES={"maxHp":16,"maxRounds":8}
DUEL_FORMATS={"standard":DUEL_RULES,"endurance":{"maxHp":24,"maxRounds":12}}
LEGACY_DUEL_RULES={"maxHp":12,"maxRounds":6}
BEIJING = timezone(timedelta(hours=8))
FREE_DAY = date(2026, 11, 26)


def game_prices(now=None):
    day = (now or datetime.now(BEIJING)).astimezone(BEIJING).date()
    return dict.fromkeys(PRICE, 0) if day == FREE_DAY else dict(PRICE)


SCHEMA = extreme_skiing.SCHEMA + metro.SCHEMA + partner_game.SCHEMA + partner_live.SCHEMA + skyline.SCHEMA + paper_flight.SCHEMA + game_time.SCHEMA + park_puzzles.SCHEMA + speed_chase.SCHEMA + chase_match.SCHEMA + """
CREATE TABLE IF NOT EXISTS park_settings(id INTEGER PRIMARY KEY CHECK(id=1), entertainment INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS game_members(owner TEXT, grade INTEGER, game TEXT,
 PRIMARY KEY(owner,grade));
CREATE TABLE IF NOT EXISTS game_bests(owner TEXT, grade INTEGER, turns INTEGER, PRIMARY KEY(owner,grade));
CREATE TABLE IF NOT EXISTS pair_records(owner TEXT,grade INTEGER,level TEXT,turns INTEGER,PRIMARY KEY(owner,grade,level));
CREATE TABLE IF NOT EXISTS duel_badges(owner TEXT,grade INTEGER,badge TEXT,PRIMARY KEY(owner,grade,badge));
CREATE TABLE IF NOT EXISTS expedition_keepsakes(owner TEXT,grade INTEGER,card TEXT,PRIMARY KEY(owner,grade));
CREATE TABLE IF NOT EXISTS game_requests(owner TEXT, token TEXT, game TEXT,
 PRIMARY KEY(owner,token));
"""


@lru_cache(maxsize=1)
def roster():
    cards = json.loads((ASSETS / "stickers/catalog.json").read_text("utf8"))
    skills = json.loads((ASSETS / "duel-skills.json").read_text("utf8"))
    return {c["id"]: skills[c["name"]] for c in cards}


def entertainment_enabled(db):
    row = db.execute("SELECT entertainment FROM park_settings WHERE id=1").fetchone()
    return bool(row and row[0])


def spent(db, owner, grade):
    return db.execute("SELECT coalesce(sum(CAST(value AS INTEGER)),0) FROM progress WHERE owner=? AND name LIKE ?",
                      (owner, f"gamecost:{grade}:%")).fetchone()[0]


def revival_spent(db, owner, grade):
    return db.execute("SELECT coalesce(sum(CAST(value AS INTEGER)),0) FROM progress WHERE owner=? AND name LIKE ?",
                      (owner, f"flightrevive:{grade}:%")).fetchone()[0]


def sticker_spent(db, owner, grade):
    base, extra = db.execute("""
        SELECT count(CASE WHEN name LIKE ? THEN 1 END)*10,
               coalesce(sum(CASE WHEN name LIKE ? THEN json_extract(value,'$.extra') END),0)
        FROM progress WHERE owner=? AND (name LIKE ? OR name LIKE ?)""",
        (f"draw:{grade}:%", f"drawbatch:{grade}:%", owner, f"draw:{grade}:%", f"drawbatch:{grade}:%")).fetchone()
    return base + extra


def revive_flight(db, uid, grade, token, wallet, *, legacy_retry=False):
    require(isinstance(token, str) and 1 <= len(token) <= 80, "请重新选择复活。")
    receipt = f"flightrevive:{grade}:{token}"
    paid = db.execute("SELECT 1 FROM progress WHERE owner=? AND name=?",(uid,receipt)).fetchone()
    if not paid and legacy_retry:
        paid = db.execute("""SELECT 1 FROM progress WHERE owner=? AND name GLOB 'flightrevive:[1-8]:*'
                             AND substr(name,length('flightrevive:1:')+1)=? LIMIT 1""",(uid,token)).fetchone()
    funds = wallet(db,uid)
    used = revival_spent(db,uid,grade)
    balance = funds["stars"]
    if not paid and balance >= 1:
        game_time.allow_next(db, uid)
        require(eligibility(db, uid, grade, wallet)[0], "请先完成今天的每日练习。")
        db.execute("INSERT INTO progress VALUES(?,?,?,?)", (uid, receipt, str(time.time_ns()), "1"))
        used += 1
        balance -= 1
        paid = True
    return dict(paid=bool(paid), stars=max(0, balance), revivalSpent=used)


def eligibility(db, owner, grade, wallet):
    balance = wallet(db,owner)["points"]
    if entertainment_enabled(db):
        return True, balance
    import growth_math
    from homework import today
    host_day = today()
    if growth_math.active(db,owner,host_day):
        approved = db.execute("""SELECT 1 FROM family_checkins c JOIN family_tasks t ON t.id=c.task
            WHERE t.owner=? AND t.category IN ('chore','habit') AND t.growthPolicy='B1'
            AND t.settlementSource='household' AND c.status='approved' AND c.day=? LIMIT 1""",
            (owner,host_day)).fetchone()
        goal = db.execute("""SELECT 1 FROM growth_trial_claims WHERE owner=? AND kind='learn'
            AND budget_day=? AND ledger IS NOT NULL LIMIT 1""",(owner,host_day)).fetchone()
        if approved or goal:
            return True, balance
    day = date.today().isoformat()
    target = db.execute("SELECT value FROM progress WHERE owner=? AND name=?", (owner, f"target:{grade}")).fetchone()
    count = db.execute("""SELECT count(DISTINCT json_extract(value,'$.id')) FROM progress
        WHERE owner=? AND name LIKE 'attempt:%' AND json_extract(value,'$.key')=?
        AND json_extract(value,'$.day')=? AND json_extract(value,'$.grade')=?""",
        (owner, f"daily-{grade}-{day}", day, grade)).fetchone()[0]
    return count >= (int(target[0]) if target else 5), balance


def fighter(g, owner, name, grade, card, reserve=None):
    return dict(owner=owner, name=name, grade=grade, card=card, reserve=reserve, hp=g.get("rules",LEGACY_DUEL_RULES)["maxHp"], energy=2, ready=False, seen=time.time())


def owns_card(db, owner, grade, card):
    return isinstance(card,str) and card in roster() and db.execute(
        "SELECT 1 FROM progress WHERE owner=? AND name GLOB 'draw:[1-8]:*' AND value=? LIMIT 1",
        (owner,json.dumps(card))).fetchone() is not None


def check_player(db, p, kind, wallet, fee, loan=False):
    game_time.allow_next(db, p["owner"])
    unlocked, balance = eligibility(db,p["owner"],p["grade"],wallet)
    require(unlocked, "请先完成本年级今天的每日练习。")
    require(fee == 0 or balance >= fee, "当前积分不足。")
    if kind not in ("pairs","lesson"):
        reserve=p.get("reserve")
        if reserve is not None:
            require(kind in ("ai","friend","challenge") and isinstance(reserve,str) and reserve!=p["card"],"请选择另一名已收藏伙伴接力。")
        for card in [p["card"]]+([reserve] if reserve is not None else []):
            require((card == "pokemon-25" and (loan or entertainment_enabled(db))) or
                    owns_card(db,p["owner"],p["grade"],card), "请使用账号已收藏的角色。")


def charge(db, g, wallet, fee):
    for p in g["players"]:
        if p["owner"]:
            check_player(db,p,g["kind"],wallet,fee,g.get("starterLoan",False))
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",(p["owner"],
                f"gamecost:{p['grade']}:{g['id']}",str(time.time_ns()),str(fee)))
            game_time.visit(db, p["owner"], p["grade"], g["kind"] if g["kind"] in ("pairs","maze","expedition") else "duel")
    g["phase"] = "play"


def finish(db, g, message, refund=False):
    g.update(phase="done", result=message)
    if refund:
        for p in g["players"]:
            db.execute("DELETE FROM progress WHERE owner=? AND name=?", (p["owner"], f"gamecost:{p['grade']}:{g['id']}"))


# The same date gives all students the same opponent and move cycle.
CHALLENGES = (
    ("疾攻试炼", ("attack","attack","skill"), "对手连续进攻后尝试专属技能。"),
    ("坚盾试炼", ("guard","guard","skill"), "对手连续守护后尝试专属技能。"),
    ("变招试炼", ("skill","guard","attack"), "对手按技能、守护、进攻的顺序出招。"),
)
TACTIC_BASE = {"pierce":"attack", "focus":"guard"}
LESSON_OPENING = ("attack", "guard", "skill")


def daily_challenge(day):
    index = day.toordinal()
    title, _, hint = CHALLENGES[index % len(CHALLENGES)]
    cards = sorted(roster())
    card = cards[index % len(cards)]
    if roster()[card][1] == "p":
        hint += "预测技能会猜你上一回合的招式，首回合猜进攻。"
    return dict(day=day.isoformat(),card=card,style=index % len(CHALLENGES),
                title=title,hint=hint)


SECOND_SKILL={"a":"feint","g":"bastion","p":"disrupt"}


ROLE_SECOND={"攻击型":"feint","防御型":"bastion","均衡型":"disrupt","辅助型":"heal"}
ULTIMATES={"攻击型":"finisher","防御型":"fortress","均衡型":"balance","辅助型":"restore"}
EXTRA_MOVES=set(ROLE_SECOND.values())|set(ULTIMATES.values())


@lru_cache(maxsize=1)
def character_profiles():
    tiers=("N","R","SR","SSR","UR")
    return {c["id"]:(tiers.index(c["tier"])+1,c["role"]) for c in
            json.loads((ASSETS/"stickers/catalog.json").read_text("utf8"))}


def has_rank(g,p,minimum):
    return not g.get("rankedSkills") or character_profiles()[p["card"]][0]>=minimum


def secondary_move(g,p):
    if g.get("rankedSkills"):
        return ROLE_SECOND[character_profiles()[p["card"]][1]]
    return SECOND_SKILL[roster()[p["card"]][1]]


def can_overcast(g,p):
    return g.get("expandedSkills") and has_rank(g,p,5) and not p.get("overcastUsed") and p["energy"]<2


def sparring_options(g, player, guess):
    moves = [["attack", guess], ["guard", guess]]
    if player["energy"] >= 2 or can_overcast(g, player):
        moves.append(["skill", guess])
    if g.get("expandedSkills") and has_rank(g, player, 2) and player.get("secondUsed", 0) < 2:
        moves.append(["skill", guess, secondary_move(g, player)])
    if g.get("rankedSkills") and has_rank(g, player, 4) and player["energy"] >= 2 and not player.get("ultimateUsed"):
        moves.append(["skill", guess, ULTIMATES[character_profiles()[player["card"]][1]]])
    if not player.get("tacticUsed"):
        moves.extend([[action, guess, tactic] for tactic, action in TACTIC_BASE.items()])
    return moves


def ai_move(g):
    bot = g["players"][1]
    history = g["history"]
    if g["kind"]=="challenge":
        cycle = CHALLENGES[g["challenge"]["style"]][1]
        action = cycle[len(history) % len(cycle)]
        if action=="skill" and bot["energy"]<2:
            action="guard"
        return [action, history[-1][0] if history else "attack"]
    if g.get("lessonOpening") and len(history) < len(LESSON_OPENING):
        return [LESSON_OPENING[len(history)], "attack"]
    if bot.get("reserve") and not bot.get("relayed") and len(history)>=2 and bot["energy"]<2:
        return ["guard","attack","relay"]
    if g["level"] == "hard" and g.get("duelVersion",1) >= 2:
        likely = []
        for index in (0, 1):
            weights = duel_strategy.action_weights(history, index)
            likely.append(secrets.choice([a for a, weight in weights.items() if weight == max(weights.values())]))
        options = sparring_options(g, bot, likely[0])
        responses = sparring_options(g, g["players"][0], likely[1])
        return duel_strategy.choose(g, responses, options, apply_duel_round, secrets.choice)
    # Legacy hard rooms finish with the sparring policy active when their ticket was paid.
    guess = secrets.choice(history)[0] if history and g["level"]=="hard" else secrets.choice(["attack","guard","skill"])
    action = secrets.choice(["attack","guard"] + (["skill"] if bot["energy"] >= 2 else []))
    if history and g["level"]=="hard":
        if guess=="attack" and bot["energy"]<2:
            action="guard"
        elif guess=="guard" and bot["energy"]>=2:
            action="skill"
    if g.get("expandedSkills") and history:
        if g.get("rankedSkills") and has_rank(g,bot,4) and not bot.get("ultimateUsed") and bot["energy"]>=2 and secrets.randbelow(4)==0:
            return ["skill",guess,ULTIMATES[character_profiles()[bot["card"]][1]]]
        if has_rank(g,bot,2) and bot.get("secondUsed",0)<2 and secrets.randbelow(4)==0:
            return ["skill",guess,secondary_move(g,bot)]
        if can_overcast(g,bot) and action=="attack" and secrets.randbelow(2)==0:
            return ["skill",guess]
    return [action,guess]


def apply_duel_round(g, players, moves):
    """Resolve a simultaneous exchange on the supplied fighters without storing a turn."""
    terrain=g.get("terrain",{}).get(str(len(g["history"])+1))
    hits, shields, counters = [], [], []
    details = [{}, {}]
    for i,p in enumerate(players):
        action, guess = moves[i][:2]
        tactic = moves[i][2] if len(moves[i])>2 else None
        second=tactic in ROLE_SECOND.values()
        ultimate=tactic in ULTIMATES.values()
        primary=action=="skill" and not second and not ultimate
        skill = roster()[p["card"]][1] if primary else ""
        if skill == "p":
            details[i]["prediction"] = guess == moves[1-i][0]
        hits.append(3 if action == "attack" else 4 if skill == "a" else
                    (5 if guess == moves[1-i][0] else 1) if skill == "p" else 0)
        if tactic=="pierce":
            hits[-1]=2
        if second:
            hits[-1]={"feint":5 if moves[1-i][0]=="guard" else 2,"bastion":0,"disrupt":2,"heal":0}[tactic]
            p["secondUsed"]=p.get("secondUsed",0)+1
        shields.append(4 if tactic=="bastion" else 1 if tactic in ("focus","relay") else 2 if action == "guard" else 3 if skill == "g" else 0)
        if ultimate:
            hits[-1],shields[-1]={"finisher":(6,0),"fortress":(2,5),"balance":(4,2),"restore":(0,0)}[tactic]
            p["ultimateUsed"]=True
        if tactic in ("heal","restore"):
            p["hp"]=min(g.get("rules",LEGACY_DUEL_RULES)["maxHp"],p["hp"]+(3 if tactic=="heal" else 5))
        if terrain=="ember" and action=="attack" and not tactic:
            hits[-1]+=1
        if terrain=="stone" and shields[-1]:
            shields[-1]+=1
        counters.append(skill == "g")
        cost=2 if primary or ultimate else 0
        if primary and can_overcast(g,p):
            p["overcastUsed"]=True
            cost=0
        p["energy"] = min(3,p["energy"] + (action == "guard" and tactic!="relay") + (tactic=="focus") + (terrain=="spring" and action=="skill") + (tactic=="restore") - cost)
        if tactic=="relay":
            p["card"],p["reserve"]=p["reserve"],p["card"]
            p["relayed"]=True
        if tactic in TACTIC_BASE:
            p["tacticUsed"]=True
    damage = [0, 0]
    for i in range(2):
        incoming=moves[1-i]
        piercing=len(incoming)>2 and incoming[2]=="pierce"
        blocked = 0 if piercing else min(hits[1-i], shields[i])
        landed = hits[1-i] - blocked
        if blocked:
            details[i]["blocked"] = blocked
        if piercing and shields[i]:
            details[1-i]["pierced"] = min(hits[1-i], shields[i])
        # Preserve the old piercing/counter interaction until an existing room ends.
        if counters[i] and (blocked or (g.get("duelVersion",1) < 2 and hits[1-i])):
            damage[1-i] += 2
            details[i]["counter"] = 2
        if landed and len(incoming)>2 and incoming[2]=="disrupt":
            players[i]["energy"]=max(0,players[i]["energy"]-1)
        damage[i] += landed
    for p,d in zip(players,damage):
        p["hp"] = max(0,p["hp"]-d)
        if (g.get("rankedSkills") and has_rank(g,p,3) and not p.get("passiveUsed")
                and 0<p["hp"]<=g.get("rules",LEGACY_DUEL_RULES)["maxHp"]//2 and p["energy"]<3):
            p["energy"]+=1
            p["passiveUsed"]=True
    return damage, details


def award_duel_badges(db, g):
    details = g["turnDetails"]
    for i, player in enumerate(g["players"]):
        if not player.get("owner"):
            continue
        earned = set()
        reads = 0
        for r, turn in enumerate(g["history"]):
            own = details.get(str(r), [{}, {}])[i]
            reads += own.get("prediction", False)
            if own.get("pierced"):
                earned.add("pierce")
            if (own.get("blocked", 0) >= 2 and r+1 < len(g["history"])
                    and g["history"][r+1][2+1-i] >= 3 and g["history"][r+1][i] in ("attack", "skill")):
                earned.add("riposte")
        if reads >= 2:
            earned.add("reader")
        for badge in sorted(earned):
            inserted = db.execute("""INSERT OR IGNORE INTO duel_badges SELECT ?,?,?
                WHERE NOT EXISTS(SELECT 1 FROM duel_badges WHERE owner=? AND badge=?)""",
                (player["owner"],player["grade"],badge,player["owner"],badge))
            if inserted.rowcount:
                player.setdefault("newBadges", []).append(badge)


def prior_duel_best(db, g, player):
    # Existing victory receipts point at their original room. Match the rule set
    # without copying, deleting or reclassifying historical scores.
    return db.execute("""
        SELECT min(f.score) FROM park_finishes f JOIN games r ON r.id=f.run
        WHERE f.owner=? AND f.grade=? AND f.app='duel'
          AND json_extract(r.state,'$.kind')=?
          AND coalesce(json_extract(r.state,'$.duelVersion'),1)=?
          AND coalesce(json_extract(r.state,'$.rules.maxRounds'),6)=?
          AND coalesce(json_extract(r.state,'$.equalRanks'),0)=?
          AND (json_type(r.state,'$.terrain') IS NOT NULL)=?
          AND (? != 'ai' OR json_extract(r.state,'$.level')=?)
          AND (? != 'challenge' OR json_extract(r.state,'$.challenge.day')=?)
        """, (player["owner"], player["grade"], g["kind"], g.get("duelVersion",1),
              g.get("rules", LEGACY_DUEL_RULES)["maxRounds"], bool(g.get("equalRanks")), bool(g.get("terrain")),
              g["kind"], g["level"], g["kind"], g.get("challenge",{}).get("day"))).fetchone()[0]


def resolve(db,g):
    players, moves = g["players"], g["moves"]
    damage, details = apply_duel_round(g, players, moves)
    turn = str(len(g["history"]))
    g.setdefault("turnDetails", {})[turn] = details
    for i, move in enumerate(moves):
        if len(move) > 2 and move[2]:
            g.setdefault("tactics", {}).setdefault(turn, {})[str(i)] = move[2]
    g["history"].append([moves[0][0],moves[1][0],*damage])
    g["moves"] = [None,None]
    a,b = players
    if min(a["hp"],b["hp"]) == 0 or len(g["history"]) >= g.get("rules",LEGACY_DUEL_RULES)["maxRounds"]:
        award_duel_badges(db, g)
        for i, p in enumerate(players):
            if p.get("owner"):
                best = prior_duel_best(db, g, p)
                if p["hp"] > players[1-i]["hp"]:
                    best = min(best or len(g["history"]), len(g["history"]))
                p["bestWinRounds"] = best
        if g["kind"]=="challenge" and a["hp"]>b["hp"]:
            key=f"duelchallenge:{a['grade']}:{g['challenge']['day']}"
            db.execute("INSERT OR IGNORE INTO progress VALUES(?,?,?,?)",(a["owner"],key,str(time.time_ns()),"1"))
        finish(db,g,"平局" if a["hp"] == b["hp"] else max(players,key=lambda p:p["hp"])["name"]+"获胜")
    elif g["kind"] != "friend":
        g["moves"][1] = ai_move(g)


def play(db,g,i,d):
    kind = g["kind"]
    if kind == "pairs":
        k = d.get("tile")
        require(type(k) is int and 0 <= k < len(g["deck"]) and k not in g["matched"]+g["open"], "请选择一张盖住的牌。")
        g["last"] = []
        g["open"].append(k)
        if len(g["open"]) == 2:
            a,b = g["open"]
            g["turns"] += 1
            matched = g["deck"][a] == g["deck"][b]
            park_puzzles.recall_turn(g, a, b, matched)
            if matched:
                g["matched"] += [a,b]
            else:
                g["last"] = [a,b]
            g["open"] = []
        if len(g["matched"]) == len(g["deck"]):
            p = g["players"][0]
            difficulty=g.get("pairLevel","normal")
            if difficulty=="normal":
                db.execute("""INSERT INTO game_bests VALUES(?,?,?) ON CONFLICT(owner,grade)
                    DO UPDATE SET turns=min(turns,excluded.turns)""",(p["owner"],p["grade"],g["turns"]))
            else:
                db.execute("""INSERT INTO pair_records VALUES(?,?,?,?) ON CONFLICT(owner,grade,level)
                    DO UPDATE SET turns=min(turns,excluded.turns)""",(p["owner"],p["grade"],difficulty,g["turns"]))
            if "recall" in g:
                park_puzzles.remember(db, g, difficulty, g["recall"]["best"])
            finish(db,g,f"全部配对！共翻了 {g['turns']} 对。")
    elif kind == "maze":
        directions = park_puzzles.DIRECTIONS
        steps = d.get("steps", [d.get("dir")])
        require(isinstance(steps,list) and 1<=len(steps)<=park_puzzles.ROUTE_LIMIT and all(
            isinstance(step,str) and step in directions for step in steps),f"请选择路线（最多 {park_puzzles.ROUTE_LIMIT} 步）。")
        preview = d.get("preview")
        if preview:
            require(g["hint"] is None,"本局已探路。")
            steps = steps[:park_puzzles.PREVIEW_STEPS]
        pos, path = g["pos"], []
        for step in steps:
            dest = park_puzzles.neighbor(pos, directions[step])
            if dest < 0 or dest in g["walls"]:
                if not preview:
                    require(path,"前方是墙，请换个方向。")
                break
            pos = dest
            path.append(pos)
            if not preview:
                g["pos"] = pos
                if "steps" in g:
                    g["steps"] += 1
                g["held"] |= pos == g["key"]
                if pos == g.get("marker"):
                    g["marked"] = True
                if g["held"] and g.get("marked", True) and pos == park_puzzles.EXIT:
                    message = "伙伴已完成寻迹，抵达出口！" if "marker" in g else "伙伴带着钥匙到达出口！"
                    if "par" in g:
                        g["efficiency"] = 100 * g["par"] // g["steps"]
                        park_puzzles.remember(db, g, g["mazeMode"], g["efficiency"])
                    finish(db,g,message)
                    break
        if preview:
            g["hint"] = path
        else:
            return path
    else:
        action = d.get("move")
        require(d.get("round") == len(g["history"]) and not g["moves"][i],"本回合已经锁定。")
        require(isinstance(action,str),"请选择招式。")
        require(not g.get("equalRanks") or action not in ("secondary","ultimate"),"同阶友谊场只使用基础招式、专属技能、战术和接力。")
        tactic = action if action in TACTIC_BASE else None
        if action=="secondary":
            p=g["players"][i]
            require(has_rank(g,p,2),"R 品质起解锁副技能。")
            require(g.get("expandedSkills") and p.get("secondUsed",0)<2,"本局副技能次数已用完。")
            action,tactic="skill",secondary_move(g,p)
        elif action=="ultimate":
            p=g["players"][i]
            require(g.get("rankedSkills") and has_rank(g,p,4) and not p.get("ultimateUsed") and p["energy"]>=2,"奥义需要 SSR 品质和 2 能量，每队一次。")
            action,tactic="skill",ULTIMATES[character_profiles()[p["card"]][1]]
        elif action=="relay":
            require(g["players"][i].get("reserve") and not g["players"][i].get("relayed"),"本局没有可用的替补伙伴。")
            action,tactic="guard","relay"
        elif tactic:
            require(not g["players"][i].get("tacticUsed"),"本局战术机会已使用。")
            action=TACTIC_BASE[tactic]
        require(action in ("attack","guard","skill"),"请选择招式。")
        require(action != "skill" or tactic in EXTRA_MOVES or g["players"][i]["energy"] >= 2 or can_overcast(g,g["players"][i]),"专属技能需要 2 点能量。")
        guess = d.get("guess","attack")
        require(guess in ("attack","guard","skill"),"请选择预测招式。")
        g["moves"][i] = [action,guess,tactic]
        if all(g["moves"]):
            resolve(db,g)


def load_game(db,code):
    row = db.execute("SELECT state FROM games WHERE id=?",(code,)).fetchone()
    require(row,"房间码无效。")
    return json.loads(row[0])


def display_room(db, g, side):
    """Project current display names without rewriting saved rooms or their receipts."""
    from student_profile import DEFAULT_NAME
    data = public(g,side)
    owners = [p["owner"] for p in g["players"] if p.get("owner")]
    slots = ",".join("?" for _ in owners)
    names = dict(db.execute(f"SELECT owner,nickname FROM student_profiles WHERE owner IN ({slots})",owners))
    for original, player in zip(g["players"],data["players"]):
        if original.get("owner"):
            player["name"] = names.get(original["owner"]) or DEFAULT_NAME
    # Historical result/report strings could embed login names from either player.
    def display_text(value):
        for p in g["players"]:
            if p.get("owner") and p["name"] != "探索伙伴" and p["name"] in value:
                return "本轮记录已保存。" if g["phase"]!="done" else "本局已结束。"
        return value
    if data.get("result"):
        data["result"] = display_text(data["result"])
    if data.get("expedition"):
        e = data["expedition"] = dict(data["expedition"])
        if e.get("report"):
            e["report"] = display_text(e["report"])
        e["stamps"] = [display_keepsake(card) for card in e.get("stamps",[])]
    return data


def display_keepsake(card):
    if "team" not in card:
        return card
    return {**card,"team":[{**p,"name":f"伙伴 {i}"} for i,p in enumerate(card.get("team",()),1)]}


def public(g,i):
    data = {k:v for k,v in g.items() if k not in ("deck","moves","players","seenTiles")}
    data["players"] = [{k:v for k,v in p.items() if k not in ("owner","seen")} for p in g["players"]]
    data["me"] = i
    data["paused"] = g["kind"] in ROOM_KINDS and not g.get("solo") and len(g["players"])==2 and time.time()-g["players"][1-i]["seen"]>60
    if g.get("combatMode")=="realtime" and g["phase"]=="play" and g["expedition"]["screen"]=="battle":
        data["paused"] = g["expedition"]["field"]["paused"]
        data["inStrikeZone"] = expedition_field.in_strike_zone(g["expedition"], i)
    if "deck" in g:
        visible = g["open"]+g["matched"]+g["last"]
        data["tiles"] = [v if j in visible else None for j,v in enumerate(g["deck"])]
    if "moves" in g:
        data["locked"] = bool(g["moves"][i])
        if g["kind"] != "friend" and g["level"] != "hard" and g["moves"][1]:
            bot_move = g["moves"][1]
            data["intent"] = bot_move[0]
            if g.get("duelVersion",1) >= 2 and len(bot_move) > 2 and bot_move[2]:
                data["intentTactic"] = bot_move[2]
    return data


def elemental_rounds():
    return dict(zip(("2","4","6"),secrets.SystemRandom().sample(["ember","stone","spring"],3)))


def new_game(db,kind,level,duel_format="standard",equal_ranks=False):
    require(isinstance(duel_format,str) and duel_format in DUEL_FORMATS,"请选择有效的对局时长。")
    code=secrets.token_hex(3).upper()
    while db.execute("SELECT 1 FROM games WHERE id=?",(code,)).fetchone():
        code=secrets.token_hex(3).upper()
    game=dict(id=code,kind=kind,phase="wait",version=0,players=[],history=[],level=level,
              expandedSkills=kind in ("friend","ai","challenge","lesson"))
    if kind == "lesson":
        game.update(level="easy", lessonOpening=True)
    if kind == "ai":
        require(level in ("easy", "hard"), "请选择有效的陪练难度。")
    if kind=="expedition":
        game["combatMode"]="realtime"
    if game["expandedSkills"]:
        game["duelVersion"]=2
        game["rankedSkills"]=True
        game["format"]=duel_format
        game["rules"]=DUEL_FORMATS[duel_format].copy()
    if kind=="friend" and equal_ranks:
        game.update(equalRanks=True, rankedSkills=False, expandedSkills=False)
    return game


def rematch(db,g,i,fee,wallet):
    players=g["players"]
    require(g["kind"]=="friend" and len(players)==2 and g["phase"]=="done","需要两名好友完成上一局。")
    for p in players:
        link=db.execute("SELECT game FROM game_members WHERE owner=? AND grade=?",(p["owner"],p["grade"])).fetchone()
        require(link and link[0]==g["id"],"好友已进入其他游戏，请重新建房。")
    check_player(db,players[i],"friend",wallet,fee,g.get("starterLoan",False))
    players[i]["rematchFee"]=fee
    if not all(p.get("rematchFee")==fee for p in players):
        return g
    match=new_game(db,"friend",g["level"],g.get("format","standard"),g.get("equalRanks",False))
    if g.get("starterLoan"):
        match["starterLoan"] = True
    if g.get("terrain"):
        match["terrain"]=elemental_rounds()
    match["previous"]=g["id"]
    match["players"]=[fighter(match,p["owner"],p["name"],p["grade"],
        p["reserve"] if p.get("relayed") else p["card"],
        p["card"] if p.get("relayed") else p.get("reserve")) for p in players]
    match["moves"]=[None,None]
    charge(db,match,wallet,fee)
    for p in players:
        db.execute("UPDATE game_members SET game=? WHERE owner=? AND grade=?",(match["id"],p["owner"],p["grade"]))
        p.pop("rematchFee",None)
    db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),g["id"]))
    return match


def command(db,account,d,wallet,*,growth_preview=False):
    uid = account[0]
    name = "探索伙伴"
    grade, op = d.get("grade"),d.get("op")
    require(type(grade) is int and 1<=grade<=8,"年级无效。")
    require(isinstance(op,str),"请选择有效的游戏操作。")
    if op == "flag-race":
        require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
        with db:
            db.execute("BEGIN" if d.get("cmd") == "catalog" else "BEGIN IMMEDIATE")
            return flag_race.command(db, uid, grade, d, lambda: eligibility(db, uid, grade, wallet)[0])
    if op in ("metro", "extreme-skiing"):
        require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
        with db:
            db.execute("BEGIN" if d.get("action") == "status" else "BEGIN IMMEDIATE")
            handler = metro if op == "metro" else extreme_skiing
            return handler.command(db, uid, grade, d, lambda: eligibility(db, uid, grade, wallet)[0])
    if op in ("chaseStatus", "chaseStart", "chaseSettle", "chaseEnglish", "chaseMatch"):
        from family_growth import Invalid
        require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
        with db:
            db.execute("BEGIN" if op in ("chaseStatus", "chaseEnglish") else "BEGIN IMMEDIATE")
            try:
                handler = chase_match if op == "chaseMatch" else speed_chase
                return handler.command(db,uid,grade,d,lambda: eligibility(db,uid,grade,wallet)[0])
            except Invalid as error:
                raise Rule(str(error)) from error
    if op in ("skyName", "skyRename"):
        require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
        return skyline.skyline_plaques.command(db, (uid, grade), d, skyline.district_windows, skyline.grade_offset)
    if op == "expeditionHistory":
        return expedition.boss_history_page(db, uid, grade, d.get("chapter"), d.get("before"))
    if op in ("hub", "flightBoards", "flightResume"):
        with db:
            db.execute("BEGIN")
            if op == "hub":
                return dict(game_time.hub(db, uid, grade), chase=speed_chase.summary(db,uid),
                            metro=db.execute("SELECT max(score) FROM metro_runs WHERE owner=? AND mode!='sandbox'",(uid,)).fetchone()[0])
            if op == "flightResume":
                return paper_flight.command(db,uid,grade,d,wallet,eligibility,revive_flight)
            require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
            return paper_flight.boards(db, uid, grade)
    with db:
        db.execute("BEGIN IMMEDIATE")
        client = d.get("parkClient", "legacy")
        if op in ("parkPulse", "parkStop"):
            game_time.heartbeat(db, uid, grade, client, d.get("clockActivity"), op=="parkStop")
            return game_time.status(db, uid)
        if op == "skyClock":
            require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
            return dict(sceneMs=skyline.scene_clock(db,uid,grade,d.get("sceneMs")))
        if op in ("flightStart","flightSettle","flightContinue"):
            if len(account)>=4 and grade!=account[3]:
                key = d.get("run")
                require(isinstance(key,str) and db.execute(
                    "SELECT 1 FROM flight_runs WHERE owner=? AND grade=? AND id=?",(uid,grade,key)).fetchone(),
                    "请从当前年级开始新的飞行。")
            result = paper_flight.command(db,uid,grade,d,wallet,eligibility,revive_flight)
            if op == "flightStart" or (op == "flightContinue" and result.get("paid")):
                game_time.pulse(db, uid, client, source=(grade,"flight"))
            elif op == "flightSettle":
                game_time.pulse(db, uid, client, stop=True, source=(grade,"flight"))
            return result
        if op == "flightRevive":
            return revive_flight(db, uid, grade, d.get("token"), wallet,legacy_retry=True)
        entertainment = entertainment_enabled(db)
        prices = dict.fromkeys(PRICE, 0) if entertainment else game_prices()
        if op == "partnerLive":
            require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
            return partner_live.command(db, uid, grade, d, prices["friend"],
                lambda who, year: eligibility(db,who,year,wallet), spent, roster, growth_preview or entertainment)
        if op == "partner":
            require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
            return partner_game.command(db, uid, grade, d, prices,
                lambda: eligibility(db,uid,grade,wallet), spent, roster, growth_preview or entertainment)
        if op in ("skyStatus","skyDistrict","skyBuyLot","skyStart","skyResume","skyDrop","skySupply","skySeal","skyLeave","skyPin","skyLight",
                  "skyVoyageStart","skyVoyageResume","skyVoyageDock"):
            require(len(account)<4 or grade==account[3], "请选择账号所属年级。")
            unlocked, balance = eligibility(db,uid,grade,wallet)
            previous_spent = spent(db,uid,grade)
            result = skyline.command(db,uid,grade,d,prices["ai"],unlocked,balance,owns_card)
            result["spent"] = spent(db,uid,grade)
            result["balance"] = balance + previous_spent - result["spent"]
            return result
        walked=None
        link = db.execute("SELECT game FROM game_members WHERE owner=? AND grade=?",(uid,grade)).fetchone()
        g = load_game(db,link[0]) if link else None
        if op in ("start","join"):
            token = d.get("token")
            require(isinstance(token,str) and 1<=len(token)<=80,"请刷新后重试。")
            replay = db.execute("SELECT game FROM game_requests WHERE owner=? AND token=?",(uid,token)).fetchone()
            if replay:
                g = load_game(db,replay[0])
                op = "status"
            elif g and g["phase"] != "done":
                raise Rule("请先结束当前游戏。")
            else:
                if op == "join":
                    code = d.get("code")
                    require(isinstance(code,str) and len(code)==6,"请输入六位房间码。")
                    g = load_game(db,code)
                    require(g["kind"] in ROOM_KINDS and g["kind"]==d.get("kind","friend") and g["phase"]=="wait" and len(g["players"])==1
                            and g["players"][0]["owner"]!=uid,"房间已满、已关闭或是自己的房间。")
                    kind = g["kind"]
                else:
                    kind = d.get("kind")
                    require(isinstance(kind,str) and kind in PRICE,"游戏不存在。")
                    duel_format=d.get("format","standard") if kind in ("ai","friend") else "standard"
                    g = new_game(db,kind,d.get("level","easy"),duel_format,d.get("equalRanks",growth_preview) is True)
                    if growth_preview:
                        g["starterLoan"] = True
                    if kind=="expedition":
                        require(d.get("mode","party") in ("party","solo"),"请选择远征模式。")
                        if d.get("mode")=="solo":
                            g["solo"]=True
                    if kind in ("ai","friend") and d.get("elemental") is True:
                        g["terrain"]=elemental_rounds()
                card = "pokemon-25" if kind=="lesson" else d.get("card","")
                p = fighter(g,uid,name,grade,card,d.get("reserve") if kind in ("friend","challenge","ai") else None)
                fee = prices[kind]
                require(d.get("fee",fee)==fee,"票价已更新，请刷新游戏乐园后确认。")
                check_player(db,p,kind,wallet,fee,g.get("starterLoan",False))
                if kind=="lesson":
                    require(not db.execute("SELECT 1 FROM progress WHERE owner=? AND name=?",(uid,f"lesson:{grade}")).fetchone(),"本年级教学已体验。")
                    db.execute("INSERT INTO progress VALUES(?,?,?,?)",(uid,f"lesson:{grade}","0","1"))
                g["players"].append(p)
                if kind=="pairs":
                    difficulty=d.get("pairLevel","normal")
                    require(isinstance(difficulty,str) and difficulty in PAIR_COUNTS,"请选择配对难度。")
                    deck=secrets.SystemRandom().sample(sorted(roster()),PAIR_COUNTS[difficulty])*2
                    g["pairLevel"]=difficulty
                    secrets.SystemRandom().shuffle(deck)
                    g.update(deck=deck,open=[],matched=[],last=[],turns=0,seenTiles=0,
                             recall=dict(hits=0,chain=0,best=0))
                elif kind=="maze":
                    g.update(maze_board(d.get("mazeMode","classic")))
                elif kind in ("ai","lesson","challenge"):
                    if kind=="challenge":
                        g["challenge"]=daily_challenge(date.today())
                        g["level"]="hard"
                        bot=fighter(g,None,"试炼伙伴",grade,g["challenge"]["card"])
                    elif kind=="lesson":
                        bot=fighter(g,None,"教学伙伴",grade,"pokemon-25")
                    else:
                        bot=fighter(g,None,"陪练伙伴",grade,secrets.choice(list(roster())))
                    if p.get("reserve") and kind=="ai" and g["level"]=="hard":
                        bot["reserve"]=secrets.choice([c for c in roster() if c!=bot["card"]])
                    g["players"].append(bot)
                    g["moves"] = [None,ai_move(g)]
                elif kind=="expedition" and g.get("solo"):
                    teammate=d.get("aiCard")
                    require((g.get("starterLoan") and teammate=="pokemon-25") or owns_card(db,uid,grade,teammate),
                            "请选择可出场的 AI 队友。")
                    g["players"].append(fighter(g,None,"AI 队友",grade,teammate))
                    charge(db,g,wallet,fee)
                    expedition.start(g)
                elif kind=="friend":
                    g["moves"] = [None,None]
                if kind not in ROOM_KINDS:
                    charge(db,g,wallet,prices[g["kind"]])
                db.execute("INSERT OR REPLACE INTO game_members VALUES(?,?,?)",(uid,grade,g["id"]))
                db.execute("INSERT INTO game_requests VALUES(?,?,?)",(uid,token,g["id"]))
                op = "status"
        if g:
            i = next(j for j,p in enumerate(g["players"]) if p["owner"]==uid)
            field_poll = op=="field" and g.get("combatMode")=="realtime"
            if field_poll:
                op="status"
            if op=="rematch" and g.get("previous") and d.get("id")==g["previous"]:
                op="status"
            if g["kind"]=="friend" and g["phase"]=="done":
                for p in g["players"]:
                    if p.get("rematchFee")!=prices["friend"] or time.time()-p["seen"]>90:
                        p.pop("rematchFee",None)
            if op!="status":
                require(d.get("id")==g["id"] and (g["phase"]!="done" or op in ("cheer","rematch","cancelRematch")),"对局已更新，请刷新。")
            now=time.time()
            already_done = g["phase"] == "done"
            e=g.get("expedition",{})
            if g["phase"]=="play" and e.get("screen")=="battle" and "field" in e:
                expedition_field.advance(db,g,now,lambda card: roster()[card][1],expedition.victory,expedition.resolve)
                e["field"]["paused"] = bool(e["field"].get("planning") or
                    (not g.get("solo") and now-g["players"][1-i]["seen"]>expedition_field.PRESENCE))
                if e["screen"]!="battle" or g["phase"]!="play":
                    if (op=="play" and d.get("action") in ("order","plan","signal")) or (op=="leave" and g["phase"]=="done"):
                        op="status"
            g["players"][i]["seen"] = now
            room_fee = prices[g["kind"]]
            if g["phase"]=="wait" and g.get("readyFee",room_fee)!=room_fee:
                for player in g["players"]:
                    player["ready"]=False
            if g["phase"]=="wait":
                g["readyFee"]=room_fee
            if op=="ready":
                require(d.get("fee",room_fee)==room_fee,"票价已更新，请刷新后重新准备。")
                require(g["phase"]=="wait" and len(g["players"])==2,"请等待好友加入。")
                g["players"][i]["ready"] = True
                if all(p["ready"] for p in g["players"]):
                    charge(db,g,wallet,prices[g["kind"]])
                    if g["kind"]=="expedition":
                        expedition.start(g)
            elif op=="play":
                require(g["phase"]=="play","请等待开局。")
                # Finish an open pair or a human-committed round before the break.
                at_break = (g["kind"] == "maze" or (g["kind"] == "pairs" and not g["open"]) or
                            ("moves" in g and not any(player["owner"] and move for player, move in zip(g["players"],g["moves"]))))
                if at_break:
                    for player in g["players"]:
                        if player["owner"]:
                            game_time.allow_next(db, player["owner"])
                if g["kind"] not in ROOM_KINDS:
                    require(g["version"]==d.get("version"),"进度已更新。")
                if g["kind"] in ROOM_KINDS and not g.get("solo") and g.get("expedition",{}).get("screen")!="checkpoint":
                    require(time.time()-g["players"][1-i]["seen"]<=60,"等待好友重新连接。")
                if g["kind"]=="expedition":
                    if e.get("field", {}).get("planning") and d.get("action")=="plan" and d.get("value") is False:
                        game_time.allow_next(db, uid)
                    if e.get("screen") != "battle" and (d.get("action") == "confirm" or d.get("value") == "continue"):
                        for player in g["players"]:
                            if player["owner"]:
                                game_time.allow_next(db, player["owner"])
                    expedition.play(db,g,i,d,lambda card: roster()[card][1])
                else:
                    walked=play(db,g,i,d)
            elif op=="rematch":
                require(d.get("fee")==prices["friend"],"票价已更新，请刷新后确认。")
                g=rematch(db,g,i,prices["friend"],wallet)
            elif op=="cancelRematch":
                g["players"][i].pop("rematchFee",None)
            elif op=="cheer":
                require(g["kind"]=="friend" and g["phase"]=="done" and d.get("cheer") in ("好招！","再来一局！"),"请选择赛后问候。")
                g["players"][i]["cheer"] = d["cheer"]
            elif op=="leave":
                played = e.get("rounds",0) or e.get("engaged") or g["history"]
                refund = g["kind"] in ROOM_KINDS and not played and g["phase"]=="play"
                if g.get("expedition",{}).get("stamps"):
                    expedition.settle(g, name+"选择收队。")
                else:
                    finish(db,g,"对局已结束"+("，双方积分已退回。" if refund else "。"),refund)
            elif op!="status":
                raise Rule("未知操作。")
            if op!="status":
                g["version"] += 1
            if g["kind"] == "expedition" and not already_done and g["phase"] == "done":
                expedition.save_boss_history(db, g, roster(), int(now))
            if not already_done and g["phase"] == "done":
                game_time.finish(db, g)
                game_time.pulse(db, uid, client, stop=True, source=(grade,g["id"]))
            elif g["phase"] == "play" and (op in ("play","ready","rematch") or d.get("op") == "start"):
                planning = bool(e.get("field", {}).get("planning"))
                game_time.pulse(db, uid, client, stop=planning, source=(grade,g["id"]), stop_room=planning)
            db.execute("INSERT OR REPLACE INTO games VALUES(?,?)",(g["id"],json.dumps(g)))
            if field_poll and g["phase"]=="play" and e.get("screen")=="battle":
                return dict(game=display_room(db,g,i))
        else:
            require(op=="status","没有正在进行的对局。")
        unlocked,balance = eligibility(db,uid,grade,wallet)
        challenge=daily_challenge(date.today())
        challenge["cleared"]=bool(db.execute("SELECT 1 FROM progress WHERE owner=? AND name=?",
            (uid,f"duelchallenge:{grade}:{challenge['day']}")).fetchone())
        pair_bests=dict(db.execute("SELECT level,turns FROM pair_records WHERE owner=? AND grade=?",(uid,grade)))
        best=db.execute("SELECT min(turns) FROM game_bests WHERE owner=? AND grade=?",(uid,grade)).fetchone()[0]
        pair_bests["normal"]=best
        album=[display_keepsake(card) for card in expedition.keepsakes(db,uid)]
        return dict(duelFormats=DUEL_FORMATS,duelRules=DUEL_RULES,pairBests=pair_bests,walked=walked,expandedSkills=True,elementalEnabled=True,relayEnabled=True,entertainmentMode=entertainment,prices=prices,freeUntil=int(datetime(2026,11,27,tzinfo=BEIJING).timestamp()) if not entertainment and prices["ai"]==0 else None,
                    puzzleBests=park_puzzles.records(db,uid,grade),puzzleRules=park_puzzles.PUBLIC_RULES,
                    skylineEnabled=True,chaseEnabled=True,challenge=challenge,game=display_room(db,g,i) if g else None, unlocked=unlocked,balance=balance,
                    duelBadges=[r[0] for r in db.execute("SELECT DISTINCT badge FROM duel_badges WHERE owner=? ORDER BY badge",(uid,))],
                    lessonUsed=bool(db.execute("SELECT 1 FROM progress WHERE owner=? AND name=?",(uid,f"lesson:{grade}")).fetchone()),
                    expeditionCard=album[0] if album else None,expeditionCards=album,expeditionBoons=expedition.BOON_DESCRIPTIONS,
                    expeditionCombos=expedition_combo.RULES,best=best,
                    starterLoan=growth_preview, playTime=game_time.status(db,uid),spent=spent(db,uid,grade))

