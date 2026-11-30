import random
import json
import sqlite3
import unittest
from contextlib import closing
from unittest.mock import patch

import expedition
import expedition_field as field
import expedition_mirror as mirror
import expedition_tower as tower
import games


def field_order(e, players, i):
    f = e["field"]
    left = f["impact"]-f["tick"]
    unit = f["units"][i]
    if not players[1-i]["hp"] and not e["revived"]:
        return "revive", {}
    goal = tower.band_goal(f, unit, i)
    if goal:
        return "move", dict(x=goal[0], y=goal[1])
    if f.get("shape"):
        goal = mirror.dodge_goal(f["shape"],unit)
        if goal:
            return "move", dict(x=goal[0], y=goal[1])
        if field.distance(unit,f["enemy"]) > field.REACH-18:
            return "guard", {}
    elif left <= 22 and e["intent"]["damage"] and i != e["intent"]["target"]:
        return "cover", {}
    if e["bond"]==2 and e["exposed"] and players[1-i]["hp"] and left<=15:
        return "combo", {}
    if f.get("windTower") and e["enemy"]=="thunder" and e["exposed"] and players[i]["energy"]<2 and left<=10:
        return "guard", {}
    if players[i]["energy"]>=2 and (e["exposed"] or e["enemy"]!="boss"):
        return "skill", {}
    return "attack", {}


class MirrorValleyTests(unittest.TestCase):
    def test_first_chapter_active_combat_times(self):
        bounds = dict(scout=(25,40), camp=(25,40), elite=(40,60), boss=(60,90))
        for seed in range(1,13):
            for route in ("camp","elite"):
                for solo in (True,False):
                    with self.subTest(seed=seed, route=route, solo=solo):
                        results = self.play_chapter(solo, route, seed)
                        self.assertEqual(list(results), ["scout",route,"boss"])
                        for enemy,seconds in results.items():
                            low, high = bounds[enemy]
                            self.assertTrue(low <= seconds <= high, (enemy, seconds))

    def test_tower_times_with_carried_health_and_boons(self):
        bounds = dict(spire=(25,40), ridge=(40,60), gate=(25,40), thunder=(60,90))
        for seed in range(1,13):
            for first in ("camp","elite"):
                for second in ("spire","ridge"):
                    for solo in (True,False):
                        with self.subTest(seed=seed,first=first,second=second,solo=solo):
                            times = self.play_chapter(solo, first, seed, second)
                            self.assertEqual(list(times), [second, "gate", "thunder"])
                            for enemy, seconds in times.items():
                                low, high = bounds[enemy]
                                self.assertTrue(low <= seconds <= high, (enemy, seconds))

    def play_chapter(self, solo, route, seed, tower_route=None):
        players = [dict(name="甲", card="pokemon-25", grade=3, owner="A"),
                   dict(name="乙", card="db-4", grade=3, owner=None if solo else "B")]
        game = dict(id="TEST", players=players, solo=solo, phase="play", combatMode="realtime")
        def skill(card):
            return games.roster()[card][1]
        rng = random.Random(seed)
        times = {}
        with closing(sqlite3.connect(":memory:")) as db, patch.object(expedition.secrets.SystemRandom, "sample",
                lambda _,items,count: rng.sample(items,count)):
            db.executescript(games.SCHEMA)
            expedition.start(game)
            e = game["expedition"]
            while True:
                self.assertEqual(game["phase"], "play")
                if e["screen"] == "checkpoint":
                    if not tower_route or e["chapter"]==2:
                        break
                    for i in range(1 if solo else 2):
                        expedition.play(db,game,i,dict(action="vote",value="continue",step=e["step"]),skill)
                    times.clear()
                    continue
                if e["screen"] != "battle":
                    branch = route if e["chapter"]==1 else tower_route
                    value = branch if e["screen"]=="route" else e["offers"][0]
                    for action in ("choose","confirm"):
                        expedition.play(db, game, 0, dict(action=action, step=e["step"], value=value), skill)
                    continue
                f = e["field"]
                self.assertLess(f["tick"], 1500)
                if f["tick"] % 4 == 0:
                    for i in range(1 if solo else 2):
                        if players[i]["hp"]:
                            move, extra = field_order(e, players, i)
                            expedition.play(db, game, i, dict(action="order", battle=f["battle"], value=move, **extra), skill)
                field.tick(db, game, skill, expedition.victory, expedition.resolve)
                if e["screen"] != "battle":
                    times[e["enemy"]] = f["tick"]/10
        return times

    def game(self, enemy):
        game = dict(players=[dict(name="甲", card="a"), dict(name="乙", card="a")],
                    phase="play", combatMode="realtime")
        expedition.start(game)
        if enemy != "scout":
            expedition.encounter(game, enemy)
        return game

    def test_finishing_combo_changes_wave_within_the_same_encounter(self):
        for enemy in ("scout", "camp"):
            with self.subTest(enemy=enemy):
                game = self.game(enemy)
                e = game["expedition"]
                f = e["field"]
                battle, count = f["battle"], len(e["comboReports"])
                e.update(enemyHp=1, bond=2, boons=["spring"])
                game["players"][0].update(hp=7, energy=1)
                for u in f["units"]:
                    u.update(x=520, y=210, order="combo")
                f.update(impact=1, aim=[0,0])
                field.tick(None, game, str, expedition.victory, expedition.resolve)
                self.assertEqual((f["wave"], e["screen"], e["cleared"], f["battle"]), (2, "battle", 0, battle))
                self.assertEqual((f["events"][-1]["amount"], e["comboReports"][-1]["casts"]), (1, 1))
                self.assertEqual(len(e["comboReports"]), count)
                self.assertEqual((game["players"][0]["hp"], game["players"][0]["energy"], e["bond"]), (7,1,0))
                self.assertEqual(e["intent"]["pattern"], "cone")
                expedition.victory(None, game)
                self.assertEqual((e["screen"], e["picks"]), ("reward", 1))

    def test_charge_hits_only_inside_lane_and_returns_on_original_path(self):
        game = self.game("boss")
        e = game["expedition"]
        e.update(breaks=1, stage=3)
        f = e["field"]
        start = list(f["enemy"])
        f["units"][0].update(x=410, y=start[1], order="guard")
        f["units"][1].update(x=410, y=330, order="guard")
        expedition.telegraph(game)
        for _ in range(field.PULSE):
            field.tick(None, game, str, expedition.victory, expedition.resolve)
        self.assertEqual(e["intent"]["pattern"], "return")
        back = f["returnPath"]
        f["units"][0]["y"] = 340
        field.tick(None, game, str, expedition.victory, expedition.resolve)
        self.assertEqual([f["shape"]["start"],f["shape"]["end"]], back)
        self.assertTrue(mirror.threatens(f["shape"], 410, start[1]))
        self.assertFalse(mirror.threatens(f["shape"], 410, 340))
        for _ in range(field.PULSE-1):
            field.tick(None, game, str, expedition.victory, expedition.resolve)
        self.assertEqual(f["enemy"], back[1])
        self.assertTrue(e["exposed"])
        self.assertNotIn("returnPath", f)

    def test_elite_switches_at_half_and_old_fields_keep_their_telegraph(self):
        game = self.game("elite")
        e = game["expedition"]
        e["enemyHp"] = e["enemyMax"]//2+1
        expedition.telegraph(game)
        self.assertNotIn("pattern", e["intent"])
        e["enemyHp"] -= 1
        expedition.telegraph(game)
        self.assertEqual(e["intent"]["pattern"], "charge")
        del e["field"]["mirrorValley"]
        expedition.telegraph(game)
        self.assertNotIn("pattern", e["intent"])

    def test_team_dodge_requires_a_real_threat_and_records_each_pattern_once(self):
        game = self.game("ridge")
        e = game["expedition"]
        e["chapter"] = 2
        expedition.encounter(game,"ridge")
        e["enemyHp"] = e["enemyMax"] // 2
        f = e["field"]
        for starts_at_risk in (False, True, True):
            e["exposed"] = False
            expedition.telegraph(game)
            self.assertIsNone(field.in_strike_zone(e,0))
            x,y = f["enemy"]
            f["units"][0].update(x=x+150 if starts_at_risk else x, y=y, order="guard")
            f["units"][1].update(x=x, y=y, order="guard")
            f["impact"] = f["tick"] + field.LOCK_TICKS + 1
            field.tick(None, game, str, expedition.victory, expedition.resolve)
            self.assertEqual(field.in_strike_zone(e,0), starts_at_risk)
            self.assertFalse(field.in_strike_zone(e,1))
            f["units"][0].update(order="move", goal=[x,y])
            for _ in range(field.LOCK_TICKS):
                field.tick(None, game, str, expedition.victory, expedition.resolve)
            self.assertEqual(e.get("chapterDodges", []), ["雷环"] if starts_at_risk else [])
            self.assertEqual([p["hp"] for p in game["players"]], [16,16])

    def test_tower_ring_has_two_safe_zones(self):
        g = self.game("scout")
        e = g["expedition"]
        e["chapter"] = 2
        expedition.encounter(g,"ridge")
        e["enemyHp"] = e["enemyMax"]//2
        expedition.telegraph(g)
        self.assertEqual(e["intent"]["pattern"], "ring")
        shape = mirror.lock_shape(e["field"],"ring",[250,160])
        x,y = shape["start"]
        self.assertFalse(mirror.threatens(shape,x+30,y))
        self.assertTrue(mirror.threatens(shape,x+150,y))
        self.assertFalse(mirror.threatens(shape,x+260,y))

    def test_sweeping_band_gap_damage_and_reload(self):
        g = self.game("scout")
        g["expedition"]["chapter"] = 2
        expedition.encounter(g,"thunder")
        g["expedition"]["comboShields"] = [1,0]
        f = g["expedition"]["field"]
        for u,x in zip(f["units"],(265,365)):
            u.update(x=x, y=200, goal=[x,200], order="move")
        for _ in range(35):
            field.tick(None,g,str,expedition.victory,expedition.resolve)
        self.assertEqual(f["band"]["touched"], [True,False])
        restored = json.loads(json.dumps(g))
        for state in (g,restored):
            for _ in range(field.PULSE-35):
                field.tick(None,state,str,expedition.victory,expedition.resolve)
            e = state["expedition"]
            self.assertNotIn("band", e["field"])
            self.assertEqual([p["hp"] for p in state["players"]], [15,16])
            self.assertEqual(e["comboReports"][-1]["shieldBlocked"],1)
            events = [ev for ev in e["field"]["events"] if ev.get("hazard")]
            self.assertEqual([(ev["dest"],ev["amount"]) for ev in events],[(0,1)])
