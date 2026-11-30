import unittest

import expedition
import expedition_field as field
from expedition_combo import RULES


class ComboEffects(unittest.TestCase):
    def fight(self, types, enemy="boss", hp=(12, 12), participate=(True, True)):
        team = [dict(name=str(i), card=t) for i, t in enumerate(types)]
        game = dict(players=team, phase="play", combatMode="realtime")
        expedition.start(game)
        expedition.encounter(game, enemy)
        e = game["expedition"]
        e.update(bond=2, enemyHp=80, enemyMax=80)
        f = e["field"]
        f.update(impact=1, aim=[440, 180], enemy=[465, 180])
        for i, u in enumerate(f["units"]):
            u.update(x=440, y=180, order="combo" if participate[i] else "move", goal=[440, 180])
            team[i]["hp"] = hp[i]
        field.tick(None, game, str, expedition.victory, expedition.resolve)
        return game, e, f

    def test_each_unordered_pair_triggers_its_advertised_effect(self):
        for key, expected in RULES["pairs"].items():
            for pair in (key, key[::-1]):
                with self.subTest(pair=pair):
                    _, _, f = self.fight(pair)
                    event = f["events"][-1]
                    self.assertEqual((event["kind"], event["effect"]["kind"]), ("combo", expected))
                    self.assertEqual(event["effect"]["amount"], RULES["effects"][expected]["amount"])

    def test_fracture_pierces_mirror_once_and_respects_closed_cores(self):
        g, e, f = self.fight("ap")
        self.assertTrue(e["fracture"])
        f["chip"] = 2
        field.fire(g, 0, str)
        field.fire(g, 1, str)
        self.assertEqual([ev["amount"] for ev in f["events"][-2:]], [3, 0])
        self.assertEqual(e["comboReports"][-1]["fractureDamage"], 3)
        for boss in ("bell", "tide"):
            g, e, f = self.fight("aa", boss)
            self.assertFalse(f["events"][-1]["effect"]["applied"])
            self.assertEqual(e["comboReports"][-1]["casts"], 1)
            self.assertEqual(e["comboReports"][-1]["fractureDamage"], 0)
            e["fracture"] = True
            field.fire(g, 1, str)
            self.assertEqual(f["events"][-1]["amount"], 0)
            self.assertTrue(e["fracture"])
            e["exposed"] = True
            field.fire(g, 1, str)
            self.assertEqual(f["events"][-1]["fractureBonus"], 3)
            self.assertFalse(e["fracture"])

    def test_shields_absorb_same_pulse_refresh_and_clear_at_next_encounter(self):
        g, e, f = self.fight("ga")
        self.assertEqual(e["comboShields"], [0, 4])
        self.assertEqual((f["events"][-2]["absorbed"], g["players"][0]["hp"]), (4, 10))
        e.update(choices=["combo", "combo"], bond=2)
        expedition.resolve(None, g, str, incoming=1)
        self.assertEqual(e["comboShields"], [4, 3])
        e.update(choices=["guard", "attack"])
        expedition.resolve(None, g, str, incoming=7)
        self.assertEqual(e["comboShields"], [1, 3])
        finished = e["comboReports"][-1].copy()
        self.assertEqual((finished["casts"], finished["shieldBlocked"]), (2, 8))
        expedition.encounter(g, "gate")
        self.assertEqual(e["comboShields"], [0, 0])
        self.assertEqual(e["comboReports"][-2], finished)
        self.assertEqual((e["comboReports"][-1]["casts"], e["comboReports"][-1]["shieldBlocked"]), (0, 0))

    def test_heal_caps_before_damage_and_does_not_distort_enemy_hit_event(self):
        g, e, f = self.fight("pg", hp=(4, 15))
        self.assertEqual(f["events"][-1]["effect"]["gains"], [3, 1])
        self.assertEqual(e["comboReports"][-1]["healed"], 4)
        self.assertEqual(f["events"][-2]["amount"], 6)
        self.assertEqual([p["hp"] for p in g["players"]], [1, 16])
        _, e, f = self.fight("pp", participate=(True, False))
        self.assertEqual((e["combos"], e["bond"]), (0, 2))
        self.assertFalse(any(ev["kind"] == "combo" for ev in f["events"]))

    def test_fatal_hit_only_credits_remaining_life_after_base_damage(self):
        for realtime in (True, False):
            for hp, extra in ((1, 0), (4, 1), (12, 3)):
                g, e, _ = self.fight("ap", enemy="gate")
                e.update(enemyHp=hp, choices=["attack", "guard"])
                if realtime:
                    field.fire(g, 0, str)
                else:
                    expedition.resolve(None, g, str, incoming=0)
                self.assertEqual(e["comboReports"][-1]["fractureDamage"], extra)
                self.assertEqual(e["enemyHp"], max(0, hp-6))

    def test_resume_pre_report_room_preserves_known_cast_count(self):
        g, e, _ = self.fight("pp", hp=(16, 16))
        self.assertEqual(e["comboReports"][-1]["healed"], 0)
        del e["comboReports"], e["untrackedComboCasts"]
        e.update(choices=["combo", "combo"], bond=2)
        expedition.resolve(None, g, str, incoming=0)
        latest = e["comboReports"][-1]
        self.assertTrue(latest["partial"])
        self.assertEqual((e["untrackedComboCasts"], latest["casts"], e["combos"]), (1, 1, 2))
        expedition.encounter(g, "gate")
        self.assertNotIn("partial", e["comboReports"][-1])
