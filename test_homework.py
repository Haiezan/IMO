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

    def test_missed_core_requirement_cannot_pass_on_presentation_points(self):
        answer = dict(gradable=True,coreMet=False,accuracy=20,completion=30,expression=20,
                      feedback="2+3 写成了 4，请重新数一数。",items=["2+3"])
        response = json.dumps({"message":{"content":json.dumps(answer)}}).encode()
        with patch.object(homework.LOCAL,"open",return_value=io.BytesIO(response)):
            code, record = self.submit()
        self.assertEqual((code, record["score"], record["stars"]), (200, 59, 0))

    def test_cannot_reclaim_spent_stars_or_apply_stale_edits(self):
        with patch.object(homework,"assess",return_value=(True,90,"完成",["18+24"])):
            _, record = self.submit()
        stars = dict(id=record["id"],previous=2,stars=1,version=1)
        score = dict(id=record["id"],score=65,feedback="复核",version=1)
        # Both purchases and revivals spend stars from this grade's wallet.
        with self.db:
            self.db.executemany("INSERT INTO progress VALUES('student',?,'1',?)",
                                [("drawbatch:3:1",'{"extra":1}'),("flightrevive:3:1","1")])
        for action, data in ((homework.correct, stars), (homework.correct_score, score)):
            code, result = action(self.db,"admin",data)
            self.assertEqual(code,409)
            self.assertIn("星数不足", result["error"])
        self.assertEqual(homework.snapshot(self.db,"student")["records"],[record])
        self.assertEqual(admin_console.read(self.db,"audit",{})["total"],0)
        with self.db:
            self.db.execute("DELETE FROM progress WHERE name='flightrevive:3:1'")
        self.assertEqual(homework.correct(self.db,"admin",dict(stars, version=True))[0],400)
        self.assertEqual(homework.correct_score(self.db,"admin",dict(score,score=95))[0],200)
        # The previous star count still matches, but the score has changed.
        self.assertEqual(homework.correct(self.db,"admin",stars)[0],409)
        self.assertEqual(homework.correct(self.db,"admin",dict(stars, version=2))[0],200)
        self.assertEqual(homework.correct_score(self.db,"admin",dict(score,version=3,score=59))[0],409)

    def test_offline_homework_can_be_reviewed_but_not_duplicated(self):
        with patch.object(homework,"assess",side_effect=OSError) as model:
            self.assertEqual(homework.submit(self.db, "student", 3, {"photo":"invalid"})[0], 400)
            self.assertEqual(homework.snapshot(self.db,"student")["records"],[])
            code, record = self.submit()
            self.assertEqual((code, record["score"], record["ai_score"], record["stars"]), (200, None, None, 0))
            self.assertIsNone(record["parent_score"])
            self.assertEqual(record["version"], 1)
            self.assertEqual(self.submit(4)[0],409)
            with patch.object(homework,"today",return_value="2099-01-01"):
                self.assertEqual(self.submit()[0],409)
            model.assert_called_once()
        self.assertEqual(homework.correct(self.db,"admin",dict(id=record["id"],previous=0,stars=2))[0],409)
        self.assertEqual(lan.grade_wallet(self.db,"student",3)["stars"],0)
        correction = dict(id=record["id"], version=1, score=90, feedback="已核对原作")
        code, revised = homework.correct_score(self.db,"admin",correction)
        self.assertEqual((code, revised["score"], revised["feedback"], revised["version"]), (200, 90, "已核对原作", 2))
        self.assertEqual((revised["ai_score"], revised["ai_feedback"]), (None, record["ai_feedback"]))
        self.assertEqual(lan.grade_wallet(self.db,"student",3)["stars"],2)
        self.assertEqual(homework.totals(self.db,"student"),{3:2})
        self.assertEqual(homework.totals(self.db,"second"),{})

    def test_uncertain_homework_counts_toward_daily_limit(self):
        with patch.object(homework,"assess",return_value=(False,98,"题目被遮挡，请重拍",[])):
            for i in range(homework.DAILY_LIMIT):
                with patch.object(homework,"prepare_photo",return_value=(b"photo",str(i))):
                    code, record = self.submit()
                    self.assertEqual((code,record["slot"],record["score"],record["stars"]), (200,i+1,None,0))
                    self.assertIn("题目被遮挡",record["feedback"])
            self.assertEqual(self.submit(5)[0],429)

    def test_corrections_preserve_original_and_check_versions(self):
        with patch.object(homework,"assess",return_value=(True,100,"题目全对",["18+24"])):
            _, record = self.submit()
        command = dict(id=record["id"], version=record["version"], score=59, feedback="请检查第二题")
        for invalid in (dict(id=True),dict(version=0),dict(score=True),dict(score=100.5),dict(score=-1),
                        dict(score=101),dict(feedback="字"*501),dict(feedback=None),dict(feedback="\ud800")):
            with self.subTest(invalid=invalid):
                self.assertEqual(homework.correct_score(self.db,"admin",dict(command,**invalid))[0],400)
        self.assertEqual(homework.correct_score(self.db,"admin",dict(command,id=999))[0],404)
        code, revised = homework.correct_score(self.db,"admin",command)
        self.assertEqual((code,revised["score"],revised["stars"],revised["parent_score"]), (200,59,0,59))
        self.assertEqual((revised["ai_score"],revised["ai_feedback"]), (100,"题目全对"))
        self.assertEqual(revised["feedback"],revised["parent_feedback"])
        self.assertEqual(homework.correct_score(self.db,"admin",dict(command,score=90))[0],409)
        self.assertEqual(admin_console.read(self.db,"audit",{})["total"],1)
        self.assertEqual(homework.correct(self.db,"admin",dict(id=record["id"],previous=0,stars=2))[0],200)
        self.assertEqual(homework.correct_score(self.db,"admin",dict(command,version=2))[0],409)
        code, revised = homework.correct_score(self.db,"admin",dict(command,version=3,score=60,feedback=""))
        self.assertEqual((code,revised["version"],revised["stars"],revised["ai_score"]), (200,4,1,100))
        self.assertEqual(lan.grade_wallet(self.db,"student",3)["stars"],1)
        self.assertEqual(homework.snapshot(self.db,"student")["records"],[revised])
        self.assertEqual(admin_console.read(self.db,"homework",{"id":"student"})["items"],[revised])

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
        self.assertEqual(homework.correct(self.db,"admin",{**change,"stars":1000})[0],400)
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
        self.assertEqual((old["ai_score"],old["ai_feedback"],old["parent_score"],old["version"]),(91,"旧评语",None,1))

    def test_normalization_preserves_distinct_numbers_and_operators(self):
        self.assertEqual(homework.normalize_item("第 2 题：８ × ７＝"),"8*7")
        self.assertEqual(homework.normalize_item("2. 8 x 7"),"8*7")
        self.assertEqual(homework.normalize_item("2. 8 x 7 = 56"),"8*7")
        self.assertFalse(homework.same_content(["18+24","54/6"],["18+24"]))
        self.assertFalse(homework.same_content(["18+24","54/6"],["18+24","54-6"]))
