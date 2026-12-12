import argparse
import json
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.client import HTTPConnection
from importlib.util import find_spec
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import lan
from student_setup import provision_student


class QuietHandler(lan.Handler):
    def setup(self):
        super().setup()
        if getattr(self.server, "test_peer", None):
            self.client_address = (self.server.test_peer, self.client_address[1])

    def log_message(self, *args):
        pass


class PublicOriginTests(unittest.TestCase):
    origin = "https://learn.example.org"
    user = {"name": "student", "password": "test-password", "grade": 3}

    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.database = Path(temporary.name) / "family.sqlite3"
        lan.initialize(self.database)
        self.server = lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler)
        # server_close() must join the last request before removing the temporary SQLite file.
        self.server.daemon_threads = False
        self.server.database = self.database
        self.server.public_origin = self.origin
        self.local_host = f"127.0.0.1:{self.server.server_port}"
        self.server.hosts = {self.local_host}
        thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01})
        self.addCleanup(self.server.server_close)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, *, data=None, override=None, extra=()):
        headers = {"Host": "learn.example.org", "X-Forwarded-Proto": "https", "X-Forwarded-For": "192.0.2.8"}
        if method == "POST":
            headers["Origin"] = self.origin
        payload = b""
        if data is not None:
            binary = isinstance(data, bytes)
            payload = data if binary else json.dumps(data).encode()
            headers.update({"Content-Type": "application/octet-stream" if binary else "application/json",
                            "Content-Length": str(len(payload))})
        headers.update(override or {})
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)) as client:
            client.putrequest(method, path, skip_host=True)
            for name, value in [*headers.items(), *extra]:
                if value is not None:
                    client.putheader(name, value)
            client.endheaders(payload)
            response = client.getresponse()
            return response.status, response.headers, response.read()

    def test_invalid_public_bind_rejected_before_creating_database(self):
        unused = self.database.with_name("must-not-exist.sqlite3")
        result = subprocess.run([sys.executable, lan.__file__, "--public-origin", self.origin,
                                 "--bind", "0.0.0.0", "--database", str(unused)], capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 2)
        self.assertFalse(unused.exists())

    def test_origin_configuration(self):
        for supplied in (self.origin, "https://Learn.Example.Org:443/"):
            self.assertEqual(lan.public_https_origin(supplied), self.origin)
        self.assertEqual(lan.public_https_origin("https://[::1]:9443/"), "https://[::1]:9443")
        for invalid in ("http://example.org", "https://u@example.org", "https://example.org/path",
                        "https://example.org?x=1", "https://example.org/#", "https://example.org:65536",
                        "https://example.org:0", "https://example..org"):
            with self.subTest(invalid=invalid), self.assertRaises(argparse.ArgumentTypeError):
                lan.public_https_origin(invalid)

    def test_read_requests_validate_proxy_and_authority(self):
        self.assertEqual(self.request("GET", "/api/progress")[0], 401)
        self.assertEqual(self.request("GET", "/api/progress", override={"Host": "learn.example.org:443"})[0], 401)
        for headers in ({"Host": self.local_host}, {"X-Forwarded-Proto": "http"},
                        {"X-Forwarded-Proto": None}, {"X-Forwarded-For": None},
                        {"X-Forwarded-For": "192.0.2.7, 192.0.2.8"}, {"X-Forwarded-For": "unknown"}):
            for method, path in (("GET", "/api/progress"), ("HEAD", "/atlas-tokens.css")):
                with self.subTest(headers=headers, method=method):
                    self.assertEqual(self.request(method, path, override=headers)[0], 403)
        for duplicate in (("Host", "learn.example.org"), ("X-Forwarded-Proto", "https"),
                          ("X-Forwarded-For", "192.0.2.9")):
            with self.subTest(duplicate=duplicate):
                self.assertEqual(self.request("GET", "/", extra=[duplicate])[0], 403)
        self.server.test_peer = "192.0.2.150"
        self.assertEqual(self.request("GET", "/")[0], 403)

    def test_nondefault_public_port_required_in_authority_and_origin(self):
        self.server.public_origin = self.origin + ":9443"
        self.server.allow_registration = True
        authority = {"Host": "learn.example.org:9443"}
        self.assertEqual(self.request("GET", "/")[0], 403)
        self.assertEqual(self.request("POST", "/api/register", data=self.user, override=authority)[0], 403)
        authority["Origin"] = self.server.public_origin
        self.assertEqual(self.request("POST", "/api/register", data=self.user, override=authority)[0], 200)

    def test_same_origin_required_and_default_registration_closed(self):
        self.assertIn(b'data-registration="closed"', self.request("GET", "/")[2])
        self.assertEqual(self.request("POST", "/api/register", data=self.user)[0], 403)
        self.server.allow_registration = True
        self.assertIn(b'data-registration="open"', self.request("GET", "/")[2])
        for origin in ("https://other.example.org", "http://learn.example.org", None):
            with self.subTest(origin=origin):
                self.assertEqual(self.request("POST", "/api/register", data=self.user, override={"Origin": origin})[0], 403)
        self.assertEqual(self.request("POST", "/api/register", data=self.user, extra=[("Origin", self.origin)])[0], 403)
        status, headers, _ = self.request("POST", "/api/register", data=self.user)
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"]
        self.assertTrue(cookie.startswith("__Host-atlas_family_student="))
        for attr in ("HttpOnly", "SameSite=Strict", "Secure", "Path=/"):
            self.assertIn(attr, cookie.split("; "))
        current = cookie.split(";")[0]
        self.assertEqual(self.request("GET", "/api/progress", override={"Cookie": current})[0], 200)
        self.assertEqual(self.request("GET", "/api/admin/accounts", override={"Cookie": current})[0], 401)
        self.assertEqual(self.request("POST", "/api/logout", data={}, override={"Cookie": current})[0], 200)
        self.assertEqual(self.request("GET", "/api/progress", override={"Cookie": current})[0], 401)

    def test_limiter_tracks_the_proxys_single_client_address(self):
        with closing(lan.connect(self.database)) as db, db:
            db.execute("INSERT INTO failures VALUES(?,?,?)", ("192.0.2.8", int(time.time()), 12))
        self.assertEqual(self.request("POST", "/api/login", data=self.user)[0], 429)
        self.assertEqual(self.request("POST", "/api/login", data=self.user, override={"X-Forwarded-For": "2001:db8::1"})[0], 401)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(dict(db.execute("SELECT ip,n FROM failures")), {"192.0.2.8": 12, "2001:db8::1": 1})

    def test_host_provisioned_student_can_login_with_public_registration_closed(self):
        name = provision_student(self.database, "  student  ", self.user["password"], 3)
        self.assertEqual(name, "student")
        self.assertEqual(self.request("POST", "/api/register", data=self.user)[0], 403)
        with self.assertRaisesRegex(ValueError, "已有账号"):
            provision_student(self.database, name, "different-password", 6)
        admin = lan.provision_admin(self.database, "parent-password")
        with self.assertRaisesRegex(ValueError, "已有账号"):
            provision_student(self.database, admin, "different-password", 5)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 0)
        self.assertEqual(self.request("POST", "/api/admin/login", data={"name": admin, "password":"parent-password"})[0], 200)
        status, headers, _ = self.request("POST", "/api/login", data=self.user)
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"].split(";")[0]
        status, _, body = self.request("GET", "/api/progress", override={"Cookie":cookie})
        self.assertEqual((status, json.loads(body)["grade"]), (200, 3))
        self.assertEqual(self.request("GET", "/api/admin/accounts", override={"Cookie":cookie})[0], 401)

    def test_host_provisioning_rejects_invalid_credentials_and_grade(self):
        for name, password, grade in (("   ", "test-password", 3), ("student", "short", 2),
                                      ("student", "test-password", 9), ("student", "test-password", True)):
            with self.subTest(name=name, grade=grade), self.assertRaises(ValueError):
                provision_student(self.database, name, password, grade)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM users").fetchone()[0], 0)

    def admin_login(self):
        name = lan.provision_admin(self.database, "parent-password")
        status, headers, _ = self.request("POST", "/api/admin/login",
                                          data={"name": name, "password": "parent-password"})
        self.assertEqual(status, 200)
        return name, {"Cookie": headers["Set-Cookie"].split(";")[0]}

    def test_admin_creates_student_without_opening_public_registration(self):
        admin, session = self.admin_login()
        path = "/api/admin/accounts"
        status, headers, body = self.request("POST", path, override=session,
                                             data={**self.user, "name": "  student  "})
        self.assertEqual(status, 201)
        self.assertNotIn("Set-Cookie", headers)
        created = json.loads(body)
        self.assertEqual(created, {"id": created["id"], "name": "student", "grade": 3})
        for name in ("student", admin):
            duplicate = {"name": name, "password": "other-password", "grade": 8}
            self.assertEqual(self.request("POST", path, data=duplicate, override=session)[0], 409)
        self.assertIn(b'data-registration="closed"', self.request("GET", "/")[2])
        self.assertEqual(self.request("POST", "/api/register", data=self.user)[0], 403)
        status, _, body = self.request("GET", "/api/admin/console/accounts?role=student", override=session)
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in json.loads(body)["items"]], [created["id"]])
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0], 1)
            audits = db.execute("SELECT u.name,a.action,a.target,a.detail FROM admin_audit a "
                                "JOIN users u ON u.id=a.actor").fetchall()
            self.assertEqual([row[:3] for row in audits], [(admin, "新增学生", created["id"])])
            self.assertNotIn(self.user["password"], audits[0][3])
        status, headers, _ = self.request("POST", "/api/login", data=self.user)
        self.assertEqual(status, 200)
        student = {"Cookie": headers["Set-Cookie"].split(";")[0]}
        status, _, body = self.request("GET", "/api/progress", override=student)
        self.assertEqual((status, json.loads(body)["grade"]), (200, 3))
        self.assertEqual(self.request("POST", path, data=self.user, override=student)[0], 401)
        legacy = {"Cookie": student["Cookie"].replace("_student=", "=", 1)}
        self.assertEqual(self.request("POST", path, data=self.user, override=legacy)[0], 403)

    def test_admin_student_creation_rejects_unauthorized_or_invalid_requests(self):
        _, session = self.admin_login()
        path = "/api/admin/accounts"
        self.assertEqual(self.request("POST", path, data=self.user)[0], 401)
        foreign = {**session, "Origin": "https://other.example.org"}
        self.assertEqual(self.request("POST", path, data=self.user, override=foreign)[0], 403)
        for invalid in ({"name": " "}, {"name": "a" * 49}, {"password": "short"},
                        {"password": "a" * 129}, {"grade": True}, {"grade": 0}, {"grade": 9}):
            with self.subTest(invalid=invalid):
                status, _, _ = self.request("POST", path, data={**self.user, **invalid}, override=session)
                self.assertEqual(status, 400)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM users").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM admin_audit").fetchone()[0], 0)

    def test_parent_batch_planning_over_public_origin(self):
        import family_planner
        _, parent = self.admin_login()
        path = "/api/admin/family"
        for name in ("first", "second"):
            status, _, _ = self.request("POST", "/api/admin/accounts", override=parent,
                                        data={**self.user, "name": name})
            self.assertEqual(status, 201)
        self.assertEqual(self.request("GET", path+"?batch=1")[0], 401)
        status, _, body = self.request("GET", path+"?batch=1", override=parent)
        self.assertEqual(status, 200)
        owners = [child["id"] for child in json.loads(body)["children"]]
        self.assertEqual(len(owners), 2)
        suggest = dict(action="suggestBatch", owners=owners, count=2, prompt="阅读、整理书桌")
        with family_planner._available:
            status, _, body = self.request("POST", path, override=parent, data=suggest)
        self.assertEqual(status, 200)
        assign = dict(action="createBatch", owners=owners, tasks=json.loads(body)["drafts"],
                      requestId="public-family-batch")
        self.assertEqual(self.request("POST", path, override=parent, data=assign)[0], 200)
        status, headers, _ = self.request("POST", "/api/login", data={**self.user, "name":"first"})
        self.assertEqual(status, 200)
        student = {"Cookie": headers["Set-Cookie"].split(";")[0]}
        self.assertEqual(self.request("GET", "/api/family?batch=1", override=student)[0], 403)
        for payload in (suggest, assign):
            self.assertEqual(self.request("POST", "/api/family", override=student, data=payload)[0], 403)
        status, _, body = self.request("GET", "/api/family", override=student)
        self.assertEqual((status, len(json.loads(body)["tasks"])), (200, 2))

    def family_student(self, parent, name, grade=3):
        data = dict(self.user, name=name, grade=grade)
        status, _, body = self.request("POST", "/api/admin/accounts", override=parent, data=data)
        self.assertEqual(status, 201)
        status, headers, _ = self.request("POST", "/api/login", data=data)
        self.assertEqual(status, 200)
        return json.loads(body)["id"], {"Cookie": headers["Set-Cookie"].split(";")[0]}

    def family_checkin(self, review=True):
        day = "2026-12-02"
        self.enterContext(patch.object(lan.family_growth, "today", return_value=day))
        assessment = dict(verdict="pass", score=80, feedback="书已放回。", writing=None)
        self.enterContext(patch("family_assessment.assess", return_value=assessment))
        _, parent = self.admin_login()
        owner, student = self.family_student(parent, "student")
        task = dict(action="createTask", requestId="assign-task", owner=owner, title="整理书桌",
                    condition="把书放回书架", minutes=5, difficulty=1, category="chore",
                    startDay=day, review=review, repeat="once")
        self.assertEqual(self.request("POST", "/api/admin/family", override=parent, data=task)[0], 200)
        status, _, body = self.request("GET", "/api/family", override=student)
        self.assertEqual(status, 200)
        checkin = dict(action="checkin", requestId="submit-task", owner=owner, day=day,
                       task=json.loads(body)["tasks"][0]["id"], version=0)
        return parent, student, checkin

    def upload_family_media(self, session, command, content):
        payload = json.dumps(command, ensure_ascii=False).encode() + b"\n" + content
        return self.request("POST", "/api/family/media", override=session, data=payload)[0]

    def test_family_checkin_requires_valid_evidence(self):
        _, student, command = self.family_checkin()
        for note in ("", " \t\n", "\u200b\u2800"):
            status, _, _ = self.request("POST", "/api/family", override=student,
                                        data=dict(command, note=note, mediaType="image/jpeg"))
            self.assertEqual(status, 400)
        self.assertEqual(self.request("POST", "/api/family/media", override=student, data=command)[0], 415)
        for kind, content in [("photo", b""), ("video", b""), ("video", b"not a video"), ("audio", b"x")]:
            with self.subTest(kind=kind, content=content):
                self.assertEqual(self.upload_family_media(student, dict(command, kind=kind), content), 400)
        # A rejected upload must leave both the task version and the request ID usable.
        text = dict(command, note="把三本书放回书架")
        self.assertEqual(self.request("POST", "/api/family", override=student, data=text)[0], 200)
        task = json.loads(self.request("GET", "/api/family", override=student)[2])["tasks"][0]
        self.assertEqual((task["version"], task["note"], task["mediaType"]), (1, text["note"], None))

    @unittest.skipUnless(find_spec("PIL"), "Pillow required")
    def test_family_photo_privacy_and_review_version(self):
        from PIL import Image
        parent, student, command = self.family_checkin()
        other_id, other = self.family_student(parent, "sibling")
        file = BytesIO()
        exif = Image.Exif()
        exif[315] = "private-artist"
        Image.new("RGB", (32, 24), "red").save(file, format="JPEG", exif=exif)
        photo = file.getvalue()
        upload = dict(command, kind="photo", note="书已放回")
        self.assertEqual(self.upload_family_media(student, upload, b"not a jpeg"), 400)
        self.assertEqual(self.upload_family_media(other, upload, photo), 403)
        self.assertEqual(self.upload_family_media(other, dict(upload, owner=other_id), photo), 404)
        self.assertEqual(self.upload_family_media(parent, upload, photo), 401)
        self.assertEqual(self.upload_family_media(student, upload, photo), 200)
        self.assertEqual(self.upload_family_media(student, upload, photo), 200)
        summary = "/api/admin/family?owner=" + command["owner"]
        pending, = json.loads(self.request("GET", summary, override=parent)[2])["pending"]
        self.assertEqual((pending["version"], pending["mediaType"], pending["note"]), (1, "image/jpeg", "书已放回"))
        params = dict(task=command["task"], day=command["day"], version=1)
        url = "/api/family/media?" + urlencode(params)
        review_url = "/api/admin/family/media?" + urlencode(params)
        for path, session, expected in [(url, {}, 401), (url, other, 404), (review_url, student, 401)]:
            self.assertEqual(self.request("GET", path, override=session)[0], expected)
        status, headers, body = self.request("GET", review_url, override=parent)
        self.assertEqual((status, headers["Content-Type"], headers["Cache-Control"]), (200, "image/jpeg", "no-store"))
        with Image.open(BytesIO(body)) as image:
            self.assertEqual(image.size, (32, 24))
            self.assertNotIn(315, image.getexif())
        self.assertEqual(self.request("GET", url, override=student)[2], body)
        approve = dict(command, action="reviewTask", decision="approve", requestId="review-task", version=1)
        self.assertEqual(self.request("POST", "/api/admin/family", override=parent, data=approve)[0], 200)
        self.assertEqual(self.request("GET", review_url, override=parent)[0], 404)
        updated = "/api/admin/family/media?" + urlencode(dict(params, version=2))
        self.assertEqual(self.request("GET", updated, override=parent)[2], body)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg and ffprobe required")
    def test_family_video_range_and_undo(self):
        parent, student, command = self.family_checkin(review=False)
        file = self.database.with_suffix(".mp4")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        "color=c=blue:s=64x64:r=10:d=1", "-c:v", "mpeg4", str(file)], check=True, timeout=15)
        video = file.read_bytes()
        self.assertEqual(self.upload_family_media(student, dict(command, kind="video"), video), 200)
        summary = "/api/admin/family?owner=" + command["owner"]
        task, = json.loads(self.request("GET", summary, override=parent)[2])["tasks"]
        self.assertEqual((task["status"], task["note"], task["mediaType"]), ("approved", "", "video/mp4"))
        url = "/api/admin/family/media?" + urlencode(dict(task=command["task"], day=command["day"], version=1))
        status, headers, body = self.request("GET", url, override={**parent, "Range": "bytes=4-11"})
        self.assertEqual((status, headers["Content-Range"], body), (206, f"bytes 4-11/{len(video)}", video[4:12]))
        self.assertEqual((headers["Content-Type"], headers["Cache-Control"]), ("video/mp4", "no-store"))
        self.assertEqual(self.request("GET", url, override={**parent, "Range": f"bytes={len(video)}-"})[0], 416)
        undo = dict(command, action="undo", requestId="undo-task", version=1)
        self.assertEqual(self.request("POST", "/api/family", override=student, data=undo)[0], 200)
        self.assertEqual(self.request("GET", url, override=parent)[0], 404)
        task, = json.loads(self.request("GET", summary, override=parent)[2])["tasks"]
        self.assertEqual((task["status"], task["version"], task["mediaType"]), ("undone", 2, None))

    def ink_row(self, slot=1, **fields):
        day = lan.date.today().isoformat()
        value = dict(grade=1, day=day, key=f"basic-zh-1-{day}", id="basic-zh-1-copy0",
                     basicSubject="zh", basicSlot=slot, ink=[[[16,51],[84,49]]],
                     input="书写", ok=True, confirmed=True, gain=1, stars=0)
        return dict(name=f"attempt:basic-slot:zh:{day}:{slot}:try1", stamp="1", value={**value, **fields})

    def test_ink_preview_sync_and_versioned_parent_correction(self):
        admin, parent = self.admin_login()
        owner, student = self.family_student(parent, "writer", 1)
        row = self.ink_row()
        query = dict(owner=owner, question=row["value"]["id"], strokes=row["value"]["ink"])
        result = dict(score=80, feedback="横画平稳")
        with patch("ink_assessment.grade_ink", return_value=result) as judge:
            status, headers, body = self.request("POST", "/api/handwriting", override=student, data=query)
            self.assertEqual((status, headers["Cache-Control"]), (200, "no-store"))
            judge.assert_called_once_with(query["strokes"], "一")
        self.assertEqual(json.loads(self.request("GET", "/api/progress", override=student)[2])["rows"], [])
        row["value"].update(json.loads(body), inkVersion=22, inkParent={"score":100}, ok=False, gain=0)
        sync = dict(owner=owner, rows=[row])
        self.assertEqual(self.request("POST", "/api/progress", override=student, data=sync)[0], 200)
        history = "/api/admin/console/history?id=" + owner + "&ink=all"
        attempt, = json.loads(self.request("GET", history, override=parent)[2])["items"]
        self.assertEqual((attempt["inkAI"], attempt["points"], attempt["ok"], attempt["rowName"]),
                         (result, 1, True, row["name"]))
        self.assertNotIn("inkProof", attempt)
        self.assertNotIn("inkParent", attempt)
        path = "/api/admin/ink-score"
        change = dict(owner=owner, name=row["name"], score=55, feedback="横偏斜，试着慢一点", version=0)
        self.assertEqual(self.request("GET", history, override=student)[0], 401)
        self.assertEqual(self.request("POST", path, override=student, data=change)[0], 401)
        self.assertEqual(self.request("POST", path, override={**parent, "Origin":"https://other.example.org"},
                                      data=change)[0], 403)
        for bad in ({"score":True}, {"score":101}, {"version":False}, {"feedback":"字"*301}):
            self.assertEqual(self.request("POST", path, override=parent, data={**change, **bad})[0], 400)
        self.assertEqual(self.request("POST", path, override=parent, data=change)[0], 200)
        self.assertEqual(self.request("POST", path, override=parent, data=change)[0], 409)
        row["stamp"] = "2"
        self.assertEqual(self.request("POST", "/api/progress", override=student, data=sync)[0], 200)
        saved, = [r for r in json.loads(self.request("GET", "/api/progress", override=student)[2])["rows"] if r["name"].startswith("attempt:")]
        value = saved["value"]
        self.assertEqual((value["inkVersion"], value["ok"], value["gain"], value["inkAI"]), (1, False, 0, result))
        self.assertEqual(value["inkParent"], dict(score=55, feedback=change["feedback"]))
        audit = json.loads(self.request("GET", "/api/admin/console/audit", override=parent)[2])["items"]
        event, = [item for item in audit if item["action"] == "修正手写评分"]
        self.assertEqual((event["actor"], event["target"]), (admin, "writer"))
        self.assertIn("80 → 55", event["detail"])
        self.assertNotIn(change["feedback"], event["detail"])

    def test_unavailable_or_unverified_ink_scores_wait_for_review_and_remain_private(self):
        _, parent = self.admin_login()
        owner, student = self.family_student(parent, "first", 1)
        other, sibling = self.family_student(parent, "second", 1)
        value = self.ink_row()["value"]
        query = dict(owner=owner, question=value["id"], strokes=value["ink"])
        path = "/api/handwriting"
        with patch("ink_assessment.grade_ink", side_effect=[OSError(), {"score":90,"feedback":"工整"}]) as judge:
            self.assertEqual(self.request("POST", path, override=sibling, data=query)[0], 403)
            self.assertEqual(self.request("POST", path, override=student, data={**query, "strokes":[]})[0], 400)
            judge.assert_not_called()
            unavailable = json.loads(self.request("POST", path, override=student, data=query)[2])
            signed = json.loads(self.request("POST", path, override=student, data=query)[2])
        self.assertIsNone(unavailable["inkAI"]["score"])
        rows = [self.ink_row(1, **unavailable), self.ink_row(2, **signed, ink=[[[10,50],[90,50]]]),
                self.ink_row(3, **signed, id="basic-zh-1-copy1"),
                self.ink_row(4, inkAI={"score":100,"feedback":"改动"}, inkProof=signed["inkProof"]),
                self.ink_row(5, inkParent={"score":100}, inkPending=False)]
        self.assertEqual(self.request("POST", "/api/progress", override=student, data=dict(owner=owner, rows=rows))[0], 200)
        self.assertEqual(json.loads(self.request("GET", "/api/progress?owner="+owner, override=sibling)[2])["rows"], [])
        self.assertEqual(self.request("POST", "/api/progress", override=sibling,
                                      data=dict(owner=other, rows=[self.ink_row(**signed)]))[0], 200)
        for child, total in ((owner, len(rows)), (other, 1)):
            history = "/api/admin/console/history?ink=pending&id=" + child
            items = json.loads(self.request("GET", history, override=parent)[2])["items"]
            self.assertEqual(len(items), total)
            for item in items:
                self.assertEqual((item["inkPending"], item["inkAI"]["score"], item["ok"], item["points"]),
                                 (True, None, False, 0))
                self.assertNotIn("inkParent", item)
        change = dict(owner=other, name=rows[0]["name"], version=0, score=60)
        self.assertEqual(self.request("POST", "/api/admin/ink-score", override=parent, data=change)[0], 200)
        self.assertEqual(json.loads(self.request("GET", history, override=parent)[2])["total"], 0)
        saved, = [r for r in json.loads(self.request("GET", "/api/progress", override=sibling)[2])["rows"] if r["name"].startswith("attempt:")]
        self.assertEqual((saved["value"]["gain"], saved["value"]["inkPending"]), (1, False))

    def test_lan_keeps_local_origin_cookies_and_ignores_forwarded_headers(self):
        self.server.public_origin = None
        local = {"Host": self.local_host, "Origin": "http://" + self.local_host}
        self.assertEqual(self.request("POST", "/api/register", data=self.user)[0], 403)
        status, headers, _ = self.request("POST", "/api/register", data=self.user, override=local)
        self.assertEqual(status, 200)
        self.assertTrue(headers["Set-Cookie"].startswith(lan.COOKIE + "_student="))
        self.assertNotIn("Secure", headers["Set-Cookie"])
        token = headers["Set-Cookie"].split("=", 1)[1].split(";")[0]
        self.assertEqual(self.request("GET", "/api/progress", override={**local, "Cookie": lan.COOKIE+"="+token})[0], 200)
        self.assertEqual(self.request("POST", "/api/login", data={**self.user, "password":"wrong-password"}, override=local)[0], 401)
        with closing(lan.connect(self.database)) as db:
            self.assertEqual(db.execute("SELECT ip FROM failures").fetchone()[0], "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
