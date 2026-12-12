"""Paired LAN commands with real tickets and independent SQLite connections."""
import json
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from unittest.mock import patch

import game_time
import games
import lan
import test_partner_game as fixtures


class LiveRooms(unittest.TestCase):
    def setUp(self):
        fixtures.PartnerGame.setUp(self)
        # A and B both have a collectible, a completed target and ten points.
        with self.db:
            self.db.execute("""INSERT INTO progress SELECT 'B',name,stamp,value FROM progress
                               WHERE owner='A'""")
        self.room = None

    def play(self, who, cmd, **kwargs):
        opts = dict(op="partnerLive", grade=3, cmd=cmd, parkClient=who+"-browser", team=["fire","water"],
                    id=self.room and self.room["id"], code=self.room and self.room["code"], fee=self.fee)
        opts.update(kwargs)
        with closing(lan.connect(self.path)) as db:
            return games.command(db, (who,who,None,3), opts, lan.account_snapshot)

    def pair(self):
        self.room = self.play("A","create")["room"]
        self.assertEqual(self.play("B","join")["room"]["side"],1)

    def start(self):
        self.pair()
        self.play("A","ready")
        return self.play("B","ready")["room"]

    def charges(self):
        return [games.spent(self.db,k,3) for k in ("A","B")]

    def test_invite_is_private_and_ready_requires_two_distinct_players(self):
        self.assertIsNone(self.play("A","status")["room"])
        for opt in (dict(team=["fire","fire"]),dict(team=["wind","water"]),dict(grade=8)):
            with self.assertRaises(games.Rule):
                self.play("A","create",**opt)
        self.room = self.play("A","create")["room"]
        self.assertEqual(self.play("A","join")["room"]["side"],0)
        with self.assertRaises(games.Rule):
            self.play("A","ready")
        self.play("B","join")
        for cmd in ("poll","join","ready","leave","resume"):
            with self.assertRaises(games.Rule):
                self.play("C",cmd)
        self.assertFalse("uid" in json.dumps(self.play("A","poll")))
        self.play("A","ready")
        self.play("A","wait")
        self.play("B","ready")
        self.assertEqual(self.play("A","leave")["room"]["phase"],"closed")
        self.assertEqual(self.charges(),[0,0])

    def test_old_readiness_cannot_charge_after_disconnect_or_handoff(self):
        with patch("partner_live.time.time", return_value=time.time()) as t:
            self.pair()
            self.play("A","ready")
            t.return_value+=6
            self.play("A","poll")
            self.assertEqual(self.play("B","ready")["room"]["phase"],"waiting")
            self.play("B","resume",parkClient="tablet")
            self.assertEqual(self.play("A","ready")["room"]["phase"],"waiting")
            self.assertEqual(self.charges(),[0,0])

    def test_concurrent_accept_and_retries_only_pay_once(self):
        self.pair()
        with ThreadPoolExecutor(max_workers=4) as pool:
            responses=list(pool.map(lambda who:self.play(who,"ready"),"ABBA"))
        self.assertTrue(any(r["room"]["phase"]=="running" for r in responses))
        self.assertEqual(self.charges(),[3,3])
        for who in "AB":
            self.assertEqual(lan.account_snapshot(self.db,who)["points"],7)
            self.assertEqual(self.play(who,"ready")["spent"],3)
        end=self.play("B","leave")["room"]["match"]
        self.assertEqual(end["result"],{"winner":0,"reason":"left"})
        self.assertEqual(self.play("A","leave")["room"]["match"],end)
        self.assertEqual(self.charges(),[3,3])
        self.assertFalse(self.db.execute("SELECT * FROM partner_badges").fetchall())
        self.assertFalse(self.db.execute("SELECT * FROM partner_profiles").fetchall())
        self.assertFalse(self.db.execute("SELECT * FROM park_presence").fetchall())

    def test_second_accept_revalidates_first_and_rolls_back(self):
        self.pair()
        with self.assertRaises(games.Rule):
            self.play("A","ready",fee=0)
        self.play("B","ready")
        with self.db:
            self.db.execute("INSERT INTO park_limits VALUES('B',0)")
        with self.assertRaises(games.Rule):
            self.play("A","ready")
        self.assertEqual(self.charges(),[0,0])
        with self.db:
            self.db.execute("DELETE FROM park_limits WHERE owner='B'")
        self.assertEqual(self.play("A","ready")["room"]["phase"],"running")

    def test_clock_and_input_are_authoritative(self):
        with patch("partner_live.time.time", return_value=time.time()) as t:
            initial=self.start()["match"]
            for x,z,key in ((float("nan"),0,None),(0,5,None),(1,0,"win"),(0,0,{})):
                with self.assertRaises(games.Rule):
                    self.play("A","input",seq=1,x=x,z=z,key=key)
            t.return_value+=1.53
            p=self.play("A","input",seq=1,x=1,z=0,key="swap",hp=0,result={"winner":0})["room"]
            self.assertIsNone(p["match"]["result"])
            self.assertEqual(p["ack"],1)
            self.play("A","input",seq=1,x=-1,z=0,key="attack")
            t.return_value+=.2
            next_frame=self.play("B","poll")["room"]["match"]
            self.assertEqual(next_frame["players"][0]["active"],1)
            self.assertGreater(next_frame["players"][0]["x"],initial["players"][0]["x"])
            self.assertEqual(self.play("A","poll")["room"]["match"],next_frame)
            self.assertLess(next_frame["time"],.28)
            self.play("A","pause")
            t.return_value+=1
            self.assertEqual(self.play("B","poll")["room"]["match"],next_frame)
            self.assertFalse(self.db.execute("SELECT * FROM park_presence").fetchall())
            self.play("A","resume",parkClient="tablet")
            self.assertFalse(self.play("A","leave")["room"]["mine"])
            self.assertEqual(self.play("B","poll")["room"]["phase"],"running")
            self.assertEqual(self.charges(),[3,3])

    def test_late_waiting_cancel_and_delayed_input(self):
        with patch("partner_live.time.time", return_value=time.time()) as t:
            self.start()
            self.assertEqual(self.play("A","cancel")["room"]["phase"],"running")
            t.return_value+=1.5
            before=self.play("A","input",seq=1,x=1,z=0,key="swap")["room"]["match"]
            t.return_value+=.55
            after=self.play("B","poll")["room"]["match"]
            self.assertEqual(after["players"][0]["active"],1)
            self.assertGreater(after["players"][0]["x"],before["players"][0]["x"])
            t.return_value+=.6
            self.assertEqual(self.play("B","poll")["room"]["match"]["players"][0]["x"],after["players"][0]["x"])

    def test_disconnect_rejoin_expire_and_parent_stop(self):
        with patch("partner_live.time.time", return_value=time.time()) as t:
            self.start()
            for _ in range(4):
                t.return_value+=1
                room=self.play("A","poll")["room"]
            self.assertEqual(room["phase"],"paused")
            self.assertTrue(room["players"][1]["paused"])
            self.assertFalse(room["players"][0]["paused"])
            self.assertEqual(self.play("B","resume")["room"]["phase"],"running")
            t.return_value+=61
            self.assertEqual(self.play("A","poll")["room"]["match"]["result"],dict(winner=-1,reason="expired"))
            self.start()
            with self.db:
                self.db.execute("INSERT INTO park_limits VALUES('A',0)")
            self.assertEqual(self.play("B","poll")["room"]["match"]["result"]["reason"],"limit")
            self.assertEqual(self.charges(),[6,6])

    def test_entertainment_is_free_and_solo_runs_survive(self):
        fixtures.PartnerGame.free(self)
        self.call = fixtures.PartnerGame.call.__get__(self)
        before = fixtures.PartnerGame.start(self)["profile"]
        self.start()
        self.play("A","leave")
        self.assertEqual(before,self.call()["profile"])
        self.assertEqual(self.charges(),[0,0])


if __name__ == "__main__":
    unittest.main()
