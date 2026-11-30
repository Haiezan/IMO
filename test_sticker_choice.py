"""Known-price sticker redemption must preserve historical receipts and choices."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import lan


class StickerChoiceTests(unittest.TestCase):
    def test_selected_card_and_receipt_are_atomic(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/"family.db"
            lan.initialize(path)
            with closing(lan.connect(path)) as db, db:
                db.execute("INSERT INTO users(id,name,salt,password) VALUES('one','one',X'',X'')")
            cards = lan.reward_assets()[1]
            choice = cards[0]["id"]
            def claim(card):
                with closing(lan.connect(path)) as db:
                    return lan.draw_reward(db, "one", 3, 1, card)
            with patch.object(lan, "grade_wallet", return_value={"stars":10,"revivalSpent":0}):
                with ThreadPoolExecutor(max_workers=2) as workers:
                    result = list(workers.map(claim, [choice,choice]))
                self.assertEqual(result[0], result[1])
                self.assertEqual(result[0][1]["cards"], [choice])
                self.assertEqual(claim(cards[-1]["id"])[0], 409)
                with closing(lan.connect(path)) as db:
                    self.assertEqual(lan.games.sticker_spent(db,"one",3),10)
                    self.assertEqual(lan.draw_reward(db,"one",3,2,choice)[0],422)
                    row=db.execute("SELECT value FROM progress WHERE name='draw:3:1'").fetchone()
                    self.assertEqual(json.loads(row[0]),choice)
            with patch.object(lan, "grade_wallet", return_value={"stars":300,"revivalSpent":0}):
                with closing(lan.connect(path)) as db:
                    for card,box,count in [(None,"basic",1),("unknown","basic",1),(choice,"advanced",10)]:
                        self.assertEqual(lan.draw_reward(db,"one",3,2,card,box,count)[0],422)

