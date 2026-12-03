"""Family trial math receipts and leisure contracts across the A/B boundary."""
from concurrent.futures import ThreadPoolExecutor
import json
import unittest
from unittest.mock import patch

import games
import growth_math
import growth_history
import growth_trial
import homework
import lan
import paper_flight
import test_paper_flight
import test_progress_validation


class TrialMath(unittest.TestCase):
    server = test_progress_validation.HttpChecks.server
    post = test_progress_validation.HttpChecks.post
    student_server = test_progress_validation.HttpChecks.student_server

    def setUp(self):
        self.host,self.path,self.headers=self.student_server()
        self.host.growth_preview=True
        self.day=homework.today()
        self.db=lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.bank=lan.question_assets()[1]

    def row(self,qid,key,stamp="0",day=None,**extra):
        grade,answer=self.bank[qid]
        return dict(name=f"attempt:{key}:{qid}",stamp=stamp,value=dict(
            day=day or self.day,key=key,id=qid,grade=grade,input=answer,ok=True)|extra)

    def activate(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('sample',?,'sample')",
                            (self.day,))

    def sync(self,rows):
        return self.post(self.host,"/api/progress",dict(owner="sample",rows=rows),self.headers)

    def set_rule(self,key,points=None,xp=None,stars=None):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO household_reward_rules VALUES(?,?,?,?)",(key,points,xp,stars))

    def receipt_for(self,row):
        found=self.db.execute("SELECT value FROM progress WHERE owner='sample' AND name=?",
                              (growth_math.PREFIX+row["name"],)).fetchone()
        return json.loads(found[0]) if found else None

    def test_custom_a_concurrent_first_repeat_history_and_b_isolation(self):
        ids=[q for q,(g,a) in self.bank.items() if g==1 and a][:3]
        historic=self.row(ids[0],"historic",stamp="9")
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('sample',?,?,?)",(historic["name"],"9",json.dumps(historic["value"])))
        self.set_rule("math.original",17,9,8)
        new=self.row(ids[1],"ordinary",stamp="2",growthPoints=999,growthAwarded=True)
        also=self.row(ids[1],"another-device",stamp="1",growthXp=999)
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(lambda r:self.sync([r]),[new,also])),[200,200])
        pair=[self.receipt_for(r) for r in [new,also]]
        self.assertEqual(sorted((r["growthPoints"],r["growthXp"],r["growthStars"]) for r in pair),[(0,0,0),(17,9,8)])
        self.assertIsNone(self.receipt_for(historic))
        replay=self.row(ids[0],"late",stamp="0",day="2024-02-01")
        self.assertEqual(self.sync([replay]),200)
        self.assertFalse(self.receipt_for(replay)["growthAwarded"])
        self.set_rule("math.original",None,None,None)
        self.assertEqual(self.sync([new,also,self.row(ids[1],"after-reset")]),200)
        self.assertEqual([self.receipt_for(r) for r in (new,also)],pair)
        wallet=lan.account_snapshot(self.db,"sample")
        self.assertEqual((wallet["points"],wallet["earnedPoints"],wallet["xp"],wallet["originals"]),(27,27,9,2))
        self.assertEqual(wallet["practiceStars"],lan.question_assets()[0][ids[0]][1]+8)
        self.activate()
        self.set_rule("math.original",999,999,999)
        b=self.row(ids[2],"b")
        self.sync([b])
        self.assertEqual(self.receipt_for(b)["growthPolicy"],"B")
        self.assertEqual(self.db.execute("SELECT sum(points),sum(xp),sum(earned_delta) FROM family_ledger").fetchone(),(0,9+self.receipt_for(b)["growthXp"],0))

    def test_custom_due_prices_apply_only_on_host_due_date(self):
        from datetime import date,timedelta
        q=next(q for q,(g,a) in self.bank.items() if g==1 and a)
        self.set_rule("math.original",5,2,0)
        self.set_rule("math.review",8,3,1)
        yesterday=(date.fromisoformat(self.day)-timedelta(days=1)).isoformat()
        early=self.row(q,"review-early",day=self.day,tryNo=1)
        with patch("homework.today",return_value=yesterday):
            self.sync([self.row(q,"base"),self.row(q,"mistake",input="wrong",tryNo=1)])
            self.sync([early])
        self.assertFalse(self.receipt_for(early)["growthAwarded"])
        due=self.row(q,"review-due",tryNo=1)
        self.assertEqual(self.sync([due]),200)
        self.assertEqual(self.sync([due,self.row(q,"review-extra",tryNo=1)]),200)
        r=self.receipt_for(due)
        self.assertEqual((r["growthRule"],r["growthFirst"],r["growthPoints"],r["growthXp"]),("math.review",False,8,3))

    def test_custom_exam_locks_on_first_accepted_draft_and_cannot_reprice(self):
        ids=[q for q,(g,a) in self.bank.items() if g==1 and a][:3]
        def exam(q,tag,done):
            key="paper-"+tag
            s=dict(title=tag,mode="paper",key=key,ids=[q],submitted=done,drafts={q:self.bank[q][1]})
            if done: s.update(at=self.day+"T00:00:00Z",day=self.day)
            return dict(name="math-session:1:"+key,stamp="9" if done else "1",value=dict(grade=1,page="library",session=s))
        draft=exam(ids[0],"historic",False)
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('sample',?,?,?)",(draft["name"],draft["stamp"],json.dumps(draft["value"])))
        self.set_rule("math.original",15,5,7)
        self.sync([exam(ids[1],"signed",False)])
        self.set_rule("math.original",24,11,0)
        submissions=[exam(q,k,True) for q,k in zip(ids,("historic","signed","fresh"))]
        self.assertEqual(self.sync(submissions),200)
        self.assertEqual(self.sync(submissions),200)
        locked=self.receipt_for(self.row(ids[1],"paper-signed"))
        fresh=self.receipt_for(self.row(ids[2],"paper-fresh"))
        self.assertIsNone(self.receipt_for(self.row(ids[0],"paper-historic")))
        self.assertEqual((locked["growthPoints"],locked["growthXp"],locked["growthStars"]),(15,5,7))
        self.assertEqual((fresh["growthPoints"],fresh["growthXp"],fresh["growthStars"]),(24,11,0))

    def test_custom_basic_verification_pending_handwriting_and_parent_reversal(self):
        import basic_grading,ink_assessment
        self.set_rule("basic.math",3,2,4)
        self.set_rule("basic.zh",11,5,1)
        def basic(qid,subject,slot,answer,**extra):
            return dict(name=f"attempt:basic-slot:{subject}:{self.day}:{slot}:try1",stamp="0",value=dict(
                grade=1,id=qid,day=self.day,key="basic-"+self.day+"-1",basicSlot=slot,basicSubject=subject,
                input=answer,ok=True,tryNo=1,**extra))
        static="basic-math-1-more1"
        answer=basic_grading.load_answers(basic_grading.signature(),basic_grading.cache_dir(),1,"math")[static]
        passed=basic(static,"math",1,answer)
        false=basic("basic-math-1-more2","math",2,"wrong")
        pending=basic("basic-zh-1-trace0","zh",1,"书写",ink=[[[1,1],[2,2]]])
        old_unknown=basic("basic-2011-01-01-1-2","math",3,"unknown",basicVerified=True)
        self.assertEqual(self.sync([passed,false,pending,old_unknown]),200)
        self.assertEqual(self.receipt_for(passed)["growthXp"],2)
        self.assertFalse(self.receipt_for(false)["growthAwarded"])
        self.assertFalse(self.receipt_for(old_unknown)["growthAwarded"])
        self.assertFalse(self.receipt_for(pending)["growthVerified"])
        self.set_rule("basic.zh",50,50,50)
        for version,score,xp in ((0,85,5),(1,40,0),(2,85,5)):
            args=dict(owner="sample",name=pending["name"],version=version,score=score)
            self.assertEqual(ink_assessment.correct(self.db,"sample",args)[0],200)
            self.assertEqual(ink_assessment.correct(self.db,"sample",args)[0],409)
            self.assertEqual(self.receipt_for(pending)["growthXp"],xp)
        self.assertEqual(self.db.execute("SELECT sum(xp) FROM family_ledger").fetchone()[0],7)
        # Revoke the original assessment, then a different genuine attempt can take the same first slot.
        duplicate=basic("basic-zh-1-trace0","zh",3,"书写",ink=[[[4,4],[5,5]]])
        self.assertEqual(self.sync([duplicate]),200)
        self.assertEqual(ink_assessment.correct(self.db,"sample",dict(owner="sample",name=duplicate["name"],
                         version=0,score=100))[0],200)
        self.assertFalse(self.receipt_for(duplicate)["growthAwarded"])
        self.assertEqual(ink_assessment.correct(self.db,"sample",dict(owner="sample",name=pending["name"],
                         version=3,score=35))[0],200)
        second=basic("basic-zh-1-trace0","zh",2,"书写",ink=[[[3,3],[4,4]]])
        self.assertEqual(self.sync([second]),200)
        for row,version in ((second,0),(pending,4)):
            self.assertEqual(ink_assessment.correct(self.db,"sample",dict(owner="sample",name=row["name"],
                             version=version,score=90))[0],200)
        self.assertEqual(self.receipt_for(second)["growthPoints"],50)
        self.assertFalse(self.receipt_for(pending)["growthAwarded"])
        self.assertEqual(self.db.execute("SELECT sum(xp) FROM family_ledger").fetchone()[0],52)

    def test_trial_handwriting_keeps_its_experience_quote_during_correction(self):
        import ink_assessment
        self.activate()
        self.set_rule("basic.zh",0,None,3)
        name=f"attempt:basic-slot:zh:{self.day}:1:try1"
        pending=dict(name=name,stamp="1",value=dict(grade=1,id="basic-zh-1-trace0",day=self.day,
            key="basic-"+self.day+"-1",basicSlot=1,basicSubject="zh",input="书写",ok=True,tryNo=1,ink=[[[1,1],[2,2]]]))
        self.assertEqual(self.sync([pending]),200)
        self.set_rule("basic.zh",0,90,3)
        for version,score,xp in ((0,90,15),(1,40,0),(2,90,15)):
            code,_=ink_assessment.correct(self.db,"sample",dict(owner="sample",name=name,version=version,score=score))
            self.assertEqual(code,200)
            self.assertEqual(lan.account_snapshot(self.db,"sample")["xp"],xp)

    def test_trial_original_five_distinct_firsts_and_independent_stars(self):
        self.activate()
        self.set_rule("math.original",450,450,450)
        self.set_rule("trial.original",7,3,0)
        ids=[q for q,(g,a) in self.bank.items() if g in (1,2) and a][:6]
        work=[self.row(q,"bfirst",tryNo=1) for q in ids]
        self.assertEqual(self.sync(work[:2]),200)
        self.set_rule("trial.original",9,4,4)
        self.assertEqual(self.sync(work[2:]),200)
        self.assertEqual(self.sync(work+[self.row(ids[0],"repeat")]),200)
        result=[self.receipt_for(r) for r in work]
        self.assertEqual([r["growthStars"] for r in result],[0,0,4,1,0,0])
        self.assertEqual([r["growthXp"] for r in result],[3,3,4,4,4,4])
        self.assertEqual([r["growthPoints"] for r in result],[7,7,9,9,9,0])
        self.assertEqual([r["growthOpportunity"] for r in result],[True]*5+[False])
        self.assertEqual(self.db.execute("SELECT count(*),sum(xp),sum(points),sum(earned_delta) FROM family_ledger").fetchone(),
                         (6,22,0,0))
        self.assertEqual(lan.account_snapshot(self.db,"sample")["points"],41)

    def test_trial_exam_opened_before_and_after_custom_settings(self):
        self.activate()
        qs=[q for q,(g,a) in self.bank.items() if g==1 and a][:3]
        def sheet(q,tag,done):
            key="challenge-"+tag
            session=dict(key=key,ids=[q],mode="challenge",title=tag,submitted=done,limitMs=60000,deadline=1,
                         drafts={q:self.bank[q][1]},day=self.day,at=self.day+"T00:00:00Z")
            return dict(name="math-session:1:"+key,stamp="1" if not done else "2",
                        value=dict(grade=1,page="library",session=session))
        self.sync([sheet(qs[0],"older",False)])
        self.set_rule("trial.original",8,4,1)
        self.sync([sheet(qs[1],"opened",False)])
        self.set_rule("trial.original",15,6,0)
        for q,tag in zip(qs,("older","opened","new")):
            self.assertEqual(self.sync([sheet(q,tag,True)]),200)
        terms=[self.receipt_for(self.row(q,"challenge-"+tag)) for q,tag in zip(qs,("older","opened","new"))]
        self.assertEqual([(r["growthPoints"],r["growthXp"]) for r in terms],[(0,5*lan.question_assets()[0][qs[0]][1]),(8,4),(15,6)])

    def test_trial_remaining_stars_can_be_used_after_the_five_points_slots(self):
        self.activate()
        self.set_rule("trial.original",2,1,0)
        ids=[q for q,(g,a) in self.bank.items() if g==1 and a][:8]
        work=[self.row(q,"star-budget") for q in ids]
        self.assertEqual(self.sync(work[:5]),200)
        self.set_rule("trial.original",999,999,3)
        self.assertEqual(self.sync(work[5:]),200)
        after=[self.receipt_for(r) for r in work[5:]]
        self.assertEqual([(r["growthPoints"],r["growthXp"],r["growthStars"]) for r in after],
                         [(0,999,3),(0,999,2),(0,999,0)])
        wallet=lan.account_snapshot(self.db,"sample")
        self.assertEqual((wallet["points"],wallet["xp"],wallet["practiceStars"]),(10,3002,5))

    def receipts(self):
        return [json.loads(v) for v, in self.db.execute(
            "SELECT value FROM progress WHERE owner='sample' AND name GLOB 'growth-math:*' ORDER BY name")]

    def test_cap_across_grades_and_devices_keeps_legacy_receipts(self):
        grades=lan.question_assets()[0]
        qs=[next(q for q,(g,d) in grades.items() if g==grade and d==4 and self.bank[q][1]) for grade in (1,2)]
        legacy=next(q for q in grades if self.bank[q][0]==1 and self.bank[q][1] and q!=qs[0])
        old=self.row(legacy,"pre",stamp="9",growthPolicy="B",growthStars=5)
        self.assertEqual(self.sync([old]),200)
        self.assertNotIn("growthPolicy",json.loads(self.db.execute(
            "SELECT value FROM progress WHERE name=?",(old["name"],)).fetchone()[0]))
        before=lan.grade_wallet(self.db,"sample",1)
        self.activate()
        self.assertEqual(self.sync([old]),200)
        repeat=self.row(legacy,"later",day="2020-01-02")
        self.assertEqual(self.sync([repeat]),200)
        self.assertEqual(self.receipts()[0]["growthStars"],0)
        self.assertEqual(lan.grade_wallet(self.db,"sample",1)["points"],before["points"])
        rows=[self.row(q,"independent",day="2020-01-02",growthStars=50,growthPolicy="A") for q in qs]
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(lambda row:self.sync([row]),rows)),[200,200])
        self.assertEqual(self.sync(rows),200)
        receipts=[r for r in self.receipts() if r["growthPolicy"]=="B"]
        self.assertEqual(sorted(r["growthStars"] for r in receipts),[0,1,4])
        self.assertTrue(all(r["growthDay"]==self.day for r in receipts))
        self.assertEqual(sum(lan.grade_wallet(self.db,"sample",g)["points"] for g in (1,2)),10)
        history=[entry for g in (1,2) for entry in growth_history.entries(self.db,"sample",g)
                 if entry["key"] in {r["name"] for r in rows}]
        self.assertEqual((sum(e["points"] for e in history),sum(e["stars"] for e in history)),(0,5))
        self.assertEqual(lan.account_overview(self.db)[0]["points"],10)

    def test_attempts_without_server_receipt_stay_legacy_on_upgrade(self):
        qid=next(q for q,(g,a) in self.bank.items() if g==1 and a)
        raw=self.row(qid,"imported",growthPolicy="B",growthFirst=True,growthStars=42)
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('sample',?,?,?)",
                            (raw["name"],"0",json.dumps(raw["value"])))
        self.activate()
        w=lan.grade_wallet(self.db,"sample",1)
        self.assertEqual((w["points"],w["stars"]),(10,10+lan.question_assets()[0][qid][1]))
        self.assertEqual(lan.account_overview(self.db)[0]["stars"],w["stars"])

    def test_exam_retry_and_unsupported_basic(self):
        self.activate()
        ids=[q for q,(g,a) in self.bank.items() if g==1 and a][:3]
        row=self.row(ids[0],"ordinary")
        wrong=dict(row,value={**row["value"],"input":"wrong","tryNo":1})
        retry=dict(row,name=row["name"]+":try2",value={**row["value"],"tryNo":2})
        session=dict(title="卷",ids=ids[1:],mode="paper",key="paper-test",submitted=True,
                     day=self.day,at=self.day+"T04:00:00.000Z",drafts={q:self.bank[q][1] for q in ids[1:]})
        exam=dict(name="math-session:1:paper-test",stamp="1",value=dict(grade=1,page="library",session=session))
        basic=dict(name="attempt:basic-slot:math:"+self.day+":1:try1",stamp="2",value=dict(
            key="review-1-"+self.day,id="basic-2017-01-01-1-1",day=self.day,grade=1,input="false",ok=True,
            basicSubject="math",basicSlot=1,basicVerified=True))
        for _ in range(2):
            self.assertEqual(self.sync([retry,wrong,exam,basic]),200)
        self.assertEqual(len(self.receipts()),5)
        self.assertEqual(sum(r["growthFirst"] for r in self.receipts()),3)
        self.assertLessEqual(sum(r["growthStars"] for r in self.receipts()),5)
        self.assertEqual(lan.grade_wallet(self.db,"sample",1)["points"],0)
        value=json.loads(self.db.execute("SELECT value FROM progress WHERE name=?",(basic["name"],)).fetchone()[0])
        self.assertFalse(value["basicVerified"] or value["growthVerified"])

    def test_game_entry_accepts_approved_household_even_without_points(self):
        self.activate()
        def eligible():
            return games.eligibility(self.db,"sample",3,lan.account_snapshot)[0]
        with self.db:
            self.db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,points,
                review,startDay,repeat,growthPolicy,settlementSource) VALUES('sample','整理','整理','chore',
                1,5,3,1,?,'once','B1','household')""",(self.day,))
            self.db.execute("""INSERT INTO family_checkins(task,day,note,status,version)
                VALUES(last_insert_rowid(),?,'完成','pending',1)""",(self.day,))
        self.assertFalse(eligible())
        with self.db:
            self.db.execute("UPDATE family_checkins SET status='approved'")
        self.assertTrue(eligible())
        with self.db:
            self.db.execute("UPDATE family_checkins SET status='undone'")
        self.assertFalse(eligible())
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            growth_trial.settle_learning(self.db,"sample",2,"learn:other-grade",self.day,5,4,[])
        self.assertTrue(eligible())

    def test_preserve_open_exam_but_do_not_promise_future_exchange(self):
        qid=next(q for q,(g,a) in self.bank.items() if g==1 and a)
        def exam(key,submit):
            session=dict(title="卷",ids=[qid],mode="paper",key=key,drafts={qid:self.bank[qid][1]})
            if submit:
                session.update(day=self.day,at=self.day+"T04:00:00.000Z",submitted=True)
            return dict(name="math-session:1:"+key,stamp="2" if submit else "1",
                        value=dict(grade=1,page="library",session=session))
        self.assertEqual(self.sync([exam("paper-open",False)]),200)
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('sample','2099-01-01','sample')")
        unpaid=dict(name="exchange:1:2",stamp="0",value=2)
        self.assertEqual(self.sync([unpaid]),200)
        with self.db:
            self.db.execute("UPDATE growth_enrolments SET start_day=?",(self.day,))
        self.assertEqual(self.sync([unpaid,exam("paper-new",False)]),200)
        self.assertEqual(self.sync([exam("paper-open",True),exam("paper-new",True)]),200)
        r=self.db.execute("SELECT value FROM progress WHERE name=?",("growth-math:attempt:paper-open:"+qid,)).fetchone()
        self.assertEqual(json.loads(r[0])["growthPolicy"],"A")
        self.assertEqual({r["growthPolicy"] for r in self.receipts()},{"A","B"})
        w=lan.grade_wallet(self.db,"sample",1)
        self.assertEqual((w["points"],w["redeemed"]),(10,0))
        self.assertFalse(self.db.execute("SELECT 1 FROM progress WHERE name='exchange:1:2'").fetchone())
        self.assertEqual(self.sync([dict(name="exchange:1:1",stamp="3",value=1)]),200)
        self.assertEqual(lan.grade_wallet(self.db,"sample",1)["redeemed"],1)

    def test_flights_follow_start_contract_even_after_new_policy(self):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO park_settings VALUES(1,1)")
        def call(op,key,**args):
            return games.command(self.db,("sample","Student",False,3),dict(op=op,grade=3,run=key,**args),lan.account_snapshot)
        with patch("time.time",return_value=100), patch("secrets.randbelow",return_value=138840):
            call("flightStart","old",starVersion=2)
            self.activate()
            self.assertTrue(call("flightStart","new",starVersion=2)["recordOnly"])
        self.assertFalse(call("flightResume","old")["recordOnly"])
        for key,award in (("old",3),("new",0)):
            result=call("flightSettle",key,segment=0,ticks=2833,flaps=test_paper_flight.TRACE)
            self.assertEqual((result["score"],result["award"],result["collected"]),(15,award,3))
            self.assertEqual(call("flightSettle",key,segment=0,ticks=2833,flaps=test_paper_flight.TRACE),result)
        self.assertEqual(paper_flight.rewards(self.db,"sample",3),3)
