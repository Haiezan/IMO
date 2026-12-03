import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from uuid import uuid4

import family_growth as family
import family_planner
from family_overview import level_progress
import lan
from tools.backup_family import backup


class FamilyGrowthTests(unittest.TestCase):
    passed = dict(verdict="pass", score=85, feedback="符合任务要求", writing=None)
    failed = dict(verdict="fail", score=43, feedback="漏了一项", writing=None)
    uncertain = dict(verdict="uncertain", score=None, feedback="模型暂不可用", writing=None)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "family.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'00',X'00')",
                                [(user,user) for user in ("adult","child","sibling")])
            self.db.execute("INSERT INTO administrators VALUES('adult')")
        self.adult = ("adult","adult",1,3)
        self.child = ("child","child",0,3)
        self.sibling = ("sibling","sibling",0,3)
        self.day = "2026-11-30"
        self.clock = patch.object(family,"today",return_value=self.day)
        self.clock.start()
        self.addCleanup(self.clock.stop)
        scoring = patch("family_assessment.assess", return_value=self.passed)
        self.model = scoring.start()
        self.addCleanup(scoring.stop)

    def command(self, who, command, status=200, *, upload=None, **fields):
        data = {"action":command,"requestId":uuid4().hex,**fields}
        if who[2] and "owners" not in fields:
            data.setdefault("owner","child")
        code, result = family.write(self.db,who,data,media=upload)
        self.assertEqual(code,status,result)
        return result

    def snapshot(self, who=None, **params):
        code, data = family.read(self.db,who or self.child,params)
        self.assertEqual(code,200,data)
        return data

    def task_fields(self, **values):
        fields = dict(title="收拾书桌",condition="把三件文具放回笔袋",category="chore",difficulty=2,
                      minutes=5,startDay=self.day,repeat="daily",review=False)
        return {**fields, **values}

    def task(self, **values):
        self.command(self.adult,"createTask",**self.task_fields(**values))
        return self.db.execute("SELECT max(id) FROM family_tasks").fetchone()[0]

    def test_batch_roster_and_suggestions_are_parent_only_and_include_all_real_children(self):
        names = [f"kid-{n:02}" for n in range(30)]
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'00',X'00',4)",
                                [(name, name) for name in names])
            self.db.execute("INSERT INTO account_labels VALUES('sibling')")
        self.assertEqual(family.read(self.db, None, {"batch": "1"})[0], 401)
        self.assertEqual(family.read(self.db, self.child, {"batch": "1"})[0], 403)
        roster = self.snapshot(self.adult, batch="1")
        self.assertEqual(roster["today"], self.day)
        owners = [row["id"] for row in roster["children"]]
        self.assertEqual(owners, ["child", *names])
        self.assertEqual(roster["children"][-1], dict(id=names[-1], name=names[-1], grade=4,
                                                      remaining=30, pointScale=list(family.POINTS)))
        args = dict(owners=owners, prompt="每天收拾书桌", count=2)
        with patch.object(family_planner, "suggest_batch", return_value={"drafts": []}) as model:
            for action in ("suggestBatch", "createBatch"):
                self.command(self.child, action, 403, **args)
                self.assertEqual(family.write(self.db, None, {"action": action, **args})[0], 401)
                for invalid in ("adult", "sibling", "missing"):
                    self.command(self.adult, action, 404, owners=["child", invalid], tasks=[self.task_fields()])
            model.assert_not_called()
            self.command(self.adult, "suggestBatch", **args)
            self.assertEqual(model.call_args.args[:3], (self.db, "adult", [3, 4]))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_tasks").fetchone()[0], 0)
        self.command(self.adult, "createBatch", owners=owners, tasks=[self.task_fields()])
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_tasks").fetchone()[0], len(owners))

    def test_batch_tasks_have_independent_points_checkins_and_one_receipt(self):
        scale = [2, 4, 6, 8, 10]
        self.command(self.adult, "setPointScale", amounts=scale, previous=list(family.POINTS))
        tasks = [self.task_fields(points=999), self.task_fields(title="整理书包", repeat="once", review=True)]
        args = dict(owners=["child", "sibling"], tasks=tasks, requestId=uuid4().hex)
        for _ in range(2):
            self.assertEqual(self.command(self.adult, "createBatch", **args), {"ok": True})
        self.command(self.adult, "createBatch", 409, **{**args, "owners": ["child"]})
        roster = self.snapshot(self.adult, batch="1")["children"]
        self.assertEqual([row["remaining"] for row in roster], [28, 28])
        self.assertEqual(roster[0]["pointScale"], scale)
        audit = self.db.execute("SELECT target FROM admin_audit WHERE action='批量分配家庭任务' ORDER BY target")
        self.assertEqual(audit.fetchall(), [("child",), ("sibling",)])
        child = self.snapshot()["tasks"]
        sibling = self.snapshot(self.sibling)["tasks"]
        self.assertEqual([x["points"] for x in child], [4, 4])
        self.assertEqual([x["points"] for x in sibling], [5, 5])
        for task in child:
            self.checkin(task["id"])
        self.assertEqual(sorted(x["status"] for x in self.snapshot()["tasks"]), ["approved", "pending"])
        self.assertEqual(self.snapshot(self.sibling)["tasks"], sibling)
        self.assertEqual(family.wallet(self.db, "child"), (4, 4))
        self.assertEqual(family.wallet(self.db, "sibling"), (0, 0))

    def test_batch_validation_and_capacity_errors_roll_back_every_child_and_allow_retry(self):
        task = self.task_fields()
        for owners in (None, "child", [], [None], ["child", "child"]):
            self.command(self.adult, "createBatch", 400, owners=owners, tasks=[task])
        for tasks in (None, [], [task] * 11, [task, None], [task, self.task_fields(minutes=True)]):
            self.command(self.adult, "createBatch", 400, owners=["child"], tasks=tasks)
        for count in (10, 10, 9):
            self.command(self.adult, "createBatch", owners=["sibling"], tasks=[task] * count)
        args = dict(owners=["child", "sibling"], tasks=[task, task], requestId=uuid4().hex)
        error = self.command(self.adult, "createBatch", 409, **args)["error"]
        self.assertIn("sibling", error)
        self.assertEqual(self.snapshot()["tasks"], [])
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_receipts").fetchone()[0], 3)
        self.assertEqual(self.db.execute("SELECT count(*) FROM admin_audit").fetchone()[0], 3)
        self.command(self.adult, "archiveTask", owner="sibling", task=self.snapshot(self.sibling)["tasks"][0]["id"])
        self.command(self.adult, "createBatch", **args)
        self.command(self.adult, "createBatch", **args)
        self.assertEqual([r["remaining"] for r in self.snapshot(self.adult, batch="1")["children"]], [28, 0])

    def test_shared_points_exchange_and_refund_to_original_grade(self):
        task = self.task()
        self.checkin(task)
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','exchange:3:1','1','1')")
        self.assertEqual(lan.grade_wallet(self.db,"child",3)["redeemed"],1)
        self.assertEqual(self.snapshot()["summary"]["points"],0)
        self.command(self.child,"redeem",409,reward=self.reward(cost=5))
        self.command(self.child,"undo",409,task=task,day=self.day)
        qid = next(q for q,(g,_) in lan.reward_assets()[0].items() if g==3)
        record = dict(id=qid,grade=3,day=self.day,key="daily",ok=True,tryNo=1)
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','attempt:1','2',?)",(json.dumps(record),))
        self.assertEqual(self.snapshot()["summary"]["points"],10)
        self.command(self.child,"redeem",reward=self.reward(cost=10))
        self.assertEqual(self.snapshot()["summary"]["points"],0)
        redemption = self.snapshot()["redemptions"][0]["id"]
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='child'")
        self.command(self.child,"cancelReward",redemption=redemption)
        self.assertEqual(self.snapshot()["summary"]["points"],10)
        self.assertEqual(family.available_points(self.db,"child",3),10)

    def test_family_point_scale_is_scoped_and_prices_only_future_assignments(self):
        before = self.task()
        defaults = list(family.POINTS)
        changed = [2,4,6,8,10]
        self.command(self.child,"setPointScale",403,amounts=changed,previous=defaults)
        self.command(self.adult,"setPointScale",400,amounts=[3,2,9,10,11],previous=defaults)
        self.command(self.adult,"setPointScale",amounts=changed,previous=defaults)
        self.command(self.adult,"setPointScale",409,amounts=defaults,previous=defaults)
        self.assertEqual(family.point_scale(self.db,"sibling"),defaults)
        after = self.task()
        prices = dict(self.db.execute("SELECT id,points FROM family_tasks"))
        self.assertEqual((prices[before],prices[after]),(5,4))

    def reward(self, cost=5):
        self.command(self.adult,"createReward",title="选周末的家庭活动",cost=cost)
        return self.db.execute("SELECT max(id) FROM family_rewards").fetchone()[0]

    def checkin(self, task, **extra):
        if "upload" not in extra:
            extra.setdefault("note", "三件文具都收好了")
        return self.command(self.child,"checkin",task=task,day=self.day,**extra)

    def upload(self, content, mime="image/jpeg"):
        path = self.path.with_name(uuid4().hex)
        path.write_bytes(content)
        return mime, path, sha256(content).hexdigest()

    def test_checkin_requires_visible_text_or_a_server_validated_upload(self):
        task = self.task()
        for fields in ({}, {"note": ""}, {"note": " \t\n\u3000"}, {"note": "\u200b\ufeff\u034f\ufe0f\u3164\u2800"},
                       {"mediaType": "image/jpeg", "media": "fake"}):
            self.command(self.child, "checkin", 400, task=task, day=self.day, **fields)
        self.assertEqual(self.snapshot()["tasks"][0]["status"], "open")
        self.assertEqual(self.snapshot()["ledgerTotal"], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_receipts WHERE actor='child'").fetchone()[0], 0)
        self.checkin(task, note="  已收好文具  ")
        self.assertEqual(self.snapshot()["tasks"][0]["note"], "已收好文具")

    def test_checkin_upload_receipt_binds_content_type_and_text_and_undo_removes_it(self):
        task = self.task()
        content = b"test" * (256 * 1024 + 1)
        args = dict(task=task, day=self.day, note="已收好", requestId=uuid4().hex)
        for _ in range(2):
            self.command(self.child, "checkin", upload=self.upload(content), **args)
        self.assertEqual(self.db.execute("SELECT data FROM family_media").fetchone()[0], content)
        self.assertEqual(self.snapshot()["ledgerTotal"], 1)
        self.command(self.child, "checkin", 409, upload=self.upload(b"other"), **args)
        self.command(self.child, "checkin", 409, upload=self.upload(content, "image/png"), **args)
        self.command(self.child, "checkin", 409, upload=self.upload(content), **{**args, "note": "新的文字"})
        self.command(self.child, "checkin", 409, **args)
        self.command(self.child, "undo", task=task, day=self.day)
        self.command(self.child, "checkin", 400, task=task, day=self.day)
        self.command(self.child, "checkin", upload=self.upload(content), **args)
        undone = self.snapshot()["tasks"][0]
        self.assertEqual((undone["status"], undone["note"], undone["mediaType"]), ("undone", "", None))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_media").fetchone()[0], 0)
        self.assertEqual(family.wallet(self.db, "child"), (0, 0))

    def test_rejected_checkin_retains_media_until_new_evidence_is_saved_atomically(self):
        self.model.return_value = self.uncertain
        task = self.task(review=True)
        self.checkin(task, upload=self.upload(b"first"))
        pending = self.snapshot(self.adult, owner="child")["pending"][0]
        self.assertEqual((pending["note"], pending["mediaType"]), ("", "image/jpeg"))
        self.assertNotIn("data", pending)
        self.command(self.adult, "reviewTask", task=task, day=self.day, version=1, decision="reject")
        token = uuid4().hex
        self.checkin(task, status=400, note="", requestId=token)
        media = self.upload(b"second", "video/mp4")
        media[1].write_bytes(b"altered")
        self.checkin(task, status=400, upload=media, requestId=token)
        self.assertEqual(self.db.execute("SELECT data FROM family_media").fetchone()[0], b"first")
        self.assertEqual(self.snapshot()["tasks"][0]["status"], "rejected")
        media[1].write_bytes(b"second")
        self.checkin(task, upload=media, requestId=token)
        self.assertEqual(self.db.execute("SELECT mime,data FROM family_media").fetchall(), [("video/mp4", b"second")])
        self.command(self.adult, "reviewTask", task=task, day=self.day, version=3, decision="reject")
        self.checkin(task, note="重新收好了")
        pending = self.snapshot(self.adult, owner="child")["pending"][0]
        self.assertEqual((pending["note"], pending["mediaType"]), ("重新收好了", None))
        self.command(self.adult, "reviewTask", task=task, day=self.day, version=5, decision="approve")
        self.assertEqual(family.wallet(self.db, "child"), (5, 5))

    def test_legacy_empty_checkin_is_still_replayable_and_reviewable(self):
        task = self.task(review=True)
        data = dict(action="checkin", task=task, day=self.day, requestId=uuid4().hex)
        digest = sha256(json.dumps(data,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        with self.db:
            self.db.execute("DROP TABLE family_media")
            self.db.execute("ALTER TABLE family_checkins DROP COLUMN ai")
            self.db.execute("ALTER TABLE family_checkins DROP COLUMN parent")
            self.db.execute("INSERT INTO family_checkins VALUES(?,?,'','pending',1,NULL)", (task, self.day))
            self.db.execute("INSERT INTO family_receipts VALUES('child',?,?)", (data["requestId"], digest))
        family.initialize(self.db)
        self.assertEqual(family.write(self.db, self.child, data), (200, {"ok": True}))
        self.model.assert_not_called()
        pending = self.snapshot(self.adult, owner="child")["pending"][0]
        self.assertIsNone(pending["mediaType"])
        self.assertIsNone(pending["ai"])
        self.assertIsNone(pending["parent"])
        self.command(self.adult, "reviewTask", task=task, day=self.day, version=1, decision="approve")
        self.assertEqual(family.wallet(self.db, "child"), (5, 5))

    def test_only_an_ai_pass_on_an_automatic_task_can_award_without_review(self):
        for review, result in ((True, self.passed), (False, self.failed), (False, self.uncertain)):
            task = self.task(review=review)
            self.model.return_value = result
            token = uuid4().hex
            for _ in range(2):
                self.checkin(task, ai=self.passed, parent=self.passed, requestId=token)
            pending = self.snapshot(self.adult, owner="child")["pending"][-1]
            self.assertEqual((pending["task"], pending["ai"], pending["parent"]), (task, result, None))
            self.assertEqual(family.wallet(self.db, "child"), (0, 0))
            args = dict(task=task, day=self.day, version=1)
            if result == self.passed:
                self.command(self.adult, "reviewTask", 409, decision="reject", **args)
            elif result == self.failed:
                self.command(self.adult, "reviewTask", 409, decision="approve", **args)
            else:
                self.command(self.adult, "reviewTask", decision="approve", **args)
        self.assertEqual(family.wallet(self.db, "child"), (5, 5))
        self.assertEqual(self.model.call_count, 3)

    def test_parent_correction_preserves_ai_and_adjusts_awards_only_on_status_change(self):
        task = self.task()
        writing = dict(verdict="fail", score=55, feedback="字形待改进")
        original = dict(self.passed, writing=writing)
        self.model.return_value = original
        self.checkin(task, upload=self.upload(b"photo"))
        args = dict(task=task, day=self.day, version=1, assessment=self.failed, requestId=uuid4().hex)
        for _ in range(2):
            self.command(self.adult, "correctAssessment", **args)
        row = self.snapshot()["tasks"][0]
        self.assertEqual((row["status"], row["ai"], row["parent"], row["mediaType"]),
                         ("rejected", original, self.failed, "image/jpeg"))
        self.assertEqual(family.wallet(self.db, "child"), (0, 0))
        self.command(self.adult, "correctAssessment", 409, **{**args, "requestId": uuid4().hex})
        result = dict(self.passed, score=60, writing=writing)
        self.command(self.adult, "correctAssessment", task=task, day=self.day, version=2, assessment=result)
        with patch.object(family, "today", return_value="2026-12-01"):
            self.command(self.adult, "correctAssessment", task=task, day=self.day, version=3, assessment=self.passed)
        self.assertEqual(self.db.execute("SELECT approvedOn FROM family_checkins").fetchone()[0], self.day)
        self.assertEqual(family.wallet(self.db, "child"), (5, 5))
        self.assertEqual([r["points"] for r in self.snapshot()["ledger"]], [5, -5, 5])
        self.assertEqual(self.snapshot()["tasks"][0]["ai"], original)
        audit = self.db.execute("SELECT actor,target,detail FROM admin_audit WHERE action='修正家庭打卡评分' ORDER BY id").fetchall()
        self.assertEqual(len(audit), 3)
        self.assertEqual(audit[0][:2], ("adult", "child"))
        self.assertIn("85", audit[0][2])
        self.assertIn("43", audit[0][2])
        self.assertNotIn(writing["feedback"], audit[0][2])

    def test_correction_requires_valid_scores_owner_and_version_and_resubmission_resets_it(self):
        task = self.task(review=True)
        self.checkin(task)
        args = dict(task=task, day=self.day, version=1)
        self.command(self.child, "correctAssessment", 403, assessment=self.passed, **args)
        self.command(self.adult, "correctAssessment", 404, owner="sibling", assessment=self.passed, **args)
        for invalid in (None, self.uncertain, dict(self.passed, score=59), dict(self.failed, score=60),
                        dict(self.passed, score=101), dict(self.failed, score=True), dict(self.failed, feedback="好"*301),
                        dict(self.passed, writing=[]), dict(self.passed, writing=dict(verdict="fail", score=-1))):
            self.command(self.adult, "correctAssessment", 400, assessment=invalid, **args)
        self.command(self.adult, "correctAssessment", assessment=self.failed, **args)
        self.assertEqual(self.snapshot()["tasks"][0]["status"], "rejected")
        self.model.return_value = self.uncertain
        self.checkin(task, version=2)
        pending = self.snapshot(self.adult, owner="child")["pending"][0]
        self.assertEqual((pending["ai"], pending["parent"]), (self.uncertain, None))
        self.command(self.adult, "correctAssessment", assessment=self.passed, **{**args, "version": 3})
        self.assertEqual(family.wallet(self.db, "child"), (5, 5))

    def test_parent_can_page_and_correct_reviewed_checkins_from_previous_months(self):
        first = self.task(repeat="once")
        self.checkin(first, upload=self.upload(b"photo"))
        self.command(self.adult, "archiveTask", task=first)
        for _ in range(25):
            self.checkin(self.task(repeat="once"))
        self.checkin(self.task(review=True, repeat="once"))
        self.command(self.sibling, "checkin", task=self.task(owner="sibling"), day=self.day, note="收好")
        with patch.object(family, "today", return_value="2027-01-01"):
            params = dict(owner="child", checkinScope="all")
            self.assertNotIn("checkins", self.snapshot(self.child, **params))
            self.assertNotIn("checkins", self.snapshot(self.adult, owner="child"))
            initial = self.snapshot(self.adult, **params)
            self.assertEqual((initial["checkinTotal"], initial["reviewTotal"], initial["tasks"]), (26, 1, []))
            self.assertEqual(len(initial["checkins"]), 25)
            row, = self.snapshot(self.adult, checkinPage="2", **params)["checkins"]
            self.assertEqual((row["task"], row["day"], row["mediaType"], row["ai"]),
                             (first, self.day, "image/jpeg", self.passed))
            self.command(self.adult, "correctAssessment", task=row["task"], day=row["day"],
                         version=row["version"], assessment=self.failed)
            row, = self.snapshot(self.adult, checkinPage="2", **params)["checkins"]
            self.assertEqual((row["status"], row["parent"], row["version"]), ("rejected", self.failed, 2))

    def test_spent_award_blocks_correction_and_retry_reverses_original_grade(self):
        task = self.task()
        self.checkin(task)
        self.command(self.child, "redeem", reward=self.reward())
        args = dict(task=task, day=self.day, version=1, assessment=self.failed, requestId=uuid4().hex)
        self.command(self.adult, "correctAssessment", 409, **args)
        row = self.snapshot()["tasks"][0]
        self.assertEqual((row["status"], row["version"], row["parent"]), ("approved", 1, None))
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='child'")
        self.command(self.child, "cancelReward", redemption=self.snapshot()["redemptions"][0]["id"])
        self.command(self.adult, "correctAssessment", **args)
        self.assertEqual(family.available_points(self.db, "child", 3), 0)
        self.assertEqual(family.wallet(self.db, "child"), (0, 0))

    def test_spent_milestone_stars_block_reversal_even_if_points_are_available(self):
        task = self.task()
        self.checkin(task)
        with patch("reward_wallet.growth_rules", return_value={"test":[("award", "points", 5)]}):
            with self.db:
                self.db.execute("INSERT INTO progress VALUES('child','flightrevive:4:1','1','1')")
            self.assertEqual(family.wallet(self.db, "child"), (5, 5))
            self.command(self.adult, "correctAssessment", 409, task=task, day=self.day,
                         version=1, assessment=self.failed)
            self.assertEqual(self.snapshot()["ledgerTotal"], 1)
            self.assertEqual(self.snapshot()["tasks"][0]["status"], "approved")

    def test_checkin_revalidates_version_after_unlocked_inference_even_on_older_clients(self):
        task = self.task()
        self.checkin(task, status=400, note="")
        self.model.assert_not_called()

        def another_submission(db, *args):
            self.assertFalse(db.in_transaction)
            with closing(lan.connect(self.path)) as other, patch("family_assessment.assess", return_value=self.passed):
                for action in ("checkin", "undo"):
                    data = dict(action=action, task=task, day=self.day, note="收拾好了", requestId=uuid4().hex)
                    self.assertEqual(family.write(other, self.child, data)[0], 200)
            return self.passed

        self.model.side_effect = another_submission
        self.checkin(task, status=409)
        record = self.snapshot()["tasks"][0]
        self.assertEqual((record["status"], record["ai"], record["parent"]), ("undone", None, None))
        self.assertEqual(family.wallet(self.db, "child"), (0, 0))

    def test_permissions_categories_and_server_owned_points(self):
        for category in family.CATEGORIES:
            self.task(category=category,points=999,xp=999)
        self.assertEqual(len(self.snapshot()["tasks"]),10)
        for task in self.snapshot()["tasks"]:
            self.assertEqual((task["points"],task["status"]),(5,"open"))
        self.command(self.child,"createTask",403,title="x")
        self.command(self.child,"reviewTask",403,task=1)
        self.command(self.sibling,"checkin",404,task=1,day=self.day)
        self.command(self.sibling,"checkin",403,task=1,day=self.day,owner="child")
        self.assertEqual(family.read(self.db,self.child,{"owner":"sibling"})[0],403)
        self.assertEqual(family.read(self.db,None,{})[0],401)
        self.command(self.adult,"createReward",404,owner="adult",title="x",cost=1)
        self.checkin(1,points=999,xp=999)
        self.assertEqual(family.wallet(self.db,"child"),(5,5))
        self.assertEqual(family.wallet(self.db,"sibling"),(0,0))
        self.assertEqual(self.snapshot(self.sibling)["ledger"],[])

    def test_input_limits_rollback_on_failure(self):
        self.command(self.adult,"createTask",400,title=" ")
        self.command(self.adult,"createReward",400,title="活动",cost=True)
        self.command(self.adult,"createReward",400,title="活动",cost=-(2**80))
        self.command(self.adult,"createReward",400,title=chr(0xD800),cost=2)
        task = self.task()
        self.checkin(task,status=400,note="字"*301)
        self.command(self.child,"checkin",409,task=task,day="2026-11-29")
        self.command(self.child,"checkin",400,task=task,day="tomorrow")
        self.command(self.child,"checkin",400,task=task,day=self.day,requestId="x")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM family_receipts").fetchone()[0],1)
        self.assertEqual(self.snapshot()["summary"]["xp"],0)
        for key,value in (("period","year"),("ledgerPage",-1),("redemptionPage","1e8")):
            self.assertEqual(family.read(self.db,self.child,{key:value})[0],400)

    def test_checkin_idempotency_and_reverse(self):
        task = self.task()
        token = uuid4().hex
        self.checkin(task,requestId=token,note="三样都收好了",version=0)
        self.checkin(task,requestId=token,note="三样都收好了",version=0)
        self.checkin(task,status=409,requestId=token,note="另一份请求")
        self.checkin(task,status=409)
        self.command(self.child,"undo",task=task,day=self.day,version=1)
        self.checkin(task,requestId=token,note="三样都收好了",version=0)
        data = self.snapshot()
        self.assertEqual((data["summary"]["points"],data["summary"]["xp"],data["ledgerTotal"]),(0,0,2))
        self.checkin(task,version=2)
        self.command(self.child,"undo",409,task=task,day=self.day,version=1)
        self.assertEqual(family.wallet(self.db,"child"),(5,5))

    def test_review_rejection_retry_and_approval_across_midnight(self):
        self.model.side_effect = [self.failed, self.passed]
        task = self.task(review=True,repeat="once")
        self.checkin(task,note="读给家长听")
        self.assertEqual(family.wallet(self.db,"child"),(0,0))
        self.command(self.adult,"reviewTask",task=task,day=self.day,version=1,decision="reject")
        self.checkin(task,note="已完成")
        self.command(self.adult,"reviewTask",409,task=task,day=self.day,version=1,decision="approve")
        with patch.object(family,"today",return_value="2026-12-01"):
            pending = self.snapshot(self.adult,owner="child")["pending"][0]
            self.assertEqual((pending["version"],pending["note"]),(3,"已完成"))
            self.command(self.adult,"reviewTask",task=task,day=self.day,version=3,decision="approve")
            self.command(self.child,"undo",409,task=task,day=self.day)
            data = self.snapshot()
        self.assertEqual((data["ledger"][0]["day"],data["achievements"][0]["unlockedOn"]),("2026-12-01","2026-12-01"))
        self.assertEqual(data["summary"]["streak"],1)
        self.assertEqual(data["summary"]["completedToday"],0)
        self.assertEqual(sum(r["completed"] for r in data["trend"]),1)
        self.assertEqual([(r["day"],r["xp"],r["totalXp"]) for r in data["trend"][-2:]],
                         [("2026-11-30",0,0),("2026-12-01",5,5)])
        self.assertEqual(self.snapshot()["tasks"][0]["status"],"approved")

    def test_reward_hold_cancel_reject_fulfill_and_xp_level(self):
        for _ in range(2):
            self.checkin(self.task(difficulty=5))
        reward = self.reward(30)
        self.command(self.child,"redeem",reward=reward)
        self.command(self.child,"redeem",409,reward=reward)
        self.command(self.child,"undo",409,task=1,day=self.day)
        data = self.snapshot()
        self.assertEqual((data["summary"]["points"],data["summary"]["level"],data["summary"]["xp"]),(0,2,30))
        first = data["redemptions"][0]["id"]
        self.command(self.sibling,"cancelReward",404,redemption=first)
        self.command(self.child,"cancelReward",redemption=first)
        self.command(self.adult,"reviewReward",409,redemption=first,decision="fulfilled")
        self.command(self.child,"redeem",reward=reward)
        second = self.snapshot()["redemptions"][0]["id"]
        self.command(self.adult,"reviewReward",redemption=second,decision="rejected")
        self.command(self.child,"redeem",reward=reward)
        third = self.snapshot()["redemptions"][0]["id"]
        self.command(self.adult,"archiveReward",reward=reward)
        self.command(self.adult,"reviewReward",redemption=third,decision="fulfilled")
        self.command(self.child,"redeem",404,reward=reward)
        data = self.snapshot()
        self.assertEqual(data["rewards"],[])
        self.assertEqual([r["status"] for r in data["redemptions"]],["fulfilled","rejected","cancelled"])
        self.assertEqual((sum(e["points"] for e in data["ledger"]),sum(e["xp"] for e in data["ledger"])),(0,30))

    def test_two_devices_with_one_balance(self):
        self.checkin(self.task())
        rewards = [self.reward(),self.reward()]
        gate = threading.Barrier(2)
        def buy(reward):
            with closing(lan.connect(self.path)) as db:
                gate.wait(5)
                return family.write(db,self.child,dict(action="redeem",reward=reward,requestId=uuid4().hex))[0]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(buy,rewards)),[200,409])
        self.assertEqual(family.wallet(self.db,"child"),(0,5))
        self.assertEqual(len(self.snapshot()["redemptions"]),1)

    def test_parallel_checkin_and_replay_never_double_credit(self):
        task = self.task()
        gate = threading.Barrier(2)
        command = dict(action="checkin",task=task,day=self.day,note="已收好",requestId=uuid4().hex)
        def submit(_):
            with closing(lan.connect(self.path)) as db:
                gate.wait(5)
                return family.write(db,self.child,command)[0]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(submit,[1,2])),[200,200])
        self.assertEqual(self.snapshot()["ledgerTotal"],1)

    def test_busy_writer_is_retryable_and_keeps_balance(self):
        task = self.task()
        self.db.execute("PRAGMA busy_timeout=1")
        token = uuid4().hex
        with closing(lan.connect(self.path)) as busy, busy:
            busy.execute("BEGIN IMMEDIATE")
            self.checkin(task,status=503,requestId=token)
            self.assertEqual(family.wallet(self.db,"child"),(0,0))
        self.checkin(task,requestId=token)
        self.assertEqual(family.wallet(self.db,"child"),(5,5))

    def test_period_archive_history_and_streak(self):
        task = self.task()
        once = self.task(repeat="once",startDay="2026-12-02")
        self.checkin(task)
        week = self.snapshot(period="week")
        self.assertEqual(len(week["tasks"]),8)
        self.assertEqual(len(week["trend"]),7)
        self.assertEqual(len(self.snapshot(period="month")["trend"]),30)
        self.command(self.adult,"archiveTask",task=task)
        self.assertEqual(self.snapshot()["tasks"][0]["status"],"approved")
        with patch.object(family,"today",return_value="2026-12-02"):
            data = self.snapshot()
            self.assertEqual([(t["id"],t["status"]) for t in data["tasks"]],[(once,"open")])
            self.assertEqual((data["summary"]["streak"],data["summary"]["xp"]),(0,5))
            self.assertEqual(data["achievements"][0]["unlockedOn"],self.day)

    def test_ledger_pagination_initialization_preserves_old_records(self):
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','grade','1','3')")
        for _ in range(26):
            self.checkin(self.task())
        family.initialize(self.db)
        family.initialize(self.db)
        self.assertEqual(self.db.execute("SELECT value FROM progress WHERE name='grade'").fetchone(),("3",))
        first, second = self.snapshot(), self.snapshot(ledgerPage="2")
        self.assertEqual((first["ledgerTotal"],len(first["ledger"]),len(second["ledger"])),(26,25,1))
        self.assertNotIn(second["ledger"][0]["id"],{e["id"] for e in first["ledger"]})
        self.assertEqual(next(b for b in first["achievements"] if b["key"]=="chore")["unlockedOn"],self.day)

    def test_level_thresholds(self):
        for xp, expected in ((0,1),(29,1),(30,2),(89,2),(90,3),(299,4),(300,5),(449,5),(450,6),(1200,11)):
            level, start, end = level_progress(xp)
            self.assertEqual(level,expected)
            self.assertLessEqual(start,xp)
            self.assertLess(xp,end)

    def test_online_backup_can_reopen_without_overwriting_source_or_previous_backup(self):
        self.checkin(self.task())
        target = self.path.with_name("snapshot.sqlite3")
        backup(self.path,target)
        with self.assertRaises(FileExistsError):
            backup(self.path,target)
        with self.assertRaises(FileExistsError):
            backup(self.path,self.path)
        self.command(self.child,"undo",task=1,day=self.day)
        with closing(lan.connect(target)) as restored:
            self.assertEqual(family.wallet(restored,"child"),(5,5))
            self.assertEqual(restored.execute("PRAGMA foreign_key_check").fetchall(),[])
        self.assertEqual(family.wallet(self.db,"child"),(0,0))

    def test_planner_no_write_overload_fallback_and_local_draft(self):
        args = dict(category="reading",available=10,activity="老师布置的课文",interests="故事",ability="可以独立完成")
        self.task(minutes=8)
        self.command(self.child,"suggest",403,**args)
        with patch.object(family_planner,"today",return_value=self.day), \
             patch.object(family_planner,"draft_with_model",side_effect=OSError) as model:
            busy = self.command(self.adult,"suggest",**args)
            self.assertIsNone(busy["draft"])
            model.assert_not_called()
            fallback = self.command(self.adult,"suggest",**{**args,"available":15})
            self.assertEqual(fallback["source"],"template")
            self.assertEqual(fallback["draft"]["minutes"],7)
        with patch.object(family_planner,"today",return_value=self.day), \
             patch.object(family_planner,"draft_with_model",return_value=("读一段课文","读给家人听")) as model:
            draft = self.command(self.adult,"suggest",**{**args,"available":15,"age":8})
            self.assertEqual(draft["source"],"ollama")
            self.assertNotIn("owner",model.call_args.args[0])
        self.assertEqual(len(self.snapshot()["tasks"]),1)
