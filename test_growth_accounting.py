from contextlib import closing
from pathlib import Path
import tempfile
import unittest
import sqlite3

import family_growth
import growth_accounting as accounting
from growth_history import entries, event_day, history
import lan
from reward_wallet import account_snapshot, exchange, snapshot
from test_admin_overview import fixture


class ShadowWallet(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)/"family.db"
        lan.initialize(self.path)
        with closing(lan.connect(self.path)) as db:
            with db:
                fixture(db)
            accounting.enable(db,self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.addCleanup(accounting._observed.discard,self.path.resolve())

    def test_legacy_grade_openings_match_and_can_restart(self):
        for owner, in self.db.execute("SELECT id FROM users WHERE id NOT IN (SELECT owner FROM administrators)"):
            for g in range(9):
                self.assertEqual(accounting.compare(self.db,owner,g),{},(owner,g))
        count = self.db.execute("SELECT count(*) FROM growth_postings").fetchone()
        accounting.enable(self.db,self.path)
        self.assertEqual(count,self.db.execute("SELECT count(*) FROM growth_postings").fetchone())

    def test_promotion_cross_grade_exchange_and_refund_share_one_balance(self):
        owner="empty"
        with self.db:
            family_growth.ledger(self.db,owner,"parent","2026-01-01","打卡","确认",6,1,6)
            family_growth.ledger(self.db,owner,"parent","2026-09-01","打卡","确认",4,2,4)
        old=account_snapshot(self.db,owner)
        with self.db:
            self.db.execute("UPDATE users SET grade=2 WHERE id=?",(owner,))
        self.assertEqual({**old,"grade":2},account_snapshot(self.db,owner))
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self.assertTrue(exchange(self.db,owner,2,1,"2026-09-01T01:00:00Z"))
            self.assertTrue(exchange(self.db,owner,2,1,"2026-09-01T01:00:00Z"))
            self.assertTrue(exchange(self.db,owner,1,1,"2026-09-01T02:00:00Z"))
            self.assertFalse(exchange(self.db,owner,6,1,"2026-09-01T02:00:00Z"))
        current=account_snapshot(self.db,owner)
        self.assertEqual((current["points"],current["stars"]),(0,old["stars"]+2))
        self.assertEqual(current["redeemed"],2)
        self.assertEqual(accounting.compare(self.db,owner,0),{})
        page=history(self.db,owner,None,{"kind":"exchange"})
        self.assertEqual({r["sourceGrade"] for r in page["items"]},{1,2})
        self.assertEqual(sum(r["points"] for r in page["items"]),-10)

    def test_openings_preserve_all_prior_economic_amounts_on_upgrade(self):
        # Take the disposable household back to its pre-account schema to exercise the installer.
        with self.db:
            self.db.execute("DROP TABLE account_reward_carry")
            self.db.execute("DROP TABLE account_exchanges")
        lan.initialize_accounts(self.db)
        owner="sample0"
        before=[snapshot(self.db,owner,g) for g in range(1,9)]
        current=account_snapshot(self.db,owner)
        for k in ("points","earnedPoints","stars","earnedStars","xp","redeemed","stickerCost","revivalCost","ticketCost"):
            self.assertEqual(current[k],sum(w[k] for w in before),k)
        self.assertTrue(any(n>0 for n in current["bonusOffsets"].values()))
        for new_grade in (2,3,1):
            with self.db:
                self.db.execute("UPDATE users SET grade=? WHERE id=?",(new_grade,owner))
            lan.initialize_accounts(self.db)
            self.assertEqual(account_snapshot(self.db,owner),{**current,"grade":new_grade})

    def test_unpaid_legacy_slots_do_not_consume_future_income(self):
        owner = "empty"
        with self.db:
            family_growth.ledger(self.db,owner,"parent","2026-01-01","第一次任务","确认",5,1)
            self.db.execute("INSERT INTO progress VALUES(?, 'exchange:1:5','0','5')",(owner,))
        with self.db:
            self.db.execute("DROP TABLE account_reward_carry")
            self.db.execute("DROP TABLE account_exchanges")
        lan.initialize_accounts(self.db)
        with self.db:
            family_growth.ledger(self.db,owner,"parent","2026-09-03","新学期任务","确认",20,2)
            self.assertFalse(exchange(self.db,owner,1,5,"2026-09-03T08:00:00Z"))
            self.assertTrue(exchange(self.db,owner,1,6,"2026-09-03T08:00:00Z"))
        w=account_snapshot(self.db,owner)
        self.assertEqual((w["redeemed"],w["points"]),(2,15))
        items=history(self.db,owner,None,{"kind":"exchange"})["items"]
        self.assertEqual({r["key"] for r in items},{"exchange:1:6","exchange:1:opening"})
        self.assertEqual(accounting.compare(self.db,owner,0),{})

    def test_pure_experience_never_triggers_old_point_milestones(self):
        before = snapshot(self.db,"empty",3)
        with self.db:
            family_growth.ledger(self.db,"empty","parent","2026-12-03","复盘","成长突破",0,3,xp=30)
        after = snapshot(self.db,"empty",3)
        self.assertEqual(after,{**before,"xp":before["xp"]+30})
        self.assertEqual(accounting.compare(self.db,"empty",3),{})
        self.assertEqual(accounting.page(self.db,"empty",3,{})["items"][0]["xp"],30)

    def test_online_backup_restores_wallets_and_history_in_a_separate_database(self):
        target = self.path.with_name("restored.sqlite3")
        with closing(sqlite3.connect(target)) as backup:
            self.db.backup(backup)
        lan.initialize(target)
        with closing(lan.connect(target)) as restored:
            self.assertEqual(restored.execute("PRAGMA integrity_check").fetchall(),[("ok",)])
            self.assertEqual(restored.execute("PRAGMA foreign_key_check").fetchall(),[])
            for table in ("progress","family_ledger","family_tasks","family_redemptions","growth_postings"):
                self.assertEqual(restored.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall(),
                                 self.db.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall())
            for uid, in restored.execute("SELECT id FROM users WHERE id NOT IN (SELECT owner FROM administrators)"):
                for g in range(1,9):
                    self.assertEqual(snapshot(restored,uid,g),snapshot(self.db,uid,g))
                    self.assertFalse(accounting.compare(restored,uid,g))

    def test_source_refund_and_rollback(self):
        first = accounting.totals(self.db,"sample0",3)
        with self.db:
            self.db.execute("DELETE FROM progress WHERE owner='sample0' AND name='gamecost:3:one'")
        self.assertEqual(accounting.totals(self.db,"sample0",3)[0],first[0]+5)
        self.assertEqual(accounting.compare(self.db,"sample0",3),{})
        with self.assertRaises(ValueError),self.db:
            self.db.execute("INSERT INTO progress VALUES('sample0','flightrevive:3:cancel','0','1')")
            raise ValueError
        self.assertEqual(self.db.execute("SELECT count(*) FROM growth_dirty").fetchone(),(0,))
        self.assertFalse(self.db.execute("SELECT 1 FROM growth_postings WHERE source LIKE '%cancel'").fetchone())

    def test_snapshot_and_filtered_cursor(self):
        rows = list(entries(self.db,"sample0",3))
        wallet = snapshot(self.db,"sample0",3)
        for metric in ("points","stars","xp","earnedPoints"):
            self.assertEqual(sum(r[metric] for r in rows),wallet[metric])
        for i in range(28):
            with self.db:
                family_growth.ledger(self.db,"empty","parent","2026-12-03","阅读","确认",1,3,1)
        page = history(self.db,"empty",3,{"kind":"family"})
        page2 = history(self.db,"empty",3,{"kind":"family","cursor":page["cursor"]})
        self.assertEqual(len({r["key"] for r in page["items"]+page2["items"]}),28)
        self.assertEqual(event_day("2026-12-04T00:01:00+08:00"),"2026-12-04")
        self.assertEqual(event_day("2026-12-03T16:01:00.000Z:abc"),"2026-12-04")
