"""Deterministic operations, route and account contract checks."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import games
import growth_awards
import lan
import metro
import metro_city as city
import metro_network as net
import metro_sim as sim
from park_rules import Rule


def plan(s):
    """One affordable network for each scenario on the reference seed."""
    lv = s["level"]
    groups = [[0,2,1,3]] if lv == 1 else [[0,2,1,3,4]] if lv == 2 else [[0,2,1,5],[2,6,4,3]]
    if lv >= 4:
        groups[0].insert(2, 7)
    if lv >= 5:
        groups[1].insert(1, 8)
    if lv >= 6:
        groups[0].append(9)
    if lv >= 7:
        groups.append([0,1,10])
    if lv >= 8:
        groups.append([0,12,11,3]+list(range(13, min(16,len(s["places"])))))
    if lv == 10:
        groups.append([3,16,17,18,19,20])
    for i, group in enumerate(groups):
        net.edit(s, dict(action="line", stops=group, loop=lv==6 and i==0, speed=1+int(lv>=8 and i!=2),
                         peak=lv>=8, express=i==2, count=1+int(lv>=5), bridge=i==0, cars=1+int(lv>=6)))
    for a in [2,0,3] if lv>=9 else [2] if lv>=3 else []:
        net.edit(s, dict(action="hub",stop=a))
    if lv >= 8:
        for i,p in enumerate(s["places"]):
            if p["kind"] == 0:
                net.edit(s, dict(action="expand",stop=i))


class Simulation(unittest.TestCase):
    def test_ten_solvable_challenges_and_population_conservation(self):
        for lv in range(1,11):
            with self.subTest(level=lv):
                s = city.new_city(dict(mode="challenge",level=lv),154)
                plan(s)
                routes = None
                for _ in range(350):
                    routes = sim.tick(s,routes)
                    aboard = sum(f[5] for f in sim.frame(s))
                    self.assertEqual(s["generated"], aboard+sum(g[2] for g in s["wait"])+s["delivered"]+s["lost"])
                    self.assertTrue(all(f[5] <= f[6] for f in sim.frame(s)))
                    if s["end"]:
                        break
                self.assertEqual(s["end"], "通关")
                self.assertGreater(sim.view(s)["stars"], 0)

    def test_hub_required_and_replanning(self):
        s = city.new_city(dict(mode="tutorial"),42)
        s["wait"] = [[0,3,6,0,0,0,0,0,0]]
        for group in [[0,1],[1,3]]:
            net.edit(s,dict(action="line", stops=group))
        self.assertIsNone(net.Routes(s).plan(0,3))
        net.edit(s,dict(action="hub",stop=1))
        self.assertEqual(net.Routes(s).plan(0,3), (0,1,1,1,False))
        for _ in range(55):
            sim.tick(s)
        self.assertGreaterEqual(s["transfers"],6)
        net.edit(s,dict(action="remove",id=1))
        self.assertIsNone(net.Routes(s).plan(0,3))

    def test_train_capacity_and_rerouting(self):
        s = city.new_city(dict(mode="tutorial"),47)
        s["wait"][0][2] = 20
        net.edit(s,dict(action="line",stops=[0,1]))
        sim.tick(s)
        self.assertEqual(sim.frame(s)[0][5],8)
        net.edit(s,dict(action="line",id=1,stops=[0,1,2],express=True))
        self.assertGreaterEqual(sum(g[2] for g in s["wait"]),26)
        self.assertIsNone(net.Routes(s).plan(0,1))
        self.assertIsNotNone(net.Routes(s).plan(0,2))

    def test_crossing_and_budget(self):
        s = city.new_city(dict(mode="challenge",level=4),31)
        t = json.loads(json.dumps(s))
        net.edit(s,dict(action="line",stops=[0,1],bridge=True))
        net.edit(t,dict(action="line",stops=[0,1]))
        self.assertEqual(t["spent"]-s["spent"],175)
        self.assertEqual(s["bridges"],t["bridges"]-1)
        with self.assertRaises(Rule):
            net.edit(s,dict(action="line",stops=[0,0]))
        s["cash"] = 1
        with self.assertRaises(Rule):
            net.edit(s,dict(action="line",stops=[1,2]))

    def test_no_service_fails_and_events_are_announced(self):
        s = city.new_city(dict(mode="endless"),51)
        for _ in range(45):
            sim.tick(s)
        self.assertTrue(s["notice"])
        self.assertFalse(s["event"])
        for _ in range(150):
            sim.tick(s)
            if s["end"]:
                break
        self.assertEqual(s["end"],"停运")
        self.assertEqual(s["delivered"],0)

    def test_sandbox_and_geography(self):
        for title in city.CITIES:
            s = city.new_city(dict(mode="city",city=title),123)
            self.assertTrue(s["water"])
            self.assertFalse(any(city.wet(s,p["x"],p["y"]) for p in s["places"]))
        s = city.new_city(dict(mode="sandbox",size=60,rate=300,events=False),3)
        for _ in range(200):
            sim.tick(s)
        self.assertFalse(s["end"] or s["event"] or s["notice"])
        self.assertEqual(len(s["places"]),60)


class Account(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name)/"city.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES('kid','Metro',X'',X'',3)")
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        self.rev = 0

    def command(self, action, **options):
        d = dict(op="metro",action=action,grade=3,slot=1,rev=self.rev,parkClient="tablet")
        d.update(options)
        r = games.command(self.db, ("kid","Metro",False,3), d, lan.account_snapshot)
        self.rev = r.get("rev", self.rev)
        return r

    def test_host_clock_stale_devices_and_limits(self):
        with patch("time.time",return_value=1800000000):
            self.command("new",mode="endless")
            self.command("clock",speed=8)
            with self.assertRaises(Rule):
                self.command("save",rev=1)
        with patch("time.time",return_value=1800000001):
            result = self.command("clock",speed=4,score=9999,elapsed=9999)
            self.assertEqual(result["city"]["t"],8)
            self.assertEqual(result["city"]["info"]["score"],0)
            self.command("load",parkClient="other")
            with self.assertRaises(Rule):
                self.command("line",stops=[0,1])
            with self.assertRaises(Rule):
                self.command("new",mode="sandbox",grade=4)
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('kid',0)")
        with self.assertRaises(Rule):
            self.command("load")

    def test_first_win_cap_and_growth_wallet(self):
        before = lan.account_snapshot(self.db,"kid")
        for i,level in enumerate([1,1,2,3]):
            self.command("new",mode="challenge",level=level)
            state = json.loads(self.db.execute("SELECT state FROM metro_cities").fetchone()[0])
            # Put the server one edit before a win, then use normal authorization and settlement.
            state.update(delivered=100,school=1)
            with self.db:
                self.db.execute("UPDATE metro_cities SET state=?", (json.dumps(state),))
            if level == 3:
                self.command("line",stops=[0,2,1])
                stops = [2,4,3]
            else:
                stops = [0,2,1,3]
            result = self.command("line",stops=stops)
            self.assertEqual(result["city"]["end"],"通关")
            self.assertEqual(result["paid"],int(i in (0,2)))
            with self.assertRaises(Rule):
                self.command("finish")
        after = lan.account_snapshot(self.db,"kid")
        self.assertEqual(after["points"]-before["points"],2)
        self.assertEqual(self.db.execute("SELECT sum(xp) FROM family_ledger").fetchone()[0],2)
        self.assertIn("初级规划师", [b["title"] for b in growth_awards.game_keepsakes(self.db,"kid")])
        self.assertEqual(len(self.command("status")["history"]),4)
