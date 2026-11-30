"""Fixed input replays for the ranked course and its independent precision record."""
import sqlite3
import unittest
from unittest.mock import patch

import games
import paper_flight as flight


TRACE = [72,154,237,321,403,480,563,645,687,762,851,933,1015,1115,1197,1297,1379,
         1468,1550,1592,1673,1731,1809,1891,1933,2014,2114,2196,2296,2378,2478,2560,2634,2716]


class PaperPrecision(unittest.TestCase):
    def setUp(self):
        db = sqlite3.connect(":memory:")
        self.db = db
        self.addCleanup(db.close)
        db.executescript(games.SCHEMA + """
            CREATE TABLE users(id TEXT PRIMARY KEY);
            INSERT INTO users VALUES('student');
            CREATE TABLE progress(owner TEXT,name TEXT,stamp TEXT,value TEXT,PRIMARY KEY(owner,name));
            INSERT INTO park_settings VALUES(1,1);
        """)

    def call(self, op, run="trace", **data):
        return games.command(self.db, ("student","Student"), dict(op=op,grade=3,run=run,**data),
                             lambda *_: dict(points=0,redeemed=0,stars=5,revivalSpent=0))

    def test_ranked_trace_and_precision_receipt(self):
        call = self.call
        with patch("time.time",return_value=100), patch("secrets.randbelow",return_value=138840):
            start = call("flightStart",starVersion=2)
        self.assertEqual(start["rules"],call("flightResume")["rules"])
        report = call("flightSettle",segment=0,ticks=2833,flaps=TRACE)
        self.assertEqual((report["score"],report["award"]), (15,3))
        self.assertEqual(report["precision"], dict(precise=15,best=15,crash="lowerGate"))
        self.assertEqual(call("flightBoards")["grade"]["bestPrecision"],15)
        self.assertEqual(report,call("flightSettle",segment=0,ticks=2833,flaps=TRACE))
        self.assertTrue(call("flightContinue",segment=0)["paid"])
        # From the checkpoint, untouched controls eventually hit the ground or first gate.
        for ticks in range(1,220):
            try:
                second=call("flightSettle",segment=1,ticks=ticks,flaps=[])
            except games.Rule:
                continue
            break
        else:
            self.fail("The glider never landed")
        self.assertEqual(second["precision"]["best"],0)
        self.assertEqual(second["boards"]["grade"]["bestPrecision"],15)
        self.assertEqual(second["score"],15)

    def test_open_runs_and_revives_keep_their_original_physics(self):
        with patch("time.time",return_value=100), patch("secrets.randbelow",return_value=138840):
            original=self.call("flightStart",starVersion=2)["rules"]
            # Reproduce the on-disk format before rules were included in saves.
            with self.db:
                self.db.execute("""INSERT INTO flight_runs
                    SELECT owner,grade,'legacy',json_remove(state,'$.rules') FROM flight_runs WHERE id='trace'""")
            with patch.dict(flight.RULES,gravity=1270):
                later=self.call("flightStart","later",starVersion=2)["rules"]
        self.assertEqual(later["gravity"],1270)
        self.assertEqual(self.call("flightResume","later")["rules"],later)
        with patch.dict(flight.RULES,gravity=900):
            for key in ("trace","legacy"):
                self.assertEqual(self.call("flightStart",key,starVersion=2)["rules"],original)
                self.assertEqual(self.call("flightResume",key)["rules"],original)
                receipt=self.call("flightSettle",key,segment=0,ticks=2833,flaps=TRACE)
                self.assertEqual((receipt["score"],receipt["precision"]["best"]),(15,15))
                self.assertTrue(self.call("flightContinue",key,segment=0)["paid"])
                self.assertEqual(self.call("flightResume",key)["rules"],original)
                after_revive=self.call("flightSettle",key,segment=1,ticks=101,flaps=[])
                self.assertEqual((after_revive["score"],after_revive["precision"]["crash"]),(15,"lowerGate"))
            with self.assertRaises(games.Rule):
                self.call("flightSettle","later",segment=0,ticks=2833,flaps=TRACE)

    def test_seeded_courses_have_a_flyable_line_at_the_gap_and_speed_caps(self):
        # A simple pilot flaps from the lower half of each opening. Fall out
        # after 32 clears so the production replay can verify the full path.
        rules=flight.RULES
        broken_streak=False
        for seed in range(260):
            y,velocity,offset,score=480*.57,rules["flapVelocity"],250,0
            taps=[]
            for t in range(9000):
                mid=flight.center(seed,score)
                if score<32 and y>mid+16 and velocity>=0:
                    taps.append(t)
                    velocity=rules["flapVelocity"]
                velocity+=rules["gravity"]/120
                y+=velocity/120
                offset-=(rules["speed"]+min(rules["speedGain"],score*rules["speedStep"]))/120
                gap=max(rules["minGap"],rules["gap"]-max(0,score-2)*rules["gapStep"])
                if y<=6 or y>=474 or (offset<12 and offset+46>-12 and abs(y-mid)>gap/2-6):
                    break
                if offset+46 < -23:
                    score+=1
                    offset+=rules["spacing"]
            self.assertGreaterEqual(score,32,seed)
            run=dict(seed=seed,segment=0,score=0,collected=[],limit=3,started=0,starVersion=2)
            verified, _, stats=flight.replay(run,t+1,taps)
            self.assertEqual(verified,score,seed)
            self.assertGreater(stats["best"],0,seed)
            broken_streak |= stats["best"] < stats["precise"] < verified
        self.assertTrue(broken_streak)
