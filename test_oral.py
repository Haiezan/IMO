import sqlite3
import unittest
from unittest.mock import patch

import oral


class OralLessons(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(oral.SCHEMA)
        self.scores = [1,1,1,1]
        def tutor(grade, topic, turns, finish=False):
            if finish:
                return dict(scores=self.scores,feedback="已回应",practice="Try again.")
            return dict(say="What would you like?")
        self.enterContext(patch.object(oral,"ai",tutor))
        self.enterContext(patch.object(oral,"transcribe",return_value="An apple, please."))

    def call(self, grade, action, **data):
        code, result = oral.handle(self.db,"student",grade,dict(action=action,**data))
        self.assertEqual(code,200,result)
        return result

    def complete(self, grade=1, topic=0):
        lesson = self.call(grade,"start",topic=topic)
        for _ in range(lesson["limit"]):
            params = dict(id=lesson["id"],version=len(lesson["turns"]))
            heard = self.call(grade,"listen",audio="sample",**params)
            lesson = self.call(grade,"turn",answer=heard["heard"],**params)
        return self.call(grade,"finish",id=lesson["id"],version=len(lesson["turns"]))

    def test_awards_upgrades_and_daily_quota(self):
        self.assertEqual(self.complete()["stars"],3)
        self.scores=[2,2,1,1]
        self.assertEqual(self.complete()["stars"],2)
        self.scores=[2,2,2,2]
        lesson=self.complete()
        self.assertEqual(lesson["stars"],2)
        self.call(1,"finish",id=lesson["id"],version=len(lesson["turns"]))
        self.assertEqual(self.complete(topic=1)["stars"],7)
        self.assertEqual(self.complete(grade=2)["stars"],0)
        self.assertEqual(oral.totals(self.db,"student"),{1:14,2:0})
        self.assertEqual(oral.totals(self.db,"other"),{})

    def test_rewards_require_real_turns_and_confirmed_transcription(self):
        lesson=self.call(8,"start",topic=1)
        self.assertEqual(lesson["limit"],10)
        self.assertEqual(self.call(8,"start",topic=1)["id"],lesson["id"])
        for action in ("turn","finish"):
            data=dict(action=action,id=lesson["id"],version=1,answer="invented",stars=7)
            self.assertEqual(oral.handle(self.db,"student",8,data)[0],400)
            self.assertEqual(oral.handle(self.db,"other",8,data)[0],404)
        for score in range(9):
            self.assertEqual(oral.rating(score)[1], [0,0,0,0,3,3,5,5,7][score])

    def test_existing_lesson_keeps_length_and_receives_hints(self):
        with self.db:
            self.db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns) VALUES
                ('older','student',1,1,'[{"teacher":"What fruit would you like?"}]')""")
        lesson = self.call(1,"start",topic=1)
        self.assertEqual(lesson["limit"],2)
        self.assertIn("apple 苹果",lesson["turns"][-1]["keywords"])
        for grade in range(1,9):
            new=self.call(grade,"start",topic=0)
            self.assertEqual(new["limit"],(4,6,8,10)[(grade-1)//2])
            self.assertTrue(new["turns"][0]["frame"])
