from contextlib import closing
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import games
import lan
import skyline
import skyline_names
import skyline_plaques
from test_skyline_district import Builder, simulated_crane


class BuildingSigns(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        path = Path(temp.name) / "test.sqlite"
        lan.initialize(path)
        with closing(lan.connect(path)) as db, db:
            db.execute("INSERT INTO park_settings VALUES(1,1)")
            db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES('alpha','Test',X'',X'',3)")
        self.city = Builder(path)
        self.enterContext(simulated_crane())

    def test_addresses_versions_and_existing_tower(self):
        self.city.build(0)
        self.city.buy(0)
        target = dict(mode="district", site=0, nameVersion=0)
        for invalid in (" ", "a"*17, "a\nb", "<b>", "隐藏\u202e名字"):
            with self.subTest(invalid=invalid), self.assertRaises(games.Rule):
                self.city.call("skyRename", **target, name=invalid)
        for wrong in (dict(lot=1), dict(lot=999), dict(site=3), dict(mode="tower")):
            with self.subTest(wrong=wrong), self.assertRaises(games.Rule):
                self.city.call("skyRename", **(target|wrong), name="猫窝")
        with patch.object(skyline_names, "suggest",return_value=dict(source="ai",name="企鹅拖鞋局")) as model:
            ai = self.city.call("skyName", **target)["identity"]
            self.assertEqual((ai["source"],ai["egg"]["id"]), ("ai","cat"))
            manual = self.city.call("skyRename", **target, name="河湾猫窝")["identity"]
            self.assertTrue(self.city.call("skyRename", **target, name="另一个名字")["conflict"])
            self.assertEqual(self.city.call("skyName", **target)["identity"], manual)
            self.assertEqual(model.call_count, 1)
        self.city.build(0)
        self.assertEqual(self.city.call("skyDistrict", mode="district",segment=0)["city"]["plots"][0]["identity"],manual)

    def test_model_unavailable_and_roof_conditions(self):
        self.city.build(0)
        with patch.object(skyline_names,"_with_model",side_effect=TimeoutError), patch.object(skyline_names,"_cache",{}):
            plate = self.city.call("skyName",mode="district",site=0,nameVersion=0)["identity"]
        self.assertEqual(plate["source"],"local")
        self.assertGreater(plate["retryIn"],0)
        for site, count, card, egg in ((0,2,"normal",""),(0,3,"normal","cat"),(1,8,"normal",""),
                                        (1,8,"brace","pigeon"),(2,15,"normal",""),(2,16,"normal","cloud")):
            floors = [dict(offset=0,card=card)]*count
            self.assertEqual(skyline_plaques.rooftop_visitor(site,floors,skyline.grade_offset),egg)
