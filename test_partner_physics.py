"""Deterministic, offline tests of the server-side partner duel."""
import json
import math
from pathlib import Path
import random
import shutil
import subprocess
import unittest

import partner_physics as sim


DT = 1 / 30


def match(a="fire", b="wind"):
    def team(k):
        return [k, "water" if k != "water" else "crystal"]
    return sim.new_match([team(a), team(b)])


def tick(game, left=None, right=None, dt=DT):
    sim.advance(game, dt, [{"action": left}, {"action": right}])


def leads(game):
    return tuple(p["team"][p["active"]] for p in game["players"])


class PartnerPhysics(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node is needed only to compare browser data")
    def test_level_one_stats_ranges_and_forest_match_the_browser(self):
        root = Path(__file__).resolve().parent
        script = """
          import {ROSTER,COOLDOWN,COST,FIELDS,RADIUS} from './dist/client/partner/combat.js';
          console.log(JSON.stringify([ROSTER,COOLDOWN,COST,FIELDS.forest.posts,RADIUS]));
        """
        raw = subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=root)
        roster, cooldown, cost, posts, radius = json.loads(raw)
        self.assertEqual(set(roster), set(sim.ROSTER))
        for key, spec in sim.ROSTER.items():
            self.assertEqual(spec._asdict(), {field: roster[key][field] for field in spec._fields})
        self.assertEqual(cooldown, sim.COOLDOWN)
        self.assertEqual(cost, sim.COST)
        self.assertEqual(posts, [list(p) for p in sim.POSTS])
        self.assertEqual(radius, sim.RADIUS)

    def test_rosters_are_validated_and_seats_do_not_share_hero_state(self):
        for invalid in ([], ["fire"], ["fire", "fire"], ["water", "unknown"], [[], "fire"]):
            with self.assertRaises(ValueError):
                sim.new_match([["fire", "water"], invalid])
        game = match("fire", "fire")
        first, second = leads(game)
        first["cd"]["attack"] = 1
        self.assertEqual(second["cd"]["attack"], 0)
        self.assertEqual(first["hp"], 86)
        self.assertEqual(game["limit"], 120)
        self.assertEqual(json.loads(json.dumps(game)), game)

    def test_motion_is_bounded_by_speed_ring_pillars_and_other_player(self):
        game = match()
        a, b = game["players"]
        sim.advance(game, DT, [dict(x=800, z=600), dict(x=float("nan"), action=[])])
        self.assertAlmostEqual(math.hypot(a["x"] + 2.6, a["z"]), 4.4 * DT)
        self.assertEqual(b["x"], 2.6)
        sim.advance(game, 3, [dict(x=-1), dict(x=1)])
        for p in (a, b):
            self.assertAlmostEqual(math.hypot(p["x"], p["z"]), sim.RADIUS)
        a.update(x=-3.4, z=0)
        sim.advance(game, 1, [dict(z=1, action="dodge"), {}])
        self.assertAlmostEqual(a["z"], 2.4 - 1.06)
        a.update(x=-1, z=0)
        b.update(x=1, z=0)
        sim.advance(game, .8, [dict(x=1), dict(x=-1)])
        self.assertAlmostEqual(b["x"] - a["x"], 1.48)

    def test_dodge_ending_near_a_pillar_separates_both_sides_in_one_tick(self):
        for seat in (0, 1):
            game = match()
            a, b = game["players"][seat], game["players"][1-seat]
            a.update(x=-4, z=3.28)
            b.update(x=-5.345, z=3.6)
            a["team"][0]["dodge"] = DT
            tick(game)
            self.assertGreaterEqual(math.hypot(a["x"]-b["x"], a["z"]-b["z"]), 1.48-1e-8)
            for p in (a, b):
                self.assertGreaterEqual(math.hypot(p["x"]+3.4, p["z"]-2.4), 1.06-1e-8)
                self.assertLessEqual(math.hypot(p["x"], p["z"]), sim.RADIUS+1e-8)

    def test_reach_cooldowns_costs_and_single_action_per_input(self):
        game = match()
        h, target = leads(game)
        tick(game, "attack", "ultimate")
        self.assertFalse(game["events"])
        game["players"][0]["x"] = 1
        tick(game, "attack")
        hp = target["hp"]
        self.assertLess(hp, target["maxHp"])
        self.assertEqual(h["cd"]["attack"], 1.1)
        tick(game, "skill")
        self.assertEqual(h["cd"]["skill"], 0)
        tick(game, "attack", dt=1.2)
        self.assertEqual(hp, target["hp"])
        tick(game, "attack", dt=4)
        self.assertEqual(target["hp"], 2*hp - target["maxHp"])
        energy = h["energy"]
        tick(game, "skill")
        self.assertAlmostEqual(h["energy"], energy - 25 + DT*2.8)
        tick(game, dt=1)
        tick(game, "skill")
        self.assertAlmostEqual(h["cd"]["skill"], 3 - DT)

    def test_elemental_advantage_and_fire_damage_over_time(self):
        def loss(foe):
            game = match("fire", foe)
            tick(game, "skill")
            target = leads(game)[1]
            self.assertEqual(target["burn"], 4)
            hit = target["maxHp"] - target["hp"]
            tick(game, dt=4)
            self.assertEqual(target["burn"], 0)
            # Water's armor reduces each pulse to three points.
            self.assertEqual(target["maxHp"] - target["hp"], hit + (12 if foe == "water" else 16))
            return hit
        self.assertGreater(loss("grass"), loss("ice"))
        self.assertGreater(loss("ice"), loss("water"))

    def test_guard_dodge_and_counter_are_independent_of_seat_order(self):
        for i in range(2):
            for key in ("guard", "dodge"):
                players = ["fire", "thunder"][::1-2*i]
                game = match(*players)
                tick(game, *(["skill", key][::1-2*i]))
                attacker, defender = leads(game)[::1-2*i]
                self.assertFalse(defender["burn"])
                self.assertEqual(defender["hp"], defender["maxHp"])
                self.assertGreaterEqual(defender["energy"], 60)
                self.assertEqual(attacker["hp"] < attacker["maxHp"], key == "guard")
                self.assertTrue(any(e["kind"] == "block" and e["side"] == 1-i for e in game["events"]))
        game = match()
        tick(game, None, "guard")
        tick(game, dt=.4)
        tick(game, "skill")
        attacker, defender = leads(game)
        self.assertFalse(defender["burn"])
        self.assertEqual(attacker["hp"], attacker["maxHp"])
        self.assertLessEqual(defender["maxHp"] - defender["hp"], 4)

    def test_skills_and_ultimates_for_every_species(self):
        for key in sim.ROSTER:
            for ult in (True, False):
                with self.subTest(key=key, ult=ult):
                    game = match(key, "water")
                    p, q = game["players"]
                    h, target = leads(game)
                    h["energy"] = 100
                    h["hp"] -= 30
                    h["cd"]["dodge"] = 1.2
                    p["swap"] = 1
                    tick(game, "ultimate" if ult else "skill")
                    self.assertEqual(h["energy"], 25 if ult else 75)
                    loss = target["maxHp"] - target["hp"]
                    self.assertGreater(loss, 0)
                    if key == "fire":
                        self.assertEqual(target["burn"], 4)
                    elif key == "water":
                        self.assertEqual(h["maxHp"]-h["hp"], 6 if ult else 17)
                    elif key == "grass":
                        self.assertEqual((target["slow"], h["grow"]), (4, 4))
                        tick(game, dt=4)
                        self.assertEqual(h["maxHp"]-h["hp"], 18)
                    elif key == "ice":
                        self.assertEqual(target["slow"], 4)
                        self.assertEqual(bool(target["stun"]), ult)
                    elif key == "thunder":
                        self.assertEqual(target["stun"], 2.2 if ult else .8)
                        tick(game, None, "swap")
                        self.assertEqual(q["active"], 0)
                    elif key == "rock":
                        self.assertEqual(h["shield"], 32 if ult else 16)
                        tick(game, dt=5)
                        self.assertEqual(h["shield"], 0)
                    elif key == "light":
                        self.assertEqual(p["team"][1]["boost"], 5)
                        self.assertEqual(h["shield"], 14 if ult else 0)
                    elif key == "dark":
                        self.assertEqual(h["maxHp"]-h["hp"], 30-(loss+1)//2)
                    elif key == "wind":
                        self.assertAlmostEqual(q["x"] - 2.6, 2.4 if ult else 1.15)
                        self.assertEqual(h["cd"]["dodge"], 0)
                    elif key == "crystal":
                        self.assertEqual(h["shield"], 18 if ult else 12)
                        self.assertEqual(bool(p["swap"]), not ult)

    def test_wind_knockback_stops_at_post_and_dodge_cleans_slow(self):
        game = match("wind", "ice")
        a, b = game["players"]
        a.update(x=-.6, z=-2.4)
        b.update(x=2, z=-2.4)
        tick(game, "skill", "skill")
        self.assertAlmostEqual(b["x"], 3.4-1.06)
        self.assertEqual(leads(game)[0]["slow"], 4)
        tick(game, "dodge")
        self.assertEqual(leads(game)[0]["slow"], 0)

    def test_two_hits_then_swap_then_skill_consumes_relay_once(self):
        game = match("crystal", "rock")
        p, q = game["players"]
        p["x"] = 1
        tick(game, "attack", dt=1.1)
        tick(game, "attack")
        self.assertEqual(p["chain"], 2)
        p["team"][0].update(shield=18, ward=5)
        p["team"][1].update(shield=18, ward=5)
        tick(game, "swap")
        self.assertEqual((p["active"], p["link"]), (1, 3))
        self.assertEqual([h["shield"] for h in p["team"]], [8, 28])
        tick(game, "swap")
        self.assertEqual(p["active"], 1)
        before = q["team"][0]["hp"]
        tick(game, "skill")
        self.assertEqual(p["link"], 0)
        self.assertTrue(any(e["kind"] == "link" for e in game["events"]))
        self.assertEqual(before - q["team"][0]["hp"], 19)

    def test_orb_claims_have_cooldown_and_equal_distance_is_neutral(self):
        game = match("water", "fire")
        a, b = game["players"]
        h, k = leads(game)
        a.update(x=-1.25, z=-2.15)
        b.update(x=.35, z=-2.15)
        h["hp"] -= 40
        k["hp"] -= 30
        tick(game)
        self.assertEqual(game["orbs"][0]["cd"], 0)
        b.update(x=.45, z=2.15)
        tick(game)
        self.assertEqual(game["orbs"][0]["cd"], 10)
        self.assertEqual(h["maxHp"] - h["hp"], 10)
        self.assertGreater(k["energy"], 68)
        tick(game, dt=2)
        self.assertEqual(h["maxHp"] - h["hp"], 10)

    def test_knockout_forces_reserve_then_ends_and_freezes_state(self):
        game = match()
        a, b = game["players"]
        a["x"] = 1
        for h in b["team"]:
            h["hp"] = 1
        b["swap"] = 1
        tick(game, "attack")
        self.assertEqual(b["active"], 1)
        self.assertFalse(game["result"])
        tick(game, dt=1.1)
        tick(game, "attack")
        self.assertEqual(game["result"], dict(winner=0, reason="ko"))
        before = json.dumps(game)
        tick(game, None, "skill", dt=5)
        self.assertEqual(json.dumps(game), before)

    def test_simultaneous_attacks_allow_double_knockout(self):
        game = match("fire", "fire")
        for p in game["players"]:
            p["team"][0]["hp"] = 1
            p["team"][1]["hp"] = 0
        tick(game, "skill", "skill")
        self.assertEqual(game["result"], dict(winner=-1, reason="ko"))

    def test_timeout_compares_percentages_and_ignores_surplus_time(self):
        game = match("thunder", "rock")
        tick(game, dt=150)
        self.assertEqual(game["result"], dict(winner=-1, reason="timeout"))
        self.assertEqual(game["time"], 120)
        game = match("thunder", "rock")
        game["time"] = 119.99
        first, second = leads(game)
        first["hp"] -= 2
        second["hp"] -= 3
        tick(game)
        self.assertEqual(game["result"], dict(winner=0, reason="timeout"))

    def test_json_resume_replays_exactly_with_bounded_monotonic_events(self):
        rng = random.Random(123)
        game = match("grass", "dark")
        actions = sorted(sim.ACTIONS) + [None] * 4
        latest = 0
        for step in range(600):
            controls = [dict(x=rng.uniform(-1, 1), z=rng.uniform(-1, 1), action=rng.choice(actions))
                        for _ in range(2)]
            if step == 120:
                replay = json.loads(json.dumps(game, allow_nan=False))
            sim.advance(game, DT, controls)
            if step >= 120:
                sim.advance(replay, DT, controls)
                self.assertEqual(game, replay)
            ids = [e["id"] for e in game["events"]]
            if ids:
                self.assertLessEqual(len(ids), 6)
                self.assertEqual(ids, list(range(ids[0], ids[-1]+1)))
                self.assertGreaterEqual(ids[-1], latest)
                latest = ids[-1]
        self.assertGreater(latest, 6)


if __name__ == "__main__":
    unittest.main()
