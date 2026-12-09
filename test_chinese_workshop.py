import io
import json
import tempfile
import unittest
from pathlib import Path
from contextlib import closing
from unittest.mock import patch

import chinese_catalog as catalog
import chinese_sources as sources
import chinese_study as study
import lan


class ChineseWorkshopTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/"independent.sqlite3"
        lan.provision_admin(self.path,"temporary-password")
        self.db=lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.parent=self.db.execute("SELECT u.id,u.name,1,u.grade FROM users u JOIN administrators a ON a.owner=u.id").fetchone()
        self.child=(lan.insert_student(self.db,"reader","temporary-password",1),"reader",False,1)
        self.peer=(lan.insert_student(self.db,"peer","temporary-password",1),"peer",False,1)
        self.book=json.loads(Path(__file__).with_name("chinese_enrichment.json").read_text("utf8"))
        self.key=self.book["id"]
        rev=self.post("import",admin=True,book=self.book,bookId=self.key,original=True,version=0)
        self.post("publish",admin=True,bookId=self.key,**rev)
        self.scope=dict(book=self.key,revision=rev["revision"],lesson=self.book["units"][0]["lessons"][0]["id"])

    def post(self,action,admin=False,status=200,account=None,**data):
        who=account or (self.parent if admin else self.child)
        code,body=study.handle(self.db,who,dict(owner=who[0],action=action,**data),admin)
        self.assertEqual(code,status,body)
        return body

    def test_dictation_versions_feedback_and_scope(self):
        d=dict(self.scope,kind="生字默写",title="听写",stage="练习记录",char="鹿",body="路",request="dict1")
        first=self.post("workSave",**d)
        detail=first["versions"][0]["detail"]
        self.assertFalse(detail["correct"]);self.assertEqual(detail["alignment"][0]["原文"],"鹿")
        self.assertEqual(first,self.post("workSave",**d))
        self.post("workSave",**dict(d,char="猫",request="invalid"),status=400)
        edit=dict(d,request="dict2",id=first["id"],version=1,body="鹿")
        self.assertTrue(self.post("workSave",**edit)["versions"][-1]["detail"]["correct"])
        self.post("workSave",**dict(edit,request="dict3"),status=409)
        self.post("workRead",account=self.peer,id=first["id"],status=404)
        ink=self.post("workSave",**dict(d,body="",strokes=[[[1,1],[60,1]]],request="dict4"))
        self.assertNotIn("correct",ink["versions"][0]["detail"])
        self.assertIn("feedback",ink["versions"][0]["detail"])
        self.post("workSave",**dict(d,body="",request="empty"),status=400)

    def test_recitation_dictation_and_unit_reader(self):
        lesson=self.post("lesson",**self.scope)
        d=dict(self.scope,kind="背诵默写",title="默写",stage="练习记录",part=0,body=lesson["paragraphs"][0]+"！",request="para1")
        saved=self.post("workSave",**d)
        self.assertTrue(saved["versions"][0]["detail"]["correct"])
        self.post("workSave",**dict(d,part=999,request="bad"),status=400)
        self.post("workSave",**dict(d,part=-1,request="moved",id=saved["id"],version=1),status=409)
        unit=self.book["units"][0]["id"]
        got=self.post("unitReader",**self.scope,unit=unit)
        self.assertEqual(got["lessons"][0]["paragraphs"],lesson["paragraphs"])
        self.post("configure",admin=True,student=self.child[0],book=self.key,units=[unit],goal="综合",count=3,minutes=5)
        self.post("unitReader",**self.scope,unit=self.book["units"][1]["id"],status=403)

    def test_revisions_and_student_scope(self):
        d=dict(self.scope,kind="写作",title="我的观察",body="我看到了一片叶子。",request="work-a",stage="初稿")
        draft=self.post("workSave",**d)
        self.assertEqual(self.post("workSave",**d),draft)
        self.post("workRead",id=draft["id"],account=self.peer,status=404)
        update=dict(d,id=draft["id"],version=1,request="work-b",stage="修改稿",body="风吹来，黄叶打着转儿落下。")
        final=self.post("workSave",**update)
        self.assertEqual(self.post("workSave",**update),final)
        self.assertEqual(final["version"],2)
        self.post("workSave",**dict(update,request="stale"),status=409)
        self.post("workReview",admin=True,student=self.child[0],id=draft["id"],version=2,review="写清了叶子的动作。",approved=True)
        self.assertTrue(self.post("report")["learning"]["badges"])
        self.post("workDelete",id=draft["id"],version=1,status=409)
        self.post("workDelete",id=draft["id"],version=2)
        self.assertFalse(self.post("workList")["works"])
        self.assertEqual(self.db.execute("select count(*) from chinese_work_versions").fetchone()[0],0)

    def test_order_fill_game_and_due(self):
        for fmt,game in [("fill","古诗寻宝"),("order","句子拼图")]:
            l,q=next((l,q) for l in catalog.lesson_list(self.book) for q in l["questions"] if q.get("format")==fmt and q.get("game")==game)
            d=dict(self.scope,lessons=[l["id"]],game=game,mode="游戏",skill=q["skill"],count=1,request="req-"+fmt)
            s=self.post("start",**d)
            actual=next(i for i in l["questions"] if i["id"]==s["question"]["id"])
            answer=actual["accepted"][0] if fmt=="fill" else actual["order"]
            s=self.post("draft",session=s["id"],version=s["version"],slot=0,choice=answer)["session"]
            self.assertEqual(self.post("resume",session=s["id"])["draft"],answer)
            req=dict(session=s["id"],version=s["version"],slot=0,choice=answer)
            self.assertTrue(self.post("answer",**req)["feedback"]["correct"])
            self.post("answer",**req)
        self.assertEqual(self.post("report")["done"],2)
        with self.db:self.db.execute("update chinese_mastery set due='2000-01-01'")
        self.assertEqual(self.post("report")["learning"]["due"],2)
        self.post("bookmark",**self.scope)
        self.assertEqual(self.post("home")["bookmark"]["lesson"],self.scope["lesson"])

    def test_source_review_publish_and_restrict(self):
        raw="河水\n小河的水流向大海。".encode()
        key=sources.upload(self.db,self.path,self.parent[0],io.BytesIO(raw),len(raw),"河水.txt",1,"上册","河水")
        sources.process(self.db,self.path,key)
        b=next(b for b in catalog.library(self.db,True) if b["id"].startswith("src-"))
        self.assertNotIn(b["id"],[b["id"] for b in self.post("home")["books"]])
        self.post("publish",admin=True,bookId=b["id"],version=b["version"],revision=b["revision"])
        self.post("configure",admin=True,student=self.child[0],book=b["id"],units=["u0"],goal="综合",count=3,minutes=5)
        self.assertEqual(len(self.post("home")["books"]),1)
        self.post("lesson",**self.scope,status=403)
        self.assertEqual(self.post("lesson",book=b["id"],lesson="p1")["pages"],[1,1])
        self.assertEqual(self.db.execute("PRAGMA integrity_check").fetchone()[0],"ok")

    def test_growth_goal_uses_existing_receipt_once(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES(?,?,?)",(self.child[0],study.today(),self.parent[0]))
        s=self.post("start",**self.scope,lessons=[self.scope["lesson"]],count=1,request="paid-goal",reserve=True)
        q=next(q for q in catalog.lesson_list(self.book)[0]["questions"] if q["id"]==s["question"]["id"])
        form=dict(session=s["id"],slot=0,version=0,choice=q["correct"])
        self.post("answer",**form);self.post("answer",**form)
        receipt=self.db.execute("SELECT state,ledger FROM growth_learning_goals WHERE owner=?",(self.child[0],)).fetchone()
        self.assertEqual(receipt[0],"earned")
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger WHERE id=?",(receipt[1],)).fetchone()[0],1)
        self.assertEqual(self.post("report")["points"],self.db.execute("SELECT points FROM family_ledger WHERE id=?",(receipt[1],)).fetchone()[0])

    def test_queued_generation_only_changes_the_draft(self):
        d=dict(book=self.key,question="练阅读",lessons=[self.scope["lesson"]],request="make-q")
        job=self.post("batchGenerate",admin=True,**d)
        self.assertEqual(job,self.post("batchGenerate",admin=True,**d))
        row=self.db.execute("SELECT id,actor,book,revision,lessons,prompt,cursor,results FROM chinese_generation_jobs").fetchone()
        lesson=catalog.lesson_list(self.book)[0]
        item=dict(id="generated-q",kind="阅读",skill="原文依据",prompt="布谷鸟在哪里？",options=["树上","地下"],correct=0,
                  explanation="第一句话指出了位置。",evidence=lesson["paragraphs"][0])
        with patch.object(study.coach,"reply",return_value={"question":item}):
            study.generation.process(self.db,row)
        b=catalog.library(self.db,True)[0]
        self.assertNotEqual(b["live"],b["revision"])
        self.assertEqual(self.post("jobs",admin=True)["generation"][0]["status"],"done")
        self.assertTrue(self.post("home")["books"][0]["revision"]==self.scope["revision"])

    def test_private_audio_ink_and_coach_unavailable(self):
        import base64,wave
        output=io.BytesIO()
        with wave.open(output,"wb") as wav:
            wav.setparams((1,2,16000,0,"NONE",""));wav.writeframes(b"\0\0"*2400)
        w=self.post("workSave",**self.scope,kind="朗读",title="录音",body="河水",request="voice",stage="练习记录",level=2,
                    media=base64.b64encode(output.getvalue()).decode(),mime="audio/wav")
        self.assertEqual(w["versions"][0]["mime"],"audio/wav")
        self.assertIn("alignment",w["versions"][0]["detail"])
        self.post("workSave",**self.scope,kind="书写",title="一",body="",request="ink",stage="练习记录",mode="临写",char="一",strokes=[[[10,50],[90,51]]])
        with patch.object(study.coach.LOCAL,"open",side_effect=OSError()):
            feedback=self.post("coach",**self.scope,question="可以给我一个写话提示吗？")
        self.assertIn("学习提示",feedback["source"])
        self.assertEqual(len(self.post("workList")["works"]),2)
