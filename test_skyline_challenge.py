"""Difficulty is fixed by the host at launch and carried across every lift."""
import itertools
import json
import math
from pathlib import Path
import shutil
import sqlite3
import subprocess
import unittest
from unittest.mock import patch

import games
import skyline


class ChallengePhysics(unittest.TestCase):
    @staticmethod
    def run_at(tier, site, n, seed=17):
        with patch("skyline.secrets.randbelow", return_value=seed):
            r = skyline.new_run(site, "client", None, False, "", difficulty=tier)
        r.update(ready=0, floors=[dict(offset=0, card="normal") for _ in range(n)])
        return r

    def test_tier_boundaries_and_engineering_slowdown(self):
        for tier, rows in (
            ("pro", [(1,2.70,.36), (4,2.88,.32), (5,2.46,.33), (8,2.64,.29),
                     (9,2.28,.30), (12,2.46,.26), (13,2.14,.28), (280,2.32,.24)]),
            ("master", [(1,2.42,.29), (4,2.60,.25), (5,2.22,.26), (8,2.40,.22),
                        (9,2.08,.23), (12,2.26,.19), (13,1.96,.21), (280,2.14,.17)]),
        ):
            for floor, period, limit in rows:
                b = skyline.building_balance(self.run_at(tier, 3, floor-1))
                self.assertEqual((b["period"], b["limit"], b["safe"]), (period, limit, [-limit, limit]))

    def test_wind_forecast_matches_this_and_next_floor(self):
        for site, tier, winds in [
            (0, "master", [0]*10),
            (1, "pro", [0]*6+[8,8,10,12]*2),
            (1, "master", [0]*6+[10,10,12,14]*2),
            (2, "pro", [0,0,0,0,6,-6,9,-9,12,8,-8,-12]*2),
            (2, "master", [0,0,0,0,9,-9,12,-12,15,11,-11,-15]*2),
        ]:
            for n, expected in enumerate(zip(winds, winds[1:])):
                r = self.run_at(tier, site, n)
                r["age"] = 3600
                b = skyline.building_balance(r)
                self.assertEqual((b["wind"], b["nextWind"]), expected)
        for n, expected in [(34,(0,15)), (39,(15,0))]:
            r = self.run_at("pro", 3, n)
            r["strong"] = True
            b = skyline.building_balance(r)
            self.assertEqual((b["wind"], b["nextWind"]), expected)
            b = skyline.building_balance(dict(r, strong=False, windSpeed=-10))
            self.assertEqual((b["wind"], b["nextWind"]), (-10,-10))

    def test_single_limit_precedes_triple_and_both_edges_are_inclusive(self):
        for side in [-1, 1]:
            r, city = self.run_at("pro", 3, 0), skyline.new_city()
            def place(offset):
                with patch("skyline.simulate", return_value=(side*offset,0,0)):
                    skyline.drop(city,r,0)
            place(.36)
            place(.28)
            b = skyline.building_balance(r)
            self.assertEqual(b["safe"], [-.36,-.14] if side==1 else [.14,.36])
            self.assertEqual(b["zone"], [-.24,-.14] if side==1 else [.14,.24])
            place(.360000001)
            self.assertEqual((len(r["floors"]), r["lostFloors"], r["log"][-1]["mark"]), (2,1,"MISS"))
            place(-.14)
            self.assertTrue(r["floors"][-1]["steadied"])
            self.assertEqual((len(r["floors"]), r["lostFloors"]), (3,1))
            place(.32)
            self.assertEqual(len(r["floors"]),4)
            place(.330000001)
            self.assertEqual(r["lostFloors"],2)
            place(.320000001)
            self.assertEqual(r["log"][-1]["collapsed"],3)

    def test_phase_is_continuous_after_slow_floor_and_miss(self):
        r, city = self.run_at("master", 3, 3), skyline.new_city()
        for offset, period, next_period in [(0,2.60,2.22), (.27,2.22,2.22)]:
            old_phase = r["hookPhase"]
            self.assertEqual(skyline.building_balance(r)["period"],period)
            with patch("skyline.simulate", return_value=(offset,0,0)):
                skyline.drop(city,r,22)
            self.assertAlmostEqual(r["hookPhase"], (old_phase+49*math.tau/(60*period)) % math.tau)
            self.assertEqual(skyline.building_balance(r)["period"],next_period)
        self.assertEqual((r["clock"],r["lostFloors"]),(98,1))

    def test_fixed_half_cycle_fails_but_adaptive_player_can_finish(self):
        for tier in ["classic","pro","master"]:
            for seed in range(0,360,30):
                r, city = self.run_at(tier,0,0,seed), skyline.new_city()
                skyline.drop(city,r,round((-seed/360*162-5) % 81))
                while r["phase"] == "play":
                    skyline.drop(city,r,54)
                self.assertEqual(r["reason"], "target" if tier=="classic" else "stop")
            # One valid route through every wind reversal, with no focus spent.
            r, city = self.run_at(tier,2,0), skyline.new_city()
            for _ in range(24):
                tick = next(t for t in range(200) if abs(skyline.simulate(r,t)[0])<=.05)
                skyline.drop(city,r,tick)
            self.assertEqual((r["reason"],r["lostFloors"]),("target",0))
            self.assertEqual(r["payout"],24*100+8*30+24*10)

    @unittest.skipUnless(shutil.which("node"), "Node is required to compare the renderer and the host")
    def test_renderer_and_host_agree_at_speed_boundaries_and_in_crosswinds(self):
        cases=[]
        for tier in ["pro","master"]:
            for site,n in [(0,0),(1,7),(2,8),(2,11),(2,12),(3,43)]:
                r = self.run_at(tier,site,n)
                r.update(clock=18000,hookPhase=3.754,age=610,windSpeed=-15 if site==3 else 0,x=.08,v=.02)
                r["balance"] = skyline.building_balance(r)
                cases.append(r)
        ticks = [0,2,17,59,78,146,3600,3]
        source = (Path(__file__).parent/"dist/client/skyline.js").read_text("utf8")
        js = """
            const {source,cases,ticks}=JSON.parse(require("fs").readFileSync(0,"utf8"));
            const api={};
            require("vm").runInNewContext(source,api);
            console.log(JSON.stringify(cases.map(r=>{
              const step=api.skyStepper(r,2.7);
              return ticks.map(t=>api.skyLandingOffset(r,step(t),step(t+r.dropTicks)));
            })));
        """
        raw = subprocess.check_output(["node","-e",js],
                input=json.dumps(dict(source=source,cases=cases,ticks=ticks)).encode())
        for r, offsets in zip(cases, json.loads(raw)):
            for tick,value in zip(ticks,offsets):
                self.assertAlmostEqual(value,skyline.simulate(r,tick)[0],delta=1.1e-9)


class ChallengeCommands(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(games.SCHEMA+"""
            CREATE TABLE progress(owner TEXT,name TEXT,stamp TEXT,value TEXT,PRIMARY KEY(owner,name));
            INSERT INTO park_settings VALUES(1,1);
        """)
        self.serial = itertools.count()

    def call(self, op, run=None, modern=True, **extra):
        args = dict(op=op, mode="district", client="desktop", token=str(next(self.serial)))
        if modern:
            args.update(challengeVersion=1,dropTiming=True,hoistSway=True)
        if run:
            args.update(id=run["id"], version=run["version"])
        args.update(extra)
        with self.db:
            state = skyline.command(self.db,"child",3,args,3,True,100,None)
        self.assertEqual(state["challengeVersion"],1)
        return state["city"]["run"]

    def test_tutorial_legacy_and_inherited_anchor_stay_classic(self):
        tutorial = self.call("skyStart",site=0,tutorial=True,fee=0,difficulty="master")
        self.assertNotIn("hookPhase",tutorial)
        self.assertEqual(tutorial["dropTicks"],21)
        self.call("skyLeave",tutorial)
        old = self.call("skyStart",modern=False,site=0,fee=3)
        old = self.call("skyResume",old,difficulty="pro")
        self.assertNotIn("hookPhase",old)
        self.assertEqual(old["balance"]["limit"],.5)
        self.assertRaises(games.Rule,self.call,"skyDrop",old,ticks=0,focus=True)
        self.call("skyLeave",old)
        city=skyline.new_city()
        anchor=skyline.new_run(3,"legacy",None,False,"")
        anchor["floors"]=[dict(offset=.03,card="normal")]*10
        city["landmark"]={k:anchor[k] for k in skyline.ANCHOR_FIELDS}
        with self.db:
            self.db.execute("UPDATE skyline_cities SET state=?",(json.dumps(city),))
        run=self.call("skyStart",site=3,mode="tower",fee=0,difficulty="pro")
        self.assertTrue(run["inherited"])
        self.assertNotIn("hookPhase",run)
        self.assertEqual(run["balance"]["limit"],.5)

    def test_version_gate_resume_and_refund(self):
        for invalid in [dict(modern=False),dict(challengeVersion=True),dict(hoistSway=False),
                        dict(dropTiming=False),dict(difficulty=[]),dict(difficulty="hard")]:
            fields=dict(site=0,fee=3,difficulty="pro")
            fields.update(invalid)
            self.assertRaises(games.Rule,self.call,"skyStart",**fields)
        run=self.call("skyStart",site=0,fee=3,difficulty="pro")
        self.assertEqual(self.db.execute("SELECT value FROM progress").fetchall(),[("3",)])
        self.assertFalse(self.call("skyStatus",modern=False)["control"])
        for op in ["skyDrop","skyResume","skyLeave"]:
            self.assertRaises(games.Rule,self.call,op,run,modern=False,ticks=0)
        self.assertRaises(games.Rule,self.call,"skyResume",run,hoistSway=False)
        self.assertEqual(self.call("skyStatus"),run)
        resumed=self.call("skyResume",run,client="tablet",difficulty="classic")
        self.assertEqual((resumed["difficulty"],resumed["hookPhase"],resumed["focusLeft"]),
                         ("pro",run["hookPhase"],2))
        self.assertRaises(games.Rule,self.call,"skyDrop",resumed,ticks=0)
        self.call("skyLeave",resumed,client="tablet")
        self.assertEqual(self.db.execute("SELECT value FROM progress").fetchall(),[])

    def test_focus_consumed_once_even_on_miss_and_receipt_retry(self):
        r=self.call("skyStart",site=0,fee=3,difficulty="master")
        self.assertRaises(games.Rule,self.call,"skyDrop",r,ticks=0,focus=1)
        self.assertRaises(games.Rule,self.call,"skyDrop",r,ticks=-1,focus=True)
        self.assertEqual(self.call("skyStatus"),r)
        with patch("skyline.simulate",return_value=(.3,0,0)):
            dropped=self.call("skyDrop",r,ticks=0,focus=True,token="lift")
            replay=self.call("skyDrop",r,ticks=0,focus=True,token="lift")
        self.assertEqual(replay,dropped)
        self.assertEqual((dropped["focusLeft"],dropped["lostFloors"]),(0,1))
        r=self.call("skyResume",dropped)
        self.assertRaises(games.Rule,self.call,"skyDrop",r,ticks=0,focus=True)
        with patch("skyline.simulate",return_value=(.01,0,0)):
            r=self.call("skyDrop",r,ticks=0)
        self.assertEqual((r["coins"],r["focusLeft"],r["combo"]),(100,0,1))


if __name__=="__main__":
    unittest.main()
