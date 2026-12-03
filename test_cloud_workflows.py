"""Exercise family workflows through the headers sent by the loopback HTTPS proxy."""
import base64
from contextlib import closing
from datetime import date
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw

import homework
import lan


PUBLIC_HOST = "learn.example.org"


class QuietFamilyHandler(lan.Handler):
    def log_message(self, *args):
        pass


class HomeworkModel(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/api/chat":
            return self.send_error(404)
        packet = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.requests.append(packet)
        result = dict(gradable=True, coreMet=True, accuracy=48, completion=30, expression=18,
                      feedback="The addition is correct.", items=["2+3"])
        body = json.dumps({"message": {"role": "assistant", "content": json.dumps(result)}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class CloudWorkflows(unittest.TestCase):
    def start(self, server):
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02},
                                  daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def setUp(self):
        database = Path(self.enterContext(tempfile.TemporaryDirectory())) / "family.db"
        self.parent_password = "temporary-parent-password"
        self.parent_name = lan.provision_admin(database, self.parent_password)
        self.web = self.enterContext(ThreadingHTTPServer(("127.0.0.1", 0), QuietFamilyHandler))
        self.web.database = database
        self.web.public_origin = "https://" + PUBLIC_HOST
        self.web.allow_registration = True
        self.web.hosts = {f"127.0.0.1:{self.web.server_port}"}
        self.start(self.web)

        self.credentials = {"name": "fixture-student", "password": "temporary-student-password"}
        self.phone = SimpleCookie()
        self.request(self.phone, "/api/register", {**self.credentials, "grade": 1})
        self.request(self.phone, "/api/login", self.credentials)
        self.owner = self.request(self.phone, "/api/progress")["owner"]

    def request(self, cookies, path, data=None, *, status=200):
        headers = {"Host": PUBLIC_HOST, "X-Forwarded-Proto": "https",
                   "X-Forwarded-For": "198.51.100.10"}
        if cookies:
            headers["Cookie"] = "; ".join(f"{key}={item.value}" for key, item in cookies.items())
        if data is not None:
            headers.update({"Origin": self.web.public_origin, "Content-Type": "application/json"})
        with closing(HTTPConnection("127.0.0.1", self.web.server_port, timeout=15)) as client:
            client.request("GET" if data is None else "POST", path,
                           None if data is None else json.dumps(data), headers)
            response = client.getresponse()
            body = response.read()
            self.assertEqual(response.status, status, (path, body[:240]))
            if cookie := response.getheader("Set-Cookie"):
                cookies.load(cookie)
            if response.headers.get_content_type() == "application/json":
                return json.loads(body)
            return body

    def test_profile_ownership_legacy_and_private_name(self):
        read = lambda: self.request(self.phone, "/api/profile")
        blank = read()
        self.assertEqual((blank["displayName"],blank["avatar"]),("小小探索者","mountain"))
        card = next(iter(lan.games.roster()))
        legacy = dict(name="avatar",stamp="2026-01-01",value=card)
        send_legacy = lambda: self.request(self.phone,"/api/progress",dict(owner=self.owner,rows=[legacy]))
        send_legacy()
        self.assertEqual(read()["avatar"],"mountain")
        payload = dict(owner=self.owner,version=0,nickname="闪闪",signature="今天读书",interests=["太空"],goal="",avatar="card:"+card)
        self.request(self.phone,"/api/profile",payload,status=403)
        with closing(lan.connect(self.web.database)) as db, db:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",(self.owner,"draw:3:1","1",json.dumps(card)))
        send_legacy()
        self.assertEqual(read()["avatar"],"card:"+card)
        payload["avatar"]="fox"
        saved = self.request(self.phone,"/api/profile",payload)
        send_legacy()
        self.assertEqual(read(),saved)
        self.request(self.phone,"/api/profile",payload,status=409)
        self.request(self.phone,"/api/profile",{**payload,"owner":"another"},status=403)
        self.request(self.phone,"/api/profile?owner=another",status=403)
        self.request(self.phone,"/api/profile",{**payload,"version":1,"signature":"a"*49},status=400)
        self.request(SimpleCookie(),"/api/profile",status=401)
        parent = SimpleCookie()
        self.request(parent,"/api/admin/login",dict(name=self.parent_name,password=self.parent_password))
        self.request(parent,"/api/admin/profile-controls",dict(id=self.owner,studentName="家庭备注",version=0))
        self.request(self.phone,"/api/admin/profile-controls",dict(id=self.owner,studentName="改名",version=1),status=401)
        second = SimpleCookie()
        self.request(second,"/api/login",self.credentials)
        snapshot = self.request(second,"/api/progress")
        self.assertEqual(snapshot["identity"],saved)
        self.assertEqual(snapshot["username"],self.credentials["name"])
        self.assertNotIn("家庭备注",json.dumps(snapshot,ensure_ascii=False))

    def test_login_answer_and_sync_to_another_device(self):
        tablet = SimpleCookie()
        self.request(tablet, "/api/progress", status=401)
        self.request(tablet, "/api/login", self.credentials)
        self.assertNotEqual(tablet.output(), self.phone.output())
        self.assertIn(b'data-lan="1"', self.request(tablet, "/"))

        day = date.today().isoformat()
        key, qid = "daily-1-" + day, "2025-ihc-1-1"
        answer = lan.question_assets()[1][qid][1]
        row = {"name": f"attempt:{key}:{qid}", "stamp": day + "T08:00:00.000Z",
               "value": dict(grade=1, day=day, id=qid, key=key, input=answer, ok=False)}
        self.request(self.phone, "/api/progress", {"owner": self.owner, "rows": [row]})
        snapshot = self.request(tablet, "/api/progress")
        self.assertEqual(snapshot["owner"], self.owner)
        self.assertEqual([r for r in snapshot["rows"] if r["name"].startswith("attempt:")], [{**row, "value": {**row["value"], "ok": True}}])

    def test_parent_scores_offline_homework_and_model_grades_after_reconnect(self):
        model = self.enterContext(ThreadingHTTPServer(("127.0.0.1", 0), HomeworkModel,
                                                      bind_and_activate=False))
        model.server_bind()  # Reserve the address but accept no connections during the outage.
        model.requests = []
        url = f"http://127.0.0.1:{model.server_port}/api/chat"
        self.enterContext(patch.object(homework, "URL", url))
        def photograph(expression):
            photo = Image.new("RGB", (120, 60), "white")
            ImageDraw.Draw(photo).text((8, 14), expression, fill="black")
            encoded = BytesIO()
            photo.save(encoded, "JPEG")
            return {"owner": self.owner,
                    "photo": "data:image/jpeg;base64," + base64.b64encode(encoded.getvalue()).decode()}

        offline = photograph("8 - 4 = 4")
        pending = self.request(self.phone, "/api/homework", offline)
        self.assertEqual((pending["slot"], pending["score"], pending["stars"]), (1, None, 0))
        state = self.request(self.phone, "/api/progress")["homework"]
        self.assertEqual((state["records"], state["totals"]), ([pending], {"1": 0}))
        model.server_activate()
        self.start(model)
        self.request(self.phone, "/api/homework", offline, status=409)
        submission = photograph("2 + 3 = 5")
        saved = self.request(self.phone, "/api/homework", submission)
        self.assertEqual((saved["slot"], saved["score"], saved["stars"]), (2, 96, 2))
        self.request(self.phone, "/api/homework", submission, status=409)
        state = self.request(self.phone, "/api/progress")["homework"]
        self.assertEqual((state["records"], state["totals"]), ([saved, pending], {"1": 2}))

        parent = SimpleCookie()
        self.request(parent, "/api/admin/login", {"name": self.parent_name, "password": self.parent_password})
        report = self.request(parent, "/api/admin/console/homework?id=" + self.owner)
        self.assertEqual(report, {"total": 2, "items": [saved, pending]})
        self.assertEqual(report["items"][0]["feedback"], "The addition is correct.")
        media = self.request(parent, f"/api/admin/homework-photo?id={saved['id']}")
        packet, = model.requests
        self.assertEqual(packet["model"], homework.MODEL)
        self.assertEqual(base64.b64decode(packet["messages"][0]["images"][0], validate=True), media)
        with Image.open(BytesIO(media)) as parent_view:
            self.assertEqual((parent_view.format, parent_view.size), ("JPEG", (120, 60)))
        correction = dict(id=pending["id"], version=pending["version"], score=90, feedback="已核对减法")
        self.request(self.phone, "/api/admin/homework-score", correction, status=401)
        revised = self.request(parent, "/api/admin/homework-score", correction)
        self.assertEqual((revised["ai_score"], revised["score"], revised["stars"]), (None, 90, 2))
        state = self.request(self.phone, "/api/progress")["homework"]
        self.assertEqual((state["records"], state["totals"]), ([saved, revised], {"1": 4}))


if __name__ == "__main__":
    unittest.main()
