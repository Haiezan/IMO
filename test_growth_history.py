"""Filtered wallet history must match full reconciliation, including legacy rows."""
from contextlib import closing
from datetime import date, timedelta
from heapq import nlargest
import json
from pathlib import Path
from statistics import median
import sys
import tempfile
from time import perf_counter
import unittest
from unittest.mock import patch

import growth_history as history
import lan
from test_admin_overview import fixture


def baseline(db, owner):
    # Original filtered first page: enumerate all eight grades, then filter.
    rows = (r for r in history.account_entries(db,owner) if r["kind"]=="homework")
    page = nlargest(26,rows,key=lambda r:(r["day"],r["key"]))
    return page[:25],history.account_snapshot(db,owner)


def filtered(db, owner):
    result = history.history(db,owner,None,{"kind":"homework"})
    return result["items"],result["wallet"]


def count_reads(db,fn,owner):
    statements = []
    db.set_trace_callback(statements.append)
    try:
        result = fn(db,owner)
    finally:
        db.set_trace_callback(None)
    return result,[s for s in statements if s.lstrip().upper().startswith("SELECT")]


class HistoryChecks(unittest.TestCase):
    def setUp(self):
        path = Path(self.enterContext(tempfile.TemporaryDirectory()))/"fixture.db"
        lan.initialize(path)
        self.db = self.enterContext(closing(lan.connect(path)))
        with self.db:
            fixture(self.db)
            for n in range(68):
                grade = 3 if n % 2 else 1
                day = (date(2026,1,2)+timedelta(days=n//10)).isoformat()
                self.db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,xp,grade)
                    VALUES('sample0','parent','2026-01-05','activity','review',1,1,?)""",(grade,))
                self.db.execute("""INSERT INTO homework_checkins(owner,day,slot,grade,fingerprint,photo,score,
                    feedback,stars,effective_stars) VALUES('sample0',?,?,?,?,X'',90,'',2,?)""",
                    (day,1+n%10,grade,str(n),n%3))
                self.db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns,review,day,stars)
                    VALUES(?,'sample0',?,1,'[]','{}',?,2)""",(f"oral{n}",grade,None if n<35 else day))

    def test_all_sources_and_grades_page_like_full_history(self):
        for grade in (None,3):
            entries = list(history.entries(self.db,"sample0",grade) if grade else
                           history.account_entries(self.db,"sample0"))
            wallet = history.snapshot(self.db,"sample0",grade) if grade else history.account_snapshot(self.db,"sample0")
            for scope in sorted(history.KINDS | {""}):
                with self.subTest(grade=grade,scope=scope):
                    expected = sorted((r for r in entries if not scope or r["kind"]==scope),
                                      key=lambda r:(r["day"],r["key"]),reverse=True)
                    actual, cursor = [], None
                    while True:
                        result = history.history(self.db,"sample0",grade,{"kind":scope,"cursor":cursor})
                        self.assertEqual(result["wallet"],wallet)
                        self.assertLessEqual(len(result["items"]),25)
                        actual.extend(result["items"])
                        cursor = result["cursor"]
                        if not cursor:
                            break
                        self.assertEqual(len(result["items"]),25)
                        self.assertLess(len(actual),len(expected))
                    self.assertEqual(actual,expected)

    def test_cursor_bound_to_scope_and_grade(self):
        cursor = history.history(self.db,"sample0",None,{"kind":"oral"})["cursor"]
        for grade,kind in ((None,"family"),(3,"oral")):
            with self.assertRaises(ValueError):
                history.history(self.db,"sample0",grade,{"kind":kind,"cursor":cursor})

    def test_direct_page_and_empty_page_only_read_the_wallet_and_source(self):
        for owner in ("sample0","empty"):
            expected,old = count_reads(self.db,baseline,owner)
            actual,reads = count_reads(self.db,filtered,owner)
            self.assertEqual(actual,expected)
            self.assertLessEqual(len(reads),7)
            self.assertGreater(len(old),len(reads))
            self.assertIn("LIMIT 26",reads[-1])
            self.assertEqual(sum("FROM progress" in s for s in reads),1)

    def test_parent_summary_and_ledger_each_compute_one_wallet(self):
        with patch.object(history,"account_snapshot",wraps=history.account_snapshot) as wallet:
            history.parent_summary(self.db,"sample0","2026-02-01")
            wallet.assert_called_once_with(self.db,"sample0")
            for scope in ("",*history.KINDS):
                wallet.reset_mock()
                history.history(self.db,"sample0",None,{"kind":scope})
                wallet.assert_called_once_with(self.db,"sample0")


def measure():
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/"bench.db"
        lan.initialize(path)
        with closing(lan.connect(path)) as db:
            with db:
                db.execute("INSERT INTO users VALUES('student','student',X'',X'',3)")
                for n in range(5000):
                    day = (date(2026,12,1)-timedelta(days=n//20)).isoformat()
                    item = dict(id=f"basic-{day}-3-{1+n%20}",day=day,grade=3,key=f"basic-{day}-3",ok=True,tryNo=1)
                    db.execute("INSERT INTO progress VALUES('student',?,?,?)",(f"attempt:{n}",str(n),json.dumps(item)))
            assert baseline(db,"student")==filtered(db,"student")
            for operation in (baseline,filtered):
                _,queries = count_reads(db,operation,"student")
                samples = []
                for _ in range(7):
                    start = perf_counter()
                    operation(db,"student")
                    samples.append((perf_counter()-start)*1000)
                print(operation.__name__, len(queries), "SELECTs,", round(median(samples),3), "ms (median of 7)")


if __name__=="__main__":
    if "--measure" in sys.argv:
        measure()
    else:
        unittest.main()
