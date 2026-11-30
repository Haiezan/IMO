"""Replay memory turns and independently solve the park's generated routes."""
from collections import deque
import json
import random
import sqlite3
from statistics import mean
import unittest

import games
import park_puzzles


def solve(board, first=None):
    """Breadth-first search over position AND collected objectives."""
    start = (0, False, "marker" not in board)
    parents = {start: None}
    queue = deque([start])
    while queue:
        state = queue.popleft()
        pos, key, marker = state
        if pos == 48 and key and marker:
            route = []
            while parents[state] is not None:
                state, direction = parents[state]
                route.append(direction)
            return route[::-1]
        y, x = divmod(pos, 7)
        for direction, (dx, dy) in {"up": (0,-1), "right": (1,0), "down": (0,1), "left": (-1,0)}.items():
            nx, ny = x + dx, y + dy
            cell = 7 * ny + nx
            if not (0 <= nx < 7 and 0 <= ny < 7) or cell in board["walls"]:
                continue
            if first == "key" and cell == board.get("marker") and not key:
                continue
            if first == "marker" and cell == board["key"] and not marker:
                continue
            next_state = (cell, key or cell == board["key"], marker or cell == board.get("marker"))
            if next_state not in parents:
                queue.append(next_state)
                parents[next_state] = (state, direction)
    raise AssertionError("No legal route")


def simulate_pairs(db, level, seed, use_memory):
    count = park_puzzles.PAIR_COUNTS[level]
    deck = list(range(count)) * 2
    random.Random(seed).shuffle(deck)
    choices = random.Random(seed + 2048)
    game = dict(kind="pairs", pairLevel=level, phase="play", players=[dict(owner="sim", grade=3)],
                deck=deck, open=[], matched=[], last=[], turns=0, seenTiles=0,
                recall=dict(chain=0, best=0, hits=0))
    # Decisions see only previously flipped cards; neither player reads the deck.
    seen = {}
    while game["phase"] == "play":
        available = [j for j in range(count*2) if j not in game["matched"]]
        unseen = [j for j in available if j not in seen]
        known_pairs = [a for a in available if a in seen and
                       any(b != a and seen.get(b) == seen[a] for b in available)]
        first = choices.choice((known_pairs or unseen or available) if use_memory else available)
        games.play(db, game, 0, dict(tile=first))
        face = games.public(game, 0)["tiles"][first]
        remaining = [j for j in available if j != first]
        partners = [j for j in remaining if seen.get(j) == face]
        unknown = [j for j in remaining if j not in seen]
        second = choices.choice((partners or unknown or remaining) if use_memory else remaining)
        games.play(db, game, 0, dict(tile=second))
        seen[first], seen[second] = face, games.public(game, 0)["tiles"][second]
    return game["turns"]


def memory_benchmark(db, seeds=128):
    return {level: {strategy: round(mean(simulate_pairs(db, level, seed, remember) for seed in range(seeds)), 2)
                    for strategy, remember in (("random", False), ("memory", True))}
            for level in park_puzzles.PAIR_COUNTS}


class ParkPuzzles(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(games.SCHEMA)
        self.player = dict(owner="tester", grade=3, seen=0)

    def board(self, mode, seed=27):
        return dict(kind="maze", players=[self.player], phase="play", **park_puzzles.maze_board(mode, random.Random(seed)))

    def test_solve_classic_and_both_survey_orders_on_256_seeds(self):
        for seed in range(256):
            for mode in park_puzzles.MAZE_MODES:
                with self.subTest(seed=seed, mode=mode):
                    board = self.board(mode, seed)
                    route = solve(board)
                    self.assertEqual(len(route), board["par"])
                    if mode == "survey":
                        orders = [len(solve(board, first=goal)) for goal in ("key", "marker")]
                        self.assertGreaterEqual(max(orders) - min(orders), park_puzzles.MIN_ORDER_DIFFERENCE)
                        self.assertEqual(min(orders), board["par"])
                    for begin in range(0, len(route), 48):
                        games.play(self.db, board, 0, {"steps": route[begin:begin+48]})
                    self.assertEqual((board["phase"], board["steps"], board["efficiency"]), ("done", board["par"], 100))

    def test_preview_detour_and_old_records(self):
        board = self.board("survey")
        moves = solve(board)
        games.play(self.db, board, 0, dict(steps=moves, preview=True))
        self.assertEqual((board["steps"], board["pos"], board["held"], board["marked"]), (0, 0, False, False))
        self.assertEqual(len(board["hint"]), 2)
        with self.assertRaises(games.Rule):
            games.play(self.db, board, 0, dict(steps=moves, preview=True))
        with self.assertRaises(games.Rule):
            games.play(self.db, board, 0, dict(steps=["left"]))
        reverse = {"up": "down", "down": "up", "right": "left", "left": "right"}
        games.play(self.db, board, 0, dict(steps=[moves[0], reverse[moves[0]]]))
        games.play(self.db, board, 0, dict(steps=moves))
        self.assertEqual(board["efficiency"], 100 * board["par"] // (board["par"] + 2))
        games.game_time.finish(self.db, dict(board, id="survey"))
        self.assertEqual(self.db.execute("SELECT count(*) FROM park_finishes").fetchone()[0], 0)
        self.assertEqual(park_puzzles.records(self.db, "tester", 3)["maze"], dict(survey=board["efficiency"]))
        legacy = self.board("classic")
        for field in ("mazeMode", "par"):
            del legacy[field]
        games.play(self.db, legacy, 0, dict(steps=solve(legacy)))
        games.game_time.finish(self.db, dict(legacy, id="old"))
        self.assertEqual(self.db.execute("SELECT app,score FROM park_finishes").fetchone(), ("maze", legacy["steps"]))
        with self.assertRaises(games.Rule):
            park_puzzles.maze_board("missing")

    def test_memory_chain_depends_on_prior_exposure_and_persists(self):
        game = dict(kind="pairs", pairLevel="easy", phase="play", players=[self.player],
                    deck=list("ABABCCDD"), matched=[], open=[], last=[], turns=0,
                    recall=dict(chain=0,best=0,hits=0), seenTiles=0)
        def flip(*indices):
            for index in indices:
                games.play(self.db, game, 0, dict(tile=index))
        flip(0, 1)  # Mismatch exposes A and B.
        view = games.public(game, 0)
        self.assertNotIn("seenTiles", view)
        self.assertEqual(view["tiles"], ["A", "B"] + [None] * 6)
        game = json.loads(json.dumps(game))
        flip(2, 0, 3, 1)
        self.assertEqual(game["recall"], dict(chain=2,best=2,hits=2))
        with self.assertRaises(games.Rule):
            flip(1)
        flip(4, 5)  # Unseen pair: ordinary match, no recall points.
        self.assertEqual(game["recall"]["chain"], 0)
        flip(6, 7)
        self.assertEqual(game["phase"], "done")
        self.assertEqual(park_puzzles.records(self.db, "tester", 3)["pairs"], {"easy": 2})
        self.assertEqual(park_puzzles.records(self.db, "tester", 4)["pairs"], {})
        park_puzzles.remember(self.db, game, "easy", 1)
        self.assertEqual(park_puzzles.records(self.db, "tester", 3)["pairs"], {"easy": 2})

    def test_numeric_legacy_deck_and_mid_turn_reload(self):
        game = dict(kind="pairs", phase="play", players=[self.player], deck=[0, 0], matched=[], open=[0], last=[], turns=0)
        self.assertEqual(games.public(game, 0)["tiles"], [0, None])
        games.play(self.db, game, 0, dict(tile=1))
        self.assertEqual(self.db.execute("SELECT turns FROM game_bests").fetchone(), (1,))
        self.assertNotIn("recall", game)
        self.assertEqual(park_puzzles.records(self.db, "tester", 3)["pairs"], {})

    def test_memory_player_outperforms_random_on_each_difficulty(self):
        for level, result in memory_benchmark(self.db).items():
            self.assertLess(result["memory"], result["random"], level)


if __name__ == "__main__":
    with sqlite3.connect(":memory:") as db:
        db.executescript(games.SCHEMA)
        print(json.dumps(memory_benchmark(db)))
