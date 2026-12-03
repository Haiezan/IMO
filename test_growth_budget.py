"""A household preview compares negotiated tasks without touching active contracts or balances."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import family_growth as family
from growth_budget import changes
import lan


class BudgetPreviewTests(unittest.TestCase):
    day = "2026-12-03"
    parent = ("adult","adult",1,3)
    child = ("child","child",0,4)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name)/"budget.db"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        self.enterContext(patch.object(family,"today",return_value=self.day))
        with self.db:
            for uid,g in (("adult",3),("child",4),("sibling",3)):
                self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',?)",(uid,uid,g))
            self.db.execute("INSERT INTO administrators VALUES('adult')")

    def task(self, difficulty=2, points=5, owner="child", repeat="daily"):
        with self.db:
            return self.db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,
                points,review,startDay,repeat) VALUES(?,?,?,'chore',?,5,?,1,?,?)""",
                (owner,"整理","放回原位",difficulty,points,self.day,repeat)).lastrowid

    def preview(self, ids=(), **options):
        inputs = {"action":"previewBudget","owner":"child","startDay":self.day,
                  "proposed":[{"task":key,"points":price} for key,price in ids],**options}
        return family.write(self.db,self.parent,inputs)

    def test_only_points_limited_and_reversal_preserves_slot(self):
        first, hard, third = self.task(3,12),self.task(5,12),self.task(2,5)
        before = self.db.total_changes
        code,data = self.preview([(first,8),(hard,3),(third,5)])
        self.assertEqual(code,200,data)
        self.assertEqual(len(data["days"]),7)
        day = data["days"][0]
        self.assertEqual([r["outcome"] for r in day["tasks"]],["reserved","reserved","over"])
        self.assertEqual((day["points"],day["xp"],day["legacyTotal"]),(11,11,29))
        r=day["tasks"][0]
        deltas=[changes(r,a,b) for a,b in [("open","approved"),("approved","approved"),
                                             ("approved","undone"),("undone","approved")]]
        self.assertEqual([d["points"] for d in deltas],[8,0,-8,8])
        self.assertTrue(all(d["claim"]==["child",first,self.day] and d["grade"]==4 for d in deltas))
        # Points capacity is checked separately from the XP capacity.
        _,other = self.preview([(first,10),(third,8),(hard,3)])
        self.assertEqual([t["points"] for t in other["days"][0]["tasks"]],[10,0,3])
        self.assertEqual(self.db.total_changes,before)
        self.assertEqual(family.wallet(self.db,"child"),(0,0))

    def test_existing_and_inflight_commitments_have_priority(self):
        old = self.task(5,99)
        new = self.task(1,3)
        with self.db:
            self.db.execute("INSERT INTO family_checkins(task,day,note,status,version) VALUES(?,?,'','undone',2)",
                            (old,self.day))
            family.ledger(self.db,"child","child",self.day,"已确认","任务完成",99,3,99,old,self.day)
            family.ledger(self.db,"child","child",self.day,"已撤销","撤销打卡",-99,3,-99,old,self.day)
        _,preview = self.preview([(new,3),(old,5)])
        today,tomorrow=preview["days"][:2]
        legacy, blocked=today["tasks"]
        self.assertEqual((legacy["outcome"],legacy["points"],legacy["grade"],legacy["net"]["points"]),
                         ("legacy",99,3,0))
        self.assertEqual((blocked["outcome"],today["freePoints"],today["freeXp"]),("over",0,None))
        self.assertEqual(tomorrow["tasks"][0]["claim"],["child",new,"2026-12-04"])
        self.assertEqual(tomorrow["tasks"][0]["grade"],4)
        with self.db:
            self.db.execute("UPDATE family_tasks SET archivedOn=? WHERE id=?",(self.day,old))
        _,preview = self.preview([(new,3)])
        self.assertEqual(preview["days"][0]["legacyTotal"],102)
        self.assertEqual(len(preview["days"][1]["tasks"]),1)

    def test_owner_appointment_date_and_pending_old_prices(self):
        own,foreign = self.task(points=8,repeat="once"),self.task(owner="sibling")
        self.assertEqual(self.preview([(foreign,5)])[0],409)
        self.assertEqual(self.preview([(own,5),(own,2)])[0],400)
        self.assertEqual(self.preview([(own,-1)])[0],400)
        self.assertEqual(self.preview([(own,0)])[1]["days"][0]["tasks"][0]["requestedPoints"],0)
        self.assertEqual(self.preview([],startDay="2026-12-01")[0],400)
        self.assertEqual(self.preview([],days=30)[0],400)
        self.assertEqual(family.write(self.db,self.child,dict(action="previewBudget",startDay=self.day))[0],403)
        code,d = self.preview()
        self.assertEqual((code,d["days"][0]["tasks"][0]["points"],d["days"][1]["tasks"]),(200,8,[]))
        req = {"action":"checkin","task":own,"day":self.day,"note":"归位","requestId":uuid4().hex}
        with patch("family_assessment.assess",return_value=dict(verdict="pass",score=88,feedback="已核对",writing=None)):
            self.assertEqual(family.write(self.db,self.child,req)[0],200)
        _,d=self.preview([(own,1)])
        self.assertEqual((d["days"][0]["tasks"][0]["outcome"],d["days"][0]["tasks"][0]["state"]),("legacy","pending"))
        self.assertEqual(family.wallet(self.db,"child"),(0,0))

    def command(self, who, action, code=200, **data):
        data.setdefault("requestId",uuid4().hex)
        if who[2]:
            data.setdefault("owner","child")
        actual,result=family.write(self.db,who,dict(action=action,**data))
        self.assertEqual(actual,code,result)

    def signed(self, *, code=200, **terms):
        task=dict(title="归位",condition="独立放好三样物品",category="chore",difficulty=2,
                  minutes=5,repeat="daily",review=True,startDay=self.day,growthPolicy="B1",
                  settlementSource="household",priority=5)
        self.command(self.parent,"createTask",code,**(task|terms))
        if code==200:
            return self.db.execute("SELECT max(id) FROM family_tasks").fetchone()[0]

    def test_signed_price_review_reversal_and_cross_grade(self):
        self.enterContext(patch("growth_budget.trial_active",return_value=True))
        self.command(self.parent,"setPointScale",amounts=[1,3,6,9,12],previous=list(family.POINTS))
        task=self.signed()
        check=dict(task=task,day=self.day,note="已归位",version=0,requestId=uuid4().hex)
        with patch("family_assessment.assess",return_value=dict(verdict="pass",score=80,feedback="达标",writing=None)):
            for _ in range(2):
                self.command(self.child,"checkin",**check)
        with self.db:
            self.db.execute("UPDATE users SET grade=5 WHERE id='child'")
        approve=dict(task=task,day=self.day,decision="approve",version=1,requestId=uuid4().hex)
        with patch.object(family,"today",return_value="2026-12-04"), patch("growth_budget.trial_active",return_value=False):
            for _ in range(2):
                self.command(self.parent,"reviewTask",**approve)
            self.assertEqual((family.available_points(self.db,"child",4),family.wallet(self.db,"child")),(3,(3,3)))
            args=dict(task=task,day=self.day)
            self.command(self.parent,"correctAssessment",**args,version=2,assessment=dict(verdict="fail",score=40))
            self.command(self.parent,"correctAssessment",**args,version=3,assessment=dict(verdict="pass",score=65))
            self.assertEqual(self.db.execute("SELECT grade,points,xp FROM family_ledger ORDER BY id").fetchall(),
                             [(4,3,3),(4,-3,-3),(4,3,3)])
            # A signed recurring plan continues at its own price when the parent returns to A.
            with patch("family_assessment.assess",return_value=dict(verdict="pass",score=80,feedback="达标",writing=None)):
                self.command(self.child,"checkin",task=task,day="2026-12-04",note="收拾好了")
            self.command(self.parent,"reviewTask",task=task,day="2026-12-04",version=1,decision="approve")
            self.assertEqual(family.wallet(self.db,"child"),(6,6))

    def test_active_trial_requires_accepted_terms_and_respects_old_promises(self):
        self.enterContext(patch("growth_budget.trial_active",return_value=True))
        old=self.task(points=12)
        self.signed(code=409,growthPolicy=None)
        self.signed(code=409)  # 12 + 5 would exceed the daily budget.
        subject=self.signed(settlementSource="subject",review=False)
        data=dict(task=subject,day=self.day,note="学习目标已完成")
        with patch("family_assessment.assess",return_value=dict(verdict="pass",score=90,feedback="达标",writing=None)):
            self.command(self.child,"checkin",**data)
        self.assertEqual(family.wallet(self.db,"child"),(0,0))
        self.assertEqual(self.db.execute("SELECT points,xp,outcome FROM growth_family_slots WHERE task=?",(subject,)).fetchone(),
                         (0,0,"subject"))
        self.assertEqual(self.db.execute("SELECT points,growthPolicy FROM family_tasks WHERE id=?",(old,)).fetchone(),(12,"A"))
        low=self.signed(difficulty=1)
        self.assertEqual(self.db.execute("SELECT points,xp FROM growth_family_slots WHERE task=?",(low,)).fetchone(),(3,3))

    def test_mixed_batch_has_independent_contracts_and_stale_retry_is_atomic(self):
        self.enterContext(patch("growth_budget.trial_active",side_effect=lambda db,owner,day:owner=="child"))
        task=dict(title="独立整理",condition="放好物品",category="chore",difficulty=1,minutes=5,repeat="once",
                  startDay=self.day,review=True,settlementSource="record")
        batch=dict(owners=["sibling","child"],tasks=[task],growthPolicies={"sibling":"A","child":"A"})
        self.command(self.parent,"createBatch",409,**batch)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_tasks").fetchone(),(0,))
        self.command(self.parent,"createBatch",**(batch|{"growthPolicies":{"sibling":"A","child":"B1"}}))
        self.assertEqual(self.db.execute("SELECT owner,growthPolicy,settlementSource FROM family_tasks ORDER BY owner").fetchall(),
                         [("child","B1","record"),("sibling","A","household")])

    def test_extra_contribution_and_future_overlaps(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES(?,?,?)",
                            ("child","2026-11-30","adult"))
        opts=dict(settlementSource="contribution",difficulty=1,repeat="once")
        self.signed(**opts)
        self.signed(**opts,code=409,startDay="2026-12-06")
        self.signed(**opts,startDay="2026-12-07")
        self.signed(**opts,review=False,code=400,startDay="2026-12-14")
        self.signed(difficulty=5,repeat="once",startDay="2026-12-15")
        self.signed(difficulty=1,code=409,startDay="2026-12-08")

    def test_subject_paper_and_disabled_english_cannot_pay_family_rewards(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('child',?,'adult')",(self.day,))
        for source in ("household","contribution"):
            for origin in ("platform","paper","routine"):
                self.signed(code=400,settlementSource=source,category="math",evidenceOrigin=origin)
        self.signed(code=400,category="math",evidenceOrigin="separate",separateWork="自己测量餐桌",review=False)
        # Existing work may always be documented, even while points are disabled.
        with self.db:
            self.db.execute("INSERT INTO household_reward_rules(rule,points) VALUES('english.budget',0)")
        self.signed(code=409,category="english",evidenceOrigin="separate",separateWork="另写一份家庭菜单")
        self.signed(category="english",settlementSource="record",evidenceOrigin="paper")
        self.assertEqual(self.db.execute("SELECT sum(points),sum(xp) FROM growth_family_slots").fetchone(),(0,5))
        task=self.signed(category="math",evidenceOrigin="separate",separateWork="测量餐桌并向家长讲解草图")
        action=dict(task=task,day=self.day,version=1)
        with patch("family_assessment.assess",return_value=dict(verdict="pass",score=80,feedback="达标",writing=None)):
            self.command(self.child,"checkin",task=task,day=self.day,note="附上自己测量的草图")
        self.command(self.parent,"reviewTask",409,decision="approve",**action)
        self.command(self.parent,"correctAssessment",409,assessment=dict(verdict="pass",score=80),**action)
        self.command(self.parent,"reviewTask",decision="approve",confirmSeparateWork=True,**action)
        self.assertEqual(family.wallet(self.db,"child"),(5,5))

    def test_subject_link_is_owned_single_source_and_mirrors_without_second_award(self):
        from growth_budget import sync_subject
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('child',?,'adult')",(self.day,))
            self.db.executemany("""INSERT INTO growth_learning_goals(id,owner,grade,day,purpose,domain,session_key,state)
                VALUES(?,?,4,?,'new','original','example','open')""",[("goal","child",self.day),("other","sibling",self.day)])
        terms=dict(category="math",repeat="once",linkedGoal="goal",settlementSource="subject",evidenceOrigin="platform")
        self.signed(**(terms|{"linkedGoal":"other"}),code=404)
        self.signed(**(terms|{"settlementSource":"household"}),code=400)
        task=self.signed(**terms)
        self.signed(**terms,code=409)
        self.command(self.child,"checkin",409,task=task,day=self.day,note="重复申领")
        with self.db:
            self.db.execute("UPDATE growth_learning_goals SET state='earned' WHERE id='goal'")
            sync_subject(self.db,"child","goal")
            sync_subject(self.db,"child","goal")
        self.command(self.child,"undo",409,task=task,day=self.day,version=1)
        self.assertEqual(self.db.execute("SELECT task,status,version FROM family_checkins").fetchall(),[(task,"approved",1)])
        self.assertEqual(family.wallet(self.db,"child"),(0,0))

    def test_basic_subject_link_uses_reserved_question_subject(self):
        from growth_budget import evidence_terms,subject_category
        with self.db:
            self.db.execute("""INSERT INTO growth_learning_goals(id,owner,grade,day,purpose,domain,session_key,state)
                VALUES('unit','child',4,?,'new','basic','session','open')""",(self.day,))
            self.db.execute("""INSERT INTO growth_learning_items(goal,item,content_key,stage,idx)
                VALUES('unit','basic-zh-4-word3','word',0,0)""")
        self.assertEqual(subject_category(self.db,"unit","basic"),("chinese","基础语文"))
        task=dict(category="chinese",startDay=self.day,repeat="once")
        self.assertEqual(evidence_terms(self.db,"child",task,{"linkedGoal":"unit"},"subject")[2],"unit")
        with self.assertRaises(family.Invalid):
            evidence_terms(self.db,"child",dict(task,category="math"),{"linkedGoal":"unit"},"subject")

    def test_compatibility_host_cannot_issue_new_b_contracts_via_family_or_batch(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('child',?,'adult')",(self.day,))
        signed=self.signed(repeat="once",review=False)
        base=dict(title="新任务",condition="归位",category="chore",difficulty=1,minutes=3,review=True,
                  repeat="once",startDay=self.day,growthPolicy="B1",settlementSource="household",priority=3)
        for spec in (dict(action="createTask",owner="child",**base),
                     dict(action="createTask",owner="child",**(base|{"growthPolicy":"A"})),
                     dict(action="createBatch",owners=["sibling","child"],tasks=[base],growthPolicies={"child":"B1"})):
            self.assertEqual(family.write(self.db,self.parent,spec|{"requestId":uuid4().hex},allow_trial=False)[0],409)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_tasks").fetchone(),(1,))
        status,snap=family.read(self.db,self.parent,{"owner":"child"},allow_trial=False)
        self.assertEqual((status,snap.get("contractsPaused")),(200,True))
        with patch("family_assessment.assess",return_value=dict(verdict="pass",score=80,feedback="达标",writing=None)):
            code,_=family.write(self.db,self.child,dict(action="checkin",task=signed,day=self.day,
                     note="原约",requestId=uuid4().hex),allow_trial=False)
            self.assertEqual((code,family.wallet(self.db,"child")),(200,(5,5)))


if __name__=="__main__":
    unittest.main()
