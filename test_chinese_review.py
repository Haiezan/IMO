"""Daily cards, scoped reviews and dictation replay in disposable family databases."""
import json
import unittest
from unittest.mock import patch

import chinese_catalog as catalog
import chinese_portfolio
import chinese_review as review
import chinese_study as study
import test_chinese_units as units
import test_chinese_workshop as workshop


class DailyTests(unittest.TestCase):
    setUp = workshop.ChineseWorkshopTests.setUp
    post = workshop.ChineseWorkshopTests.post

    def configure(self, **options):
        settings = dict(book=self.key, units=[], count=8, minutes=2, goal="综合")
        self.post("configure", admin=True, student=self.child[0], **{**settings, **options})

    def start(self, request, mode="每日"):
        home = self.post("home")
        book = home["books"][0]
        return self.post("start", book=self.key, revision=book["revision"], request=request,
                         lessons=[l["id"] for l in catalog.lesson_list(book)], mode=mode,
                         count=home["report"]["learning"]["settings"]["count"], kind="综合")

    def solve(self, session):
        q = study.questions(self.book)[session["question"]["id"]]
        answer = q["accepted"][0] if q.get("format") == "fill" else q.get("order", q["correct"])
        return self.post("answer", session=session["id"], version=session["version"],
                         slot=session["cursor"], choice=answer)["session"]

    def test_daily_progress_separates_extra_work_and_resumes_across_devices(self):
        self.configure()
        self.assertEqual(self.post("home")["daily"], dict(cursor=0, total=4, session=None, complete=False))
        self.solve(self.start("extra", "乱序"))
        self.assertEqual(self.post("home")["daily"]["cursor"], 0)
        s = self.solve(self.start("first"))
        self.assertEqual(s["total"], 4)
        resumed = self.start("another-device")
        self.assertEqual((resumed["id"], resumed["cursor"]), (s["id"], 1))
        while s["cursor"] < s["total"]:
            s = self.solve(s)
        home = self.post("home")
        self.assertEqual(home["daily"], dict(cursor=4, total=4, session=s["id"], complete=True))
        self.assertEqual(home["report"]["done"], 5)
        self.assertEqual(self.start("same-day")["id"], s["id"])
        self.configure(count=3)
        self.assertEqual(self.post("home")["daily"], dict(cursor=0, total=3, session=None, complete=False))
        self.start("new-settings")
        with patch.object(study, "today", return_value="2045-01-01"):
            self.assertIsNone(self.post("home")["daily"]["session"])
            self.assertEqual(self.post("home")["daily"]["cursor"], 0)

    def test_few_questions_and_restricted_due_skills(self):
        group = min(self.book["units"], key=lambda u: sum(len(l["questions"]) for l in u["lessons"]))
        self.configure(units=[group["id"]], count=80, minutes=60)
        qs = [q for l in group["lessons"] for q in l["questions"]]
        self.assertLess(len(qs), 80)
        self.assertEqual(self.post("home")["daily"]["total"], len(qs))
        self.assertEqual(self.start("small")["total"], len(qs))
        keys = {(q["skill"], q["kind"]) for q in qs}
        outside = next((q["skill"], q["kind"]) for q in study.questions(self.book).values()
                       if (q["skill"], q["kind"]) not in keys)
        with self.db:
            self.db.executemany("INSERT INTO chinese_mastery VALUES(?,?,?,?,0,1,0,0,'2000-01-01','1999-12-31')",
                                [(self.child[0], self.key, *key) for key in [*keys, outside]])
        self.assertEqual(self.post("report")["learning"]["due"], len(keys))
        self.assertEqual(study.available_reviews(self.db, self.child[0]), len(keys))
        s = self.start("due", "到期")
        self.assertEqual(s["total"], len(keys))
        while s["cursor"] < s["total"]:
            s = self.solve(s)
        self.assertEqual(study.available_reviews(self.db, self.child[0]), 0)
        self.configure()
        self.assertEqual(study.available_reviews(self.db, self.child[0]), 1)

    def test_single_character_versions_and_deletion(self):
        form = dict(self.scope, kind="生字默写", title="听写", stage="练习记录", char="鹿")
        w = self.post("workSave", **form, body="路", request="first")
        self.assertEqual(self.post("wordbook")["items"][0]["wrong"], True)
        self.post("workSave", **form, id=w["id"], version=1, body="鹿", request="correct")
        entry = self.post("wordbook")["items"][0]
        self.assertEqual((entry["attempts"], entry["stage"], entry["wrong"]), (2, 0, False))
        self.post("workDelete", id=w["id"], version=2)
        self.assertEqual(self.post("wordbook")["items"], [])


class DictationTests(unittest.TestCase):
    setUp = units.UnitStudyTests.setUp
    action = units.UnitStudyTests.action

    def submit(self, day, token, answer="山路", mode="字词复习", **extra):
        data = dict(unit="u1", mode=mode, lesson="p1", kind="课内字词默写", stage="练习记录", request=token,
                    method="键盘输入", targets=["山路"], answers=[answer], title="听写")
        with patch.object(chinese_portfolio, "today", return_value=day):
            return self.action("workSave", **{**data, **extra})

    def test_review_intervals_idempotence_hints_and_deletion(self):
        first = self.submit("2026-01-01", "wrong", "上路", "整词")
        self.submit("2026-01-01", "wrong", "上路", "整词")
        self.assertEqual(self.action("wordbook", uid=self.other)["items"], [])
        self.submit("2026-01-01", "repeat")
        with patch.object(review, "today", return_value="2026-01-02"):
            self.assertEqual(study.available_reviews(self.db, self.uid), 1)
        with patch.object(review, "today", return_value="2026-01-05"):
            counts = review.summary(self.db, self.uid)
            self.assertEqual((counts["weak"], counts["overdue"]), (1, 3))
        for token, day, stage, due in [("a", "02", 1, "03"), ("b", "03", 2, "06"),
                                       ("c", "04", 2, "06"), ("d", "06", 3, "13")]:
            self.submit("2026-01-"+day, token)
            row = self.action("wordbook")["items"][0]
            self.assertEqual((row["stage"], row["due"]), (stage, "2026-01-"+due))
        self.assertEqual(row["attempts"], 6)
        self.assertEqual(self.action("report")["learning"]["reviews"]["mastered"], 1)
        hinted = self.submit("2026-01-13", "hint", hinted=[0])
        self.assertEqual(self.action("wordbook")["items"][0]["stage"], 2)
        self.action("workDelete", id=hinted["id"], version=1)
        self.action("workDelete", id=first["id"], version=1)
        self.assertEqual(self.action("wordbook")["items"][0]["attempts"], 5)

    def test_skip_unverified_answers_and_respect_page_limits(self):
        self.submit("2026-02-01", "skipped", "", "整词", skipped=[0])
        self.assertFalse(self.action("wordbook")["items"])
        self.submit("2026-02-01", "no-source", status=409)
        self.submit("2026-02-01", "attempt", "山", "整词", targets=["山路","村口"], answers=["路","村口"])
        with self.db:
            cfg = dict(book=self.key, units=["part1","part3"], count=8, minutes=8, goal="综合")
            self.db.execute("INSERT INTO chinese_plans VALUES (?,?)", (self.uid, json.dumps(cfg)))
        self.assertEqual([w["text"] for w in self.action("wordbook")["items"]], ["村口"])
        self.submit("2026-02-02", "restricted", status=409)
        self.submit("2026-02-02", "allowed", lesson="p3", targets=["村口"], answers=["村口"])
        self.assertEqual(self.action("wordbook")["items"][0]["attempts"], 2)


if __name__ == "__main__":
    unittest.main()
