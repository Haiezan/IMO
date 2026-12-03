"""In-flight activity prices, independent reward units and quota-safe corrections."""
import unittest
from unittest.mock import patch

import growth_trial
import homework
import oral
import reward_wallet
import test_english_engine
import test_family_growth
import test_growth_budget
import test_growth_trial
import test_homework


class ActivityRewards(unittest.TestCase):
    def fixture(self,case):
        fixture=case()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        self.db=fixture.db
        return fixture

    def rule(self,owner,key,p,xp,stars):
        with self.db:
            self.db.execute("""INSERT INTO household_reward_rules(rule,points,xp,stars) VALUES(?,?,?,?)
                ON CONFLICT(rule) DO UPDATE SET points=excluded.points,xp=excluded.xp,stars=excluded.stars""",
                (key,p,xp,stars))

    def amounts(self,row):
        return tuple(row.get(key,0) for key in ("points","xp","stars"))

    def test_family_each_day_locks_its_own_rate_through_review_and_reversal(self):
        f=self.fixture(test_family_growth.FamilyGrowthTests)
        self.rule("child","family.chore",0,7,3)
        task=f.task(review=True)
        f.checkin(task)
        self.rule("child","family.chore",2,0,4)
        f.command(f.adult,"reviewTask",task=task,day=f.day,version=1,decision="approve")
        self.assertEqual(self.amounts(f.snapshot()["ledger"][0]),(0,7,3))
        next_day="2026-12-01"
        with patch("family_growth.today",return_value=next_day):
            self.assertEqual(self.amounts(f.snapshot()["tasks"][0]),(2,0,4))
            f.command(f.child,"checkin",task=task,day=next_day,version=0,note="全部归位")
            self.rule("child","family.chore",8,8,8)
            self.assertEqual(self.amounts(f.snapshot(f.adult,owner="child")["pending"][0]),(2,0,4))
            f.command(f.adult,"reviewTask",task=task,day=next_day,version=1,decision="approve")
            f.command(f.adult,"correctAssessment",task=task,day=next_day,version=2,assessment=dict(verdict="fail",score=30))
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger ORDER BY id").fetchall(),
                         [(0,7,3),(2,0,4),(-2,0,-4)])

    def test_trial_family_pure_stars_locked_and_unpaid_sources_ignore_category_price(self):
        f=self.fixture(test_growth_budget.BudgetPreviewTests)
        self.enterContext(patch("growth_budget.trial_active",return_value=True))
        self.rule("child","family.chore",0,16,1)
        large=f.signed(review=False)
        self.rule("child","family.chore",0,0,6)
        paid=f.signed(review=False)
        record=f.signed(settlementSource="record",review=False)
        self.rule("child","family.chore",1,1,1)
        assessment=dict(verdict="pass",score=80,feedback="达标",writing=None)
        with patch("family_assessment.assess",return_value=assessment):
            for task in (large,paid,record):
                f.command(f.child,"checkin",task=task,day=f.day,note="归位")
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger").fetchall(),[(0,16,1),(0,0,6),(0,5,0)])
        f.command(f.child,"undo",task=paid,day=f.day,version=1)
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger ORDER BY id DESC LIMIT 1").fetchone(),
                         (0,0,-6))

    def test_pending_homework_keeps_grade_prices_and_corrects_all_units(self):
        f=self.fixture(test_homework.HomeworkTests)
        self.rule("student","homework.excellent",4,0,9)
        self.rule("student","homework.pass",0,7,0)
        with patch.object(homework,"assess",side_effect=ValueError):
            _,record=f.submit()
        self.rule("student","homework.excellent",1,1,1)
        def score(number,version):
            code,value=homework.correct_score(self.db,"admin",dict(id=record["id"],version=version,score=number,feedback="已核对"))
            self.assertEqual(code,200,value)
            return value
        self.assertEqual(self.amounts(score(98,1)),(4,0,9))
        self.assertEqual(reward_wallet.account_snapshot(self.db,"student")["stars"],9)
        self.assertEqual(self.amounts(score(61,2)),(0,7,0))
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger ORDER BY id").fetchall(),
                         [(4,0,0),(-4,7,0)])
        self.assertEqual(homework.correct(self.db,"admin",dict(id=record["id"],previous=0,stars=999,version=3))[0],200)
        self.assertEqual(homework.snapshot(self.db,"student")["records"][0]["stars"],999)
        self.assertEqual(self.amounts(score(30,4)),(0,0,0))

    def test_english_only_xp_and_stars_keep_session_rates_and_daily_limit(self):
        f=self.fixture(test_english_engine.EnglishTests)
        f.configure(cap=1)
        self.rule("alice","english.first",0,6,3)
        session=f.start(items=[f.w["id"]],mode="en_zh")
        self.rule("alice","english.first",0,8,9)
        for _ in range(2):
            value=f.answer(session,f.w["zh"])
            self.assertEqual(self.amounts(value["feedback"]),(0,6,3))
            self.assertEqual(self.amounts(value["summary"]),(0,6,3))
        self.assertEqual(self.amounts(f.practice("spell",f.words[1]["en"],f.words[1])["feedback"]),(0,8,0))
        f.now+=86400
        f.configure(cap=0)
        self.assertEqual(self.amounts(f.practice("spell",f.words[2]["en"],f.words[2])["feedback"]),(0,8,0))
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger").fetchall(),[(0,6,3),(0,8,0),(0,8,0)])

    def test_oral_same_topic_uses_first_course_terms_with_upgrade_only(self):
        self.fixture(test_homework.HomeworkTests)
        scores=[1,1,1,1]
        def tutor(grade,topic,turns,finish=False):
            return dict(scores=scores,feedback="达标",practice="Try again.") if finish else dict(say="What do you like?")
        self.enterContext(patch.object(oral,"ai",side_effect=tutor))
        self.enterContext(patch.object(oral,"transcribe",return_value="An apple, please."))
        def call(action,**values):
            code,data=oral.handle(self.db,"student",1,dict(action=action,**values),family=True)
            self.assertEqual(code,200,data)
            return data
        def end(lesson):
            while len(lesson["turns"])//2<lesson["limit"]:
                args=dict(id=lesson["id"],version=len(lesson["turns"]))
                heard=call("listen",audio="sample",**args)
                lesson=call("turn",answer=heard["heard"],**args)
            return call("finish",id=lesson["id"],version=len(lesson["turns"]))["review"]["payment"]
        self.rule("student","oral.pass",2,0,0)
        self.rule("student","oral.excellent",3,4,5)
        lesson=call("start",topic=0)
        self.rule("student","oral.pass",9,9,9)
        self.assertEqual(self.amounts(end(lesson)),(2,0,0))
        scores[:]=[2,2,2,2]
        self.assertEqual(self.amounts(end(call("start",topic=0))),(1,4,5))
        scores[:]=[1,1,1,1]
        self.assertEqual(self.amounts(end(call("start",topic=0))),(0,0,0))
        self.assertEqual(reward_wallet.account_snapshot(self.db,"student")["stars"],5)

    def test_trial_reserved_terms_breakthrough_and_zero_price_slot(self):
        f=self.fixture(test_growth_trial.GrowthTrial)
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('child',?,'adult')",(f.day,))
        self.rule("child","trial.learn",0,0,6)
        self.rule("child","trial.break",2,0,0)
        self.rule("child","trial.stage",0,9,0)
        with self.db:
            for kind,ref in (("learn","a"),("stage","a")):
                growth_trial.lock_price(self.db,"child",kind,ref)
        self.rule("child","trial.learn",0,0,0)
        self.rule("child","trial.stage",9,9,9)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            def claim(kind,ref):
                return growth_trial.settle_learning(self.db,"child",3,kind+":"+ref,f.day,*growth_trial.TERMS[kind][:2],{})
            self.assertTrue(claim("learn","a"))
            self.assertTrue(claim("stage","a"))
            self.assertTrue(claim("break","a"))
            growth_trial.lock_price(self.db,"child","learn","b")
            self.assertIsNone(claim("learn","b"))
            self.assertIsNone(claim("learn","c"))
            self.assertIsNone(claim("break","b"))
        self.assertEqual(self.db.execute("SELECT points,xp,stars FROM family_ledger ORDER BY id").fetchall(),
                         [(0,0,6),(0,9,0),(2,0,0)])
