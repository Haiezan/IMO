import json
import sqlite3
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import ai_nodes
import ai_owner
import explanation
import model_usage


class Fake(BaseHTTPRequestHandler):
    def reply(self, data):
        raw = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        try:
            self.wfile.write(raw)
        except ConnectionError:
            pass

    def do_GET(self):
        if self.server.down:
            return self.send_error(503)
        self.reply({"models": [{"name": m} for m in self.server.models]})

    def do_POST(self):
        msg = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.seen.append(msg["model"])
        if self.server.down:
            return self.send_error(503)
        self.server.started.set()
        self.server.wait.wait(5)
        self.reply({"message": {"content": str(self.server.server_port)}})

    def log_message(self, *args):
        pass


class Routing(unittest.TestCase):
    def server(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), Fake)
        srv.down = False
        srv.models = [explanation.MODEL]
        srv.seen = []
        srv.wait = threading.Event()
        srv.started = threading.Event()
        srv.wait.set()
        thread = threading.Thread(target=srv.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.addCleanup(srv.wait.set)
        return srv

    def setUp(self):
        self.a, self.b = self.server(), self.server()
        self.pool = ai_nodes.Pool([dict(name="A",port=self.a.server_port),dict(name="B",port=self.b.server_port)])
        self.body = dict(model=explanation.MODEL, messages=[], stream=False)

    def test_loss_recovery_and_absent_model(self):
        self.pool.refresh(0)
        self.a.down = True
        for _ in range(2):
            self.pool.refresh(0)
        self.assertFalse(self.pool.nodes[0].online)
        self.pool.chat(self.body, 2)
        self.assertEqual(self.b.seen, [explanation.MODEL])
        self.a.down = False
        self.pool.refresh(0)
        self.assertFalse(self.pool.nodes[0].online)
        self.pool.refresh(0)
        self.pool.chat(self.body, 2)
        self.assertEqual(self.pool.status()["last"]["name"], "A")
        self.a.models = []
        self.pool.refresh(0)
        self.pool.chat(self.body, 2)
        self.assertEqual(self.pool.status()["last"]["name"], "B")
        self.b.models = []
        self.pool.refresh(0)
        with self.assertRaises(OSError):
            self.pool.chat(self.body, 2)

    def test_connection_lost_after_probe_and_call_history(self):
        self.pool.refresh()
        self.a.down = True
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('s');")
        db.executescript(model_usage.SCHEMA)
        with model_usage.account_scope(db, "s", "test"), model_usage.attempt("ollama", explanation.MODEL) as usage:
            self.pool.chat(self.body, 2)
            usage["status"] = "ok"
        self.assertEqual(db.execute("SELECT machine,status FROM model_calls JOIN model_machines ON call_id=id ORDER BY id").fetchall(),
                         [("A","failed"),("B","ok")])
        self.pool.chat(self.body, 2)
        self.assertEqual(len(self.a.seen), 1)
        self.assertEqual(len(self.b.seen), 2)

    def test_slow_machine_keeps_time_for_spare(self):
        self.pool.refresh()
        self.a.wait.clear()
        try:
            self.pool.chat(self.body, 1.2)
            self.assertEqual(self.pool.status()["last"]["name"], "B")
        finally:
            self.a.wait.set()

    def test_two_parallel_calls(self):
        self.a.wait.clear()
        first = []
        th = threading.Thread(target=lambda: first.append(self.pool.chat(self.body, 4)))
        th.start()
        try:
            self.assertTrue(self.a.started.wait(2))
            self.assertTrue(self.pool.status()["nodes"][0]["busy"])
            self.pool.chat(self.body, 2)
            self.assertEqual(self.pool.status()["last"]["name"], "B")
        finally:
            self.a.wait.set()
            th.join(3)
        self.assertEqual(len(first), 1)

    def test_student_hard_problem_never_uses_owner_subscription(self):
        self.b.models = [ai_nodes.LARGE]
        with patch.object(ai_nodes, "POOL", self.pool), patch.object(explanation,"codex_solution") as cli:
            code,result = explanation.explain({"id":"basic-test","text":"1+1"}, provider="codex")
            self.assertEqual((code,result["model"]), (200,ai_nodes.LARGE))
            cli.assert_not_called()
        self.assertEqual(self.b.seen,[ai_nodes.LARGE])

    def test_owner_accepts_only_catalog_ids(self):
        with patch.object(explanation,"codex_solution") as cli:
            for method,qid in [("exec","anything"),("lesson","not-in-bank"),("lesson",{"prompt":"x"})]:
                with self.assertRaises(ValueError):
                    ai_owner.dispatch(method,qid)
            cli.assert_not_called()

    def test_duplicate_port(self):
        with self.assertRaises(ValueError):
            ai_nodes.Pool([dict(name="A",port=11434),dict(name="B",port=11434)])


if __name__ == "__main__":
    unittest.main()
