import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from datetime import date,timedelta
from io import BytesIO

import lan
import family_insights as insights
from tools.bank_index import generate


def seed(db, uid):
    day=insights.homework.today()
    q=next(q for q in insights.questions().values() if q["grade"]==3 and q["answer"] is not None)
    for i in range(3):
        when=(date.fromisoformat(day)-timedelta(days=[0,2,7][i])).isoformat()
        key=f"daily-3-{when}"
        data=dict(key=key,day=when,id=q["id"],tryNo=1,grade=3,ok=False,durationMs=15000,input="2")
        db.execute("INSERT INTO progress VALUES(?,?,?,?)",(uid,f"attempt:{key}:"+q["id"],when,json.dumps(data)))
    db.execute("INSERT INTO park_time_days VALUES(?,?,?)",(uid,day,90))
    db.commit()
    return q


class WeekTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path=Path(tmp.name)/"week.sqlite3"
        lan.initialize(path)
        self.db=lan.connect(path)
        self.addCleanup(self.db.close)
        self.owner="example-student"
        self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",
            [(uid,uid,b"",b"") for uid in [self.owner,"unknown-student","parent"]])
        self.db.execute("INSERT INTO administrators VALUES('parent')")
        self.account=(self.owner,"student",False,3)
        self.q=seed(self.db,self.owner)

    def test_summary_has_seven_days_and_separate_students(self):
        w=insights.week(self.db,self.owner,3)
        self.assertEqual([d["answers"] for d in w["days"]],[0,0,0,0,1,0,1])
        self.assertEqual(w["totals"],dict(answers=2,graded=2,correct=0,seconds=30,games=90,works=0))
        self.assertEqual(w["weak"],[dict(subject="奥数",skill=self.q["topic"],wrong=2)])
        self.assertEqual(insights.week(self.db,"unknown-student",3)["weak"],[])
        self.assertEqual({x["id"] for x in insights.students(self.db)},{self.owner,"unknown-student"})

    def test_coach_fallback_preserves_history(self):
        with patch.object(insights.LOCAL,"open",side_effect=OSError):
            result=insights.coach(self.db,self.account,dict(owner=self.owner,id=self.q["id"],action="drill"),False)
            self.assertEqual(result[0],200)
            self.assertEqual(result[1]["source"],"rules")
            self.assertTrue(result[1]["answer"].isdigit())
            self.assertEqual(self.db.execute("SELECT count(*) FROM progress").fetchone()[0],3)
            self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0],0)
            self.assertEqual(insights.coach(self.db,("parent","parent",True,3),dict(owner=self.owner,action="weekly"),True)[0],200)

    def test_correct_answer_is_computed_and_model_never_gets_identity(self):
        output=dict(advice="先整理已知条件。",reason="审题错误",a=8,b=3)
        response=BytesIO(json.dumps({"message":{"content":json.dumps(output)}}).encode())
        with patch.object(insights.LOCAL,"open",return_value=response) as opened:
            _,r=insights.coach(self.db,self.account,dict(owner=self.owner,id=self.q["id"],action="drill"),False)
        self.assertEqual(r["source"],"ollama")
        self.assertEqual(r["answer"],str(insights.variant(self.q["topic"],8,3)[1]))
        self.assertNotIn(self.owner,opened.call_args.args[0].data.decode())
        self.assertEqual(self.db.execute("SELECT status FROM model_calls").fetchone()[0],"ok")

    def test_invalid_or_busy_model_falls_back_without_affecting_next_request(self):
        args=(self.db,self.account,dict(owner=self.owner,id=self.q["id"],action="drill"),False)
        for content in ["", "{}", '{"advice":"先核对条件","reason":"计算错误","a":20,"b":3}']:
            response=BytesIO(json.dumps({"message":{"content":content}}).encode())
            with patch.object(insights.LOCAL,"open",return_value=response):
                status,data=insights.coach(*args)
                self.assertEqual((status,data["source"]),(200,"rules"))
                self.assertTrue(data["answer"].isdigit())
        with insights.SLOTS,patch.object(insights.LOCAL,"open") as opened:
            self.assertEqual(insights.coach(*args)[1]["source"],"rules")
            opened.assert_not_called()
        output=dict(advice="先核对题意。",reason="计算错误",a=6,b=2,extra="unused")
        response=BytesIO(json.dumps({"message":{"content":json.dumps(output)}}).encode())
        with patch.object(insights.LOCAL,"open",return_value=response):
            result=insights.coach(*args)[1]
            self.assertEqual(result["source"],"ollama")
            self.assertNotIn("extra",result)

    def test_no_other_account_and_no_unseen_questions(self):
        with patch.object(insights.LOCAL,"open") as opened:
            self.assertEqual(insights.coach(self.db,self.account,dict(owner="unknown-student",action="daily"),False)[0],403)
            self.assertEqual(insights.coach(self.db,self.account,dict(owner=self.owner,action="weekly"),True)[0],403)
            self.assertEqual(insights.coach(self.db,("unknown-student","other",False,3),
                dict(owner="unknown-student",id=self.q["id"],action="drill"),False)[0],404)
            opened.assert_not_called()


class AssetTests(unittest.TestCase):
    def test_question_index_matches_source(self):
        self.assertEqual((lan.ROOT/"bank-index.js").read_text("utf8"),generate())
        self.assertEqual(len(insights.questions()),len(lan.question_assets()[0]))
