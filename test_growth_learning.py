import json
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
import tempfile
from unittest.mock import patch
import unittest
from uuid import uuid4

import admin_console
import english_catalog
import english_engine as english
import growth_learning as learning
import growth_trial
from growth_journey import math_bank
import lan


class LearningGoalsTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path=Path(folder.name)/"family.db"
        lan.initialize(self.path)
        self.db=lan.connect(self.path)
        self.addCleanup(self.db.close)
        learning.initialize(self.db)
        self.child=("alice","Alice",0,1)
        self.parent=("parent","Parent",1,3)
        self.day="2026-12-01"
        for module in (learning,growth_trial):
            p=patch.object(module,"today",side_effect=lambda:self.day)
            p.start()
            self.addCleanup(p.stop)
        clock=patch.object(english.time,"time",side_effect=lambda:datetime.fromisoformat(self.day+"T09:00:00")
                           .replace(tzinfo=admin_console.BEIJING).timestamp())
        clock.start()
        self.addCleanup(clock.stop)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,1,0,0)",
                                [(x,x) for x in ("alice","bob","parent")])
            self.db.execute("INSERT INTO administrators VALUES('parent')")
        self.q=next(q for q in math_bank().values() if q["grade"]==1)

    def enable(self):
        with self.db:
            self.db.execute("INSERT INTO growth_enrolments(owner,start_day,actor) VALUES('alice',?,'parent')",(self.day,))

    def reserve(self,purpose="new",domain="original",code=200,**data):
        args=dict(action="reserve",domain=domain,purpose=purpose,requestId=uuid4().hex)
        if domain!="english":
            args["ids"]=[self.q["id"]]
        args.update(data)
        status,result=learning.write(self.db,self.child,args)
        self.assertEqual(status,code,result)
        if code==200:
            return self.db.execute("SELECT id,session_key FROM growth_learning_goals WHERE owner='alice' AND state='open' ORDER BY rowid DESC").fetchone()

    def math(self,session,qid,answer,number=1,policy="B",proof=False):
        name=f"attempt:{session}:{qid}"+(f":try{number}" if number>1 else "")
        row=dict(grade=1,id=qid,day=self.day,key=session,input=answer,ok=True,tryNo=number,
                 growthDay=self.day,growthPolicy=policy,basicVerified=proof)
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO progress VALUES(?,?,?,?)",("alice",name,self.day,json.dumps(row)))
            learning.observe_math(self.db,"alice",name)

    def wallet(self):
        return self.db.execute("SELECT coalesce(sum(points),0),coalesce(sum(xp),0) FROM family_ledger WHERE owner='alice'").fetchone()

    def test_slots_concurrent_replay_cancel_source_binding_and_no_double_reward(self):
        self.reserve(code=409)
        self.enable()
        args=dict(action="reserve",domain="original",purpose="new",ids=[self.q["id"]],requestId=uuid4().hex)
        def concurrent(_):
            with closing(lan.connect(self.path)) as db:
                return learning.write(db,self.child,args)[0]
        with ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(list(pool.map(concurrent,range(4))),[200]*4)
        self.assertEqual(self.db.execute("SELECT count(*) FROM growth_learning_goals").fetchone()[0],1)
        self.reserve(code=409,requestId=args["requestId"],ids=["unknown"])
        goal,session=self.db.execute("SELECT id,session_key FROM growth_learning_goals").fetchone()
        self.assertEqual(learning.write(self.db,self.parent,dict(action="cancel",owner="alice",id=goal))[0],403)
        self.assertEqual(learning.write(self.db,self.child,dict(action="cancel",id=goal,requestId=uuid4().hex))[0],200)
        # A stale receipt outside the current reservation does not match the renewed session.
        other=next(q for q in math_bank().values() if q["grade"]==1 and q["id"]!=self.q["id"])
        _,fresh=self.reserve(ids=[other["id"]])
        self.math(session,self.q["id"],self.q["answer"])
        self.q=other
        self.math(fresh,self.q["id"],"wrong")
        self.assertEqual(self.wallet(),(0,0))

        self.math(fresh,self.q["id"],self.q["answer"],number=2)
        self.math(fresh,self.q["id"],self.q["answer"],number=2)
        self.assertEqual(self.wallet(),(5,5))
        self.assertTrue(learning.completed_today(self.db,"alice",self.day))
        self.reserve(code=409)
        self.day="2026-12-02"
        self.reserve(code=409)
        _,due=self.reserve("review")
        self.math(due,self.q["id"],self.q["answer"])
        self.assertEqual(self.wallet(),(10,10))
        self.assertEqual(learning.read(self.db,self.child,{"owner":"bob"})[0],403)

    def test_basic_unverified_waits_and_three_distinct_ids_settle_once(self):
        self.enable()
        ids=["basic-math-1-more1","basic-math-1-more2","basic-math-1-more3"]
        self.reserve(domain="basic",ids=["basic-zh-1-trace0",*ids[:2]],code=400)
        _,key=self.reserve(domain="basic",ids=ids)
        self.assertEqual(learning.reserved_basic_ids(self.db,"alice"),set(ids))
        for i,qid in enumerate(ids):
            self.math(key,qid,"sample",proof=(i!=2))
        self.assertEqual(self.wallet(),(0,0))
        self.math(key,ids[2],"verified retry",number=2,proof=True)
        self.assertEqual(self.wallet(),(5,5))

    def test_first_exposure_in_another_math_session_cannot_be_relabelled_new(self):
        self.enable()
        _,key=self.reserve()
        self.math("ordinary",self.q["id"],self.q["answer"])
        self.math(key,self.q["id"],self.q["answer"])
        self.assertEqual(self.wallet(),(0,0))
        self.assertFalse(learning.completed_today(self.db,"alice",self.day))

    def test_verified_first_recovery_crosses_intervals_once(self):
        self.enable()
        self.math("pre",self.q["id"],"wrong")
        for d in ("2026-12-02","2026-12-05","2026-12-12"):
            self.day=d
            _,key=self.reserve("review")
            self.math(key,self.q["id"],self.q["answer"])
        self.assertEqual(self.wallet(),(15,18))
        self.day="2026-12-13"
        self.math("later",self.q["id"],"wrong")
        self.day="2026-12-14"
        self.reserve("review",code=409)
        with self.db:
            self.assertIsNone(learning.breakthrough(self.db,"alice",1,"math:"+self.q["id"],"repeat"))
        self.assertEqual(self.wallet(),(15,18))

    def test_english_old_session_keeps_a_new_reservation_is_only_credited_at_goal(self):
        book="gz-1a"
        with self.db:
            english_catalog.publish(self.db,book,english_catalog.draft(self.db,book)["revision"],"parent")
        def api(action,**params):
            code,data=english.handle(self.db,"alice",1,dict(action=action,**params))
            self.assertEqual(code,200,data)
            return data
        api("select",book=book)
        words=[i for u in english_catalog.load(self.db,book)["units"] for i in u["items"] if i["kind"]=="word"]
        def begin(word):
            return api("start",items=[word["id"]],mode="spell",count=1,requestId=uuid4().hex)
        old=begin(words[0])
        self.enable()
        self.reserve(domain="english",session=old["id"],code=409)
        receipt=api("answer",id=old["id"],index=0,answer=words[0]["en"])
        self.assertEqual(receipt["feedback"]["points"],1)
        new=begin(words[1])
        self.assertTrue(new["growthTrial"])
        self.reserve(domain="english",session=new["id"])
        for _ in range(2):
            r=api("answer",id=new["id"],index=0,answer=words[1]["en"])
            self.assertEqual(r["feedback"]["points"],0)
            self.assertEqual(r["feedback"]["growthTarget"],dict(points=5,xp=5))
            self.assertEqual(r["summary"]["goalPoints"],5)
        self.assertEqual(self.wallet(),(6,6))
        totals=api("home")["today"]
        self.assertEqual((totals["points"],totals["goalPoints"],totals["goalXp"]),(1,5,5))

    def test_english_reservation_uses_owner_due_first_exposure_and_independent_answer(self):
        book="gz-1a"
        with self.db:
            english_catalog.publish(self.db,book,english_catalog.draft(self.db,book)["revision"],"parent")
        def act(who,action,**data):
            status,result=english.handle(self.db,who,1,dict(action=action,**data))
            self.assertEqual(status,200,result)
            return result
        for who in ("alice","bob"):
            act(who,"select",book=book)
        self.enable()
        words=[i for u in english_catalog.load(self.db,book)["units"] for i in u["items"] if i["kind"]=="word"]
        def start(who,i):
            return act(who,"start",items=[words[i]["id"]],mode="spell",count=1,requestId=uuid4().hex)["id"]
        self.reserve(domain="english",session=start("bob",0),code=409)
        first=start("alice",0)
        self.reserve(purpose="review",domain="english",session=first,code=409)
        goal,_=self.reserve(domain="english",session=first)
        # Another worksheet introduced this item after the appointment.
        other=start("alice",0)
        for key in (other,first):
            f=act("alice","answer",id=key,index=0,answer=words[0]["en"])["feedback"]
            self.assertEqual(f["growthTarget"],dict(points=0,xp=0))
        self.assertEqual(learning.write(self.db,self.child,dict(action="cancel",id=goal,requestId=uuid4().hex))[0],200)
        second=start("alice",1)
        self.reserve(domain="english",session=second)
        act("alice","hint",id=second,index=0)
        r=act("alice","answer",id=second,index=0,answer=words[1]["en"])
        self.assertTrue(r["feedback"]["correct"])
        self.assertEqual(r["feedback"]["growthTarget"],dict(points=0,xp=0))
        self.assertEqual(self.wallet(),(0,0))

    def test_english_nine_stage_first_pass_only_and_terminal_maintenance(self):
        book="gz-1a"
        with self.db:
            english_catalog.publish(self.db,book,english_catalog.draft(self.db,book)["revision"],"parent")
        def api(action,**args):
            status,r=english.handle(self.db,"alice",1,dict(action=action,**args))
            self.assertEqual(status,200,r)
            return r
        self.enable()
        api("select",book=book)
        word=next(i for u in english_catalog.load(self.db,book)["units"] for i in u["items"] if i["kind"]=="word")
        def begin():
            return api("start",items=[word["id"]],mode="spell",count=1,requestId=uuid4().hex)["id"]
        api("answer",id=begin(),index=0,answer=word["en"])
        # Long gaps exercise all eight due transitions of the nine-stage timetable.
        from datetime import timedelta
        for node in range(1,9):
            self.day=(datetime.fromisoformat(self.day)+timedelta(days=75)).date().isoformat()
            key=begin()
            self.reserve(purpose="review",domain="english",session=key)
            r=api("answer",id=key,index=0,answer=word["en"])
            self.assertEqual((r["feedback"]["reviewNode"],r["feedback"]["growthTarget"]["points"]),(node,5))
        self.day=(datetime.fromisoformat(self.day)+timedelta(days=75)).date().isoformat()
        key=begin()
        self.reserve(purpose="review",domain="english",session=key,code=409)
        api("answer",id=key,index=0,answer="incorrect")
        self.day=(datetime.fromisoformat(self.day)+timedelta(days=2)).date().isoformat()
        self.reserve(purpose="review",domain="english",session=begin(),code=409)
