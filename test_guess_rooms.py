"""Exercise drawing-room timing without wall-clock sleeps, databases or models."""
from concurrent.futures import ThreadPoolExecutor
import json
from threading import Event
from unittest import TestCase
from unittest.mock import patch

import guess_bots
from guess_rooms import Rooms


LINE = dict(color="#223344", size=8, points=[[1, 2], [400, 401]])


class GuessRooms(TestCase):
    def setUp(self):
        self.now = 100
        self.engine = Rooms(clock=lambda: self.now)
        self.available = self.enterContext(patch.object(guess_bots, "available", return_value=True))
        self.rank = self.enterContext(patch.object(guess_bots, "rank", return_value=[]))
        self.vision = self.enterContext(patch.object(guess_bots, "vision", return_value=""))
        self.code = ""

    def call(self, owner, action="state", *, vision=False, **fields):
        data = dict(action=action, code=self.code, turn=1, match=1)
        data.update(fields)
        return self.engine.act(owner, "小兔", data, vision=vision)

    def create(self, *friends, bots=0):
        result = self.call("alice", "create", bots=bots)
        self.code = result["code"]
        self.assertRegex(self.code, r"^[1-9][0-9]{5}$")
        for friend in friends:
            self.call(friend, "join")
        return result

    def test_private_lobby_permissions_capacity_and_reconnection(self):
        room = self.create("bob", bots=3)
        self.assertEqual(self.call("alice", code="")["me"], room["me"])
        self.assertEqual(self.call("outsider"), {"code": ""})
        for owner, action in (("bob", "start"), ("bob", "add"), ("alice", "join"),
                              ("outsider", "start"), ("alice", "remove")):
            with self.assertRaises(ValueError):
                self.call(owner, action, seat=room["host"])
        full = self.call("alice", "add")
        self.assertEqual(len({p["name"] for p in full["players"]}), 6)
        self.assertNotIn("alice", json.dumps(full))
        self.assertNotIn("bob", json.dumps(full))
        with self.assertRaises(ValueError):
            self.call("claire", "join")
        bot = next(p for p in full["players"] if p["bot"])
        self.call("alice", "remove", seat=bot["id"])
        self.call("claire", "join")
        self.call("alice", "start")
        for owner, action in (("dave", "join"), ("alice", "remove"), ("alice", "start")):
            with self.assertRaises(ValueError):
                self.call(owner, action, seat=bot["id"])

    def test_human_game_secrecy_cooldown_scores_reveal_and_rematch(self):
        self.create("bob", "claire")
        start = self.call("alice", "start")
        self.assertEqual((start["me"], start["remaining"]), (start["artist"], 60))
        word = start["answer"]
        self.assertIn(word, guess_bots.WORDS)
        bob = self.call("bob")
        self.assertEqual((bob["answer"], bob["category"]), ("", ""))
        self.assertNotIn("length", bob)
        for owner, action in (("alice", "guess"), ("bob", "stroke"), ("bob", "pass"),
                              ("bob", "undo"), ("bob", "clear")):
            with self.assertRaises(ValueError):
                self.call(owner, action, word=word, stroke=LINE)
        for invalid in ([], "随意输入的聊天内容", "X"*41, None):
            with self.assertRaises(ValueError):
                self.call("bob", "guess", word=invalid)
        wrong = next(w for w in guess_bots.WORDS if w != word)
        self.call("bob", "guess", word=wrong)
        with self.assertRaises(ValueError):
            self.call("bob", "guess", word=word)
        self.now += 15
        self.assertEqual(self.call("claire")["category"], guess_bots.WORDS[word])
        self.call("bob", "guess", word=word)
        masked = self.call("claire")
        self.assertEqual([g["word"] for g in masked["guesses"]], [wrong, ""])
        self.assertNotIn(word, json.dumps(masked, ensure_ascii=False))
        with self.assertRaises(ValueError):
            self.call("bob", "guess", word=word)
        end = self.call("claire", "guess", word=word)
        self.assertEqual((end["phase"], end["answer"], end["remaining"]), ("reveal", word, 5))
        self.assertEqual([p["score"] for p in end["players"]], [10, 10, 10])
        self.now += 5
        self.call("alice")  # host keeps polling while others draw
        second = self.call("bob")
        self.assertEqual((second["turn"], second["artist"]), (2, bob["me"]))
        self.assertNotEqual(second["answer"], word)
        self.call("bob", "pass", turn=2)
        self.now += 5
        self.call("claire", "pass", turn=3)
        self.now += 5
        self.assertEqual(self.call("alice")["phase"], "done")
        again = self.call("alice", "start")
        self.assertEqual((again["turn"], again["match"], again["results"]), (1, 2, []))
        self.assertFalse(any(p["score"] for p in again["players"]))
        with self.assertRaises(ValueError):
            self.call("alice", "stroke", stroke=LINE)  # stale packet from the first match
        self.call("alice", "stroke", match=2, stroke=LINE)

    def test_ink_validation_polling_group_undo_bursts_and_clear(self):
        self.create("bob")
        self.call("alice", "start")
        for bad in (None, {}, dict(LINE, color="red"), dict(LINE, size=True), dict(LINE, group=-1),
                    dict(LINE, points=[[961, 5]]), dict(LINE, points=[[1, 2]]*181)):
            with self.assertRaises(ValueError):
                self.call("alice", "stroke", stroke=bad)
        self.call("alice", "stroke", stroke=dict(LINE, extra="ignored"))
        self.call("alice", "stroke", stroke=dict(LINE, group=2))
        frame = self.call("alice", "stroke", stroke=dict(LINE, group=2))
        self.assertEqual(len(self.call("bob")["strokes"]), 3)
        self.assertIsNone(self.call("bob", revision=frame["revision"])["strokes"])
        self.call("alice", "undo")
        self.assertEqual(self.call("bob", revision=frame["revision"])["strokes"], [LINE])
        self.call("alice", "clear")
        self.assertEqual(self.call("bob")["strokes"], [])
        self.now += 2
        for _ in range(20):
            self.call("alice", "stroke", stroke=LINE)
        with self.assertRaises(ValueError):
            self.call("alice", "stroke", stroke=LINE)
        dense = dict(LINE, points=[[100, 100]] * 180)
        for i in range(66):
            if i % 16 == 0:
                self.now += 1
            self.call("alice", "stroke", stroke=dense)
        with self.assertRaisesRegex(ValueError, "画满"):
            self.call("alice", "stroke", stroke=dense)

    def test_room_code_attempt_window(self):
        self.create()
        for _ in range(8):
            with self.assertRaisesRegex(ValueError, "不存在"):
                self.call("bob", "join", code="000000")
        with self.assertRaisesRegex(ValueError, "稍等"):
            self.call("bob", "join")
        self.now += 60
        self.call("bob", "join")

    def test_human_timeout_and_advance_across_missed_polls(self):
        self.create("bob", "claire")
        self.call("alice", "start")
        self.now += 68
        frame = self.call("bob")
        self.assertEqual((frame["turn"], frame["remaining"], frame["me"]),
                         (2, 57, frame["artist"]))
        with self.assertRaises(ValueError):
            self.call("alice", "stroke", turn=1, stroke=LINE)
        self.call("claire", "leave")
        self.call("bob", "pass", turn=2)
        self.now += 5
        self.assertEqual(self.call("alice")["phase"], "done")

    def test_transfer_timeout_skip_departed_and_expire(self):
        self.create("bob", "claire")
        self.now += 26
        room = self.call("bob")
        self.assertEqual(room["host"], room["me"])
        self.call("bob", "start")
        self.call("alice", "leave")
        self.assertEqual(self.call("bob")["phase"], "reveal")
        self.now += 5
        self.assertEqual(self.call("bob")["turn"], 2)
        self.engine.disconnect("claire")
        self.assertEqual(self.call("bob")["phase"], "done")
        self.call("bob", "leave")
        with self.assertRaises(ValueError):
            self.call("alice", "join")
        self.create("bob")
        self.now += 91
        self.call("bob")
        self.assertEqual(self.call("alice"), {"code": ""})
        self.now += 600
        self.assertEqual(self.call("bob"), {"code": ""})

    def test_concurrent_joins_one_remaining_seat(self):
        self.create(bots=4)

        def join(owner):
            try:
                return self.call(owner, "join")
            except ValueError:
                return None

        with ThreadPoolExecutor(max_workers=5) as pool:
            entered = list(filter(None, pool.map(join, "ABCDE")))
        self.assertEqual(len(entered), 1)
        self.assertEqual(len(self.call("alice")["players"]), 6)

    def test_bot_only_sees_public_strokes_and_draws_progressively(self):
        self.create(bots=1)
        start = self.call("alice", "start")
        self.call("alice", "stroke", stroke=LINE)
        self.now += 6
        self.assertEqual(self.call("alice")["guesses"], [])
        self.rank.assert_called_once_with([LINE], "")
        self.rank.return_value = [start["answer"]]
        self.now += 9
        solved = self.call("alice")
        self.rank.assert_called_with([LINE], guess_bots.WORDS[start["answer"]])
        self.assertEqual(solved["phase"], "reveal")
        self.assertEqual(solved["guesses"][0]["source"], "shape")
        self.now += 5
        bot = self.call("alice")
        self.assertEqual((bot["turn"], bot["strokes"], bot["answer"]), (2, [], ""))
        self.now += 1
        first = self.call("alice")["strokes"]
        self.assertTrue(first)
        self.now += 15
        self.assertGreater(len(self.call("alice")["strokes"]), len(first))
        # A word from the preceding turn cannot be in the same match twice.
        self.call("alice", "guess", turn=2, word=start["answer"])
        self.now += 44
        self.assertEqual(self.call("alice")["phase"], "reveal")
        self.now += 5
        done = self.call("alice")
        joined = self.call("bob", "join")
        self.assertEqual((joined["strokes"], joined["guesses"]), ([], []))
        self.assertEqual([p["score"] for p in done["results"]], [10, 5])
        after = self.call("alice", "remove", seat=bot["artist"])
        self.assertEqual(after["results"], done["results"])
        self.assertEqual(len(after["players"]), 2)
        self.vision.assert_not_called()

    def test_no_pillow_humans_can_still_play(self):
        self.available.return_value = False
        with self.assertRaisesRegex(ValueError, "Pillow"):
            self.create(bots=1)
        self.create("bob")
        with self.assertRaisesRegex(ValueError, "Pillow"):
            self.call("alice", "add")
        self.assertEqual(self.call("alice", "start")["phase"], "play")

    def test_local_vision_only_artist_can_initiate_and_stale_result_ignored(self):
        self.create("bob", bots=1)
        answer = self.call("alice", "start", vision=True)["answer"]
        self.call("alice", "stroke", stroke=LINE, vision=True)
        self.now += 9
        self.call("bob", vision=True)
        self.vision.assert_not_called()
        gate = Event()
        self.vision.side_effect = lambda strokes: answer if gate.wait(5) else ""
        try:
            self.call("alice", vision=True)
            task = self.engine._worker
            self.call("alice", "clear", vision=True)
            self.call("alice", "stroke", stroke=LINE, vision=True)
        finally:
            gate.set()
        self.assertEqual(task.result(timeout=5), answer)
        self.now += 10
        self.assertEqual(self.call("bob")["guesses"], [])
        self.vision.assert_called_once_with([LINE])

    def test_local_vision_returns_safe_answer(self):
        self.create(bots=1)
        answer = self.call("alice", "start", vision=True)["answer"]
        self.vision.return_value = answer
        self.now += 8
        self.call("alice", "stroke", stroke=LINE, vision=True)
        self.engine._worker.result(timeout=5)
        frame = self.call("alice", vision=True)
        self.assertEqual(frame["phase"], "reveal")
        self.assertEqual(frame["guesses"][0]["source"], "local")
        self.vision.assert_called_once_with([LINE])
