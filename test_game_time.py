import tempfile
import json
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import game_time
import games
import lan


class FamilyPlayTime(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "family.sqlite3"
        lan.initialize(path)
        self.db = lan.connect(path)
        self.addCleanup(self.db.close)
        with self.db:
            for owner in ("parent","child","other"):
                self.db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)",
                                (owner, owner, b"", b""))
            self.db.execute("INSERT INTO administrators VALUES('parent')")
            self.db.execute("INSERT INTO park_settings VALUES(1,1)")
        self.clock = patch("time.time",return_value=datetime(2026,2,10,16,tzinfo=game_time.ZONE).timestamp())
        self.now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def call(self, op, owner="child", grade=3, **data):
        return games.command(self.db,(owner,owner),dict(op=op,grade=grade,**data),lan.account_snapshot)

    def limit(self, minutes, actor="parent"):
        return game_time.configure(self.db, actor, {"id":"child","minutes":minutes})[0]

    def test_parent_permissions_and_per_account_configuration(self):
        self.assertEqual(self.limit(1,"child"),403)
        for value in (True,-1,241,0.5,"10"):
            self.assertEqual(self.limit(value),400)
        self.assertEqual(self.limit(0),200)
        self.assertEqual(self.call("status")["playTime"]["remainingSeconds"],0)
        self.assertIsNone(self.call("status",owner="other")["playTime"]["limitMinutes"])
        self.assertEqual(self.limit(None),200)
        self.assertIsNone(game_time.read(self.db,"child")["limitMinutes"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM admin_audit").fetchone()[0],2)

    def test_overlapping_devices_clock_and_bounded_disconnect(self):
        self.call("parkPulse",parkClient="tablet")
        self.now.return_value += 6
        self.call("parkPulse",parkClient="desktop",grade=6)
        self.now.return_value += 2
        self.call("parkStop",parkClient="tablet")
        self.now.return_value += 4
        self.assertEqual(self.call("parkStop",parkClient="desktop")["usedSeconds"],12)
        self.now.return_value += 100
        self.call("parkPulse",parkClient="tablet")
        self.now.return_value += 1200
        self.assertEqual(self.call("status")["playTime"]["usedSeconds"],12+game_time.LEASE)

    def test_midnight_and_accumulation_across_grades(self):
        self.now.return_value=datetime(2026,2,10,23,59,55,tzinfo=game_time.ZONE).timestamp()
        self.call("parkPulse")
        self.now.return_value+=12
        days=game_time.read(self.db,"child")["days"]
        self.assertEqual(days,{"2026-02-10":5,"2026-02-11":7})
        self.assertEqual(self.call("parkStop",grade=8)["usedSeconds"],7)
        self.assertEqual(game_time.read(self.db,"child")["days"],days)

    def test_pausing_on_other_device_ignores_late_room_heartbeats(self):
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','draw:3:1','1',?)", (json.dumps("pokemon-25"),))
        game = self.call("start",kind="expedition",mode="solo",token="pause",
                         card="pokemon-25",aiCard="pokemon-25",parkClient="tablet")["game"]
        field = dict(id=game["id"], battle=game["expedition"]["field"]["battle"], action="plan")
        self.now.return_value += 2
        self.call("play", **field, value=True, parkClient="desktop")
        for client, tag in (("tablet", {}), ("desktop", {"clockActivity":game["id"]})):
            self.now.return_value += 10
            self.assertEqual(self.call("parkPulse", parkClient=client, **tag)["usedSeconds"], 2)
        resumed = self.call("play", **field, value=False, parkClient="desktop")
        self.assertEqual(resumed["playTime"]["usedSeconds"], 2)
        self.now.return_value += 4
        self.assertEqual(self.call("parkStop", parkClient="desktop")["usedSeconds"], 6)

    def test_room_pause_preserves_another_grade_or_mini_game_lease(self):
        with self.db:
            self.db.execute("INSERT INTO progress VALUES('child','draw:3:1','1',?)", (json.dumps("pokemon-25"),))
        game = self.call("start",kind="expedition",mode="solo",token="cross-game",
                         card="pokemon-25",aiCard="pokemon-25",parkClient="tablet")["game"]
        field = dict(id=game["id"], battle=game["expedition"]["field"]["battle"], action="plan")
        # A legacy flight tab still identifies itself through its accepted start.
        self.call("flightStart", run="siblingflight",starVersion=2, parkClient="flight-tab")
        self.call("play", **field, value=True, parkClient="tablet")
        self.call("parkStop", parkClient="flight-tab",clockActivity=game["id"])
        self.now.return_value += 10
        self.assertEqual(self.call("parkPulse",parkClient="flight-tab")["usedSeconds"], 10)
        self.call("start",grade=4,kind="pairs",token="upper",parkClient="upper-tab")
        self.call("play", **field, value=True, parkClient="tablet")
        self.now.return_value += 10
        self.assertEqual(self.call("parkStop",grade=4,parkClient="upper-tab")["usedSeconds"], 20)

    def test_reaching_limit_blocks_new_rounds_and_allows_saved_round_to_finish(self):
        self.limit(1)
        opened=self.call("start",kind="pairs",token="start-once",pairLevel="easy")
        first=self.call("play",id=opened["game"]["id"],version=opened["game"]["version"],tile=0)
        for _ in range(6):
            self.now.return_value+=10
            self.call("parkPulse")
        self.assertEqual(self.call("status",grade=7)["playTime"]["remainingSeconds"],0)
        for op,data in (("start",dict(kind="pairs",token="next-grade")),
                        ("flightStart",dict(run="flight",starVersion=2)),
                        ("skyStart",dict(site=0,tutorial=True,fee=0,token="build",client="tab"))):
            with self.assertRaisesRegex(games.Rule,"时间已用完"):
                self.call(op,grade=7,**data)
        # Duplicate starts return the existing game. Closing an active game remains possible.
        self.assertEqual(self.call("start",kind="pairs",token="start-once")["game"]["id"],opened["game"]["id"])
        second=self.call("play",id=opened["game"]["id"],version=first["game"]["version"],tile=1)
        with self.assertRaisesRegex(games.Rule,"时间已用完"):
            self.call("play",id=opened["game"]["id"],version=second["game"]["version"],tile=2)
        finished=self.call("leave",id=opened["game"]["id"])
        self.assertEqual(finished["game"]["phase"],"done")
        self.assertIn("pairs",self.call("hub")["recent"])
        self.assertNotIn("pairs",self.call("hub",owner="other")["recent"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM flight_runs").fetchone()[0],0)
        self.now.return_value+=86400
        self.assertEqual(self.call("status")["playTime"]["remainingSeconds"],60)

    def test_lobby_reads_do_not_count_as_play(self):
        for op in ("status","hub","flightBoards"):
            self.call(op)
            self.now.return_value+=120
        self.assertEqual(game_time.status(self.db,"child")["usedSeconds"],0)
        self.assertEqual(self.call("hub")["recent"],{})

    def test_hub_shows_original_residents_before_anyone_opens_the_district(self):
        import skyline
        city = skyline.new_city()
        city["plots"][0].update(height=6, floors=[dict(offset=0, card="normal") for _ in range(6)])
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)", ("child",3,json.dumps(city)))
        self.assertEqual(self.call("hub")["population"], 24)
        self.assertIsNone(self.call("hub", grade=4)["population"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM skyline_population").fetchone()[0], 0)
        self.assertEqual(self.call("skyStatus", client="first-visit")["district"]["population"], 24)
        self.assertEqual(self.call("hub")["population"], 24)

    def test_hub_distinguishes_a_district_roof_from_a_tower_record(self):
        import skyline
        city = skyline.new_city()
        city.pop("towerPeak", None)
        city["peak"] = 72
        with self.db:
            self.db.execute("INSERT INTO skyline_cities VALUES(?,?,?)", ("child",3,json.dumps(city)))
        self.assertEqual(self.call("hub")["towerHeight"], 0)
        city["towerRecords"] = {"floors":{"floors":8,"residents":40}}
        with self.db:
            self.db.execute("UPDATE skyline_cities SET state=? WHERE owner=? AND grade=?", (json.dumps(city),"child",3))
        self.assertEqual(self.call("hub")["towerHeight"], 24)

    def test_late_street_clock_cannot_stop_or_relabel_the_active_tower(self):
        common = dict(client="game-tab", parkClient="park-tab", fee=0)
        self.call("skyStart", mode="district", site=0, token="street", **common)
        self.now.return_value += 5
        self.call("skyStart", mode="tower", site=3, token="tower", **common)
        self.now.return_value += 2
        self.call("skyStart", mode="district", site=0, token="street", **common)
        self.call("parkStop", parkClient="park-tab", clockActivity="skyline-district")
        self.call("parkPulse", parkClient="park-tab", clockActivity="skyline-district")
        self.assertEqual(game_time.clock_source(self.db, "child", "park-tab"), (3, "skyline-tower"))
        self.now.return_value += 5
        settled = self.call("parkStop", parkClient="park-tab", clockActivity="skyline-tower")
        self.assertEqual(settled["usedSeconds"], 12)

    def test_public_flight_scores_hide_names_including_legacy_receipts(self):
        with self.db:
            self.db.executemany("INSERT INTO flight_records VALUES(?,?,?)",[("other",3,8),("child",3,5)])
        current=self.call("flightBoards")
        self.assertEqual(current["grade"]["mine"]["rank"],2)
        self.assertNotIn("other",json.dumps(current))
        self.assertNotIn("child",json.dumps(current))
        for board in current.values():
            for entry in board["entries"]:
                entry["name"]="original-child" if entry["me"] else "original-other"
            board["mine"]["name"]="original-child"
        with self.db:
            self.db.execute("INSERT INTO flight_runs VALUES('child',3,'legacy',?)",
                            (json.dumps(dict(segment=0,done=True,receipt=dict(boards=current))),))
        replay=self.call("flightSettle",run="legacy",segment=0)
        self.assertNotIn("original",json.dumps(replay))

    def test_only_the_owner_can_restore_a_flight_in_its_grade(self):
        ticket=self.call("flightStart",run="fresh",starVersion=2)
        restored=self.call("flightResume",run="fresh")
        self.assertEqual((restored["seed"],restored["segment"],restored["done"]),(ticket["seed"],0,False))
        with self.assertRaises(games.Rule):
            self.call("flightResume",run="fresh",owner="other")
        with self.assertRaises(games.Rule):
            self.call("flightResume",run="fresh",grade=5)


if __name__ == "__main__":
    unittest.main()
