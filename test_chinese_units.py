import base64
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import chinese_assessment

import chinese_catalog as catalog
import chinese_sources as sources
import chinese_study as study
import lan
from tools.install_chinese_units import install


class UnitStudyTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.database=root/"family.sqlite3"
        lan.provision_admin(self.database,"testing-password")
        self.db=lan.connect(self.database)
        self.addCleanup(self.db.close)
        admin=self.db.execute("select owner from administrators").fetchone()[0]
        self.uid=lan.insert_student(self.db,"learner","testing-password",1)
        self.other=lan.insert_student(self.db,"sibling","testing-password",2)
        source=sources.upload(self.db,self.database,admin,io.BytesIO(b"test"),4,"fixture.pdf",1,"上册","山村")
        self.key="src-"+source[:20]
        self.db.execute("update chinese_sources set pages=3 where id=?",(source,))
        units=[dict(id=f"part{n}",title=f"原页{n}",lessons=[dict(id=f"p{n}",title=f"第{n}页",pages=[n,n],
              paragraphs=[],cards=[],questions=[])]) for n in (1,2,3)]
        book=dict(id=self.key,title="山村",grade=1,term="上册",author="家庭",rights="家庭本地学习",source=source,layout="pages",units=units)
        with self.db:
            stamp=catalog.admin_action(self.db,admin,dict(action="import",bookId=self.key,version=0,book=book))
            catalog.admin_action(self.db,admin,dict(action="publish",bookId=self.key,**stamp))
        self.rev=stamp["revision"]
        lesson=dict(first=1,last=2,title="山路",chars=["山","路"],words=["山路"],paragraphs=["山路长。"])
        second=dict(first=3,last=3,title="村口",chars=["村"],words=["村口"],paragraphs=["村口有棵树。"])
        self.incoming=root/"incoming"
        self.incoming.mkdir()
        self.file=self.incoming/(self.key+".units.json")
        self.file.write_text(json.dumps(dict(source=source,units=[dict(id="u1",title="第一单元",lessons=[lesson,second])])),encoding="utf8")
        self.assertEqual(install(self.database,self.incoming),(1,1))

    def action(self,action,status=200,uid=None,**data):
        uid=uid or self.uid
        code,body=study.handle(self.db,(uid,"student",False,1),{"action":action,"owner":uid,"book":self.key,"revision":self.rev,**data})
        self.assertEqual(code,status,body)
        return body

    def test_permissions_cover_every_page(self):
        self.assertEqual(len(self.action("unitContents")["units"][0]["lessons"]),2)
        self.db.execute("insert into chinese_plans values(?,?)",(self.uid,json.dumps({"book":self.key,"units":["part1","part3"]})))
        self.db.commit()
        self.assertEqual([l["first"] for l in self.action("unitContents")["units"][0]["lessons"]],[3])
        self.action("unitAudio",403,unit="u1",first=1)
        self.assertEqual(self.action("unitAudio",unit="u1")["lessons"][0]["paragraphs"],["村口有棵树。"])
        self.action("unitTargets",409,revision="previous",unit="u1",mode="字")

    def test_dictation_validation_grading_and_replay(self):
        data=self.action("unitTargets",unit="u1",mode="词")
        self.assertEqual([w["text"] for w in data["items"]],["山路","村口"])
        payload=dict(unit="u1",first=None,mode="词",offset=0,kind="课内字词默写",lesson=data["anchor"],
                     title="练习",stage="练习记录",request="round-1",targets=["山路","村口"],answers=["山路","门口"])
        self.action("workSave",409,**dict(payload,targets=["错误","词表"]))
        saved=self.action("workSave",**payload)
        self.assertEqual([r["correct"] for r in saved["versions"][0]["detail"]["rows"]],[True,False])
        self.assertEqual(self.action("workSave",**payload)["id"],saved["id"])
        self.assertEqual(len(self.action("workList")["works"]),1)
        self.action("workRead",404,uid=self.other,id=saved["id"])

    def test_mixed_photo_scope_grading_and_removal(self):
        from PIL import Image, ImageDraw
        targets=self.action("unitTargets",unit="u1",mode="字词")["items"]
        self.assertEqual([(w["kind"],w["text"]) for w in targets[:2]],[("字","山"),("词","山路")])
        photo=Image.new("RGB",(240,120),"white")
        ImageDraw.Draw(photo).line((10,20,200,100),fill="black",width=4)
        stream=io.BytesIO();photo.save(stream,format="JPEG")
        payload=dict(unit="u1",first=1,mode="字词",kind="课内字词默写",lesson="p1",title="练习",stage="练习记录",
                     request="mixed-1",method="纸笔拍照",targets=["山路","山"],mime="image/jpeg",
                     media=base64.b64encode(stream.getvalue()).decode())
        for changes in (dict(targets=["村口"]),dict(targets=["山","山"]),dict(media="")):
            self.action("workSave",400,**dict(payload,**changes))
        work=self.action("workSave",**payload)
        self.assertEqual(self.action("workSave",**payload)["id"],work["id"])
        version=work["versions"][0]
        self.assertIsNone(version["detail"]["rows"][0]["correct"])
        self.assertEqual(self.action("wordbook")["items"],[])
        job=version["assessment"]["id"]
        with patch.object(chinese_assessment,"infer",return_value={"1":"山路","2":"待复核"}) as reader:
            self.assertTrue(chinese_assessment.run_one(self.db))
            self.assertNotIn("山路",str(reader.call_args.args[3]))
        feedback=self.action("assessmentStatus",id=job)
        self.assertEqual([r["correct"] for r in feedback["rows"]],[True,None])
        self.assertEqual(feedback["result"],"需复核")
        self.assertEqual([w["text"] for w in self.action("wordbook")["items"]],["山路"])
        self.action("assessmentStatus",404,uid=self.other,id=job)
        self.action("mediaDelete",id=work["id"],version=1,attachmentVersion=1)
        self.assertEqual(self.action("wordbook")["items"],[])
        self.action("assessmentStatus",404,id=job)
        self.assertIsNone(self.action("workRead",id=work["id"])["versions"][0]["mime"])

    def test_whole_word_selection_and_grading(self):
        terms=self.action("unitTargets",unit="u1",mode="整词")["items"]
        mountain=next(t for t in terms if t["text"]=="山路")
        self.assertEqual(mountain,dict(text="山路",cue="山路",kinds=["字","词"],chars=["山","路"]))
        payload=dict(unit="u1",mode="整词",lesson="p1",kind="课内字词默写",stage="练习记录",
                     request="whole-word",title="听写",method="键盘输入",targets=["山路","村口"],answers=["山","村口"])
        self.action("workSave",400,**dict(payload,targets=["山","村口"]))
        self.action("workSave",400,**dict(payload,skipped=[-1]))
        rows=self.action("workSave",**payload)["versions"][0]["detail"]["rows"]
        self.assertEqual([r["correct"] for r in rows],[False,True])
        skipped=self.action("workSave",**dict(payload,request="skipped",answers=["","村口"],skipped=[0]))
        self.assertTrue(skipped["versions"][0]["detail"]["rows"][0]["skipped"])
        self.assertEqual(self.action("unitTargets",unit="u1",mode="整词",sourceChars=["村"])["items"][0]["text"],"村口")

    def test_import_rejects_overlaps_before_replacement(self):
        index=json.loads(self.file.read_text("utf8"))
        index["units"][0]["lessons"][0]["last"]=3
        self.file.write_text(json.dumps(index),encoding="utf8")
        with self.assertRaises(ValueError):
            install(self.database,self.incoming)
        self.assertEqual(len(self.action("unitContents")["units"][0]["lessons"]),2)
