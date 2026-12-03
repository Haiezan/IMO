from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import json
import sqlite3

import games
import lan
import sticker_boxes as boxes


class FamilyStickerBoxes(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)/"box.db"
        lan.initialize(self.path)
        self.account = ("child", "孩子", False, 3)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        boxes.initialize(self.db)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')",
                                [(uid,uid) for uid in ("child","parent","sibling")])
            self.db.execute("INSERT INTO administrators VALUES('parent')")
            self.db.executemany("INSERT INTO progress VALUES('child',?,'0',?)",
                [("flightstar:2:2020-01-01:fixture","600"),("flightrevive:2:a","1"),("flightrevive:1:b","1")])

    def allow_draws(self):
        change=dict(id="child",enabled=True,tenEnabled=True,dailyLimit=10,version=0)
        self.assertEqual(boxes.configure(self.db,"parent",change)[0],200)

    def payload(self, **values):
        return dict(dict(owner="child", grade=3, slot=1, box="advanced", count=10, requestId="req-1",
                         ruleVersion=boxes.VERSION,catalogVersion=boxes.catalog()[1]), **values)

    def submit(self, **values):
        with closing(lan.connect(self.path)) as db:
            return boxes.draw(db, self.account, self.payload(**values))

    def test_concurrent_retry_cost_and_receipt(self):
        self.allow_draws()
        with ThreadPoolExecutor(2) as workers:
            results=list(workers.map(lambda _:self.submit(), range(2)))
        self.assertEqual(results[0],results[1])
        status, batch = results[0]
        self.assertEqual((status, batch["cost"],batch["extra"],batch["balance"],batch["remaining"]), (200,300,200,298,0))
        self.assertEqual(len(batch["cards"]),10)
        self.assertEqual(batch["cards"][0],batch["card"])
        self.assertTrue(batch["eventId"])
        self.assertIsNone(batch["choice"])
        self.assertEqual(games.sticker_spent(self.db,"child",3),300)
        saved = self.db.execute("""SELECT value FROM progress WHERE owner='child' AND name LIKE 'draw:3:%'
                                   ORDER BY CAST(substr(name,8) AS INTEGER)""")
        self.assertEqual([json.loads(v) for v, in saved],batch["cards"])
        self.assertEqual(self.submit(box="basic")[0],409)
        self.assertEqual(self.submit(requestId="new")[0],409)
        original=self.payload()
        with patch.object(boxes,"VERSION","new-rules"):
            self.assertEqual(boxes.draw(self.db,self.account,original),results[0])

    def test_control_authority_and_cross_grade_day(self):
        self.assertTrue(boxes.controls(self.db,"child")["enabled"])
        change=dict(id="child",enabled=True,tenEnabled=False,dailyLimit=2,version=0)
        self.assertEqual(boxes.configure(self.db,"child",change)[0],403)
        for invalid in (False,-1,2**53,3.5):
            self.assertEqual(boxes.configure(self.db,"parent",dict(change,dailyLimit=invalid))[0],400)
        self.assertEqual(boxes.configure(self.db,"parent",change)[0],200)
        self.assertEqual(boxes.configure(self.db,"parent",change)[0],409)
        self.assertEqual(self.submit()[0],403)
        self.assertEqual(self.submit(count=1)[0],200)
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='child'")
        self.assertEqual(self.submit(count=1,slot=2,requestId="different")[0],409)
        self.assertEqual(self.submit(grade=4,count=1,requestId="grade-4")[0],200)
        self.assertEqual(self.submit(grade=4,count=1,requestId="next",slot=2)[0],409)
        self.assertEqual(boxes.info(self.db,"sibling",3)["controls"]["dayUsed"],0)
        with patch.object(boxes,"datetime") as clock:
            clock.now.return_value=datetime(2099,1,5,tzinfo=boxes.ZONE)
            self.assertEqual(boxes.info(self.db,"child",4)["controls"]["dayUsed"],0)
        self.assertEqual(boxes.configure(self.db,"parent",dict(change,dailyLimit=0,version=1))[1]["remaining"],0)
        self.assertEqual(boxes.configure(self.db,"parent",dict(change,enabled=False,version=2))[0],200)
        boxes.initialize(self.db)
        settings=boxes.controls(self.db,"child")
        self.assertEqual((settings["dailyLimit"],settings["version"],settings["enabled"]),(2,3,False))
        self.assertEqual(self.submit(count=1)[0],200)  # Original receipt remains readable after a grade or control change.

    def test_rejects_preselection_bad_version_and_insufficient_stars(self):
        self.allow_draws()
        for values in [dict(choice=None),dict(quality="UR"),dict(cards=["pokemon-25"]),dict(count=True),dict(grade=9)]:
            self.assertEqual(self.submit(**values)[0],400)
        for values in [dict(catalogVersion="stale"),dict(ruleVersion="stale"),dict(slot=2)]:
            self.assertEqual(self.submit(**values)[0],409)
        self.assertEqual(self.submit(owner="sibling")[0],403)
        with patch.object(boxes,"star_balance",return_value=299):
            self.assertEqual(self.submit()[0],422)
        self.assertEqual(self.db.execute("SELECT count(*) FROM sticker_box_batches").fetchone()[0],0)

    def test_unlimited_and_finite_changes_keep_usage_and_receipts(self):
        def set_limit(value,version):
            status,_=boxes.configure(self.db,"parent",dict(id="child",enabled=True,tenEnabled=True,dailyLimit=value,version=version))
            self.assertEqual(status,200)
        set_limit(31,0)
        self.assertEqual(self.submit(box="basic")[1]["remaining"],21)
        set_limit(None,1)
        args=dict(box="basic",slot=11,requestId="second")
        status,receipt=self.submit(**args)
        self.assertEqual((status,receipt["dayUsed"],receipt["remaining"]),(200,20,None))
        boxes.initialize(self.db)
        self.assertIsNone(boxes.controls(self.db,"child")["dailyLimit"])
        set_limit(19,2)
        self.assertEqual(self.submit(**args),(200,receipt))
        self.assertEqual(self.submit(box="basic",slot=21,count=1,requestId="third")[0],409)

    def test_failed_write_rolls_back_all_ten_cards_and_day_usage(self):
        self.allow_draws()
        self.db.execute("""CREATE TRIGGER fail_tenth BEFORE INSERT ON progress WHEN NEW.name='draw:3:10'
                           BEGIN SELECT RAISE(ABORT,'interrupted'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.submit()
        self.assertEqual(games.sticker_spent(self.db,"child",3),0)
        self.assertEqual(boxes.controls(self.db,"child")["dayUsed"],0)
        self.db.execute("DROP TRIGGER fail_tenth")
        self.assertEqual(self.submit()[0],200)

    def test_costs_and_historical_missing_first(self):
        self.allow_draws()
        pools, _ = boxes.catalog()
        historical = pools["UR"][0]
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','draw:3:1','old',?)",(json.dumps(historical),))
            self.db.execute("""INSERT INTO progress VALUES('child','drawbatch:3:1','old',?)""",
                            (json.dumps(dict(box="middle",cards=[historical],extra=10)),))
        legacy=dict(owner="child",grade=3,slot=1,box="middle",count=1,choice=None)
        self.assertEqual(boxes.draw(self.db,self.account,legacy),(200,dict(box="middle",cards=[historical],extra=10)))
        self.assertEqual(boxes.draw(self.db,self.account,dict(legacy,slot=2))[0],400)
        for i,(box,(_,price,_)) in enumerate(boxes.BOXES.items(),2):
            with patch.object(boxes.secrets,"randbelow",side_effect=[99,0]):
                status, result=self.submit(count=1,box=box,slot=i,requestId=f"order-{i}")
            self.assertEqual(status,200)
            self.assertEqual((result["card"],result["cost"],result["extra"]), (pools["UR"][i-1],price,price-10))
        self.assertEqual(games.sticker_spent(self.db,"child",3),80)

    def test_promotion_inherits_copies_and_a_ten_pull_uses_the_whole_album(self):
        self.allow_draws()
        (pools,_)=boxes.catalog()
        card=pools["UR"][0]
        with self.db:
            self.db.executemany("INSERT INTO progress VALUES('child',?,'old',?)",
                                [(key,json.dumps(card)) for key in ("draw:1:1","draw:2:1")])
        info=boxes.info(self.db,"child",3)
        self.assertEqual((info["nextSlot"],info["balance"],info["pools"]["UR"]["missing"]),(1,578,len(pools["UR"])-1))
        with patch.object(boxes.secrets,"randbelow",side_effect=[99,0]*10):
            status,receipt=self.submit()
        self.assertEqual((status,receipt["cards"][0],receipt["balance"]),(200,pools["UR"][1],278))
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='child'")
        self.assertEqual(self.submit(),(200,receipt))
        self.assertEqual(boxes.info(self.db,"child",4)["balance"],278)
        self.assertTrue(games.owns_card(self.db,"child",4,card))
        self.assertFalse(games.owns_card(self.db,"sibling",4,card))
        self.assertEqual(self.db.execute("SELECT count(*) FROM progress WHERE owner='child' AND name LIKE 'draw:%'").fetchone()[0],12)

    def test_each_quality_weight_and_same_tier_completion(self):
        self.assertEqual([(price,weight) for _,price,weight in boxes.BOXES.values()],
                         [(10,(45,34,15,5,1)),(20,(15,34,32,15,4)),(30,(1,28,46,19,6))])
        pools, _ = boxes.catalog()
        for _,(_,_,weights) in boxes.BOXES.items():
            counts = {t:0 for t in boxes.TIERS}
            for roll in range(100):
                with patch.object(boxes.secrets,"randbelow",side_effect=[roll,0]):
                    card, = boxes.choose_cards(weights,pools,set(),1)
                counts[next(t for t in boxes.TIERS if card in pools[t])]+=1
            self.assertEqual(tuple(counts.values()),weights)
            with patch.object(boxes.secrets,"randbelow",side_effect=[99,0]*10):
                batch=boxes.choose_cards(weights,pools,set(),10)
            owned=set()
            with patch.object(boxes.secrets,"randbelow",side_effect=[99,0]*10):
                singles=[boxes.choose_cards(weights,pools,owned,1)[0] for _ in range(10)]
            self.assertEqual(batch,singles)
            self.assertEqual(set(batch[:8]),set(pools["UR"]))
            self.assertEqual(batch[8:], [pools["UR"][0]]*2)

    def test_last_daily_slot_is_atomic_and_resets_at_beijing_midnight(self):
        self.allow_draws()
        before_midnight=datetime(2026,12,5,23,59,59,tzinfo=boxes.ZONE)
        def single(slot,request_id):
            return self.submit(box="basic",count=1,slot=slot,requestId=request_id)
        with patch.object(boxes,"datetime") as clock:
            clock.now.return_value=before_midnight
            self.assertEqual([single(i,str(i))[0] for i in range(1,10)],[200]*9)
            with ThreadPoolExecutor(2) as workers:
                results=list(workers.map(lambda key:single(10,key),("last-a","last-b")))
            self.assertEqual(sorted(status for status,_ in results),[200,409])
            last=next(receipt for status,receipt in results if status==200)
            self.assertEqual((last["day"],last["dayUsed"],last["remaining"]),("2026-12-05",10,0))
            self.assertEqual(self.db.execute("SELECT count(*) FROM sticker_box_days").fetchone()[0],10)
            left=boxes.star_balance(self.db,"child",3)
            clock.now.return_value=before_midnight+timedelta(seconds=1)
            self.assertEqual(single(10,last["requestId"]),(200,last))
            self.assertEqual(boxes.controls(self.db,"child")["dayUsed"],0)
            status,new=single(11,"new-day")
            self.assertEqual((status,new["day"],new["dayUsed"],new["remaining"],new["balance"]),
                             (200,"2026-12-06",1,9,left-10))

    def test_migrate_v1_using_original_beijing_dates_and_replay_immutable_receipt(self):
        path=self.path.with_name("v1.db")
        lan.initialize(path)
        with closing(lan.connect(path)) as db:
            db.executescript(boxes.SCHEMA)
            request=self.payload(ruleVersion="family-boxes-v1",slot=11,count=1,requestId="today")
            receipt=dict(card="old-card",cards=["old-card"],box="advanced",requestId="today",
                         week="2026-11-30",ruleVersion="family-boxes-v1",remaining=7)
            with db:
                for owner,cap in (("child",31),("other",3)):
                    db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')",(owner,owner))
                    db.execute("INSERT INTO sticker_box_controls VALUES(?,?,?,?,?)",
                               (owner,owner=="child",owner=="child",cap,2))
                for slot,key,n,stamp,contents in [
                    (1,"yesterday",10,"2026-12-04T15:59:59Z",{"cards":["c"]*10}),
                    (11,"today",1,"2026-12-04T16:00:00Z",receipt),
                    (12,"unknown",1,"old",{"cards":["c"]}),
                    (13,"legacy-ns",1,"1796428800000000000",{"cards":["c"]}),
                    (14,None,1,"2026-12-05T01:00:00+08:00",{"box":"basic","choice":"c","cards":["c"]})]:
                    db.execute("INSERT INTO progress VALUES('child',?,?,?)",
                               (f"drawbatch:3:{slot}",stamp,json.dumps(contents)))
                    if key:
                        fingerprint=json.dumps([3,slot,n,"advanced","family-boxes-v1",boxes.catalog()[1]])
                        db.execute("INSERT INTO sticker_box_batches VALUES('child',?,3,?,'2026-11-30',?,?)",
                                   (key,slot,n,fingerprint))
            old=list(db.execute("SELECT * FROM progress ORDER BY name"))
            for _ in range(2):
                boxes.initialize(db)
                with patch.object(boxes,"datetime") as clock:
                    clock.now.return_value=datetime(2026,12,5,1,tzinfo=boxes.ZONE)
                    current=boxes.controls(db,"child")
                    self.assertEqual((current["dailyLimit"],current["dayUsed"],current["remaining"]),(10,2,8))
                    other=boxes.controls(db,"other")
                    self.assertEqual((other["dailyLimit"],other["enabled"],other["tenEnabled"],other["version"]),
                                     (3,False,False,2))
                    self.assertEqual(boxes.draw(db,self.account,request),(200,receipt))
                    self.assertEqual(boxes.draw(db,self.account,dict(request,requestId="stale"))[0],409)
                    self.assertEqual(boxes.controls(db,"child")["dayUsed"],2)
                self.assertEqual(list(db.execute("SELECT * FROM progress ORDER BY name")),old)
                self.assertEqual(dict(db.execute("SELECT request,day FROM sticker_box_days")),
                                 {"yesterday":"2026-12-04","today":"2026-12-05","legacy-ns":"2026-12-05"})

    def test_unowned_loan_and_friend_default_without_collection_side_effects(self):
        with patch.object(games, "eligibility", return_value=(True,100)):
            request=dict(grade=3,op="start",kind="friend",card="pokemon-25",token="friend")
            with self.assertRaises(games.Rule):
                games.command(self.db,self.account,request,lan.account_snapshot)
            result=games.command(self.db,self.account,request,lan.account_snapshot,growth_preview=True)
        self.assertTrue(result["game"]["equalRanks"])
        self.assertTrue(result["starterLoan"])
        self.assertFalse(games.owns_card(self.db,"child",3,"pokemon-25"))
