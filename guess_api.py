"""Family draw-and-guess. Only game-time leases and last visits go to disk."""
import os
import threading

import games
import game_time
from park_rules import Rule, require

APP = "draw_guess"
INIT = threading.Lock()


def enabled():
    return os.environ.get("MATHATLAS_GUESS") == "1"


def rooms(server):
    # A single FamilyServer handles concurrent students in separate threads.
    with INIT:
        if not hasattr(server, "guess_rooms"):
            from guess_rooms import Rooms
            server.guess_rooms = Rooms()
        return server.guess_rooms


def nickname(owner):
    # Do not broadcast logins, database ids or profile pictures to other seats.
    adjectives = ("金色", "薄荷", "开心", "星光", "机灵", "蓝莓", "勇敢", "云朵")
    animals = ("海獭", "树懒", "松鼠", "海豹", "河马", "袋鼠", "企鹅", "浣熊")
    a, b = divmod(hash(owner), len(animals))
    return adjectives[a % len(adjectives)] + animals[b]


def command(server, db, account, data):
    if not enabled():
        return 404, {"error": "这里还没有开放你画我猜。"}
    owner, _, admin, grade = account
    if admin or data.get("owner") != owner or data.get("grade") != grade:
        return 403, {"error": "账号或年级已切换，请刷新页面。"}
    action, client = data.get("action"), data.get("client")
    if not isinstance(action, str) or not isinstance(client, str) or not 1 <= len(client) <= 80:
        return 400, {"error": "请重新进入你画我猜。"}
    source = (grade, APP)
    if action == "stop":
        with db:
            game_time.pulse(db, owner, client, stop=True, source=source)
        return 200, {}
    engine = rooms(server)
    # Standalone park installations need neither the studio modules nor its tables.
    # If the studio is enabled, never bypass a missing or broken parental policy.
    studio, policy = "", {}
    if os.environ.get("MATHATLAS_MAGIC"):
        import magic_api
        import magic_policy
        studio = magic_api.mode()
        if studio:
            policy = magic_policy.settings(db, owner)
    try:
        if action != "leave":
            game_time.allow_next(db, owner)
            require(studio != "archive" and policy.get("drawing", True),
                    "家长已暂停绘画，请稍后再来。")
            # No admission fee. Read only the park entry conditions on each poll.
            allowed, _ = games.eligibility(db, owner, grade, lambda *_: {"points": 0})
            require(allowed, "先完成今天的入园任务，再来和朋友一起画画吧。")
    except Rule as error:
        engine.disconnect(owner)
        with db:
            game_time.pulse(db, owner, client, stop=True, source=source)
        return 403, {"error": str(error)}
    available = bool(os.environ.get("MATHATLAS_GUESS_VISION") == "1" and
                     studio == "1" and policy.get("vision"))
    try:
        result = engine.act(owner, nickname(owner), data, vision=available and data.get("vision") is True)
    except ValueError as error:
        return 422, {"error": str(error)}
    playing = result.get("phase") in ("play", "reveal")
    with db:
        game_time.pulse(db, owner, client, stop=not playing, source=source)
        if action in ("create", "join", "start"):
            game_time.visit(db, owner, grade, APP)
    if data.get("words") is True:
        from guess_bots import WORDS
        result["words"] = list(WORDS)
    result["visionAvailable"] = available
    result["clock"] = game_time.status(db, owner)
    return 200, result
