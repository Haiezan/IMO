import json
import tempfile
from contextlib import closing
from pathlib import Path
import unittest

import chinese_catalog
import chinese_learning
import chinese_study
import english_catalog
import english_engine
import english_memory
import lan
import profile_journal
import study_plan
from homework import today


class StudyPlanTests(unittest.TestCase):
    def setUp(self):
        path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "plan.sqlite"
        lan.initialize(path)
        db = self.db = self.enterContext(closing(lan.connect(path)))
        with db:
            for uid in ("student", "other", "parent"):
                db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,0,0,1)", (uid, uid))
            db.execute("INSERT INTO administrators VALUES ('parent')")
        self.student = ("student", "student", False, 1)

    def summary(self):
        before = self.db.total_changes
        result = study_plan.summary(self.db, self.student)
        self.assertEqual(self.db.total_changes, before)
        self.assertEqual((result["day"], result["owner"]), (today(), self.student[0]))
        return result

    def test_empty_books(self):
        result = self.summary()
        self.assertEqual([result[k]["goal"] for k in ("chinese", "english")], [0, 0])
        self.assertEqual([result[k]["due"] for k in ("chinese", "english")], [0, 0])

    def test_chinese_preference_is_account_specific(self):
        prefs = dict(subject="chinese", quantity=5, rate="0.94", review="due", reminder="")
        with self.db:
            profile_journal.save(self.db, "student", "preferences", dict(preferences=prefs))
        self.assertEqual(profile_journal.read(self.db, "student")["subject"], "chinese")
        self.assertEqual(profile_journal.read(self.db, "other")["subject"], "math")

    def test_chinese_matches_daily_session_and_includes_only_permitted_review(self):
        db = self.db
        book = json.loads(chinese_catalog.SAMPLE.read_text("utf-8"))
        key = book["id"]
        with db:
            draft = chinese_catalog.admin_action(db, "parent", dict(
                action="import", book=book, bookId=key, original=True, version=0))
            live = chinese_catalog.admin_action(db, "parent", dict(action="publish", bookId=key, **draft))
            cfg = dict(count=8, minutes=2, book=key, units=[], goal="综合")
            chinese_learning.configure(db, "student", cfg)
            lessons = chinese_catalog.lesson_list(book)
            q = next(q for l in lessons for q in l["questions"])
            for user, skill in [("student", q["skill"]), ("student", "旧版技能"), ("other", q["skill"])]:
                db.execute("INSERT INTO chinese_mastery VALUES(?,?,?,?,0,1,0,0,?,?)",
                           (user, key, skill, q["kind"], today(), today()))
        result = self.summary()["chinese"]
        self.assertEqual(result["due"], 1)
        self.assertEqual(result["goal"], min(4, sum(len(l["questions"]) for l in lessons)))
        self.assertEqual(result["done"], 0)
        with db:
            active = chinese_study.start(db, self.student, dict(
                book=key, revision=draft["revision"], lessons=[l["id"] for l in lessons],
                count=8, mode="每日", kind="综合", request="first"))
            chinese_study.answer(db, "student", dict(action="answer", session=active["id"],
                                                      slot=0, version=0, choice=0))
        result = self.summary()["chinese"]
        self.assertEqual((result["done"], result["goal"]), (1, active["total"]))
        with db:
            chinese_catalog.admin_action(db, "parent", dict(action="withdraw", bookId=key, **live))
        result = self.summary()["chinese"]
        self.assertEqual((result["done"], result["goal"], result["due"]), (0, 0, 0))

    def test_english_matches_active_range_and_next_due_time(self):
        db = self.db
        key = "gz-1a"
        with db:
            english_catalog.publish(db, key, english_catalog.draft(db, key)["revision"], "parent")
            ctx = english_engine.Context(db, "student", 1)
            for i, unit in enumerate(ctx.units.values()):
                word = next(item for item in unit["items"] if item["kind"] == "word")
                state = {}
                english_memory.update(state, now=ctx.now-200000, kind="word", mode="en_zh",
                                      correct=False, answer="wrong", hint=False, ms=1000)
                db.execute("INSERT INTO english_concepts(owner,book,item,state) VALUES(?,?,?,?)",
                           ("student", key, word["id"], json.dumps(state)))
                if i == 1:
                    break
        result = self.summary()["english"]
        self.assertEqual((result["due"], result["weak"], result["overdue"]), (1, 1, 2))
        self.assertEqual(result["due"], english_engine.home(
            english_engine.Context(db, "student", 1))["today"]["due"])
        db.execute("UPDATE english_concepts SET state=json_set(state,'$.due',?)", (ctx.now+1200,))
        later = self.summary()["english"]
        self.assertEqual(later["due"], 0)
        self.assertTrue(0 < later["nextIn"] <= 1200)
