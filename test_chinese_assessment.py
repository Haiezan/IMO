"""Isolated family checks for grading identity, persistence, retries and media deletion."""
import base64
import io
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import wave

import chinese_assessment as assess
import chinese_catalog as catalog
import chinese_study as study
import lan
from tools.preview_chinese_library import publish
import json


class AssessmentTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/"family.sqlite3"
        lan.provision_admin(self.path,"temporary-password")
        self.db=lan.connect(self.path);self.addCleanup(self.db.close)
        self.student=(lan.insert_student(self.db,"reader","temporary-password",1),"reader",False,1)
        self.peer=(lan.insert_student(self.db,"peer","temporary-password",1),"peer",False,1)
        self.book=json.loads(catalog.SAMPLE.read_text("utf8"))
        with self.db:publish(self.db,self.db.execute("SELECT owner FROM administrators").fetchone()[0],self.book)
        self.lesson=self.book["units"][0]["lessons"][0]
        self.scope=dict(book=self.book["id"],lesson=self.lesson["id"],revision=catalog.published(self.db,self.book["id"]))

    def post(self,action,status=200,account=None,**d):
        who=account or self.student
        code,value=study.handle(self.db,who,dict(owner=who[0],action=action,**d))
        self.assertEqual(code,status,value);return value

    def test_objective_review_retry_and_idempotency(self):
        session=self.post("start",**self.scope,lessons=[self.lesson["id"]],count=1,request="try")
        payload=dict(session=session["id"],slot=0,version=session["version"],choice=0)
        first=self.post("answer",**payload)["feedback"]
        self.assertEqual(first,self.post("answer",**payload)["feedback"])
        job=first["assessment"]
        self.post("assessmentStatus",id=job,account=self.peer,status=404)
        with patch.object(assess,"infer",side_effect=OSError("offline")):assess.run_one(self.db)
        self.assertEqual(self.post("assessmentStatus",id=job)["state"],"failed")
        self.post("assessmentRetry",id=job)
        expected="正确" if first["correct"] else "需订正"
        with patch.object(assess,"infer",return_value={"评价结果":expected,"评语":"这题考查字音。","下一步":"听一遍字音再读。"}) as model:
            self.assertTrue(assess.run_one(self.db));self.assertFalse(assess.run_one(self.db))
            self.assertEqual(model.call_args.args[3]["核对结果"],expected)
        self.assertEqual(self.post("report")["assessments"][0]["result"],expected)
        self.assertEqual(self.db.execute("SELECT count(*) FROM chinese_answers").fetchone()[0],1)

    def test_unknown_receipt_rolls_back_answer_and_reward(self):
        s=self.post("start",**self.scope,lessons=[self.lesson["id"]],count=1,request="input-check")
        self.post("answer",session=s["id"],slot=0,version=s["version"],choice=0,inputToken="stale",status=409)
        self.assertEqual(self.db.execute("SELECT count(*) FROM chinese_answers").fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM chinese_assessments").fetchone()[0],0)
        self.assertEqual(self.post("resume",session=s["id"])["cursor"],0)

    def test_version_specific_review_and_delete(self):
        buf=io.BytesIO()
        with wave.open(buf,"wb") as w:w.setparams((1,2,16000,0,"NONE",""));w.writeframes(bytes(32000))
        data=dict(self.scope,kind="朗读",title="小河边",stage="练习记录",request="saved",
                  media=base64.b64encode(buf.getvalue()).decode(),mime="audio/wav")
        w=self.post("workSave",**data);record=w["versions"][0]["assessment"]
        self.assertEqual(record["id"],self.post("workSave",**data)["versions"][0]["assessment"]["id"])
        assess.run_one(self.db)
        self.assertEqual(self.post("assessmentStatus",id=record["id"])["result"],"需复核")
        newer=self.post("workSave",**dict(data,request="again",media="",mime=None,body="春天来了",id=w["id"],version=1))
        second=newer["versions"][1]["assessment"]
        self.assertNotEqual(second["id"],record["id"])
        self.post("mediaDelete",id=w["id"],version=2,attachmentVersion=1)
        self.post("assessmentStatus",id=record["id"],status=404)
        self.assertEqual(self.post("assessmentStatus",id=second["id"])["state"],"queued")
        self.post("workDelete",id=w["id"],version=2)
        self.assertFalse(self.post("report")["assessments"])
