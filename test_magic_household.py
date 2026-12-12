"""Cross-module settlement and recovery tests. Only disposable accounts and fixture images."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch

import family_growth
from family_growth import Invalid
import growth_accounting as accounting
import growth_trial
import homework
import lan
import magic_api
import magic_backup
import magic_policy as policy
import magic_tasks as tasks
import magic_works as works
from reward_wallet import account_snapshot
from test_magic_tasks import house, scripted
from test_magic_works import painting


class Household(unittest.TestCase):
    a = ("a", "画家", 0, 3)
    b = ("b", "作者", 0, 3)
    parent = ("p", "家长", 1, 3)

    @classmethod
    def setUpClass(cls):
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.template = Path(folder.name) / "family.sqlite3"
        with patch.dict(os.environ, MATHATLAS_MAGIC="1"):
            lan.initialize(cls.template)
        with closing(lan.connect(cls.template)) as db, db:
            db.executemany("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',3)",
                           [a[:2] for a in (cls.a, cls.b, cls.parent)])
            db.execute("INSERT INTO administrators(owner) VALUES('p')")
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            db.executemany("INSERT INTO magic_guardians VALUES(?,'p',?)",
                           [(uid, scope) for uid in ("a", "b") for scope in policy.SCOPES])

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = self.root / "home.sqlite3"
        self.enterContext(patch.dict(os.environ, MATHATLAS_MAGIC="1", MATHATLAS_MAGIC_SD_MODEL="abcdef1234"))
        self.wire = self.enterContext(patch("magic_providers.request", side_effect=scripted))
        with closing(lan.connect(self.template)) as source, closing(lan.connect(self.path)) as db:
            source.backup(db)
        self.db = self.enterContext(closing(lan.connect(self.path)))

    def shadow(self):
        accounting.enable(self.db, self.path)
        self.addCleanup(accounting._observed.discard, self.path.resolve())
        self.db.close()
        self.db = self.enterContext(closing(lan.connect(self.path)))

    def configure(self, owner="a", **overrides):
        values = policy.settings(self.db, owner)
        values.update(rewards=True)
        values.update(overrides)
        return policy.configure(self.db, "p", owner, values)

    @staticmethod
    def lease(db, account, client="screen"):
        session = policy.session(db, account, dict(action="open", client=client))
        return dict(client=client, generation=session["generation"])

    @staticmethod
    def act(db, account, action, request, **data):
        return magic_api.student(db, account, "works",
                                 dict(owner=account[0], action=action, request=request, **data), True)

    def save(self, request, y=25, *, document=None, account=None, lease=None, db=None, **data):
        db = db or self.db
        account = account or self.a
        return self.act(db, account, "save", request, document=document or painting(y),
                        title="作品", mode="free", **(lease or self.lease(db, account)), **data)

    def test_A_and_B_admission_and_separate_learning_slots(self):
        day = homework.today()
        with self.db:
            self.db.execute("UPDATE park_settings SET entertainment=0")
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('b',?,'p')", (day,))
        for account in (self.a, self.b):
            self.configure(account[0])
            with self.assertRaises(Invalid):
                self.lease(self.db, account)
        # Existing A admission counts distinct submitted questions, including incorrect answers.
        local = date.today().isoformat()
        with self.db:
            for i in range(1, 6):
                record = dict(id=f"basic-{local}-3-{i}", key="daily-3-" + local, day=local, grade=3, ok=False)
                self.db.execute("INSERT INTO progress(owner,name,value,stamp) VALUES('a',?,?,?)",
                                (f"attempt:{i}", json.dumps(record), str(i)))
            self.assertTrue(growth_trial.settle_learning(self.db,"b",3,"learn:1",day,5,4,{}))
        self.shadow()
        for a in (self.a, self.b):
            before = account_snapshot(self.db, a[0])
            self.save("entry", account=a)
            after = account_snapshot(self.db, a[0])
            self.assertEqual([after[k] - before[k] for k in ("points","xp","attempts","correct")], [1,1,0,0])
            for grade in (0, 3):
                self.assertEqual(accounting.compare(self.db,a[0],grade), {})
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            self.assertTrue(growth_trial.settle_learning(self.db,"b",3,"learn:2",day,5,4,{}))
            self.assertIsNone(growth_trial.settle_learning(self.db,"b",3,"learn:3",day,5,4,{}))
        self.assertEqual(self.db.execute("SELECT count(ledger) FROM growth_trial_claims").fetchone(), (2,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_checkins").fetchone(), (0,))
        self.assertEqual(accounting.compare(self.db,"b",0), {})

    def test_zero_disabled_xp_only_no_catch_up_or_reset_by_deletion(self):
        self.assertFalse(policy.settings(self.db, "a")["rewards"])
        self.assertEqual(self.save("disabled")["reward"]["points"], 0)
        self.configure(points=0, xp=0)
        self.assertEqual(self.save("zero", 44)["reward"]["xp"], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_claims").fetchone(), (0,))
        self.configure(points=0, xp=10)
        self.assertFalse(self.save("clone")["reward"])
        self.assertFalse(self.save("clone-zero", 44)["reward"])
        item = self.save("xp", 60)["work"]
        self.act(self.db, self.a, "delete", "erase", id=item["id"], revision=item["revision"])
        self.configure(points=10, xp=10)
        self.assertEqual(self.save("changed", 72)["reward"]["points"], 0)
        tomorrow = (date.fromisoformat(homework.today()) + timedelta(days=1)).isoformat()
        with patch.object(policy,"today",return_value=tomorrow):
            self.assertFalse(self.save("redraw", 60)["reward"])
            self.assertEqual(self.save("new", 90)["reward"]["points"], 10)
        self.assertEqual(self.db.execute("""SELECT points,earned_delta,xp,stars FROM family_ledger
                              WHERE title='神笔马良' ORDER BY id""").fetchall(), [(0,0,10,0),(10,10,10,0)])
        for k in ("points","xp"):
            for value in (-1, 11):
                with self.assertRaises(Invalid):
                    self.configure(**{k:value})

    def test_account_thresholds_shadow_and_correction(self):
        self.shadow()
        self.configure()
        day = date.fromisoformat(homework.today())
        for i, threshold in enumerate((20,100,500)):
            new_day = (day + timedelta(days=i)).isoformat()
            extra = threshold - 1 - account_snapshot(self.db,"a")["earnedPoints"]
            with self.db:
                family_growth.ledger(self.db,"a","p",new_day,"家庭活动","合成样本",extra,3)
            before = account_snapshot(self.db,"a")
            with patch.object(policy,"today",return_value=new_day):
                self.save(f"day{i}", 30 + i * 20)
            after = account_snapshot(self.db,"a")
            self.assertEqual(after["earnedPoints"], threshold)
            self.assertEqual(after["stars"] - before["stars"], 10)
            self.assertEqual(after["ledgerStars"], 0)
            self.assertEqual(accounting.compare(self.db,"a",0), {})
            self.assertEqual(accounting.compare(self.db,"a",3), {})
        # Apply a household correction to the other activity, leaving the original receipt intact.
        with self.db:
            family_growth.ledger(self.db,"a","p",new_day,"家庭活动","更正",-1,3)
        self.assertEqual(account_snapshot(self.db,"a")["stars"], after["stars"] - 10)
        self.assertEqual(accounting.compare(self.db,"a",0), {})
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_claims").fetchone(), (3,))

    def test_ten_generated_variations_and_copies_never_claim_original_reward(self):
        self.configure(vision=True, beautify=True, daily=10)
        item = self.save("source",document=house())["work"]  # No brush evidence.
        self.act(self.db, self.a, "copy", "copy", id=item["id"], revision=item["revision"])
        self.act(self.db, self.a, "rename", "rename", id=item["id"], revision=item["revision"], title="新名字")
        for i in range(10):
            result = tasks.write(self.db,self.a,dict(action="submit",kind="beautify",engine="palette",
                work=item["id"],version=1,request=f"create{i}",style=("hand","cartoon","book","watercolor")[i%4],
                strength=("light","creative","bold")[i//4],subject="房子"))
            self.assertTrue(tasks.run_one(self.db))
            adopted = self.act(self.db,self.a,"adopt",f"save{i}",task=result["task"]["id"])
            self.assertFalse(adopted["reward"])
        self.assertEqual(tasks.read(self.db,"a",{})["usage"]["usedToday"],10)
        self.assertEqual(policy.progress(self.db,"a")["badges"], ["妙笔生花"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone(),(0,))
        self.assertEqual(self.save("first-real")["reward"]["points"],1)

    def test_promotion_while_encoding_rejects_stale_session_and_keeps_one_wallet(self):
        self.shadow()
        self.configure()
        first = self.save("first")["work"]
        lease = self.lease(self.db, self.a)
        prepare = works._prepare
        def promote(*args):
            result = prepare(*args)
            with closing(lan.connect(self.path)) as parent, parent:
                parent.execute("UPDATE users SET grade=4 WHERE id='a'")
            return result
        with patch.object(works, "_prepare", side_effect=promote):
            with self.assertRaises(Invalid) as conflict:
                self.save("racing", 55, lease=lease)
        self.assertEqual(conflict.exception.status, 409)
        promoted = (*self.a[:3], 4)
        with self.assertRaises(Invalid):
            self.save("old-lease", 55, account=promoted, lease=lease)
        self.assertEqual(self.save("second", 55, account=promoted)["reward"]["points"], 0)
        self.assertTrue(works.image(self.db,"a",first["id"],1))
        tomorrow = (date.fromisoformat(homework.today()) + timedelta(days=1)).isoformat()
        with patch.object(policy,"today",return_value=tomorrow):
            self.save("third", 85, account=promoted)
        self.assertEqual(self.db.execute("SELECT grade FROM family_ledger ORDER BY id").fetchall(), [(3,), (4,)])
        self.assertEqual(account_snapshot(self.db,"a")["points"], 2)
        for grade in (0,3,4):
            self.assertEqual(accounting.compare(self.db,"a",grade), {})

    def test_shadow_failure_rolls_back_images_versions_and_claim_together(self):
        self.shadow()
        self.configure()
        lease = self.lease(self.db, self.a)
        with patch.object(accounting, "flush", side_effect=sqlite3.OperationalError("test rollback")):
            with self.assertRaises(sqlite3.OperationalError):
                self.save("retry", lease=lease)
        for table in ("magic_works","magic_assets","magic_claims","magic_originals","family_ledger","growth_dirty"):
            self.assertEqual(self.db.execute(f"SELECT count(*) FROM {table}").fetchone(), (0,), table)
        self.assertFalse(list((works.private_dir(self.db) / "objects").iterdir()))
        self.assertEqual(self.save("retry", lease=lease)["reward"]["points"], 1)
        self.assertEqual(accounting.compare(self.db,"a",0), {})

    def test_two_devices_two_students_learning_and_guardian_read(self):
        self.configure(points=7, xp=2)
        self.configure("b", points=3, xp=4)
        self.shadow()
        sessions = [self.lease(self.db, account, f"device{i}") for i,account in enumerate((self.a,self.a,self.b))]
        start = threading.Barrier(5, timeout=20)
        def compete(i):
            with closing(lan.connect(self.path)) as db:
                start.wait()
                if i == 3:
                    with db:
                        family_growth.ledger(db,"a","p",homework.today(),"学习活动","合成样本",2,3)
                    return
                if i == 4:
                    with db:
                        db.execute("BEGIN")
                        return magic_api.admin(db,self.parent,"settings",dict(owner="a"),False)["policy"]["points"]
                result = self.save(f"screen{i}", y=25+i*15, account=self.b if i==2 else self.a,
                                   lease=sessions[i], db=db)
                return result["reward"]["points"]
        with ThreadPoolExecutor(5) as pool:
            values = list(pool.map(compete, range(5)))
        self.assertEqual(sorted(values[:2]), [0,7])
        self.assertEqual(values[2:], [3,None,7])
        self.assertEqual(account_snapshot(self.db,"a")["points"], 9)
        self.assertEqual(account_snapshot(self.db,"b")["points"], 3)
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_claims").fetchone(), (2,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM magic_works").fetchone(), (3,))
        for uid in ("a","b"):
            self.assertEqual(accounting.compare(self.db,uid,0), {})
        self.assertFalse(self.db.execute("PRAGMA foreign_key_check").fetchall())

    def generate(self):
        self.configure(vision=True, beautify=True)
        item = self.save("drawing", document=house())["work"]
        def submit(engine, style):
            task = tasks.write(self.db, self.a, dict(action="submit", kind="beautify", engine=engine,
                 work=item["id"], version=item["version"], request=style, style=style,
                 strength="light", subject="房子"))["task"]
            return task["id"]
        completed = submit("palette","book")
        self.assertTrue(tasks.run_one(self.db))
        adopted = self.act(self.db,self.a,"adopt","adopt",task=completed)["work"]
        pending = submit("img2img","hand")
        self.assertTrue(tasks.run_one(self.db))
        queued = submit("palette","cartoon")
        return item, adopted, completed, pending, queued

    def test_joint_backup_and_archive_restore_references_permissions_and_budget(self):
        self.shadow()
        self.configure(vision=True, beautify=True)
        self.save("original")
        item, adopted, completed, pending, queued = self.generate()
        policy.assign(self.db, "家长","画家",["manage","view"])
        usage = tasks.read(self.db,"a",{})["usage"]
        self.assertEqual((usage["usedToday"],usage["reservedToday"]), (1,2))
        raw = tasks.asset(self.db,"a",dict(id=completed))[1]
        preview = tasks.preview(self.db,"a",pending)[1]
        wallet = account_snapshot(self.db,"a")
        expected = {r[0]:r[1] for r in self.db.execute("SELECT state,count(*) FROM magic_tasks GROUP BY state")}
        self.assertEqual(expected, dict(Completed=1,Pending=1,Queued=1))
        self.db.close()
        backup = self.root / "snapshot"
        report = magic_backup.backup(self.path,backup,stopped=True)
        self.assertEqual(report, magic_backup.verify(backup))
        self.assertEqual(len(list((backup / (self.path.name+".magic") / "tasks").iterdir())), 2)
        candidate = self.root / "restore"
        shutil.copytree(backup, candidate)
        target = candidate / self.path.name
        self.assertEqual(magic_backup.verify(candidate), report)
        self.wire.reset_mock()
        with patch.dict(os.environ, MATHATLAS_MAGIC="archive"):
            lan.initialize(target)
            with closing(lan.connect(target)) as db:
                self.assertTrue(magic_api.summary(db,"a")["archive"])
                self.assertEqual(account_snapshot(db,"a"), wallet)
                self.assertEqual(accounting.compare(db,"a",0), {})
                self.assertEqual(tasks.read(db,"a",{})["usage"], usage)
                self.assertEqual(tasks.asset(db,"a",dict(id=completed))[1], raw)
                self.assertEqual(tasks.preview(db,"a",pending)[1], preview)
                self.assertEqual(works.image(db,"a",adopted["id"],1), raw)
                self.assertEqual(tasks.read(db,"a",dict(action="detail",id=queued))["task"]["state"], "Queued")
                with self.assertRaises(Invalid):
                    magic_api.admin(db,self.parent,"preview",dict(owner="a",id=pending),False)
                self.act(db,self.a,"delete","delete",id=item["id"],revision=item["revision"])
                tasks.cleanup(db)
                self.assertEqual(works.image(db,"a",adopted["id"],1), raw)
                self.assertFalse(tasks.read(db,"a",{})["tasks"])
                after = tasks.read(db,"a",{})["usage"]
                self.assertEqual((after["usedToday"],after["reservedToday"]), (1,0))
                self.assertFalse(list((works.private_dir(db) / "tasks").iterdir()))
                self.assertEqual(account_snapshot(db,"a"),wallet)
                self.assertFalse(db.execute("PRAGMA foreign_key_check").fetchall())
        self.wire.assert_not_called()
        updated = self.root / "after-delete"
        magic_backup.backup(target,updated,stopped=True)
        self.assertFalse((updated / (target.name + ".magic") / "tasks").exists())
        self.assertEqual(magic_backup.verify(backup), report)

    def test_backup_never_certifies_incomplete_review_or_active_writer(self):
        _, _, _, pending, _ = self.generate()
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            with self.assertRaises(sqlite3.OperationalError):
                magic_backup.backup(self.path,self.root/"busy",stopped=True)
        self.assertFalse((self.root/"busy"/"manifest.json").exists())
        with self.db:
            self.db.execute("UPDATE magic_tasks SET object_key=NULL,bytes=0,content_hash=NULL WHERE id=?", (pending,))
        with self.assertRaises(ValueError):
            magic_backup.backup(self.path,self.root/"incomplete",stopped=True)
        self.assertFalse((self.root/"incomplete"/"manifest.json").exists())
