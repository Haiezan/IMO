import hashlib
import json
import secrets
import tempfile
import threading
import time
import unittest
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path

import lan
import serve
from progress_validation import InvalidProgress, matches, validated


class ProgressChecks(unittest.TestCase):
    def setUp(self):
        self.day = date.today().isoformat()
        self.answers = {"example": (3, "1/2"), "manual": (3, None)}
        self.key = "daily-3-" + self.day
        self.name = "attempt:" + self.key + ":example"
        self.record = dict(id="example", key=self.key, grade=3, day=self.day, ok=True, input="1/2")

    def test_original_keys_grade_and_response(self):
        for equivalent in ("0.5", "５０％", " 2 ⁄ 4 "):
            self.assertTrue(matches(equivalent, "1/2"))
        self.assertTrue(matches("B、A", "A或B"))
        self.assertFalse(matches("0/0", "0"))
        entry = validated(self.name, {**self.record, "input":"3", "gain":10}, self.answers)
        self.assertEqual((entry["ok"], entry["gain"]), (False, 0))
        self.assertTrue(validated(self.name, self.record, self.answers)["ok"])
        for change in ({"id":"manual"}, {"grade":1}, {"day":"2026-02-30"},
                       {"tryNo":2}, {"id":None}, {"key":[]}, {"input":{}}, {"grade":True}):
            with self.subTest(change=change), self.assertRaises(InvalidProgress):
                validated(self.name, {**self.record, **change}, self.answers)

    def test_targets_plans_and_replay_compatibility(self):
        self.assertEqual(validated("target:3", 1, self.answers), 1)
        self.assertEqual(validated("plan:3-" + self.day, ["example"], self.answers), ["example"])
        for name, value in (("target:3", 0), ("plan:3-" + self.day, "example"),
                            ("exchange:3:1", 2), ("resume", [])):
            with self.assertRaises(InvalidProgress):
                validated(name, value, self.answers)
        record = dict(self.record, key="basic-"+self.day+"-3", id=f"basic-{self.day}-3-1",
                      basicSlot=1, tryNo=1)
        old = "attempt:basic-slot:"+self.day+":1:try1"
        self.assertEqual(validated(old, record, self.answers), record)
        self.assertEqual(validated(old.replace("slot:", "slot:math:"), {**record,"basicSubject":"math"},
                                   self.answers)["basicSubject"], "math")
        expanded = {**record, "id":"basic-math-3-more1800", "basicSubject":"math"}
        name = old.replace("slot:", "slot:math:")
        self.assertEqual(validated(name, expanded, self.answers), expanded)
        for invalid in ("basic-math-3-more1801", "basic-math-3-more0", "basic-math-2-more1"):
            with self.assertRaises(InvalidProgress):
                validated(name, {**expanded, "id":invalid}, self.answers)

    def test_math_metadata_and_legacy_resume(self):
        session = dict(ids=["example"], title="练习", key=self.key)
        record = dict(page="daily", session=session, grade=3)
        name = "math-session:3:" + self.key
        for row in ("resume", name):
            self.assertEqual(validated(row, record, self.answers), record)
        self.assertTrue(validated("math-favorite:manual", True, self.answers))
        self.assertEqual(validated("math-reason:example", "", self.answers), "")
        for field in (dict(ids=["example", "example"]), dict(index=2), dict(ids=["manual"]),
                      dict(drafts={"manual":"1"}), dict(times={"example":-1}), dict(submitted=True)):
            with self.subTest(field=field), self.assertRaises(InvalidProgress):
                validated(name, {**record, "session":{**session, **field}}, self.answers)
        for row, value in (("math-favorite:unknown", True), ("math-favorite:manual", 1),
                           ("math-reason:manual", "计算错误"), ("math-reason:example", [])):
            with self.assertRaises(InvalidProgress):
                validated(row, value, self.answers)


class HttpChecks(unittest.TestCase):
    def server(self, handler):
        class Quiet(handler):
            def log_message(self, format, *args):
                pass
        server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        # Wait for handlers to close their SQLite connections before removing
        # the shared family fixture. Reading the response can finish first.
        server.daemon_threads = False
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval":0.01}, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        return server

    def post(self, server, path, data, headers=None):
        host = f"127.0.0.1:{server.server_port}"
        with closing(HTTPConnection("127.0.0.1", server.server_port, timeout=3)) as client:
            client.request("POST", path, json.dumps(data),
                           {"Content-Type":"application/json","Origin":"http://"+host, **(headers or {})})
            result = client.getresponse()
            result.read()
            return result.status

    def test_single_report_rejects_invalid_input_before_using_models(self):
        server = self.server(serve.Handler)
        self.assertEqual(self.post(server, "/api/report", []), 400)
        self.assertEqual(self.post(server, "/api/report", {"grade":3,"topics":[]}), 400)
        self.assertEqual(self.post(server, "/api/report", {}, {"Content-Type":"text/plain"}), 415)
        self.assertEqual(self.post(server, "/api/report", {"x":"a"*3100}), 413)

    def student_server(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        path = Path(temporary.name) / "fixture.db"
        lan.initialize(path)
        server = self.server(lan.Handler)
        server.database = path
        server.hosts = {f"127.0.0.1:{server.server_port}"}
        token = secrets.token_urlsafe(32)
        with closing(lan.connect(path)) as db, db:
            db.execute("INSERT INTO users(id,name,salt,password) VALUES('sample','sample',?,?)",(b"",b""))
            db.execute("INSERT INTO sessions VALUES(?,?,?)",
                       (hashlib.sha256(token.encode()).hexdigest(),"sample",time.time()+600))
        return server, path, {"Cookie":lan.COOKIE+"_student="+token}

    def test_lan_validates_whole_batch_and_keeps_first_submission(self):
        server, path, headers = self.student_server()
        day = date.today().isoformat()
        key, q = "daily-1-"+day, "2025-ihc-1-1"
        row = dict(name=f"attempt:{key}:{q}", stamp="0", value=dict(
            grade=1,id=q,day=day,key=key,ok=False,input=lan.question_assets()[1][q][1]))
        def sync(rows):
            return self.post(server, "/api/progress", {"owner":"sample","rows":rows}, headers)
        bad = {"name":"target:1","stamp":"0","value":0}
        self.assertEqual(sync([row,bad]), 400)
        with closing(lan.connect(path)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM progress").fetchone()[0], 0)
        self.assertEqual(sync([row]), 200)
        row["value"]["input"] = "不同的第二份答案"
        self.assertEqual(sync([row]), 200)
        with closing(lan.connect(path)) as db:
            saved = [json.loads(r[0]) for r in db.execute("SELECT value FROM progress WHERE name LIKE 'attempt:%'")]
            self.assertEqual(len(saved), 1)
            self.assertEqual((saved[0]["input"], saved[0]["ok"]), (lan.question_assets()[1][q][1], True))

    def test_exam_submission_is_atomic_and_final_even_for_blank_answers(self):
        server, path, headers = self.student_server()
        day = date.today().isoformat()
        bank = lan.question_assets()[1]
        ids = [i for i, (g,a) in bank.items() if g == 1 and a is not None][:65]
        exam = dict(key="paper-example", mode="paper", title="整卷", ids=ids,
                    drafts={i:bank[i][1] for i in ids[:-1]}, times={ids[0]:22})
        value = dict(grade=1, page="library", session=exam)
        row = dict(name="math-session:1:paper-example", value=value, stamp="2")
        def sync(rows, owner="sample"):
            return self.post(server, "/api/progress", {"owner":owner,"rows":rows}, headers)
        self.assertEqual(sync([row],"other"), 409)
        self.assertEqual(sync([row]), 200)
        exam.update(submitted=True, day=day, at=day+"T12:00:00.000Z")
        self.assertEqual(sync([row,dict(name="math-reason:unknown",stamp="3",value="")]), 400)
        with closing(lan.connect(path)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM progress WHERE name NOT LIKE 'growth-%'").fetchone()[0], 1)
        self.assertEqual(sync([row]), 200)
        self.assertEqual(sync([row]), 200)
        row["stamp"] = "4"
        exam["drafts"][ids[-1]] = "late"
        self.assertEqual(sync([row]), 200)
        exam["submitted"] = False
        self.assertEqual(sync([row]), 200)
        with closing(lan.connect(path)) as db:
            saved = [json.loads(v) for v, in db.execute(
                "SELECT value FROM progress WHERE name LIKE 'attempt:%' ORDER BY stamp")]
            self.assertEqual([entry["id"] for entry in saved], ids[:-1])
            self.assertTrue(all(entry["ok"] for entry in saved))
            self.assertEqual(saved[0]["durationMs"], 22)
            persisted, = db.execute("SELECT value FROM progress WHERE name=?", (row["name"],)).fetchone()
            self.assertTrue(json.loads(persisted)["session"]["submitted"])
            self.assertEqual(lan.grade_wallet(db, "sample", 1)["points"], 10 * len(saved))

    def test_two_devices_cannot_merge_submissions_or_retry_a_closed_question(self):
        server, path, headers = self.student_server()
        day = date.today().isoformat()
        ids = ["2025-ihc-1-1", "2025-ihc-1-2"]
        bank = lan.question_assets()[1]
        def sync(rows):
            return self.post(server, "/api/progress", {"owner":"sample","rows":rows}, headers)

        def submit(qid):
            session = dict(title="整卷", ids=ids, mode="paper", key="paper-race", submitted=True,
                           day=day, at=day+"T00:00:00.000Z", drafts={qid:bank[qid][1]})
            return sync([dict(name="math-session:1:paper-race", stamp="1",
                              value=dict(grade=1, page="library", session=session))])
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(submit, ids)), [200, 200])
        with closing(lan.connect(path)) as db:
            rows = dict(db.execute("SELECT name,value FROM progress WHERE name NOT LIKE 'growth-%'"))
            self.assertEqual(len(rows), 2)
            winner, = json.loads(rows["math-session:1:paper-race"])["session"]["drafts"]
            self.assertIn("attempt:paper-race:"+winner, rows)
            self.assertEqual(lan.grade_wallet(db, "sample", 1)["points"], 10)

        def regular(number, answer):
            return dict(name=f"attempt:single-other:{winner}"+(f":try{number}" if number > 1 else ""),
                        stamp=str(1+number), value=dict(grade=1,day=day,id=winner,key="single-other",
                        input=answer,ok=True,tryNo=number,gain=10,stars=5))
        correct = bank[winner][1]
        self.assertEqual(sync([regular(3,"wrong"), regular(2,correct), regular(1,"wrong")]), 200)
        self.assertEqual(sync([regular(2,"wrong"),regular(3,correct)]), 200)
        with closing(lan.connect(path)) as db:
            wallet = lan.grade_wallet(db, "sample", 1)
            self.assertEqual((wallet["attempts"],wallet["correct"],wallet["points"]), (3,2,10))
