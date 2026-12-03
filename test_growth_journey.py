import json
from datetime import date
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import growth_journey as journey
import lan


class GrowthJourneyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name) / "family.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        journey.initialize(self.db)
        self.child = ("student","学生",0,1)
        self.other = ("other","另一个孩子",0,1)
        self.parent = ("adult","家长",1,3)
        self.day = "2026-12-03"
        clock = patch.object(journey,"today",side_effect=lambda:self.day)
        clock.start()
        self.addCleanup(clock.stop)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,1,0,0)",
                                [(a[0],a[1]) for a in (self.child,self.other,self.parent)])
            self.db.execute("INSERT INTO administrators VALUES('adult')")

    def read(self, who=None, **params):
        code,data = journey.read(self.db,who or self.child,params)
        self.assertEqual(code,200,data)
        return data

    def write(self, action, who=None, code=200, **params):
        status,data = journey.write(self.db,who or self.child,dict(action=action,**{"requestId":uuid4().hex,**params}))
        self.assertEqual(status,code,data)

    def attempt(self, day, correct, *, owner="student", mode="daily", qid="2025-ihc-1-1"):
        q = journey.math_bank()[qid]
        key = mode+"-"+day
        row = dict(id=qid,day=day,grade=q["grade"],input=q["answer"] if correct else "不确定",
                   ok=not correct,key=key,tryNo=1)
        with self.db:
            self.db.execute("INSERT INTO progress VALUES(?,?,?,?)",(owner,"attempt:"+key+":"+qid,day,json.dumps(row)))

    def test_personal_titles_follow_lifetime_experience(self):
        from family_growth import ledger
        self.write("wearTitle",code=409,stage=11)
        with self.db:
            ledger(self.db,"student","adult",self.day,"成长记录","确认",0,3,1200)
        self.assertEqual(self.read()["level"]["stage"],11)
        self.write("wearTitle",stage=1)
        self.assertEqual(self.read()["level"]["title"],"林间起步 · 叶芽")
        self.write("wearTitle",who=self.parent,code=403,owner="student",stage=11)

    def test_parent_summary_separates_income_spending_and_refunds(self):
        from family_growth import ledger
        from growth_history import parent_summary
        with self.db:
            for day in ("2026-10-25","2026-11-22"):
                ledger(self.db,"student","adult",day,"确认任务","确认",16,1,xp=0)
            self.db.execute("""INSERT INTO family_rewards(owner,title,cost) VALUES('student','小心愿',5)""")
            reward, = self.db.execute("SELECT last_insert_rowid()").fetchone()
            self.db.execute("""INSERT INTO growth_wishes(owner,reward,grade,title,createdOn,status)
                  VALUES('student',?,1,'小心愿','2026-12-01','active')""",(reward,))
            self.db.execute("INSERT INTO progress VALUES('student','exchange:1:1','2026-11-23T01:00:00Z','1')")
        report = parent_summary(self.db,"student","2026-12-03")
        self.assertTrue(report["checkRewards"])
        self.assertEqual([(r["income"],r["spent"]) for r in report["periods"]],[(16,0),(16,5)])
        self.assertEqual(parent_summary(self.db,"other","2026-12-03")["balance"],0)

    def test_archive_uses_real_dates_and_verified_evidence(self):
        self.attempt("2026-11-23",False)
        self.attempt("2026-12-01",True,mode="review")
        self.attempt("2026-12-03",True,owner="other")
        page = self.read()
        cards = {c["key"]:c for c in page["report"]["cards"]}
        self.assertEqual(page["report"]["activeDays"],1)
        self.assertEqual(cards["reflect"]["count"],1)
        self.assertEqual(cards["math"]["count"],1)
        self.assertIn("首试答对",cards["reflect"]["examples"][0]["source"])
        self.assertEqual(self.read(period="month",day="2026-11-02")["report"]["cards"][0]["count"],1)
        self.assertEqual(self.read(self.other)["report"]["cards"][-1]["count"],0)
        self.assertEqual(journey.read(self.db,self.other,{"owner":"student"})[0],403)
        self.assertEqual(journey.read(self.db,None,{})[0],401)
        self.assertEqual(self.read(self.parent,owner="student")["cards"],page["cards"])
        self.assertEqual(journey.bounds("semester",date(2026,1,5)),(date(2025,8,1),date(2026,1,31)))

    def test_goal_pause_resume_idempotency_and_evidence_only_completion(self):
        request=uuid4().hex
        for _ in range(2):
            self.write("selectGoal",kind="math",target=2,requestId=request)
        self.write("selectGoal",kind="life",target=2,requestId=request,code=409)
        self.write("selectGoal",self.parent,owner="student",kind="math",target=1,code=403)
        g=self.read()["goal"]
        self.write("finish",id=g["id"],version=1,code=409)
        self.attempt(self.day,True)
        self.write("pause",id=g["id"],version=1)
        self.day="2026-12-04"
        self.attempt(self.day,True)
        self.assertEqual(self.read()["goal"]["days"],["2026-12-03"])
        self.day="2026-12-05"
        self.write("resume",id=g["id"],version=1,code=409)
        self.write("resume",id=g["id"],version=2)
        self.attempt(self.day,False)
        self.write("finish",id=g["id"],version=3)
        page=self.read()
        self.assertIsNone(page["goal"])
        self.assertEqual(page["history"][0]["state"],"complete")
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],0)

    def test_notes_by_reader_replay_conflict_and_empty_income(self):
        args=dict(period="year",day=self.day,note="学会检查题意",version=0,requestId=uuid4().hex)
        self.write("savePage",**args)
        self.write("savePage",**args)
        self.write("savePage",self.parent,owner="student",period="year",note="能自己核对一次",version=0)
        self.write("savePage",period="year",note="旧页",version=0,code=409)
        notes=self.read(period="year")["notes"]
        self.assertEqual(notes["student"]["note"],args["note"])
        self.assertEqual(notes["parent"]["version"],1)
        self.assertFalse(self.read(self.other,period="year")["notes"])
        self.assertEqual(self.read()["report"]["activeDays"],0)

    def test_four_full_weeks_forecast_never_credits_a_wallet(self):
        self.attempt("2026-11-23",True)
        self.attempt("2026-12-03",True,owner="other")
        with self.db:
            key = self.db.execute("""INSERT INTO family_tasks
                (owner,title,condition,category,difficulty,minutes,points,review,startDay,repeat)
                VALUES('student','整理','放回原处','chore',2,4,9,1,'2026-11-01','daily')""").lastrowid
            self.db.execute("""INSERT INTO family_checkins(task,day,status,note,version,approvedOn)
                VALUES(?,'2026-11-23','approved','完成',1,'2026-11-24')""",(key,))
            self.db.execute("""INSERT INTO family_checkins(task,day,status,note,version)
                VALUES(?,'2026-12-02','pending','待确认',1)""",(key,))
            self.db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,xp,grade,task,taskDay)
                VALUES('student','adult','2026-11-24','整理','任务完成',9,9,1,?,'2026-11-23')""",(key,))
        self.assertEqual(journey.read(self.db,self.child,{"view":"preview"})[0],403)
        data=self.read(self.parent,owner="student",view="preview")
        self.assertEqual((data["start"],data["end"]),("2026-11-02","2026-11-29"))
        # The old ledger + browser reward replay follows the stored old correctness field (false in this fixture).
        # The preview accepts its actual answer, but cannot allocate an unverified old success as a new slot.
        last=data["weeks"][-1]
        self.assertEqual((last["actualP"],last["actualXp"]),(9,9))
        self.assertEqual((last["taskMax"],last["candidateP"],last["candidateXp"]),(5,5,5))
        self.assertEqual((data["pendingPrice"],data["pendingTasks"],data["recurringTasks"]),(9,1,1))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],1)

    def test_forecast_uses_locked_a_and_current_b_rates_with_separate_family_budgets(self):
        import activity_rewards
        from family_growth import ledger
        qid="2025-ihc-1-1"
        self.attempt("2026-12-01",True,qid=qid)
        with self.db:
            name,raw=self.db.execute("SELECT name,value FROM progress WHERE owner='student' AND name LIKE 'attempt:%'").fetchone()
            self.db.execute("UPDATE progress SET value=? WHERE owner='student' AND name=?",(json.dumps(json.loads(raw)|{"ok":True}),name))
            receipt=dict(growthPolicy="A",growthManaged=True,growthDay="2026-11-23",growthFirst=True,
                         growthAwarded=True,growthPoints=37,growthStars=3,growthXp=8)
            self.db.execute("INSERT INTO progress VALUES('student',?,?,?)",("growth-math:"+name,self.day,json.dumps(receipt)))
            ledger(self.db,"student","adult","2026-11-23","练习成长经验","答题",0,1,8)
            self.db.execute("INSERT INTO family_point_rules VALUES('student','[3,9,10,12,15]')")
            self.db.executemany("INSERT INTO family_reward_rules(owner,rule,points,xp) VALUES('student',?,?,?)",[
                ("math.original",200,141),("trial.original",2,3),("trial.learn",7,6),
                ("trial.break",4,8),("family.chore",7,12)])
            for cat,difficulty in (("chore",1),("sport",2)):
                key=self.db.execute("""INSERT INTO family_tasks
                    (owner,title,condition,category,difficulty,minutes,points,review,startDay,repeat)
                    VALUES('student','活动','已完成',?,?,4,3,1,'2026-11-01','daily')""",(cat,difficulty)).lastrowid
                self.db.execute("INSERT INTO family_checkins(task,day,note,status,version) VALUES(?,'2026-11-23','','approved',1)",(key,))
            self.db.execute("INSERT INTO family_checkins(task,day,note,status,version) VALUES(?,'2026-11-24','','pending',1)",(key,))
            activity_rewards.lock(self.db,"student","family_day",f"{key}:2026-11-24",{"points":23,"xp":1,"stars":0})
            self.db.execute("""INSERT INTO english_sessions(id,owner,request,digest,book,revision,scope,game,plan,total,updated)
                            VALUES('s','student','r','e','book','1','unit','x','[]',1,0)""")
            self.db.execute("""INSERT INTO english_answers(session,idx,owner,book,unit,item,kind,mode,game,at,day,answer,expected,
                ms,hint,skipped,correct,introduced,reviewed,mastered,points,feedback)
                VALUES('s',0,'student','book','u','word','v','x','x',0,'2026-11-23','ok','ok',10,0,0,1,0,0,1,0,'')""")
        info=self.read(self.parent,owner="student",view="preview")
        week=info["weeks"][-1]
        self.assertEqual(info["incomplete"],[])
        self.assertEqual((week["actualP"],week["actualXp"],info["pendingPrice"]),(37,8,23))
        self.assertEqual((week["taskMax"],week["taskMaxXp"]),(9,12))
        self.assertEqual((week["studySlots"],week["originalFirst"],week["breakthroughDays"]),(1,1,1))
        self.assertEqual((week["candidateP"],week["candidateXp"]),(9+7+2+4,12+6+3+8))

    def test_unmapped_custom_pay_or_old_english_cap_suppresses_b_estimate_only(self):
        import english_engine
        with self.db:
            self.db.execute("INSERT INTO family_reward_rules(owner,rule,stars) VALUES('student','oral.good',7)")
            self.db.execute("INSERT INTO family_reward_rules(owner,rule,points) VALUES('other','oral.good',8)")
        forecast=lambda:self.read(self.parent,owner="student",view="preview")
        self.assertEqual(forecast()["incomplete"],[])
        with self.db:
            self.db.execute("UPDATE family_reward_rules SET xp=5 WHERE owner='student'")
        info=forecast()
        self.assertEqual(info["incomplete"],["口语结课"])
        self.assertTrue(all(w["candidateP"] is None and w["candidateXp"] is None and w["actualP"]==0 for w in info["weeks"]))
        with self.db:
            self.db.execute("DELETE FROM family_reward_rules WHERE owner='student'")
            english_engine.put_prefs(self.db,"student",{"cap":0})
        info=forecast()
        self.assertFalse(info["standardEnglish"])
        self.assertIn("教材英语的原有分值或每日上限",info["incomplete"])
        self.assertIsNone(info["weeks"][-1]["candidateP"])
