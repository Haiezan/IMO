"""Family trial math receipts and leisure contracts across the A/B boundary."""
from concurrent.futures import ThreadPoolExecutor
import json
import unittest
from unittest.mock import patch

import games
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
            day=day or self.day,key=key,id=qid,grade=grade,input=answer,ok=True,**extra))

    def activate(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('sample',?,'sample')",
                            (self.day,))

    def sync(self,rows):
        return self.post(self.host,"/api/progress",dict(owner="sample",rows=rows),self.headers)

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
        receipts=self.receipts()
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
