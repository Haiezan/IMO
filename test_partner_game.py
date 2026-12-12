"""Partner Isles integration tests through the family game's transaction boundary."""
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime
from itertools import count
from pathlib import Path
from unittest.mock import patch

import game_time
import games
import growth_awards
import lan
import partner_game


def report(**overrides):
    return dict(dict(win=True, rank="A", mvp="water", waves=1, damage=127, heal=19,
                     guard=2, skills=5, dodges=3, swaps=1, seconds=31), **overrides)


class PartnerGame(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "family.sqlite3"
        lan.initialize(self.path)
        self.db = lan.connect(self.path)
        self.addCleanup(self.db.close)
        normal_day = patch.object(games, "FREE_DAY", date(2000, 1, 1))
        normal_day.start()
        self.addCleanup(normal_day.stop)
        self.tokens = count(1)
        self.fee = 3
        today = date.today().isoformat()
        question = next(k for k, v in lan.reward_assets()[0].items() if v[0] == 3)
        with self.db:
            self.db.executemany("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",
                                [(k, k, b"", b"") for k in ("A", "B", "C", "parent")])
            self.db.execute("INSERT INTO administrators VALUES('parent')")
            for owner in ("A", "C"):
                # A has ten points. C completed the target without earning points.
                attempt = dict(id=question, grade=3, key="daily-3-"+today, day=today, ok=owner=="A")
                for key, value in (("target:3", 1), ("attempt:"+question, attempt),
                                   ("draw:2:1", "pokemon-25"), ("draw:3:1", "pokemon-25"),
                                   ("draw:2:2", "retired-card")):
                    self.db.execute("INSERT INTO progress VALUES(?,?,?,?)", (owner, key, "1", json.dumps(value)))

    def free(self):
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        self.fee = 0

    def call(self, action="status", slot="duel", *, owner="A", grade=3, preview=False, **kwargs):
        with closing(lan.connect(self.path)) as db:
            account = (owner, owner, None, 3)
            data = dict(op="partner", action=action, slot=slot, grade=grade, parkClient="tablet")
            if action != "status":
                current = games.command(db, account, dict(data, action="status"), lan.account_snapshot)
                data.update(token=f"cmd-{next(self.tokens)}", version=current["version"],
                            run=current["profile"]["runs"].get(slot, {}).get("id"))
            data.update(kwargs)
            return games.command(db, account, data, lan.account_snapshot, growth_preview=preview)

    def start(self, slot="duel", **kwargs):
        options = dict(mode="duel" if slot == "duel" else "explore", map="forest", level="easy",
                       control="manual", team=["fire", "water"], fee=self.fee)
        return self.call("start", slot, **dict(options, **kwargs))

    def test_ticket_requires_collection_study_and_current_price(self):
        self.assertEqual(self.call()["collection"], ["pokemon-25"])
        self.assertFalse(self.call(owner="B")["available"])
        self.assertTrue(self.call(owner="B", preview=True)["available"])
        for kwargs, why in ((dict(owner="B"), "收藏"), (dict(owner="B", preview=True), "学习"),
                            (dict(owner="C"), "积分"), (dict(fee=0), "票价"),
                            (dict(grade=4), "年级")):
            with self.subTest(why=why), self.assertRaisesRegex(games.Rule, why):
                self.start(**kwargs)
        self.assertEqual(self.db.execute("SELECT count(*) FROM partner_profiles").fetchone()[0], 0)
        self.assertEqual(games.spent(self.db, "A", 3), 0)
        self.free()
        result = self.start(owner="B")
        self.assertEqual((result["balance"], result["spent"]), (0, 0))
        self.assertEqual(result["collection"], [])

    def test_atomic_start_idempotent_retries_and_stale_tabs(self):
        # Invalid clock client fails after inserting the ticket and fee. Neither should survive.
        with self.assertRaises(games.Rule):
            self.start(token="retry", parkClient="")
        self.assertEqual(games.spent(self.db, "A", 3), 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM partner_tickets").fetchone()[0], 0)
        self.assertEqual(self.call()["version"], 0)
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.map(lambda _: self.start(token="retry", version=0), range(2))
        self.assertEqual(a["profile"], b["profile"])
        self.assertEqual(a["version"], 1)
        self.assertEqual(lan.account_snapshot(self.db, "A")["points"], 7)
        self.assertEqual(self.db.execute("SELECT count(*) FROM partner_tickets").fetchone()[0], 1)
        with self.assertRaisesRegex(games.Rule, "未完成"):
            self.start()
        with self.assertRaisesRegex(games.Rule, "另一页面"):
            self.call("save", version=0, saved={"x": 5})
        self.call("save", saved={"x": 3})
        late = self.start(token="retry", version=0)
        self.assertEqual(late["profile"]["runs"]["duel"]["saved"], {"x": 3})
        self.assertEqual(late["version"], 2)
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: self.call("result", stats=report(), version=2, token="final"), range(2)))
        self.assertEqual(sum(r["earned"] for r in results), 3)
        self.assertEqual(self.call()["profile"]["matches"], 1)
        with self.assertRaisesRegex(games.Rule, "门票已使用"):
            self.start(token="retry")
        with self.assertRaises(games.Rule):
            self.call("result", stats=report())
        self.assertEqual(lan.account_snapshot(self.db, "A")["points"], 7)

    def test_isolation_between_owners_and_slots_and_validated_inputs(self):
        self.free()
        for kwargs in (dict(token=""), dict(token="x"*81), dict(mode="explore"), dict(level="bad"),
                       dict(control=None), dict(map="void"), dict(team=[]), dict(team=["fire", "fire"]),
                       dict(team=["fire", "ice"]), dict(slot="expedition", mode="boss"), dict(slot="bad")):
            with self.subTest(kwargs=kwargs), self.assertRaises(games.Rule):
                self.start(**kwargs)
        a = self.start(token="same")["profile"]["runs"]["duel"]
        b = self.start(owner="B", token="same")["profile"]["runs"]["duel"]
        self.assertNotEqual(a["id"], b["id"])
        with self.assertRaises(games.Rule):
            self.call("leave", owner="B", run=a["id"])
        self.start("expedition")
        with self.assertRaises(games.Rule):
            self.call("save", "expedition", run=a["id"], saved={"x": 9})
        with self.assertRaises(games.Rule):
            self.call("event", flag="guide")
        with self.assertRaises(games.Rule):
            self.call("other")
        self.call("event", "expedition", flag="guide")
        self.call("result", stats=report())
        self.assertEqual(list(self.call()["profile"]["runs"]), ["expedition"])
        self.assertEqual(self.call()["profile"]["flags"], ["guide"])
        other = self.call(owner="B")["profile"]
        self.assertEqual((other["runs"], other["badges"], other["shards"]), ({"duel": b}, [], 0))

    def test_pause_recovery_clock_parent_limits_and_expiry(self):
        epoch = datetime(2026, 1, 7, 14, tzinfo=game_time.ZONE).timestamp()
        with patch.object(game_time, "time") as game_clock:
            clock = game_clock.time
            clock.return_value = epoch
            def limit(minutes):
                code, _ = game_time.configure(self.db, "parent", {"id":"A", "minutes":minutes})
                self.assertEqual(code, 200)
            limit(1)
            started = self.start("expedition")
            self.assertEqual(started["playTime"]["remainingSeconds"], 60)
            saved = {"v":1, "x":-11, "z":10, "puzzle":1}
            clock.return_value += 6
            self.call("pause", "expedition", saved=saved)
            clock.return_value += 30
            self.assertEqual(self.call()["playTime"]["usedSeconds"], 6)
            limit(0)
            with self.assertRaisesRegex(games.Rule, "暂停"):
                self.call("resume", "expedition")
            with self.assertRaisesRegex(games.Rule, "暂停"):
                self.start()
            limit(1)
            resumed = self.call("resume", "expedition")
            self.assertEqual(resumed["profile"]["runs"]["expedition"]["saved"], saved)
            for _ in range(8):
                clock.return_value += 6
                self.call("save", "expedition", saved=saved)
            clock.return_value += 6
            paused = self.call("pause", "expedition", saved=saved)
            self.assertEqual(paused["playTime"]["remainingSeconds"], 0)
            for action in ("event", "resume"):
                with self.assertRaisesRegex(games.Rule, "时间已用完"):
                    self.call(action, "expedition", flag="guide")
            clock.return_value += 86400
            self.assertEqual(self.call("resume", "expedition")["playTime"]["usedSeconds"], 0)
            self.assertEqual(games.spent(self.db, "A", 3), 3)

    def test_save_rejects_bad_snapshots_and_rolls_back_discovery(self):
        self.start("expedition")
        self.call("event", "expedition", flag="guide", saved={"v":1})
        before = self.call()
        for saved in ({"x":float("nan")}, {"x":"a"*18000}, ["not an object"]):
            with self.assertRaises(games.Rule):
                self.call("event", "expedition", flag="seed", saved=saved)
            current = self.call()
            self.assertEqual((current["version"], current["profile"]), (before["version"], before["profile"]))

    def test_story_branching_sidequests_dungeon_and_second_route(self):
        def event(flag, **kwargs):
            return self.call("event", "expedition", flag=flag, saved={"v":1,"x":-11}, **kwargs)
        self.start("expedition")
        for flag in ("unknown", "rescue", "beacon", "owl", "chest", "forkSun", "sluice", "chime"):
            with self.assertRaises(games.Rule):
                event(flag)
        with self.assertRaisesRegex(games.Rule, "三声钟"):
            self.call("result", "expedition", stats=report())
        self.assertEqual(event("guide")["earned"], 0)
        with self.assertRaises(games.Rule):
            event("secret")
        self.assertEqual(event("seed")["earned"], 3)
        self.assertEqual(event("seed")["earned"], 0)
        event("dew")
        self.assertEqual(event("rescue")["earned"], 5)
        for flag in ("chest", "beacon", "owl"):
            event(flag)
        with self.assertRaises(games.Rule):
            event("sluice")
        event("forkSun")
        with self.assertRaises(games.Rule):
            event("forkMoon")
        event("sluice")
        event("wind")
        event("crystal")
        event("chime")
        self.start(mode="boss", team=["grass", "water"])
        self.call("result", stats=report())
        event("secret")
        defeat = self.call("result", "expedition", stats=report(win=False, waves=0))
        self.assertNotIn("crown", defeat["profile"]["flags"])
        settled = self.call("result", "expedition", stats=report(), token="bell")
        self.assertEqual(settled["earned"], 5)
        self.assertEqual(self.call("result", "expedition", stats=report(), token="bell")["earned"], 0)
        with self.assertRaises(games.Rule):
            self.call("result", "expedition", stats=report(), token="different")
        self.assertEqual(self.call()["profile"], settled["profile"])
        profile = settled["profile"]
        self.assertEqual(set(profile["roster"]), set(partner_game.IDS))
        self.assertEqual((profile["wins"],profile["matches"]), (1,1))
        self.assertEqual(set(profile["badges"]), {"crown", "secret", "first", "rescue", "boss", "wind", "crystal"})
        self.call("leave", "expedition")
        restarted = self.start("expedition")["profile"]
        self.assertEqual(restarted["flags"], [])
        self.assertEqual(restarted["discoveries"], profile["discoveries"])
        for flag in ("guide", "dew", "seed", "rescue", "beacon", "secret"):
            self.assertEqual(event(flag)["earned"], 0)
        self.assertEqual(event("forkMoon")["earned"], 3)
        self.assertEqual(games.spent(self.db, "A", 3), 9)

    def test_validate_and_bound_combat_history_rewards_and_growth(self):
        self.free()
        before = lan.account_snapshot(self.db, "A")
        self.start(mode="survival", level="hard", map="ice", control="assist")
        for stats in (None, {}, report(win=1), report(rank="SS"), report(mvp="light"),
                      report(damage=0,waves=3), report(waves=4), report(win=False,waves=3),
                      report(waves=1), report(heal=-1), report(skills=True), report(seconds=1000001)):
            with self.subTest(stats=stats), self.assertRaises(games.Rule):
                self.call("result", stats=stats)
        saved = self.call("result", stats=report(waves=3, bonus=9999))
        self.assertEqual(saved["earned"], 3)
        self.assertNotIn("bonus", saved["profile"]["history"][0])
        self.assertEqual(saved["profile"]["history"][0]["mode"], "survival")
        self.assertEqual(saved["profile"]["history"][0]["map"], "ice")
        for mode, region in (("boss", "lava"), ("duel", "forest")):
            self.start(mode=mode, map=region, control="auto")
            self.assertEqual(self.call("result", stats=report())["earned"], 3)
        self.start()
        failed = self.call("result", stats=report(win=False, waves=0))["profile"]
        self.assertEqual((failed["streak"], failed["best"], failed["matches"]), (0,3,4))
        self.assertEqual(set(failed["badges"]), {"first","boss","trio","streak"})
        for i in range(14):
            self.start()
            out = self.call("result", stats=report(seconds=100+i))
            self.assertEqual(out["earned"], 0)
        self.assertEqual(out["profile"]["heroes"]["water"]["bond"], 15)
        self.assertEqual(out["profile"]["heroes"]["light"]["bond"], 0)
        self.assertEqual(out["profile"]["shards"], 9)
        self.assertEqual([r["seconds"] for r in out["profile"]["history"]], list(range(113,103,-1)))
        self.start()
        self.assertEqual(self.call("leave")["profile"]["streak"], 0)
        keepsakes = [r for r in growth_awards.game_keepsakes(self.db,"A") if r["source"]=="伙伴群岛"]
        self.assertCountEqual([k["title"] for k in keepsakes], [partner_game.BADGES[k] for k in failed["badges"]])
        self.assertEqual(before, lan.account_snapshot(self.db, "A"))

    def test_shared_training_across_modes_and_level_cap(self):
        def train(item, hero="fire", **kwargs):
            return self.call("train", hero=hero, item=item, **kwargs)["profile"]
        for item, hero in (("level","fire"), ("skin","water"), ("speed","dark"), ("unknown","water")):
            with self.assertRaises(games.Rule):
                train(item, hero)
        self.start("expedition")
        for flag in ("guide","seed","dew","rescue"):
            self.call("event", "expedition", flag=flag)
        self.assertEqual(train("level", token="up")["shards"], 10)
        self.assertEqual(train("level", token="up")["shards"], 10)
        self.assertEqual(train("level")["heroes"]["fire"]["level"], 3)
        self.assertTrue(train("skin")["heroes"]["fire"]["skin"])
        self.assertFalse(train("skin")["heroes"]["fire"]["skin"])
        train("level")
        self.assertEqual(train("level")["shards"], 1)
        with self.assertRaises(games.Rule):
            train("level")
        for gear in ("power", "guard", "speed"):
            self.assertEqual(train(gear, "grass")["heroes"]["grass"]["gear"], gear)
        profile = self.start(team=["grass", "fire"])["profile"]
        self.assertEqual(profile["heroes"]["fire"]["level"], 5)
        self.assertEqual(profile["runs"]["duel"]["team"], ["grass","fire"])
        self.assertEqual(profile["runs"]["expedition"]["team"], ["fire","water"])

    def test_classic_room_and_existing_progress_survive_schema_reopen(self):
        classic = games.command(self.db, ("A", "A"),
                                dict(grade=3, op="start", kind="ai", token="old", card="pokemon-25"),
                                lan.account_snapshot)["game"]
        with self.db:
            self.db.execute("INSERT INTO duel_badges VALUES('A',3,'reader')")
            self.db.execute("INSERT INTO expedition_keepsakes VALUES('A',3,?)",
                            (json.dumps({"chapter":1,"team":[]}),))
        def prior_rows():
            return [self.db.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall()
                    for table in ("games","game_members","game_requests","duel_badges","expedition_keepsakes")]
        old = prior_rows()
        self.start("expedition")
        snapshot = self.call("pause", "expedition", saved={"v":1, "x":-9})
        lan.initialize(self.path)
        self.assertEqual(prior_rows(), old)
        self.assertEqual(snapshot["profile"], self.call()["profile"])
        self.assertEqual(self.call()["collection"], ["pokemon-25"])
        self.assertEqual(self.db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])
        status = games.command(self.db, ("A","A"), dict(grade=3, op="status"), lan.account_snapshot)
        self.assertEqual(status["game"]["id"], classic["id"])
        self.assertIn("reader", status["duelBadges"])
        self.assertEqual(status["expeditionCard"]["chapter"], 1)
        self.assertEqual(status["spent"], 6)


    def test_existing_save_and_optional_isles(self):
        self.free()
        self.start("expedition")
        old = self.call("pause","expedition",saved={"x":88})["profile"]
        old["heroes"]["water"]["level"] = 4
        for k in ("wind","crystal"):
            del old["heroes"][k]
        with self.db:
            self.db.execute("UPDATE partner_profiles SET state=? WHERE owner='A'",(json.dumps(old),))
        updated = self.call()["profile"]
        self.assertEqual(updated["runs"],old["runs"])
        self.assertEqual(updated["heroes"]["water"]["level"],4)
        self.assertEqual(updated["heroes"]["wind"]["level"],1)
        def unlock(k):
            return self.call("event","expedition",flag=k)
        for k in ("wind","crystal"):
            with self.assertRaises(games.Rule):
                unlock(k)
        for k in ("guide","dew","seed","rescue"):
            unlock(k)
        self.assertEqual(unlock("wind")["earned"],5)
        self.assertEqual(unlock("wind")["earned"],0)
        for k in ("beacon","forkMoon","sluice"):
            unlock(k)
        self.assertEqual(unlock("crystal")["earned"],5)
        self.assertEqual(unlock("crystal")["earned"],0)
        self.assertTrue({"wind","crystal"} <= set(self.call()["profile"]["badges"]))
        self.start("duel",team=["wind","crystal"])


if __name__ == "__main__":
    unittest.main()
