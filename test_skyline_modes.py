"""Two crane games can be continued independently on the same family account."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import tempfile
import unittest
from uuid import uuid4
from unittest.mock import patch

import games
import lan
import skyline


class SkylineModes(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(folder) / "family.sqlite"
        lan.initialize(self.path)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES('child','Student','','',3)")
            db.execute("INSERT INTO progress VALUES('child','target:3','0','0')")
        self.enterContext(patch("games.game_prices", return_value=games.PRICE))

    def call(self, op, mode=None, client="desk", token=None, **data):
        command = dict(op=op, grade=3, client=client, parkClient=client, token=token or uuid4().hex, **data)
        if mode is not None:
            command["mode"] = mode
        with closing(lan.connect(self.path)) as db:
            return games.command(db, ("child","Student"), command, lambda *_: dict(points=60, redeemed=0))

    def save_old(self, city):
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO skyline_cities VALUES('child',3,?)", (json.dumps(city),))

    @staticmethod
    def identity(run):
        return dict(id=run["id"], version=run["version"])

    def test_paid_parallel_starts_and_mode_scoped_drops_refunds_and_takeover(self):
        def start(pair):
            mode, site = pair
            return self.call("skyStart", mode, token="same-start", site=site, fee=3)["city"]["run"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            district, tower = list(pool.map(start, [("district",0),("tower",3)]))
        self.assertNotEqual(district["id"], tower["id"])
        self.assertEqual(self.call("skyStatus", "tower")["spent"], 6)
        self.assertEqual(start(("tower",3))["id"],tower["id"])
        self.assertEqual(start(("district",0))["id"],district["id"])
        # A second tab with an older map names the occupied site without charging again.
        with self.assertRaisesRegex(games.Rule, "原街 · 河畔住宅已在施工"):
            self.call("skyStart", "district", client="tablet", site=0, fee=3)
        self.assertEqual(self.call("skyStatus", "tower")["spent"], 6)
        # Wrong-mode and stale-version commands cannot mutate either slot.
        with self.assertRaises(games.Rule):
            self.call("skyDrop","district",**self.identity(tower),ticks=0)
        with self.assertRaises(games.Rule):
            self.call("skyStart","district",site=3,fee=3)
        with self.assertRaises(games.Rule):
            self.call("skyDistrict","tower")
        self.assertFalse(self.call("skyStatus","tower",client="tablet")["city"]["run"]["control"])
        updated=self.call("skyResume","tower",client="tablet",**self.identity(tower))["city"]["run"]
        self.assertEqual(self.call("skyStatus",client="desk")["mode"],"district")
        self.assertEqual(self.call("skyStatus",client="tablet")["mode"],"tower")
        with self.assertRaises(games.Rule):
            self.call("skyDrop","tower",**self.identity(tower),ticks=0)
        with self.assertRaises(games.Rule):
            self.call("skyDrop","tower",**self.identity(updated),ticks=0)
        with patch("skyline.simulate",return_value=(0,0,0)):
            dropped=self.call("skyDrop","tower",client="tablet",token="drop",**self.identity(updated),ticks=0)
        self.assertEqual((dropped["city"]["towerPeak"],dropped["city"]["run"]["residents"]),(3,8))
        self.assertIsNone(dropped["district"])
        self.assertEqual(self.call("skyStatus","district")["city"]["run"],district)
        cancelled=self.call("skyLeave","district",token="finish",**self.identity(district))
        self.assertEqual(cancelled["spent"],3)
        tower_end=self.call("skyLeave","tower",client="tablet",token="finish",**self.identity(dropped["city"]["run"]))
        self.assertEqual(tower_end["city"]["towerRecords"]["floors"],dict(floors=1,residents=8))
        self.assertEqual(tower_end["city"]["coins"],0)
        again=self.call("skyLeave","district",token="finish",**self.identity(district))
        self.assertEqual((again["spent"],again["district"]["population"],again["city"]["run"]["reason"]),(3,0,"cancel"))
        self.assertNotIn("towerRun",again["city"])

    def test_wind_and_tower_supplies_follow_tower_skill_without_spending_street_stock(self):
        city=skyline.new_city()
        city["stock"]=["brace"]
        self.save_old(city)
        with self.assertRaises(games.Rule):
            self.call("skyStart","tower",site=3,fee=3,carry="brace")
        with self.assertRaises(games.Rule):
            self.call("skyStart","tower",site=3,fee=3,strong=True)
        # Legacy browsers sent an automatically equipped street card.
        run=self.call("skyStart",site=3,fee=3,carry="brace")["city"]["run"]
        self.assertEqual(run["inv"],[])
        with patch("skyline.simulate",return_value=(0,0,0)):
            for floor in range(1,13):
                card="brace" if floor==6 else "normal"
                state=self.call("skyDrop","tower",**self.identity(run),ticks=0,card=card)
                self.assertEqual(state["towerSite"]["strongOpen"],floor>=12)
                run=state["city"]["run"]
                if run["offer"]:
                    run=self.call("skySupply","tower",**self.identity(run),kind="brace",slot=0)["city"]["run"]
        self.assertIn("B01",state["city"]["badges"])
        self.assertEqual((state["city"]["stock"], run["coins"]),(["brace"],0))
        self.call("skyLeave","tower",**self.identity(run))
        self.assertEqual(self.call("skyStart","tower",site=3,fee=3,windSpeed=-15)["city"]["run"]["windSpeed"],-15)
        city=self.call("skyStatus","district")["city"]
        training=skyline.new_run(1,"local",None,False,"")
        skyline.award(city,training,"B01")
        skyline.award(city,training,"B01")
        self.assertEqual(city["stock"],["brace","brace"])

    def test_old_active_tower_keeps_its_receipts_inventory_and_unpaid_work(self):
        city=skyline.new_city()
        city["coins"]=47
        for plot in city["plots"]:
            plot["stamps"]=["达标"]
        old=city["run"]=skyline.new_run(3,"old",None,False,"")
        old.update(floors=[dict(offset=0,card="normal")]*2,log=[dict(mark="PERFECT",offset=0,card="normal")]*2,
                   residents=16,carry=None,coins=101,inv=["brace"])
        self.save_old(city)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO progress VALUES('child',?,'0','3')",(f"gamecost:3:sky-{old['id']}",))
            db.execute("INSERT INTO skyline_requests VALUES('child',3,'legacy-start')")
        self.assertIsNone(self.call("skyStatus","district")["city"]["run"])
        original=self.call("skyStart","tower",token="legacy-start",site=3,fee=3)
        self.assertEqual(original["spent"],3)
        self.assertEqual(original["city"]["run"]["id"],old["id"])
        self.assertTrue(original["towerSite"]["strongOpen"])
        self.assertEqual(self.call("skyStatus")["city"]["run"]["inv"],["brace"])
        resumed=self.call("skyResume",client="tablet",**self.identity(old))["city"]["run"]
        with patch("skyline.simulate",return_value=(0,0,0)):
            run=self.call("skyDrop","tower",client="tablet",**self.identity(resumed),ticks=0)["city"]["run"]
        self.assertEqual((run["legacyPayout"],run["coins"],len(run["floors"])),(50,101,3))
        for _ in range(2):
            report=self.call("skyLeave","tower",client="tablet",token="cash",**self.identity(run))
            self.assertEqual((report["spent"],report["city"]["coins"],report["city"]["run"]["payout"]),(3,97,50))

    def test_original_tutorial_and_shared_low_peak_do_not_become_tower_progress(self):
        city=skyline.new_city()
        city["peak"]=72
        city["run"]=skyline.new_run(0,"old",None,True,"")
        city["run"]["carry"]=None
        self.save_old(city)
        tower=self.call("skyStatus","tower")
        self.assertIsNone(tower["city"]["run"])
        self.assertEqual(tower["city"]["towerPeak"],0)
        self.assertFalse(tower["towerSite"]["strongOpen"])
        self.assertTrue(self.call("skyStatus","district")["city"]["run"]["tutorial"])
        # Newly completed street stamps on an upgraded account grant no wind entitlement.
        with closing(lan.connect(self.path)) as db, db:
            raw=db.execute("SELECT state FROM skyline_cities").fetchone()[0]
            stored=json.loads(raw)
            for plot in stored["plots"]:
                plot["stamps"]=["达标"]
            db.execute("UPDATE skyline_cities SET state=?",(json.dumps(stored),))
        self.assertFalse(self.call("skyStatus","tower")["towerSite"]["strongOpen"])

    def test_unstarted_pre_split_tower_gives_back_only_the_card_and_ticket_it_took(self):
        city=skyline.new_city()
        city["stock"]=["damper"]
        old=city["run"]=skyline.new_run(3,"old","brace",False,"")
        old["carry"]="brace"
        self.save_old(city)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO progress VALUES('child',?,'0','3')",(f"gamecost:3:sky-{old['id']}",))
        for _ in range(2):
            status=self.call("skyLeave","tower",client="old",token="old-refund",**self.identity(old))
            self.assertEqual((status["city"]["stock"],status["spent"]),(["damper","brace"],0))
        fresh=self.call("skyStart","tower",fee=3,site=3)["city"]["run"]
        status=self.call("skyLeave","tower",**self.identity(fresh))
        self.assertEqual(status["city"]["stock"],["damper","brace"])
