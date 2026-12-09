import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import chinese_catalog as catalog
import chinese_study as study
import lan


class ChineseStudyTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "fixture.sqlite3"
        lan.provision_admin(self.path, "temporary-password")
        with closing(lan.connect(self.path)) as db:
            uid = lan.insert_student(db, "reader", "temporary-password", 1)
            self.student = (uid, "reader", False, 1)
            self.parent = db.execute("SELECT u.id,u.name,1,u.grade FROM users u JOIN administrators a ON a.owner=u.id").fetchone()
        self.book = json.loads(catalog.SAMPLE.read_text("utf-8"))
        self.key = self.book["id"]
        self.draft = self.post("import", admin=True, original=True, book=self.book, bookId=self.key, version=0)
        self.rev = self.draft["revision"]

    def post(self, action, *, code=200, admin=False, account=None, **data):
        account = account or (self.parent if admin else self.student)
        with closing(lan.connect(self.path)) as db:
            status, body = study.handle(db, account, {"owner":account[0], "action":action, **data}, admin)
        self.assertEqual(status, code, body)
        return body

    def publish(self):
        return self.post("publish",admin=True,bookId=self.key,**self.draft)

    def test_home_matches_account_grade_term_and_manual_choice(self):
        self.publish()
        for key,grade,term in [("g1b",1,"下册"),("g4a",4,"上册")]:
            book=dict(self.book,id=key,grade=grade,term=term)
            draft=self.post("import",admin=True,original=True,book=book,bookId=key,version=0)
            self.post("publish",admin=True,bookId=key,**draft)
        with closing(lan.connect(self.path)) as db:
            uid=lan.insert_student(db,"fourth","temporary-password",4)
        fourth=(uid,"fourth",False,4)
        for day,expected in [("2026-01-31",self.key),("2026-02-01","g1b"),("2026-07-31","g1b"),("2026-08-01",self.key)]:
            with patch.object(study,"today",return_value=day):
                self.assertEqual(self.post("home")["match"]["book"],expected)
                self.assertEqual(self.post("home",account=fourth)["match"]["book"],"g4a")
        self.assertIsNone(self.post("home",account=(*fourth[:3],5))["match"]["book"])
        self.post("selectBook",book="g4a")
        self.assertEqual(self.post("home")["match"]["source"],"manual")
        self.assertEqual(self.post("home",account=fourth)["match"]["source"],"auto")
        cfg=dict(count=8,minutes=8,book=self.key,units=[],goal="综合")
        self.post("configure",admin=True,student=self.student[0],**cfg)
        self.assertEqual(self.post("home")["match"]["source"],"locked")
        self.post("selectBook",book=None,code=403)
        self.post("configure",admin=True,student=self.student[0],**dict(cfg,book=""))
        self.assertEqual(self.post("home")["match"]["book"],"g4a")
        self.post("selectBook",book=None)
        self.assertEqual(self.post("home")["match"]["source"],"auto")

    def start(self, token="one", **scope):
        return self.post("start", book=self.key, revision=self.rev, lessons=["rain"], request=token, **scope)

    def test_validation_drafts_revisions_and_withdrawal(self):
        self.assertEqual(self.post("home")["books"], [])
        self.post("library",admin=True,account=self.student,code=403)
        self.post("home",owner="other",code=403)
        self.post("import",admin=True,book=self.book,bookId=self.key,version=0,original=True,code=409)
        for key, value in [("rights","未核对"),("units",[]),("grade",True)]:
            self.post("import",admin=True,book={**self.book,key:value},bookId=self.key,version=1,original=True,code=400)
        published = self.publish()
        s = self.start()
        self.assertNotIn("correct", s["question"])
        self.book["title"]="新书名"
        revised=self.post("import",admin=True,book=self.book,bookId=self.key,version=published["version"],original=True)
        self.post("publish",admin=True,bookId=self.key,**revised)
        self.assertNotEqual(self.post("resume",session=s["id"])["title"], self.book["title"])
        self.post("withdraw",admin=True,bookId=self.key,revision=revised["revision"],version=revised["version"]+1)
        self.post("resume",session=s["id"],code=404)

    def test_resume_concurrent_claims_and_reports(self):
        self.publish()
        s = self.start()
        self.assertEqual(self.start()["id"],s["id"])
        self.post("start",book=self.key,revision=self.rev,request="one",lessons=["boots"],code=409)
        self.post("draft",session=s["id"],slot=0,choice=1,version=0)
        self.assertEqual(self.post("resume",session=s["id"])["draft"],1)
        self.post("draft",session=s["id"],slot=0,choice=0,version=0,code=409)
        self.post("resume",session=s["id"],account=("different","reader2",False,1),code=404)
        payload=dict(session=s["id"],slot=0,version=1,choice=1)
        with ThreadPoolExecutor(2) as executor:
            results=list(executor.map(lambda _:self.post("answer",**payload),range(2)))
        self.assertEqual(results[0],results[1])
        self.post("answer",**{**payload,"choice":0},code=409)
        s2=self.start("again")
        self.assertEqual(self.post("answer",session=s2["id"],slot=0,version=0,choice=1)["feedback"]["points"],0)
        wrong=self.post("answer",session=s["id"],slot=1,version=2,choice=0)
        self.assertFalse(wrong["feedback"]["correct"])
        rep=self.post("report")
        self.assertEqual((rep["done"],rep["points"],len(rep["mistakes"])),(3,1,1))
        self.assertEqual(self.post("report",admin=True,student=self.student[0]),rep)
        review=self.start("fix",review=rep["mistakes"][0]["question"])
        self.post("answer",session=review["id"],slot=0,version=0,choice=2)
        self.assertEqual(self.post("report")["mistakes"],[])
        with closing(lan.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT sum(points),sum(xp) FROM family_ledger").fetchone(),(2,2))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])

    def test_failed_settlement_rolls_back_and_b_does_not_use_a_price(self):
        self.publish()
        s=self.start()
        payload=dict(session=s["id"],slot=0,version=0,choice=1)
        with patch.object(study,"ledger",side_effect=RuntimeError("fixture failure")), self.assertRaises(RuntimeError):
            self.post("answer",**payload)
        self.assertEqual(self.post("resume",session=s["id"])["cursor"],0)
        with patch.object(study.growth_trial,"is_active",return_value=True):
            self.assertEqual(self.post("answer",**payload)["feedback"]["points"],0)
        with closing(lan.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM family_ledger").fetchone(),(0,))

    def test_additive_upgrade_and_program_rollback(self):
        older=self.path.with_name("legacy.sqlite3")
        with patch.object(study,"initialize"):
            lan.provision_admin(older,"temporary-password")
        with closing(lan.connect(older)) as db:
            users=db.execute("SELECT * FROM users").fetchall()
            before=db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        for _ in range(2):
            lan.initialize(older)
        with patch.object(study,"initialize"):
            lan.initialize(older)
        with closing(lan.connect(older)) as db:
            self.assertEqual(db.execute("SELECT * FROM users").fetchall(),users)
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone(),("ok",))
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(),[])
            after=set(db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())
            self.assertTrue(all(name[0].startswith("chinese_") for name in after-set(before)))
