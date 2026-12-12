"""End-to-end family transaction tests with temporary students and a published book."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from unittest import TestCase, skipUnless
from unittest.mock import patch

import english_catalog
import english_engine
import game_time
import games
import growth_awards
import lan


class ChaseTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "practice.db"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        clock = patch("time.time", return_value=1797004800)
        self.clock = clock.start()
        self.addCleanup(clock.stop)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,grade,salt,password) VALUES(?,?,1,0,0)",
                                [(u, u) for u in ("a", "b", "parent")])
            self.db.execute("INSERT INTO administrators VALUES('parent')")
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")

    def call(self, op, owner="a", grade=1, **opts):
        with closing(lan.connect(self.path)) as db:
            return games.command(db, (owner, owner, 0, 1), dict(op=op, grade=grade, parkClient="pc", **opts),
                                 lan.account_snapshot)

    def start(self, **config):
        return self.call("chaseStart", **config)["id"]

    def finish(self, run, **values):
        result = dict(correct=40, errors=0, maxCombo=40, words=0, won=True, coins=1, elapsed=12, active=11,
                      keys={"f":dict(correct=20, errors=0, ms=5100), "j":dict(correct=20, errors=0, ms=5900)},
                      pairs={"fj":dict(correct=10, errors=0, ms=2200)})
        result.update(values)
        self.clock.return_value += result["elapsed"]
        return self.call("chaseSettle", id=run, result=result)

    def publish(self):
        with self.db:
            rev = english_catalog.draft(self.db, "gz-1a")["revision"]
            english_catalog.publish(self.db, "gz-1a", rev, "parent")
        data = self.call("chaseEnglish")
        return [i for i in data["items"] if i["kind"] == "word" and "spell" in i["available"]]

    def test_period_totals_are_not_limited_to_recent_history(self):
        self.finish(self.start(inputMode="touch"))
        receipt = self.finish(self.start())
        with self.db:
            self.db.executemany("""INSERT INTO chase_runs
                SELECT owner,?,grade,started,config,contract,finished,receipt FROM chase_runs WHERE id=?""",
                [(str(i), receipt["stats"]["id"]) for i in range(210)])
        status = self.call("chaseStatus")
        self.assertEqual(len(status["history"]), 200)
        self.assertEqual(status["periods"]["month"]["runs"], 211)
        self.assertEqual(status["periods"]["week"]["correct"], 211*40)
        touch = self.call("chaseStatus", inputMode="touch")
        self.assertEqual(len(touch["history"]), 1)
        self.assertEqual(touch["periods"]["week"]["correct"], 40)
        self.assertEqual(touch["periods"]["month"]["runs"], 1)
        self.assertEqual(self.call("chaseStatus", owner="b")["periods"]["week"]["runs"], 0)
        self.clock.return_value += 32*86400
        self.assertEqual(self.call("chaseStatus")["periods"]["month"]["runs"], 0)

    def test_park_permissions_time_and_scope(self):
        self.assertEqual(self.call("hub")["chase"], dict(stage=1, bestWpm=0, touchStage=1, touchBestWpm=0))
        with self.db:
            self.db.execute("DELETE FROM park_settings")
        with self.assertRaisesRegex(games.Rule, "每日"):
            self.start()
        with self.assertRaisesRegex(games.Rule, "年级"):
            self.start(grade=4)
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        run = self.start()
        self.clock.return_value += 30
        self.assertEqual(self.call("parkPulse", clockActivity="chase")["usedSeconds"], 0)
        self.clock.return_value += 10
        self.assertEqual(self.call("parkPulse", clockActivity="chase")["usedSeconds"], 10)
        self.clock.return_value += 2
        self.assertEqual(self.call("parkStop", clockActivity="chase")["usedSeconds"], 12)
        self.clock.return_value += 42
        self.assertEqual(self.call("parkPulse", clockActivity="chase")["usedSeconds"], 12)
        self.assertEqual(game_time.configure(self.db, "parent", dict(id="a", minutes=0))[0], 200)
        with self.assertRaisesRegex(games.Rule, "暂停"):
            self.start()
        with self.assertRaisesRegex(games.Rule, "暂停"):
            self.start(inputMode="touch")
        with self.assertRaisesRegex(games.Rule, "本账号"):
            self.call("chaseSettle", owner="b", id=run)
        receipt = self.finish(run)
        self.assertEqual((receipt["points"], receipt["stars"], receipt["status"]["coins"]), (0, 3, 1))
        self.assertEqual(self.call("chaseSettle", id=run), receipt)
        self.assertEqual(self.call("chaseStatus", owner="b")["history"], [])
        self.assertEqual(self.call("hub")["chase"]["bestWpm"], 40)
        self.assertIn("chase", self.call("hub")["recent"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0], 0)
        self.assertEqual({k["title"] for k in growth_awards.game_keepsakes(self.db, "a")}, set(receipt["unlocked"]))

    def test_legacy_runs_and_mode_locked_at_start(self):
        old = self.start()
        self.finish(old, errors=2, missed={"cat":2})
        pending = self.start()
        # Simulate both a settled and an unfinished pre-touch run.
        with self.db:
            self.db.execute("""UPDATE chase_runs SET config=json_remove(config,'$.inputMode'),
                            receipt=json_remove(receipt,'$.stats.inputMode')""")
            self.db.execute("UPDATE chase_profiles SET state=json_remove(state,'$.touch')")
        self.assertEqual(self.call("hub")["chase"]["touchBestWpm"], 0)
        self.assertEqual(self.call("chaseStatus", inputMode="touch")["coins"], 1)
        run = self.start(inputMode="touch")
        receipt = self.finish(run, inputMode="keyboard", correct=90, errors=3, coins=3,
                              keys={"x":dict(correct=90, errors=3, ms=8000)},
                              pairs={"xx":dict(correct=89, errors=3, ms=7950)}, missed={"dog":3})
        self.assertEqual(receipt["stats"]["inputMode"], "touch")
        self.assertEqual(receipt, self.call("chaseSettle", id=run, inputMode="keyboard"))
        self.assertEqual(self.finish(pending, inputMode="touch")["stats"]["inputMode"], "keyboard")
        retry = self.call("chaseSettle", id=old, inputMode="touch")
        self.assertEqual(retry["stats"]["inputMode"], "keyboard")
        keyboard = self.call("chaseStatus")
        touch = self.call("chaseStatus", inputMode="touch")
        self.assertEqual(keyboard, retry["status"])
        self.assertEqual(keyboard, self.call("chaseStatus", inputMode="keyboard"))
        self.assertEqual((keyboard["coins"], touch["coins"], touch["runs"]), (5, 5, 1))
        self.assertEqual([r["id"] for r in keyboard["history"]], [old, pending])
        self.assertTrue(all(r["inputMode"] == "keyboard" for r in keyboard["history"]))
        self.assertEqual([r["id"] for r in touch["history"]], [run])
        self.assertEqual(keyboard["periods"]["week"]["correct"], 80)
        self.assertEqual(touch["periods"]["month"]["correct"], 90)
        self.assertEqual(set(keyboard["keys"]), {"f", "j"})
        self.assertEqual(set(touch["keys"]), {"x"})
        self.assertEqual(set(keyboard["pairs"]), {"fj"})
        self.assertEqual(set(touch["pairs"]), {"xx"})
        self.assertEqual(keyboard["missed"], {"cat":2})
        self.assertEqual(touch["missed"], {"dog":3})
        self.assertNotIn("touch", keyboard)
        self.assertEqual(self.call("hub")["chase"], dict(stage=1, bestWpm=40, touchStage=1, touchBestWpm=90))
        self.assertEqual(keyboard["achievements"], touch["achievements"])
        self.assertNotIn("初出茅庐", receipt["unlocked"])
        self.assertNotIn("超越自我", receipt["unlocked"])

    def test_independent_training_story_and_ghosts(self):
        for lesson in (1,2,3):
            self.finish(self.start(mode="training", inputMode="touch", lesson=lesson))
        self.finish(self.start(mode="story", inputMode="touch"))
        self.finish(self.start(mode="race", inputMode="touch"), pos=100, elapsed=20, trace=list(range(0,101,5)))
        with self.assertRaisesRegex(games.Rule, "测级"):
            self.start(mode="training", stage=2)
        with self.assertRaisesRegex(games.Rule, "上一关"):
            self.start(mode="story", level=2)
        self.assertEqual(self.call("chaseStatus")["ghosts"], {})
        self.finish(self.start(mode="race"), pos=100, elapsed=25, trace=list(range(0,101,4)))
        keyboard = self.call("chaseStatus")
        touch = self.call("chaseStatus", inputMode="touch")
        self.assertEqual(self.call("hub")["chase"]["touchStage"], 2)
        self.assertEqual(keyboard["stage"], 1)
        self.assertEqual((keyboard["levels"],keyboard["lessons"],keyboard["mastery"]), ({},{},{}))
        self.assertEqual(touch["levels"], {"1":3})
        self.assertEqual(len(touch["lessons"]), 3)
        self.assertEqual(keyboard["ghosts"]["100"]["elapsed"], 25)
        self.assertEqual(touch["ghosts"]["100"]["elapsed"], 20)
        self.assertEqual(self.call("chaseStatus", owner="b", inputMode="touch")["coins"], 0)

    def test_parallel_touch_and_keyboard_share_coins_and_badges(self):
        ids = [self.start(inputMode=mode) for mode in ("keyboard", "touch")]
        self.clock.return_value += 30
        def settle(i):
            keys = "abcdefghijklm" if not i else "nopqrstuvwxyz"
            result = dict(elapsed=22, active=15, correct=26, errors=0, won=True, coins=3,
                          keys={k:dict(correct=2, errors=0, ms=800) for k in keys})
            return self.call("chaseSettle", id=ids[i], result=result)
        with ThreadPoolExecutor(2) as pool:
            receipts = list(pool.map(settle, (0,1)))
        self.assertEqual({r["status"]["inputMode"] for r in receipts}, {"keyboard","touch"})
        badges = [badge for r in receipts for badge in r["unlocked"]]
        self.assertEqual(badges.count("初出茅庐"), 1)
        self.assertEqual(badges.count("键盘探索者"), 1)
        for i in (0,1):
            self.assertEqual(settle(i)["status"]["coins"], 6)
        self.assertEqual(len(growth_awards.game_keepsakes(self.db, "a")), len(badges))

    def test_touch_and_keyboard_share_english_eligibility(self):
        word = self.publish()[0]
        attempts = [dict(id=word["id"], answer=word["en"], hint=False, ms=1100)]
        opts = dict(book="gz-1a", mode="practice", cue="zh")
        touch = self.finish(self.start(**opts, inputMode="touch"), attempts=attempts)
        keyboard = self.finish(self.start(**opts), attempts=attempts)
        self.assertEqual((touch["points"], keyboard["points"]), (1, 0))
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_answers").fetchone()[0], 2)

    def test_mode_validation_and_word_challenge(self):
        for bad in ("mixed", True, None, ["touch"]):
            for op in ("chaseStart", "chaseStatus"):
                with self.assertRaisesRegex(games.Rule, "输入"):
                    self.call(op, inputMode=bad)
        options = dict(challenge="words", stage=3, mode="chase", role="police", cue="copy")
        for bad in (dict(stage=1), dict(mode="practice"), dict(role="thief"), dict(cue="listen")):
            with self.assertRaisesRegex(games.Rule, "单词追捕"):
                self.start(**(options | bad))
        short = self.finish(self.start(**options), words=4)
        missed = self.finish(self.start(**options), words=5, won=False)
        late = self.finish(self.start(**options), words=5, elapsed=61)
        won = self.finish(self.start(**options), words=5)
        self.assertEqual((short["stars"], missed["stars"], late["stars"], won["stars"]), (0,0,0,3))
        self.assertEqual(won["status"]["captures"], 1)

    def test_training_placement_history_and_samples(self):
        with self.assertRaisesRegex(games.Rule, "测级"):
            self.start(mode="training", stage=2)
        for lesson in (1, 2, 3):
            receipt = self.finish(self.start(mode="training", lesson=lesson), errors=4,
                                  missed={"cat":4}, wpm=999, accuracy=100)
            self.assertEqual(receipt["status"]["stage"], 1 + int(lesson == 3))
        p = receipt["status"]
        self.assertEqual(p["history"][0]["accuracy"], 90.9)
        self.assertEqual(p["history"][0]["wpm"], 40)
        self.assertEqual(p["keys"]["f"]["correct"], 60)
        self.assertEqual(p["pairs"]["fj"]["ms"], 6600)
        self.assertEqual(p["missed"]["cat"], 12)
        self.assertEqual(p["lessons"]["1-3"], 2)
        self.assertEqual(self.finish(self.start(mode="training", stage=2), errors=30)["stars"], 0)
        keys = {c:dict(correct=10, errors=0, ms=2000) for c in "abcdefghi"}
        receipt = self.finish(self.start(mode="test"), elapsed=30, active=25, correct=90, keys=keys)
        self.assertEqual(receipt["status"]["stage"], 9)
        self.assertEqual(receipt["status"]["lessons"], p["lessons"])

    def test_story_race_and_ghost(self):
        with self.assertRaisesRegex(games.Rule, "上一关"):
            self.start(mode="story", level=2)
        self.finish(self.start(mode="story", level=1))
        p = self.finish(self.start(mode="story", level=2, role="thief"))["status"]
        self.assertEqual((p["captures"], p["escapes"]), (1, 1))
        self.assertEqual(p["levels"], {"1":3, "2":3})
        trace = list(range(0, 101, 5))
        self.finish(self.start(mode="race", distance=100), pos=100, elapsed=20, trace=trace)
        self.finish(self.start(mode="race", distance=100), pos=100, elapsed=25, trace=list(range(0,101,4)))
        p = self.finish(self.start(mode="race", distance=200), pos=92, elapsed=21, won=False)["status"]
        self.assertEqual(p["ghosts"], {"100": dict(elapsed=20, trace=trace)})
        self.assertEqual(p["history"][-1]["stars"], 0)

    def test_invalid_telemetry_rejected_then_retry(self):
        run = self.start()
        for changes in (dict(elapsed=15), dict(elapsed=float("nan")), dict(correct=999),
                        dict(maxCombo=55), dict(keys={"fj":{}}), dict(correct=True)):
            with self.assertRaises(games.Rule):
                self.call("chaseSettle", id=run, result=dict(dict(elapsed=0, active=0,
                          correct=5, errors=0, won=True), **changes))
        self.assertEqual(self.call("chaseStatus")["runs"], 0)
        self.assertEqual(self.finish(run)["status"]["runs"], 1)

    @skipUnless(shutil.which("node"), "Node is required to run the JavaScript simulation")
    def test_actual_simulator_payloads_across_modes(self):
        # Use the real JavaScript clock and prompt stream. No hand-authored
        # scores, race traces or keyboard samples at this boundary.
        script = """
        import {Game} from "./dist/client/speed-chase/engine.js";
        const configs = [{mode:"chase"}, {mode:"escape"}, {mode:"race",distance:100},
            {mode:"practice",duration:20}, {mode:"test"},
            ...Array.from({length:27}, (_,i)=>({mode:"training",stage:1+Math.floor(i/3),lesson:1+i%3})),
            ...Array.from({length:18}, (_,i)=>({mode:"story",level:i+1})),
            {challenge:"words",inputMode:"keyboard"}, {challenge:"words",inputMode:"touch"}];
        const receipts=configs.map((options,i)=>{
            const g = new Game({...options,difficulty:1,seed:317+i});
            for(let n=0;n<3000 && !g.done;n++){
                if(n===4)g.input(g.typing.expected==="x" ? "a" : "x");
                g.input(g.typing.expected);
                g.step(.15);
            }
            if(!g.done || !g.won) throw Error(JSON.stringify(options));
            return [g.config,g.result()];
        });
        process.stdout.write(JSON.stringify(receipts));
        """
        out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True,
                             timeout=60, cwd=Path(__file__).parent)
        self.assertEqual(out.returncode, 0, out.stderr.decode("utf8", "replace"))
        for opts, result in json.loads(out.stdout):
            with self.subTest(mode=opts["mode"], stage=opts["stage"], level=opts["level"]):
                receipt = self.finish(self.start(**opts), **result)
                self.assertEqual(receipt["stats"]["inputMode"], opts.get("inputMode", "keyboard"))
                if opts["challenge"] == "words":
                    self.assertGreaterEqual(receipt["stats"]["words"], 5)
                    self.assertGreater(receipt["stats"]["stars"], 0)
                for key in ("won", "wpm", "cpm", "accuracy", "words", "maxCombo"):
                    self.assertEqual(receipt["stats"][key], result[key])
        state = self.call("chaseStatus")
        self.assertEqual((state["stage"], len(state["lessons"]), len(state["levels"])), (9, 27, 18))
        self.assertIn("100", state["ghosts"])
        touch = self.call("chaseStatus", inputMode="touch")
        self.assertEqual((state["runs"], touch["runs"], touch["captures"]), (51, 1, 1))

    def test_parent_book_scope_and_withdrawal(self):
        self.assertEqual(self.call("chaseEnglish")["books"], [])
        words = self.publish()
        unit = words[0]["unit"]
        lock = dict(book="gz-1a", locked=True, units=[unit], rangeMode="single")
        self.assertEqual(english_engine.configure(self.db, "a", 1, lock, "parent")[0], 200)
        self.assertEqual({i["unit"] for i in self.call("chaseEnglish")["items"]}, {unit})
        run = self.start(cue="zh", book="gz-1a")
        other = next(i for i in words if i["unit"] != unit)
        with self.assertRaisesRegex(games.Rule, "范围"):
            self.finish(run, attempts=[dict(id=other["id"], answer=other["en"], hint=False, ms=1000)])
        self.assertEqual(self.call("chaseStatus")["runs"], 0)
        self.assertEqual(english_engine.configure(self.db, "a", 1, dict(disabled=["games"]), "parent")[0], 200)
        with self.assertRaisesRegex(games.Rule, "关闭"):
            self.call("chaseEnglish")
        receipt = self.finish(run, attempts=[dict(id=words[0]["id"], answer=words[0]["en"], hint=False, ms=1000)])
        self.assertTrue(receipt["englishNote"])
        self.assertEqual(receipt["points"], 0)
        self.assertEqual(receipt["status"]["runs"], 1)

    def test_blind_spelling_reuses_ledger_once_and_copy_is_private(self):
        words = self.publish()
        answers = [dict(id=i["id"], answer=i["en"], hint=False, ms=1000) for i in words[:3]]
        answers[1]["hint"] = True
        answers[2]["answer"] = "incorrect"
        self.finish(self.start(book="gz-1a"), attempts=answers)
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_answers").fetchone()[0], 0)
        run = self.start(book="gz-1a", cue="zh")
        self.clock.return_value += 30
        result = dict(elapsed=20, active=12, correct=40, errors=1, won=True, attempts=answers+answers,
                      missed={"plane":1}, keys={"a":dict(correct=1, errors=1, ms=12)})
        with ThreadPoolExecutor(2) as pool:
            replies = list(pool.map(lambda _: self.call("chaseSettle", id=run, result=result), range(2)))
        self.assertEqual(replies[0], replies[1])
        first = replies[0]
        self.assertEqual((first["points"], first["xp"], first["englishDone"]), (1,1,3))
        self.assertNotIn("a", first["status"]["keys"])
        self.assertEqual(first["status"]["missed"]["plane"], 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_answers").fetchone()[0], 3)
        items = {i["id"]:i for i in self.call("chaseEnglish")["items"]}
        self.assertTrue(items[answers[0]["id"]]["learned"])
        self.assertTrue(items[answers[2]["id"]]["wrong"])
        self.assertEqual(self.finish(self.start(book="gz-1a", cue="listen"), attempts=answers)["points"], 0)

    def test_english_terms_snapshot_due_queue_and_growth_policy(self):
        words = self.publish()
        answers = [dict(id=i["id"], answer=i["en"], hint=False, ms=1250) for i in words[:3]]
        setup = dict(mode="practice", book="gz-1a", cue="zh")
        opened = self.start(**setup)
        with self.db:
            self.db.execute("INSERT INTO household_reward_rules(rule,points) VALUES('english.first',4)")
        # An existing session retains its price. The next one uses the new price.
        self.assertEqual(self.finish(opened, attempts=answers[:1])["points"], 1)
        self.assertEqual(self.finish(self.start(**setup), attempts=answers[1:2])["points"], 4)
        self.clock.return_value += 86400
        self.assertTrue(self.call("chaseEnglish")["items"][0]["due"])
        self.assertEqual(self.finish(self.start(**setup), attempts=answers[:1])["points"], 1)
        self.assertEqual(self.finish(self.start(**setup), attempts=answers[:1])["points"], 0)
        with self.db:
            self.db.execute("""INSERT INTO growth_enrolments(owner,start_day,actor)
                               VALUES('a','2026-12-01','parent')""")
        # B does not pay A's first-answer price, even if an English answer is right.
        self.assertEqual(self.finish(self.start(**setup), attempts=answers[2:])["points"], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM growth_english_contracts").fetchone()[0], 1)

    def test_no_rewards_for_invalid_spelling_or_foreign_evidence(self):
        word = self.publish()[0]
        run = self.start(mode="practice", cue="zh", book="gz-1a")
        self.clock.return_value += 20
        sample = dict(elapsed=10, active=4, correct=0, errors=8, won=False,
                      attempts=[dict(id=word["id"], answer=word["en"], ms=500, hint=False)])
        with self.assertRaisesRegex(games.Rule, "拼写长度"):
            self.call("chaseSettle", id=run, result=sample)
        self.assertEqual(self.db.execute("SELECT count(*) FROM english_answers").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM family_ledger").fetchone()[0], 0)
        self.assertEqual(self.call("chaseStatus")["runs"], 0)
