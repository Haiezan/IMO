from contextlib import closing
from pathlib import Path
import tempfile
import unittest
import sqlite3

import family_growth
import growth_accounting as accounting
from growth_history import entries, event_day, history
import lan
from reward_wallet import snapshot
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
            for g in range(1,9):
                self.assertEqual(accounting.compare(self.db,owner,g),{},(owner,g))
        count = self.db.execute("SELECT count(*) FROM growth_postings").fetchone()
        accounting.enable(self.db,self.path)
        self.assertEqual(count,self.db.execute("SELECT count(*) FROM growth_postings").fetchone())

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
