import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
import hashlib
import io
import json
import shutil
import subprocess
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from PIL import Image

import admin_console
import homework
import lan


class HomeworkTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)/"homework.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            for name in ("student","admin","second"):
                self.db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')", (name,name))
        image = io.BytesIO()
        Image.new("RGB",(80,80),"white").save(image,"JPEG")
        self.data = {"photo":"data:image/jpeg;base64,"+base64.b64encode(image.getvalue()).decode(),
                     "score":100,"stars":2}

    def submit(self, grade=3):
        return homework.submit(self.db,"student",grade,self.data)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_large_video_upload_and_range_playback(self):
        path = self.path.with_suffix(".mp4")
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=blue:s=160x100:d=1",
                        "-c:v", "mpeg4", str(path)], check=True)
        # A valid MP4 free-space box exercises large transfers without a costly encode.
        with path.open("ab") as stream:
            size = 32 * 1024 * 1024
            stream.write((size + 8).to_bytes(4, "big") + b"free")
            for part in range(32):
                stream.write(bytes([part]) * (1024 * 1024))
        size = path.stat().st_size
        with self.db:
            self.db.execute("INSERT INTO administrators VALUES('admin')")
            for account in ("student", "admin"):
                token = hashlib.sha256(account.encode()).hexdigest()
                self.db.execute("INSERT INTO sessions VALUES(?,?,4102444800)", (token, account))
        server = lan.ThreadingHTTPServer(("127.0.0.1", 0), lan.Handler)
        host = "127.0.0.1:" + str(server.server_port)
        server.hosts, server.database = {host}, self.path
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        conn = HTTPConnection(host, timeout=30)
        self.addCleanup(conn.close)
        headers = {"Origin":"http://" + host, "Content-Type":"application/octet-stream",
                   "Cookie":lan.COOKIE+"_student=student", "X-Homework-Owner":"student", "Content-Length":str(size)}
        with path.open("rb") as stream, patch.object(homework, "assess", return_value=(True,90,"完成",["18+24"])) as model:
            conn.request("POST", "/api/homework/video", stream, headers)
            response = conn.getresponse()
            result = json.load(response)
            self.assertEqual(response.status, 200, result)
            self.assertTrue(model.call_args.args[0].startswith(bytes.fromhex("ffd8")))
        url = "/api/admin/homework-photo?id=" + str(result["id"])
        headers = {"Cookie":lan.COOKIE+"_admin=admin"}
        with path.open("rb") as stream:
            conn.request("GET", url, headers=headers)
            response = conn.getresponse()
            self.assertEqual(response.status, 200)
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                self.assertEqual(response.read(len(block)), block)
            self.assertEqual(response.read(), b"")
            for requested, start, count in [("1048574-1048579",1048574,6), ("-16",size-16,16)]:
                conn.request("GET", url, headers={**headers, "Range":"bytes="+requested})
                response = conn.getresponse()
                self.assertEqual(response.status, 206)
                stream.seek(start)
                self.assertEqual(response.read(), stream.read(count))
            conn.request("GET", url, headers={**headers, "Range":f"bytes={size}-"})
            self.assertEqual(conn.getresponse().status, 416)

    def test_thresholds_and_untrusted_client_award(self):
        for score,stars in ((0,0),(59,0),(60,1),(89,1),(90,2),(100,2)):
            with self.subTest(score=score), patch.object(homework,"assess",return_value=(True,score,"评语",["18+24"])):
                self.assertEqual(self.submit()[1]["stars"],stars)
                self.assertEqual(lan.grade_wallet(self.db,"student",3)["stars"],stars)
                with self.db:
                    self.db.execute("DELETE FROM homework_checkins")

    def test_retry_after_failure_and_cross_day_duplicate(self):
        with patch.object(homework,"assess",side_effect=[OSError(),(False,0,"请重拍",[]),(True,90,"清楚",["18+24"])]) as model:
            self.assertEqual(self.submit()[0],503)
            self.assertEqual(self.submit()[0],422)
            self.assertEqual(homework.snapshot(self.db,"student")["records"],[])
            self.assertEqual(self.submit()[0],200)
            self.assertEqual(self.submit(4)[0],409)
            with patch.object(homework,"today",return_value="2099-01-01"):
                self.assertEqual(self.submit()[0],409)
            self.assertEqual(model.call_count,3)
        self.assertEqual(homework.totals(self.db,"student"),{3:2})
        self.assertEqual(homework.totals(self.db,"second"),{})

    def test_concurrent_submit_and_admin_correction(self):
        entered, release = threading.Event(), threading.Event()
        def grade_photo(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return True,95,"完成",["18+24"]
        def submit_on_device():
            with closing(lan.connect(self.path)) as other:
                return homework.submit(other,"student",3,self.data)
        with patch.object(homework,"assess",side_effect=grade_photo), ThreadPoolExecutor(1) as pool:
            future = pool.submit(submit_on_device)
            self.assertTrue(entered.wait(5))
            try:
                self.assertEqual(self.submit()[0],409)
            finally:
                release.set()
            code, saved = future.result()
        self.assertEqual(code,200)
        change = {"id":saved["id"],"previous":2,"stars":0}
        for _ in range(2):
            self.assertEqual(homework.correct(self.db,"admin",change)[0],200)
        self.assertEqual(homework.correct(self.db,"admin",{**change,"stars":1})[0],409)
        self.assertEqual(homework.correct(self.db,"admin",{**change,"stars":3})[0],400)
        self.assertEqual(admin_console.read(self.db,"audit",{})["total"],1)
        review = admin_console.read(self.db,"homework",{"id":"student"})["items"][0]
        self.assertEqual((review["score"],review["stars"]),(95,0))
        self.assertEqual(lan.grade_wallet(self.db,"student",3)["stars"],0)
        self.assertEqual(homework.snapshot(self.db,"student")["records"],[review])
        self.assertEqual(self.submit()[0],409)

    def test_daily_limit_and_content_across_photos(self):
        def post(key, items, grade=3, owner="student"):
            with patch.object(homework,"prepare_photo",return_value=(b"photo",key)), \
                 patch.object(homework,"assess",return_value=(True,90,"清楚",items)):
                return homework.submit(self.db,owner,grade,self.data)
        first = ["18+24","71-26","8*7","54/6"]
        self.assertEqual(post("first",first)[1]["slot"],1)
        self.assertEqual(post("retake",first[::-1],4)[0],409)
        self.assertEqual(post("crop",first[1:3])[0],409)
        self.assertEqual(post("first",first,owner="second")[0],200)
        for n in range(2,11):
            self.assertEqual(post(str(n),[f"{n}+30"])[1]["slot"],n)
        self.assertEqual(post("eleventh",["99-23"],4)[0],429)
        state = homework.snapshot(self.db,"student")
        self.assertEqual([r["slot"] for r in state["records"]],list(range(10,0,-1)))
        self.assertEqual(state["totals"],{3:20})
        with patch.object(homework,"today",return_value="2099-01-01"):
            self.assertEqual(post("later-retake",first[:2])[0],409)
            self.assertEqual(post("eleventh",["99-23"],4)[1]["slot"],1)

    def test_legacy_photo_is_indexed_before_new_award(self):
        with self.db:
            self.db.execute("DROP TABLE homework_checkins")
            self.db.execute("""CREATE TABLE homework_checkins(id INTEGER PRIMARY KEY,owner TEXT,day TEXT,grade INTEGER,
                fingerprint TEXT,photo BLOB,score INTEGER,feedback TEXT,stars INTEGER,UNIQUE(owner,day),UNIQUE(owner,fingerprint))""")
            self.db.execute("INSERT INTO homework_checkins VALUES(42,'student',?,3,'old',X'00',91,'旧评语',1)",(homework.today(),))
        homework.initialize(self.db)
        homework.initialize(self.db)
        with patch.object(homework,"assess",return_value=(True,80,"新评语",["18+24"])) as model:
            self.assertEqual(self.submit()[0],409)
            self.assertEqual(model.call_count,2)
            self.assertEqual(self.submit()[0],409)
            self.assertEqual(model.call_count,3)
        with patch.object(homework,"assess",return_value=(True,80,"新评语",["35+41"])):
            self.assertEqual(self.submit()[1]["slot"],2)
        old = homework.snapshot(self.db,"student")["records"][1]
        self.assertEqual((old["id"],old["score"],old["stars"],old["feedback"]),(42,91,1,"旧评语"))

    def test_normalization_preserves_distinct_numbers_and_operators(self):
        self.assertEqual(homework.normalize_item("第 2 题：８ × ７＝"),"8*7")
        self.assertEqual(homework.normalize_item("2. 8 x 7"),"8*7")
        self.assertEqual(homework.normalize_item("2. 8 x 7 = 56"),"8*7")
        self.assertFalse(homework.same_content(["18+24","54/6"],["18+24"]))
        self.assertFalse(homework.same_content(["18+24","54/6"],["18+24","54-6"]))
