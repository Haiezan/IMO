"""Private generated sketches only. No model server or remote calls required."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import guess_bots as bots
import magic_providers


class BotDrawings(unittest.TestCase):
    def test_bank_and_closed_vocabulary(self):
        self.assertGreaterEqual(len(bots.WORDS), 24)
        self.assertLessEqual(set(bots.WORDS), set(magic_providers.SUBJECTS))
        for word in bots.WORDS:
            self.assertEqual(bots.canonical(word), word)
        for name in ("猫", "小猫咪", " Cat ", "kitten"):
            self.assertEqual(bots.canonical(name), "小猫")
        for name in (None, {}, "猫还是狗", "小猫\nabc", "<b>猫</b>", "看不清"):
            self.assertEqual(bots.canonical(name), "")

    def test_all_templates_are_fresh_multicolour_brush_strokes(self):
        for word in bots.WORDS:
            with self.subTest(word=word):
                strokes = bots.draw(word)
                self.assertGreaterEqual(len(strokes), 4)
                self.assertGreaterEqual(len({s["color"] for s in strokes}), 2)
                for s in strokes:
                    self.assertEqual(set(s), {"color", "size", "points"})
                    self.assertRegex(s["color"], "^#[0-9a-fA-F]{6}$")
                    self.assertTrue(type(s["size"]) is int and 2 <= s["size"] <= 44)
                    self.assertTrue(1 <= len(s["points"]) <= 180)
                    for x, y in s["points"]:
                        self.assertTrue(type(x) is type(y) is int and 0 <= x <= 960 and 0 <= y <= 600)
                self.assertEqual(strokes, bots.draw(word))
                strokes[0]["points"][0][0] = -1
                self.assertNotEqual(strokes, bots.draw(word))

    def test_missing_pillow(self):
        with patch.dict("sys.modules", {"PIL": None}):
            self.assertFalse(bots.available())
            self.assertEqual(bots.rank(bots.draw("高楼")), [])
            self.assertEqual(bots.vision(bots.draw("高楼")), "")


@unittest.skipUnless(bots.available(), "Pillow required for simulated players")
class BotGuessers(unittest.TestCase):
    def test_match_anonymous_strokes_and_hint(self):
        with patch.object(magic_providers, "understand", side_effect=AssertionError("offline only")):
            for word, category in bots.WORDS.items():
                with self.subTest(word=word):
                    strokes = bots.draw(word)
                    before = deepcopy(strokes)
                    self.assertEqual(bots.rank(strokes)[0], word)
                    self.assertEqual(set(bots.rank(strokes, category)),
                                     {w for w, hint in bots.WORDS.items() if hint == category})
                    self.assertEqual(strokes, before)

    def test_recognize_moved_resized_and_flipped_subjects(self):
        for word in ("小鸟", "轮船", "大树", "星星", "房子"):
            with self.subTest(word=word):
                ink = bots.draw(word)
                for s in ink:
                    s["points"] = [[840-round(.75*x), 27+round(.75*y)] for x, y in s["points"]]
                    s["size"] = round(.75*s["size"])
                    s["color"] = "#283651"
                self.assertEqual(bots.rank(ink)[0], word)

    def test_blank_eraser_thin_line(self):
        line = dict(size=2, points=[[0, 300], [960, 300]], color="#111111")
        erase = dict(line, color="#FFFFFF", size=44)
        self.assertTrue(bots.rank([line]))
        self.assertTrue(bots.rank([erase, line]))
        for ink in ([], [erase], [line, erase]):
            with patch.object(magic_providers, "understand") as model:
                self.assertEqual(bots.rank(ink), [])
                self.assertEqual(bots.vision(ink), "")
                model.assert_not_called()

    def test_local_vision_accepts_only_sure_known_words(self):
        ink = bots.draw("兔子")
        with patch.object(magic_providers, "understand") as model:
            model.return_value = dict(guess="火箭", uncertain=False)
            self.assertEqual(bots.vision(ink), "火箭")
            raw, meter = model.call_args.args
            self.assertTrue(raw.startswith(b"\x89PNG"))
            self.assertEqual(meter, {})
            self.assertFalse(model.call_args.kwargs)
            model.return_value = dict(guess="幻想伙伴", uncertain=False, alternative="小猫")
            self.assertEqual(bots.vision(ink), "小猫")
            model.return_value = dict(guess="兔子", uncertain=True, alternative="小猫")
            self.assertEqual(bots.vision(ink), "")
            model.return_value = dict(guess="提示信息", uncertain=False)
            self.assertEqual(bots.vision(ink), "")
            for error in (magic_providers.Rejected(), magic_providers.Unavailable(), TimeoutError()):
                model.side_effect = error
                self.assertEqual(bots.vision(ink), "")


if __name__ == "__main__":
    unittest.main()
