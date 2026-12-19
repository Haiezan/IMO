"""Friendly races use separate students and the existing game-time service."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import games
import lan
import ski_rooms
from park_rules import Rule


def frame(s):
    return [s, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 18, 0, 0]


class SkiRooms(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "family.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        self.addCleanup(ski_rooms.ROOMS.clear)
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES (1,1)")
            for i in range(10):
                self.db.execute(
                    "INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",
                    (f"private{i}", f"Name{i}", b"", b""),
                )
        clock = patch("time.time", return_value=1810000000.0)
        self.now = clock.start()
        self.addCleanup(clock.stop)
        self.code = self.send(0, "create")["code"]

    def send(self, i, cmd, **data):
        request = dict(
            grade=3,
            op="extreme-skiing",
            action="room",
            cmd=cmd,
            level=0,
            parkClient=f"tab{i}",
            code=getattr(self, "code", ""),
        )
        request.update(data)
        return games.command(self.db, (f"private{i}", f"Name{i}", False, 3), request, lan.account_snapshot)

    def launch(self):
        self.send(1, "join")
        self.send(0, "ready", ready=True)
        self.send(1, "ready", ready=True)
        self.assertEqual(self.send(0, "launch")["phase"], "loading")
        self.assertEqual(self.send(1, "loaded")["phase"], "loading")
        self.assertEqual(self.send(0, "loaded")["clockTime"], -4)
        self.now.return_value += 4

    def test_capacity_membership_and_host(self):
        self.assertRegex(self.code, r"^[0-9]{6}$")
        with self.assertRaises(Rule):
            self.send(0, "launch")
        with self.assertRaises(Rule):
            self.send(1, "poll")
        with self.assertRaises(Rule):
            self.send(0, "join", parkClient="elsewhere")
        self.send(0, "bots", bots=6)
        self.send(1, "join")
        with self.assertRaises(Rule):
            self.send(2, "join")
        with self.assertRaises(Rule):
            self.send(1, "bots", bots=0)
        self.send(0, "bots", bots=0)
        for i in range(2, 8):
            r = self.send(i, "join")
        self.assertEqual(len({p["seat"] for p in r["players"]}), 8)
        self.assertNotIn("private", str(r))
        self.assertNotIn("Name", str(r))
        self.assertNotIn("tab", str(r))
        with self.assertRaises(Rule):
            self.send(8, "join")
        self.send(0, "leave")
        self.assertEqual(self.send(1, "poll")["host"], 1)
        self.assertEqual(self.send(8, "join")["me"], 0)

    def test_two_humans_required_and_stale_readiness(self):
        self.send(0, "ready", ready=True)
        self.send(0, "bots", bots=6)
        with self.assertRaises(Rule):
            self.send(0, "launch")
        self.send(1, "join")
        with self.assertRaises(Rule):
            self.send(0, "launch")
        self.send(1, "ready", ready=True)
        with self.assertRaises(Rule):
            self.send(1, "launch")
        self.now.return_value += 7
        with self.assertRaises(Rule):
            self.send(0, "launch")
        self.send(1, "poll")
        self.send(0, "launch")
        self.send(1, "leave")
        self.assertEqual(self.send(0, "poll")["phase"], "waiting")

    def test_clock_time_limit_and_rejection(self):
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('private2',0)")
        with self.assertRaises(Rule):
            self.send(2, "join")
        self.launch()
        with self.assertRaises(Rule):
            self.send(2, "join")
        self.send(1, "sync", frame=frame(0))
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('private1',0)")
        self.assertTrue(self.send(1, "sync", frame=frame(0))["players"][1]["out"])
        with self.assertRaises(Rule):
            self.send(0, "sync", frame=frame(2100))
        with self.assertRaises(Rule):
            self.send(0, "sync", frame=frame(float("nan")))
        with self.assertRaises(Rule):
            self.send(0, "sync", frame=[1])
        with self.assertRaises(Rule):
            self.send(0, "poll", parkClient="tab1")

    def test_live_progress_pause_and_final_standings(self):
        self.launch()
        with self.assertRaises(Rule):
            self.send(2, "join")
        with self.assertRaises(Rule):
            self.send(0, "bots", bots=1)
        for i in range(1, 12):
            self.now.return_value += 10
            self.send(0, "sync", frame=frame(200 * i))
            r = self.send(1, "sync", frame=frame(190 * i), paused=i == 1)
            self.assertEqual(r["players"][0]["frame"][0], 200 * i)
        self.assertEqual(r["players"][0]["finish"], 110)
        self.now.return_value += 5
        self.send(0, "sync", frame=frame(0))
        r = self.send(1, "sync", frame=frame(2200))
        self.assertEqual(r["phase"], "results")
        self.assertEqual([p["finish"] for p in r["players"]], [110, 115])
        self.assertEqual(self.send(0, "poll")["players"], r["players"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM ski_runs").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM ski_profiles").fetchone()[0], 0)
        self.assertGreater(self.db.execute("SELECT sum(seconds) FROM park_time_days").fetchone()[0], 0)

    def test_disconnect_expires_without_freezing_race(self):
        self.launch()
        for _ in range(3):
            self.now.return_value += 8
            r = self.send(0, "sync", frame=frame(12))
        self.assertTrue(r["players"][1]["out"])
        self.assertEqual(r["phase"], "race")
        with self.assertRaises(Rule):
            self.send(1, "poll")
        self.now.return_value += 21
        with self.assertRaises(Rule):
            self.send(0, "poll")
