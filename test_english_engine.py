from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime
import json
import os
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

import english_catalog as catalog
import english_engine as engine
import english_memory as memory
import english_questions as questions
import lan
import reward_wallet


class MemoryTests(unittest.TestCase):
    def setUp(self):
        self.state = {}
        self.at = 1700000000

    def learn(self, mode="en_zh", correct=True, hint=False, ms=12000, answer="", at=None):
        self.at = self.state.get("due",self.at) if at is None else at
        return memory.update(self.state,now=self.at,kind="word",mode=mode,correct=correct,
                             hint=hint,ms=ms,answer=answer)

    def test_intervals_and_ability_requirements(self):
        for n, minutes in enumerate(memory.INTERVALS):
            facts = self.learn()
            self.assertEqual(facts["reviewed"],n>0)
            self.assertEqual(self.state["due"],self.at+60*minutes)
            self.assertFalse(facts["mastered"])
        self.assertEqual(memory.rank(self.state,"word"),2)
        self.assertTrue(self.learn("listen")["mastered"])
        self.assertEqual(memory.rank(self.state,"word"),3)
        self.assertFalse(self.learn("spell")["mastered"])
        self.assertEqual(memory.rank(self.state,"word"),4)
        self.assertEqual(memory.level(self.state,"word",self.state["due"]),"需要复习")

    def test_early_late_and_weak(self):
        self.learn(correct=False)
        due = self.state["due"]
        self.assertFalse(self.learn("spell",at=due-1)["reviewed"])
        self.assertEqual(self.state["due"],due)
        self.learn("zh_en")
        self.learn("sort")
        self.assertTrue(self.state["weak"])
        self.learn(at=self.state["due"]+30*86400)
        self.assertEqual(self.state["stage"],3)
        self.assertGreater(self.state["due"],self.at)
        self.assertFalse(self.state["weak"])
        self.assertTrue(self.state["resolved"])
        self.assertEqual(self.state["wrong"],1)
        self.learn(hint=True)
        self.assertEqual(self.state["stage"],1)
        self.learn("card",correct=None,answer="again")
        self.assertEqual(self.state["stage"],0)

    def test_speed_and_aliases(self):
        self.learn()
        self.learn()
        self.learn(ms=2000)
        self.assertGreater(self.state["due"]-self.at,86400)
        self.learn(ms=40000)
        self.assertLess(self.state["due"]-self.at,86400*2)
        q = questions.make(dict(id="x", en="I'm Sam.", zh="我是山姆",kind="sentence",aliases=["My name is Sam."]),
                           "spell",[])
        self.assertTrue(questions.matches(q,"i’m SAM"))
        self.assertTrue(questions.matches(q,"I am Sam."))
        self.assertTrue(questions.matches(q,"  My NAME is   Sam!"))
        self.assertFalse(questions.matches(q,"My name is Sue."))
        q = questions.make(dict(id="x",kind="sentence",en="My favourite colour.",zh="我最喜欢的颜色。",
                                aliases=["My best-loved hue."]),"dictation",[])
        self.assertTrue(questions.matches(q,"My favorite color"))
        self.assertFalse(questions.matches(q,"My best-loved hue."))

    def test_same_gloss_option_index_is_bounded(self):
        items = [dict(kind="word",en=f"word{n}",zh="共用义项") for n in range(3000)]
        native = questions.normalize
        calls = 0
        def wrapped(value):
            nonlocal calls
            calls += 1
            return native(value)
        with patch.object(questions,"normalize",wrapped):
            pool = questions.OptionPool(items)
            self.assertFalse(any(pool.eligible(item) for item in items))
        self.assertLessEqual(calls,4*len(items))


class EnglishTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path = Path(work.name)/"test.sqlite"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        self.now = 1700000000
        self.clock = patch("english_engine.time.time",side_effect=lambda:self.now)
        self.clock.start()
        self.addCleanup(self.clock.stop)
        self.book = "gz-1a"
        with self.db:
            for uid in ("alice","bob","parent"):
                self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES (?,?,0,0,3)",(uid,uid))
            self.db.execute("INSERT INTO administrators VALUES ('parent')")
            self.rev = catalog.draft(self.db,self.book)["revision"]
            catalog.publish(self.db,self.book,self.rev,"parent")
            self.db.execute("UPDATE users SET grade=1 WHERE id='bob'")
        self.call("select",book=self.book)
        self.units = catalog.load(self.db,self.book)["units"]
        self.words = [i for i in self.units[0]["items"] if i["kind"]=="word"]
        self.w = self.words[0]

    def call(self,action,user="alice",status=200,**kw):
        code,result = engine.handle(self.db,user,3,dict(action=action,**kw))
        self.assertEqual(code,status,result)
        return result

    def configure(self,**kw):
        if "cap" in kw:
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO household_reward_rules(rule,points) VALUES('english.budget',?)",(kw.pop("cap"),))
        code,result = engine.configure(self.db,"alice",3,kw,"parent")
        self.assertEqual(code,200,result)
        return result

    def start(self,**kw):
        kw.setdefault("requestId",secrets.token_hex(8))
        return self.call("start",**kw)

    def answer(self,s,value,**kw):
        return self.call("answer",id=s["id"],index=s["index"],answer=value,ms=12000,**kw)

    def practice(self, mode, value, item=None):
        return self.answer(self.start(items=[(item or self.w)["id"]],mode=mode),value)

    def publish(self,*books):
        with self.db:
            for book in books:
                catalog.publish(self.db,book,catalog.draft(self.db,book)["revision"],"parent")

    def test_automatic_match_by_grade_and_beijing_term(self):
        self.publish("gz-3b","gz-3a")
        self.now = int(datetime.fromisoformat("2026-01-31T15:59:59+00:00").timestamp())
        h = self.call("auto")
        self.assertEqual(h["match"],dict(source="auto",volume="上册",defaultBook="gz-3a"))
        self.assertEqual(h["book"]["id"],"gz-3a")
        unit = h["book"]["units"][1]
        self.call("select",auto=True,book="gz-3a",units=[unit["id"]],lessons=[unit["lessons"][0]])
        h = self.configure(auto=True,locked=False,cap=3)
        self.assertEqual(h["units"],[unit["id"]])
        self.assertEqual(h["lessons"],[unit["lessons"][0]])
        self.now += 1
        h = self.call("home")
        self.assertEqual(h["book"]["id"],"gz-3b")
        self.assertEqual(h["lessons"],[])
        self.assertEqual(h["units"],[h["book"]["units"][0]["id"]])
        self.call("select",auto=True,book="gz-3a",status=409)
        self.now = int(datetime.fromisoformat("2026-07-31T16:00:00+00:00").timestamp())
        self.assertEqual(self.call("home")["book"]["id"],"gz-3a")

    def test_no_other_grade_fallback_or_sticky_default_after_start(self):
        self.now = int(datetime.fromisoformat("2026-04-01T00:00:00+08:00").timestamp())
        h = self.call("home",user="bob")
        self.assertEqual((h["grade"],h["match"]["volume"],h["book"]["id"]),(1,"下册",self.book))
        s = self.start(user="bob",mode="spell",items=[self.w["id"]])
        self.assertIsNone(self.db.execute("SELECT prefs FROM english_prefs WHERE owner='bob'").fetchone())
        with self.db:
            self.db.execute("UPDATE users SET grade=2 WHERE id='bob'")
        h = self.call("home",user="bob")
        self.assertIsNone(h["book"])
        self.assertEqual([b["id"] for b in h["books"]],[self.book])
        self.call("resume",id=s["id"],user="bob",status=409)
        self.publish("gz-2a")
        self.assertEqual(self.call("home",user="bob")["book"]["id"],"gz-2a")
        self.call("select",book=self.book,user="bob")
        self.assertEqual(self.call("resume",id=s["id"],user="bob")["index"],0)
        self.assertEqual(self.call("home",user="bob")["match"]["source"],"manual")

    def test_explicit_and_locked_books_survive_grade_changes(self):
        self.publish("gz-3a")
        # Existing preferences predate the auto setting. Treat them as explicit.
        with self.db:
            engine.put_prefs(self.db,"alice",dict(book=self.book,units=["u2"]))
        self.assertEqual(self.call("home")["book"]["id"],self.book)
        self.configure(book=self.book,locked=True,units=["u2"])
        self.call("auto",status=403)
        self.call("select",auto=True,book=self.book,status=409)
        with self.db:
            self.db.execute("UPDATE users SET grade=4 WHERE id='alice'")
        locked = self.call("home")
        self.assertEqual(locked["match"]["source"],"locked")
        self.assertEqual(locked["units"],["u2"])
        self.assertEqual(locked["book"]["id"],self.book)
        with self.db:
            draft = catalog.draft(self.db,self.book)
            draft["book"]["units"].pop(1)
            rev = catalog.save(self.db,draft["book"],draft["revision"])
            catalog.publish(self.db,self.book,rev,"parent")
        hidden = self.call("home")
        self.assertIsNone(hidden["book"])
        self.assertFalse(hidden["books"])
        self.configure(auto=True,locked=False)
        self.assertIsNone(self.call("home")["book"])
        self.publish("gz-4a")
        self.assertEqual(self.call("home")["book"]["id"],"gz-4a")

    def add_unit(self,book,uid):
        draft = catalog.draft(self.db,book)
        item = dict(draft["book"]["units"][0]["items"][0],id="extra-"+uid)
        draft["book"]["units"].append(dict(id=uid,title=uid,items=[item]))
        with self.db:
            rev = catalog.save(self.db,draft["book"],draft["revision"])
            catalog.publish(self.db,book,rev,"parent")

    def test_parent_auto_single_multiple_and_all(self):
        self.publish("gz-3a","gz-3b")
        self.now = int(datetime.fromisoformat("2026-01-31T15:59:59+00:00").timestamp())
        book = "gz-3a"
        opts = dict(auto=True,book=book,locked=False)
        h = self.configure(**opts,rangeMode="single",units=["u2"])
        self.assertEqual((h["match"]["source"],h["units"]),("auto",["u2"]))
        h = self.configure(**opts,rangeMode="multi",units=["u2","u3"])
        self.assertEqual(h["rangeMode"],"multi")
        self.assertEqual(self.call("home")["units"],["u2","u3"])
        h = self.configure(**opts,rangeMode="all",units=[])
        self.assertEqual(h["rangeMode"],"all")
        self.add_unit(book,"new")
        self.assertIn("new",self.call("home")["units"])
        self.now += 1
        changed = self.call("home")
        self.assertEqual(changed["book"]["id"],"gz-3b")
        self.assertEqual((changed["rangeMode"],changed["units"]),("single",["u1"]))
        self.assertFalse(changed["settings"].get("units"))
        self.assertEqual(engine.configure(self.db,"alice",3,dict(opts,units=["u2"]),"parent")[0],409)
        self.assertEqual(self.call("home")["units"],["u1"])
        self.assertEqual(engine.configure(self.db,"alice",3,dict(auto=True,locked=True),"parent")[0],400)

    def test_locked_subset_never_becomes_whole_book(self):
        self.publish("gz-3a")
        self.configure(book=self.book,locked=True,rangeMode="multi",units=["u2","u5"])
        self.call("select",book=self.book,units=["u2"])
        h = self.call("select",book=self.book,rangeMode="all")
        self.assertEqual(h["units"],["u2","u5"])
        self.assertEqual(h["settings"]["allowedRangeMode"],"multi")
        self.assertEqual([u["number"] for u in h["book"]["units"]],[2,5])
        self.assertEqual(sum(h["book"]["units"][0]["lessonCounts"].values()),len(self.units[1]["items"]))
        self.add_unit(self.book,"new")
        self.assertEqual(self.call("home")["units"],["u2","u5"])
        self.call("select",book="gz-3a",rangeMode="all",status=400)
        self.start(units=["new"],status=400)
        self.assertEqual(engine.configure(self.db,"alice",3,dict(book="gz-3a"),"parent")[0],409)
        self.configure(book="gz-3a",locked=True,rangeMode="all")
        self.add_unit("gz-3a","added")
        h = self.call("home")
        self.assertIn("added",h["units"])
        self.assertEqual(h["settings"]["allowedUnits"],[])
        self.assertEqual([b["id"] for b in h["books"]],["gz-3a"])

    def test_range_validation_and_outside_session(self):
        self.call("select",book=self.book,rangeMode="single",units=["u1","u2"],status=400)
        self.call("select",book=self.book,rangeMode="multi",units=[],status=400)
        self.call("select",book=self.book,rangeMode="all",units=["u1"],status=409)
        s = self.start(mode="card",kinds=["word"],count=2)
        self.assertFalse(self.call("home")["active"]["outside"])
        h = self.call("select",book=self.book,units=["u2"])
        self.assertTrue(h["active"]["outside"])
        self.assertNotIn("plan",h["active"])
        self.assertEqual(self.call("resume",id=s["id"])["question"],s["question"])
        h = self.call("select",book=self.book,rangeMode="all",units=[])
        self.assertFalse(h["active"]["outside"])
        self.assertEqual(h["lessons"],[])
        self.add_unit(self.book,"new")
        self.assertIn("new",self.call("home")["units"])

    @patch.dict(os.environ, {"MATHATLAS_ENGLISH_ONLINE_VOICE":"0"})
    def test_online_voice_requires_independent_parent_opt_in(self):
        self.assertIs(self.call("home")["settings"]["onlineVoice"],False)
        self.call("select",book=self.book,onlineVoice=True,status=403)
        self.assertEqual(engine.configure(self.db,"alice",3,dict(onlineVoice=True),"bob")[0],403)
        for value in ("true",1,None):
            self.assertEqual(engine.configure(self.db,"alice",3,dict(onlineVoice=value),"parent")[0],400)
        self.configure(onlineVoice=True)
        self.assertTrue(self.call("select",book=self.book,units=["u2"])["settings"]["onlineVoice"])
        self.assertFalse(self.call("home",user="bob")["settings"]["onlineVoice"])
        s = self.start(mode="card",count=2)
        self.configure(onlineVoice=False)
        self.assertFalse(self.call("home")["settings"]["onlineVoice"])
        self.assertEqual(self.call("resume",id=s["id"])["question"],s["question"])

    @patch.dict(os.environ)
    def test_host_voice_default_is_dynamic_and_never_saved_for_students(self):
        env = "MATHATLAS_ENGLISH_ONLINE_VOICE"
        os.environ.pop(env,None)
        self.assertIs(self.configure(cap=5)["onlineVoiceDefault"],False)
        os.environ[env] = "1"
        self.publish("gz-3a")
        self.call("select",book="gz-3a",units=["u1"])
        self.call("auto")
        h = self.configure(minutes=10)
        self.assertIs(h["onlineVoiceDefault"],True)
        self.assertIs(h["settings"]["onlineVoice"],True)
        self.assertIs(engine.prefs(self.db,"alice",3)["onlineVoice"],True)
        self.assertIs(self.call("home",user="bob")["settings"]["onlineVoice"],True)
        stored, = self.db.execute("SELECT prefs FROM english_prefs WHERE owner='alice'").fetchone()
        self.assertNotIn("onlineVoice",json.loads(stored))
        del os.environ[env]
        self.assertIs(self.call("home")["settings"]["onlineVoice"],False)
        self.assertIs(engine.prefs(self.db,"alice",3)["onlineVoice"],False)

    @patch.dict(os.environ, {"MATHATLAS_ENGLISH_ONLINE_VOICE":"0"})
    def test_explicit_voice_permission_takes_priority_over_host_default(self):
        env = "MATHATLAS_ENGLISH_ONLINE_VOICE"
        self.configure(onlineVoice=False)
        os.environ[env] = "1"
        h = self.call("select",book=self.book,units=["u2"])
        self.assertIs(h["onlineVoiceDefault"],True)
        self.assertIs(h["settings"]["onlineVoice"],False)
        self.assertIs(engine.prefs(self.db,"alice",3)["onlineVoice"],False)
        self.configure(onlineVoice=True)
        os.environ[env] = "true"
        h = self.configure(minutes=5)
        self.assertIs(h["onlineVoiceDefault"],False)
        self.assertIs(h["settings"]["onlineVoice"],True)
        self.assertIs(self.call("home",user="bob")["settings"]["onlineVoice"],False)

    def test_request_replay_isolation_and_unpublish(self):
        s = self.start(mode="spell",requestId="abc12345")
        self.assertEqual(s,self.start(mode="spell",requestId="abc12345"))
        self.start(mode="card",requestId="abc12345",status=409)
        self.call("resume",id=s["id"],user="bob",status=404)
        self.call("home",user="bob",owner="alice",status=403)
        self.call("home",user="parent",status=403)
        next_view = self.answer(s,"mistake")
        self.assertEqual(self.call("resume",id=s["id"])["question"],next_view["question"])
        self.assertEqual(self.call("home")["active"]["index"],1)
        self.assertEqual(self.call("home",user="bob")["today"]["done"],0)
        self.assertEqual(self.answer(s,"mistake")["feedback"],next_view["feedback"])
        self.answer(s,"different",status=409)
        with self.db:
            catalog.withdraw(self.db,self.book,self.rev,"parent")
        self.assertIsNone(self.call("home")["book"])
        self.call("resume",id=s["id"],status=409)
        self.answer(next_view,"mistake",status=409)

    def test_units_gaps_and_game_skips(self):
        self.call("select",book=self.book,units=["u1","u2"])
        s = self.start(game="puzzle",count=6)
        ids,units = set(),set()
        while s["question"]:
            q = s["question"]
            self.assertNotIn("en",q["item"])
            self.assertEqual(q["mode"],"sort")
            self.assertNotIn(q["item"]["id"],ids)
            ids.add(q["item"]["id"])
            units.add(q["unit"])
            s = self.answer(s,"__skip__")
        self.assertEqual(len(ids),6)
        self.assertEqual(len(units),2)
        self.assertEqual(s["summary"]["done"],0)
        self.assertEqual(self.call("home")["today"]["done"],0)
        for invalid in (dict(units=["unknown"]),dict(units=["u1","u1"]),dict(kinds=[[]]),
                        dict(mode="anything"),dict(count=True),dict(shuffle=1)):
            self.start(status=400,**invalid)

    def test_concurrent_points_and_ledger_replay(self):
        self.configure(cap=1)
        s = self.start(items=[self.w["id"]],mode="en_zh")
        def send(_):
            with closing(lan.connect(self.path)) as db:
                return engine.handle(db,"alice",7,dict(action="answer",id=s["id"],index=0,answer=self.w["zh"]))
        with ThreadPoolExecutor(4) as workers:
            results = list(workers.map(send,range(8)))
        self.assertTrue(all(code==200 and r["feedback"]["points"]==1 for code,r in results),results)
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_answers").fetchone(),(1,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone(),(1,))
        self.assertEqual(reward_wallet.family_balances(self.db,"alice"),{3:dict(net=1,earned=1)})
        self.assertEqual(self.practice("spell",self.w["en"])["feedback"]["points"],0)
        self.assertEqual(self.practice("spell",self.words[1]["en"],self.words[1])["feedback"]["points"],0)
        self.assertEqual(len(self.call("home")["achievements"]),1)
        self.now += 86400
        self.assertEqual(self.practice("listen",self.w["en"])["feedback"]["points"],1)
        self.assertEqual(reward_wallet.available_points(self.db,"alice",3),2)

    def test_wrong_mastery_and_permanent_badges(self):
        self.configure(thresholds={"resolve":1,"word10":1})
        self.call("save",item=self.w["id"])
        self.practice("spell","oops")
        s = self.call("list",filter="wrong")["items"]
        self.assertEqual(s[0]["lastWrong"]["answer"],"oops")
        self.assertTrue(s[0]["saved"])
        self.assertEqual(self.call("list",filter="saved",user="bob")["items"],[])
        for mode in ("listen","spell","zh_en"):
            self.now += 2*86400
            final = self.practice(mode,self.w["en"])
        self.assertEqual(final["summary"]["mastered"],[self.w["en"]])
        self.assertEqual(final["summary"]["points"],3)
        self.assertEqual(self.call("list",filter="wrong")["items"],[])
        self.assertEqual(self.call("list",filter="wrong",history=True)["items"][0]["wrong"],1)
        self.assertEqual(len(self.call("history",item=self.w["id"])["answers"]),4)
        report = self.call("report")
        self.assertEqual(report["levels"]["基本掌握"],1)
        self.assertEqual(sum(d["count"] for d in report["future"]),1)
        self.assertEqual(report["days"][-1]["mastered"],1)
        self.assertEqual({r["id"] for r in report["achievements"]},{"first","resolve","word10"})
        self.configure(thresholds={"word10":10})
        self.practice("spell","forgot")
        self.assertIn("word10",{r["id"] for r in self.call("home")["achievements"]})

    def test_parent_locks_and_hints(self):
        old = self.start()
        self.assertEqual(engine.configure(self.db,"alice",3,dict(cap=20),"bob")[0],403)
        self.configure(book=self.book,locked=True,units=["u1"],disabled=["games","listen"])
        self.call("resume",id=old["id"],status=409)
        self.call("select",book=self.book,units=["u2"],status=400)
        self.start(units=["u2"],status=400)
        self.start(game="balloon",status=403)
        self.start(mode="listen",status=403)
        s = self.start(items=[self.w["id"]],mode="spell")
        self.call("hint",id=s["id"],index=0)
        done = self.answer(s,self.w["en"],hint=False)
        self.assertEqual(done["summary"]["points"],0)
        self.assertEqual(self.call("history",item=self.w["id"])["answers"][0]["hint"],1)
        self.assertEqual(self.practice("spell",self.w["en"])["feedback"]["points"],0)

    def test_home_lesson_and_next_due(self):
        lesson = self.w["lesson"]
        result = self.call("select",book=self.book,units=["u1"],lessons=[lesson])
        self.assertEqual(result["book"]["units"][0]["selectedCounts"]["text"],0)
        self.assertEqual(result["book"]["units"][0]["selectedModes"]["text"],[])
        s = self.start(filter="daily",minutes=5)
        self.assertEqual(result["today"]["recommended"],s["total"])
        self.answer(s,"good")
        self.assertEqual(self.call("home")["today"]["nextDue"],self.now+300)
        result = self.configure(disabled=list(questions.MODES))
        self.assertEqual(result["today"]["recommended"],0)

    def test_material_types(self):
        for kind,mode in (("phrase","sort"),("sentence","cloze"),("text","reader"),("text","quiz")):
            item = next(i for i in self.units[0]["items"] if i["kind"] == kind)
            answer = item["en"]
            if mode=="cloze":
                answer = questions.blank(item)[1]
            if mode=="reader":
                answer = "good"
            if mode=="quiz":
                answer = item["questions"][0]["answer"]
            final = self.practice(mode,answer,item)
            self.assertEqual(final["summary"]["correct"],int(mode!="reader"))
            self.assertEqual(final["summary"]["graded"],int(mode!="reader"))

    def test_bundled_mode_generation(self):
        seen = set()
        for entry in catalog.drafts(self.db):
            book = catalog.draft(self.db,entry["id"])["book"]
            pool = questions.OptionPool([i for u in book["units"] for i in u["items"]])
            for unit in book["units"]:
                contexts = questions.contexts(unit)
                for item in unit["items"]:
                    src = contexts.get(item["id"])
                    for mode in questions.available(item,pool,[],src):
                        seen.add(mode)
                        q = questions.make(item,mode,pool,src)
                        self.assertNotIn("expected",questions.visible(q,item,unit,"未学习"))
                        if mode not in questions.SELF:
                            self.assertTrue(questions.matches(q,q["expected"].strip()),(item,mode))
                        if q["options"]:
                            self.assertGreaterEqual(len(q["options"]),2)
                            self.assertEqual(len(q["options"]),len(set(q["options"])))
                            self.assertIn(q["expected"],q["options"])
        self.assertEqual(seen,set(questions.MODES))

    def test_sentence_contexts(self):
        home = self.call("home")
        self.assertIn("dialog",home["book"]["units"][0]["modes"]["sentence"])
        self.assertIn("substitute",home["book"]["units"][1]["modes"]["sentence"])
        s = self.start(mode="dialog",count=1)
        q = s["question"]
        self.assertEqual(q["contextPage"],10)
        self.assertIn("What's your name?",q["prompt"])
        self.assertTrue(self.answer(s,"I'm Koto.")["feedback"]["correct"])
        s = self.start(units=["u2"],mode="substitute",count=1)
        q = s["question"]
        self.assertNotIn("en",q["item"])
        en = next(i["en"] for i in self.units[1]["items"] if i["id"]==q["item"]["id"])
        self.assertTrue(self.answer(s,en.split()[-1].rstrip("."))["feedback"]["correct"])

    def test_visual_clues_exclude_ambiguous_distractors(self):
        a = dict(id="a",kind="word",en="cat",zh="猫",symbol="🐈")
        pool = [a,dict(a,en="kitty",zh="小猫"),dict(a,en="dog",zh="狗",symbol="🐕")]
        self.assertNotIn("picture",questions.available(a,questions.OptionPool(pool[:2]),[]))
        indexed = questions.OptionPool(pool)
        self.assertIn("picture",questions.available(a,indexed,[]))
        self.assertEqual(set(questions.make(a,"picture",indexed)["options"]),{"cat","dog"})

    def test_daily_backlog_rebalanced(self):
        self.configure(goal=4,new=1,review=1)
        for w in self.words[:2]:
            self.practice("card","good",w)
        self.now += 365*86400
        home = self.call("home")
        self.assertEqual(home["today"]["due"],2)
        self.assertEqual(home["today"]["new"],1)
        s = self.start(filter="daily",kinds=["word"],mode="card",minutes=3)
        self.assertEqual(s["total"],2)
        s = self.answer(s,"good")
        self.assertGreater(s["feedback"]["due"],self.now)
        s = self.answer(s,"good")
        self.assertEqual(self.call("home")["today"]["due"],1)
        self.assertEqual(self.call("home")["today"]["new"],0)
        self.assertEqual(s["summary"]["graded"],0)
        self.assertEqual(s["summary"]["points"],0)

    def test_short_review_inside_daily_session(self):
        self.configure(new=2,goal=4)
        s = self.start(filter="daily",shuffle=False)
        self.assertEqual(s["question"]["item"]["id"],self.w["id"])
        s = self.answer(s,"good")
        self.now += 301
        s = self.answer(s,"good")
        self.assertEqual(s["question"]["item"]["id"],self.w["id"])
        self.assertNotEqual(s["question"]["mode"],"card")
        self.assertEqual(s["total"],4)
        self.assertEqual(self.call("resume",id=s["id"])["question"],s["question"])

    def test_reinitialize_keeps_history(self):
        self.practice("spell",self.w["en"])
        before = self.call("home")
        lan.initialize(self.path)
        self.assertEqual(self.call("home"),before)
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(),[])
