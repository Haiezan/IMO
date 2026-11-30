"""Host-side puzzle generation and skill records for the game park."""
from collections import deque
import secrets

from park_rules import require

PAIR_COUNTS = {"easy": 4, "normal": 6, "hard": 10}
SIDE = 7
EXIT = SIDE * SIDE - 1
MAZE_MODES = ("classic", "survey")
ROUTE_LIMIT = 48
PREVIEW_STEPS = 2
MIN_ORDER_DIFFERENCE = 4
MIN_TARGET_SPACING = 4
DIRECTIONS = {"up": (0, -1), "down": (0, 1), "left": (-1, 0), "right": (1, 0)}
PUBLIC_RULES = dict(pairCounts=PAIR_COUNTS, routeLimit=ROUTE_LIMIT, previewSteps=PREVIEW_STEPS)
SCHEMA = """
CREATE TABLE IF NOT EXISTS puzzle_bests(
 owner TEXT NOT NULL, grade INTEGER NOT NULL, kind TEXT NOT NULL, variant TEXT NOT NULL,
 score INTEGER NOT NULL, PRIMARY KEY(owner,grade,kind,variant));
"""


def remember(db, game, variant, score):
    player = game["players"][0]
    db.execute("""INSERT INTO puzzle_bests VALUES(?,?,?,?,?)
               ON CONFLICT(owner,grade,kind,variant) DO UPDATE SET score=max(score,excluded.score)""",
               (player["owner"], player["grade"], game["kind"], variant, score))


def records(db, owner, grade):
    bests = {"pairs": {}, "maze": {}}
    for kind, variant, score in db.execute(
        "SELECT kind,variant,score FROM puzzle_bests WHERE owner=? AND grade=?", (owner, grade)
    ):
        bests[kind][variant] = score
    return bests


def recall_turn(game, first, second, matched):
    # Only a second card known before this turn can demonstrate recall.
    # A matched pair leaves the board, so the same memory cannot score twice.
    if "recall" not in game:
        return
    recall = game["recall"]
    known = game["seenTiles"]
    hit = matched and bool(known & (1 << second))
    recall["chain"] = recall["chain"] + 1 if hit else 0
    recall["hits"] += int(hit)
    recall["best"] = max(recall["best"], recall["chain"])
    game["seenTiles"] = known | (1 << first) | (1 << second)


def neighbor(pos, delta, stride=1):
    y, x = divmod(pos, SIDE)
    dx, dy = delta
    x, y = x + dx * stride, y + dy * stride
    return y * SIDE + x if 0 <= x < SIDE and 0 <= y < SIDE else -1


def distances(start, floors):
    queue = deque([start])
    result = {start: 0}
    while queue:
        pos = queue.popleft()
        for delta in DIRECTIONS.values():
            dest = neighbor(pos, delta)
            if dest in floors and dest not in result:
                result[dest] = result[pos] + 1
                queue.append(dest)
    return result


def survey_targets(floors):
    rooms = [p for p in sorted(floors) if (p % SIDE) % 2 == 0 and (p // SIDE) % 2 == 0 and p not in (0, EXIT)]
    start, finish = distances(0, floors), distances(EXIT, floors)
    # When assessing "visit A first", reaching A by already crossing B does
    # not count. Both advertised orders must really work on the generated map.
    avoiding = {p: distances(0, floors - {p}) for p in rooms}
    candidates, detours = [], []
    for i, a in enumerate(rooms):
        middle = distances(a, floors)
        for b in rooms[i+1:]:
            if middle[b] < MIN_TARGET_SPACING or b not in avoiding[a] or a not in avoiding[b]:
                continue
            orders = (avoiding[b][a] + middle[b] + finish[b], avoiding[a][b] + middle[b] + finish[a])
            if abs(orders[0] - orders[1]) < MIN_ORDER_DIFFERENCE:
                continue
            candidate = (a, b, min(orders))
            candidates.append(candidate)
            if min(orders) > max(start[a] + finish[a], start[b] + finish[b]):
                detours.append(candidate)
    return detours or candidates


def maze_board(mode="classic", rng=None):
    require(isinstance(mode, str) and mode in MAZE_MODES, "请选择迷宫路线。")
    rng = rng or secrets.SystemRandom()
    floors, stack = {0}, [0]
    while stack:
        pos = stack[-1]
        choices = [dest for delta in DIRECTIONS.values()
                   if (dest := neighbor(pos, delta, 2)) >= 0 and dest not in floors]
        if not choices:
            stack.pop()
            continue
        dest = rng.choice(choices)
        floors.update((dest, (dest + pos) // 2))
        stack.append(dest)

    board = dict(pos=0, held=False, hint=None, steps=0, mazeMode=mode)
    if mode == "classic":
        start, finish = distances(0, floors), distances(EXIT, floors)
        key = rng.choice(sorted(floors - {0, EXIT}))
        board.update(key=key, par=start[key] + finish[key])
    else:
        # Open unused corridors only until two meaningful visit orders exist.
        # There are nine possible openings. The full lattice always qualifies.
        corridors = [p for p in range(EXIT) if (p % SIDE + p // SIDE) % 2 and p not in floors]
        rng.shuffle(corridors)
        for corridor in corridors:
            floors.add(corridor)
            candidates = survey_targets(floors)
            if candidates:
                break
        a, b, par = rng.choice(candidates)
        key, marker = rng.sample([a, b], 2)
        board.update(key=key, marker=marker, marked=False, par=par)
    board["walls"] = sorted(set(range(EXIT + 1)) - floors)
    return board
