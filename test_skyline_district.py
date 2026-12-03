"""Build with authoritative release ticks and check the persistent city economy."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from datetime import date
from itertools import count
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

import games
import lan
import skyline
import skyline_district


@contextmanager
def simulated_crane():
    # Advance only Skyline's wall clock. Every floor still passes the real
    # release-time, stability, version and ownership checks in the LAN service.
    with patch.object(skyline, "time", wraps=time) as clock, patch.object(skyline.secrets, "randbelow", return_value=17):
        clock.time.side_effect = count(int(time.time()), 8).__next__
        yield


class Builder:
    def __init__(self, path, owner="alpha", grade=3, client=None):
        self.path, self.owner, self.grade = path, owner, grade
        self.client = client or uuid4().hex

    def call(self, op, **data):
        payload = dict(grade=self.grade, client=self.client, parkClient=self.client, token=uuid4().hex, op=op)
        payload.update(data)
        with closing(lan.connect(self.path)) as db:
            return games.command(db, (self.owner,self.owner), payload, lan.account_snapshot)

    def district(self, page=0):
        return self.call("skyDistrict", page=page)["district"]

    def buy(self, site):
        listing = self.district()
        return self.call("skyBuyLot", lot=listing["nextLot"], cost=listing["nextCost"], site=site)

    def drop(self, run, quality="PERFECT", token=None):
        low, high = skyline.safe_landing_range(run["floors"])
        tick = next(t for t in range(360) if
                    skyline.grade_offset(offset := skyline.simulate(run,t)[0]) == quality and
                    (quality == "MISS" or low <= offset <= high))
        return self.call("skyDrop", id=run["id"], version=run["version"], ticks=tick, token=token or uuid4().hex)

    def build(self, site, *, lot=None, seal_at=None, quality="PERFECT"):
        options = {} if lot is None else {"lot":lot}
        state = self.call("skyStart", site=site, fee=0, **options)
        while (run := state["city"]["run"])["phase"] == "play":
            if seal_at is not None and len(run["floors"]) == seal_at:
                state = self.call("skySeal", id=run["id"], version=run["version"])
            elif run["offer"]:
                state = self.call("skySupply", id=run["id"], version=run["version"], kind=None)
            else:
                state = self.drop(run, quality)
        return state


class DistrictTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "park.sqlite"
        lan.initialize(self.path)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            for owner in ("alpha", "bravo", "charlie"):
                db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?, ?,3)",
                           (owner, "Private-" + owner, b"", b""))
        self.enterContext(simulated_crane())
        self.city = Builder(self.path)

    def test_earn_buy_deliver_and_expand_again(self):
        city = self.city
        self.assertFalse(city.district()["open"])
        self.assertIsNone(city.district()["board"]["mine"]["rank"])
        with self.assertRaises(games.Rule):
            city.call("skyBuyLot", site=0, lot=1, cost=200)
        first = city.build(0)
        d = city.district()
        self.assertEqual((d["population"],d["homes"],d["jobs"],d["services"],d["beds"]), (40,40,0,0,80))
        self.assertEqual((d["title"],d["nextTitle"]["population"],d["nextCost"]), ("初灯街巷",60,200))
        self.assertEqual(d["forecast"], [dict(gain=20,windows=n,payout=coins)
                                        for n,coins in ((20,400),(32,640),(48,960))])
        self.assertGreaterEqual(first["city"]["coins"], d["nextCost"])
        purchase = city.call("skyBuyLot",lot=d["nextLot"],cost=d["nextCost"],site=1,population=999999,windows=999999)
        self.assertEqual(purchase["city"]["coins"], first["city"]["coins"]-200)
        self.assertEqual(purchase["district"]["population"],40)
        self.assertEqual(city.district()["lots"][0]["site"], 1)
        with self.assertRaises(games.Rule):
            city.call("skyStart", site=0, lot=1, fee=0)
        office = city.build(1, lot=1, seal_at=8)
        self.assertEqual(office["city"]["run"]["populationGain"], 20)
        d = city.district()
        self.assertEqual((d["homes"],d["jobs"],d["population"],d["title"]), (40,32,60,"邻里社区"))
        self.assertEqual((d["board"]["mine"]["rank"],d["board"]["mine"]["population"]), (1,60))
        self.assertEqual(d["nextCost"], 220)
        self.assertGreaterEqual(office["city"]["coins"], d["nextCost"])
        city.buy(0)
        city.build(0, lot=2)
        d = city.district()
        self.assertEqual((d["totalLots"],d["homes"],d["jobs"],d["population"]), (2,80,32,112))
        self.assertEqual(d["nextTitle"], {"title":"活力街区","population":120})

    def test_failed_and_weaker_deliveries_leave_population_intact(self):
        city = self.city
        city.build(0)
        city.buy(0)
        with self.assertRaises(games.Rule):
            city.call("skyStart", site=0, lot=2, fee=0)
        run = city.call("skyStart", site=0, lot=1, fee=0)["city"]["run"]
        city.call("skyLeave", id=run["id"], version=run["version"])
        self.assertEqual(city.district()["lots"][0]["height"], 0)
        run = city.call("skyStart", site=0, lot=1, fee=0)["city"]["run"]
        for _ in range(3):
            run = city.drop(run, "MISS")["city"]["run"]
        self.assertEqual(run["reason"],"stop")
        self.assertEqual(city.district()["population"], 40)
        early = city.build(0, lot=1, seal_at=6)
        self.assertEqual(early["city"]["run"]["populationGain"], 24)
        full = city.build(0, lot=1)
        self.assertEqual(full["city"]["run"]["populationGain"], 16)
        weaker = city.build(0, lot=1, seal_at=6)
        self.assertEqual(weaker["city"]["run"]["populationGain"], 0)
        self.assertEqual(city.district()["population"], 80)
        self.assertEqual(city.district()["lots"][0]["height"], 10)

    def test_good_residential_landings_match_the_published_forecast(self):
        city = self.city
        city.build(0)
        expected = city.district()["forecast"][0]
        purchase = city.buy(0)
        final = city.build(0, lot=1, quality="GOOD")
        d, run = final["district"], final["city"]["run"]
        self.assertEqual(d["lots"][0]["windows"],expected["windows"])
        self.assertEqual(run["populationGain"],expected["gain"])
        self.assertEqual(final["city"]["coins"]-purchase["city"]["coins"],expected["payout"])
        self.assertGreaterEqual(expected["payout"],d["nextCost"])

    def test_racing_land_purchase_and_delivery_retries(self):
        city = self.city
        first = city.build(0)
        with self.assertRaises(games.Rule):
            city.call("skyBuyLot", site=2, lot=1, cost=200)
        with self.assertRaises(games.Rule):
            city.call("skyBuyLot",site=0,lot=1,cost=200,page=-1,token="invalid-page")
        self.assertEqual(city.call("skyStatus")["city"]["coins"],first["city"]["coins"])
        self.assertEqual(city.district()["totalLots"],0)
        other = Builder(self.path)
        def buy(pair):
            client, token = pair
            try:
                return client.call("skyBuyLot", site=0, lot=1, cost=200, token=token)
            except games.Rule:
                return None
        with ThreadPoolExecutor(max_workers=2) as pool:
            receipts = list(pool.map(buy, [(city, "first"), (other, "second")]))
        self.assertEqual(sum(r is not None for r in receipts), 1)
        token = "first" if receipts[0] else "second"
        replay = city.call("skyBuyLot",site=0,lot=1,cost=200,token=token)
        self.assertEqual(replay["city"]["coins"], first["city"]["coins"]-200)
        self.assertEqual(city.district()["totalLots"], 1)
        with self.assertRaises(games.Rule):
            city.call("skyBuyLot", site=0, lot=2, cost=200)
        run = city.call("skyStart", site=0, lot=1, fee=0)["city"]["run"]
        for _ in range(9):
            run = city.drop(run)["city"]["run"]
        low, high = skyline.safe_landing_range(run["floors"])
        tick = next(t for t in range(360) if low <= (offset:=skyline.simulate(run,t)[0]) <= high and abs(offset)<=.05)
        params = dict(id=run["id"], version=run["version"], ticks=tick, token="roof")
        with ThreadPoolExecutor(max_workers=2) as pool:
            final = list(pool.map(lambda _:city.call("skyDrop", **params), range(2)))
        self.assertEqual(final[0]["city"]["coins"], final[1]["city"]["coins"])
        self.assertEqual(city.district()["population"],80)

    def test_existing_city_is_counted_once_and_tower_residents_stay_separate(self):
        # A pre-expansion city contains only its three original plots. No new
        # action should be needed for its residents to appear on a neighbour's board.
        legacy = skyline.new_city()
        legacy["tutorialComplete"] = True
        legacy["coins"] = 247
        legacy["towerRecords"] = {"residents":{"floors":30,"residents":240}}
        for plot, floors in zip(legacy["plots"], (10, 16, 24)):
            plot.update(height=floors, floors=[dict(offset=0.,card="normal") for _ in range(floors)], stamps=["达标"])
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO skyline_cities VALUES(?,?,?)", ("bravo",3,json.dumps(legacy)))
        neighbour = self.city.district()["board"]
        self.assertIn(80, [entry["population"] for entry in neighbour["entries"]])
        old = Builder(self.path,"bravo")
        for _ in range(2):
            d = old.district()
            self.assertEqual((d["population"],d["beds"],d["homes"],d["jobs"],d["services"]), (80,80,40,64,96))
        restored = old.call("skyStatus")["city"]
        self.assertEqual((restored["coins"],restored["towerRecords"],restored["plots"]), (247,legacy["towerRecords"],legacy["plots"]))

    def test_paying_for_land_and_tickets_uses_separate_wallets(self):
        city = self.city
        original = city.build(0)["city"]["coins"]
        day = date.today().isoformat()
        qid = next(q for q, meta in lan.reward_assets()[0].items() if meta[0] == 3)
        self.enterContext(patch.object(games,"FREE_DAY",date(2000,1,1)))
        with closing(lan.connect(self.path)) as db,db:
            db.execute("UPDATE park_settings SET entertainment=0")
            db.execute("INSERT INTO progress VALUES('alpha','target:3','1','1')")
        with self.assertRaises(games.Rule):
            city.buy(0)
        with closing(lan.connect(self.path)) as db,db:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       ("alpha","attempt:"+qid,"1",json.dumps(dict(id=qid,grade=3,key="daily-3-"+day,day=day,ok=True))))
            db.execute("INSERT INTO park_limits VALUES('alpha',0)")
        with self.assertRaises(games.Rule):
            city.buy(0)
        with closing(lan.connect(self.path)) as db,db:
            db.execute("DELETE FROM park_limits WHERE owner='alpha'")
        purchased = city.buy(0)
        self.assertEqual((purchased["balance"],purchased["city"]["coins"]), (10,original-200))
        with self.assertRaises(games.Rule):
            city.call("skyStart", lot=1, site=0, fee=0)
        begun = city.call("skyStart", lot=1, site=0, fee=3)
        self.assertEqual((begun["balance"],begun["city"]["coins"]), (7,original-200))
        run = begun["city"]["run"]
        cancelled = city.call("skyLeave", id=run["id"],version=run["version"])
        self.assertEqual((cancelled["balance"],cancelled["city"]["coins"]), (10,original-200))
        self.assertEqual(city.district()["lots"][0]["height"], 0)

    def test_honor_thresholds_and_high_population_can_be_earned(self):
        city = self.city
        # Uneven housing divides the last bonus bed between jobs and services.
        self.assertEqual((skyline_district.population(5,4,0),skyline_district.population(5,0,4),
                          skyline_district.population(5,20,30),skyline_district.population(0,20,30)),(8,7,10,0))
        city.build(0)
        for lot in range(1,18):
            purchase = city.buy(0)
            self.assertGreaterEqual(purchase["city"]["coins"], 0)
            state = city.build(0,lot=lot)
            self.assertEqual(state["district"]["population"], 40 * (lot+1))
        self.assertEqual(state["district"]["title"],"河湾都会 · 1星")
        self.assertEqual(state["district"]["nextTitle"]["population"],960)
        badges = {k:v for k,v in state["city"]["badges"].items() if k.startswith("P")}
        self.assertEqual(len(badges),5)
        self.assertEqual(badges["P05"]["stars"],1)
        refreshed = city.call("skyStatus")
        self.assertEqual((refreshed["city"]["points"],refreshed["city"]["badges"]), (state["city"]["points"],state["city"]["badges"]))

    def test_rank_ties_private_names_and_grade_isolation(self):
        a, b, c = self.city, Builder(self.path,"bravo"), Builder(self.path,"charlie")
        a.build(0)
        b.build(0)
        c.build(0,seal_at=6)
        Builder(self.path,"alpha",4).build(0)
        ranking = c.district()["board"]
        self.assertEqual([(e["rank"],e["population"]) for e in ranking["entries"]], [(1,40),(1,40),(3,24)])
        self.assertEqual(ranking["mine"]["rank"], 3)
        self.assertEqual(sum(bool(e["me"]) for e in ranking["entries"]), 1)
        snapshot = json.dumps(ranking["entries"], ensure_ascii=False)
        for owner in ("alpha","bravo"):
            self.assertNotIn(owner,snapshot)
            self.assertNotIn("Private-"+owner,snapshot)
        self.assertEqual(len(Builder(self.path,"alpha",4).district()["board"]["entries"]),1)

    def test_personal_rank_stays_visible_outside_top_ten(self):
        for user in range(11):
            owner = f"neighbor{user:02}"
            with closing(lan.connect(self.path)) as db, db:
                db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,3)",(owner,owner,b"",b""))
            Builder(self.path,owner).build(0)
        self.city.build(0,seal_at=6)
        board = self.city.district()["board"]
        self.assertEqual(len(board["entries"]),10)
        self.assertTrue(all(not row["me"] and row["rank"]==1 for row in board["entries"]))
        self.assertEqual((board["mine"]["rank"],board["mine"]["population"],board["mine"]["me"]),(12,24,True))

    def test_paged_lots_coin_ceiling_and_insufficient_balance(self):
        city = self.city
        city.build(0)
        # Repeated genuine contracts fund all purchases; the fixture never
        # credits a city with test-only coins.
        blocked = 0
        for n in range(1,24):
            d = city.district()
            price = 200 + 20*min(n-1,20)
            self.assertEqual(d["nextCost"], price)
            while city.call("skyStatus")["city"]["coins"] < price:
                with self.assertRaises(games.Rule):
                    city.buy(0)
                blocked += 1
                city.build(0)
            city.buy(0)
        self.assertGreater(blocked,0)
        listings = [city.district(page) for page in range(3)]
        self.assertEqual([lot["lot"] for d in listings for lot in d["lots"]], list(range(23,0,-1)))
        self.assertEqual((listings[0]["pages"],listings[0]["pageSize"],listings[0]["population"]), (3,8,40))
        # The submitted page was correct at 16 lots; a second device has since
        # expanded to 23. Resolve the requested lot against the current count.
        lookup = city.call("skyDistrict", page=0, focusLot=15)["district"]
        self.assertEqual(lookup["page"],1)
        self.assertIn(15,[p["lot"] for p in lookup["lots"]])

    def test_street_segments_keep_addresses_across_purchases_and_replays(self):
        city = self.city
        def street(segment=0, **params):
            return city.call("skyDistrict", mode="district", segment=segment, **params)["district"]

        home = street()
        self.assertEqual((home["segment"], home["segments"], home["firstLot"], home["lastLot"], home["lots"]),
                         (0, 1, 1, 5, []))
        city.build(0)
        city.build(0)
        for _ in range(4):
            city.buy(0)
        receipt = dict(mode="district", site=0, lot=5, cost=280, segment=0, token="fifth-lot")
        bought = city.call("skyBuyLot", **receipt)
        self.assertEqual((bought["district"]["segment"], bought["district"]["saleSegment"]), (0, 1))
        self.assertEqual([lot["lot"] for lot in bought["district"]["lots"]], [1, 2, 3, 4, 5])
        sale = street(focusSale=True)
        self.assertEqual((sale["segments"], sale["firstLot"], sale["lastLot"], sale["nextLot"], sale["lots"]),
                         (2, 6, 13, 6, []))
        sixth = city.call("skyBuyLot", mode="district", site=0, lot=6, cost=300, segment=0)
        self.assertEqual((sixth["district"]["segment"], sixth["district"]["lots"][0]["lot"]), (1, 6))
        again = city.call("skyBuyLot", **receipt)
        self.assertEqual((again["district"]["segment"], again["city"]["coins"]), (0, sixth["city"]["coins"]))
        self.assertEqual(street(1, focusLot=5)["segment"], 0)
        # The previously opened build can finish while the player last viewed a different segment.
        for lot, expected in ((6, 1), (None, 0)):
            args = {} if lot is None else dict(lot=lot)
            run = city.call("skyStart", mode="district", site=0, fee=0, **args)["city"]["run"]
            for _ in range(6):
                run = city.drop(run)["city"]["run"]
            seal = dict(mode="district", id=run["id"], version=run["version"], segment=1-expected, token=uuid4().hex)
            for _ in range(2):
                self.assertEqual(city.call("skySeal", **seal)["district"]["segment"], expected)

    def test_segment_lookup_large_existing_city_and_rejected_inputs(self):
        city = self.city
        with closing(lan.connect(self.path)) as db, db:
            db.executemany("INSERT INTO skyline_lots(owner, grade, lot, site) VALUES('alpha',3,?,0)",
                           ((lot,) for lot in range(1, 10002)))
        for lot, expected in ((1,0), (5,0), (6,1), (13,1), (14,2), (10001,1250)):
            result = city.call("skyDistrict", segment=999999, focusLot=lot)["district"]
            self.assertEqual(result["segment"], expected)
            self.assertIn(lot, [plot["lot"] for plot in result["lots"]])
            self.assertLessEqual(len(result["lots"]), 8)
        self.assertEqual(city.call("skyDistrict", segment=999999)["district"]["segment"], 1250)
        legacy = city.district()
        self.assertEqual([p["lot"] for p in legacy["lots"]], list(range(10001,9993,-1)))
        for params in (dict(segment=-1), dict(segment=True), dict(segment=None), dict(segment=0,focusLot=10002),
                       dict(segment=0,focusLot=1,focusSale=True), dict(segment=0,focusSale="yes")):
            with self.subTest(params=params), self.assertRaises(games.Rule):
                city.call("skyDistrict", **params)
