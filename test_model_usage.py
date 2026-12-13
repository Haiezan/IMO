import hashlib
import io
import json
import tempfile
import threading
import unittest
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import explanation
import lan
import model_usage
import review_cards


class UsageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "usage.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            for account in ("student", "admin"):
                self.db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",
                                (account, account, b"", b""))
                token = hashlib.sha256(account.encode()).hexdigest()
                self.db.execute("INSERT INTO sessions VALUES(?,?,?)", (token, account, 4000000000))
            self.db.execute("INSERT INTO administrators VALUES('admin')")

    def test_fallback_and_replay(self):
        def codex(args, **kwargs):
            Path(args[args.index("-o")+1]).write_text("answer", encoding="utf8")
            from subprocess import CompletedProcess
            return CompletedProcess(args, 0, stdout=b'{"type":"turn.completed","usage":{"input_tokens":20,"output_tokens":6,"cached_input_tokens":7}}')

        data = dict(action="generate", id="basic-test", text="1+1?", request="abcdefghijklmnop")
        with model_usage.account_scope(self.db, "student", "card"), patch.object(explanation.LOCAL, "open",
                return_value=io.BytesIO(b'{"done_reason":"length","prompt_eval_count":10,"eval_count":5}')),                 patch.object(explanation.shutil, "which", return_value="codex"), patch.object(explanation.subprocess, "run", side_effect=codex):
            for _ in range(2):
                self.assertEqual(review_cards.handle(self.db, "student", data)[0], 200)
        result = model_usage.overview(self.db, 7)
        total = result["total"]
        self.assertEqual([total[k] for k in ("calls","truncated","failed","input","output","cached","cachedKnown")],
                         [2,1,0,30,11,7,1])
        self.assertEqual([a["calls"] for a in result["accounts"]], [2,0])
        self.assertEqual(len(result["models"]), 2)
        self.assertEqual(len(result["recent"]), 2)

    def test_admin_routes(self):
        with ThreadingHTTPServer(("127.0.0.1", 0), lan.Handler) as server:
            server.database = self.path
            server.hosts = {f"127.0.0.1:{server.server_port}"}
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                for endpoint in ("model-usage", "subscription", "ai-nodes"):
                    url = f"http://127.0.0.1:{server.server_port}/api/admin/{endpoint}"
                    for who, expected in (("",401),("student",403)):
                        with self.assertRaises(HTTPError) as error:
                            urlopen(Request(url, headers={"Cookie":f"{lan.COOKIE}={who}"}))
                        self.assertEqual(error.exception.code, expected)
                        error.exception.close()
                    with patch.object(model_usage, "subscription_limits", return_value=[]), closing(urlopen(
                            Request(url, headers={"Cookie":f"{lan.COOKIE}=admin"}))) as response:
                        self.assertIn({"model-usage":"total","subscription":"windows","ai-nodes":"nodes"}[endpoint], json.load(response))
                url = f"http://127.0.0.1:{server.server_port}/api/admin/ai-lesson"
                for who, expected in (("",401),("student",403),("admin",400)):
                    with self.assertRaises(HTTPError) as error:
                        urlopen(Request(url, data=b'{"id":"not-a-real-id"}', headers={
                            "Origin":f"http://127.0.0.1:{server.server_port}",
                            "Content-Type":"application/json", "Cookie":f"{lan.COOKIE}={who}"}))
                    self.assertEqual(error.exception.code, expected)
                    error.exception.close()
            finally:
                server.shutdown()
                thread.join()
