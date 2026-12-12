"""Draw & guess through the actual family HTTP handler and an isolated SQLite database."""
from contextlib import closing
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from unittest import TestCase
from unittest.mock import patch

import game_time
import lan
import magic_policy
from test_public_origin import QuietHandler


class StandalonePark(TestCase):
    def test_guess_imports_and_offline_game_without_studio_modules(self):
        # Check cold imports independently of the current test process's module cache.
        subprocess.run([sys.executable, "-B", "-c", """
import sys
for key in ("magic_api", "magic_policy", "magic_providers"):
    sys.modules[key] = None
import guess_api, guess_rooms, guess_bots
rooms = guess_rooms.Rooms()
room = rooms.act("user", "画友", dict(action="create", bots=1))
assert len(room["players"]) == 2
assert guess_bots.rank(guess_bots.draw("汽车"))[0] == "汽车"
"""], cwd=Path(__file__).resolve().parent, check=True, timeout=45)


class GuessAPI(TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, MATHATLAS_GUESS="1", MATHATLAS_MAGIC="1",
                                     MATHATLAS_GUESS_VISION="1"))
        self.path = Path(self.enterContext(tempfile.TemporaryDirectory())) / "family.sqlite3"
        lan.provision_admin(self.path, "test-guess-pass")
        self.db = self.enterContext(closing(lan.connect(self.path)))
        self.server = self.enterContext(lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler))
        self.server.database = self.path
        self.host = f"127.0.0.1:{self.server.server_port}"
        self.server.hosts = {self.host}
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": .01})
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)
        self.cookies = {}
        self.a, self.b = self.student("甲同学"), self.student("乙同学")
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO park_settings VALUES(1,1)")

    def student(self, name):
        uid = lan.insert_student(self.db, name, "test-guess-pass", 3)
        headers, _ = self.request(None, dict(name=name, password="test-guess-pass"), path="/api/login")
        self.cookies[uid] = headers["Set-Cookie"].split(";", 1)[0]
        return uid

    def request(self, user, payload, status=200, path="/api/guess"):
        headers = {"Content-Type": "application/json", "Origin": "http://"+self.host}
        if user:
            headers["Cookie"] = self.cookies[user]
        with closing(HTTPConnection(self.host, timeout=20)) as conn:
            conn.request("POST", path, json.dumps(payload), headers)
            reply = conn.getresponse()
            raw = reply.read()
            self.assertEqual(reply.status, status, raw[:200])
            self.assertEqual(reply.headers["Cache-Control"], "no-store")
            return reply.headers, json.loads(raw)

    def act(self, user, action, status=200, **data):
        return self.request(user, {"owner": user, "grade": 3, "client": "tab", "action": action, **data},
                            status=status)[1]

    def test_gates_and_public_status(self):
        status = dict(op="status", owner=self.a, grade=3)
        self.assertTrue(self.request(self.a, status, path="/api/game")[1]["drawGuess"])
        with patch.dict(os.environ, MATHATLAS_GUESS=""):
            self.assertNotIn("drawGuess", self.request(self.a, status, path="/api/game")[1])
            self.act(self.a, "create", 404)
        self.act(None, "state", 401)
        self.act(self.b, "state", 403, owner=self.a)
        self.act(self.a, "create", 403, grade=4)
        self.act(self.a, "create", 413, extra="x"*8200)
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=0")
        self.act(self.a, "create", 403)

    def test_private_ink_time_and_revocation(self):
        points = lan.account_snapshot(self.db, self.a)["points"]
        room = self.act(self.a, "create", words=True)
        self.assertIn("小猫", room["words"])
        code = room["code"]
        self.assertFalse(self.act(self.b, "state", code=code)["code"])
        self.act(self.b, "join", code=code)
        draw = self.act(self.a, "start", code=code)
        self.assertTrue(draw["answer"])
        self.assertEqual(game_time.clock_source(self.db, self.a, "tab"), (3, "draw_guess"))
        ink = dict(color="#283651", size=8, points=[[400,400],[500,400]])
        turn = dict(match=draw["match"], turn=draw["turn"], code=code)
        self.act(self.a, "stroke", stroke=ink, **turn)
        seen = self.act(self.b, "state")
        self.assertEqual(seen["strokes"], [ink])
        self.assertEqual(seen["answer"], "")
        self.assertNotIn(self.a, json.dumps(seen))
        self.assertNotIn("甲同学", json.dumps(seen, ensure_ascii=False))
        self.act(self.b, "guess", 422, word="不属于词库的信息", **turn)
        reveal = self.act(self.b, "guess", word=draw["answer"], **turn)
        self.assertEqual(reveal["phase"], "reveal")
        self.assertEqual([p["score"] for p in reveal["players"]], [5,10])
        self.assertEqual(lan.account_snapshot(self.db, self.a)["points"], points)
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO park_limits VALUES(?,0)", (self.a,))
        self.act(self.a, "state", 403)
        self.assertFalse(self.db.execute("SELECT 1 FROM park_presence WHERE owner=?", (self.a,)).fetchone())
        self.assertEqual(self.act(self.b, "state")["phase"], "done")

    def test_vision_requires_all_three_switches_and_drawing_permission(self):
        actor = self.db.execute("SELECT owner FROM administrators").fetchone()[0]
        magic_policy.assign(self.db, "admin", "甲同学", magic_policy.SCOPES)
        config = dict(points=1, xp=1, daily=1, monthly=2, beautify=False, rewards=False)
        self.assertFalse(self.act(self.a, "state", vision=True)["visionAvailable"])
        magic_policy.configure(self.db, actor, self.a, dict(config, revision=0, drawing=True, vision=True))
        room = self.act(self.a, "create", bots=1)
        code = room["code"]
        self.assertFalse(self.act(self.a, "start", code=code)["vision"])
        self.assertTrue(self.act(self.a, "state", vision=True)["vision"])
        with patch.dict(os.environ, MATHATLAS_GUESS_VISION=""):
            self.assertFalse(self.act(self.a, "state", vision=True)["vision"])
        magic_policy.configure(self.db, actor, self.a, dict(config, revision=1, drawing=False, vision=False))
        self.act(self.a, "state", 403)
        with patch.dict(os.environ, MATHATLAS_MAGIC=""):
            self.assertFalse(self.act(self.a, "state")["code"])
