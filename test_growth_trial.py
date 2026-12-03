"""Consent, in-flight agreements, all-grade quotas and weekly settlements in an isolated family."""
from datetime import datetime
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import english_engine
import growth_trial as trial
import lan


class GrowthTrial(unittest.TestCase):
    child = ("child","同学",0,3)
    parent = ("adult","家长",1,3)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name)/"trial.db"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        self.day = "2026-12-03"
        clock = patch.object(trial,"today",side_effect=lambda:self.day)
        clock.start()
        self.addCleanup(clock.stop)
        with self.db:
            for uid in ("child","adult","sibling"):
                self.db.execute("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,3,0,0)",(uid,uid))
            self.db.execute("INSERT INTO administrators VALUES('adult')")

    def consent(self):
        settings = trial.manage(self.db,self.parent,{"owner":"child"})[1]
        payload = dict(owner="child",action="schedule",agreed=True,review=settings["review"])
        return trial.manage(self.db,self.parent,payload,True)

    def test_review_cancel_and_monday_boundary(self):
        self.assertEqual(trial.manage(self.db,self.child,{"owner":"sibling"})[0],403)
        self.assertEqual(trial.manage(self.db,self.parent,{"owner":"adult"})[0],404)
        code,result = self.consent()
        self.assertEqual((code,result["start"],result["state"]),(200,"2026-12-07","scheduled"))
        self.assertFalse(trial.is_active(self.db,"child"))
        self.assertEqual(trial.manage(self.db,self.parent,dict(owner="child",action="cancel",review="stale"),True)[0],409)
        self.assertEqual(trial.manage(self.db,self.parent,dict(owner="child",action="cancel",review=result["review"]),True)[1]["state"],"A")
        self.consent()
        self.day = "2026-12-07"
        self.assertTrue(trial.is_active(self.db,"child"))
        self.assertFalse(trial.is_active(self.db,"sibling"))

    def test_custom_english_rewards_never_mapped_implicitly(self):
        with self.db:
            self.db.execute("INSERT INTO household_reward_rules(rule,points) VALUES('english.budget',0)")
        self.assertEqual(self.consent()[0],409)

    def test_unpaid_imported_exchange_stays_in_legacy_until_reviewed(self):
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','exchange:3:4','0','4')")
        code,data = trial.manage(self.db,self.parent,{"owner":"child"})
        self.assertEqual((code,data["exchangeGaps"]),(200,[3]))
        self.assertEqual(self.consent()[0],409)

    def test_english_policy_is_fixed_when_session_is_created(self):
        self.consent()
        with self.db:
            for key,stamp in (("old","2026-12-06T23:59:59+08:00"),("new","2026-12-07T00:00:00+08:00")):
                self.db.execute("""INSERT INTO english_sessions(id,owner,request,digest,book,revision,scope,
                    game,plan,total,updated) VALUES(?,'child',?,'','demo','v','','','[]',1,?)""",
                    (key,key,int(datetime.fromisoformat(stamp).timestamp())))
            self.db.execute("UPDATE english_sessions SET updated=updated+86400 WHERE id='old'")
        ctx = SimpleNamespace(db=self.db,owner="child")
        self.assertFalse(trial.use_b_english(ctx,{"id":"old"}))
        self.assertTrue(trial.use_b_english(ctx,{"id":"new"}))

    def test_claims_share_daily_quota_keep_grade_and_roll_back_with_source(self):
        self.consent()
        self.day = "2026-12-08"
        def claim(key,grade,p,x):
            return trial.settle_learning(self.db,"child",grade,key,self.day,p,x,{"source":"test"})
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            first = claim("learn:a",3,5,4)
            self.assertEqual(claim("learn:a",3,5,4),first)
            self.assertTrue(claim("learn:b",4,5,4))
            self.assertIsNone(claim("learn:c",4,5,4))
            self.assertTrue(claim("break:a",4,0,3))
            self.assertIsNone(claim("break:b",3,0,3))
        self.day = "2026-12-09"
        with self.assertRaises(RuntimeError), self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self.assertIsNone(claim("break:b",3,0,3))
            self.assertTrue(claim("learn:rolled-back",4,5,4))
            raise RuntimeError
        self.assertEqual(self.db.execute("SELECT sum(points),sum(xp),sum(earned_delta) FROM family_ledger").fetchone(),(10,11,10))

    def test_weekly_stage_requires_two_verified_dates_and_fresh_reflection(self):
        self.consent()
        self.day = "2026-12-09"
        with self.db:
            row = self.db.execute("""INSERT INTO growth_goals(owner,kind,target,started,state)
                VALUES('child','math',2,'2026-12-07','complete')""")
            goal = {"id":row.lastrowid,"kind":"math","started":"2026-12-07"}
            trial.reserve_stage(self.db,"child",goal["id"],2,goal["started"])
            for d in ("2026-12-07","2026-12-09"):
                self.db.execute("""INSERT INTO progress VALUES('child',?,?,json_object('growthPolicy','B',
                    'growthDay',?,'grade',3,'id','2025-ihc-3-1','ok',1))""",("attempt:"+d,d,d))
                self.db.execute("""INSERT INTO progress VALUES('child',?,?,json_object('growthVerified',1,
                    'growthDay',?))""",("growth-math:attempt:"+d,d,d))
            trial.finish_stage(self.db,"child",goal,["2026-12-07"],self.day)
            trial.reflect_stage(self.db,"child","2026-12-07","这次换了画图的方法",self.day)
            self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],0)
            trial.finish_stage(self.db,"child",goal,["2026-12-07","2026-12-09"],self.day)
            trial.reflect_stage(self.db,"child","2026-12-07","这次换了画图的方法",self.day)
            trial.reflect_stage(self.db,"child","2026-12-07","重复提交",self.day)
        self.assertEqual(self.db.execute("SELECT grade,points,xp FROM family_ledger").fetchall(),[(3,5,5)])
