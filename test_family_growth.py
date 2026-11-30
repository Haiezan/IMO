import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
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

    def command(self, who, command, status=200, **fields):
        data = {"action":command,"requestId":uuid4().hex,**fields}
        if who[2]:
            data.setdefault("owner","child")
        code, result = family.write(self.db,who,data)
        self.assertEqual(code,status,result)
        return result

    def snapshot(self, who=None, **params):
        code, data = family.read(self.db,who or self.child,params)
        self.assertEqual(code,200,data)
        return data

    def task(self, **values):
        fields = dict(title="收拾书桌",condition="把三件文具放回笔袋",category="chore",difficulty=2,
                      minutes=5,startDay=self.day,repeat="daily",review=False)
        self.command(self.adult,"createTask",**{**fields,**values})
        return self.db.execute("SELECT max(id) FROM family_tasks").fetchone()[0]

    def test_shared_points_exchange_and_refund_to_original_grade(self):
        task = self.task()
        self.command(self.child,"checkin",task=task,day=self.day)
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
        self.assertEqual(self.snapshot()["summary"]["points"],0)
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
        return self.command(self.child,"checkin",task=task,day=self.day,**extra)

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
        command = dict(action="checkin",task=task,day=self.day,requestId=uuid4().hex)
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
