import hashlib
import json
import secrets
import tempfile
import threading
import time
import unittest
from contextlib import closing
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


class HttpChecks(unittest.TestCase):
    def server(self, handler):
        class Quiet(handler):
            def log_message(self, format, *args):
                pass
        server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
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

    def test_lan_validates_whole_batch_and_keeps_first_submission(self):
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
        headers = {"Cookie":lan.COOKIE+"_student="+token}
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
            saved = [json.loads(r[0]) for r in db.execute("SELECT value FROM progress")]
            self.assertEqual(len(saved), 1)
            self.assertEqual((saved[0]["input"], saved[0]["ok"]), (lan.question_assets()[1][q][1], True))
