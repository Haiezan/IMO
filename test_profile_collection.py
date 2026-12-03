import io
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image
import family_growth
import growth_journey
import lan
import profile_collection as wardrobe
import student_profile
from homework import today


class ProfileCollectionTests(unittest.TestCase):
    def setUp(self):
        self.path=Path(self.enterContext(tempfile.TemporaryDirectory()))/"family.db"
        lan.initialize(self.path)
        self.db=self.enterContext(closing(lan.connect(self.path)))
        for uid in ("a","b","parent"):
            self.db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,X'',X'')",(uid,uid))
        self.db.execute("INSERT INTO administrators VALUES('parent')")
        self.db.commit()
        self.a=("a","a",0,3)
        self.b=("b","b",0,3)

    def action(self,action,**values):
        return wardrobe.transact(self.db,self.a,dict(owner="a",action=action,version=0,**values))

    def test_exchange_race_and_rollback(self):
        with self.db:
            family_growth.ledger(self.db,"a","parent",today(),"体验积分","奖励",31,3,xp=7)
        def redeem(token):
            with closing(lan.connect(self.path)) as db:
                return wardrobe.transact(db,self.a,dict(owner="a",action="redeem",item="comet",requestId=token))[0]
        with patch.dict("os.environ",MATHATLAS_PROFILE_EXCHANGE="0"):
            self.assertEqual(redeem("request_1"),403)
        with patch.dict("os.environ",MATHATLAS_PROFILE_EXCHANGE="1"):
            with patch.object(wardrobe,"grant",side_effect=RuntimeError("interrupted")),self.assertRaises(RuntimeError):
                redeem("request_1")
            self.assertEqual(wardrobe.account_snapshot(self.db,"a")["points"],31)
            with ThreadPoolExecutor(max_workers=4) as pool:
                self.assertEqual(list(pool.map(redeem,["request_1","request_1","request_2","request_3"])),[200]*4)
            self.assertEqual(wardrobe.transact(self.db,self.b,dict(owner="b",action="redeem",item="comet",requestId="request_1"))[0],409)
        wallet=wardrobe.account_snapshot(self.db,"a")
        self.assertEqual((wallet["points"],wallet["earnedPoints"],wallet["xp"]),(11,31,7))
        self.assertEqual(self.db.execute("SELECT count(*) FROM profile_grants").fetchone()[0],1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger WHERE points<0").fetchone()[0],1)

    def test_honors_and_permanent_reward(self):
        self.assertEqual(self.action("frame",item="summit")[0],403)
        self.assertEqual(self.action("title",item="title:100")[0],403)
        self.assertEqual(self.action("pins",pins=["missing"])[0],403)
        key="active.days/7/0/"
        days=[(date.fromisoformat(today())-timedelta(days=i)).isoformat() for i in range(7)]
        with self.db:
            task=self.db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,
                points,review,startDay,repeat) VALUES('a','读书','记录阅读','reading',1,5,2,1,?,'daily')""",(days[-1],)).lastrowid
            self.db.executemany("""INSERT INTO family_checkins(task,day,note,status,version,approvedOn)
                VALUES(?,?,'','approved',1,?)""",[(task,day,day) for day in days])
        opened=self.action("open")[1]
        self.assertEqual(opened["summary"]["streak"],7)
        self.assertTrue(any(i["id"]=="owl" and i["owned"] for i in opened["items"]))
        self.assertTrue(any(i["id"]=="laurel" and i["owned"] for i in opened["items"]))
        self.assertEqual(self.action("pins",pins=[key])[0],200)
        with self.db:
            self.db.execute("UPDATE family_checkins SET status='undone' WHERE task=? AND day=?",(task,days[0]))
        opened=self.action("open")[1]
        self.assertFalse(any(i["kind"]=="badge" and i["used"] for i in opened["items"]))
        self.assertTrue(any(i["id"]=="laurel" and i["owned"] for i in opened["items"]))
        self.assertFalse(wardrobe.transact(self.db,self.b,dict(owner="b",action="open"))[1]["identity"]["style"]["pins"])
        self.assertEqual(wardrobe.transact(self.db,self.a,dict(owner="b",action="open"))[0],403)
        lan.initialize(self.path)
        self.assertEqual(student_profile.read(self.db,self.a)["style"]["pins"],[key])

    def test_photo_normalization_control_and_replacement(self):
        stream=io.BytesIO()
        img=Image.new("RGB",(400,320),"purple")
        exif=Image.Exif();exif[315]="private metadata"
        img.save(stream,format="JPEG",exif=exif)
        raw=stream.getvalue()
        self.assertEqual(wardrobe.change_photo(self.db,self.a,"a",0,raw)[0],403)
        with self.db: wardrobe.set_photo_access(self.db,"a",True)
        self.assertEqual(wardrobe.change_photo(self.db,self.b,"a",0,raw)[0],403)
        self.assertEqual(wardrobe.change_photo(self.db,self.a,"a",0,b"invalid")[0],415)
        self.assertEqual(wardrobe.change_photo(self.db,self.a,"a",0,bytes(wardrobe.PHOTO_LIMIT+1))[0],413)
        code,p=wardrobe.change_photo(self.db,self.a,"a",0,raw)
        self.assertEqual(code,200)
        self.assertEqual(wardrobe.change_photo(self.db,self.a,"a",0,raw)[0],409)
        data=self.db.execute("SELECT image FROM profile_photos").fetchone()[0]
        with Image.open(io.BytesIO(data)) as photo:
            self.assertEqual((photo.format,photo.size,len(photo.getexif())),("JPEG",(256,256),0))
        _,next_profile=wardrobe.change_photo(self.db,self.a,"a",p["version"],raw)
        self.assertNotEqual(p["avatar"],next_profile["avatar"])
        self.assertFalse(wardrobe.owned_avatar(self.db,"a",p["avatar"]))
        with self.db: wardrobe.set_photo_access(self.db,"a",False)
        self.assertEqual(student_profile.read(self.db,self.a)["avatar"],"mountain")
        self.assertEqual(self.db.execute("SELECT count(*) FROM profile_photos").fetchone()[0],0)

    def test_summary_by_evidence(self):
        facts=growth_journey.Evidence()
        facts.add("math",today(),"q","题目","练习")
        facts.add("math",today(),"q","题目","复习")
        facts.add("english",today(),("book","word"),"单词","复习")
        with patch.object(growth_journey,"collect",return_value=facts):
            result=wardrobe.summary(self.db,"a")
        self.assertEqual([result[k] for k in ("days","streak","math","english","attempts")],[1,1,1,1,3])
