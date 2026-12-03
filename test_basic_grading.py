import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

import basic_grading as grading


@unittest.skipUnless(shutil.which("node"), "building reference catalogs requires Node")
class BasicGradingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cache = Path(folder.name)
        configure = patch.object(grading,"cache_dir",return_value=self.cache)
        configure.start()
        self.addCleanup(configure.stop)
        self.addCleanup(grading.load_catalog.cache_clear)

    def check(self, qid, answer, grade=3, **kw):
        return grading.verify_attempt(dict(id=qid,grade=grade,input=answer,ok=False),**kw)

    def test_real_question_matches_same_language_rules_and_rejects_unknown(self):
        self.assertTrue(self.check("basic-en-3-spell0"," ApPlE "))
        self.assertFalse(self.check("basic-en-3-spell0","ＢＯＯＫ"))
        self.assertTrue(self.check("basic-life-3-choice0"," 东 "))
        self.assertIsNone(self.check("basic-en-3-spell0","apple",grade=4))
        self.assertIsNone(self.check("basic-en-3-unknown999","apple"))
        self.assertIsNone(self.check("basic-zh-1-trace0","一",grade=1))
        qid = "basic-math-6-more1"
        answers = grading.load_answers(grading.signature(),self.cache,6,"math")
        self.assertTrue(self.check(qid,answers[qid],grade=6))
        self.assertFalse(self.check(qid,"答错",grade=6))

    def test_verified_disk_cache_without_node_and_reject_mismatched_signature(self):
        self.assertTrue(self.check("basic-en-3-spell0","apple"))
        grading.load_catalog.cache_clear()
        with patch.object(grading.shutil,"which",return_value=None):
            self.assertTrue(self.check("basic-en-3-spell0","apple"))
            grading.load_catalog.cache_clear()
            path = next(self.cache.glob("*/3-en.json"))
            packet = json.loads(path.read_bytes())
            packet["signature"] = "obsolete"
            path.write_text(json.dumps(packet),encoding="utf8")
            self.assertIsNone(self.check("basic-en-3-spell0","apple"))

    def test_dynamic_date_requires_reserved_id_and_uses_original_question_day(self):
        day,level = "2024-02-29",2
        qid = f"basic-{day}-{level}-3"
        answers = grading.load_answers(grading.signature(),self.cache,level,day)
        self.assertEqual(len(answers),20)
        self.assertIsNone(self.check(qid,answers[qid],grade=level))
        self.assertTrue(self.check(qid,answers[qid],grade=level,scheduled_ids=[qid]))
        self.assertFalse(self.check(qid,"不清楚",grade=level,scheduled_ids=[qid]))
        self.assertFalse(list(self.cache.rglob("*")))
