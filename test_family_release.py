"""Packaging and preflight should never touch the installed program."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile

from tools import family_release as release


class ReleaseTests(TestCase):
    def test_core_catalog_only_filters_new_expansions(self):
        import basic_grading
        for q in ["basic-math-1-more1","basic-zh-1-skill0","basic-en-3-gap20","basic-en-3-listen105"]:
            self.assertFalse(basic_grading.core_question(q))
        for q in ["basic-2026-12-12-1-1","basic-zh-1-trace0","basic-en-3-gap19","basic-en-3-course30"]:
            self.assertTrue(basic_grading.core_question(q))

    def test_program_paths(self):
        for name in ("admin.md","secrets.env","db.sqlite3","app.key","test_private.py","tools/debug.py",
                     "../lan.py","dist/client/../../local.js","学习资料/书.pdf","english_data/.gitignore"):
            self.assertFalse(release.program(name),name)
        for name in ("lan.py","dist/client/daily-coach.js","dist/client/bank-index.js","tools/basic_answers.cjs",
                     "dist/client/christmas-box.mp3","dist/client/christmas-park.mp3","tools/bank_index.py"):
            self.assertTrue(release.program(name),name)

    def test_production_drift_is_reported_without_overwrite(self):
        before={"lan.py":b"old","admin.html":b"admin","dist/client/index.html":b"user","dist/client/bank.js":b"bank"}
        after={**before,"lan.py":b"new","study_plan.py":b"added"}
        with TemporaryDirectory() as folder, patch.object(release,"commit",side_effect=lambda ref:ref), \
             patch.object(release,"files",side_effect=[before,after]):
            root=Path(folder)
            target=root/"delivery.zip"
            result=release.build(target,base="baseline")
            self.assertEqual(set(result["files"]),{"lan.py","study_plan.py"})
            (root/"lan.py").write_bytes(b"custom")
            with self.assertRaisesRegex(ValueError,"lan.py"):
                release.verify(target,root,True)
            self.assertEqual((root/"lan.py").read_bytes(),b"custom")
            (root/"lan.py").write_bytes(b"old")
            release.verify(target,root,True)
            for name in result["files"]:
                (root/name).write_bytes(after[name])
            release.verify(target,root)
            with ZipFile(target,"a") as z:
                z.writestr("unexpected.py",b"data")
            with self.assertRaises(ValueError):
                release.verify(target)
