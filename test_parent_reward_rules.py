"""Account-wide publishing, concurrent edits and a real daily check-in settlement."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from unittest import TestCase

import growth_accounting
import growth_history
import lan
import reward_rules
import test_progress_validation


class ParentRules(TestCase):
    server = test_progress_validation.HttpChecks.server
    student_server = test_progress_validation.HttpChecks.student_server
    post = test_progress_validation.HttpChecks.post

    def setUp(self):
        self.host,self.path,self.headers = self.student_server()
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')",
                                (("parent","parent"),("sibling","sibling")))
            self.db.execute("INSERT INTO administrators VALUES('parent')")
        self.parent = ("parent","parent",True,3)

    def publish(self,version,keys,**kwargs):
        return reward_rules.manage(self.db,self.parent,dict(scope="household",version=version,keys=keys,**kwargs),write=True)

    def test_atomic_batches_field_reset_zero_and_account_boundary(self):
        keys = ["math.original","checkin.daily"]
        status,first = self.publish(0,keys,changes=dict(xp=7,stars=0))
        self.assertEqual((status,first["version"]),(200,1))
        for key in keys:
            self.assertEqual(reward_rules.overrides(self.db,"sample",key),dict(xp=7,stars=0))
            self.assertEqual(reward_rules.overrides(self.db,"sibling",key),dict(xp=7,stars=0))
        for invalid in (["math.original","missing"],["math.original","math.original"]):
            self.assertEqual(self.publish(1,invalid,changes=dict(xp=0))[0],400)
        for value in (-1,1000,False,1.5,"5"):
            self.assertEqual(self.publish(1,keys,changes=dict(points=value))[0],400)
        self.assertEqual(self.publish(0,keys,reset=True)[0],409)
        self.assertEqual(self.publish(1,keys,changes=dict(stars=None))[1]["version"],2)
        self.assertEqual(reward_rules.overrides(self.db,"sample",keys[0]),dict(xp=7))
        self.assertEqual(self.publish(2,keys,reset=True)[1]["version"],3)
        self.assertEqual(self.publish(3,keys,reset=True)[1]["version"],3)
        self.assertEqual(self.db.execute("SELECT count(*) FROM household_reward_rules").fetchone()[0],0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM admin_audit WHERE action='调整成长奖励规则'").fetchone()[0],3)

    def test_concurrent_publication_from_same_version(self):
        def edit(n):
            with closing(lan.connect(self.path)) as db:
                return reward_rules.manage(db,self.parent,dict(scope="household",version=0,keys=["basic.en","basic.zh"],
                                         changes=dict(xp=n)),write=True)[0]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(edit,(7,9))),[200,409])
        self.assertEqual(reward_rules.overrides(self.db,"sample","basic.en"),reward_rules.overrides(self.db,"sample","basic.zh"))

    def test_only_textbook_budget_can_use_unlimited_points(self):
        budget = "english.budget"
        change = dict(points="unlimited")
        for keys in (["english.first"], [budget,"english.first"]):
            self.assertEqual(self.publish(0,keys,changes=change)[0],400)
        self.assertEqual(self.publish(0,[budget],changes=dict(stars="unlimited"))[0],400)
        self.assertEqual(self.publish(0,[budget],changes=dict(points=0))[0],200)
        self.assertEqual(self.publish(1,[budget],changes=change)[1]["version"],2)
        self.assertEqual(self.publish(2,[budget],changes=change)[1]["version"],2)
        self.assertEqual(reward_rules.overrides(self.db,"sibling",budget),change)
        self.assertEqual(self.publish(2,[budget],changes=dict(points=18))[0],200)
        self.assertEqual(reward_rules.overrides(self.db,"sample",budget),dict(points=18))
        self.assertEqual(self.publish(3,[budget],changes=change)[0],200)
        self.assertEqual(self.publish(4,[budget],reset=True)[0],200)
        self.assertEqual(reward_rules.overrides(self.db,"sample",budget),{})

    def test_daily_checkin_uses_all_three_amounts_once_and_preserves_history(self):
        with closing(lan.connect(self.path)) as db:
            growth_accounting.enable(db,self.path)
        change=dict(scope="household",version=0,keys=["checkin.daily"],changes=dict(points=4,xp=7,stars=3))
        self.assertIn(self.post(self.host,"/api/admin/reward-rules",change,self.headers),(401,403))
        self.assertEqual(reward_rules.manage(self.db,self.parent,change,write=True)[0],200)
        def checkin(_):
            return self.post(self.host,"/api/checkin",{"owner":"sample"},self.headers)
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(checkin,range(2))),[200,200])
        self.assertEqual(self.publish(1,["checkin.daily"],reset=True)[0],200)
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='sample'")
        self.assertEqual(checkin(0),200)
        wallet=lan.account_snapshot(self.db,"sample")
        self.assertEqual(tuple(wallet[k] for k in ("points","xp","ledgerStars")),(4,7,3))
        ledger=[row for row in growth_history.account_entries(self.db,"sample") if row["kind"]=="family"]
        self.assertEqual([(r["sourceGrade"],r["points"],r["xp"],r["stars"]) for r in ledger],[(3,4,7,3)])
        self.assertEqual(growth_accounting.compare(self.db,"sample",0),{})
        self.assertEqual(lan.account_snapshot(self.db,"sibling")["xp"],0)
