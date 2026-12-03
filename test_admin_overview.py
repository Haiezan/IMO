"""Compare legacy account totals on a disposable mixed-grade household."""
import json
import statistics
import sys
import tempfile
import time
import unittest
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

import lan


def fixture(db):
    db.execute("INSERT INTO users(id,name,salt,password) VALUES('parent','Parent',X'',X'')")
    db.execute("INSERT INTO administrators VALUES('parent')")
    db.execute("INSERT INTO users(id,name,salt,password) VALUES('empty','Empty',X'',X'')")
    questions = lan.reward_assets()[0]
    by_grade = {g:[qid for qid, info in questions.items() if info[0] == g] for g in range(1,9)}
    for i in range(8):
        owner = "sample" + str(i)
        db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',?)",
                   (owner, owner, i+1))
        rows = []
        for n in range(240):
            sequence, level_index = divmod(n, 8)
            grade = level_index + 1
            day = (date(2026, 1, 1) + timedelta(days=sequence // 2)).isoformat()
            qid = by_grade[grade][(sequence//2) % 3] if sequence % 6 else f"basic-en-{grade}-course1"
            record = dict(id=qid, grade=grade, key=f"review-{grade}-{day}", day=day,
                          ok=sequence%3 != 0, tryNo=1+sequence%2)
            rows.append((owner, f"attempt:{n}", f"{n:05}", json.dumps(record)))
        rows.extend((owner, k, "0", str(v)) for k,v in [
            ("exchange:3:2", 2), ("exchange:3:10", 10), ("flightstar:7:2026-01-02:1", 3),
            ("flightrevive:7:one", 1), ("gamecost:3:one", 5), ("draw:3:1", '"character"')])
        db.executemany("INSERT INTO progress VALUES(?,?,?,?)", rows)
        db.execute("""INSERT INTO homework_checkins(owner,day,slot,grade,fingerprint,photo,score,feedback,stars)
                      VALUES(?,'2026-01-01',1,2,'fixture',X'',90,'',2)""", (owner,))
        db.execute("""INSERT INTO oral_lessons(id,owner,grade,topic,turns,stars) VALUES(?,?,4,1,'[]',5)""",
                   (owner, owner))
    # Non-practice awards must still be present for a student with no submissions.
    db.execute("INSERT INTO progress VALUES('empty','flightstar:8:2026-01-01:1','0','2')")
    db.execute("INSERT INTO progress VALUES('parent','draw:1:1','0','1')")


def legacy_totals(db):
    accounts = []
    for uid, name, grade in db.execute("""SELECT id,name,grade FROM users WHERE id NOT IN
             (SELECT owner FROM administrators) ORDER BY name COLLATE NOCASE"""):
        totals = dict(id=uid, name=name, grade=grade, points=0, stars=0, attempts=0, correct=0, draws=0)
        for g in range(1,9):
            wallet = lan.grade_wallet(db, uid, g)
            for key in ("points","stars","attempts","correct"):
                totals[key] += wallet[key]
        totals["draws"] = db.execute("SELECT count(*) FROM progress WHERE owner=? AND name LIKE 'draw:%'",
                                    (uid,)).fetchone()[0]
        accounts.append(totals)
    return accounts


def measurement(db):
    statements = []
    lan.account_overview(db)
    db.set_trace_callback(statements.append)
    try:
        lan.account_overview(db)
    finally:
        db.set_trace_callback(None)
    samples = []
    for _ in range(21):
        start = time.perf_counter_ns()
        lan.account_overview(db)
        samples.append((time.perf_counter_ns()-start)/1_000_000)
    print("SQL reads:", len([s for s in statements if s.lstrip().upper().startswith(("SELECT","WITH"))]),
          "median ms:", round(statistics.median(samples),3))


class AccountOverviewTests(unittest.TestCase):
    def test_mixed_household_matches_individual_wallets(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "fixture.db"
            lan.initialize(path)
            with closing(lan.connect(path)) as db:
                with db:
                    fixture(db)
                reference = legacy_totals(db)
                # Exercise a v1 household's first open with activity across all eight source grades.
                with db:
                    db.execute("DROP TABLE account_reward_carry")
                    db.execute("DROP TABLE account_exchanges")
                lan.initialize_accounts(db)
                statements = []
                db.set_trace_callback(statements.append)
                try:
                    actual = lan.account_overview(db)
                finally:
                    db.set_trace_callback(None)
                self.assertEqual(actual, reference)
                self.assertEqual(actual[0]["name"], "Empty")
                self.assertEqual(actual[0]["stars"], 2)
                self.assertEqual(len(actual), 9)
                self.assertLessEqual(len(statements), 6)


if __name__ == "__main__":
    if "--measure" in sys.argv:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "fixture.db"
            lan.initialize(path)
            with closing(lan.connect(path)) as db:
                with db:
                    fixture(db)
                measurement(db)
    else:
        unittest.main()
