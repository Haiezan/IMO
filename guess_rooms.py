"""Short-lived, private drawing rooms belonging to one family server.

Polling advances a monotonic clock. Only an artist's own request can start
local vision. The worker receives a frozen copy of public ink, never a room.
"""
from collections import deque
from concurrent.futures import Future
from dataclasses import dataclass, field
from math import ceil
import re
import secrets
import threading
import time

import guess_bots


TURN, HINT, REVEAL = 60, 15, 5
HOST_TIMEOUT, SEAT_TIMEOUT, ROOM_TIMEOUT = 25, 90, 600
BOT_NAMES = ("泡泡", "豆丁", "团子", "阿橙")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def _integer(n, low, high):
    return type(n) is int and low <= n <= high


def _ink(raw):
    message = "这笔没画好，请重新画一次。"
    require(isinstance(raw, dict), message)
    color, size, points = raw.get("color"), raw.get("size"), raw.get("points")
    require(isinstance(color, str) and re.fullmatch("#[a-fA-F0-9]{6}", color), message)
    require(_integer(size, 2, 44) and isinstance(points, list) and 1 <= len(points) <= 180, message)
    for p in points:
        require(isinstance(p, list) and len(p) == 2 and _integer(p[0], 0, 960)
                and _integer(p[1], 0, 600), message)
    stroke = dict(color=color, size=size, points=[p[:] for p in points])
    if "group" in raw:
        require(_integer(raw["group"], 1, 2147483647), message)
        stroke["group"] = raw["group"]
    return stroke


def _limit(times, now, window, count):
    while times and times[0] <= now - window:
        times.popleft()
    require(len(times) < count, "有点快啦，请稍等一下再试。")
    times.append(now)


@dataclass
class _Seat:
    id: str
    name: str
    owner: str | None
    seen: float
    vision: bool = False
    score: int = 0
    solved: bool = False
    guess_at: float = 0
    edits: deque = field(default_factory=deque)

    @property
    def bot(self):
        return self.owner is None


def _recognize(ink, result):
    try:
        word = guess_bots.vision(ink)
    except Exception:
        # A missing or unavailable local provider never stops a match.
        word = ""
    result.set_result(word)


class _Room:
    def __init__(self, code):
        self.code = code
        self.seats = {}
        self.host = self.artist = self.answer = ""
        self.phase = "lobby"
        self.turn = self.match = self.revision = 0
        self.order = []
        self.strokes = []
        self.guesses = []
        self.results = []
        self.deadline = 0
        self.analysis = None

    def sit(self, owner, name, now):
        require(len(self.seats) < 6, "座位已经坐满啦。")
        names = {p.name for p in self.seats.values()}
        if name in names:
            name = next(f"{name}{i}" for i in range(2, 8) if f"{name}{i}" not in names)
        key = secrets.token_hex(5)
        while key in self.seats:
            key = secrets.token_hex(5)
        player = self.seats[key] = _Seat(key, name, owner, now)
        if not self.host and owner is not None:
            self.host = key
        return player

    def add_bot(self, now):
        require(guess_bots.available(), "AI 伙伴需要管理员为服务器安装新版 Pillow，真人组局可以照常玩。")
        bots = [p.name for p in self.seats.values() if p.bot]
        require(len(bots) < len(BOT_NAMES), "每间画室最多邀请 4 位 AI 伙伴。")
        self.sit(None, next(name for name in BOT_NAMES if name not in bots), now)

    def start(self, now):
        require(len(self.seats) >= 2, "再邀请一位朋友或添加 AI 伙伴吧。")
        for p in self.seats.values():
            p.score = 0
        self.order = sorted(self.seats, key=lambda key: self.seats[key].bot)
        self.deck = secrets.SystemRandom().sample(list(guess_bots.WORDS), len(self.order))
        self.match += 1
        self.turn = 0
        self.results = []
        self._advance(now)

    def _finish(self, now):
        self.phase = "done"
        self.analysis = None
        self.results = sorted(self._players(now), key=lambda p: -p["score"])
        # New arrivals can join the next game without seeing prior players' ink.
        self.strokes, self.sketch, self.guesses = [], [], []
        self.revision += 1

    def _advance(self, now):
        while self.turn < len(self.order) and self.order[self.turn] not in self.seats:
            self.turn += 1
        if self.turn == len(self.order):
            self._finish(now)
            return
        self.artist = self.order[self.turn]
        self.answer = self.deck[self.turn]
        self.turn += 1
        self.phase, self.deadline = "play", now + TURN
        self.strokes, self.guesses = [], []
        self.revision += 1
        self.sketch = guess_bots.draw(self.answer) if self.seats[self.artist].bot else []
        self.analysis = None
        self.requested = False
        self.ranked = None
        delay = 6
        for p in self.seats.values():
            p.solved = False
            p.guess_at = now
            if p.bot and p.id != self.artist:
                p.guess_at += delay
                delay += 2

    def _reveal(self, now):
        self.phase, self.deadline = "reveal", now + REVEAL
        self.analysis = None

    def depart(self, player, now):
        del self.seats[player.id]
        if self.host == player.id:
            self.host = ""
        if self.phase in ("play", "reveal") and len(self.seats) < 2:
            self._finish(now)
        elif self.phase == "play" and (player.id == self.artist or self._all_solved()):
            self._reveal(now)

    def _all_solved(self):
        return all(p.id == self.artist or p.solved for p in self.seats.values())

    def _score(self, player, word, source, now):
        player.solved = word == self.answer
        self.guesses.append(dict(id=player.id, word="" if player.solved else word,
                                 correct=player.solved, source=source))
        if player.solved:
            player.score += 10
            self.seats[self.artist].score += 5
            if self._all_solved():
                self._reveal(now)

    def _category(self, now):
        if self.answer and (self.phase != "play" or self.deadline - now <= TURN - HINT):
            return guess_bots.WORDS[self.answer]
        return ""

    def _uses_vision(self):
        artist = self.seats.get(self.artist)
        return bool(self.phase == "play" and artist and artist.vision and
                    any(p.bot and not p.solved for p in self.seats.values()))

    def _bot_guesses(self, now):
        ready = [p for p in self.seats.values() if p.bot and not p.solved and
                 p.id != self.artist and now >= p.guess_at]
        # Let the first bot wait briefly for opt-in local vision. Other bots
        # can keep guessing. A slow or missing model never holds up play.
        if (ready and self._uses_vision() and self.deadline - now > TURN - 18 and
                not (self.analysis and self.analysis.done())):
            ready.pop(0)
        if not ready or not self.strokes:
            return
        # Every bot has exactly the same public evidence as a human guesser.
        category = self._category(now)
        tried = {g["word"] for g in self.guesses if not g["correct"]}
        local = ""
        if self.analysis and self.analysis.done():
            local = self.analysis.result()
            self.analysis = None
        if (self.revision, category) != self.ranked:
            self.ranking = guess_bots.rank(self.strokes, category)
            self.ranked = (self.revision, category)
        choices = self.ranking[:6]
        for p in ready:
            p.guess_at = now + 8
            if local in guess_bots.WORDS and local not in tried:
                self._score(p, local, "local", now)
                tried.add(local)
                local = ""
            else:
                word = next((w for w in choices if w not in tried), "")
                if word:
                    self._score(p, word, "shape", now)
                    tried.add(word)

    def tick(self, now):
        host = self.seats.get(self.host)
        if not host or now - host.seen >= HOST_TIMEOUT:
            humans = [p for p in self.seats.values() if not p.bot]
            self.host = max(humans, key=lambda p: p.seen).id
        while self.phase in ("play", "reveal") and now >= self.deadline:
            if self.phase == "reveal":
                self._advance(self.deadline)
            else:
                if self.sketch and self.sketch != self.strokes:
                    self.strokes = self.sketch[:]
                    self.revision += 1
                self._reveal(self.deadline)
        if self.phase != "play":
            return
        if self.sketch:
            elapsed = TURN - (self.deadline - now)
            count = 0 if elapsed < 1 else min(len(self.sketch), 1 + int(
                (len(self.sketch) - 1) * (elapsed - 1) / 15))
            if count > len(self.strokes):
                self.strokes = self.sketch[:count]
                self.revision += 1
        self._bot_guesses(now)

    def command(self, player, data, now):
        action = data["action"]
        if action in ("start", "add", "remove"):
            require(self.host == player.id, "请让房主来操作。")
            require(self.phase in ("lobby", "done"), "等这一局结束后再调整吧。")
            if action == "start":
                self.start(now)
            elif action == "add":
                self.add_bot(now)
            else:
                key = data.get("seat")
                require(isinstance(key, str) and key in self.seats and self.seats[key].bot,
                        "请选一位 AI 伙伴。")
                del self.seats[key]
            return
        require(self.phase == "play" and type(data.get("turn")) is int and
                data["turn"] == self.turn and type(data.get("match")) is int and
                data["match"] == self.match, "回合已经变化，请稍等一下。")
        if action == "guess":
            require(self.artist != player.id and not player.solved, "这一回合不用猜啦。")
            require(now >= player.guess_at, "再观察一下，隔两秒可以继续猜。")
            raw = data.get("word")
            word = guess_bots.canonical(raw) if isinstance(raw, str) and len(raw) <= 40 else ""
            require(word in guess_bots.WORDS, "请从词库中选一个词。")
            require(not any(g["id"] == player.id and g["word"] == word for g in self.guesses),
                    "这个词猜过了，再试一个吧。")
            player.guess_at = now + 2
            self._score(player, word, "human", now)
            return
        require(self.artist == player.id, "这一回合轮到伙伴作画。")
        if action == "pass":
            self._reveal(now)
            return
        require(action in ("stroke", "undo", "clear"), "请重新选择操作。")
        _limit(player.edits, now, 1, 20)
        if action == "stroke":
            stroke = _ink(data.get("stroke"))
            size = sum(len(s["points"]) for s in self.strokes) + len(stroke["points"])
            require(len(self.strokes) < 360 and size <= 12000, "这页画满啦，可以撤销或清空。")
            self.strokes.append(stroke)
        else:
            self.analysis = None
            if action == "clear":
                self.strokes = []
            elif self.strokes:
                group = self.strokes.pop().get("group")
                while group and self.strokes and self.strokes[-1].get("group") == group:
                    self.strokes.pop()
        self.revision += 1

    def _players(self, now):
        return [dict(id=p.id, name=p.name, bot=p.bot, score=p.score, solved=p.solved,
                        online=p.bot or now - p.seen < HOST_TIMEOUT) for p in self.seats.values()]

    def public(self, me, data, now):
        unchanged = (data["action"] == "state" and data.get("code") == self.code and
                     data.get("turn") == self.turn and data.get("revision") == self.revision)
        visible = self.answer if self.artist == me.id or self.phase != "play" else ""
        return dict(code=self.code, phase=self.phase, me=me.id, host=self.host,
                    players=self._players(now), results=self.results,
                    match=self.match, turn=self.turn, total=len(self.order), artist=self.artist,
                    remaining=ceil(self.deadline - now) if self.phase in ("play", "reveal") else 0,
                    answer=visible, category=self._category(now), revision=self.revision,
                    strokes=None if unchanged else self.strokes[:], guesses=self.guesses[:],
                    vision=self._uses_vision())


class Rooms:
    """One lock serializes room changes. No database writes or network I/O inside."""

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._rooms = {}
        self._members = {}
        self._attempts = {}
        self._worker = None

    def _drop(self, owner, now):
        if owner in self._members:
            room, player = self._members.pop(owner)
            room.depart(player, now)
            if all(p.bot for p in room.seats.values()):
                del self._rooms[room.code]

    def disconnect(self, owner):
        with self._lock:
            self._drop(owner, self._clock())

    def _expire(self, now):
        for owner, times in list(self._attempts.items()):
            if now - times[-1] >= 60:
                del self._attempts[owner]
        for owner, (room, player) in list(self._members.items()):
            age = now - player.seen
            if age >= ROOM_TIMEOUT or (age >= SEAT_TIMEOUT and any(
                    not p.bot and now - p.seen < HOST_TIMEOUT for p in room.seats.values())):
                self._drop(owner, now)

    def _enter(self, owner, name, data, now):
        require(owner not in self._members, "请先离开当前画室。")
        if data["action"] == "create":
            count = data.get("bots", 0)
            require(_integer(count, 0, 4), "请选择 0 到 4 位 AI 伙伴。")
            code = str(100000 + secrets.randbelow(900000))
            while code in self._rooms:
                code = str(100000 + secrets.randbelow(900000))
            room = _Room(code)
            player = room.sit(owner, name, now)
            for _ in range(count):
                room.add_bot(now)
            self._rooms[code] = room
        else:
            _limit(self._attempts.setdefault(owner, deque()), now, 60, 8)
            code = data.get("code")
            require(isinstance(code, str) and code in self._rooms, "画室不存在，请检查六位房间码。")
            room = self._rooms[code]
            room.tick(now)
            require(room.phase in ("lobby", "done"), "伙伴们已经开画，请等这局结束再加入。")
            player = room.sit(owner, name, now)
        self._members[owner] = (room, player)

    def _start_vision(self, room, player, now):
        if (room.artist != player.id or room.requested or not room.strokes or
                not room._uses_vision() or room.deadline - now > TURN - 8 or
                (self._worker and not self._worker.done())):
            return
        # Only one model call in flight per server. No queue retains old drawings.
        room.requested = True
        room.analysis = self._worker = Future()
        threading.Thread(target=_recognize, args=(room.strokes[:], room.analysis),
                         name="guess-vision", daemon=True).start()

    def act(self, owner, name, data, vision=False):
        require(isinstance(data, dict) and isinstance(data.get("action"), str), "请选择游戏操作。")
        action = data["action"]
        with self._lock:
            now = self._clock()
            self._expire(now)
            if action in ("create", "join"):
                self._enter(owner, name, data, now)
            if action == "state" and owner not in self._members:
                return {"code": ""}
            require(owner in self._members, "画室已关闭，请重新加入。")
            room, player = self._members[owner]
            require(action in ("create", "state") or room.code == data.get("code"),
                    "房间码已变化，请重新进入。")
            if action == "leave":
                self._drop(owner, now)
                return {"code": ""}
            player.seen = now
            player.vision = vision is True
            if room.artist == player.id and not player.vision:
                room.analysis = None
            room.tick(now)
            if action not in ("state", "create", "join"):
                room.command(player, data, now)
            self._start_vision(room, player, now)
            return room.public(player, data, now)
