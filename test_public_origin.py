import argparse
import json
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path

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
        payload = json.dumps(data).encode() if data is not None else b""
        if payload:
            headers.update({"Content-Type": "application/json", "Content-Length": str(len(payload))})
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
