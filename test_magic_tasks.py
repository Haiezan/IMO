"""Disposable family database and local protocol fixtures. No model or network required."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import io
import json
import os
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch

from PIL import Image, ImageDraw

import lan
import magic_providers as providers
import magic_tasks as tasks
import magic_works
from family_growth import Invalid


def house():
    canvas = Image.new("RGB", (448, 448), "white")
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((92, 192, 355, 386), fill="#ffd700")
    draw.polygon(((224, 52), (60, 192), (388, 192)), fill="red")
    draw.rectangle((195, 283, 251, 386), fill="#8B4513")
    for x in (119, 281):
        draw.rectangle((x, 224, x + 47, 271), fill="#87CEEB")
    layer = dict(name="我的画", visible=True, locked=False, opacity=1,
                 image=magic_works.PNG_URL + providers.encode(canvas))
    return dict(width=448, height=448, background="#FFFFFF", layers=[layer])


def scripted(port, path, body=None, **options):
    if port == 7860:
        if path.endswith("/options"):
            return {"sd_checkpoint_hash": "abcdef1234"}
        return {"images": body["init_images"], "info": json.dumps({"sd_model_hash": "abcdef1234"})}
    fields = body["format"]["properties"]
    value = {"安全": "适合", "主体": "房子", "备选": "城堡", "颜色": ["红色", "黄色"], "特点": ["有屋顶"],
             "拿不准": False, "配色": "暖阳"}
    return {"message": {"content": json.dumps({key: value[key] for key in fields})},
            "done": True, "prompt_eval_count": 1200, "eval_count": 34}


class MagicTasks(TestCase):
    @classmethod
    def setUpClass(cls):
        root = tempfile.TemporaryDirectory()
        cls.addClassCleanup(root.cleanup)
        cls.initial = Path(root.name) / "seed.sqlite3"
        with patch.dict(os.environ, MATHATLAS_MAGIC="1"):
            lan.initialize(cls.initial)
        with closing(lan.connect(cls.initial)) as db, db:
            for name in ("one", "two", "guardian"):
                db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')", (name, name))
            db.execute("INSERT INTO administrators VALUES('guardian')")
            db.execute("INSERT INTO magic_guardians VALUES('one','guardian','review')")
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            db.execute("INSERT INTO magic_policy VALUES('one',1,1,1,0,0,0,1,5,1)")

    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.path = Path(root.name) / "test.sqlite3"
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with closing(lan.connect(self.initial)) as source:
            source.backup(self.db)
        tasks.initialize(self.db)
        self.account = ("one", "One", 0, 3)
        args = dict(action="save", request="save1", document=house(), title="房子", mode="free")
        self.work = magic_works.write(self.db, self.account, args)["work"]
        self.intent = dict(action="submit", work=self.work["id"], version=1, kind="beautify",
                           style="book", strength="creative", subject="天空小屋", request="r1")
        env = patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="", MATHATLAS_MAGIC_DIFFUSERS="")
        env.start()
        self.addCleanup(env.stop)
        fake = patch.object(providers, "request", side_effect=scripted)
        self.wire = fake.start()
        self.addCleanup(fake.stop)

    def submit(self, **kwargs):
        return tasks.write(self.db, self.account, {**self.intent, **kwargs})["task"]

    def detail(self, task):
        return tasks.read(self.db, "one", dict(action="detail", id=task["id"]))

    def delete(self):
        magic_works.write(self.db, self.account, dict(action="delete", id=self.work["id"],
                                                     revision=1, request="del1"))

    def test_family_gpu_waits_without_attempt_and_resumes_after_reconnect(self):
        import magic_diffusion
        import magic_gpu_link
        with (patch.dict(os.environ, MATHATLAS_MAGIC_GPU_LINK="fixture.key",
                         MATHATLAS_MAGIC_SD_MODEL=magic_diffusion.UNET),
              patch.object(magic_gpu_link, "ready", side_effect=[False, True]),
              patch.object(magic_gpu_link, "understand", side_effect=[dict(guess="房子", uncertain=False), None]) as vision,
              patch.object(magic_gpu_link, "generate", return_value=Image.new("RGB",(512,512),"pink")) as redraw):
            task = self.submit(engine="img2img")
            self.assertEqual(providers.checkpoint(), magic_diffusion.MODEL)
            self.assertFalse(tasks.run_one(self.db))
            self.assertEqual(self.db.execute("SELECT state,attempt FROM magic_tasks").fetchone(), ("Queued",0))
            self.assertIn("等家庭电脑", self.detail(task)["task"]["stage"])
            self.assertEqual(self.detail(task)["usage"]["reservedToday"], 1)
            with self.db:
                self.db.execute("UPDATE magic_tasks SET lease=0")
            self.assertTrue(tasks.run_one(self.db))
            self.assertEqual(self.detail(task)["task"]["state"], "Pending")
            self.assertTrue(vision.call_args_list[0].kwargs["release"])
            self.assertTrue(vision.call_args_list[1].kwargs["check_only"])
            redraw.assert_called_once()
            self.wire.assert_not_called()
            tasks.review(self.db, "one", task["id"], True, "guardian")
            self.assertEqual(self.detail(task)["usage"]["usedToday"], 1)

    def test_disk_reserve_also_guards_generated_media(self):
        task = self.submit()
        with patch.object(magic_works, "DISK_RESERVE", 2**62):
            self.assertTrue(tasks.run_one(self.db))
        detail = self.detail(task)
        self.assertEqual(detail["task"]["state"], "Failed")
        self.assertEqual(detail["usage"]["reservedToday"], 0)
        self.assertEqual(tasks.usage(self.db), 0)

    def test_vision_restart_unread_seen_and_isolation(self):
        task = self.submit(kind="vision")
        self.assertEqual(task["state"], "Queued")
        with closing(lan.connect(self.path)) as second:
            self.assertTrue(tasks.run_one(second))
        result = self.detail(task)
        self.assertEqual(result["task"]["result"]["guess"], "房子")
        self.assertEqual(result["usage"]["visionToday"], 1)
        self.assertEqual(result["usage"]["usedToday"], 0)
        self.assertEqual(result["unread"], 1)
        tasks.write(self.db, self.account, dict(action="seen", id=task["id"]))
        self.assertEqual(tasks.unread(self.db, "one"), 0)
        with self.assertRaises(Invalid):
            tasks.read(self.db, "two", dict(action="detail", id=task["id"]))
        self.assertEqual(tasks.read(self.db, "two", {})["tasks"], [])
        self.assertEqual(self.db.execute("SELECT input_tokens,output_tokens FROM magic_task_calls").fetchone(),
                         (1200, 34))
        self.assertEqual(self.db.execute("SELECT count(*) FROM model_calls").fetchone()[0], 0)

    def test_palette_generation_idempotency_and_adoption(self):
        task = self.submit()
        self.assertEqual(self.submit()["id"], task["id"])
        self.assertEqual(self.submit(request="same")["id"], task["id"])
        with self.assertRaises(Invalid) as exc:
            self.submit(style="hand")
        self.assertEqual(exc.exception.status, 409)
        budget = self.detail(task)["usage"]
        self.assertEqual((budget["reservedToday"], budget["usedToday"]), (1, 0))
        with self.assertRaises(Invalid) as exc:
            self.submit(style="hand", request="another")
        self.assertEqual(exc.exception.status, 429)
        self.assertTrue(tasks.run_one(self.db))
        self.assertFalse(tasks.run_one(self.db))
        self.assertEqual(self.wire.call_count, 2)
        self.assertNotIn("天空小屋", str(self.wire.call_args_list))
        self.assertEqual(self.submit(request="cache")["id"], task["id"])
        raw = tasks.asset(self.db, "one", task)[1]
        with self.assertRaises(Invalid):
            tasks.asset(self.db, "two", task)
        self.assertNotEqual(raw, magic_works.image(self.db, "one", self.work["id"], 1))
        self.assertIn("AI-assisted", Image.open(io.BytesIO(raw)).info["Description"])
        adopted = magic_works.write(self.db, self.account, dict(action="adopt", request="adopt1",
                                                               task=task["id"]))["work"]
        self.assertEqual(adopted["sourceId"], self.work["id"])
        self.assertEqual(adopted["sourceVersion"], 1)
        self.assertEqual(tasks.usage(self.db, "one"), len(raw))
        self.delete()
        tasks.cleanup(self.db)
        self.assertEqual(tasks.usage(self.db), 0)
        self.assertFalse(any(tasks._folder(self.db).iterdir()))
        self.assertEqual(tasks.read(self.db, "one", {})["usage"]["usedToday"], 1)
        self.assertEqual(magic_works.image(self.db, "one", adopted["id"], 1), raw)
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_generation_failure_and_retry(self):
        task = self.submit()
        self.wire.side_effect = ValueError("sensitive model text")
        with self.assertLogs(level="WARNING") as logs:
            tasks.run_one(self.db)
        result = self.detail(task)
        self.assertEqual(result["task"]["state"], "Failed")
        self.assertNotIn("sensitive", repr(logs.output) + str(result))
        self.assertEqual(result["usage"]["reservedMonth"], 0)
        self.wire.side_effect = scripted
        retried = self.submit(action="retry", id=task["id"], request="retry1")
        self.assertNotEqual(task["id"], retried["id"])
        tasks.run_one(self.db)
        self.assertEqual(self.detail(retried)["usage"]["usedToday"], 1)
        self.assertEqual(self.submit(action="retry", id=task["id"], request="retry1")["id"], retried["id"])

    def test_revocation_cancellation_and_late_response(self):
        first = self.submit()
        with self.db:
            self.db.execute("UPDATE magic_policy SET revision=2,vision=0")
        tasks.run_one(self.db)
        self.assertFalse(self.wire.called)
        self.assertEqual(self.detail(first)["task"]["state"], "Cancelled")
        with self.db:
            self.db.execute("UPDATE magic_policy SET revision=3,vision=1")
        another = self.submit(request="approved")
        def cancel(*args, **kwargs):
            with closing(lan.connect(self.path)) as other:
                tasks.write(other, self.account, dict(id=another["id"], action="cancel"))
            return scripted(*args, **kwargs)
        self.wire.side_effect = cancel
        tasks.run_one(self.db)
        self.assertEqual(self.wire.call_count, 1)
        self.assertEqual(self.detail(another)["task"]["state"], "Cancelled")
        self.assertEqual(self.detail(another)["usage"]["reservedToday"], 0)
        self.assertEqual(self.db.execute("SELECT status,elapsed_ms,input_tokens FROM magic_task_calls").fetchall(),
                         [("interrupted", None, None)])
        with self.assertRaises(Invalid):
            tasks.asset(self.db, "one", another)

    def test_quarantine_and_safety_rejection(self):
        for engine in ("palette", "img2img"):
            with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="abcdef1234"):
                task = self.submit(engine=engine, request=engine)
                def reject(*args, **kwargs):
                    if args[0] == 11434 and len(args[2]["format"]["properties"]) == 1:
                        return dict(done=True, message=dict(content='{"安全":"需检查"}'))
                    return scripted(*args, **kwargs)
                self.wire.side_effect = reject
                tasks.run_one(self.db)
                self.assertFalse(self.detail(task)["task"]["canRetry"])
                self.assertEqual(self.detail(task)["task"]["state"], "Failed")
                self.assertEqual(tasks.usage(self.db), 0)
                self.assertEqual(tasks.pending(self.db, "one"), [])
                with self.assertRaises(Invalid):
                    tasks.asset(self.db, "one", task)

    def test_local_img2img_requires_separate_review(self):
        with self.assertRaises(Invalid):
            self.submit(engine="img2img")
        with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="abcdef1234"):
            task = self.submit(engine="img2img")
            tasks.run_one(self.db)
            self.assertEqual(tasks.pending(self.db, "one")[0]["id"], task["id"])
            with self.assertRaises(Invalid):
                tasks.asset(self.db, "one", task)
            with self.assertRaises(Invalid):
                tasks.review(self.db, "one", task["id"], True, "two")
            png = tasks.preview(self.db, "one", task["id"])[1]
            self.assertEqual(self.detail(task)["usage"]["usedMonth"], 0)
            tasks.review(self.db, "one", task["id"], True, "guardian")
            self.assertEqual(tasks.asset(self.db, "one", task)[1], png)
            self.assertEqual(self.detail(task)["usage"]["usedMonth"], 1)
            with self.assertRaises(Invalid):
                tasks.review(self.db, "one", task["id"], True, "guardian")

    def test_diffusion_review_required_throughout_job(self):
        with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="abcdef1234"):
            job = self.submit(engine="img2img")
            tasks.run_one(self.db)
            self.assertGreater(tasks.usage(self.db), 0)
            with self.db:
                self.db.execute("DELETE FROM magic_guardians WHERE scope='review'")
            tasks.cleanup(self.db)
            result = self.detail(job)
            self.assertFalse(result["img2img"])
            self.assertFalse(result["usage"]["reservedToday"])
            self.assertEqual(result["task"]["state"], "Cancelled")
            self.assertEqual(tasks.usage(self.db), 0)
            with self.assertRaises(Invalid):
                self.submit(engine="img2img", request="new-diffusion")

    def test_expiration_and_lost_worker_lease(self):
        task = self.submit()
        abandoned = tasks._claim(self.db)
        self.assertIsNone(tasks._claim(self.db))
        with self.db:
            self.db.execute("UPDATE magic_tasks SET lease=1")
        self.assertTrue(tasks.run_one(self.db))
        with self.assertRaises(tasks.Stale):
            tasks._publish(self.db, abandoned, {}, b"late")
        self.assertEqual(self.detail(task)["task"]["state"], "Completed")
        task2 = self.submit(request="other", kind="vision")
        with self.db:
            self.db.execute("UPDATE magic_tasks SET expires=1")
        tasks.cleanup(self.db)
        self.assertEqual(self.detail(task2)["task"]["state"], "Expired")
        self.assertEqual(self.detail(task2)["usage"]["visionToday"], 0)

    def test_lease_takeover_closes_old_call_before_late_return(self):
        task = self.submit(kind="vision")
        old = tasks._claim(self.db)
        def late(meter):
            with closing(lan.connect(self.path)) as other:
                tasks.cleanup(other)
                self.assertEqual(other.execute("SELECT status FROM magic_task_calls").fetchone(), ("running",))
                with other:
                    other.execute("UPDATE magic_tasks SET lease=1")
                self.assertTrue(tasks.run_one(other))
            meter["input"] = 555

        tasks._call(self.db, old, "abandoned", late)
        self.assertEqual(self.db.execute("""SELECT status,input_tokens,output_tokens FROM magic_task_calls
                                          ORDER BY rowid""").fetchall(),
                         [("interrupted", None, None), ("ok", 1200, 34)])
        self.assertEqual(self.detail(task)["usage"]["visionToday"], 1)
        self.assertEqual(self.detail(task)["task"]["state"], "Completed")

    def test_interrupted_diffusion_and_historical_deleted_call(self):
        with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="abcdef1234"):
            task = self.submit(engine="img2img")
            tasks._claim(self.db)
            with self.db:
                self.db.execute("""INSERT INTO magic_task_calls(id,task,provider,model,stage,started,status)
                                VALUES('lost',?,'local-img2img','abcdef1234','render',1,'running')""", (task["id"],))
                self.db.execute("UPDATE magic_tasks SET lease=1")
            self.assertFalse(tasks.run_one(self.db))
            self.assertFalse(self.wire.called)
            self.assertEqual(self.detail(task)["task"]["state"], "Failed")
            self.assertEqual(self.detail(task)["usage"]["reservedToday"], 0)
            sql = "SELECT status,elapsed_ms FROM magic_task_calls"
            self.assertEqual(self.db.execute(sql).fetchone(), ("interrupted", None))
            self.delete()
            # A legacy call can remain even after its work and task were removed.
            with self.db:
                self.db.execute("UPDATE magic_task_calls SET status='running'")
            tasks.cleanup(self.db)
            tasks.cleanup(self.db)
            self.assertEqual(self.db.execute(sql).fetchone(), ("interrupted", None))
            self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_discard_never_refunds_already_delivered_image(self):
        task = self.submit()
        tasks.run_one(self.db)
        adopted = magic_works.write(self.db, self.account, dict(action="adopt", request="copy",
                                                               task=task["id"]))["work"]
        for _ in range(2):
            tasks.write(self.db, self.account, dict(action="discard", id=task["id"]))
        tasks.cleanup(self.db)
        self.assertEqual(tasks.usage(self.db), 0)
        self.assertTrue(magic_works.image(self.db, "one", adopted["id"], 1))
        with self.assertRaises(Invalid):
            tasks.asset(self.db, "one", task)
        with self.assertRaises(Invalid) as exc:
            self.submit(request="not-a-cache-hit")
        self.assertEqual(exc.exception.status, 429)

    def test_policy_change_while_awaiting_review_releases_storage_and_energy(self):
        with patch.dict(os.environ, MATHATLAS_MAGIC_SD_MODEL="abcdef1234"):
            task = self.submit(engine="img2img")
            tasks.run_one(self.db)
            self.assertEqual(self.detail(task)["usage"]["reservedToday"], 1)
            with self.db:
                self.db.execute("UPDATE magic_policy SET beautify=0,revision=revision+1")
            tasks.cleanup(self.db)
            self.assertEqual(tasks.pending(self.db, "one"), [])
            self.assertEqual(self.detail(task)["usage"]["reservedToday"], 0)
            self.assertFalse(any(tasks._folder(self.db).iterdir()))

    def test_only_one_device_can_take_last_available_energy(self):
        def request(style):
            with closing(lan.connect(self.path)) as other:
                try:
                    tasks.write(other, self.account, dict(self.intent, style=style, request=style))
                    return 200
                except Invalid as exc:
                    return exc.status
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(request, ["book","cartoon"])), [200,429])
        self.assertEqual(tasks.read(self.db, "one", {})["usage"]["reservedToday"], 1)

    def test_crash_on_retry_delayed_worker_and_revoked_output(self):
        task = self.submit()
        self.wire.side_effect = ConnectionRefusedError()
        with self.assertLogs(level="WARNING"):
            tasks.run_one(self.db)
        self.assertEqual(self.detail(task)["task"]["state"], "Queued")
        self.assertFalse(tasks.run_one(self.db))
        self.assertEqual(self.detail(task)["usage"]["reservedToday"], 1)
        with self.db:
            self.db.execute("UPDATE magic_tasks SET lease=1")
        def remove(*args, **kwargs):
            self.delete()
            return scripted(*args, **kwargs)
        self.wire.side_effect = remove
        tasks.run_one(self.db)
        self.assertEqual(tasks.read(self.db, "one", {})["usage"]["reservedToday"], 0)
        self.assertFalse(tasks.read(self.db, "one", {})["tasks"])
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_privacy_invalid_intent_and_invalid_model_choice(self):
        for changes in (dict(subject="电话123"), dict(version=2), dict(style="url"), dict(engine="remote")):
            with self.assertRaises(Invalid):
                self.submit(**changes)
        task = self.submit(kind="vision")
        self.wire.side_effect = None
        res = scripted(1, "", {"format":{"properties":{"安全":1,"主体":1,"颜色":1,"特点":1,"拿不准":1,"配色":1}}})
        res["message"]["content"] = res["message"]["content"].replace(r"\u623f\u5b50", "unknown")
        self.wire.return_value = res
        with self.assertLogs(level="WARNING"):
            tasks.run_one(self.db)
        self.assertEqual(self.detail(task)["task"]["state"], "Failed")
        self.assertEqual(self.detail(task)["usage"]["usedToday"], 0)
