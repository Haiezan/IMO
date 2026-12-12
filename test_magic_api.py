"""Exercise the family painting routes over loopback, without models or real accounts."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import datetime
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import tempfile
import threading
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import urlencode

import game_time
import lan
import magic_policy
from test_magic_works import painting
from test_public_origin import QuietHandler


class MagicAPI(TestCase):
    password = "test-paintbrush-password"

    @classmethod
    def setUpClass(cls):
        directory = tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.seed = Path(directory.name) / "before.sqlite3"
        with patch.dict(os.environ, MATHATLAS_MAGIC=""):
            lan.provision_admin(cls.seed, cls.password)
        with closing(lan.connect(cls.seed)) as db, db:
            cls.a = lan.insert_student(db, "画画", cls.password, 3)
            cls.b = lan.insert_student(db, "读书", cls.password, 4)
            db.execute("INSERT INTO progress VALUES(?, 'target:3', 'existing', '4')", (cls.a,))

    def setUp(self):
        self.enterContext(patch.dict(os.environ, MATHATLAS_MAGIC="", MATHATLAS_MAGIC_SD_MODEL="",
                                     MATHATLAS_MAGIC_LIFE=""))
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(directory) / "family.sqlite3"
        self.db = self.enterContext(closing(lan.connect(self.path)))
        with closing(lan.connect(self.seed)) as source:
            source.backup(self.db)
        self.server = lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler)
        self.server.daemon_threads = False
        self.server.database = self.path
        self.host = f"127.0.0.1:{self.server.server_port}"
        self.server.hosts = {self.host}
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01})
        self.addCleanup(self.server.server_close)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)
        self.cookies = {}
        self.login(self.a, "画画")
        self.login("admin", "admin")
        self.post("admin", "/api/admin/entertainment", enabled=True)

    def enable(self, mode="1"):
        os.environ["MATHATLAS_MAGIC"] = mode
        lan.initialize(self.path)

    def request(self, actor, path, data=None, status=200, headers=None):
        defaults = {"Origin": "http://" + self.host, "Content-Type": "application/json"}
        if actor:
            defaults["Cookie"] = self.cookies[actor]
        body = json.dumps(data).encode() if data is not None else None
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=10)) as client:
            client.request("POST" if body else "GET", path, body, {**defaults, **(headers or {})})
            reply = client.getresponse()
            raw = reply.read()
            self.assertEqual(reply.status, status, (path, raw[:250]))
            self.assertEqual(reply.headers["Cache-Control"], "no-store")
            if reply.headers.get_content_type() == "application/json":
                return reply.headers, json.loads(raw)
            return reply.headers, raw

    def login(self, actor, name):
        path = "/api/admin/login" if actor == "admin" else "/api/login"
        headers, _ = self.request(None, path, dict(name=name, password=self.password))
        self.cookies[actor] = headers["Set-Cookie"].split(";", 1)[0]

    def route(self, actor, path, data):
        if path.startswith("/"):
            return path
        if actor == "admin":
            return "/api/admin/magic/" + path
        data.setdefault("owner", actor)
        return "/api/magic/" + path

    def get(self, actor, path, status=200, **data):
        url = self.route(actor, path, data)
        if data:
            url += "?" + urlencode(data)
        return self.request(actor, url, status=status)[1]

    def post(self, actor, path, status=200, **data):
        url = self.route(actor, path, data)
        return self.request(actor, url, data, status)[1]

    def grant(self, *scopes):
        magic_policy.assign(self.db, "admin", "画画", scopes)

    def settings(self, **updates):
        current = self.get("admin", "settings", owner=self.a)["policy"]
        return self.post("admin", "settings", owner=self.a, **{**current, **updates})

    def open_board(self, status=200):
        result = self.post(self.a, "session", status, action="open", client="tablet")
        if status == 200:
            return dict(client="tablet", generation=result["generation"])

    def drawing(self, receipt="save1", **updates):
        base = dict(action="save", request=receipt, mode="free", title="小桥", document=painting())
        return {**base, **updates}

    def test_legacy_family_opt_in_and_idempotent_migration(self):
        def park():
            return self.post(self.a, "/api/game", owner=self.a, grade=3, op="status")

        self.assertFalse(self.db.execute("SELECT 1 FROM sqlite_master WHERE name GLOB 'magic_*'").fetchall())
        self.get(self.a, "summary", 404)
        self.get(self.a, "notice", 404)
        self.get("admin", "students", 404)
        self.open_board(404)
        self.assertNotIn("magicPaintbrush", park())
        self.assertNotIn(b"data-magic=", self.get(self.a, "/"))
        self.enable()
        self.grant("manage")
        self.enable()
        self.assertEqual(park()["magicPaintbrush"], "1")
        for actor, url in ((self.a, "/"), ("admin", "/admin")):
            self.assertIn(b'data-magic="1"', self.get(actor, url))
        self.assertEqual(self.get("admin", "students")["students"][0]["id"], self.a)
        policy = self.get(self.a, "summary")["policy"]
        self.assertEqual(self.get(self.a, "notice"), {"unread": 0})
        self.get(self.a, "notice", 403, owner=self.b)
        self.assertTrue(policy["drawing"])
        self.assertFalse(any(policy[key] for key in ("vision", "beautify", "rewards")))
        self.assertEqual(self.db.execute("SELECT stamp,value FROM progress WHERE owner=?", (self.a,)).fetchall(),
                         [("existing", "4")])
        self.assertFalse(self.db.execute("PRAGMA foreign_key_check").fetchall())

    def test_life_is_opt_in_and_archive_can_erase_just_the_character(self):
        self.enable()
        self.assertNotIn("life", self.get(self.a, "summary"))
        self.get(self.a, "life", 404)
        self.assertIsNone(self.db.execute(
            "SELECT 1 FROM sqlite_master WHERE name='magic_life_cards'").fetchone())
        os.environ["MATHATLAS_MAGIC_LIFE"] = "1"
        self.enable()
        self.assertTrue(self.get(self.a, "summary")["life"])
        lease = self.open_board()
        w = self.post(self.a, "works", **self.drawing(**lease))["work"]
        ref = dict(work=w["id"], version=w["version"])
        save = dict(action="save", revision=0, name="小桥", personality="curious", actionName="jump",
                    scene="forest", speed=1.5, loop=True, cutout=True, **ref, **lease)
        card = self.post(self.a, "life", **save)["card"]
        self.assertEqual(self.get(self.a, "life", action="detail", **ref), {"card":card})
        self.login(self.b, "读书")
        self.assertEqual(self.get(self.b, "life"), {"items":[]})
        self.get(self.b, "life", 403, owner=self.a)
        self.post(self.b, "life", 403, owner=self.a, **save)
        self.get("admin", "life", 404, owner=self.a)
        self.assertEqual(self.get(self.a, "tasks")["usage"]["usedToday"], 0)
        self.enable("archive")
        self.post(self.a, "life", 403, **save)
        self.assertEqual(self.get(self.a, "life"), {"items":[card]})
        self.post(self.a, "life", action="delete", revision=card["revision"], **ref)
        self.assertEqual(self.get(self.a, "life"), {"items":[]})
        self.assertTrue(self.get(self.a, "asset", id=w["id"]).startswith(b"\x89PNG"))

    def test_account_and_request_boundaries(self):
        self.enable()
        self.login(self.b, "读书")
        self.request(None, "/api/magic/summary", status=401)
        self.get(self.a, "/api/admin/magic/students", 401)
        self.get("admin", "/api/magic/summary", 401, owner=self.a)
        self.request(self.a, "/api/magic/session", {}, 403, {"Origin": "https://different.example"})
        self.request(self.a, "/api/magic/session", {}, 415, {"Content-Type": "text/plain"})
        self.request(self.a, "/api/magic/session", {"tooLarge": "x" * 16384}, 413)
        self.get(self.b, "recovery", 403, owner=self.a)
        key = self.get(self.a, "recovery")["key"]
        self.assertEqual(key, self.get(self.a, "recovery")["key"])
        self.assertNotEqual(key, self.get(self.b, "recovery")["key"])
        data = self.drawing(**self.open_board())
        work = self.post(self.a, "works", **data)["work"]
        self.post(self.b, "works", 403, owner=self.a, **data)
        self.post(self.b, "works", 409, **data)
        self.get(self.b, "asset", 404, id=work["id"])
        self.get(self.b, "works", 404, action="version", id=work["id"])
        self.assertEqual(self.get(self.b, "works")["total"], 0)
        self.post(self.a, "/api/logout")
        self.get(self.a, "recovery", 401)

    def test_guardian_scopes_and_immediate_revocation(self):
        self.enable()
        work = self.post(self.a, "works", **self.drawing(**self.open_board()))["work"]
        params = dict(owner=self.a, id=work["id"])
        self.assertEqual(self.get("admin", "students")["students"], [])
        self.get("admin", "settings", 403, owner=self.a)
        self.grant("manage")
        self.get("admin", "settings", 403, owner=self.b)
        old = self.get("admin", "settings", owner=self.a)["policy"]
        self.post("admin", "settings", 400, owner=self.a, **{**old, "beautify": True})
        self.settings(vision=True, beautify=True, rewards=True)
        self.post("admin", "settings", 409, owner=self.a, **old)
        self.get("admin", "review", 403, owner=self.a)
        self.get("admin", "works", 403, owner=self.a, action="list")
        self.get("admin", "asset", 403, **params, kind="thumb")
        self.grant("view", "manage")
        self.assertEqual(self.get("admin", "works", owner=self.a, action="list")["total"], 1)
        self.get("admin", "works", 403, **params, action="version")
        self.assertTrue(self.get("admin", "asset", **params, kind="thumb").startswith(b"\x89PNG"))
        self.get("admin", "asset", 403, **params)
        self.grant("manage", "download")
        self.get("admin", "asset", 403, **params)
        self.grant("manage", "view", "download", "review")
        self.assertEqual(self.get("admin", "review", owner=self.a)["items"], [])
        self.assertEqual(self.get("admin", "asset", **params), self.get(self.a, "asset", **params))
        self.assertTrue(self.get("admin", "asset", **params, kind="bundle").startswith(b"PK"))
        self.grant()
        self.assertEqual(self.get("admin", "students")["students"], [])
        for endpoint in ("review", "asset", "settings", "works"):
            self.get("admin", endpoint, 403, **params)
        policy = self.get(self.a, "summary")["policy"]
        self.assertFalse(any(policy[key] for key in ("vision", "beautify", "rewards")))

    def test_park_time_and_one_last_save(self):
        self.enable()
        self.post("admin", "/api/admin/entertainment", enabled=False)
        self.open_board(403)
        self.post("admin", "/api/admin/entertainment", enabled=True)
        self.post("admin", "/api/admin/game-time", id=self.a, minutes=1)
        # No sleeps. Advance the two clocks across four valid heartbeats.
        now = datetime.datetime(2026, 12, 12, 12, tzinfo=game_time.ZONE).timestamp()
        with patch.object(game_time, "time") as park, patch.object(magic_policy, "time") as board:
            park.time.return_value = board.time.return_value = now
            old = self.open_board()
            lease = self.open_board()
            self.post(self.a, "session", 409, action="stop", **old)
            for seconds in (15, 30, 45, 59):
                park.time.return_value = board.time.return_value = now + seconds
                clock = self.post(self.a, "session", action="pulse", **lease)["clock"]
                self.assertEqual(clock["remainingSeconds"], 60 - seconds)
            park.time.return_value = board.time.return_value = now + 60
            self.post(self.a, "session", 403, action="pulse", **lease)
            self.open_board(403)
            last = self.drawing(**lease)
            done = self.post(self.a, "works", **last)
            self.assertEqual(done, self.post(self.a, "works", **last))
            self.post(self.a, "works", 409, **self.drawing("after", **lease))
            self.post(self.a, "session", action="stop", **lease)
            self.assertEqual(game_time.status(self.db, self.a)["usedSeconds"], 60)
            self.assertFalse(self.db.execute("SELECT * FROM park_presence WHERE owner=?", (self.a,)).fetchall())

    def test_parent_pause_protects_draft_and_existing_download(self):
        self.enable()
        self.grant("manage")
        self.settings(vision=True, rewards=True)
        lease = self.open_board()
        self.settings(drawing=False)
        self.open_board(403)
        self.post(self.a, "session", 403, action="pulse", **lease)
        saved = self.post(self.a, "works", **self.drawing(**lease))
        self.assertEqual(saved["reward"].get("points", 0), 0)
        self.post(self.a, "works", 409, **self.drawing("again", **lease))
        work = saved["work"]
        self.post(self.a, "works", 403, action="copy", request="copy", id=work["id"], revision=work["revision"])
        self.assertTrue(self.get(self.a, "asset", id=work["id"]).startswith(b"\x89PNG"))
        self.settings(drawing=True)
        self.assertNotEqual(lease, self.open_board())

    def test_original_claim_replay_and_wallet(self):
        self.enable()
        self.grant("manage")
        self.settings(rewards=True, points=4, xp=3)
        lease = self.open_board()
        for data in (self.drawing("draft", draft=True), self.drawing("paper", document=painting(layer_kind="import"))):
            saved = self.post(self.a, "works", **lease, **data)
            self.assertFalse(saved["reward"])
            self.assertEqual(saved["growth"]["stamps"], 0)
        data = self.drawing(**lease)
        with ThreadPoolExecutor(2) as pool:
            first, replay = pool.map(lambda _: self.post(self.a, "works", **data), range(2))
        self.assertEqual(first, replay)
        self.assertEqual(first["reward"], dict(stamps=1, points=4, xp=3))
        self.assertIn("第一笔", first["growth"]["badges"])
        self.post(self.a, "works", 409, **{**data, "title": "大桥"})
        self.assertFalse(self.post(self.a, "works", **self.drawing("same", **lease))["reward"])
        work = first["work"]
        changed = self.drawing("change", **lease, document=painting(60), id=work["id"], revision=work["revision"])
        revised = self.post(self.a, "works", **changed)
        self.assertEqual(revised["reward"], dict(stamps=1, points=0, xp=0))
        self.assertEqual(revised["growth"]["level"], 2)
        self.assertEqual(self.db.execute("""SELECT l.points,l.xp FROM magic_claims c JOIN family_ledger l
            ON c.ledger=l.id AND c.owner=l.owner WHERE l.owner=?""", (self.a,)).fetchall(), [(4, 3)])
        self.assertEqual(lan.account_snapshot(self.db, self.a)["points"], 4)

    def test_pending_task_and_archive_retains_private_access(self):
        self.enable()
        self.grant("manage")
        lease = self.open_board()
        args = self.drawing(**lease)
        work = self.post(self.a, "works", **args)["work"]
        intent = dict(action="submit", kind="beautify", request="try", style="book", strength="creative",
                      work=work["id"], version=work["version"])
        self.post(self.a, "tasks", 403, **lease, **intent)
        self.settings(vision=True, beautify=True)
        self.post(self.a, "tasks", 409, **intent)
        first = self.post(self.a, "tasks", **lease, **intent)
        self.assertEqual(first, self.post(self.a, "tasks", **lease, **intent))
        self.assertEqual(first["usage"]["reservedToday"], 1)
        task = first["task"]["id"]
        self.login(self.b, "读书")
        self.get(self.b, "tasks", 404, action="detail", id=task)
        self.post(self.b, "tasks", 404, action="cancel", id=task)
        self.enable("archive")
        self.assertTrue(self.get(self.a, "summary")["archive"])
        self.assertIn(b'data-magic="archive"', self.get(self.a, "/"))
        self.open_board(403)
        self.post(self.a, "works", 403, **args)
        self.post(self.a, "tasks", 403, **lease, **intent)
        self.post("admin", "settings", 403, owner=self.a)
        self.assertEqual(self.get(self.a, "works")["total"], 1)
        self.assertTrue(self.get(self.a, "asset", id=work["id"]).startswith(b"\x89PNG"))
        cancelled = self.post(self.a, "tasks", action="cancel", id=task)
        self.assertEqual(cancelled["usage"]["reservedToday"], 0)
        self.assertEqual(cancelled["task"]["state"], "Cancelled")
        self.post(self.a, "works", action="delete", request="remove", id=work["id"], revision=work["revision"])
        self.get(self.a, "asset", 404, id=work["id"])
        self.assertEqual(self.get(self.a, "works")["total"], 0)
        self.assertFalse(self.db.execute("PRAGMA foreign_key_check").fetchall())
