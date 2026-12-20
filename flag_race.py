"""Short-lived server-judged matches, shared by one-tablet and multi-account play."""
import random
import secrets
import threading
import time

import flag_questions as questions
import flag_town
import game_time
from park_rules import Rule, require

APP = "flag-race"
NAMES = ("小橘", "小蓝", "小紫", "小青")
ROOMS = {}
LOCK = threading.Lock()
FINISHED = ("done", "closed")
LINES = ((1,2,3), (4,5,6), (7,8,9), (1,4,7), (2,5,8), (3,6,9), (1,5,9), (3,5,7))


def settings(data):
    mode, subjects = data.get("mode"), data.get("subjects")
    game = data.get("game", "summit")
    require(game in ("summit", "treasure", "grid", "storm", "town"), "请选择有效的玩法。")
    level, pace = data.get("difficulty", "normal"), data.get("pace", 20)
    require(mode in ("turn", "rush") and level in ("easy", "normal", "hard"), "请选择赛制和难度。")
    require(type(pace) is int and pace in (20, 35), "请选择答题时间。")
    require(isinstance(subjects, dict) and 1 <= len(subjects) <= 4 and all(
        s in questions.SUBJECTS and isinstance(t, str) and len(t) <= 40 for s, t in subjects.items()
    ), "请选择至少一门有效科目。")
    config = dict(game=game, mode=mode, subjects=subjects, difficulty=level, pace=pace)
    if game == "town":
        theme = data.get("theme", "meadow")
        require(isinstance(theme, str) and theme in flag_town.THEMES, "请选择有效的主题地图。")
        config["theme"] = theme
    return config


class Race:
    def __init__(self, code, config, count, now):
        self.code, self.config, self.count = code, config, count
        self.local = bool(count)
        self.members = {}
        self.host = None
        self.created = now
        self.rush = config["mode"] == "rush"
        self.game = config["game"]
        self.limit = questions.round_limit(config)
        self.first = 0
        self.wait()

    def phase(self, name, now=0, seconds=0):
        self.stage = name
        self.token = secrets.token_hex(8)
        self.until = now + seconds if seconds else 0

    def wait(self):
        self.phase("waiting")
        self.players = []
        self.queue = []
        self.round = self.extra = 0
        self.reason, self.winners, self.report = "", [], []
        for i, member in enumerate(self.members.values()):
            member.update(ready=False, seat=i)

    def add(self, uid, grade, client, now):
        require(self.stage == "waiting" and len(self.members) < 4, "房间已满或比赛已开始。")
        require(not self.rush or all(m["grade"] == grade for m in self.members.values()),
                "抢答需要同一年级，不同年级请创建轮流答房间。")
        self.members[uid] = dict(grade=grade, client=client, seen=now)
        self.host = self.host or uid
        self.wait()

    def change_host(self):
        self.host = next(iter(self.members), None)

    def close(self, reason):
        self.reason = reason
        self.phase("closed")

    def remove(self, uid, now):
        seat = self.members.pop(uid)["seat"]
        if uid == self.host:
            self.change_host()
        if self.stage == "waiting":
            self.wait()
        elif self.stage not in FINISHED:
            self.players[seat]["out"] = True
            if len(self.members) < 2 or self.local:
                self.close("有效玩家不足两人，本局结束，不判胜负。")
            else:
                self.playing = [i for i in self.playing if i != seat]
                self.queue = [i for i in self.queue if i != seat]
                if self.game == "town":
                    self.town.release(seat)
                if self.game == "grid":
                    self.flags = [None if i == seat else i for i in self.flags]
                if self.extra and len(self.playing) <= 1:
                    self.close("加赛选手离场，本局中止。")
                elif self.stage in flag_town.STAGES and seat == self.current:
                    self.town_continue(now)
                elif self.stage == "claim" and seat == self.current:
                    self.next_claim(now)
                elif self.stage in ("choose", "answer", "pass"):
                    self.continue_turn(now)

    def start(self, db, now):
        require(self.local or len(self.members) >= 2 and all(m["ready"] for m in self.members.values()),
                "至少两位玩家，等大家准备好再出发。")
        accounts = [(uid, m["grade"]) for uid, m in self.members.items()]
        for uid, grade in accounts:
            game_time.allow_next(db, uid)
        grades = [g for _, g in accounts] * (self.count or 1)
        self.permissions = questions.scope(db, accounts, self.config["subjects"])
        self.accounts = accounts
        self.deck = questions.deck(db, accounts, grades, self.config)
        self.players = [dict(name=NAMES[i], pos=0, hits=0, ticket=self.game in ("summit","storm"), block=0, out=False,
                             gems=0,
                             history=[]) for i in range(len(grades))]
        self.flags, self.line = [None] * 9, []
        self.hearts = 3
        if self.game == "town":
            self.town = flag_town.Town(self.players, self.config["theme"])
        if self.game == "treasure":
            self.chests = [0] + random.sample([1, 1, 2, 2, 2, 3, 3, 4], 8) + [4]
        self.playing = list(range(len(grades)))
        self.queue = []
        self.round, self.extra, self.winners, self.report, self.reason = 1, 0, [], [], ""
        self.phase("count", now, 3)
        for uid, grade in accounts:
            game_time.visit(db, uid, grade, APP)
            game_time.pulse(db, uid, self.members[uid]["client"], source=(grade, APP))

    def question(self, seat):
        index = self.limit + self.extra - 1 if self.extra else self.round - 1
        return self.deck[index][0 if self.rush else seat]

    def begin(self, now):
        shift = (self.first + self.round - 1 + self.extra) % len(self.playing)
        self.queue = self.playing[shift:] + self.playing[:shift]
        self.answers, self.trials = {}, {}
        self.strides = {}
        self.boost, self.buzz, self.confirmed, self.loaded = set(), set(), set(), set()
        if self.rush and not self.extra:
            if self.local:
                self.phase("read", now, 4)
            else:
                self.phase("sync", now, 10)
        elif self.extra and not self.local:
            self.phase("answer", now, self.config["pace"])
        else:
            self.handoff(now)

    def handoff(self, now):
        self.current = self.queue[0]
        if self.local and (self.rush or self.extra):
            self.phase("pass", now, 35)
        else:
            self.phase("choose", now, 35 if self.local else 7)

    @property
    def simultaneous(self):
        return not self.local and (self.rush or self.extra)

    def open_card(self, now):
        seconds = self.config["pace"]
        if self.rush and not self.extra:
            seconds = 15 if seconds == 35 else 10
        self.phase("answer", now, seconds)

    def continue_turn(self, now):
        if not self.queue:
            if self.game == "town" and not self.rush:
                self.town_continue(now)
            else:
                self.settle(now)
        elif not self.simultaneous and self.turn != self.queue[0]:
            self.handoff(now)

    @property
    def turn(self):
        if self.stage == "claim" or self.stage in flag_town.STAGES:
            return self.current
        return self.current if self.stage in ("answer", "choose", "pass") and not self.simultaneous else None

    def submit(self, seat, choice, now):
        self.answers[seat] = choice
        if self.game == "town" and not self.rush:
            self.settle(now)
            return
        self.queue.remove(seat)
        self.continue_turn(now)

    def settle(self, now):
        self.report = []
        opened = set()
        one = self.game == "town" and not self.rush
        for seat in ([self.current] if one else self.playing):
            player, q = self.players[seat], self.question(seat)
            chosen = self.answers.get(seat)
            answer = q["options"][chosen] if chosen is not None else ""
            ok = answer == q["answer"]
            before = player["pos"]
            if not self.extra:
                if ok:
                    player["hits"] += 1
                    if self.game == "summit":
                        steps = (1 + (seat in self.buzz)) if self.rush else (2 + (seat in self.boost))
                        player["pos"] = min(9, before + steps)
                    elif self.game == "treasure":
                        player["pos"] = min(9, before + self.strides[seat])
                        opened.add(player["pos"])
                elif seat in self.buzz:
                    player["block"] = self.round + 1
            row = dict(seat=seat, ok=ok, move=player["pos"]-before, ticket=seat in self.boost,
                       buzz=seat in self.buzz, text=q["text"], answer=q["answer"], why=q["why"],
                       subject=q["subject"], topic=q["topic"], choice=answer, extra=self.extra, round=self.round)
            if self.game == "treasure" and not self.extra:
                row["gems"] = self.chests[player["pos"]] + int(row["buzz"]) if ok else 0
                player["gems"] += row["gems"]
            if self.game == "town":
                row["income"] = self.town.reward(seat, row["buzz"]) if ok else 0
            self.report.append(row)
            player["history"].append(row)
        if one:
            self.phase("roll" if self.report[0]["ok"] else "miss", now, 25 if self.local else 20)
            return
        # Everyone reaching a chest in this round gets its full contents.
        for cell in opened:
            self.chests[cell] = 0
        if self.game == "storm":
            hits = sum(r["ok"] for r in self.report)
            bonus = any(r["ok"] and (r["ticket"] or r["buzz"]) for r in self.report)
            if hits * 2 < len(self.playing):
                self.hearts -= 1
                steps = 0
            else:
                steps = 1 + int(hits == len(self.playing)) + int(bonus)
            for row in self.report:
                p = self.players[row["seat"]]
                row["move"] = min(9 - p["pos"], steps)
                p["pos"] += row["move"]
        self.confirmed = set()
        self.phase("review", now, 45 if self.local else 10)

    def next_claim(self, now):
        if self.queue and None in self.flags:
            self.current = self.queue[0]
            self.phase("claim", now, 20 if self.local else 12)
        else:
            self.rank(now)

    def claim(self, cell, now):
        require(type(cell) is int and 1 <= cell <= 9 and self.flags[cell-1] is None, "请选择空白旗位。")
        seat = self.queue.pop(0)
        self.flags[cell-1] = seat
        self.players[seat]["pos"] = cell
        for line in LINES:
            if all(self.flags[i-1] == seat for i in line):
                self.line, self.winners = list(line), [seat]
                self.reason = "第 " + "、".join(map(str, line)) + " 号旗连成一线！"
                self.phase("done")
                return
        self.next_claim(now)

    def town_continue(self, now):
        self.town.reset_move()
        if self.queue:
            if self.rush:
                self.current = self.queue[0]
                self.phase("roll", now, 25 if self.local else 20)
            else:
                self.handoff(now)
        elif self.round < self.limit:
            self.round += 1
            self.begin(now)
        else:
            ranking = {i: (self.town.worth(i), self.players[i]["hits"]) for i in self.playing}
            best = max(ranking.values())
            if any(score[1] for score in ranking.values()):
                self.winners = [i for i, score in ranking.items() if score == best]
                self.reason = f"最高总资产 {best[0]} 币，同资产比答对数。"
            else:
                self.reason = "本局还没人答对，再试一次吧！"
            self.phase("done")

    def town_action(self, cmd, now, cell=None, card=None):
        require(card is None or cmd in ("roll", "buy", "build"), "此时不能使用该道具。")
        if self.stage == "roll" and cmd == "roll":
            self.phase("moving", now, self.town.roll(self.current, card, cell))
        elif self.stage == "land" and cmd in ("buy", "build", "market"):
            if cmd == "buy":
                self.town.buy(self.current, card)
            elif cmd == "market":
                self.town.market(self.current)
            else:
                self.town.build(self.current, cell, card)
            # Reject delayed duplicate purchases without extending the turn.
            self.token = secrets.token_hex(8)
        elif self.stage in ("land", "miss") and cmd == "finish":
            self.queue.pop(0)
            self.town_continue(now)
        else:
            raise Rule("本轮操作已经结束。")

    def advance(self, now):
        if not self.extra and self.game in ("grid","town"):
            shift = (self.first + self.round - 1) % len(self.playing)
            order = self.playing[shift:] + self.playing[:shift]
            right = {r["seat"] for r in self.report if r["ok"]}
            self.queue = sorted((i for i in order if i in right), key=lambda i: i not in self.buzz)
            if self.game == "town":
                self.town_continue(now)
            else:
                self.next_claim(now)
        else:
            self.rank(now)

    def rank(self, now):
        if self.game == "storm":
            if self.players[self.playing[0]]["pos"] == 9:
                self.reason = "登顶点亮信号灯，救援成功！"
                self.winners = list(self.playing)
            elif not self.hearts or self.round == self.limit:
                self.reason = "爱心用完了，下次再试！" if not self.hearts else "风暴到达山顶，没能及时点亮信号灯。"
            else:
                self.round += 1
                self.begin(now)
                return
            self.phase("done")
            return
        if self.extra:
            right = [r["seat"] for r in self.report if r["ok"] and r["seat"] in self.playing]
            self.playing = right or self.playing
        else:
            def score(i):
                p = self.players[i]
                if self.game == "grid":
                    return self.flags.count(i), 0
                return (p["gems"] if self.game == "treasure" else p["pos"]), p["hits"]
            best = max(map(score, self.playing))
            ended = None not in self.flags if self.game == "grid" else any(self.players[i]["pos"] == 9 for i in self.playing)
            if not ended and self.round < self.limit:
                self.round += 1
                self.begin(now)
                return
            if best[0] == 0:
                self.reason = "本局还没有人答对，金旗等你再来！"
                self.phase("done")
                return
            same = [i for i in self.playing if score(i)[0] == best[0]]
            self.playing = [i for i in same if score(i) == best]
            self.reason = ("同格比答对数，答对更多的人获胜。" if len(same) > 1 else
                           "本轮率先到达山顶！" if best[0] == 9 else "常规题结束，走得最远的人获胜。")
            if self.game == "grid":
                self.reason = f"无人连线，最多占领了 {best[0]} 面旗。"
            elif self.game == "treasure":
                self.reason = f"获得 {best[0]} 颗宝石！" + ("宝石相同时比答对数。" if len(same)>1 else "宝石最多的人获胜。")
        if len(self.playing) == 1 or self.extra == 2:
            self.winners = list(self.playing)
            if self.extra:
                self.reason = "两道加赛后仍然并列，共同举旗！" if len(self.winners) > 1 else "金旗挑战胜出！"
            self.phase("done")
        else:
            self.extra += 1
            self.begin(now)

    def tick(self, now):
        if self.stage == "sync" and self.loaded.issuperset(self.playing):
            self.phase("read", now, 3)
        if self.stage == "review" and all(m["seat"] in self.confirmed for m in self.members.values()):
            self.advance(now)
        if not self.until or now < self.until:
            return
        if self.stage == "count":
            self.begin(now)
        elif self.stage == "sync":
            self.close("有设备没有就绪，本局未判胜负。请检查连接后重开。")
        elif self.stage == "read":
            if all(self.players[i]["block"] == self.round for i in self.playing):
                self.after_buzz(now)
            else:
                self.phase("buzz", now, 4 if self.local else 2)
        elif self.stage == "buzz":
            self.after_buzz(now)
        elif self.stage == "choose":
            self.open_card(now)
        elif self.stage == "moving":
            self.town.land(self.current)
            self.phase("land", now, 35 if self.local else 22)
        elif self.stage in ("roll", "land", "miss"):
            self.town_action("roll" if self.stage == "roll" else "finish", now)
        elif self.stage == "claim":
            self.claim(random.choice([i for i,v in enumerate(self.flags,1) if v is None]), now)
        elif self.stage in ("answer", "pass"):
            if self.simultaneous:
                self.settle(now)
            else:
                self.submit(self.turn, None, now)
        elif self.stage == "review":
            self.advance(now)

    def after_buzz(self, now):
        if self.local:
            self.queue.sort(key=lambda i: i not in self.buzz)
            self.handoff(now)
        else:
            self.open_card(now)

    def action(self, uid, d, now):
        cmd = d["cmd"]
        seat = self.members[uid]["seat"]
        if self.stage in flag_town.STAGES:
            require(self.local or seat == self.current, "还没轮到你经营。")
            self.town_action(cmd, now, d.get("cell"), d.get("card"))
        elif cmd == "loaded" and self.stage == "sync":
            self.loaded.add(seat)
        elif cmd == "claim" and self.stage == "claim":
            require(self.local or seat == self.turn, "请等待轮到自己落旗。")
            self.claim(d.get("cell"), now)
        elif cmd == "buzz" and self.stage == "buzz":
            i = d.get("seat") if self.local else seat
            require(type(i) is int and i in self.playing and self.players[i]["block"] != self.round,
                    "本题只能跟答。")
            self.buzz.add(i)
            if self.local:
                self.after_buzz(now)
            else:
                self.until = min(self.until, now + .15)
        elif cmd == "skip" and self.local and self.stage == "buzz":
            self.after_buzz(now)
        elif cmd == "open" and self.stage in ("choose", "pass"):
            require(self.local or seat == self.turn, "还没轮到你。")
            if d.get("ticket"):
                p = self.players[self.turn]
                require(not self.extra and not self.rush and p["ticket"], "没有可用的飞索票。")
                p["ticket"] = False
                self.boost.add(self.turn)
            self.open_card(now)
        elif cmd == "answer" and self.stage == "answer":
            i = self.turn if self.local else seat
            choice = d.get("choice")
            require(type(choice) is int and 0 <= choice < 3, "请选择一个答案。")
            if not self.simultaneous and i != self.turn:
                self.trials.setdefault((self.turn, i), choice)
            elif i in self.queue:
                if self.game == "treasure" and not self.extra:
                    stride = d.get("stride", 1)
                    require(type(stride) is int and stride in (1,2), "请选择走一格或两格。")
                    self.strides[i] = stride
                self.submit(i, choice, now)
        elif cmd == "next" and self.stage == "review":
            self.confirmed.add(seat)
        else:
            raise Rule("本轮状态已经变化，请按当前提示操作。")

    def view(self, uid, now):
        me = self.members[uid]["seat"]
        data = dict(code="" if self.local else self.code, phase=self.stage, token=self.token,
                    config=self.config, me=me, host=self.host == uid, local=self.local,
                    round=self.round, extra=self.extra, limit=self.limit, reason=self.reason,
                    winners=self.winners, remaining=max(0, round((self.until-now)*1000)))
        if self.stage == "waiting":
            data["players"] = [dict(name=NAMES[m["seat"]], ready=m["ready"], host=k == self.host)
                               for k, m in self.members.items()]
            return data
        data["players"] = [{k: v for k, v in p.items() if k != "history"} for p in self.players]
        if self.game == "town" and self.players:
            data["town"] = self.town.view()
            if self.stage in flag_town.STAGES and (self.local or me == self.current):
                data["town"]["hand"] = list(self.town.hands[self.current])
            for i, p in enumerate(data["players"]):
                p["worth"] = self.town.worth(i)
        elif self.game == "grid":
            data.update(flags=list(self.flags), line=self.line)
        elif self.game == "treasure" and self.players:
            data["chests"] = list(self.chests)
        elif self.game == "storm":
            data["hearts"] = self.hearts
        if self.stage == "done":
            data["history"] = [p["history"] if self.local or i == me else []
                               for i, p in enumerate(self.players)]
        if self.stage in FINISHED or self.stage == "count":
            return data
        data.update(turn=self.turn, playing=self.playing, buzz=sorted(self.buzz),
                    boosted=sorted(self.boost), answered=sorted(self.answers),
                    loaded=me in self.loaded, confirmed=me in self.confirmed)
        if self.stage in ("review", "miss", "roll"):
            data["report"] = [dict(r, choice=r["choice"] if self.local or r["seat"] == me else None)
                              for r in self.report]
        elif self.stage in ("choose", "pass", "read", "buzz", "answer"):
            seat = self.turn if self.turn is not None else self.playing[0]
            q = self.question(seat)
            data.update(subject=q["subject"], topic=q["topic"])
            if self.stage in ("answer", "read", "buzz"):
                data.update(text=q["text"], options=q["options"])
                data["trial"] = (self.turn, me) in self.trials
        return data


def maintain(path, now):
    for key, r in list(ROOMS.items()):
        if key[0] != path:
            continue
        for uid, m in list(r.members.items()):
            if now - m["seen"] > (90 if r.local else 20):
                r.remove(uid, now)
        if not r.members or now - r.created > 3600:
            del ROOMS[key]


def command(db, uid, grade, d, allowed):
    cmd, client = d.get("cmd"), d.get("tab")
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入夺旗赛。")
    if cmd == "catalog":
        return dict(topics=questions.catalog(db, uid, grade), clock=game_time.status(db, uid), townBoard=flag_town.board(),
                    townMaps=flag_town.catalog(), townCards=flag_town.CARDS)
    path = db.execute("PRAGMA database_list").fetchone()[2]
    with LOCK:
        now = time.monotonic()
        maintain(path, now)
        code = d.get("code", "")
        require(isinstance(code, str) and len(code) <= 6, "请输入六位房间号。")
        current = next((r for (scope, _), r in ROOMS.items() if scope == path and uid in r.members), None)
        if cmd == "resume":
            if not current or current.members[uid]["client"] != client:
                return {}
            code = current.code
        if cmd in ("create", "join", "local"):
            game_time.allow_next(db, uid)
            require(allowed(), "请先完成今天的入园任务。")
            if current and current.stage in FINISHED:
                current.remove(uid, now)
                current = None
            if current:
                require(current.members[uid]["client"] == client, "该账号已在另一台设备参赛，请退出原房间或等待断线释放。")
                require(cmd != "join" or code == current.code, "请先退出当前房间。")
                code = current.code
            elif cmd == "join":
                r = ROOMS.get((path, code))
                require(r and not r.local, "找不到这个房间，请核对六位房间号。")
                questions.scope(db, [(uid, grade)], r.config["subjects"])
                r.add(uid, grade, client, now)
            else:
                require(len(ROOMS) < 256, "房间较多，请稍后重试。")
                count = d.get("count") if cmd == "local" else 0
                require(type(count) is int and (cmd == "create" or 2 <= count <= 4), "请选择 2–4 人。")
                code = str(100000 + secrets.randbelow(900000))
                while (path, code) in ROOMS:
                    code = str(100000 + secrets.randbelow(900000))
                r = Race(code, settings(d), count, now)
                questions.scope(db, [(uid, grade)], r.config["subjects"])
                r.add(uid, grade, client, now)
                if count:
                    r.start(db, now)
                ROOMS[path, code] = r
        elif current and current.local:
            code = current.code
        r = ROOMS.get((path, code))
        if not r:
            return dict(gone="房间已过期，请重新开局。")
        m = r.members.get(uid)
        if not m or m["client"] != client or m["grade"] != grade:
            return dict(gone="已离开比赛，请重新加入。")
        m["seen"] = now
        if cmd == "leave":
            r.remove(uid, now)
            game_time.pulse(db, uid, client, stop=True, source=(grade, APP))
            maintain(path, now)
            return {}
        if r.stage not in (*FINISHED, "waiting"):
            try:
                require(questions.scope(db, r.accounts, r.config["subjects"]) == r.permissions,
                        "学科范围有变化，请重新开局。")
            except Rule as error:
                r.close(str(error))
            if game_time.status(db, uid)["remainingSeconds"] == 0:
                r.remove(uid, now)
                game_time.pulse(db, uid, client, stop=True, source=(grade, APP))
                return dict(gone="今天的游戏时间已用完。")
            r.tick(now)
        if cmd not in ("local", "create", "join", "poll", "resume") and d.get("token") == r.token:
            if cmd == "ready" and r.stage == "waiting":
                game_time.allow_next(db, uid)
                require(allowed(), "请先完成今天的入园任务。")
                m["ready"] = d.get("ready") is True
            elif cmd == "start" and r.stage == "waiting":
                require(uid == r.host, "请等待房主开始。")
                r.start(db, now)
            elif cmd == "again" and r.stage == "done":
                require(uid == r.host and allowed(), "请等待房主再开一局。")
                r.first += 1
                if r.local:
                    r.start(db, now)
                else:
                    r.wait()
            elif r.stage not in FINISHED:
                r.action(uid, d, now)
                r.tick(now)
        idle = r.stage in (*FINISHED, "waiting")
        game_time.pulse(db, uid, client, stop=idle, source=(grade, APP))
        return dict(room=r.view(uid, now), clock=game_time.status(db, uid))
