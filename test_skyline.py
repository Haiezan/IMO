"""Exercise street contracts through the park command path using only crane inputs."""
import itertools
import math
import shutil
import sqlite3
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

import games
import skyline
import skyline_honors


class StreetContracts(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(games.SCHEMA + """
        CREATE TABLE progress(owner TEXT,name TEXT,stamp TEXT,value TEXT,PRIMARY KEY(owner,name));
        INSERT INTO park_settings VALUES(1,1);
        """)
        self.serial = itertools.count()
        self.client = "desktop"
        self.state = None
        clock = patch("time.time", side_effect=itertools.count(10000,10).__next__)
        clock.start()
        self.addCleanup(clock.stop)
        seed = patch("skyline.secrets.randbelow",return_value=17)
        seed.start()
        self.addCleanup(seed.stop)

    def call(self, op, **fields):
        run = self.state["city"]["run"] if self.state else None
        d = dict(op=op,grade=3,client=self.client,token=str(next(self.serial)),
                 id=run and run["id"],version=run and run["version"])
        d.update(fields)
        self.state = games.command(self.db,("student","Student"),d,lambda *_: dict(points=100,redeemed=0))
        return self.state["city"]["run"]

    def start(self, site, **fields):
        return self.call("skyStart", site=site,fee=0,**fields)

    def place(self, wanted="PERFECT", side=0):
        r = self.state["city"]["run"]
        candidates = []
        previous = r["floors"][-1]["offset"] if r["floors"] else 0
        lo,hi=skyline.safe_landing_range(r["floors"])
        for t in range(240):
            offset = skyline.simulate(r,t)[0]
            valid = skyline.grade_offset(offset) == wanted
            if wanted == "exact":
                valid = abs(offset) <= .01
            if wanted in ("left","right"):
                valid = skyline.grade_offset(offset) == "GREAT" and ((offset < 0) == (wanted=="left"))
            if side:
                valid = valid and offset*side>0
            if wanted != "MISS":
                valid = valid and lo<=offset<=hi
            if valid:
                candidates.append((abs(previous+offset),t))
                if wanted=="MISS":
                    break
        if not candidates:
            self.fail("No release tick for "+wanted)
        return self.call("skyDrop",ticks=min(candidates)[1])

    def test_street_collection_is_reachable(self):
        self.start(0)
        for grade in ["GOOD"]*2+["BAD"]*4:
            self.place(grade)
        self.call("skySeal")
        self.start(0)
        for _ in range(3):
            self.place("MISS")
        self.start(0)
        self.place("MISS")
        self.place("MISS")
        for _ in range(10):
            self.place()
        self.start(0)
        for grade in ["left","right","BAD","PERFECT","exact"]+["PERFECT"]*5:
            self.place(grade)
        self.start(1)
        for _ in range(16):
            self.place()
        self.start(2)
        for _ in range(24):
            self.place()
        self.start(2)
        for side in (1,-1,1,-1):
            self.place("BAD",side=side)
        for _ in range(20):
            self.place("PERFECT")
        while self.state["city"]["deliveries"] < 10:
            self.start(0)
            for _ in range(10):
                self.place()
        for site in range(3):
            self.call("skyLight",site=site,color="aqua")
        city=self.state["city"]
        street_badges = set(skyline.BADGES) - {item["id"] for item in skyline.LANDMARKS+skyline.VOYAGE_STATIONS}
        self.assertEqual(len(street_badges),43)
        self.assertEqual(set(city["badges"]) - skyline_honors.CATALOG.keys(), street_badges)
        self.assertIn("P01", city["badges"])
        self.assertEqual(city["record"],72)
        self.assertEqual(city["plots"][1]["stamps"],["达标","质量","技巧"])
        self.assertEqual([p["height"] for p in city["plots"]],[10,16,24])
        self.assertEqual(city["points"],sum(b["value"] for b in city["badges"].values()))

    def test_population_honors_keep_first_record_and_peak_star_without_extra_points(self):
        city = skyline.new_city()
        run = {"earned":[]}
        self.assertFalse(skyline_honors.record(city, 19, run))
        self.assertTrue(skyline_honors.record(city, 20, run))
        self.assertEqual(run["earned"], ["P01"])
        self.assertTrue(skyline_honors.record(city, 480, run))
        points = city["points"]
        self.assertEqual(points, 55)
        self.assertEqual(city["badges"]["P01"]["population"], 20)
        self.assertFalse(skyline_honors.record(city, 719))
        self.assertTrue(skyline_honors.record(city, 720))
        self.assertFalse(skyline_honors.record(city, 720, run))
        self.assertFalse(skyline_honors.record(city, 300))
        self.assertEqual(city["badges"]["P05"]["stars"], 1)
        self.assertEqual(city["points"], points)
        self.assertEqual(run["earned"], list(skyline_honors.CATALOG))

    def test_tutorial_retries_tickets_and_grade_isolation(self):
        self.start(0,tutorial=True)
        for _ in range(3):
            self.place()
        self.call("skySeal")
        self.assertEqual(self.state["city"]["badges"],{})
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=0")
            self.db.execute("INSERT INTO progress VALUES('student','target:3','1','0')")
        with self.assertRaises(games.Rule):
            self.call("skyStart",site=1,fee=3)
        r=self.call("skyStart", site=0,fee=3,token="paid")
        self.call("skyStart",site=0,fee=3,token="paid")
        self.assertEqual(self.state["spent"],3)
        self.call("skyLeave",token="refund")
        self.call("skyLeave",token="refund")
        self.assertEqual(self.state["spent"],0)
        r=self.call("skyStart",site=0,fee=3)
        self.client="tablet"
        self.assertFalse(self.call("skyStatus")["control"])
        with self.assertRaises(games.Rule):
            self.call("skyDrop",ticks=0)
        self.call("skyResume")
        r=self.call("skyDrop",ticks=2,token="one-floor")
        log=list(r["log"])
        self.call("skyDrop",ticks=2,token="one-floor")
        self.assertEqual(self.state["city"]["run"]["log"],log)
        self.call("skyLeave")
        self.assertEqual(self.state["spent"],3)
        self.call("skyStatus",grade=4)
        self.assertIsNone(self.state["city"]["run"])
        self.assertEqual(self.state["city"]["badges"],{})

    def test_tower_unlock_continuous_round_and_independent_records(self):
        self.assertEqual(self.start(3)["site"],3)
        self.call("skyLeave")
        self.start(0,tutorial=True)
        for _ in range(3):
            self.place()
        self.call("skySeal")
        self.assertTrue(self.state["towerSite"]["open"])
        with self.assertRaises(games.Rule):
            self.start(3,strong=True)
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=0")
            self.db.execute("INSERT INTO progress VALUES('student','target:3','1','0')")
        r=self.call("skyStart",site=3,fee=3)
        tower_id=r["id"]
        for _ in range(19):
            self.place()
        self.place("MISS")
        self.place("MISS")
        for n in range(20,42):
            r=self.place()
            self.assertEqual((r["id"],len(r["floors"]),r["chances"],r["phase"]),(tower_id,n,1,"play"))
            if n==20:
                self.client="new-device"
                self.call("skyResume")
        self.assertEqual(self.state["spent"],3)
        r=self.place("MISS")
        self.assertEqual((r["reason"],r["residents"]),("stop",328))
        self.assertEqual(self.state["city"]["towerRecords"]["floors"],dict(floors=41,residents=328))
        r=self.call("skyStart",site=3,fee=3)
        self.assertEqual((r["floors"],r["residents"],r["chances"]),([],0,3))
        for _ in range(42):
            r=self.state["city"]["run"]
            # Keep the lower-occupancy tower over its foundation.
            top=r["balance"]["top"]
            tick=next(t for t in range(348) if .16<abs(off:=skyline.simulate(r,t)[0])<.25
                      and (off<0)==(top>0))
            r=self.call("skyDrop",ticks=tick)
            if r["offer"]:
                self.call("skySupply",kind=r["offer"][0],slot=0)
        self.call("skyLeave")
        records=self.state["city"]["towerRecords"]
        self.assertEqual(records["floors"]["floors"],42)
        self.assertEqual(records["residents"],dict(floors=41,residents=328))

    def test_old_anchor_transfers_once_and_correction_matches_windows(self):
        import json
        city=skyline.new_city()
        city["tutorialComplete"]=True
        previous=skyline.new_run(3,"old",None,False,"")
        previous.update(floors=[dict(offset=d,card="normal") for d in [0]*17+[.16]*3],chances=1)
        city["landmark"]={k:previous[k] for k in skyline.ANCHOR_FIELDS}
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
        r=self.start(3)
        self.assertEqual((r["residents"],r["chances"],r["lostFloors"]),(148,1,2))
        lo,hi=r["balance"]["zone"]
        tick=next(t for t in range(240) if lo<=skyline.simulate(r,t)[0]<=hi)
        r=self.call("skyDrop",ticks=tick,token="steady")
        self.assertTrue(r["floors"][-1]["steadied"])
        self.assertTrue(r["log"][-1]["steadied"])
        self.assertEqual(r["residents"],154)
        self.assertIsNone(self.state["city"].get("landmark"))
        self.assertEqual(self.call("skyDrop",ticks=tick,token="steady")["residents"],154)
        self.assertEqual(self.place("MISS")["reason"],"stop")
        self.assertFalse(self.start(3)["floors"])

    def test_landmark_sway_tracks_geometry_height_and_installed_engineering(self):
        run=skyline.new_run(3,self.client,None,False,"")
        def sweep(offsets,brace=0,damper=0):
            run.update(floors=[dict(offset=d,card="normal") for d in offsets],brace=brace,damper=damper)
            return [skyline.simulate(run,t)[1] for t in range(720,1081,12)]

        upright_excursion=max(map(abs,sweep([0]*24)))
        self.assertGreater(upright_excursion,.10)
        self.assertLess(upright_excursion,.12)
        right=[.12]*24
        def span(values):
            return max(values)-min(values)
        baseline=sweep(right)
        self.assertAlmostEqual(skyline.building_balance(run)["center"],1.50)
        left=sweep([-.12]*24)
        self.assertAlmostEqual(span(baseline),span(left),delta=.01)
        self.assertGreater(sum(baseline),sum(left))
        self.assertGreater(span(baseline),span(sweep([.12]*12)))
        self.assertGreater(span(sweep([.4]+[0]*23)),span(sweep([.4]+[0]*7)))
        braced=sweep(right,brace=1)
        damped=sweep(right,damper=1)
        self.assertAlmostEqual(span(braced),span(baseline),delta=.01)
        self.assertAlmostEqual(span(damped)/span(baseline),.85,delta=.01)
        def midpoint(samples):
            return (max(samples)+min(samples))/2
        self.assertAlmostEqual(midpoint(braced)/midpoint(baseline),.85,delta=.02)
        self.assertAlmostEqual(midpoint(damped),midpoint(baseline),delta=.01)
        corrected=sweep([.12]*12+[-.36]*12)
        self.assertAlmostEqual(skyline.building_balance(run)["center"],-.06)
        # The top has overshot 2.88 widths to the LEFT. A nearly centred mass
        # must not conceal this large overhang.
        self.assertGreater(span(corrected),span(baseline)*.75)

    def test_foundation_hook_and_twenty_storey_recovery(self):
        centered=skyline.new_run(3,self.client,None,False,"")
        def floors(offsets):
            return [dict(offset=d,card="normal") for d in offsets]
        centered["floors"]=floors([0]*20)
        leaning=dict(centered,floors=floors([0]*14+[.25]*6))
        period=round(60*skyline.TOWER_SITE["period"])
        def window(run):
            ticks=range(4*period,6*period)
            samples=[skyline.simulate(run,t) for t in ticks]
            top=skyline.building_balance(run)["top"]
            roof=[s[1] for s in samples]
            return (max(roof)-min(roof),sum(abs(s[0])<=skyline.LANDING_LIMIT for s in samples),
                    [offset+top+x for offset,x,_ in samples])
        straight_span,straight_hits,straight_track=window(centered)
        bent_span,bent_hits,bent_track=window(leaning)
        self.assertGreater(bent_span,straight_span*5)
        self.assertLess(bent_hits,.65*straight_hits)
        for a,b in zip(straight_track,bent_track):
            self.assertAlmostEqual(a,b,places=8)
        # The original 1.5-width overhang includes a triple over the limit. Use a
        # standing tower with five small offsets to exercise recovery.
        leaning["floors"]=floors([0]*15+[.15]*5)
        leaning["residents"]=skyline.residents(leaning["floors"])
        population=leaning["residents"]
        bent_span,_,_=window(leaning)
        city=skyline.new_city()
        for _ in range(3):
            balance=skyline.building_balance(leaning)
            lo,hi=balance["zone"]
            valid=[(abs(offset+.15),t) for t in range(2*period)
                   if lo<=(offset:=skyline.simulate(leaning,t)[0])<=hi]
            self.assertTrue(valid,"no correction window within two hook cycles")
            skyline.drop(city,leaning,min(valid)[1],"normal")
            self.assertTrue(leaning["floors"][-1]["steadied"])
            self.assertLess(skyline.building_balance(leaning)["top"],balance["top"])
            next_span,_,_=window(leaning)
            self.assertLess(next_span,bent_span)
            bent_span=next_span
            if leaning["offer"]:
                leaning["offer"]=[]
        self.assertLess(bent_span,.5)
        self.assertEqual((leaning["residents"],leaning["chances"]),(population+18,3))

    def test_period_of_twenty_storey_towers_and_six_corrective_lifts(self):
        run=skyline.new_run(3,self.client,None,False,"")
        city=skyline.new_city()
        run.update(ready=0,floors=[dict(offset=0,card="normal") for _ in range(20)])
        def period(balance):
            return math.tau/(60*balance["phaseStep"])
        centered=period(skyline.building_balance(run))
        self.assertAlmostEqual(centered,5.8)
        for floor in run["floors"]:
            floor["offset"]=.10
        run["residents"]=skyline.residents(run["floors"])
        balance=skyline.building_balance(run)
        self.assertGreater(period(balance),centered+.6)
        for n in range(21,27):
            lo,hi=balance["safe"]
            options=[(abs(off+.15),t) for t in range(660)
                     if max(-.24,lo)<=(off:=skyline.simulate(run,t)[0])<=min(-.025,hi)]
            self.assertTrue(options)
            tick=min(options)[1]
            expected_phase=(balance["phaseStart"]+(tick+run["dropTicks"])*balance["phaseStep"]) % math.tau
            skyline.drop(city,run,tick,"normal")
            self.assertEqual((len(run["floors"]),run["lostFloors"]),(n,0))
            updated=skyline.building_balance(run)
            self.assertAlmostEqual(updated["phaseStart"],expected_phase)
            self.assertLess(period(updated),period(balance))
            self.assertLess(updated["top"],balance["top"])
            balance=updated

    def test_legacy_sway_phase_advances_on_miss(self):
        run=skyline.new_run(3,self.client,None,False,"")
        run.update(clock=5317,ready=0,floors=[dict(offset=.1,card="normal")]*20)
        run.pop("dropTicks")
        run.pop("driftTime")
        balance=skyline.building_balance(run)
        legacy=(math.radians(run["seed"])/2+5317*math.tau/(60*5.8)) % math.tau
        self.assertAlmostEqual(balance["phaseStart"],legacy)
        tick=next(t for t in range(120) if abs(skyline.simulate(run,t)[0])>.50)
        skyline.drop(skyline.new_city(),run,tick,"normal")
        self.assertEqual(run["lostFloors"],1)
        self.assertAlmostEqual(skyline.building_balance(run)["phaseStart"],
                               (legacy+(tick+21)*balance["phaseStep"]) % math.tau)

    def test_drop_timing_follows_controller_and_tutorial(self):
        run = self.start(0, dropTiming=True, hoistSway=True)
        self.assertEqual((run["dropTicks"], run["driftTime"]), (27,.09))
        self.assertTrue(run["balance"]["suspension"])
        self.client = "older-tablet"
        run = self.call("skyResume")
        self.assertEqual((run["dropTicks"], run["driftTime"]), (21,.07))
        self.assertIsNone(run["balance"]["suspension"])
        self.client = "new-tablet"
        run = self.call("skyResume", dropTiming=True)
        self.assertEqual((run["dropTicks"], run["driftTime"]), (27,.09))
        self.assertIsNone(run["balance"]["suspension"])
        run = self.call("skyResume", dropTiming=True, hoistSway=True)
        self.assertTrue(run["balance"]["suspension"])
        self.call("skyLeave")
        run = self.start(0, tutorial=True, dropTiming=True, hoistSway=True)
        self.assertEqual((run["dropTicks"], run["driftTime"]), (21,.07))
        self.assertFalse(run["hoistSway"])
        self.assertEqual(skyline.simulate(run,78)[0],0)

    def test_first_lift_wind_pushes_the_load_over_a_fixed_foundation(self):
        run=skyline.new_run(3,"child",None,False,"")
        calm=skyline.simulate(run,0)[0]
        for speed in (-15,-10,5,15):
            windy=dict(run,windSpeed=speed)
            offset,x,v=skyline.simulate(windy,0)
            self.assertEqual((x,v),(0,0))
            # Releasing immediately isolates the constant wind acceleration in flight.
            drift=.5*skyline.SUSPENSION["windDrag"]*speed*abs(speed)*.45**2
            self.assertAlmostEqual(offset-calm,drift)
            # After hanging in the wind, its displacement and velocity also contribute.
            self.assertGreater(abs(skyline.simulate(windy,48)[0]-skyline.simulate(run,48)[0]),abs(drift))

    @unittest.skipUnless(shutil.which("node"), "Node is needed to compare the browser and host")
    def test_browser_and_host_agree_on_windy_landing_offsets(self):
        import json
        cases=[]
        ticks=[0,13,32,59,60,96,240,3600,9]
        for site,n,speed,sway in [(0,0,0,True),(1,6,0,True),(2,8,0,True),(2,14,0,True),
                                  (3,0,-15,True),(3,45,15,True),(3,10,5,False)]:
            r=skyline.new_run(site,"child",None,False,"",hoist_sway=sway)
            r.update(windSpeed=speed,clock=89763,seed=221,damage=19,brace=1,damper=1,
                     floors=[dict(offset=.08,card="normal") for _ in range(n)])
            r["balance"]=skyline.building_balance(r)
            cases.append(r)
        script="""
          const fs=require('node:fs'), vm=require('node:vm');
          const {runs,ticks,period}=JSON.parse(fs.readFileSync(0,'utf8'));
          const api=vm.createContext({});
          vm.runInContext(fs.readFileSync('dist/client/skyline.js','utf8'),api);
          const results=runs.map(run=>{
            const step=api.skyStepper(run,period);
            return ticks.map(t=>{
              const move=step(t),contact=step(t+run.dropTicks);
              return [api.skyLandingOffset(run,move,contact),move.hook-move.trolley,move.windDrift];
            });
          });
          console.log(JSON.stringify(results));
        """
        stdout=subprocess.check_output(["node","-e",script],cwd=Path(__file__).parent,
            input=json.dumps(dict(runs=cases,ticks=ticks,period=skyline.HOOK_PERIOD)).encode())
        samples=json.loads(stdout)
        for run,group in zip(cases,samples):
            for t,(offset,sway,drift) in zip(ticks,group):
                self.assertAlmostEqual(offset,skyline.simulate(run,t)[0],delta=1.1e-9)
                if not run["hoistSway"]:
                    self.assertEqual((sway,drift),(0,0))
        self.assertGreater(max(abs(s[1]) for s in samples[0]),.04)
        self.assertGreater(samples[2][0][2],0)  # Gust starts during flight.
        self.assertLess(samples[3][0][2],0)
        self.assertEqual(samples[3][4][2],0)    # Gust has passed.

    def test_new_builds_share_crane_in_calm_weather(self):
        runs=[]
        for site in range(4):
            run=skyline.new_run(site,"child",None,False,"")
            run.update(floors=[dict(offset=.25,card="normal"),dict(offset=.2,card="normal")],
                       seed=181,clock=132,x=.13,v=-.07,trolley=0.)
            runs.append(run)
            self.assertEqual(skyline.building_balance(run)["zone"], [-.24,-.12])
        self.assertEqual({s["period"] for s in (*skyline.SITES,skyline.TOWER_SITE)}, {2.7})
        for tick in [0,32,76,190]:
            self.assertEqual(len({skyline.simulate(run,tick) for run in runs}),1)

    def test_correction_windows_in_contracts_and_windy_leaning_towers(self):
        for site,n,side,wind in [(0,4,1,0),(1,12,1,8),(2,14,-1,-12),
                                 (3,65,-1,-15),(3,65,1,15),(3,65,1,-15),(3,65,-1,15)]:
            for seed in [17,132,258]:
                with self.subTest(site=site,n=n,side=side,wind=wind,seed=seed):
                    run=skyline.new_run(site,"child",None,False,"")
                    run.update(seed=seed,windSpeed=wind,clock=n*110,age=6,
                               floors=[dict(offset=side*.10,card="normal") for _ in range(n)],
                               brace=min(2,(n+4)//8),damper=min(2,n//8))
                    balance=skyline.building_balance(run)
                    run["trolley"]=balance["trolleyGoal"]
                    lo,hi=balance["zone"]
                    self.assertTrue(any(lo<=skyline.simulate(run,t)[0]<=hi
                                        for t in range(round(2*60*skyline.HOOK_PERIOD))))

    def test_three_floor_collapse_and_left_recovery_through_park(self):
        import json
        city=skyline.new_city()
        for plot in city["plots"]:
            plot["stamps"]=["达标"]
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
        def lift(offset, **fields):
            with patch("skyline.simulate",return_value=(offset,0,0)):
                return self.call("skyDrop",ticks=0,**fields)
        for speed in (0,15,-15):
            for offset,collapse in ((.17,True),(-.20,False),(-.06,False),(-.059999999,True)):
                with self.subTest(wind=speed,third=offset):
                    self.start(3,windSpeed=speed)
                    for d in [0,-.20,.28,.28]:
                        before=lift(d)
                    self.assertEqual(before["balance"]["safe"],[-.5,-.06])
                    token=f"third-{speed}-{offset}"
                    run=lift(offset,token=token)
                    if collapse:
                        self.assertEqual((run["log"][-1]["collapsed"],run["log"][-1]["support"]),(3,2))
                        self.assertEqual((len(run["floors"]),run["lostFloors"],run["phase"]),(2,3,"done"))
                        self.assertEqual(run["residents"],skyline.residents(run["floors"]))
                        self.assertEqual(lift(offset,token=token)["lostFloors"],3)
                    else:
                        self.assertEqual((len(run["floors"]),run["lostFloors"],run["phase"]),(5,0,"play"))
                        self.assertEqual(run["residents"],skyline.residents(run["floors"]))
                        self.call("skyLeave")

    def test_single_miss_precedes_triple_and_both_limits_are_inclusive(self):
        for side in [-1,1]:
            run=skyline.new_run(3,self.client,None,False,"")
            city=skyline.new_city()
            def lift(offset):
                with patch("skyline.simulate",return_value=(side*offset,0,0)):
                    skyline.drop(city,run,0,"normal")
            lift(.50)
            lift(.50)
            self.assertEqual(skyline.safe_landing_range(run["floors"]),[-side*.5]*2)
            lift(.500000001)
            self.assertEqual((run["lostFloors"],len(run["floors"]),run["phase"]),(1,2,"play"))
            lift(-.50)
            self.assertEqual((len(run["floors"]),run["lostFloors"]),(3,1))
            lift(.50)
            lift(.50)
            lift(.01)
            self.assertEqual((len(run["floors"]),run["lostFloors"],run["phase"]),(3,4,"done"))

    def test_large_overhang_alone_cannot_collapse_tower(self):
        for wind in (0,15,-15):
            run=skyline.new_run(3,self.client,None,False,"")
            run["windSpeed"]=wind
            with patch("skyline.simulate",return_value=(.10,0,0)):
                city=skyline.new_city()
                for _ in range(20):
                    skyline.drop(city,run,0,"normal")
                    run["offer"]=[]
            balance=skyline.building_balance(run)
            self.assertAlmostEqual(balance["top"],2)
            self.assertEqual((len(run["floors"]),run["lostFloors"],balance["safe"]),(20,0,[-.5,.3]))

    def test_street_contracts_apply_shared_limits_before_roof_delivery(self):
        import json
        city=skyline.new_city()
        for plot in city["plots"]:
            plot["stamps"]=["达标"]
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
        def lift(offset, **fields):
            with patch("skyline.simulate",return_value=(offset,0,0)):
                r=self.call("skyDrop",ticks=0,**fields)
            if r["offer"]:
                r=self.call("skySupply",kind=None)
            return r
        for site in range(3):
            target=skyline.SITES[site]["target"]
            self.start(site)
            lift(.50)
            lift(-.50)
            r=lift(.500000001)
            self.assertEqual((r["lostFloors"],len(r["floors"])),(1,2))
            for _ in range(target-6):
                lift(0)
            # Final lift: the pair forces at least 6% left to seal the roof.
            lift(-.20)
            lift(.28)
            r=lift(.28)
            self.assertEqual(r["balance"]["safe"],[-.50,-.06])
            token=f"failed-roof-{site}"
            r=lift(-.059999999,token=token)
            self.assertEqual((r["phase"],r["reason"],r["lostFloors"]),("done","stop",4))
            self.assertEqual((r["log"][-1]["collapsed"],len(r["floors"])),(3,target-3))
            self.assertEqual(self.state["city"]["plots"][site]["height"],0)
            self.assertEqual(self.call("skyDrop",ticks=0,token=token)["lostFloors"],4)
            self.start(site)
            for offset in [0]*(target-4)+[-.20,.28,.28,-.06]:
                r=lift(offset)
            self.assertEqual((r["reason"],r["lostFloors"],len(r["floors"])),("target",0,target))
            self.assertEqual(self.state["city"]["plots"][site]["height"],target)

    def test_street_quality_damage_is_independent_of_floor_loss(self):
        self.start(0)
        for side in [1,-1]*3:
            self.place("BAD",side=side)
        r=self.call("skyStatus")
        self.assertEqual((r["damage"],r["lostFloors"],r["phase"]),(100,0,"play"))
        r=self.call("skySeal")
        self.assertEqual((r["reason"],len(r["floors"])),("early",6))

    def test_scene_clock_merges_active_play_without_offline_or_double_time(self):
        def clock(wall, proposed=None):
            with patch("time.time_ns",return_value=wall*1_000_000):
                return skyline.scene_clock(self.db,"student",3,proposed)
        self.assertEqual(clock(1000),0)
        self.assertEqual(clock(6000,5000),5000)
        self.assertEqual(clock(6000,5000),5000)
        self.assertEqual(clock(7000,3000),5000)
        self.assertEqual(clock(7000,40000),6000)
        self.assertEqual(clock(9_000_000),6000)
        self.assertEqual(clock(9_001_000,7000),7000)

    def test_height_views_follow_valid_landings_and_survive_the_season(self):
        city=skyline.new_city()
        for season in (0,2,2):
            run=skyline.new_run(3,"photo",None,False,"")
            city["sceneMs"]=season*480000+73000
            for n in range(1,25):
                with patch("skyline.simulate",return_value=(0,0,0)):
                    skyline.drop(city,run,0,"normal")
                run["offer"]=[]
                if n in (1,10,16,24):
                    badge=city["badges"]["H0"+str((1,10,16,24).index(n)+1)]
                    view=badge["views"][str(season)]
                    self.assertEqual((view["ms"],len(view["floors"]),view["site"]),(city["sceneMs"],n,3))
        self.assertEqual(set(city["badges"]["H04"]["views"]),{"0","2"})

    def test_skyline_landmarks_follow_settled_floors_and_continue(self):
        import json
        city = skyline.new_city()
        city["tutorialComplete"] = True
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)", ("student",3,json.dumps(city)))
        run = self.start(3)
        run_id = run["id"]
        expected = {110:["H12"],141:["H05"],148:["H13"],156:["H06"],164:["H07"],
                    177:["H08"],200:["H09","H10"],211:["H11"],212:["H14"],276:["H15"]}
        with patch("skyline.simulate",return_value=(0,0,0)):
            for n in range(1,278):
                token = "lift-"+str(n)
                before = self.state["city"]["points"]
                run = self.call("skyDrop",ticks=0,token=token)
                if n > 60:
                    self.assertEqual(self.state["captured"],expected.get(n,[]))
                if n in (199,275):
                    self.assertFalse(set(expected[n+1]) & self.state["city"]["badges"].keys())
                if n in (200,276):
                    city = self.state["city"]
                    self.assertEqual(city["points"]-before,20 if n==200 else 25)
                    if n==200:
                        self.assertEqual(city["badges"]["H10"]["views"]["0"],{"shared":"H09"})
                        self.assertEqual(len(city["badges"]["H09"]["views"]["0"]["offsets"]),200)
                    for op in ("skyDrop","skyStatus","skyResume"):
                        run = self.call(op,ticks=0,token=token if op=="skyDrop" else str(next(self.serial)))
                        self.assertEqual(self.state["captured"],[])
                        self.assertEqual(self.state["city"]["points"],city["points"])
                        self.assertEqual(len(run["floors"]),n)
                if run["offer"]:
                    self.call("skySupply",kind=run["offer"][0],slot=0)
        self.assertEqual((run["id"],run["phase"],len(run["floors"])),(run_id,"play",277))

    def test_failed_landmarks_and_seasonal_double_portrait(self):
        for n,ids in ((200,["H09","H10"]),(276,["H15"])):
            city = skyline.new_city()
            for offset,last in ((.51,0),(.25,.14)):
                run = skyline.new_run(3,self.client,None,False,"")
                run["floors"] = [dict(card="normal",offset=0) for _ in range(n-3)]
                run["floors"].extend([dict(card="normal",offset=last) for _ in range(2)])
                with patch("skyline.simulate",return_value=(offset,0,0)):
                    skyline.drop(city,run,0,"normal")
                self.assertFalse(set(ids) & city["badges"].keys())
                self.assertEqual(run["lostFloors"],1 if last==0 else 3)
            for season,expected in ((0,ids),(0,[]),(1,ids)):
                run = skyline.new_run(3,self.client,None,False,"")
                run["floors"] = [dict(card="normal",offset=0) for _ in range(n-1)]
                city["sceneMs"] = season*480000
                with patch("skyline.simulate",return_value=(0,0,0)):
                    self.assertEqual(skyline.drop(city,run,0,"normal"),expected)
                self.assertEqual(city["points"],sum(b["value"] for b in city["badges"].values()))
            self.assertEqual(set(city["badges"][ids[0]]["views"]),{"0","1"})

    def voyage(self, op, **fields):
        trip=self.state["city"].get("voyage")
        fields={"tripId":trip and trip["id"], "tripVersion":trip and trip["version"], **fields}
        self.call("skyVoyage"+op,**fields)
        return self.state["city"]["voyage"]

    def dock(self, miss=False, **fields):
        trip=self.state["city"]["voyage"]
        period=self.state["voyageStations"][trip["station"]]["period"]
        phase=math.radians(trip["seed"]+137*(trip["modules"]+trip["misses"]))
        offsets=[abs(1.18*math.sin(phase+math.tau*t/period)+trip.get("drift",0)/100) for t in range(period)]
        tick=next(t for t,offset in enumerate(offsets) if (offset>.7 if miss else offset<.05))
        return self.voyage("Dock",ticks=tick,**fields)

    def test_rooftop_unlock_station_delivery_and_tower_resume(self):
        import json
        city=skyline.new_city()
        run=city["run"]=skyline.new_run(3,self.client,None,False,"")
        run.update(floors=[dict(offset=0,card="normal") for _ in range(275)],residents=1900)
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
        self.call("skyStatus")
        with self.assertRaises(games.Rule):
            self.voyage("Start",station=0,fee=0)
        with patch("skyline.simulate",return_value=(.7,0,0)):
            self.call("skyDrop",ticks=0)
        self.assertFalse(self.state["voyageOpen"])
        with patch("skyline.simulate",return_value=(0,0,0)):
            tower=self.call("skyDrop",ticks=0)
        self.assertTrue(self.state["voyageOpen"])
        self.assertEqual((len(tower["floors"]),tower["residents"]),(276,1908))
        with self.assertRaises(games.Rule):
            self.voyage("Start",station=1,fee=0)
        for i,station in enumerate(self.state["voyageStations"]):
            trip=self.voyage("Start",station=i,fee=0)
            start=trip["scaleMm"]
            for k in range(1,9):
                self.assertNotIn(station["id"],self.state["city"]["badges"])
                if k==8:
                    self.client="tablet" if self.client=="desktop" else "desktop"
                    self.call("skyStatus")
                    with self.assertRaises(games.Rule):
                        self.dock()
                    self.voyage("Resume")
                token=str(next(self.serial))
                trip=self.dock(token=token)
                self.assertEqual((trip["scaleMm"],trip["modules"]),(start+(station["mm"]-start)*k//8,k))
                if k==8:
                    self.assertEqual(self.state["city"]["badges"][station["id"]]["scaleMm"],station["mm"])
                    points=self.state["city"]["points"]
                    self.voyage("Dock",ticks=0,token=token)
                    self.assertEqual(self.state["city"]["points"],points)
            self.assertEqual(trip["phase"],"delivered")
        stored=self.call("skyResume")
        for key in ("id","floors","residents","log","damage","lostFloors","inv","clock","trolley"):
            self.assertEqual(stored[key],tower[key],key)
        with patch("skyline.simulate",return_value=(0,0,0)):
            tower=self.call("skyDrop",ticks=0)
        self.assertEqual((len(tower["floors"]),tower["residents"]),(277,1916))
        self.call("skyLeave")
        self.assertTrue(self.state["voyageOpen"])
        points=self.state["city"]["points"]
        trip=self.voyage("Start",station=8,fee=0)
        for k in range(8):
            following=trip["nextDrift"]
            trip=self.dock()
            if k<7:self.assertEqual(trip["drift"],following)
        self.assertEqual(self.state["city"]["points"],points)

    def test_sky_forecast_moves_the_same_release_across_docking_limit(self):
        import json
        city=skyline.new_city()
        city["peak"]=828
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
        self.call("skyStatus")
        with self.assertRaises(games.Rule):
            self.voyage("Start",station=5,fee=0)
        skyline.grant_badge(city,"H20",station=4,modules=8,scaleMm=8848860,run="old",sceneMs=0)
        with self.db:
            self.db.execute("UPDATE skyline_cities SET state=?",(json.dumps(city),))
        with patch("skyline.secrets.randbelow",return_value=0):
            trip=self.voyage("Start",station=5,fee=0)
        self.assertEqual(trip["drift"],18)
        self.assertNotIn("nextDrift",trip)
        trip=self.voyage("Dock",ticks=11,drift=-18)
        right=trip["contact"]
        self.assertEqual((trip["mark"],trip["misses"],trip["modules"]),("MISS",1,0))
        self.dock(miss=True)
        self.dock(miss=True)
        with patch("skyline.secrets.randbelow",return_value=180):
            trip=self.voyage("Start",station=5,fee=0)
        self.assertEqual(trip["drift"],-18)
        trip=self.voyage("Dock",ticks=98)
        left=trip["contact"]
        self.assertEqual((trip["mark"],trip["misses"],trip["modules"]),("GOOD",0,1))
        self.assertEqual(right["release"],left["release"])
        self.assertAlmostEqual(right["offset"]-left["offset"],.36)
        for sample in (right,left):
            self.assertAlmostEqual(sample["offset"],sample["release"]+sample["drift"]/100)

    def test_legacy_rooftop_misses_and_paid_restart(self):
        import json
        city=skyline.new_city()
        city["peak"]=828
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("student",3,json.dumps(city)))
            self.db.execute("UPDATE park_settings SET entertainment=0")
            self.db.execute("INSERT INTO progress VALUES('student','target:3','1','0')")
        self.call("skyStatus")
        fee=self.state["fee"]
        trip=self.voyage("Start",station=0,fee=fee,token="launch")
        self.voyage("Start",station=0,fee=fee,token="launch")
        self.voyage("Resume")
        self.assertEqual(self.state["spent"],fee)
        with self.assertRaises(games.Rule):
            self.voyage("Dock",ticks=1,tripVersion=trip["version"]-1)
        for count in range(1,4):
            trip=self.dock(miss=True)
            self.assertEqual((trip["modules"],trip["misses"]),(0,count))
        self.assertEqual(trip["phase"],"failed")
        self.assertNotIn("H16",self.state["city"]["badges"])
        with self.assertRaises(games.Rule):
            self.voyage("Dock",ticks=0)
        trip=self.voyage("Start",station=0,fee=fee)
        self.assertEqual((trip["modules"],trip["misses"]),(0,0))
        self.assertEqual(self.state["spent"],fee*2)
        self.call("skyStatus",grade=4)
        self.assertFalse(self.state["voyageOpen"])

    def test_thresholds_and_documented_payout(self):
        for offset,mark in ((.05,"PERFECT"),(.15,"GREAT"),(.35,"GOOD"),(.6,"BAD"),(.601,"MISS")):
            self.assertEqual(skyline.grade_offset(-offset),mark)
            self.assertEqual(skyline.grade_offset(offset),mark)
        self.start(0)
        # These offsets alternate sides without earning a corrective bonus.
        for offset in [0,0,0,.1,-.21,.1,-.21,.1,.37,-.30]:
            with patch("skyline.simulate", return_value=(offset,0,0)):
                r=self.call("skyDrop",ticks=0)
        self.assertEqual((r["damage"],r["payout"],r["stamps"]),(22,710,["达标","技巧"]))

    def test_original_plot_upgrades_windows_at_equal_height_without_height_badge(self):
        def finish(count, mark):
            self.start(0)
            for _ in range(count):
                run=self.place(mark)
            if run["phase"]=="play":
                self.call("skySeal")
            return self.state["city"]["plots"][0]["contract"], self.state["district"]["population"]

        original,people=finish(10,"GOOD")
        self.assertEqual(people,20)
        self.assertEqual(finish(6,"PERFECT"),(original,20))
        improved,people=finish(10,"PERFECT")
        self.assertNotEqual(improved,original)
        self.assertEqual(people,40)
        self.assertEqual(self.state["city"]["run"]["populationGain"],20)
        self.assertNotIn("D07",self.state["city"]["badges"])
        self.assertEqual(finish(10,"GOOD"),(improved,40))

    def test_district_finds_owned_lot_after_another_device_moves_the_page_boundary(self):
        self.start(0)
        for _ in range(10):
            self.place()
        # Populate a long user's street, then buy the boundary-crossing parcel
        # through the real second device with coins earned in the contract.
        with self.db:
            self.db.executemany("INSERT INTO skyline_lots(owner,grade,lot,site) VALUES('student',3,?,0)",
                                ((n,) for n in range(1, 10001)))
        self.call("skyDistrict", focusLot=1)
        stale_page = self.state["district"]["page"]
        self.assertEqual(stale_page, 1249)
        self.client = "tablet"
        self.call("skyBuyLot", lot=10001, site=0, cost=600)
        self.client = "desktop"
        self.call("skyDistrict", page=stale_page)
        self.assertNotIn(1, [lot["lot"] for lot in self.state["district"]["lots"]])
        self.call("skyDistrict", page=stale_page, focusLot=1)
        district = self.state["district"]
        self.assertEqual((district["page"], [lot["lot"] for lot in district["lots"]]), (1250, [1]))
        for invalid in (None, True, 0, -1, 10002, 2**100, "1", 1.5):
            with self.subTest(invalid=invalid), self.assertRaises(games.Rule):
                self.call("skyDistrict", focusLot=invalid)
        with self.assertRaises(games.Rule):
            self.call("skyDistrict", grade=4, focusLot=1)

    def test_wind_contracts_reward_corrective_landing_without_perfect_combo(self):
        for site, version in ((0,2),(0,3),(1,1),(1,2),(2,2),(3,1)):
            with self.subTest(site=site,version=version):
                run=skyline.new_run(site,"local",None,False,"")
                run.update(rules=version,damage=20,combo=2,ready=0,
                           floors=[dict(offset=.25,card="normal"),dict(offset=.2,card="normal")])
                balance=skyline.building_balance(run)
                corrected=site==3 or version>=3 or (site in (1,2) and version==2)
                self.assertEqual(balance["zone"],[-.24,-.12] if corrected else None)
                with patch("skyline.simulate",return_value=(-.2,.1,1)):
                    skyline.drop(skyline.new_city(),run,0,"normal")
                self.assertEqual(run["combo"],0)
                self.assertEqual(run["log"][-1].get("steadied",False),corrected)
                self.assertEqual(run["damage"],16 if corrected else 20)
                self.assertEqual(run["coins"],0 if site==3 else 60 if corrected else 30)
                self.assertAlmostEqual(run["v"],.6 if corrected else .91)
