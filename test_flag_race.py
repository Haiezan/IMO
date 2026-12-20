"""Exercise adjudication with a fake match clock and a private, disposable family database."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import flag_questions as questions
import flag_race
import flag_town
import games
import lan
from park_rules import Rule


class FlagRace(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        path = Path(tmp.name) / "match.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        self.addCleanup(flag_race.ROOMS.clear)
        self.grades = [3, 3, 3, 3, 4]
        self.code = ""
        with self.db:
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
            for i, grade in enumerate(self.grades):
                self.db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,?)",
                                (f"private{i}", f"name{i}", b"", b"", grade))
        clock = patch.object(flag_race, "time")
        self.clock = clock.start().monotonic
        self.clock.return_value = 100
        self.addCleanup(clock.stop)

    @property
    def room(self):
        return next(r for r in flag_race.ROOMS.values() if r.members)

    def send(self, i, cmd, **extra):
        d = dict(op="flag-race", tab=f"tab{i}", grade=self.grades[i], code=self.code,
                 cmd=cmd, mode="turn", subjects=dict(math="", zh="", en="", life=""), count=2)
        if any(r.members for r in flag_race.ROOMS.values()):
            d.update(token=self.room.token)
        d.update(extra)
        response = games.command(self.db, (f"private{i}", f"name{i}", False, self.grades[i]),
                                 d, lan.account_snapshot)
        return response.get("room", response)

    def after(self, seconds, i=0):
        self.clock.return_value += seconds
        return self.send(i, "poll")

    def start(self, mode="turn", ids=(0, 1), game="summit", **settings):
        self.code = self.send(0, "create", mode=mode, game=game, **settings)["code"]
        for i in ids[1:]:
            self.send(i, "join")
        for i in ids:
            self.send(i, "ready", ready=True)
        self.send(0, "start")
        return self.after(3.1)

    def answer(self, i, ok=True, **extra):
        r = self.room
        q = r.question(r.turn if r.local else i)
        pick = q["options"].index(q["answer"])
        return self.send(i, "answer", choice=pick if ok else (pick + 1) % 3, **extra)

    def test_all_grades_and_catalog(self):
        for grade in range(1,9):
            for s, pools in questions.topics_for(grade).items():
                self.assertGreater(sum(map(len, pools.values())), 30)
                for pool in pools.values():
                    for q in pool:
                        self.assertEqual(len(set(q["options"])),3)
                        self.assertIn(q["answer"],q["options"])
                        self.assertTrue(q["source"].startswith(f"basic-{s}-{grade}-"))
                for mode in ("turn", "rush"):
                    cfg = flag_race.settings(dict(mode=mode, subjects={s:""}))
                    deck = questions.deck(self.db, [("private0",grade)], [grade]*4, cfg)
                    qs = [q["text"] for pack in deck for q in pack.values()]
                    self.assertEqual(len(qs), 32 if mode=="turn" else 10)
                    self.assertEqual(len(set(qs)), len(qs))

    def test_four_player_privacy_capacity_and_host(self):
        self.code = self.send(0, "create")["code"]
        self.assertRegex(self.code,r"^[0-9]{6}$")
        self.send(0,"ready",ready=True)
        for i in (1,2,3):
            state = self.send(i,"join")
        self.assertFalse(any(p["ready"] for p in state["players"]))
        self.assertNotIn("private",str(state))
        with self.assertRaises(Rule):
            self.send(4,"join")
        with self.assertRaises(Rule):
            self.send(0,"create",tab="other")
        with self.assertRaises(Rule):
            self.send(2,"start")
        self.send(0,"leave")
        self.assertTrue(self.send(1,"poll")["host"])

    def test_cross_grade_and_reconnect(self):
        s = self.start(ids=(0,4))
        self.assertEqual(s["turn"],0)
        self.assertNotIn("text",s)
        with self.assertRaises(Rule):
            self.send(4,"open")
        s = self.send(0,"open",ticket=True)
        self.assertNotIn("answer",s)
        self.assertNotIn("why",s)
        self.assertEqual(self.send(0,"resume")["token"],s["token"])
        self.assertEqual(self.send(0,"resume",tab="other"),{})
        self.assertTrue(self.send(4,"answer",choice=1)["trial"])
        self.assertFalse(self.room.answers)
        self.answer(0)
        self.send(0,"answer",choice=1,token=s["token"])
        self.assertEqual(len(self.room.answers),1)
        self.assertIn("-4-",self.room.question(1)["source"])
        self.send(4,"open")
        q=self.room.question(1)
        s=self.send(4,"answer",choice=q["options"].index(q["answer"]))
        self.assertEqual([p["pos"] for p in s["players"]],[3,2])
        self.assertIsNone(s["report"][0]["choice"])
        self.send(0,"next")
        self.assertEqual(self.send(4,"next")["turn"],1)

    def test_timeouts_and_stepping(self):
        self.send(0,"local", subjects={"math":"应用题"})
        self.after(3)
        self.assertEqual(self.room.question(0)["topic"], "应用题")
        self.send(0,"open",ticket=True)
        s = self.after(21)
        self.assertEqual(s["turn"],1)
        self.assertFalse(s["players"][0]["ticket"])
        self.assertEqual(s["players"][0]["pos"],0)
        self.send(0,"open")
        self.answer(0)
        self.assertFalse(self.room.report[0]["choice"])
        self.assertEqual(self.room.report[1]["move"],2)

    def test_local_sudden_death_and_shared_flag(self):
        for both in (True, False):
            self.send(0, "local")
            self.after(3)
            for k in range(4):
                for j in range(2):
                    self.send(0,"open",ticket=k==0)
                    self.answer(0)
                self.send(0,"next")
            self.assertEqual(self.room.extra,1)
            for k in range(2 if both else 1):
                for j in range(2):
                    self.send(0,"open")
                    self.answer(0,both or self.room.turn==0)
                s=self.send(0,"next")
            self.assertEqual(s["winners"],[0,1] if both else [0])
            self.assertEqual(s["players"][0]["hits"],4)
            self.send(0,"leave")

    def test_rush_window_duplicate_and_lockout(self):
        self.start("rush",(0,1,2,3))
        for i in range(4):
            self.send(i,"loaded")
        read = self.send(0,"poll")
        self.assertEqual(read["phase"],"read")
        with self.assertRaises(Rule):
            self.send(1,"buzz")
        s=self.after(3.01)
        self.send(0,"buzz",seat=3)
        self.send(0,"buzz")
        self.after(.13)
        self.send(1,"buzz")
        self.after(.03)
        late=self.send(2,"buzz",token=s["token"])
        self.assertEqual(late["buzz"],[0,1])
        self.answer(0,False)
        self.answer(0)
        for i in (1,2,3):
            self.answer(i)
        self.assertEqual([p["pos"] for p in self.room.players],[0,2,1,1])
        for i in range(4):
            self.send(i,"next")
        for i in range(4):
            self.send(i,"loaded")
        self.after(3.1)
        with self.assertRaises(Rule):
            self.send(0,"buzz")
        self.after(2.1)
        self.assertEqual(self.room.stage,"answer")
        self.assertFalse(self.room.buzz)

    def test_restrictions_and_no_rewards(self):
        with self.assertRaises(Rule):
            self.send(0,"local",grade=4)
        with self.assertRaises(Rule):
            self.send(0,"local",subjects={"math":"无此专题"})
        self.start("rush")
        with self.assertRaises(Rule):
            self.send(4,"join")
        with self.db:
            self.db.execute("INSERT INTO english_prefs VALUES(?,?)",("private0", json.dumps({"disabled":["games"]})))
        self.assertEqual(self.send(0,"poll")["phase"],"closed")
        self.assertFalse(self.send(0,"catalog")["topics"]["en"])
        with self.assertRaises(Rule):
            self.send(0,"local",subjects={"en":""})
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('private0',0)")
        with self.assertRaises(Rule):
            self.send(0,"local",subjects={"math":""})
        self.assertEqual(self.db.execute("SELECT count(*) FROM progress").fetchone()[0],0)

    def test_disconnect_and_no_forfeit_win(self):
        self.start()
        self.after(11)
        self.assertEqual(self.after(8)["phase"],"closed")
        self.assertFalse(self.room.winners)

    def test_rush_grade_validation(self):
        self.code=self.send(0, "create",mode="rush")["code"]
        with self.assertRaises(Rule):
            self.send(4,"join")

    def test_four_player_countdown_departure_and_ownership(self):
        self.code=self.send(0,"create")["code"]
        for i in (1,2,3):
            self.send(i,"join")
        for i in range(4):
            self.send(i,"ready",ready=True)
        self.send(0,"start")
        self.send(0,"leave")
        s=self.after(3.1,1)
        self.assertTrue(s["host"])
        self.assertEqual(s["turn"],1)
        self.send(1,"leave")
        self.assertEqual(self.send(2,"poll")["turn"],2)
        self.assertTrue(self.send(2,"poll")["host"])

    def test_locked_english_book_and_withdrawal(self):
        import english_catalog
        book="gz-3a"
        revision=english_catalog.draft(self.db,book)["revision"]
        prefs=dict(locked=True,book=book,rangeMode="all")
        with self.db:
            english_catalog.publish(self.db,book,revision,"test")
            self.db.execute("INSERT INTO english_prefs VALUES('private0',?)",(json.dumps(prefs),))
        catalog=self.send(0,"catalog")["topics"]["en"]
        self.assertEqual(set(catalog),{questions.WORDS})
        with self.assertRaises(Rule):
            self.send(0,"local",subjects={"en":""})
        self.send(0,"local",subjects={"en":questions.WORDS})
        self.assertTrue(all(q["source"]=="en-book" for part in self.room.deck for q in part.values()))
        with self.db:
            english_catalog.withdraw(self.db,book,revision,"test")
        self.assertEqual(self.send(0,"poll")["phase"],"closed")

    def test_published_chinese_choice_items_only(self):
        rows=[dict(kind="词语",prompt=f"字词题 {i}",options=["春","夏","秋"],correct=0,
                   explanation="解析",format="choice" if i<20 else "listen") for i in range(21)]
        book=dict(grade=3,units=[dict(lessons=[dict(questions=rows)])])
        with self.db:
            self.db.execute("INSERT INTO chinese_versions VALUES('b','r',?)",(json.dumps(book),))
            self.db.execute("INSERT INTO chinese_books VALUES('b','r',NULL,1)")
        self.assertNotIn(questions.CHINESE,self.send(0,"catalog")["topics"]["zh"])
        with self.db:
            self.db.execute("UPDATE chinese_books SET live='r'")
        self.assertEqual(self.send(0,"catalog")["topics"]["zh"][questions.CHINESE],20)
        self.send(0,"local",subjects={"zh":questions.CHINESE})
        self.assertTrue(all(q["source"]=="zh-book" for part in self.room.deck for q in part.values()))
        with self.db:
            self.db.execute("UPDATE chinese_books SET live=NULL")
        self.assertEqual(self.send(0,"poll")["phase"],"closed")

    def local_turns(self, correct=(0,1), **options):
        for _ in range(len(self.room.playing)):
            seat = self.room.turn
            self.send(0, "open", ticket=seat in options.get("torches", ()))
            result = self.answer(0, seat in correct, stride=options.get("steps", {}).get(seat, 1))
        self.assertEqual(result["phase"], "review")
        return result

    def test_treasure_shared_chest_and_choices(self):
        with self.assertRaises(Rule):
            self.send(0, "local", game="unlisted")
        self.send(0, "local", game="treasure")
        self.after(3)
        with self.assertRaises(Rule):
            self.send(0, "open", ticket=True)
        self.send(0, "open")
        for invalid in (True, 0, 3, "2"):
            with self.assertRaises(Rule):
                self.answer(0, stride=invalid)
        first = self.room.chests[2]
        self.answer(0, stride=2)
        self.send(0, "open")
        s = self.answer(0, stride=2)
        self.assertEqual([p["gems"] for p in s["players"]], [first, first])
        self.assertEqual(s["chests"][2], 0)
        self.send(0, "next")
        self.local_turns(steps={0:2})
        self.send(0, "next")
        s = self.local_turns(steps={0:2})
        self.assertEqual(s["report"][1]["gems"], 0)

    def test_treasure_ranking_and_rematch(self):
        self.send(0, "local", game="treasure")
        self.after(3)
        self.room.chests = [0,4,1,3,1,3,2,2,2,4]
        for stride in (1,2,2,2,1):
            self.local_turns(steps={0:2, 1:stride})
            s = self.send(0, "next")
        self.assertEqual(s["players"][0]["pos"], 9)
        self.assertEqual(s["winners"], [1])
        s = self.send(0, "again")
        self.assertTrue(all(s["chests"][1:]))
        self.assertEqual([p["gems"] for p in s["players"]], [0,0])

    def test_grid_line_first_player_and_invalid_move(self):
        self.send(0,"local",game="grid")
        self.after(3)
        for i, cells in enumerate(((1, 2), (4, 5), (9,))):
            self.local_turns()
            s = self.send(0, "next")
            self.assertEqual((s["phase"], s["turn"]), ("claim", i%2))
            for cell in cells:
                for bad in (False, 10, -1):
                    with self.assertRaises(Rule):
                        self.send(0, "claim", cell=bad)
                old = s["token"]
                s = self.send(0, "claim", cell=cell)
                if s["phase"] == "claim":
                    with self.assertRaises(Rule):
                        self.send(0, "claim", cell=cell)
                    self.assertEqual(self.send(0,"claim",cell=8,token=old)["flags"], s["flags"])
        self.assertEqual(s["line"], [1,5,9])
        self.assertEqual(s["winners"], [0])
        self.assertEqual(self.send(0,"again")["flags"], [None]*9)

    def test_grid_full_and_timeout(self):
        self.send(0,"local",game="grid")
        self.after(3)
        self.local_turns()
        self.send(0,"next")
        s = self.after(21)
        self.assertEqual(s["flags"].count(0),1)
        self.assertEqual(s["turn"],1)
        self.room.flags = [0,1,0, 1,0,1, 1,0,None]
        s = self.send(0,"claim",cell=9)
        self.assertEqual((s["phase"], s["winners"], s["line"]), ("done", [1], []))

    def test_grid_online_priority_reconnect_and_departure(self):
        self.start("rush", (0,1,2), game="grid")
        for i in range(3):
            self.send(i,"loaded")
        self.after(3.1)
        self.send(2,"buzz")
        self.after(.2)
        for i in range(3):
            self.answer(i)
        for i in range(3):
            s = self.send(i,"next")
        self.assertEqual(s["turn"],2)
        with self.assertRaises(Rule):
            self.send(0,"claim",cell=2)
        self.send(2,"claim",cell=5)
        self.assertEqual(self.send(0,"resume")["flags"][4],2)
        self.send(0,"leave")
        self.assertEqual(self.send(1,"poll")["turn"],1)
        self.assertEqual(self.send(1,"claim",cell=6)["phase"],"sync")

    def test_storm_shared_hearts_and_torches(self):
        self.send(0, "local", game="storm", count=4)
        self.after(3)
        s = self.local_turns(correct=(1,),torches=(1,))
        self.assertEqual(s["hearts"], 2)
        self.assertFalse(s["players"][1]["ticket"])
        self.send(0, "next")
        with self.assertRaises(Rule):
            self.send(0, "open",ticket=True)
        s = self.local_turns(torches=(0,2))
        self.assertEqual([p["pos"] for p in s["players"]], [2]*4)
        self.send(0,"next")
        for _ in range(2):
            self.local_turns(correct=())
            s = self.send(0,"next")
        self.assertEqual((s["phase"], s["hearts"], s["winners"]), ("done",0,[]))

    def test_all_games_online_rush(self):
        for game in ("treasure", "grid", "storm"):
            self.start("rush", game=game)
            for i in range(3):
                self.send(0,"loaded")
                self.send(1,"loaded")
                self.after(3.1)
                self.send(0,"buzz")
                self.after(.2)
                self.answer(0, stride=2)
                s = self.answer(1, game!="grid", stride=2)
                if game=="treasure":
                    self.assertEqual(s["report"][0]["gems"], s["report"][1]["gems"]+1)
                self.send(0,"next")
                s = self.send(1,"next")
                if game=="grid":
                    s = self.send(0,"claim",cell=i+1)
            if game=="storm":
                self.assertEqual(s["winners"],[0,1])
            if game=="grid":
                self.assertEqual(s["winners"],[0])
            self.send(1,"leave")
            self.send(0,"leave")

    def town_throw(self, seat, die):
        with patch("flag_town.secrets.randbelow",return_value=die-1):
            s = self.send(seat, "roll", die=7)
        self.assertEqual((s["phase"],s["town"]["die"]),("moving",die))
        return self.after(4,seat)

    def test_town_maps_and_events(self):
        maps = self.send(0, "catalog")["townMaps"]
        self.assertEqual(set(maps), {"meadow", "coral", "snow", "orbit"})
        for bad in ("", [], None, "unknown"):
            with self.assertRaises(Rule):
                self.send(0, "local", game="town", theme=bad)
        patterns = set()
        for key, data in maps.items():
            players = [dict(name=str(i), out=i==2, pos=0) for i in range(3)]
            t = flag_town.Town(players, key)
            self.assertEqual(t.tiles, data["tiles"])
            self.assertEqual(len(t.tiles), 12)
            events = tuple(j for j, l in enumerate(t.tiles) if j and not l["price"])
            self.assertEqual(len(events), 3)
            patterns.add(events)
            lot = next(j for j, l in enumerate(t.tiles) if l["price"])
            p = players[0]
            p["pos"] = lot
            t.buy(0)
            t.build(0, lot)
            for kind in range(16):
                t.hands[0].clear()
                p["cash"] = 10
                with patch("flag_town.secrets.randbelow", return_value=kind):
                    title, text = t.surprise(p)
                self.assertTrue(title and text)
                self.assertGreaterEqual(p["cash"], 0)
                if 6 <= kind <= 10:
                    self.assertEqual(t.hands[0], [tuple(flag_town.CARDS)[kind-6]])
                if kind >= 14:
                    self.assertEqual(title, data["events"][kind-14])
                if kind == 12:
                    self.assertEqual(p["cash"], 80)
                if kind == 13:
                    self.assertEqual(p["cash"], 0)
            self.assertEqual([q["cash"] for q in players[1:]], [550, 500])
            t.release(0)
            self.assertEqual(t.tiles, data["tiles"])
        self.assertEqual(len(patterns), 4)

    def test_town_card_privacy_validation_and_catchup(self):
        s = self.start(game="town", theme="coral")
        self.assertEqual(s["config"]["theme"], "coral")
        self.send(0, "open")
        s = self.answer(0)
        self.assertEqual(len(s["town"]["hand"]), 5)
        other = self.send(1, "poll")
        self.assertNotIn("hand", other["town"])
        self.assertNotIn("hand", other["players"][0])
        with self.assertRaises(Rule):
            self.send(1, "roll", card="aim", cell=2)
        for val in (True, None, 1.5, 0, 7):
            with self.assertRaises(Rule):
                self.send(0, "roll", card="aim", cell=val)
        with self.assertRaises(Rule):
            self.send(0, "roll", card="coupon")
        s = self.send(0, "roll", card="aim", cell=1)
        self.assertEqual((s["town"]["steps"], len(s["town"]["hand"])), (1, 4))
        self.assertEqual(self.send(1, "resume")["town"]["used"], "aim")
        self.after(3)
        with self.assertRaises(Rule):
            self.send(0, "buy", card="coupon")
        s = self.send(0, "buy")
        self.assertEqual(s["players"][0]["cash"], 430)
        with self.assertRaises(Rule):
            self.send(0, "market")
        self.send(0, "finish")
        self.send(1, "open")
        self.assertEqual(len(self.answer(1)["town"]["hand"]), 5)
        with patch("flag_town.secrets.randbelow",return_value=5):
            s = self.send(1, "roll", card="boost")
        self.assertEqual((s["town"]["die"], s["town"]["steps"]), (6, 9))
        self.assertEqual(self.after(4)["phase"], "moving")
        self.assertEqual(self.after(1)["players"][1]["pos"], 9)

    def test_town_economy_cards_and_hand_limit(self):
        self.send(0,"local",game="town",theme="snow")
        self.after(3)
        self.send(0,"open")
        self.answer(0)
        s = self.town_throw(0, 1)
        token = s["token"]
        with self.assertRaises(Rule):
            self.send(0, "market")
        with self.assertRaises(Rule):
            self.send(0, "buy", card="build")
        s = self.send(0, "buy", card="coupon")
        self.assertEqual((s["players"][0]["cash"], s["players"][0]["worth"]), (490,610))
        self.assertEqual(self.send(0, "buy", card="coupon", token=token)["town"], s["town"])
        t = self.room.town
        with self.assertRaises(Rule):
            t.build(0, 1, "build")
        t.reset_move()
        t.build(0, 1, "build")
        self.assertEqual(t.players[0]["cash"], 490)
        self.assertEqual(t.tiles[1]["rent"], 90)
        t.reset_move()
        t.market(0)
        self.assertEqual(t.players[0]["cash"], 530)
        t.reset_move()
        with self.assertRaises(Rule):
            t.market(0)
        while len(t.hands[0]) < flag_town.HAND_LIMIT:
            t.draw(0, "aim")
        t.origin, t.die = 11, 1
        t.land(0)
        self.assertEqual(len(t.hands[0]), flag_town.HAND_LIMIT)
        self.assertEqual(t.players[0]["cash"], 530 + 120 + 50)

    def test_town_local_economy_and_replay(self):
        s = self.send(0, "local", game="town")
        self.assertEqual(s["limit"], 8)
        self.assertEqual(len(self.room.deck), 8)
        self.after(3)
        self.send(0, "open")
        self.assertEqual(self.answer(0)["players"][0]["cash"],550)
        s = self.town_throw(0, 1)
        token = s["token"]
        s = self.send(0,"buy",cell=7,price=0)
        self.assertEqual(s["players"][0]["cash"],430)
        self.assertNotIn("尚未出售",s["town"]["message"])
        self.assertEqual(s["town"]["tiles"][1]["owner"],0)
        self.assertIsNone(s["town"]["tiles"][7]["owner"])
        self.send(0,"buy",token=token)
        for invalid in (True,-1,0,99,2):
            with self.assertRaises(Rule):
                self.send(0,"build",cell=invalid)
        s = self.send(0,"build",cell=1)
        self.assertEqual(s["town"]["tiles"][1]["rent"],90)
        self.assertEqual(s["players"][0]["worth"],570)
        with self.assertRaises(Rule):
            self.send(0,"build",cell=1)
        self.send(0,"finish")
        self.send(0,"open")
        self.answer(0)
        s = self.town_throw(0,1)
        self.assertEqual([p["cash"] for p in s["players"]],[420,460])
        with self.assertRaises(Rule):
            self.send(0,"buy")
        self.send(0,"finish")
        for _ in range(14):
            self.send(0,"open")
            self.assertEqual(self.answer(0,False)["phase"],"miss")
            with self.assertRaises(Rule):
                self.send(0,"roll")
            s = self.send(0,"finish")
        self.assertEqual(s["winners"],[0])
        self.assertEqual(s["phase"],"done")
        s = self.send(0,"again")
        self.assertTrue(all(p["worth"]==p["cash"]==500 for p in s["players"]))
        self.assertTrue(all(lot["owner"] is None for lot in s["town"]["tiles"]))
        self.assertEqual(self.db.execute("SELECT count(*) FROM progress").fetchone()[0],0)

    def test_town_lap_and_surprises(self):
        self.send(0,"local",game="town")
        t = self.room.town
        player = self.room.players[0]
        t.origin,t.die = 10,5
        with patch("flag_town.secrets.randbelow",return_value=0):
            t.land(0)
        self.assertTrue(player["passCard"])
        self.assertEqual((player["pos"], player["cash"]),(3,620))
        self.room.players[1]["pos"] = 4
        t.buy(1)
        t.reset_move()
        t.origin,t.die = 3,1
        t.land(0)
        self.assertFalse(player["passCard"])
        self.assertEqual(player["cash"],620)
        player["cash"] = 2
        t.land(0)
        self.assertEqual(player["cash"],0)
        self.assertEqual(self.room.players[1]["cash"],322)
        for event in range(6):
            with patch("flag_town.secrets.randbelow",return_value=event):
                title, message = t.surprise(player)
            self.assertTrue(title and message)
            self.assertGreaterEqual(player["cash"],0)

    def test_town_network_reconnect_and_leave(self):
        self.start(ids=(0,1,4),game="town")
        self.send(0,"open")
        self.answer(0)
        with self.assertRaises(Rule):
            self.send(4,"roll")
        s = self.send(0,"roll")
        self.assertEqual(self.send(0,"resume")["town"], s["town"])
        self.assertEqual(self.send(4,"poll")["town"]["die"],s["town"]["die"])
        self.after(4)
        self.send(0,"leave")
        self.assertEqual(self.send(1,"poll")["turn"],1)
        self.assertEqual(self.send(1,"poll")["phase"],"choose")

    def test_town_last_to_answer_disconnect(self):
        self.start(ids=(0,1,2),game="town")
        for i in (0,1):
            self.send(i,"open")
            self.answer(i,False)
            self.send(i,"finish")
        self.send(2,"leave")
        s = self.send(0,"poll")
        self.assertEqual((s["phase"],s["round"],s["turn"]),("choose",2,1))

    def test_town_rush_buzz_priority_and_ownership(self):
        s = self.start("rush",ids=(0,1,2),game="town")
        self.assertEqual(s["limit"],10)
        for i in (0,1,2):
            self.send(i,"loaded")
        self.after(3.2)
        self.send(1,"buzz")
        self.after(.2)
        for i in (0,1,2):
            self.answer(i, i!=2)
        for i in (0,1,2):
            s=self.send(i,"next")
        self.assertEqual([p["cash"] for p in s["players"]],[550,580,500])
        self.assertEqual((s["turn"],s["phase"]),(1,"roll"))
        self.town_throw(1,2)
        for cmd in ("buy","build","finish"):
            with self.assertRaises(Rule):
                self.send(0,cmd,cell=2)
        self.send(1,"buy")
        self.send(1,"build",cell=2)
        self.send(1,"leave")
        s = self.send(0,"poll")
        self.assertIsNone(s["town"]["tiles"][2]["owner"])
        self.assertEqual((s["phase"],s["turn"]),("roll",0))
        self.town_throw(0,2)
        self.assertEqual(self.send(0,"finish")["phase"],"sync")

    def test_town_timeouts_and_correct_only(self):
        self.send(0,"local",mode="rush",game="town")
        self.after(3)
        self.after(4)
        self.send(0,"skip")
        self.send(0,"open")
        self.answer(0,False)
        self.send(0,"open")
        self.answer(0)
        s = self.send(0,"next")
        self.assertEqual(s["turn"],1)
        self.assertEqual(self.after(26)["phase"],"moving")
        s = self.after(4)
        self.assertEqual(s["phase"],"land")
        self.assertIn(s["players"][1]["pos"],range(1,7))
        s = self.after(36)
        self.assertEqual((s["round"],s["phase"]),(2,"read"))
        self.assertTrue(all(t["owner"] is None for t in s["town"]["tiles"]))

    def test_all_incorrect_no_champion(self):
        self.send(0,"local")
        self.after(3)
        for _ in range(6):
            for i in range(2):
                self.send(0,"open")
                self.answer(0,False)
            s=self.send(0,"next")
        self.assertEqual(s["phase"],"done")
        self.assertFalse(s["winners"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM progress").fetchone()[0],0)


if __name__=="__main__":
    unittest.main()
