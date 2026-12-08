"""New shop contracts exercised through the same household API as old clients."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch
from uuid import uuid4

import family_growth as family
import family_shop
import lan


class FamilyShopTests(unittest.TestCase):
    day = "2026-11-30"
    adult = ("adult","adult",1,3)
    child = ("child","child",0,4)
    other = ("other","other",0,3)

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)/"family.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.enterContext(patch.object(family,"today",return_value=self.day))
        with self.db:
            for uid,name,admin,grade in (self.adult,self.child,self.other):
                self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,X'',X'',?)",(uid,name,grade))
                if admin:
                    self.db.execute("INSERT INTO administrators VALUES(?)",(uid,))
            family.ledger(self.db,"child","adult",self.day,"已确认","任务完成",30,3,xp=30)

    def cmd(self, who, action, code=200, **fields):
        if who[2]:
            fields.setdefault("owner","child")
        fields.setdefault("requestId",uuid4().hex)
        status,result = family.write(self.db,who,dict(action=action,**fields))
        self.assertEqual(status,code,result)
        return result

    def view(self, **params):
        code,data = family.read(self.db,self.child,params)
        self.assertEqual(code,200,data)
        return data

    def reward(self, title="去图书馆", cost=5, **extra):
        self.cmd(self.adult,"createReward",title=title,cost=cost,**extra)
        return self.view()["rewards"][-1]

    def test_shared_stock_and_personal_orders_limits_and_refunds(self):
        with self.db:
            family.ledger(self.db,"other","adult",self.day,"家务","完成",15,3)
        def other_view():
            return family.read(self.db,self.other,{})[1]
        # The catalog can be managed without selecting a child.
        item=dict(action="createReward",requestId=uuid4().hex,title="新书",description="选一本喜欢的书。",
                  kind="decoration",weeklyLimit=1,stock=2,cost=5)
        self.assertEqual(family.write(self.db,self.adult,item)[0],200)
        r=self.view()["rewards"][0]
        self.assertEqual(r,other_view()["rewards"][0])
        self.assertNotIn("owner",r)
        self.assertEqual(family.read(self.db,self.adult,{"catalog":"1"})[1]["rewards"][0]["description"],item["description"])
        self.cmd(self.child,"redeem",reward=r["id"],rewardVersion=1)
        second=other_view()
        self.assertEqual((second["rewards"][0]["stock"],second["rewards"][0]["pending"],second["redemptions"]),(1,0,[]))
        self.cmd(self.other,"redeem",reward=r["id"],rewardVersion=2)
        family.initialize(self.db)
        first=self.view()["redemptions"][0]
        self.cmd(self.other,"cancelReward",404,redemption=first["id"])
        self.cmd(self.adult,"reviewReward",redemption=first["id"],decision="fulfilled")
        self.assertEqual((self.view()["rewards"][0]["owned"],other_view()["rewards"][0]["owned"]),(1,0))
        self.cmd(self.other,"cancelReward",redemption=other_view()["redemptions"][0]["id"])
        self.assertEqual((self.view()["rewards"][0]["usedThisWeek"],other_view()["rewards"][0]["usedThisWeek"]),(1,0))
        self.assertEqual((other_view()["shopPoints"],self.view()["shopPoints"],self.view()["rewards"][0]["stock"]),(15,25,1))

    def test_image_edits_and_drafts_are_parent_only_and_atomic(self):
        from base64 import b64encode
        from PIL import Image
        import reward_art
        draft=dict(part="image",title="新书",kind="physical")
        self.cmd(self.child,"draftReward",403,**draft)
        self.assertEqual(family.read(self.db,self.other,{"catalog":"1"})[0],403)
        with patch.object(reward_art.LOCAL,"open",side_effect=TimeoutError):
            self.cmd(self.adult,"draftReward",503,**draft)
        self.assertEqual(self.view()["rewards"],[])
        jpeg=reward_art.jpeg_bytes(Image.new("RGB",(40,30),"navy"))
        r=self.reward(image=reward_art.JPEG_PREFIX+b64encode(jpeg).decode(),description="挑一本新书。")
        self.assertTrue(r["hasImage"])
        edit=dict(reward=r["id"],title="书",cost=5,rewardVersion=1)
        self.cmd(self.adult,"updateReward",400,**edit,image="broken")
        self.cmd(self.adult,"updateReward",**edit)
        saved=self.view()["rewards"][0]
        self.assertEqual((saved["version"],saved["hasImage"],saved["description"]),(2,1,"挑一本新书。"))
        edit["rewardVersion"]=2
        self.cmd(self.adult,"updateReward",**edit,image=None,description="")
        saved=self.view()["rewards"][0]
        self.assertEqual((saved["hasImage"],saved["description"]),(0,""))

    def test_existing_wish_and_points_follow_account_across_grade_changes(self):
        r = self.reward(kind="experience",stock=1,weeklyLimit=1,instructions="周末一起出发")
        with self.db:
            wish_id=self.db.execute("""INSERT INTO growth_wishes(owner,reward,grade,title,createdOn,status)
                VALUES('child',?,3,?,?,'active')""",(r["id"],r["title"],self.day)).lastrowid
        self.cmd(self.child,"selectWish",reward=r["id"],rewardVersion=r["version"],previousWish=wish_id)
        wish = self.view()["wish"]
        self.assertEqual(wish["id"],wish_id)
        self.assertEqual((wish["points"],wish["remaining"]), (30,0))
        self.cmd(self.other,"clearWish",403,owner="child",previousWish=wish["id"])
        self.cmd(self.child,"clearWish",409,previousWish=0)
        fields = dict(requestId=uuid4().hex,reward=r["id"],rewardVersion=r["version"],wish=wish["id"],grade=3)
        for _ in range(2):
            self.cmd(self.child,"redeem",**fields)
        snapshot = self.view(shopGrade="3")
        order = snapshot["redemptions"][0]
        self.assertEqual((order["grade"],order["cost"],order["wish"],snapshot["shopPoints"]), (4,5,wish["id"],25))
        with self.db:
            self.db.execute("UPDATE users SET grade=6 WHERE id='child'")
        self.assertEqual(self.view()["summary"]["points"],25)
        self.assertEqual(snapshot["rewards"][0]["stock"],0)
        self.cmd(self.adult,"updateReward",reward=r["id"],title="新活动",cost=10,kind="experience",
                 instructions="新约定",stock=0,weeklyLimit=1,rewardVersion=snapshot["rewards"][0]["version"])
        self.cmd(self.child,"approveReward",403,redemption=order["id"])
        self.cmd(self.adult,"approveReward",redemption=order["id"],version=1,dueDay="2026-12-07",feedback="约好了")
        saved = self.view()["redemptions"][0]
        self.assertEqual((saved["title"],saved["instructions"],saved["cost"],saved["feedback"]),("去图书馆","周末一起出发",5,"约好了"))
        self.cmd(self.child,"cancelReward",409,redemption=order["id"])
        self.cmd(self.child,"requestCancellation",redemption=order["id"],version=2)
        self.cmd(self.adult,"reviewReward",409,redemption=order["id"],decision="fulfilled",version=2)
        self.cmd(self.adult,"reviewReward",redemption=order["id"],decision="cancelled",version=3)
        self.cmd(self.adult,"reviewReward",409,redemption=order["id"],decision="cancelled",version=3)
        final = self.view(shopGrade="3")
        self.assertEqual((final["shopPoints"],final["rewards"][0]["stock"],final["summary"]["points"],final["summary"]["xp"]), (30,1,30,30))
        self.assertEqual([(l["grade"],l["points"]) for l in final["ledger"][:2]], [(4,5),(4,-5)])
        self.assertEqual(final["rewards"][0]["usedThisWeek"],0)

    def test_star_order_freezes_currency_and_refunds_once_after_grade_change(self):
        with self.db:
            family.ledger(self.db,"child","adult",self.day,"家务","确认",0,4,xp=18,stars=8)
        before=lan.account_snapshot(self.db,"child")
        reward=self.reward(currency="stars")
        fields=dict(reward=reward["id"],rewardVersion=reward["version"])
        self.cmd(self.child,"redeem",409,**fields,currency="points")
        self.cmd(self.child,"redeem",**fields,currency="stars")
        paid=lan.account_snapshot(self.db,"child")
        for key in ("xp","earnedStars","points"):
            self.assertEqual(paid[key],before[key])
        self.assertEqual(before["stars"]-paid["stars"],5)
        self.cmd(self.adult,"updateReward",**fields,title="新奖励",cost=20,currency="points")
        with self.db:
            self.db.execute("UPDATE users SET grade=5 WHERE id='child'")
        order=self.view()["redemptions"][0]
        self.assertEqual((order["currency"],order["cost"]),("stars",5))
        refund=dict(redemption=order["id"],version=1,requestId=uuid4().hex)
        for _ in range(2):
            self.cmd(self.child,"cancelReward",**refund)
        final=lan.account_snapshot(self.db,"child")
        for key in ("xp","earnedStars","points","stars"):
            self.assertEqual(final[key],before[key])

    def test_changed_wish_does_not_close_new_one_and_correction_is_audited(self):
        first,second = self.reward("窗花",kind="decoration",stock=2), self.reward("读故事")
        self.cmd(self.child,"selectWish",reward=first["id"],grade=3,previousWish=0,rewardVersion=1)
        wish = self.view()["wish"]["id"]
        self.cmd(self.child,"redeem",reward=first["id"],grade=3,rewardVersion=1,wish=wish)
        self.cmd(self.child,"selectWish",reward=second["id"],grade=3,previousWish=wish,rewardVersion=1)
        order = self.view()["redemptions"][0]["id"]
        self.cmd(self.adult,"reviewReward",redemption=order,decision="fulfilled",version=1)
        self.assertEqual(self.view()["pastWishes"][0]["id"],wish)
        self.assertEqual(self.view()["wish"]["reward"],second["id"])
        self.cmd(self.child,"redeem",409,reward=first["id"],grade=3,rewardVersion=2)
        self.cmd(self.child,"correctDelivery",403,redemption=order)
        correction=dict(redemption=order,version=2,refund=True,restock=True,reason="尚未交付")
        self.cmd(self.adult,"correctDelivery",**correction)
        self.cmd(self.adult,"correctDelivery",409,**correction)
        final=self.view(shopGrade=3)
        self.assertEqual((final["shopPoints"],final["redemptions"][0]["correction"],final["rewards"][0]["stock"]),(30,"尚未交付",2))
        self.assertEqual(final["pastWishes"][0]["correction"],"尚未交付")
        self.assertEqual(self.db.execute("SELECT count(*) FROM admin_audit WHERE action='更正奖励兑现'").fetchone(),(1,))

    def test_versioned_edits_and_weekly_limit(self):
        r = self.reward(weeklyLimit=1)
        self.cmd(self.child,"redeem",409,reward=r["id"],rewardVersion=2,grade=3)
        self.cmd(self.child,"updateReward",403,reward=r["id"])
        self.cmd(self.child,"redeem",reward=r["id"],rewardVersion=1,grade=3)
        order = self.view()["redemptions"][0]["id"]
        self.cmd(self.adult,"reviewReward",redemption=order,decision="fulfilled")
        self.cmd(self.child,"redeem",409,reward=r["id"],grade=3)
        with patch.object(family,"today",return_value="2026-12-07"):
            self.cmd(self.child,"redeem",reward=r["id"],grade=3)
        self.cmd(self.adult,"archiveReward",reward=r["id"])
        self.assertFalse(self.view()["rewards"])
        self.cmd(self.child,"redeem",404,reward=r["id"],grade=3)

    def test_legacy_pending_debit_grade_and_title_survive_reprice(self):
        r = self.reward()
        with self.db:
            old = self.db.execute("INSERT INTO family_redemptions(reward,day,status) VALUES(?,?,'pending')",
                                  (r["id"],self.day)).lastrowid
            family.ledger(self.db,"child","child",self.day,"原活动","申请兑换",-4,3,redemption=old)
            missing = self.db.execute("INSERT INTO family_rewards(owner,title,cost) VALUES('child','旧单',3)").lastrowid
            bad = self.db.execute("INSERT INTO family_redemptions(reward,day,status) VALUES(?,?,'pending')",
                                  (missing,self.day)).lastrowid
            family_shop.initialize(self.db)
            family_shop.initialize(self.db)
        self.assertEqual([(x["title"],x["grade"],x["cost"]) for x in self.view()["redemptions"]], [("旧单",None,3),("原活动",3,4)])
        self.cmd(self.child,"cancelReward",409,redemption=bad)
        self.cmd(self.child,"cancelReward",redemption=old)
        self.assertEqual(self.view(shopGrade=3)["shopPoints"],30)

    def test_pending_label_independent_of_page_and_last_stock(self):
        item = self.reward(stock=1)
        gate = Barrier(2)
        def order(_):
            with closing(lan.connect(self.path)) as db:
                gate.wait(5)
                return family.write(db,self.child,dict(action="redeem",requestId=uuid4().hex,grade=3,
                    reward=item["id"],rewardVersion=1))[0]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(order,[1,2])),[200,409])
        next_item = self.reward()
        with self.db:
            self.db.executemany("INSERT INTO family_redemptions(reward,day,status) VALUES(?,?,'fulfilled')",
                                [(next_item["id"],self.day)]*26)
        result = self.view()
        self.assertTrue(result["rewards"][0]["pending"])
        self.assertFalse(any(c["reward"]==item["id"] for c in result["redemptions"]))
        self.assertEqual(result["rewards"][0]["stock"],0)

    def test_simultaneous_orders_for_different_rewards_share_one_balance(self):
        rewards=[self.reward("拼图",20),self.reward("周末出游",20)]
        gate=Barrier(2)
        def order(fields):
            grade,reward=fields
            with closing(lan.connect(self.path)) as db:
                gate.wait(5)
                return family.write(db,self.child,dict(action="redeem",requestId=uuid4().hex,
                    reward=reward["id"],rewardVersion=1,grade=grade))[0]
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(order,zip((2,7),rewards))),[200,409])
        data=self.view()
        self.assertEqual((len(data["redemptions"]),data["summary"]["points"]),(1,10))
        bought=data["redemptions"][0]
        self.assertEqual(bought["grade"],4)
        self.cmd(self.child,"cancelReward",redemption=bought["id"])
        self.assertEqual(self.view()["shopPoints"],30)

    def test_estimate_complete_weeks_and_unknown_sources(self):
        r = self.reward(cost=101)
        self.cmd(self.child,"selectWish",reward=r["id"],rewardVersion=1,previousWish=0,grade=3)
        self.assertIsNone(self.view(wishEstimate="1")["wish"]["etaWeeks"])
        with self.db:
            for g,d in enumerate(("2026-11-02","2026-11-09","2026-11-16","2026-11-23"),start=1):
                family.ledger(self.db,"child","adult",d,"家务","任务完成",5,g,xp=5)
            self.db.execute("INSERT INTO admin_audit(stamp,actor,action,target,detail) VALUES(strftime('%s','2026-11-20'),'adult','修改年级','child','3 → 4')")
        # 101 - 30 - 4*5 = 51, typical weekly saving 5.
        self.assertEqual(self.view(wishEstimate="1")["wish"]["etaWeeks"],[11,11])
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','exchange:3:3','0','3')")
        self.assertIsNone(self.view(wishEstimate="1")["wish"]["etaWeeks"])
        self.assertIsNone(family_shop.week_range([0,0,10,15],40))
        self.assertIsNone(family_shop.week_range([1,1,10,10],40))


if __name__ == "__main__":
    unittest.main()
