"""Regression checks for charging and simultaneous room moves."""
import json
import io
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

import games
import lan
import expedition_mirror
from test_expedition_mirror import field_order


class ResponseTests(unittest.TestCase):
    def test_abandoned_game_response_closes_connection(self):
        handler = object.__new__(lan.Handler)
        handler.send_response = Mock()
        handler.send_header = Mock()
        handler.end_headers = Mock()
        handler.wfile = Mock()
        for send in (lambda: handler.reply(200, {"paused":True}),
                     lambda: handler.copyfile(io.BytesIO(b"game asset"), handler.wfile)):
            handler.close_connection = False
            handler.wfile.write.side_effect = ConnectionAbortedError()
            send()
            self.assertTrue(handler.close_connection)
            handler.wfile.write.side_effect = OSError("unrelated output error")
            with self.assertRaises(OSError):
                send()


class RoomTests(unittest.TestCase):
    def setUp(self):
        regular_day=patch.object(games,"FREE_DAY",date(2000,1,1))
        regular_day.start()
        self.addCleanup(regular_day.stop)
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / "lan.db"
        lan.initialize(self.path)
        q = next(k for k,v in lan.reward_assets()[0].items() if v[0]==3)
        day = date.today().isoformat()
        with closing(lan.connect(self.path)) as db, db:
            for owner in ("A","B"):
                db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",(owner,owner,b"",b""))
                rows = [("target:3",1),("draw:3:1","pokemon-25"),("attempt:"+q,
                        dict(id=q,grade=3,key="daily-3-"+day,day=day,ok=True))]
                db.executemany("INSERT INTO progress VALUES(?,?,?,?)",
                               [(owner,k,"1",json.dumps(v)) for k,v in rows])

    def call(self, owner, op, **data):
        with closing(lan.connect(self.path)) as db:
            return games.command(db,(owner,owner),dict(grade=3,op=op,**data),lan.account_snapshot)

    def test_flight_revival_shares_draw_wallet_and_retries_once(self):
        with closing(lan.connect(self.path)) as db, db:
            top_up=10-lan.account_snapshot(db,"A")["stars"]
            db.execute("INSERT INTO progress VALUES('A','flightstar:2:2020-01-01:fixture','0',?)",(str(top_up),))
        with ThreadPoolExecutor(2) as pool:
            receipts = list(pool.map(lambda _: self.call("A","flightRevive",token="crash-one"), range(2)))
        for receipt in receipts:
            self.assertEqual(receipt, dict(paid=True, stars=9, revivalSpent=1))
        with closing(lan.connect(self.path)) as db:
            self.assertEqual(lan.draw_reward(db,"A",3,2)[0],422)
        for i in range(9):
            self.assertTrue(self.call("A","flightRevive",token=str(i))["paid"])
        self.assertFalse(self.call("A","flightRevive",token="empty")["paid"])
        self.assertTrue(self.call("A","flightRevive",token="crash-one")["paid"])

    def test_ranked_flight_replays_collects_and_continues_atomically(self):
        # Fixed-step input trace for a course with a star in the very first gate, passing fifteen gates and touching three stars.
        flaps = [72,154,237,321,403,480,563,645,687,762,851,933,1015,1115,1197,1297,1379,
                 1468,1550,1592,1673,1731,1809,1891,1933,2014,2114,2196,2296,2378,2478,2560,2634,2716]
        with closing(lan.connect(self.path)) as db, db:
            db.execute("DELETE FROM progress WHERE owner='A'")
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            db.executemany("INSERT INTO flight_records VALUES(?,?,?)",[("B",4,20),("B",3,15),("A",3,14)])
        with patch("paper_flight.secrets.randbelow",return_value=138840), patch("time.time",return_value=100):
            self.call("A","flightStart",run="test",starVersion=2)
        params = dict(run="test",segment=0,ticks=2833,flaps=flaps)
        with self.assertRaises(games.Rule):
            self.call("A","flightSettle",**dict(params,ticks=2834))
        result = self.call("A","flightSettle",**params)
        self.assertEqual(self.call("A","flightSettle",**params),result)
        self.assertEqual((result["score"],result["award"],result["stars"]),(15,3,3))
        self.assertEqual(result["boards"]["grade"]["mine"]["rank"],1)
        self.assertEqual(result["boards"]["overall"]["mine"]["rank"],2)
        self.assertEqual(len(result["boards"]["overall"]["entries"]),2)
        paid = self.call("A","flightContinue",run="test",segment=0)
        self.assertEqual(paid["stars"],2)
        self.assertEqual(self.call("A","flightContinue",run="test",segment=0),paid)
        with patch("time.time",return_value=100),patch("paper_flight.secrets.randbelow",return_value=138840):
            for i in range(1,5):
                self.call("A","flightStart",run=str(i),starVersion=2)
                with patch("time.time",return_value=200):
                    out=self.call("A","flightSettle",**dict(params,run=str(i)))
                self.assertEqual(out["award"],[3,3,1,0][i-1])

    def room(self):
        code=self.call("A","start",kind="friend",token="one",card="pokemon-25")["game"]["id"]
        self.call("B","join",code=code,token="two",card="pokemon-25")
        return code

    def expedition_room(self, token, realtime=False):
        setup=dict(kind="expedition",card="pokemon-25",token=token)
        code=self.call("A","start",**setup)["game"]["id"]
        if not realtime:
            # Rooms persisted before the battlefield update retain their original controls.
            with closing(lan.connect(self.path)) as db, db:
                old=games.load_game(db,code)
                old.pop("combatMode")
                db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(old),code))
        with self.assertRaises(games.Rule):
            self.call("B","join",code=code,kind="friend",token=token,card="pokemon-25")
        self.call("B","join",code=code,**setup)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda uid:self.call(uid,"ready",id=code,fee=3),("A","B")))
        return code

    def test_realtime_field_moves_attacks_pauses_and_rejects_legacy_locks(self):
        with patch("time.time",return_value=datetime.combine(date.today(),datetime.min.time()).timestamp()+36000) as clock:
            code=self.expedition_room("real-movement",realtime=True)
            def state(uid="A"):
                return self.call(uid,"field",id=code)["game"]
            e=state()["expedition"]
            battle=e["field"]["battle"]
            def order(uid,value,**extra):
                return self.call(uid,"play",id=code,battle=battle,action="order",value=value,**extra)
            with self.assertRaises(games.Rule):
                self.call("A","play",id=code,action="lock",value="attack",step=e["step"])
            with self.assertRaises(games.Rule):
                order("A","move",x=-1,y=80)
            order("A","move",x=115,y=90)
            clock.return_value+=1
            u=state("B")["expedition"]["field"]["units"][0]
            self.assertLess(u["x"],200)
            self.assertEqual(u["goal"],[115,90])
            order("B","attack")
            clock.return_value+=2.5
            advanced=state()["expedition"]
            self.assertEqual(advanced["rounds"],0)
            self.assertLess(advanced["enemyHp"],advanced["enemyMax"])
            clock.return_value+=.4
            aimed=state()["expedition"]["field"]["aim"]
            self.assertIsNotNone(aimed)
            order("A","move",x=480,y=350)
            clock.return_value+=1.7
            self.assertEqual(state()["players"][0]["hp"],16)
            order("B","guard")
            clock.return_value+=20
            paused=state()
            self.assertTrue(paused["paused"])
            frozen=paused["expedition"]["field"]["tick"]
            clock.return_value+=10
            self.assertEqual(state()["expedition"]["field"]["tick"],frozen)
            self.assertEqual(state("B")["expedition"]["field"]["tick"],frozen)
            clock.return_value+=.5
            self.assertEqual(state()["expedition"]["field"]["tick"],frozen+5)

    def test_solo_planning_freezes_time_and_keeps_the_selected_order(self):
        today = datetime.combine(date.today(),datetime.min.time()).timestamp() + 36000
        with patch("time.time",return_value=today) as clock:
            g = self.call("A","start",kind="expedition",mode="solo",token="planning",
                          card="pokemon-25",aiCard="pokemon-25")["game"]
            room, battle = g["id"], g["expedition"]["field"]["battle"]
            def command(action, value, **extra):
                return self.call("A","play",id=room,battle=battle,action=action,value=value,**extra)
            clock.return_value += 1.05
            paused = command("plan", True)
            f = paused["game"]["expedition"]["field"]
            self.assertTrue(paused["game"]["paused"])
            self.assertEqual(f["tick"], 10)
            clock.return_value += 100
            command("plan", True)
            draft = command("order","move",x=100,y=100)
            command("signal","留技能")
            self.assertEqual(draft["playTime"]["usedSeconds"], paused["playTime"]["usedSeconds"])
            saved = self.call("A","status")["game"]["expedition"]
            self.assertEqual(saved["field"]["tick"], f["tick"])
            self.assertEqual(saved["field"]["units"][0]["x"], f["units"][0]["x"])
            self.assertEqual(saved["field"]["units"][0]["goal"], [100,100])
            self.assertEqual(saved["signals"][0], "留技能")
            with closing(lan.connect(self.path)) as db, db:
                db.execute("INSERT INTO park_limits VALUES('A',0)")
            with self.assertRaises(games.Rule):
                command("plan", False)
            with closing(lan.connect(self.path)) as db, db:
                db.execute("DELETE FROM park_limits WHERE owner='A'")
            self.assertFalse(command("plan",False)["game"]["paused"])
            clock.return_value += .051
            advanced = self.call("A","field",id=room)["game"]["expedition"]["field"]
            self.assertEqual(advanced["tick"], 11)
            self.assertLess(advanced["units"][0]["x"], f["units"][0]["x"])

    def test_multiplayer_field_keeps_its_shared_clock(self):
        room = self.expedition_room("shared-clock",realtime=True)
        f = self.call("A","field",id=room)["game"]["expedition"]["field"]
        with self.assertRaises(games.Rule):
            self.call("A","play",id=room,battle=f["battle"],action="plan",value=True)
        self.assertFalse(self.call("B","field",id=room)["game"]["paused"])

    def test_realtime_four_chapters_using_only_live_orders(self):
        self.check_live_campaign(solo=False)

    def test_solo_four_chapters_using_only_player_orders(self):
        self.check_live_campaign(solo=True)

    def check_live_campaign(self, solo):
        with patch("time.time",return_value=datetime.combine(date.today(),datetime.min.time()).timestamp()+36000) as clock:
            if solo:
                with closing(lan.connect(self.path)) as db,db:
                    db.execute("INSERT INTO progress VALUES('A','draw:3:2','2',?)",(json.dumps("db-4"),))
                code=self.call("A","start",kind="expedition",mode="solo",card="pokemon-25",aiCard="db-4",token="solo")["game"]["id"]
            else:
                code=self.expedition_room("real-campaign",realtime=True)
            people=("A",) if solo else ("A","B")
            def status(uid):
                return self.call(uid,"status")["game"]
            g=status("A")
            for _ in range(750):
                e=g["expedition"]
                if g["phase"]=="done":break
                field=e["field"]
                if e["screen"]=="battle":
                    target=e["intent"]["target"]
                    moves=["attack","attack"]
                    if e["enemy"]=="tide" and not e["exposed"]:
                        moves[target]="guard"
                    elif e["enemy"]=="bell" and not e["exposed"] and e["beat"]==3 and e["bond"]==2:
                        moves=["combo","combo"]
                    elif e["intent"]["damage"]:
                        moves[1-target]="cover"
                    elif e["enemy"]=="thunder" and not e["exposed"]:
                        caster=next((i for i,p in enumerate(g["players"]) if p["energy"]>=2),None)
                        if caster is not None:moves[caster]="skill"
                    left = field["impact"]-field["tick"]
                    pattern = e["intent"].get("pattern")
                    shape = field.get("shape")
                    for i,(uid,move) in enumerate(zip(people,moves)):
                        extra = {}
                        if not g["players"][i]["hp"]:
                            continue
                        if field.get("windTower"):
                            move,extra=field_order(e,g["players"],i)
                            unit=field["units"][i]
                            if move==unit["order"] and (move!="move" or unit["goal"]==[extra["x"],extra["y"]]):
                                continue
                        elif shape:
                            goal = expedition_mirror.dodge_goal(shape, field["units"][i])
                            move = "move" if goal else "guard"
                            if goal:
                                extra = dict(x=goal[0], y=goal[1])
                        self.call(uid,"play",id=code,battle=field["battle"],action="order",value=move,**extra)
                    # Read the locked heading before deciding where each partner moves.
                    if pattern in ("cone","charge","outward","return") and not shape and left>18:
                        left -= 18
                    if field.get("windTower"):
                        left=min(left,4)
                    clock.return_value+=left/10+.01
                elif e["screen"]=="checkpoint":
                    for uid in people:
                        self.call(uid,"play",id=code,step=e["step"],action="vote",value="continue")
                else:
                    pick=("camp","spire","lagoon","gallery")[e["chapter"]-1] if e["screen"]=="route" else e["offers"][0]
                    for cmd in ("choose","confirm"):
                        self.call("A","play",id=code,step=e["step"],action=cmd,value=pick)
                if not solo:
                    status("B")
                g=status("A")
            self.assertEqual(g["phase"],"done")
            self.assertEqual([s["chapter"] for s in g["expedition"]["stamps"]],[1,2,3,4])
            self.assertGreater(g["expedition"]["bellsBroken"],0)
            for battle in (b for b in g["expedition"]["comboReports"] if b["stage"] == 3):
                for uid in people:
                    page = self.call(uid, "expeditionHistory", chapter=battle["chapter"])
                    record, = page["reports"]
                    self.assertEqual((record["room"], record["outcome"], record["battle"]), (code, "通关", battle))
                    self.assertEqual(record["solo"], solo)
                    stamp = g["expedition"]["stamps"][battle["chapter"]-1]
                    self.assertEqual(record.get("dodges",[]), stamp.get("dodges",[]))
                    self.assertIsNone(page["nextCursor"])
                if solo:
                    self.assertEqual(self.call("B", "expeditionHistory", chapter=battle["chapter"])["reports"], [])
            self.assertEqual(self.call("A","status")["balance"],7)
            self.assertEqual(self.call("B","status")["balance"],10 if solo else 7)
            if solo:
                cards=self.call("A","status")["expeditionCards"]
                self.assertEqual([c["team"][1]["card"] for c in cards],["db-4"]*4)
                with closing(lan.connect(self.path)) as db:
                    self.assertEqual(db.execute("SELECT count(*) FROM expedition_keepsakes").fetchone()[0],1)

    def test_boss_history_migrates_once_and_pages_older_rooms(self):
        players = [dict(owner="A", grade=3, card="pokemon-25", hp=6),
                   dict(owner=None, grade=3, card="db-4", hp=5)]
        boss = dict(enemy="镜甲兽", casts=2, healed=3, shieldBlocked=0, fractureDamage=0)
        e = dict(stage=3, cleared=2, enemy="boss", combos=9, comboReports=[dict(boss, enemy="林间哨兵", casts=7), boss])
        with closing(sqlite3.connect(":memory:")) as db:
            db.executescript(games.SCHEMA)
            with db:
                for i in range(12):
                    g = dict(id=str(i), kind="expedition", phase="done", solo=True, players=players, expedition=e)
                    if i == 11:
                        g["expedition"] = dict(stage=3, cleared=3, enemy="boss", combos=9, stamps=[dict(chapter=1, combos=9)])
                    db.execute("INSERT INTO games VALUES(?,?)", (g["id"], json.dumps(g)))
            for _ in range(2):
                games.expedition.initialize_boss_history(db, games.roster)
            first = games.expedition.boss_history_page(db, "A", 3, 1)
            second = games.expedition.boss_history_page(db, "A", 3, 1, first["nextCursor"])
            self.assertEqual([r["room"] for r in first["reports"] + second["reports"]], [str(i) for i in reversed(range(12))])
            self.assertIsNone(second["nextCursor"])
            old = first["reports"][0]
            self.assertTrue(old["battle"]["partial"])
            self.assertEqual(old["outcome"], "通关")
            self.assertIsNone(old["ended"])
            self.assertEqual(second["reports"][0]["battle"], boss)
            self.assertEqual(second["reports"][0]["outcome"], "收队")
            self.assertEqual(games.expedition.boss_history_page(db,"A",4,1),first)
            self.assertEqual(games.expedition.boss_history_page(db,"B",4,1)["reports"],[])

    def test_solo_requires_owned_teammate_and_charges_once(self):
        start=dict(kind="expedition",mode="solo",token="one",card="pokemon-25")
        with closing(lan.connect(self.path)) as db,db:
            db.execute("INSERT INTO progress VALUES('A','draw:4:2','2',?)",(json.dumps("db-4"),))
        with self.assertRaisesRegex(games.Rule,"AI"):
            self.call("A","start",aiCard="pokemon-7",**start)
        self.assertEqual(self.call("A","status")["balance"],10)
        first=self.call("A","start",aiCard="db-4",**start)
        code=first["game"]["id"]
        self.assertEqual((first["game"]["phase"],first["balance"]),("play",7))
        replay=self.call("A","start",aiCard="db-4",**start)
        self.assertEqual((replay["game"]["id"],replay["balance"]),(code,7))
        with self.assertRaises(games.Rule):
            self.call("B","join",kind="expedition",token="invite",card="pokemon-25",code=code)
        self.assertEqual(self.call("A","leave",id=code)["balance"],10)

    def test_promoted_student_uses_old_points_cards_badges_and_receipts(self):
        with closing(lan.connect(self.path)) as db:
            with db:
                db.execute("UPDATE users SET grade=4 WHERE id='A'")
                q=next(q for q,(g,_) in lan.reward_assets()[0].items() if g==4)
                day=date.today().isoformat()
                db.execute("INSERT INTO progress VALUES('A','target:4','0','1')")
                db.execute("INSERT INTO progress VALUES('A',?,'2',?)",("attempt:day4:"+q,
                    json.dumps(dict(grade=4,id=q,day=day,key="daily-4-"+day,ok=False))))
                db.execute("INSERT INTO duel_badges VALUES('A',2,'pierce')")
                db.execute("INSERT INTO expedition_keepsakes VALUES('A',2,?)",(json.dumps({"chapter":2}),))
                db.execute("INSERT INTO flight_records VALUES('A',2,15)")
                db.execute("INSERT INTO progress VALUES('A','flightrevive:2:old-trip','1','1')")
            def play(op,**data):
                return games.command(db,("A","A",False,4),dict(op=op,grade=4,**data),lan.account_snapshot)
            s=play("status")
            self.assertEqual((s["balance"],s["duelBadges"],s["expeditionCards"]),(10,["pierce"],[{"chapter":2}]))
            self.assertEqual(play("flightBoards")["overall"]["mine"]["score"],15)
            before=lan.account_snapshot(db,"A")
            self.assertTrue(play("flightRevive",token="old-trip")["paid"])
            self.assertEqual(lan.account_snapshot(db,"A")["stars"],before["stars"])
            game=play("start",kind="expedition",mode="solo",card="pokemon-25",aiCard="pokemon-25",token="old-funds")
            self.assertEqual(game["balance"],7)
            self.assertEqual((games.spent(db,"A",3),games.spent(db,"A",4)),(0,3))
            self.assertEqual(play("leave",id=game["game"]["id"])["balance"],10)

    def test_solo_rescue_absence_and_checkpoint_return(self):
        with patch("time.time",return_value=datetime.combine(date.today(),datetime.min.time()).timestamp()+36000) as clock:
            g=self.call("A","start",kind="expedition",mode="solo",card="pokemon-25",aiCard="pokemon-25",token="rescue")["game"]
            code=g["id"]
            with closing(lan.connect(self.path)) as db,db:
                saved=games.load_game(db,code)
                saved["players"][0]["hp"]=0
                db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(saved),code))
            clock.return_value+=1
            rescued=self.call("A","field",id=code)["game"]
            self.assertEqual(rescued["players"][0]["hp"],6)
            self.assertTrue(rescued["expedition"]["revived"])
            clock.return_value+=120
            resumed=self.call("A","status")["game"]
            self.assertFalse(resumed["paused"])
            self.assertLessEqual(resumed["expedition"]["field"]["tick"],70)
            with closing(lan.connect(self.path)) as db,db:
                saved=games.load_game(db,code)
                e=saved["expedition"]
                e.update(stage=3,route="camp")
                games.expedition.encounter(saved, "boss")
                games.expedition.victory(db,saved)
                db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(saved),code))
            settled=self.call("A","play",id=code,action="vote",value="return",step=e["step"])
            self.assertEqual(settled["game"]["phase"],"done")
            self.assertEqual([c["chapter"] for c in settled["expeditionCards"]],[1])

    def test_expedition_both_routes_keep_first_clear(self):
        for route in ("camp","elite"):
            code=self.expedition_room(route)
            def action(uid,e,action,value):
                return self.call(uid,"play",id=code,step=e["step"],action=action,value=value)["game"]
            for _ in range(100):
                g=self.call("A","status")["game"]
                e=g["expedition"]
                if g["phase"]=="done":break
                if e["screen"]=="battle":
                    target=e["intent"]["target"]
                    moves=["attack","attack"]
                    if e["enemy"]=="bell" and e["beat"]==3 and not e["exposed"] and e["bond"]==2:
                        moves=["combo","combo"]
                    elif e["enemy"]=="tide" and not e["exposed"]:
                        moves[target]="guard"
                    elif e["intent"]["damage"]:
                        moves[1-target]="cover"
                    elif e["bond"]==2:
                        moves=["combo","combo"]
                    elif e["enemy"]=="thunder" and not e["exposed"]:
                        powered=next((i for i,p in enumerate(g["players"]) if p["energy"]>=2),None)
                        if powered is not None:
                            moves[powered]="skill"
                    for uid,move in zip(("A","B"),moves):
                        action(uid,e,"choose",move)
                    self.assertEqual(self.call("B","status")["game"]["expedition"]["choices"],moves)
                    with ThreadPoolExecutor(2) as pool:
                        list(pool.map(lambda pair:action(pair[0],e,"lock",pair[1]),zip(("A","B"),moves)))
                    with self.assertRaises(games.Rule):
                        action("A",e,"lock",moves[0])
                elif e["screen"]=="checkpoint":
                    before=[(p["hp"],p["energy"]) for p in g["players"]]
                    action("B",e,"vote","continue")
                    waiting=action("B",e,"vote","continue")["expedition"]
                    self.assertEqual(waiting["choices"],[None,"continue"])
                    resumed=action("A",e,"vote","continue")
                    self.assertEqual(resumed["expedition"]["chapter"],e["chapter"]+1)
                    self.assertEqual(resumed["expedition"]["bond"],e["bond"])
                    self.assertEqual(resumed["expedition"]["boons"],e["boons"])
                    self.assertEqual([(p["hp"],p["energy"]) for p in resumed["players"]],before)
                    with self.assertRaises(games.Rule):
                        action("A",e,"vote","return")
                else:
                    branch=(("camp","spire","lagoon","gallery") if route=="camp" else ("elite","ridge","reef","quarry"))[e["chapter"]-1]
                    value=branch if e["screen"]=="route" else e["offers"][0]
                    action("B",e,"choose",value)
                    with self.assertRaises(games.Rule):
                        action("B",e,"confirm",value)
                    action("A",e,"choose",value)
                    action("A",e,"confirm",value)
            self.assertEqual((g["phase"],e["cleared"],e["chapter"]),("done",3,4))
            self.assertEqual([s["chapter"] for s in e["stamps"]],[1,2,3,4])
            self.assertGreater(e["stamps"][3]["bellsBroken"],0)
            self.assertGreater(e["stamps"][2]["sealsOpened"],0)
            self.assertGreater(e["interrupts"],0)
            self.assertGreater(e["breaks"],0)
            self.assertGreater(e["combos"],0)
            self.assertEqual(len(set(e["boons"])),8 if route=="camp" else 12)
            for uid in ("A","B"):
                result=self.call(uid,"status")
                self.assertEqual(result["expeditionCard"]["route"],"camp")
                self.assertEqual([c["route"] for c in result["expeditionCards"]],["camp","spire","lagoon","gallery"])
                self.assertEqual(result["balance"],7 if route=="camp" else 4)
                history = self.call(uid, "expeditionHistory", chapter=1)["reports"]
                self.assertEqual(len(history), 1 if route=="camp" else 2)
                self.assertEqual(history[0]["room"], code)

    def test_legacy_expedition_checkpoint_can_settle_offline(self):
        code=self.expedition_room("checkpoint")
        old_card={"room":"OLD","route":"elite","team":[],"rounds":12,"covers":5,"combos":1,"breaks":2}
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO expedition_keepsakes VALUES(?,?,?)",("A",3,json.dumps(old_card)))
            g=games.load_game(db,code)
            e=g["expedition"]
            for field in ("chapter","stamps","interrupts"):del e[field]
            e.update(stage=3,cleared=2,route="camp")
            games.expedition.encounter(g,"boss")
            e["enemyHp"]=1
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        for uid,move in (("A","attack"),("B","cover")):
            for cmd in ("choose","lock"):
                response=self.call(uid,"play",id=code,step=e["step"],action=cmd,value=move)
        checkpoint=response["game"]["expedition"]
        self.assertEqual(checkpoint["screen"],"checkpoint")
        self.call("A","play",id=code,step=checkpoint["step"],action="vote",value="continue")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            g["players"][0]["seen"]=0
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        settled=self.call("B","play",id=code,step=checkpoint["step"],action="vote",value="return")["game"]
        self.assertEqual(settled["phase"],"done")
        self.assertIn("已通关 1 章",settled["result"])
        for uid in ("A","B"):
            record, = self.call(uid, "expeditionHistory", chapter=1)["reports"]
            self.assertEqual((record["room"], record["battle"]["casts"]), (code, 0))
            self.assertEqual(self.call(uid, "expeditionHistory", chapter=2)["reports"], [])
        self.assertEqual(self.call("A","status")["expeditionCards"],[old_card])
        self.assertEqual(self.call("B","status")["expeditionCard"]["room"],code)

    def test_concurrent_continue_then_depart_during_chapter_two(self):
        code=self.expedition_room("double-vote")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            e=g["expedition"]
            e.update(stage=3,cleared=2,route="elite",rounds=12)
            games.expedition.victory(db,g)
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        def vote(uid):
            return self.call(uid,"play",id=code,step=e["step"],action="vote",value="continue")
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(vote,("A","B")))
        continued=self.call("B","status")["game"]["expedition"]
        self.assertEqual((continued["chapter"],continued["step"]),(2,e["step"]+1))
        self.call("B","leave",id=code)
        for uid in ("A","B"):
            status=self.call(uid,"status")
            self.assertIn("已通关 1 章",status["game"]["result"])
            self.assertEqual(len(status["expeditionCards"]),1)
            self.assertEqual(status["balance"],7)

    def test_missed_thunder_interrupt_and_chapter_two_defeat(self):
        code=self.expedition_room("thunder")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            e=g["expedition"]
            e.update(stage=3,cleared=2,route="camp")
            games.expedition.victory(db,g)
            e.update(chapter=2,stage=3,cleared=2,route="spire")
            games.expedition.encounter(g,"thunder")
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        for uid in ("A","B"):
            for cmd in ("choose","lock"):
                result=self.call(uid,"play",id=code,step=e["step"],action=cmd,value="attack")
        e=result["game"]["expedition"]
        self.assertEqual((e["intent"]["label"],e["intent"]["damage"]),("落雷重击",8))
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            g["players"][0]["hp"]=0
            g["players"][1]["hp"]=8
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        for cmd in ("choose","lock"):
            result=self.call("B","play",id=code,step=e["step"],action=cmd,value="attack")
        self.assertEqual(result["game"]["phase"],"done")
        self.assertIn("已通关 1 章",result["game"]["result"])
        self.assertEqual([s["chapter"] for s in result["expeditionCards"]],[1])
        self.assertEqual(result["balance"],7)

    def test_tide_seal_requires_two_consecutive_role_swaps(self):
        code=self.expedition_room("tide-seal")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            e=g["expedition"]
            e.update(chapter=3,stage=3,cleared=2,route="lagoon")
            games.expedition.encounter(g,"tide")
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))

        def turn(e,first,second):
            for uid,move in (("A",first),("B",second)):
                for cmd in ("choose","lock"):
                    g=self.call(uid,"play",id=code,step=e["step"],action=cmd,value=move)["game"]
            return g["expedition"]

        hp=e["enemyHp"]
        e=turn(e,"guard","attack")
        self.assertEqual((e["sealSteps"],e["intent"]["target"]),(1,1))
        e=turn(e,"guard","attack")  # Repeating roles loses the first seal.
        self.assertEqual((e["sealSteps"],e["exposed"],e["enemyHp"]),(0,False,hp))
        e=turn(e,"attack","attack")
        self.assertEqual(e["enemyHp"],hp)
        e=turn(e,"attack","guard")
        e=turn(e,"guard","skill")
        self.assertEqual((e["sealsOpened"],e["exposed"],e["intent"]["damage"]),(1,True,0))
        e=turn(e,"attack","attack")
        self.assertEqual((e["enemyHp"],e["exposed"],e["sealSteps"]),(hp-8,False,0))

    def test_bell_requires_a_shared_combo_on_the_long_note(self):
        code=self.expedition_room("long-note")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            e=g["expedition"]
            e.update(chapter=4,stage=3,cleared=2,route="gallery",bond=2)
            games.expedition.encounter(g,"bell")
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))

        def turn(first,second):
            step=self.call("A","status")["game"]["expedition"]["step"]
            for uid,move in (("A",first),("B",second)):
                for cmd in ("choose","lock"):
                    result=self.call(uid,"play",id=code,step=step,action=cmd,value=move)["game"]
            return result

        hp=e["enemyHp"]
        early=turn("combo","combo")["expedition"]
        self.assertEqual((early["enemyHp"],early["beat"],early["bond"]),(hp,2,0))
        turn("cover","attack")
        missed=turn("attack","cover")
        self.assertEqual((missed["expedition"]["bond"],missed["players"][0]["hp"]),(2,8))
        turn("cover","attack")
        turn("attack","cover")
        solo=turn("combo","attack")
        self.assertEqual((solo["expedition"]["enemyHp"],solo["players"][1]["hp"]),(hp,8))
        turn("attack","cover")
        before=turn("cover","attack")
        opened=turn("combo","combo")
        self.assertEqual([p["hp"] for p in before["players"]],[p["hp"] for p in opened["players"]])
        e=opened["expedition"]
        self.assertEqual((e["bellsBroken"],e["exposed"],e["bond"],e["enemyHp"]),(1,True,0,hp-10))
        closed=turn("attack","attack")["expedition"]
        self.assertTrue(e["fracture"])
        self.assertEqual((closed["exposed"],closed["beat"],closed["enemyHp"],closed["fracture"]),(False,1,hp-21,False))

    def test_second_checkpoint_and_third_chapter_settle_only_earned_cards(self):
        self.check_checkpoint_settlement(2,"reef")

    def test_third_checkpoint_and_fourth_chapter_settle_only_earned_cards(self):
        self.check_checkpoint_settlement(3,"quarry")

    def check_checkpoint_settlement(self, cleared, next_enemy):
        for ending in ("return","defeat"):
            code=self.expedition_room(ending)
            with closing(lan.connect(self.path)) as db, db:
                g=games.load_game(db,code)
                e=g["expedition"]
                for chapter,route in enumerate(("camp","spire","lagoon")[:cleared],start=1):
                    e.update(chapter=chapter,route=route,stage=3,sealsOpened=1)
                    games.expedition.victory(db,g)
                db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
            self.call("A","play",id=code,step=e["step"],action="vote",value="continue")
            decision="return" if ending=="return" else "continue"
            self.call("B","play",id=code,step=e["step"],action="vote",value=decision)
            if ending=="defeat":
                with closing(lan.connect(self.path)) as db, db:
                    g=games.load_game(db,code)
                    self.assertEqual(g["expedition"]["chapter"],cleared+1)
                    g["players"][0]["hp"]=1
                    g["players"][1]["hp"]=0
                    games.expedition.encounter(g,next_enemy)
                    db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
                for cmd in ("choose","lock"):
                    self.call("A","play",id=code,step=g["expedition"]["step"],action=cmd,value="attack")
            for uid in ("A","B"):
                state=self.call(uid,"status")
                self.assertEqual(state["game"]["phase"],"done")
                self.assertIn(f"已通关 {cleared} 章",state["game"]["result"])
                self.assertEqual([card["chapter"] for card in state["expeditionCards"]],list(range(1,cleared+1)))
                self.assertEqual(state["balance"],7 if ending=="return" else 4)

    def test_expedition_refund_and_defeat(self):
        code=self.expedition_room("refund")
        self.assertEqual(self.call("B","leave",id=code)["balance"],10)
        self.assertEqual(self.call("A","status")["balance"],10)
        code=self.expedition_room("defeat")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            for p in g["players"]:p["hp"]=1
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        for active in (("A","B"),("B",)):
            e=self.call("B","status")["game"]["expedition"]
            for uid in active:
                for cmd in ("choose","lock"):
                    result=self.call(uid,"play",id=code,step=e["step"],action=cmd,value="attack")
        self.assertEqual(result["game"]["phase"],"done")
        self.assertIsNone(result["expeditionCard"])
        self.assertEqual(result["balance"],7)

    def test_expedition_reconnect_and_revive(self):
        code=self.expedition_room("reconnect")
        with closing(lan.connect(self.path)) as db, db:
            g=games.load_game(db,code)
            g["players"][1].update(hp=0,seen=0)
            step=g["expedition"]["step"]
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(g),code))
        def play(uid,action,value):
            return self.call(uid,"play",id=code,step=step,action=action,value=value)["game"]
        self.assertTrue(self.call("A","status")["game"]["paused"])
        with self.assertRaisesRegex(games.Rule,"重新连接"):
            play("A","choose","revive")
        play("B","signal","我来挡")
        self.assertFalse(self.call("A","status")["game"]["paused"])
        with self.assertRaises(games.Rule):
            play("B","choose","attack")
        play("A","choose","revive")
        resumed=play("A","lock","revive")
        self.assertTrue(resumed["expedition"]["revived"])
        self.assertEqual(resumed["players"][1]["hp"],6)
        self.assertEqual(resumed["expedition"]["rounds"],1)
        self.assertEqual(self.call("A","leave",id=code)["balance"],7)

    def test_free_day_changes_at_beijing_midnight(self):
        with patch.object(games,"FREE_DAY",date(2026,11,26)):
            self.assertFalse(any(games.game_prices(datetime.fromisoformat("2026-11-26T15:59:59+00:00")).values()))
            self.assertEqual(games.game_prices(datetime.fromisoformat("2026-11-26T16:00:00+00:00")),games.PRICE)
        with patch.object(games,"FREE_DAY",date.today()):
            for kind in ("pairs","maze","ai","challenge"):
                started=self.call("A","start",kind=kind,card="pokemon-25",token=kind,fee=0)
                self.assertEqual(started["balance"],10)
                self.call("A","leave",id=started["game"]["id"])
            code=self.room()
            self.call("A","ready",id=code,fee=0)
        with self.assertRaises(games.Rule):
            self.call("B","ready",id=code,fee=0)
        waiting=self.call("B","ready",id=code,fee=3)
        self.assertEqual(waiting["game"]["phase"],"wait")
        self.assertEqual(self.call("A","ready",id=code,fee=3)["balance"],7)

    def test_entertainment_mode_for_new_students(self):
        with closing(lan.connect(self.path)) as db, db:
            db.execute("DELETE FROM progress")
        self.assertFalse(self.call("A","status")["unlocked"])
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO park_settings VALUES(1,1)")
        status=self.call("A","status")
        self.assertTrue(status["unlocked"])
        self.assertFalse(any(status["prices"].values()))
        self.assertIsNone(status["freeUntil"])
        for kind in ("pairs","maze","ai","challenge"):
            started=self.call("A","start",kind=kind,card="pokemon-25",token=kind,fee=0)
            self.assertEqual(started["game"]["phase"],"play")
            self.assertEqual(started["balance"],0)
            self.call("A","leave",id=started["game"]["id"])
        code=self.room()
        self.call("A","ready",id=code,fee=0)
        self.assertEqual(self.call("B","ready",id=code,fee=0)["game"]["phase"],"play")
        self.call("A","leave",id=code)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("UPDATE park_settings SET entertainment=0 WHERE id=1")
        status=self.call("B","status")
        self.assertFalse(status["unlocked"])
        self.assertEqual(status["prices"],games.PRICE)
        with self.assertRaisesRegex(games.Rule,"每日练习"):
            self.call("B","start",kind="pairs",token="locked")

    def test_concurrent_ready_and_hidden_moves(self):
        code=self.room()
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda p:self.call(p,"ready",id=code),("A","B")))
        self.call("A","play",id=code,round=0,move="skill")
        other=self.call("B","status")
        self.assertEqual(other["balance"],7)
        self.assertFalse(other["game"]["locked"])
        self.assertNotIn("moves",other["game"])
        g=self.call("B","play",id=code,round=0,move="guard")["game"]
        self.assertEqual(g["history"],[["skill","guard",0,2]])
        with self.assertRaises(games.Rule):
            self.call("A","play",id=code,round=0,move="skill")
        self.assertEqual(self.call("A","leave",id=code)["balance"],7)

    def test_atomic_start_and_refund(self):
        code=self.room()
        self.call("A","ready",id=code)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("INSERT INTO progress VALUES('B','exchange:3:2','2','2')")
        with self.assertRaises(games.Rule):
            self.call("B","ready",id=code)
        self.assertEqual(self.call("A","status")["balance"],10)
        with closing(lan.connect(self.path)) as db, db:
            db.execute("UPDATE progress SET name='exchange:3:1',value='1' WHERE name='exchange:3:2'")
        self.call("B","ready",id=code)
        self.assertEqual(self.call("B","leave",id=code)["balance"],5)
        self.assertEqual(self.call("A","status")["balance"],10)

    def test_hidden_tactics_and_shared_limit(self):
        code=self.room()
        for owner in ("A","B"):
            self.call(owner,"ready",id=code)
        self.call("A","play",id=code,round=0,move="pierce")
        hidden=self.call("B","status")["game"]
        self.assertNotIn("tactics",hidden)
        self.assertFalse(hidden["players"][0].get("tacticUsed"))
        resolved=self.call("B","play",id=code,round=0,move="focus")["game"]
        self.assertEqual(resolved["history"],[["attack","guard",0,2]])
        self.assertEqual(resolved["players"][1]["energy"],3)
        with self.assertRaises(games.Rule):
            self.call("A","play",id=code,round=1,move="focus")

    def test_daily_trial_records_win_once(self):
        from datetime import timedelta
        today=date.today()
        self.assertNotEqual(games.daily_challenge(today)["card"],games.daily_challenge(today+timedelta(days=1))["card"])
        result=self.call("A","start",kind="challenge",card="pokemon-25",token="trial")
        g=result["game"]
        self.assertEqual(g["players"][1]["card"],result["challenge"]["card"])
        self.assertEqual(result["balance"],7)
        with closing(lan.connect(self.path)) as db,db:
            game=games.load_game(db,g["id"])
            game["players"][1]["hp"]=1
            game["moves"]=[["attack","skill"],["guard","attack"]]
            games.resolve(db,game)
            games.resolve(db,{**game,"moves":[["attack","skill"],["guard","attack"]]})
        self.assertTrue(self.call("A","status")["challenge"]["cleared"])
        self.assertFalse(self.call("B","status")["challenge"]["cleared"])

    def test_rematch_requires_two_confirmations_and_charges_once(self):
        code=self.room()
        for uid in ("A","B"):
            self.call(uid,"ready",id=code,fee=3)
        for r in range(8):
            for uid in ("A","B"):
                self.call(uid,"play",id=code,round=r,move="guard")
        invite=self.call("A","rematch",id=code,fee=3)
        self.assertEqual(invite["balance"],7)
        self.call("A","cancelRematch",id=code)
        self.assertNotIn("rematchFee",self.call("B","status")["game"]["players"][0])
        self.call("B","rematch",id=code,fee=3)
        fresh=self.call("A","rematch",id=code,fee=3)["game"]
        self.assertNotEqual(fresh["id"],code)
        self.assertEqual(fresh["phase"],"play")
        self.assertEqual(fresh["history"],[])
        for uid in ("A","B"):
            retry=self.call(uid,"rematch",id=code,fee=3)
            self.assertEqual(retry["game"]["id"],fresh["id"])
            self.assertEqual(retry["balance"],4)

    def test_partner_relay_and_rematch(self):
        setup=dict(kind="friend",card="pokemon-25",token="team")
        with self.assertRaises(games.Rule):
            self.call("A","start",reserve="db-4",**setup)
        with closing(lan.connect(self.path)) as db,db:
            db.execute("INSERT INTO progress VALUES('A','draw:3:2','2',?)",(json.dumps("db-4"),))
        with self.assertRaises(games.Rule):
            self.call("A","start",reserve="pokemon-25",**setup)
        code=self.call("A","start",reserve="db-4",**setup)["game"]["id"]
        self.call("B","join",code=code,token="join",card="pokemon-25")
        for uid in ("A","B"):self.call(uid,"ready",id=code)
        self.call("A","play",id=code,round=0,move="relay")
        self.assertEqual(self.call("B","status")["game"]["players"][0]["card"],"pokemon-25")
        g=self.call("B","play",id=code,round=0,move="attack")["game"]
        p=g["players"][0]
        self.assertEqual((p["hp"],p["energy"],p["card"]),(14,2,"db-4"))
        with self.assertRaises(games.Rule):self.call("A","play",id=code,round=1,move="relay")
        self.call("A","play",id=code,round=1,move="skill",guess="attack")
        g=self.call("B","play",id=code,round=1,move="attack")["game"]
        self.assertEqual(g["history"][1][3],5)
        while g["phase"]=="play":
            for uid in ("A","B"):
                g=self.call(uid,"play",id=code,round=len(g["history"]),move="attack")["game"]
        self.call("A","rematch",id=code,fee=3)
        p=self.call("B","rematch",id=code,fee=3)["game"]["players"][0]
        self.assertEqual((p["card"],p["reserve"]),( "pokemon-25","db-4"))
        self.assertFalse(p.get("relayed"))

    def test_elemental_round_rules(self):
        g=self.call("A","start",kind="ai",card="pokemon-25",token="field",elemental=True)["game"]
        self.assertEqual(set(g["terrain"]),{"2","4","6"})
        self.assertEqual(set(g["terrain"].values()),{"ember","stone","spring"})
        for effect,actions,damage,energy in [
            ("ember",["attack","guard"],2,2),
            ("stone",["attack","guard"],0,2),
            ("spring",["skill","guard"],2,1),
        ]:
            with self.subTest(effect=effect), closing(lan.connect(self.path)) as db:
                state=games.load_game(db,g["id"])
                state.update(history=[["guard","guard",0,0]],terrain={"2":effect},
                             moves=[[a,"attack"] for a in actions])
                games.resolve(db,state)
                self.assertEqual(state["history"][-1][3],damage)
                self.assertEqual(state["players"][0]["energy"],energy)

    def test_secondary_limits_and_bonus_primary(self):
        code=self.room()
        for uid in ("A","B"):self.call(uid,"ready",id=code)
        for r,move in enumerate(["skill","skill","secondary","secondary"]):
            self.call("A","play",id=code,round=r,move=move)
            if r==2:
                self.assertNotIn("secondUsed",self.call("B","status")["game"]["players"][0])
            g=self.call("B","play",id=code,round=r,move="guard")["game"]
            self.assertEqual(g["history"][-1][3],2 if move=="skill" else 3)
        p=g["players"][0]
        self.assertTrue(p["overcastUsed"])
        self.assertEqual((p["energy"],p["secondUsed"]),(0,2))
        self.assertFalse(p.get("tacticUsed"))
        for move in ("skill","secondary"):
            with self.assertRaises(games.Rule):self.call("A","play",id=code,round=4,move=move)

    def test_shield_and_disruption(self):
        code=self.room()
        with closing(lan.connect(self.path)) as db:
            g=games.load_game(db,code)
            g["players"][0]["card"]="db-4"
            g["players"][1]["card"]="ninjago-zane"
            g["moves"]=[["skill","guard","disrupt"],["skill","guard","bastion"]]
            games.resolve(db,g)
            self.assertEqual(g["history"][-1][2:],[0,0])
            self.assertEqual(g["players"][1]["energy"],2)
            g["moves"]=[["skill","guard","disrupt"],["attack","skill"]]
            games.resolve(db,g)
            self.assertEqual(g["history"][-1][2:],[3,2])
            self.assertEqual(g["players"][1]["energy"],1)

    def test_picture_decks_and_separate_records(self):
        from collections import Counter
        with patch.object(games,"FREE_DAY",date.today()):
            for level,n in games.PAIR_COUNTS.items():
                g=self.call("A","start",kind="pairs",pairLevel=level,token=level)["game"]
                self.assertEqual(g["tiles"],[None]*(2*n))
                with closing(lan.connect(self.path)) as db:
                    deck=games.load_game(db,g["id"])["deck"]
                counts=Counter(deck)
                self.assertEqual(len(counts),n)
                self.assertTrue(all(card in games.roster() and num==2 for card,num in counts.items()))
                for card in counts:
                    for j in [i for i,v in enumerate(deck) if v==card]:
                        result=self.call("A","play",id=g["id"],version=g["version"],tile=j)
                        g=result["game"]
                self.assertEqual(g["phase"],"done")
                self.assertEqual(result["pairBests"][level],n)
            self.assertEqual(result["pairBests"],games.PAIR_COUNTS)

    def test_legacy_room_finishes_at_six_and_rematch_uses_eight(self):
        code=self.call("A","start",kind="friend",token="old",card="pokemon-25")["game"]["id"]
        with closing(lan.connect(self.path)) as db,db:
            old=games.load_game(db,code)
            del old["rules"]
            old["players"][0]["hp"]=12
            db.execute("UPDATE games SET state=? WHERE id=?",(json.dumps(old),code))
        joined=self.call("B","join",code=code,token="joined",card="pokemon-25")["game"]
        self.assertEqual(joined["players"][1]["hp"],12)
        for uid in ("A","B"):self.call(uid,"ready",id=code)
        for r in range(6):
            for uid in ("A","B"):
                old=self.call(uid,"play",id=code,round=r,move="guard")["game"]
        self.assertEqual(old["phase"],"done")
        self.call("A","rematch",id=code,fee=3)
        fresh=self.call("B","rematch",id=code,fee=3)["game"]
        self.assertEqual(fresh["rules"],{"maxRounds":8,"maxHp":16})
        self.assertEqual([p["hp"] for p in fresh["players"]],[16,16])

    def test_endurance_room_and_rematch(self):
        with self.assertRaises(games.Rule):
            self.call("A","start",kind="ai",token="invalid",card="pokemon-25",format="typo")
        code=self.call("A","start",kind="friend",token="long",card="pokemon-25",format="endurance")["game"]["id"]
        joined=self.call("B","join",code=code,token="joined",card="pokemon-25",format="standard")["game"]
        self.assertEqual([p["hp"] for p in joined["players"]],[24,24])
        for uid in ("A","B"):self.call(uid,"ready",id=code)
        for r in range(12):
            for uid in ("A","B"):
                g=self.call(uid,"play",id=code,round=r,move="guard")["game"]
            self.assertEqual(g["phase"],"done" if r==11 else "play")
        self.call("A","rematch",id=code,fee=3)
        fresh=self.call("B","rematch",id=code,fee=3)["game"]
        self.assertEqual(fresh["format"],"endurance")
        self.assertEqual(fresh["rules"],{"maxRounds":12,"maxHp":24})

    def test_ai_length_and_fixed_daily_rules(self):
        for kind,choice,hp in [("ai","standard",16),("ai","endurance",24),("challenge","endurance",16)]:
            g=self.call("A","start",kind=kind,token=kind+choice,card="pokemon-25",format=choice)["game"]
            self.assertEqual([p["hp"] for p in g["players"]],[hp,hp])
            self.call("A","leave",id=g["id"])

    def test_equal_rank_room_ignores_guest_settings_and_preserves_rematch_rules(self):
        code=self.call("A","start",kind="friend",token="fair",card="pokemon-25",equalRanks=True)["game"]["id"]
        g=self.call("B","join",code=code,token="guest",card="pokemon-25",equalRanks=False)["game"]
        self.assertTrue(g["equalRanks"])
        for uid in ("A","B"):
            self.call(uid,"ready",id=code)
        for move in ("secondary","ultimate"):
            with self.assertRaises(games.Rule):
                self.call("A","play",id=code,round=0,move=move)
        self.call("A","play",id=code,round=0,move="skill")
        self.call("B","play",id=code,round=0,move="skill")
        with self.assertRaises(games.Rule):
            self.call("A","play",id=code,round=1,move="skill")
        for r in range(1,5):
            self.call("A","play",id=code,round=r,move="attack")
            g=self.call("B","play",id=code,round=r,move="attack")["game"]
        self.assertEqual(g["phase"],"done")
        self.assertTrue(all(p["energy"]==0 and not p.get("passiveUsed") for p in g["players"]))
        self.call("A","rematch",id=code,fee=3)
        replay=self.call("B","rematch",id=code,fee=3)["game"]
        self.assertTrue(replay["equalRanks"])
        self.assertFalse(replay["expandedSkills"])
        self.assertFalse(replay["rankedSkills"])

    def test_duplicate_open(self):
        with ThreadPoolExecutor(2) as pool:
            replies=list(pool.map(lambda _:self.call("A","start",kind="pairs",token="same"),range(2)))
        self.assertEqual(replies[0]["game"]["id"],replies[1]["game"]["id"])
        self.assertEqual(self.call("A","status")["balance"],7)


if __name__ == "__main__":
    unittest.main()

