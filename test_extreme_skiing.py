import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import extreme_skiing as ski
import games
import lan
from park_rules import Rule


class SkiFamily(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "lan.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
            for name in ("child", "other"):
                self.db.execute(
                    "INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)", (name, name, b"", b"")
                )
        patcher = patch("time.time", return_value=1801234567)
        self.now = patcher.start()
        self.addCleanup(patcher.stop)

    def call(self, action, owner="child", **kw):
        d = dict(grade=3, op=ski.APP, parkClient="browser", action=action, mode="race", level=0)
        d.update(kw)
        return games.command(self.db, (owner, owner, False, 3), d, lan.account_snapshot)

    def race(self):
        ticket = self.call("start")["ticket"]
        for _ in range(15):
            self.now.return_value += 8
            games.command(
                self.db,
                ("child", "child"),
                dict(op="parkPulse", grade=3, parkClient="browser", clockActivity=ski.APP),
                lan.account_snapshot,
            )
        stats = dict(
            distance=2200,
            elapsed=120,
            time=120,
            won=1,
            top=87,
            air=1.5,
            height=3,
            spin=360,
            perfectSpin=360,
            coins=52,
            rank=1,
            hits=0,
            gates=0,
            miss=0,
            combo=0,
            questions=0,
            correct=0,
            found=1,
            style=421,
            score=811,
            drop=590,
            turns=5,
            brakes=1,
            jumps=3,
            tricks=1,
            perfect=1,
        )
        return dict(ticket=ticket, stats=stats)

    def test_account_clock_receipt_and_no_learning_credit(self):
        before = lan.account_snapshot(self.db, "child")["points"]
        d = self.race()
        self.assertEqual(self.call("status")["clock"]["usedSeconds"], 120)
        result = self.call("finish", **d)
        self.assertEqual(self.call("finish", **d), result)
        self.assertEqual(result["receipt"]["stars"], 3)
        self.assertEqual(len(self.call("status")["levels"]), 30)
        self.assertEqual(self.call("status")["profile"], result["profile"])
        self.assertEqual(lan.account_snapshot(self.db, "child")["points"], before)
        self.assertEqual(self.call("status", "other")["profile"]["coins"], 0)
        self.assertRaises(Rule, self.call, "finish", "other", **d)
        self.assertEqual(self.call("rank", "other", metric="time")["rows"], [dict(name="雪友 1", value=120)])
        self.assertEqual(self.call("rank", "other", metric="time", personal=True)["rows"], [])

    def test_ticket_replaced_and_forgery_rejected(self):
        d = self.race()
        for invalid in [
            dict(distance=20),
            dict(coins=99999),
            dict(elapsed=999),
            dict(top=float("nan")),
            dict(time=1),
            dict(score=10**9),
        ]:
            self.assertRaises(Rule, self.call, "finish", ticket=d["ticket"], stats={**d["stats"], **invalid})
        self.assertRaises(Rule, self.call, "finish", mode="park", **d)
        self.assertRaises(Rule, self.call, "finish", parkClient="other", **d)
        self.call("start")
        self.assertRaises(Rule, self.call, "finish", **d)
        self.assertEqual(self.call("status")["profile"]["runs"], 0)

    def test_limits_and_eligibility(self):
        self.assertRaises(Rule, self.call, "start", grade=5)
        self.db.execute("DELETE FROM park_settings")
        self.db.commit()
        self.assertRaises(Rule, self.call, "start")
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        t = self.call("start")["ticket"]
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('child',0)")
        self.assertRaises(Rule, self.call, "start")
        self.assertRaises(Rule, self.call, "resume", ticket=t)

    def test_inventory_and_quiz(self):
        outfit = ski.DEFAULT[:]
        outfit[0] = 2
        self.assertRaises(Rule, self.call, "save", outfit=outfit, settings={})
        before = self.call("finish", **self.race())["profile"]
        after = self.call("save", outfit=outfit, settings={"assist": False})
        self.assertEqual(before["coins"] - 30, after["profile"]["coins"])
        self.assertEqual(after, self.call("save", outfit=outfit, settings={"assist": False}))
        questions = self.call("start", mode="quiz")["questions"]
        self.assertGreaterEqual(len(questions), 15)
        self.assertTrue(all(len(set(q["choices"])) == 3 for q in questions))
