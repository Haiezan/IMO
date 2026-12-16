"""Family HTTP contract with disposable accounts; no speech or model calls."""
import json
import io
import tempfile
import threading
import unittest
from unittest.mock import patch
from contextlib import closing
from pathlib import Path

import english_api
import english_coach
import lan
import oral
import test_public_origin as fixture
from student_setup import provision_student
from tools.backup_family import backup


class EnglishMigration(unittest.TestCase):
    def test_upgrade_and_backup_keep_old_wallet_and_unfinished_oral(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"fixture.sqlite3"
            with patch.object(english_api,"initialize"):
                provision_student(path,"student","child-password",1)
            with closing(lan.connect(path)) as db, db:
                owner=db.execute("SELECT id FROM users").fetchone()[0]
                db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns)
                    VALUES ('classroom',?,1,0,'[{"teacher":"Hello."}]')""",(owner,))
                lan.family_growth.ledger(db,owner,owner,"2026-01-01","英语打卡","家长审核",5,1,xp=5)
                balance=lan.family_balances(db,owner)
            old=backup(path,Path(folder)/"old.sqlite3")
            lan.initialize(path)
            lan.initialize(path)
            with closing(lan.connect(path)) as db:
                self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
                self.assertEqual(lan.family_balances(db,owner),balance)
                self.assertEqual(english_api.catalog.books(db),[])
                result=english_api.oral_class(db,owner,1,dict(action="start",topic=0))[1]
                self.assertEqual(result["id"],"classroom")
                self.assertEqual(result["limit"],2)
            with closing(lan.connect(old)) as db:
                self.assertEqual(db.execute("SELECT count(*) FROM sqlite_master WHERE name='english_books'").fetchone(),(0,))
                self.assertEqual(lan.family_balances(db,owner),balance)
                self.assertEqual(oral.handle(db,owner,1,{"action":"home"})[1]["recent"][0]["id"],"classroom")


class EnglishHTTP(unittest.TestCase):
    origin = fixture.PublicOriginTests.origin
    request = fixture.PublicOriginTests.request

    def setUp(self):
        fixture.PublicOriginTests.setUp(self)
        _, self.parent = fixture.PublicOriginTests.admin_login(self)
        provision_student(self.database,"student","child-password",1)
        _,headers,_ = self.request("POST","/api/login",data=dict(name="student",password="child-password"))
        self.child = {"Cookie":headers["Set-Cookie"].split(";")[0]}
        self.uid = json.loads(self.request("GET","/api/progress",override=self.child)[2])["owner"]

    def post(self,action,parent=False,code=200,path=None,**params):
        path = path or ("/api/admin/english" if parent else "/api/english")
        result,headers,body = self.request("POST",path,override=self.parent if parent else self.child,
            data={"owner":self.uid,"action":action,**params})
        self.assertEqual(result,code,body[:400])
        self.assertEqual(headers["Cache-Control"],"no-store")
        return json.loads(body) if "json" in headers["Content-Type"] else body

    def publish(self):
        book = "gz-1a"
        rev = self.post("draft",True,book=book)["revision"]
        self.post("publish",True,book=book,revision=rev,reviewed=True)
        return rev

    def test_authorization_review_activity_and_grade_wallet(self):
        self.post("overview",path="/api/admin/english",code=401)
        self.post("configure",code=400)
        self.post("home",owner="different",code=403)
        self.assertIsNone(self.post("home")["book"])
        book = "gz-1a"
        draft = self.post("draft",True,book=book)
        self.post("publish",True,book=book,revision=draft["revision"],code=400)
        rev = self.publish()
        self.post("configure",True,settings=dict(book=book,units=["u1"],locked=True))
        unit = draft["book"]["units"][0]
        item = next(i for i in unit["items"] if i["kind"]=="word")
        s=self.post("start",items=[item["id"]],game="balloon",requestId="one-game")
        for _ in range(2):
            self.post("answer",id=s["id"],index=0,grade=8,answer=item["en"],points=999)
        r=self.post("activity",True,days="1")["items"][0]
        self.assertEqual([r[k] for k in ("name","game","done","graded","correct","points")],
                         ["student","balloon",1,1,1,1])
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT grade,points FROM family_ledger").fetchall(),[(1,1)])
        self.assertEqual(self.post("report",True)["days"][-1]["done"],1)
        snapshot=json.loads(self.request("GET","/api/progress",override=self.child)[2])
        self.assertEqual(snapshot["englishStudy"],{"days":[r["day"]],"week":{r["day"]:1}})
        draft["book"]["units"][0]["items"][0]["zh"] += "！"
        new = self.post("edit",True,revision=rev,book=draft["book"])["revision"]
        self.assertNotEqual(new,rev)
        self.post("publish",True,book=book,revision=rev,reviewed=True,code=400)
        self.post("withdraw",True,book=book,revision=new)
        self.assertEqual(self.post("records",True,**r)["items"][0]["answer"],item["en"])
        self.assertIsNone(self.post("home")["book"])
        self.assertEqual(self.post("report")["days"][-1]["points"],1)
        for path in ("/english","/oral"):
            self.assertIn(b'data-lan="1"',self.request("GET",path,override=self.child)[2])

    def test_import_revision_and_admin_audit(self):
        data = self.post("draft",True,book="gz-1a")["book"]
        data["id"] = "custom-id"
        first = self.post("import",True,book=data)
        self.assertEqual(self.post("import",True,book=data),first)
        self.assertIsNone(self.post("home")["book"])
        data["title"] = "新版教材"
        self.post("import",True,book=data,code=400)
        self.post("edit",True,book=data,revision=first["revision"])
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM english_books WHERE id='custom-id'").fetchone(),(1,))
            self.assertEqual(db.execute("SELECT count(*) FROM admin_audit WHERE action='编辑英语教材'").fetchone(),(1,))

    def test_speaking_self_report_is_reinforcement_without_false_grade(self):
        self.publish()
        s=self.post("start",mode="shadow",kinds=["word"],requestId="oral-self")
        r=self.post("answer",id=s["id"],index=0,answer="again")
        self.assertEqual((r["summary"]["graded"],r["summary"]["points"]),(0,0))
        item,=self.post("list",filter="wrong",kind="shadow")["items"]
        self.assertEqual((item["weakMode"],item["wrong"]),("shadow",0))

    def test_private_audio_and_source_paths(self):
        url="/api/english/media/gz-1a/demo.wav"
        self.assertEqual(self.request("GET",url)[0],401)
        self.assertEqual(self.request("GET",url,override=self.child)[0],404)
        self.assertEqual(self.request("GET","/api/admin/english/media/gz-1a/demo.wav",override=self.child)[0],401)
        self.post("source",True,book="gz-1a",revision="old",page=10,code=400)
        with patch.object(english_api,"SOURCES",Path(self.database).parent):
            self.post("source",True,book="gz-1a",revision=self.publish(),page=10,code=404)
        with patch.object(oral,"transcribe",side_effect=ImportError):
            self.post("",path="/api/english/hear",audio="x",code=503)
        with patch.object(oral,"transcribe",return_value="hello"):
            self.assertEqual(self.post("",path="/api/english/hear",audio="x"),{"heard":"hello"})
        host = english_api.host_speech
        with patch.object(host,"voice_tokens",side_effect=AssertionError), \
             patch.object(host,"installed_voices",return_value={("en-US","local"):"local"}), \
             patch.object(host,"render_local",return_value=b"wav") as play:
            self.assertEqual(self.post("",path="/api/english/speech",text="Hello!",voice="online"),b"wav")
            self.assertEqual(play.call_args.args[0][0][0],"local")

    def test_online_voices_require_consent_and_accessible_text(self):
        host = english_api.host_speech
        token = "home:en-GB-SoniaNeural"
        def say(text, action="", **params):
            return self.post(action,path="/api/english/speech",text=text,
                             voice="Sonia",online=True,**params)
        book = self.post("draft",True,book="gz-1a")["book"]
        unit = book["units"][0]
        word = next(i["en"] for i in unit["items"] if i["kind"]=="word")
        sample = english_api.VOICE_SAMPLE
        with patch.object(host,"voice_tokens",return_value={("en-US","Sonia"):token}), \
             patch.object(host,"render",return_value=b"wav") as play:
            say(sample,code=403)
            self.post("configure",True,settings=dict(onlineVoice=True))
            say(word,code=403)
            self.assertEqual(say(sample,"check"),dict(allowed=True))
            play.assert_not_called()
            self.publish()
            self.post("configure",True,settings=dict(book="gz-1a",locked=True,units=[unit["id"]]))
            self.assertEqual(say(word),b"wav")
            self.assertEqual(play.call_args.args[0][0][::2],(token,word))
            say("Personal answer: my name is Tommy.",code=403)
            say(word,owner="another",code=403)
            play.side_effect=OSError
            say(sample,code=503)
            self.post("configure",True,settings=dict(onlineVoice=False))
            say(word,code=403)
            say(sample,"check",code=403)
            self.assertEqual(play.call_count,2)

    def test_dictation_chinese_voice_uses_only_permitted_glosses(self):
        self.publish()
        self.post("configure",True,settings=dict(onlineVoice=True))
        s = self.post("start",mode="dictation",lang="zh",kinds=["word"],requestId="mandarin1")
        item = s["question"]["item"]
        self.assertNotIn("en",item)
        host = english_api.host_speech
        def say(text,**kwargs):
            return self.post("",path="/api/english/speech",text=text,lang="zh-CN",
                             online=True,voice=host.XIAOXIAO,**kwargs)
        with patch.object(host,"voice_tokens",return_value={("zh-CN",host.XIAOXIAO):host.HOME_XIAOXIAO}), \
             patch.object(host,"render",return_value=b"wav") as play:
            self.assertEqual(say(item["zh"]),b"wav")
            self.assertEqual(play.call_args.args[0][0][::2],(host.HOME_XIAOXIAO,item["zh"]))
            say("学生自写的中文隐私信息",code=403)
            self.post("configure",True,settings=dict(onlineVoice=False))
            say(item["zh"],code=403)
            self.assertEqual(play.call_count,1)

    def test_paper_ai_is_optional_and_provisional(self):
        import base64
        from PIL import Image
        self.publish()
        s=self.post("start",mode="dictation",lang="both",paper=True,kinds=["word"],
                    count=1,requestId="paper-ai-1")
        key=s["id"]
        s=self.post("paperMove",id=key,version=s["paper"]["version"],index=1)
        buf=io.BytesIO()
        Image.new("RGB",(480,480),"white").save(buf,"JPEG")
        photo="data:image/jpeg;base64,"+base64.b64encode(buf.getvalue()).decode()
        s=self.post("paperSubmit",id=key,version=s["paper"]["version"],photos=[photo])
        args=dict(id=key,version=s["paper"]["version"])
        ai=english_api.english_dictation_ai
        with patch.object(ai,"assess",side_effect=TimeoutError) as model:
            self.post("paperAI",owner="other",code=403,**args)
            self.post("paperAI",id=key,version=-1,code=409)
            with patch.object(ai,"DAILY_PAGES",0):
                self.post("paperAI",code=429,**args)
            model.assert_not_called()
            self.post("paperAI",True,code=503,**args)
        def recognize(qs,photos):
            with closing(lan.connect(self.database)) as db,db:
                db.execute("BEGIN IMMEDIATE")
                self.assertEqual(db.execute("SELECT count(*) FROM english_answers").fetchone()[0],0)
            self.assertEqual(len(photos),1)
            return [dict(index=0,heard="uncertain",correct=None)]
        with patch.object(ai,"assess",side_effect=recognize) as model:
            result=self.post("paperAI",**args)
            self.assertEqual(result["ai"],[dict(index=0,correct=None)])
            self.post("paperAI",True,code=409,**args)
            self.assertEqual(model.call_count,1)
        review=self.post("paperDetail",True,**args)
        self.assertEqual(review["ai"][0]["heard"],"uncertain")
        self.assertTrue(review["photos"])
        self.assertEqual(self.post("resume",id=key)["summary"]["done"],0)
        self.post("paperGrade",True,marks=[dict(answer="a",correct=False)],**args)
        self.assertEqual(self.post("resume",id=key)["summary"]["done"],1)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM english_paper_photos").fetchone()[0],0)

    def test_long_paper_background_progress_and_stale_work(self):
        import base64
        from PIL import Image
        self.publish()
        ai=english_api.english_dictation_ai
        photos=[]
        for _ in range(4):
            buf=io.BytesIO()
            Image.effect_noise((1000,900),75).save(buf,"JPEG",quality=88)
            photos.append("data:image/jpeg;base64,"+base64.b64encode(buf.getvalue()).decode())
        self.assertGreater(sum(map(len,photos)),3_000_000)
        self.post("home",photos=photos,code=413)
        for stale in (False,True):
            s=self.post("start",mode="dictation",units=[],paper=True,count=65,requestId=f"paper-many-{stale}")
            key=s["id"]
            s=self.post("paperMove",id=key,version=0,index=65)
            args=dict(id=key,version=s["paper"]["version"]+1)
            entered,release=threading.Event(),threading.Event()
            def read(photo,timeout):
                page=reader.call_count
                if page==2:
                    entered.set()
                    if not release.wait(10):
                        raise TimeoutError
                return [dict(number=n,text="answer",clear=True) for n in range(20*page-19,20*page+1)]
            with patch.object(ai,"read_page",side_effect=read) as reader:
                try:
                    pending=self.post("paperSubmit",id=key,version=s["paper"]["version"],photos=photos,askAI=True)
                    self.assertEqual(pending["paper"]["job"]["state"],"running")
                    self.assertTrue(entered.wait(3))
                    state=self.post("paperAIStatus",**args)
                    self.assertEqual(state,dict(state="running",page=2,pages=4))
                    self.assertEqual(self.post("paperAI",True,background=True,**args),state)
                    self.post("paperAIStatus",owner="someone-else",code=403,**args)
                    self.assertEqual(self.post("paperDetail",True,**args)["ai"],[])
                    if stale:
                        self.post("paperReturn",True,**args)
                finally:
                    release.set()
                    self.assertTrue(ai.WORKER.acquire(timeout=5))
                    ai.WORKER.release()
            detail=self.post("paperDetail",True,**args)
            if stale:
                self.assertEqual(reader.call_count,2)
                self.assertEqual((detail["ai"],detail["photos"]),([],[]))
                self.post("paperAIStatus",code=409,**args)
            else:
                self.assertEqual(reader.call_count,4)
                self.assertEqual(self.post("paperAIStatus",**args)["state"],"done")
                self.assertEqual(len(detail["ai"]),65)
                self.assertEqual(detail["ai"][64]["heard"],"answer")
                resumed=self.post("resume",id=key)
                self.assertNotIn("heard",resumed["paper"]["ai"][64])
                self.assertEqual(resumed["summary"]["done"],0)

    def test_coach_limits_and_validation(self):
        self.publish()
        self.assertEqual(self.post("coach")["source"],"规则建议")
        s=self.post("start",mode="spell",kinds=["word"],requestId="coach-quiz")
        item=self.post("answer",id=s["id"],index=0,answer="oops")["feedback"]["item"]
        english_coach.choose.cache_clear()
        def packet(index):
            return io.BytesIO(json.dumps({"message":{"content":json.dumps({"index":index})}}).encode())
        with patch.object(english_coach.LOCAL,"open",return_value=packet(100)) as ai:
            result=self.post("coach")
            self.assertEqual(result["source"],"规则建议")
            self.assertIn(item["en"],result["message"])
            options=json.loads(ai.call_args.args[0].data)["messages"][1]["content"]
            self.assertNotIn(item["en"],options)
            self.assertNotIn(self.uid,options)
        with patch.object(english_coach.LOCAL,"open",return_value=packet(0)) as ai:
            for _ in range(2):
                self.assertEqual(self.post("coach")["source"],"本机 AI 选择")
            ai.assert_called_once()
        english_coach.choose.cache_clear()
        with patch.object(english_coach.LOCAL,"open",side_effect=OSError) as ai:
            for _ in range(2):
                self.assertEqual(self.post("coach")["source"],"规则建议")
            ai.assert_called_once()

    def test_scoped_oral_and_same_day_awards(self):
        self.publish()
        def tutor(grade,topic,turns,finish=False):
            return dict(scores=[1]*4,practice="test",feedback="很好") if finish else dict(say="Outside the textbook")
        self.enterContext(patch.object(oral,"ai",side_effect=tutor))
        self.enterContext(patch.object(oral,"transcribe",return_value="I like apples."))
        def call(action,**params):
            return self.post(action,path="/api/oral",**params)
        self.post("configure",True,settings={"thresholds":{"speak":1}})
        first=call("start",topic=3)
        self.assertNotEqual(first["turns"][0]["teacher"],"Outside the textbook")
        self.post("select",book="gz-1a",units=["u2"])
        call("listen",id=first["id"],version=1,audio="x",code=409)
        self.assertNotEqual(call("start",topic=3)["id"],first["id"])
        self.post("select",book="gz-1a",units=["u1"])
        self.assertEqual(call("start",topic=3)["id"],first["id"])
        for unit,stars in [("u1",3),("u2",0)]:
            self.post("select",book="gz-1a",units=[unit])
            lesson=call("start",topic=3)
            for _ in range(lesson["limit"]):
                params=dict(id=lesson["id"],version=len(lesson["turns"]))
                heard=call("listen",audio="x",**params)["heard"]
                lesson=call("turn",answer=heard,**params)
            final=call("finish",id=lesson["id"],version=len(lesson["turns"]))
            self.assertEqual(final["stars"],stars)
        self.assertIn("speak",{v["id"] for v in self.post("report")["achievements"]})
        row=self.post("activity",True,days="1")["items"][0]
        self.assertEqual((row["mode"],row["done"],row["stars"]),("oral",2,3))
        self.assertEqual(len(self.post("records",True,**row)["items"]),2)
        with patch.object(english_api,"DAILY_CALLS",0):
            call("start",topic=2,code=429)
            call("home")
