"""Deterministic combat, history compatibility, private moves and mastery checks."""
import copy
import json
import random
import sqlite3
import unittest
from collections import Counter
from unittest.mock import patch

import duel_strategy
import games


def room(kind="friend", card="pokemon-25", opponent="pokemon-72"):
    game = dict(id="test", kind=kind, history=[], moves=[None, None], phase="play",
                level="hard", expandedSkills=True, rankedSkills=True, rules=games.DUEL_RULES, duelVersion=2)
    game["players"] = [games.fighter(game, owner, name, 3, face)
                       for owner, name, face in (("A", "A", card), (None, "陪练", opponent))]
    return game


def sparring_sample(engine=games):
    """Matched characters, 32 seeds, one simple fixed opponent policy, no database writes."""
    outcomes = Counter()
    cards = sorted(engine.roster())
    for seed in range(32):
        rng = random.Random(seed)
        card = rng.choice(cards)
        g = room("ai", card, card)
        g["players"][0]["owner"] = None
        with patch.object(engine.secrets, "choice", rng.choice), patch.object(engine.secrets, "randbelow", rng.randrange):
            while g["phase"] == "play":
                reply = g.get("moves", [None,None])[1] or engine.ai_move(g)
                g["moves"] = [["attack","attack"], reply]
                engine.resolve(None, g)
                assert all(0 <= p["energy"] <= 3 and 0 <= p["hp"] <= 16 for p in g["players"])
                assert len(g["history"]) <= 8
        human, bot = (p["hp"] for p in g["players"])
        outcomes["bot_win" if bot > human else "draw" if bot == human else "human_win"] += 1
    return dict(outcomes)


class DuelStrategyTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(games.SCHEMA)

    def resolve(self, g, left, right):
        g["moves"] = [left, right]
        games.resolve(self.db, g)

    def test_pierce_requires_actual_shield_and_cannot_trigger_counter(self):
        for second, damage, blocked in ((["skill","attack"], [0,2], 2), (["attack","guard"], [3,2], 0)):
            g = room()
            self.resolve(g, ["attack","guard","pierce"], second)
            self.assertEqual(g["history"][0][2:], damage)
            self.assertEqual(g["turnDetails"]["0"][0].get("pierced", 0), blocked)
        g = room()
        self.resolve(g, ["attack","guard"], ["skill","attack"])
        self.assertEqual(g["history"][0][2:], [2,0])
        self.assertEqual(g["turnDetails"]["0"][1], {"blocked":3, "counter":2})

    def test_lesson_opens_with_three_playable_intents_even_after_hard_selection(self):
        g = games.new_game(self.db, "lesson", "hard")
        g["players"] = room("lesson", opponent="pokemon-25")["players"]
        g["moves"] = [None, games.ai_move(g)]
        g["phase"] = "play"
        for action in ("attack", "guard", "skill"):
            self.assertEqual(games.public(g, 0)["intent"], action)
            games.play(self.db, g, 0, {"round":len(g["history"]), "move":"guard"})
        self.assertEqual(g["history"][0][2:], [1,0])
        self.assertEqual(g["history"][2][2:], [2,0])
        self.assertEqual(g["players"][0]["energy"], 3)

    def test_hard_forecast_uses_recent_public_plays_and_preserves_state(self):
        g = room("ai", "pokemon-50", "pokemon-60")
        with patch.object(games.secrets, "choice", side_effect=lambda values: values[0]):
            for action in ("attack", "guard"):
                g["history"] = [["skill","guard",0,0]] * 4 + [[action,"attack",0,0]] * 3
                answers = []
                for private_move in (["skill","guard"], ["attack","attack"]):
                    g["moves"] = [private_move, None]
                    original = copy.deepcopy(g)
                    answers.append(games.ai_move(g))
                    self.assertEqual(original, g)
                self.assertEqual(answers[0], answers[1])
                self.assertEqual(answers[0][1], action)
                self.assertEqual(answers[0][0], "skill" if action == "attack" else "attack")
                self.assertNotIn("intent", games.public(g,0))

    def test_terrain_and_legal_energy_affect_simulated_options(self):
        g = room("ai", "pokemon-50", "pokemon-72")
        player = g["players"][1]
        player.update(energy=0, tacticUsed=True)
        self.assertEqual([m[0] for m in games.sparring_options(g,player,"attack")], ["attack","guard"])
        g["terrain"] = {"1":"stone"}
        _, details = games.apply_duel_round(g, [p.copy() for p in g["players"]], [["attack","attack"],["guard","attack"]])
        self.assertEqual(details[1]["blocked"], 3)
        self.assertEqual(duel_strategy.action_weights([], 0), {"attack":2,"guard":2,"skill":2})

    def test_seeded_sparring_sample_finishes_with_legal_state(self):
        self.assertEqual(sum(sparring_sample().values()), 32)

    def test_badges_require_natural_finish_and_persist_once(self):
        g = room(card="pokemon-60", opponent="pokemon-50")
        g["rules"] = dict(maxHp=16, maxRounds=5)
        for left, right in (
                (["guard","attack"], ["attack","guard"]),
                (["skill","attack"], ["attack","guard"]),
                (["attack","attack","pierce"], ["guard","attack"]),
                (["guard","skill"], ["guard","attack"]),
                (["skill","guard"], ["guard","attack"])):
            self.assertEqual(self.db.execute("SELECT count(*) FROM duel_badges").fetchone()[0], 0)
            self.resolve(g, left, right)
        self.assertEqual(g["players"][0]["newBadges"], ["pierce","reader","riposte"])
        self.assertEqual(g["phase"], "done")
        self.assertEqual(self.db.execute("SELECT DISTINCT owner,grade FROM duel_badges").fetchall(), [("A",3)])
        g["players"][0].pop("newBadges")
        games.award_duel_badges(self.db, g)
        self.assertNotIn("newBadges", g["players"][0])

    def test_missing_legacy_details_do_not_invent_badges(self):
        g = room()
        g.pop("duelVersion")
        g.pop("rules")
        g["history"] = [["skill","attack",1,2]] * 5
        self.resolve(g, ["attack","guard"], ["guard","attack"])
        self.assertEqual(g["phase"], "done")
        self.assertEqual(list(g["turnDetails"]), ["5"])
        self.assertNotIn("newBadges", g["players"][0])

    def test_legacy_hard_uses_paid_rules_until_the_room_ends(self):
        g=room("ai")
        g.pop("duelVersion")
        g["history"]=[["attack","guard",0,0]]
        g["players"][1]["energy"]=0
        with patch.object(duel_strategy, "choose", side_effect=AssertionError("new policy reached")), \
                patch.object(games.secrets,"choice",side_effect=lambda values: values[0]):
            self.assertEqual(games.ai_move(g), ["guard","attack"])
        g["kind"]="friend"
        g["players"][1]["energy"]=2
        self.resolve(g, ["attack","guard","pierce"], ["skill","attack"])
        self.assertEqual(g["history"][-1][2:], [2,2])

    def test_private_special_intent_is_revealed_only_in_easy_training(self):
        g = room("ai")
        g["moves"] = [None, ["skill","guard","bastion"]]
        self.assertNotIn("intentTactic", games.public(g,0))
        g["level"] = "easy"
        self.assertEqual(games.public(g,0)["intentTactic"], "bastion")
        g["kind"] = "friend"
        for side in (0,1):
            public = games.public(g,side)
            self.assertNotIn("intentTactic", public)
            self.assertNotIn("moves", public)

    def test_best_victories_compare_same_mode_format_terrain_and_rule_version(self):
        g = room("ai")
        g["duelVersion"] = 2
        for i, difference in enumerate(({"level":"easy"}, {"terrain":{"2":"ember"}}, {"rules":{"maxRounds":12}},
                                        {"kind":"friend"}, {"duelVersion":1}, {}, {})):
            saved = dict(g, **difference)
            self.db.execute("INSERT INTO games VALUES(?,?)", (str(i), json.dumps(saved)))
            self.db.execute("INSERT INTO park_finishes VALUES('A',3,'duel',?,?)", (str(i), i+1))
        self.assertEqual(games.prior_duel_best(self.db, g, g["players"][0]), 6)
        self.assertIsNone(games.prior_duel_best(self.db, dict(g, kind="lesson"), g["players"][0]))
