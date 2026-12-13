"""Real game transactions on a throwaway family database."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import lan
import games
import chinese_catalog as catalog
import game_time
from park_rules import Rule


def sample(db):
    book=json.loads(catalog.SAMPLE.read_text("utf8"))
    stamp=catalog.admin_action(db,"parent",dict(action="import",bookId=book["id"],book=book,version=0,original=True))
    catalog.admin_action(db,"parent",dict(action="publish",bookId=book["id"],**stamp))


class MatchTests(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path=Path(tmp.name)/"temp.db"
        lan.initialize(path)
        self.db=lan.connect(path)
        self.addCleanup(self.db.close)
        clock=patch("time.time",return_value=1797004800)
        self.clock=clock.start()
        self.addCleanup(clock.stop)
        with self.db as db:
            db.executemany("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,1,0,0)",
                           [(u,"private"+u) for u in ("a","b","c","d","e","parent")])
            db.execute("INSERT INTO administrators VALUES('parent')")
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            sample(db)

    def call(self,user,cmd,**opts):
        data=dict(op="chaseMatch",grade=1,parkClient=user,cmd=cmd,map="city",course="keys",mode="race",distance=50)
        data.update(opts)
        return games.command(self.db,(user,user,0,1),data,lan.account_snapshot)

    def start(self,users="ab",**opts):
        room=self.call("a","create",**opts)
        for u in users[1:]:
            self.call(u,"join",code=room["code"])
        self.assertNotIn("private",json.dumps(room))
        self.id=room["id"]
        for u in users:
            ready=self.call(u,"ready",id=self.id,ready=True)
        self.assertEqual(ready["countdown"],3)
        return room

    def play(self,user,seconds=0,**opts):
        self.clock.return_value+=seconds
        return self.call(user,"poll",id=self.id,**opts)

    def test_race(self):
        room=self.start("abcd")
        with self.assertRaises(Rule):self.call("e","join",code=room["code"])
        with self.assertRaises(Rule):self.play("e")
        self.assertEqual(self.play("a",1,seq=1,keys="fj")["seq"],0)
        self.play("a",2,seq=1,keys="fXXj")
        p=self.play("a",seq=1,keys="fXXj")["players"][0]
        self.assertEqual((p["ok"],p["errors"],p["combo"]),(2,2,1))
        with self.assertRaises(Rule):self.play("a",seq=3,keys="f")
        with self.assertRaises(Rule):self.play("a",seq=2,keys="f"*65)
        with self.assertRaises(Rule):self.call("a","create")
        self.play("a",seq=2,keys=room["text"][2:])
        for i in range(1,15):
            for u in "bcd":self.play(u)
            state=self.play("a",1,seq=i+2,keys=(room["text"]*5)[(i-1)*10:i*10])
            if state["phase"]=="done":break
        self.assertEqual(self.play("b")["winner"],0)
        self.assertEqual(len(self.call("a","history")["history"]),1)
        self.assertEqual(self.call("e","history")["history"],[])

    def test_appearance(self):
        room=self.call("a","create",skin="fox")
        joined=self.call("b","join",code=room["code"],skin="robot")
        self.assertEqual([p["skin"] for p in joined["players"]],["fox","classic"])
        self.call("c","join",code=room["code"],skin="not-a-look")
        self.assertEqual(self.call("a","resume",skin="bunny")["players"][0]["skin"],"fox")
        self.assertEqual(self.call("a","poll",id=room["id"])["players"][2]["skin"],"classic")
        from speed_chase import profiles,save_profiles
        with self.db:
            state=profiles(self.db,"d")
            state["coins"]=30
            save_profiles(self.db,"d",state)
        last=self.call("d","join",code=room["code"],skin="robot")
        self.assertEqual(last["players"][3]["skin"],"robot")
        self.assertEqual(profiles(self.db,"d")["coins"],30)

    def test_capture(self):
        room=self.start(mode="duel",role="thief")
        self.assertEqual(room["players"][0]["pos"],12)
        self.play("a",3)
        self.play("b",seq=1,keys="fjfj jjff")
        self.assertEqual(self.play("a",3)["winner"],1)

    def test_escape(self):
        room=self.start(mode="duel")
        for i in range(1,8):
            self.play("a",3)
            result=self.play("b",seq=i,keys=(room["text"]*3)[(i-1)*10:i*10])
            if result["phase"]=="done":break
        self.assertEqual(result["reason"],"小偷成功逃脱")

    def test_lease_and_pause(self):
        self.start()
        self.play("a",3)
        self.play("b",2)
        self.assertEqual(self.play("a",4)["phase"],"paused")
        self.assertFalse(self.play("b")["players"][0]["ready"])
        self.assertEqual(game_time.status(self.db,"a")["usedSeconds"],6)
        self.call("a","resume",parkClient="other")
        with self.assertRaises(Rule):self.play("a")
        self.assertEqual(self.play("b",61)["phase"],"done")

    def test_limits(self):
        self.start()
        with self.db:self.db.execute("INSERT INTO park_limits VALUES('b',0)")
        self.assertEqual(self.play("a",3)["phase"],"done")
        with self.assertRaises(Rule):self.call("b","create")

    def ref(self):
        book=self.call("a","books")["books"][0]
        args=dict(book=book["id"],revision=book["revision"])
        lesson=self.call("a","lessons",**args)["lessons"][0]
        self.assertEqual(lesson["parts"],2)
        return dict(args,lesson=lesson["key"],part=1,punct=False,course="zh")

    def test_chinese(self):
        args=self.ref()
        room=self.call("a","create",mode="solo",**args)
        self.assertEqual(room["text"],"小雨点落窗前")
        self.id=room["id"]
        self.play("a",seq=1,keys="小鱼雨点")
        result=self.play("a",2,seq=2,keys="落窗前")
        self.assertEqual(result["reason"],"课文练习完成")
        self.assertEqual(self.play("a")["players"][0]["errors"],1)
        self.assertEqual(self.call("a","history")["history"][0]["correct"],6)
        self.assertNotIn("小雨点落窗前",self.db.execute("SELECT body FROM chase_matches").fetchone()[0])
        args.update(punct=True,part=0)
        new=self.call("a","create",**args)
        self.assertIn("，落窗前。",new["text"])
        self.assertEqual(self.call("b","join",code=new["code"])["text"],new["text"])

    def test_access(self):
        args=self.ref()
        room=self.call("a","create",**args)
        with self.db:
            self.db.execute("INSERT INTO chinese_plans(owner,settings) VALUES(?,?)",
                            ("b",json.dumps(dict(book="another",units=[]))))
        self.assertEqual(self.call("b","books")["books"],[])
        with self.assertRaises(Rule):self.call("b","join",code=room["code"])
        args["revision"]="old"
        with self.assertRaises(Rule):self.call("c","create",**args)
