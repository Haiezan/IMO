"""Temporary SQLite family accounts, real JPEG decoding and no external services."""
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import io
import unittest
from unittest.mock import patch

from PIL import Image

import english_catalog as catalog
import english_engine as engine
import english_paper as paper
import lan
import reward_rules
import test_english_engine as fixtures


def photo(color="white",size=(128,64)):
    file = io.BytesIO()
    image = Image.new("RGB",size,color)
    image.save(file,"JPEG")
    return "data:image/jpeg;base64,"+base64.b64encode(file.getvalue()).decode()


class PaperTests(unittest.TestCase):
    setUp = fixtures.EnglishTests.setUp
    call = fixtures.EnglishTests.call
    start = fixtures.EnglishTests.start
    configure = fixtures.EnglishTests.configure
    publish = fixtures.EnglishTests.publish

    def writing(self,lang="en",count=2):
        return self.start(mode="dictation",paper=True,lang=lang,shuffle=False,count=count,kinds=["word"])

    def move(self,s,index,**kw):
        return self.call("paperMove",id=s["id"],index=index,version=s["paper"]["version"],**kw)

    def pending(self,lang="en",count=2):
        s = self.writing(lang,count)
        s = self.move(s,s["total"])
        self.now += 30
        return self.call("paperSubmit",id=s["id"],version=s["paper"]["version"],photos=[photo()],ms=30000)

    def review(self,action,s=None,actor="parent",owner="alice",status=200,**kw):
        if s:
            kw.update(id=s["id"],version=s["paper"]["version"])
        code,result = paper.admin(self.db,actor,dict(action=action,owner=owner,**kw))
        self.assertEqual(status,code,result)
        return result

    def test_language_and_skill(self):
        for lang,kind in [("zh","phrase"),("en","word"),("both","sentence")]:
            item = next(i for i in self.units[0]["items"] if i["kind"]==kind)
            s = self.start(mode="dictation",lang=lang,items=[item["id"]])
            q = s["question"]
            self.assertEqual(q["lang"],lang)
            self.assertEqual("en" in q["item"],lang!="zh")
            self.assertEqual("zh" in q["item"],lang!="en")
            self.assertNotIn("aliases",q["item"])
            self.assertTrue(self.call("answer",id=s["id"],index=0,answer=item["en"])["feedback"]["correct"])
            learned = next(i for i in self.call("list")["items"] if i["id"]==item["id"])
            self.assertEqual("listening" in learned["skills"],lang!="zh")
            self.assertEqual(learned["skills"]["spelling"]["correct"],1)
        self.assertEqual(self.call("report")["days"][-1]["listen"],2)
        self.start(mode="dictation",lang="fr",status=400)
        self.start(mode="dictation",paper=1,status=400)
        self.start(mode="spell",paper=True,status=400)
        self.start(mode="dictation",kinds=["text"],status=409)
        self.assertEqual(self.start(mode="dictation",paper=True,units=[],count=100)["total"],90)

    def test_whole_book_single_paper_and_one_final_grade(self):
        self.publish("gz-5a")
        self.call("select",book="gz-5a",rangeMode="all",units=[])
        ids=[x["id"] for x in self.call("list")["items"] if x["kind"]!="text"][1:]
        self.assertGreater(len(ids),100)
        self.start(mode="dictation",items=ids,count=len(ids),status=400)
        s=self.start(mode="dictation",paper=True,items=ids,count=len(ids),shuffle=False)
        self.assertEqual(s["total"],len(ids))
        for idx in (19,20,99,100,len(ids)-1):
            s=self.move(s,idx)
            self.assertEqual(s["question"]["item"]["id"],ids[idx])
            self.assertEqual(self.call("resume",id=s["id"])["index"],idx)
        s=self.move(s,len(ids))
        photos=[photo((i*20,10,20)) for i in range(12)]
        args=dict(id=s["id"],version=s["paper"]["version"])
        self.call("paperSubmit",**args,photos=photos+[photo()],status=400)
        pending=self.call("paperSubmit",**args,photos=photos)
        self.assertEqual(len(self.review("paperDetail",pending)["photos"]),12)
        marks=[dict(correct=True)]*len(ids)
        self.review("paperGrade",pending,marks=marks[:20],status=400)
        self.assertEqual(self.call("home")["today"]["done"],0)
        for _ in range(2):
            self.review("paperGrade",pending,marks=marks)
        graded=self.call("resume",id=s["id"])
        self.assertEqual(graded["summary"]["correct"],len(ids))
        self.assertEqual([r["index"] for r in graded["paper"]["results"]],list(range(len(ids))))
        self.assertEqual(self.review("paperDetail",graded)["photos"],[])

    def test_unlimited_budget_is_locked_for_keyboard_and_paper(self):
        parent = ("parent","parent",True,3)

        def change(version, points):
            status, result = reward_rules.manage(self.db,parent,dict(scope="household",version=version,
                keys=["english.budget"],changes=dict(points=points)),write=True)
            self.assertEqual(status,200,result)

        words = [word for unit in self.units for word in unit["items"]
                 if word["kind"]=="word" and word["id"]!=self.w["id"]]
        capped_word = words[12]
        limited = self.start(mode="dictation",items=[capped_word["id"]])
        change(0,"unlimited")
        self.assertTrue(self.call("home")["settings"]["unlimitedPoints"])
        fresh = self.start(mode="dictation",items=[self.w["id"]])
        first = self.call("answer",id=fresh["id"],index=0,answer=self.w["en"])
        self.assertEqual(first["feedback"]["points"],1)
        repeated = self.start(mode="dictation",items=[self.w["id"]])
        repeat = self.call("answer",id=repeated["id"],index=0,answer=self.w["en"])
        self.assertEqual(repeat["feedback"]["points"],0)

        keyboard = words[0]
        for word in words[1:10]:
            s = self.start(mode="dictation",items=[word["id"]])
            self.call("answer",id=s["id"],index=0,answer=word["en"])
        self.assertEqual(self.call("home")["today"]["points"],10)
        outcome = self.call("answer",id=limited["id"],index=0,answer=capped_word["en"])
        self.assertEqual(outcome["feedback"]["points"],0)

        paper_words = words[10:12]
        writing = self.start(mode="dictation",paper=True,items=[word["id"] for word in paper_words])
        writing = self.move(writing,writing["total"])
        self.now += 30
        pending = self.call("paperSubmit",id=writing["id"],version=writing["paper"]["version"],photos=[photo()],ms=30000)
        s = self.start(mode="dictation",items=[keyboard["id"]])

        change(1,None)
        self.assertFalse(self.call("home")["settings"]["unlimitedPoints"])
        outcome = self.call("answer",id=s["id"],index=0,answer=keyboard["en"])
        self.assertEqual(outcome["feedback"]["points"],1)
        self.review("paperGrade",pending,marks=[dict(correct=True)]*2)
        self.assertEqual(self.call("resume",id=writing["id"])["summary"]["points"],2)
        self.assertEqual(self.call("home")["today"]["points"],13)
        word = words[13]
        s = self.start(mode="dictation",items=[word["id"]])
        outcome = self.call("answer",id=s["id"],index=0,answer=word["en"])
        self.assertEqual(outcome["feedback"]["points"],0)

    def test_legacy_scope_cannot_resume_or_grade_paper(self):
        ordinary = self.start(mode="dictation",count=1)
        sheet = self.writing()
        ctx = engine.Context(self.db,"alice",3)
        # The previous server filters both its active session and its answer
        # path by this exact tuple without knowing about english_papers.
        accessible = self.db.execute("""SELECT id FROM english_sessions
              WHERE owner=? AND book=? AND revision=? AND scope=?""",
              (ctx.owner,ctx.book_id,ctx.revision,ctx.scope)).fetchall()
        self.assertEqual(accessible,[(ordinary["id"],)])
        h = self.call("home")
        self.assertEqual(h["active"]["id"],sheet["id"])
        self.assertEqual(h["papers"][0]["id"],sheet["id"])
        with self.db:
            self.db.execute("DELETE FROM english_papers WHERE session=?",(sheet["id"],))
        self.call("resume",id=sheet["id"],status=409)
        self.call("answer",id=sheet["id"],index=0,answer=self.w["en"],status=409)
        self.assertEqual(self.call("home")["active"]["id"],ordinary["id"])

    def test_paper_navigation_auth_and_invalid_uploads(self):
        s = self.writing("zh")
        self.assertFalse(s["question"]["options"])
        self.assertNotIn("en",s["question"]["item"])
        self.call("hint",id=s["id"],index=0,status=403)
        self.call("answer",id=s["id"],index=0,answer="__skip__",status=403)
        self.move(s,1,user="bob",status=404)
        self.call("paperSubmit",id=s["id"],version=0,photos=[photo()],status=409)
        self.now += 5
        s1 = self.move(s,1,ms=5000)
        self.assertEqual(self.call("resume",id=s["id"])["paper"]["ms"],5000)
        self.move(s,0,status=409)
        self.assertEqual(self.move(s1,0)["question"],s["question"])
        active = self.call("home")["active"]
        self.assertTrue(active["paper"])
        self.assertEqual(active["index"],0)
        upload = self.move(self.call("resume",id=s["id"]),s["total"])
        self.assertIsNone(upload["question"])
        data = dict(id=s["id"],version=upload["paper"]["version"])
        self.call("paperSubmit",**data,user="bob",photos=[photo()],status=404)
        for bad in ([], [photo()]*4, [photo(),photo()], [photo(size=(2401,10))],
                    ["data:image/jpeg;base64,AAAA"],["data:image/png;base64,BAD="], [None]):
            self.call("paperSubmit",**data,photos=bad,status=400)
        pending = self.call("paperSubmit",**data,photos=[photo(),photo("red")])
        self.assertEqual(pending["paper"]["status"],"pending")
        self.assertEqual(pending["paper"]["ms"],5000)
        self.assertIsNone(self.call("home")["active"])
        self.assertEqual(self.call("home",user="bob")["papers"],[])
        self.review("paperDetail",pending,actor="alice",status=403)
        self.review("paperDetail",pending,owner="bob",status=404)
        self.review("papers",actor="bob",status=403)
        detail = self.review("paperDetail",pending)
        self.assertEqual(len(detail["photos"]),2)
        self.assertFalse(detail["paper"]["expired"])
        self.assertEqual(self.call("home")["today"]["done"],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone(),(0,))

    def test_concurrent_submission_and_atomic_grading(self):
        s = self.move(self.writing("zh"),2)
        self.now += 30
        body = dict(action="paperSubmit",id=s["id"],version=s["paper"]["version"],photos=[photo()],ms=30000)
        def send(_):
            with closing(lan.connect(self.path)) as db:
                return engine.handle(db,"alice",3,body)
        with ThreadPoolExecutor(4) as pool:
            replies = list(pool.map(send,range(4)))
        self.assertTrue(all(code==200 for code,_ in replies),replies)
        pending = replies[0][1]
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_paper_photos").fetchone(),(1,))
        self.review("paperGrade",pending,status=400,marks=[{"correct":True},{"correct":1}])
        self.assertFalse(self.call("home")["achievements"])
        self.assertEqual(self.call("home")["today"]["done"],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone(),(0,))
        body = dict(action="paperGrade",id=s["id"],owner="alice",version=pending["paper"]["version"],
                    marks=[dict(correct=True),dict(correct=False,answer="nmae")])
        def grade(_):
            with closing(lan.connect(self.path)) as db:
                return paper.admin(db,"parent",body)
        with ThreadPoolExecutor(4) as pool:
            replies = list(pool.map(grade,range(8)))
        self.assertTrue(all(code==200 for code,_ in replies),replies)
        self.review("paperGrade",pending,status=409,marks=[dict(correct=True)]*2)
        graded = self.call("resume",id=s["id"])
        self.assertEqual(graded["paper"]["status"],"graded")
        self.assertEqual(graded["paper"]["results"][1]["answer"],"nmae")
        self.assertEqual((graded["summary"]["graded"],graded["summary"]["correct"],graded["summary"]["ms"]),(2,1,30000))
        self.assertEqual(self.call("list",filter="wrong")["items"][0]["lastWrong"]["answer"],"nmae")
        self.assertEqual(self.review("paperDetail",graded)["photos"],[])
        self.assertEqual(self.call("report")["days"][-1]["listen"],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone(),(1,))
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(),[])

    def test_retake_and_ai_version_budget_isolation(self):
        s = self.pending(count=1)
        args = (self.db,"alice","alice",s["id"],s["paper"]["version"])
        def invalid(status,fn,*a,**kw):
            with self.assertRaises(paper.Invalid) as cm:
                fn(*a,**kw)
            self.assertEqual(cm.exception.status,status)
        invalid(403,paper.begin_ai,self.db,"bob","alice",*args[3:])
        invalid(429,paper.begin_ai,*args,budget=0)
        for _ in range(3):
            status,payload = paper.begin_ai(*args)
            self.assertEqual(status,200)
            self.assertEqual(len(payload["photos"]),1)
        invalid(429,paper.begin_ai,*args)
        self.review("paperReturn",s,note="请拍得清楚一些。")
        self.assertEqual(self.review("paperDetail",s)["photos"],[])
        guesses = [dict(index=0,heard=self.w["en"],correct=True)]
        invalid(409,paper.finish_ai,*args,guesses)
        retake = self.call("resume",id=s["id"])
        again = self.call("paperSubmit",id=s["id"],version=retake["paper"]["version"],photos=[photo("red")])
        self.review("paperGrade",s,status=409,marks=[dict(correct=True)])
        args = (*args[:-1],again["paper"]["version"])
        paper.begin_ai(*args)
        invalid(400,paper.finish_ai,*args,[])
        _,suggestion = paper.finish_ai(*args,guesses)
        self.assertNotIn("heard",suggestion["ai"][0])
        self.assertNotIn("heard",self.call("resume",id=s["id"])["paper"]["ai"][0])
        self.assertEqual(self.review("paperDetail",again)["ai"],guesses)
        self.assertEqual(self.call("home")["today"]["done"],0)
        invalid(409,paper.begin_ai,*args)
        self.review("paperGrade",again,marks=[dict(correct=False)])
        detail = self.review("paperDetail",again)
        self.assertEqual(detail["ai"],[])
        self.assertFalse(detail["results"][0]["correct"])

    def test_expired_scope_withdrawal_and_pending_quota(self):
        s = self.pending()
        s2 = self.move(self.writing(),2)
        args = dict(id=s2["id"],version=s2["paper"]["version"],photos=[photo()])
        with patch.object(paper,"MAX_PENDING",1):
            self.call("paperSubmit",**args,status=429)
        self.call("paperSubmit",**args)
        self.configure(locked=True,book=self.book,units=["u2"])
        self.assertTrue(self.review("paperDetail",s)["paper"]["expired"])
        self.review("paperGrade",s,status=409,marks=[dict(correct=True)]*2)
        self.assertFalse(self.call("home")["papers"])
        self.review("paperDiscard",s)
        self.configure(locked=False)
        self.call("resume",id=s["id"],status=409)
        s2 = self.call("resume",id=s2["id"])
        with self.db:
            catalog.withdraw(self.db,self.book,self.rev,"parent")
        self.assertTrue(self.review("paperDetail",s2)["paper"]["expired"])
        self.review("paperDiscard",s2)
        self.assertEqual(self.review("papers")["papers"],[])
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_paper_photos").fetchone(),(0,))

    def test_review_survives_book_switch_but_cannot_backdate_review_credit(self):
        s = self.start(items=[self.w["id"]],mode="spell")
        self.call("answer",id=s["id"],index=0,answer=self.w["en"])
        pending = self.pending(count=1)  # submitted before it was due
        self.publish("gz-3a")
        self.call("select",book="gz-3a")
        self.now += 86400
        self.review("paperGrade",pending,marks=[dict(correct=True)])
        day = self.call("report")["days"][-1]
        self.assertEqual((day["done"],day["reviewed"],day["points"]),(1,0,0))
        self.assertEqual(self.call("home")["book"]["id"],"gz-3a")
        self.call("select",book=self.book)
        self.assertEqual(self.call("resume",id=pending["id"])["paper"]["status"],"graded")
