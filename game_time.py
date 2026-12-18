"""Account-wide play time, measured by the LAN host in bounded presence intervals."""
import json
import time
from datetime import datetime, timedelta, timezone

from park_rules import require

ZONE = timezone(timedelta(hours=8))
LEASE = 16
SCHEMA = """
CREATE TABLE IF NOT EXISTS park_limits(
 owner TEXT PRIMARY KEY, minutes INTEGER NOT NULL CHECK(minutes BETWEEN 0 AND 240));
CREATE TABLE IF NOT EXISTS park_time_days(
 owner TEXT NOT NULL, day TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY(owner,day));
CREATE TABLE IF NOT EXISTS park_presence(
 owner TEXT PRIMARY KEY, client TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS park_clock_sources(
 owner TEXT NOT NULL, client TEXT NOT NULL, grade INTEGER NOT NULL, activity TEXT NOT NULL,
 touched INTEGER NOT NULL, PRIMARY KEY(owner,client));
CREATE TABLE IF NOT EXISTS park_visits(
 owner TEXT NOT NULL, grade INTEGER NOT NULL, app TEXT NOT NULL,
 stamp INTEGER NOT NULL, PRIMARY KEY(owner,grade,app));
CREATE TABLE IF NOT EXISTS park_finishes(
 owner TEXT NOT NULL, grade INTEGER NOT NULL, app TEXT NOT NULL, run TEXT NOT NULL,
 score INTEGER NOT NULL, PRIMARY KEY(owner,grade,app,run));
"""


def intervals(start, end):
    """Split a presence window at local midnight before aggregating it."""
    while start < end:
        local = datetime.fromtimestamp(start, ZONE)
        midnight = (local + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        stop = min(end, int(midnight.timestamp()))
        yield local.date().isoformat(), stop - start
        start = stop


def _presence(db, owner):
    return db.execute("SELECT client,since,until FROM park_presence WHERE owner=?", (owner,)).fetchone()


def status(db, owner, now=None):
    now = int(time.time() if now is None else now)
    day = datetime.fromtimestamp(now, ZONE).date().isoformat()
    row = db.execute("SELECT minutes FROM park_limits WHERE owner=?", (owner,)).fetchone()
    limit = row[0] if row else None
    row = db.execute("SELECT seconds FROM park_time_days WHERE owner=? AND day=?", (owner, day)).fetchone()
    used = row[0] if row else 0
    presence = _presence(db, owner)
    if presence:
        used += sum(seconds for date, seconds in intervals(presence[1], min(now, presence[2])) if date == day)
    return dict(day=day, usedSeconds=used, limitMinutes=limit,
                remainingSeconds=max(0, limit*60-used) if limit is not None else None)


def clock_source(db, owner, client):
    row = db.execute("SELECT grade,activity FROM park_clock_sources WHERE owner=? AND client=?", (owner, client)).fetchone()
    return tuple(row) if row else None


def register_source(db, owner, client, source, now):
    """Associate a tab with an accepted activity, without starting its timer."""
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏乐园。")
    db.execute("INSERT OR REPLACE INTO park_clock_sources VALUES(?,?,?,?,?)",
               (owner, client, *source, now))
    db.execute("DELETE FROM park_clock_sources WHERE owner=? AND touched<?", (owner, now - 86400))


def heartbeat(db, owner, grade, client, activity, stop):
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏乐园。")
    require(activity is None or (isinstance(activity, str) and 1 <= len(activity) <= 80), "请重新进入游戏乐园。")
    if stop:
        pulse(db, owner, client, stop=True, source=(grade, activity) if activity else None)
        return

    # Older clients sent only a tab identifier. Their last host-accepted game
    # action distinguishes a flight or a construction site from a paused room.
    if activity is None:
        known = clock_source(db, owner, client)
        if known and known[0] == grade:
            activity = known[1]
    if activity in ("skyline-district", "skyline-tower", "chase", "metro", "extreme-skiing"):
        # A late pulse from the previous mode must not take over this tab's current clock.
        if clock_source(db, owner, client) != (grade, activity):
            return
    elif activity not in ("flight", "skyline"):
        room = db.execute("""SELECT m.game,json_extract(g.state,'$.phase'),
                       json_extract(g.state,'$.expedition.field.planning')
                       FROM game_members m JOIN games g ON g.id=m.game
                       WHERE m.owner=? AND m.grade=?""", (owner,grade)).fetchone()
        if activity not in (None, "park") and (not room or room[0] != activity or room[1] != "play"):
            return
        if room and room[1] == "play":
            if room[2]:
                return
            activity = room[0]
    pulse(db, owner, client, source=(grade, activity or "park"))


def pulse(db, owner, client, stop=False, *, source=None, stop_room=False):
    now = int(time.time())
    require(isinstance(client, str) and 1 <= len(client) <= 80, "请重新进入游戏乐园。")
    previous = _presence(db, owner)
    active_source = clock_source(db, owner, previous[0]) if previous else None
    if stop:
        if not previous:
            return
        # A room-wide tactical pause stops its lease even when issued from a
        # second device. Leaving a tab must still stop only that tab's clock.
        if source and active_source and active_source != source:
            return
        if previous[0] != client and not (stop_room and source == active_source):
            return
    elif previous and previous[0] == client and active_source == source and now <= previous[2] - LEASE//2:
        return
    elif source:
        register_source(db, owner, client, source, now)
    if previous:
        for day, seconds in intervals(previous[1], min(now, previous[2])):
            db.execute("""INSERT INTO park_time_days VALUES(?,?,?) ON CONFLICT(owner,day)
                          DO UPDATE SET seconds=seconds+excluded.seconds""", (owner, day, seconds))
    if stop:
        db.execute("DELETE FROM park_presence WHERE owner=?", (owner,))
    else:
        db.execute("INSERT OR REPLACE INTO park_presence VALUES(?,?,?,?)", (owner, client, now, now+LEASE))


def allow_next(db, owner):
    clock = status(db, owner)
    require(clock["limitMinutes"] != 0, "家长已暂停游戏，已保存的进度可以在恢复后继续。")
    require(clock["remainingSeconds"] != 0, "今天的游戏时间已用完，进度会保留，明天可以继续。")


def visit(db, owner, grade, app):
    db.execute("INSERT OR REPLACE INTO park_visits VALUES(?,?,?,?)", (owner, grade, app, int(time.time())))


def finish(db, game):
    kind = game["kind"]
    if kind == "maze" and game.get("mazeMode", "classic") == "classic" and game["held"] and game["pos"] == 48 and "steps" in game:
        winner, app, score = game["players"][0], "maze", game["steps"]
    elif kind in ("ai", "friend", "challenge", "lesson") and len(game["players"]) == 2:
        first, second = game["players"]
        if first["hp"] == second["hp"] or (min(first["hp"], second["hp"]) > 0 and
                len(game["history"]) < game.get("rules", {}).get("maxRounds", 6)):
            return
        winner = max(game["players"], key=lambda p: p["hp"])
        app, score = "duel", len(game["history"])
    else:
        return
    if winner["owner"]:
        db.execute("INSERT OR IGNORE INTO park_finishes VALUES(?,?,?,?,?)",
                   (winner["owner"], winner["grade"], app, game["id"], score))


def hub(db, owner, grade):
    args = (owner, grade)
    recent = dict(db.execute("SELECT app,stamp FROM park_visits WHERE owner=? AND grade=?", args))
    best = dict(db.execute("""SELECT app,min(score) FROM park_finishes
                              WHERE owner=? AND grade=? GROUP BY app""", args))
    flight = db.execute("SELECT max(score) FROM flight_records WHERE owner=?",(owner,)).fetchone()
    sky = db.execute("""SELECT json_extract(c.state,'$.peak'), json_extract(c.state,'$.badges'), p.population,
                               CASE WHEN p.population IS NULL THEN json_extract(c.state,'$.plots') END,
                               json_extract(c.state,'$.towerPeak'),
                               CASE WHEN json_extract(c.state,'$.towerPeak') IS NULL THEN c.state END
                        FROM skyline_cities c LEFT JOIN skyline_population p USING(owner,grade)
                        WHERE c.owner=? AND c.grade=?""", args).fetchone()
    population = sky[2] if sky else None
    tower_height = sky[4] if sky else None
    if sky and tower_height is None:
        from skyline import tower_peak
        tower_height = tower_peak(json.loads(sky[5]))
    if sky and population is None and sky[3]:
        # A returning family can see its original district before anyone opens the city ranking.
        from skyline import district_windows
        from skyline_district import population as count_residents
        population = count_residents(*(district_windows(plot["floors"]) for plot in json.loads(sky[3])))
    return dict(recent=recent, best=best, flight=flight[0] if flight else None,
                height=sky[0] if sky else None, badges=len(json.loads(sky[1] or "{}")) if sky else 0,
                population=population, towerHeight=tower_height)


def read(db, owner):
    now = int(time.time())
    result = status(db, owner, now)
    days = dict(db.execute("SELECT day,seconds FROM park_time_days WHERE owner=? ORDER BY day DESC LIMIT 31", (owner,)))
    presence = _presence(db, owner)
    if presence:
        for day, seconds in intervals(presence[1], min(now, presence[2])):
            days[day] = days.get(day, 0) + seconds
    days[result["day"]] = result["usedSeconds"]
    result["days"] = days
    return result


def configure(db, actor, data):
    owner, minutes = data.get("id"), data.get("minutes")
    if not isinstance(owner, str) or "minutes" not in data or (minutes is not None and
            (type(minutes) is not int or not 0 <= minutes <= 240)):
        return 400, {"error": "请选择学生，并输入 0 到 240 之间的整分钟数。"}
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM administrators WHERE owner=?", (actor,)).fetchone():
            return 403, {}
        if not db.execute("SELECT 1 FROM users WHERE id=? AND id NOT IN (SELECT owner FROM administrators)", (owner,)).fetchone():
            return 404, {"error": "找不到这个练习账号。"}
        if minutes is None:
            db.execute("DELETE FROM park_limits WHERE owner=?", (owner,))
        else:
            db.execute("INSERT OR REPLACE INTO park_limits VALUES(?,?)", (owner, minutes))
        from admin_console import audit
        audit(db, actor, "每日游戏时长", owner, "不限时" if minutes is None else f"{minutes} 分钟")
        return 200, read(db, owner)
