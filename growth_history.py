"""Recover the identifiable components of one legacy grade wallet, without changing history."""
from datetime import date, datetime, timezone, timedelta
import base64
from heapq import nlargest
import json
import re

from reward_wallet import account_snapshot, growth_rules, practice_awards, practice_days, snapshot
import growth_math

BEIJING = timezone(timedelta(hours=8))
KINDS = {"practice", "family", "achievement", "exchange", "game", "collection", "homework", "oral"}


def parent_summary(db,owner,day):
    current = date.fromisoformat(day)
    wish = db.execute("""SELECT w.grade,r.cost FROM growth_wishes w JOIN family_rewards r ON r.id=w.reward
        WHERE w.owner=? AND w.status='active' AND r.archived=0 AND r.currency='points'""",(owner,)).fetchone()
    periods = [dict(start=(current-timedelta(days=d)).isoformat(),
                    end=(current-timedelta(days=d-27)).isoformat(),income=0,spent=0) for d in (56,28)]
    undated = 0
    wallet = account_snapshot(db,owner)
    for r in account_entries(db,owner,wallet=wallet):
        if not r["points"] and not r["earnedPoints"]:
            continue
        if not r["day"]:
            undated += 1
            continue
        for w in periods:
            if w["start"]<=r["day"]<=w["end"]:
                w["income"] += r["earnedPoints"]
                w["spent"] += r["earnedPoints"]-r["points"]
    balance = wallet["points"]
    pending,late = db.execute("""SELECT count(CASE WHEN c.approvedOn IS NULL AND c.day<=? THEN 1 END),
        count(CASE WHEN c.approvedOn IS NOT NULL AND c.dueDay<? THEN 1 END) FROM family_redemptions c
        WHERE c.buyer=? AND c.status='pending'""",
        ((current-timedelta(days=7)).isoformat(),day,owner)).fetchone()
    saving = bool(wish and not undated and balance>3*wish[1]
                  and all(w["income"]>0 and 2*w["spent"]<w["income"] for w in periods))
    return dict(scope="account",periods=periods,unknownDates=undated,pending=pending,overdue=late,
                checkRewards=saving,balance=balance)


def event_day(stamp):
    # Legacy imports can have a zero or an opaque ordering stamp.
    if re.fullmatch(r"[12]\d{18}", stamp):
        return datetime.fromtimestamp(int(stamp) // 1_000_000_000, BEIJING).date().isoformat()
    try:
        stamp_time = datetime.fromisoformat(stamp.split("Z:", 1)[0]+"Z" if "Z:" in stamp else stamp)
        if stamp_time.tzinfo is None:
            return ""
        return stamp_time.astimezone(BEIJING).date().isoformat()
    except ValueError:
        return ""


def line(key, day, kind, label, points=0, stars=0, xp=0, earned=0):
    return dict(key=key, day=day or "", kind=kind, label=label, points=points, stars=stars,
                xp=xp, earnedPoints=earned)


# These sources store the exact display day and award. They can use the page
# cursor in SQL without losing prerequisites for historical practice rewards.
DIRECT_SOURCES = {
    "family": ("family_ledger", "title,reason,points,xp,coalesce(earned_delta,xp),stars,redemption", ""),
    "homework": ("homework_checkins", "coalesce(effective_stars,stars)", "作业打卡"),
    "oral": ("oral_lessons", "stars", "英语口语"),
}


def direct_entries(db,owner,grade,kind,*,paged=False,after=None):
    table,fields,label = DIRECT_SOURCES[kind]
    # A numeric ID is ordered as part of a text key by existing cursors.
    # Legacy oral lessons may also have no recorded date.
    sort_key = f"coalesce(day,''),'{kind}:'||id"
    sql = f"SELECT grade,{sort_key},{fields} FROM {table} WHERE owner=?"
    params = [owner]
    if grade is None:
        sql += " AND grade BETWEEN 1 AND 8"
    else:
        sql += " AND grade=?"
        params.append(grade)
    if kind != "family":
        sql += f" AND {fields}<>0"
    if after is not None:
        sql += f" AND ({sort_key}) < (?,?)"
        params.extend(after)
    if paged:
        sql += " ORDER BY 2 DESC,3 DESC LIMIT 26"
    for level,day,key,*values in db.execute(sql,params):
        if kind=="family":
            title,reason,pts,xp,earned,stars,order = values
            row = dict(line(key,day,kind,title+" · "+reason,points=pts,xp=xp,earned=earned,stars=stars),shopOrder=order)
        else:
            row = line(key,day,kind,label,stars=values[0])
        if grade is None:
            row["sourceGrade"] = level
        yield row


def entries(db, owner, grade, *, scope="", redeemed=None):
    if scope in DIRECT_SOURCES:
        yield from direct_entries(db,owner,grade,scope)
        return
    if scope in ("game","collection"):
        yield from game_entries(db,owner,grade,scope)
        return
    if scope=="exchange" and redeemed is not None:
        yield from exchange_entries(db,owner,grade,redeemed)
        return

    records = list(growth_math.attempts(db,owner,grade))
    facts = dict(originals=0, basic=0, practiceStars=0, points=0, days=practice_days(records))
    net_points = 0
    for a, first, metric, points, stars in practice_awards(records, grade):
        facts[metric] += first
        facts["practiceStars"] += stars
        facts["points"] += points
        net_points += points
        if scope and scope!="practice":
            continue
        label = "原题" if metric == "originals" else "基础题"
        if a.get("growthPolicy") == "B":
            if not (points or stars):
                continue
            label += "首对 · B"
        yield line(a["_name"],a.get("growthDay",a["day"]),"practice",label+" · "+a["id"],points=points,stars=stars,earned=points)

    if scope=="practice":
        return
    for row in direct_entries(db,owner,grade,"family"):
        net_points += row["points"]
        facts["points"] += row["earnedPoints"]
        if not scope:
            yield row
    if not scope or scope=="achievement":
        for category, rules in growth_rules().items():
            for title, metric, threshold in rules:
                if facts[metric] >= threshold:
                    yield line(category+":"+title,"","achievement",category+" · "+title,stars=5)
    if scope=="achievement":
        return
    yield from exchange_entries(db,owner,grade,max(0,net_points)//5)
    if scope=="exchange":
        return
    yield from game_entries(db,owner,grade)
    for kind in ("homework","oral"):
        yield from direct_entries(db,owner,grade,kind)


def exchange_entries(db,owner,grade,maximum):
    prefix = f"exchange:{grade}:"
    exchanges = [(int(name[len(prefix):]), event_day(stamp)) for name,stamp in db.execute(
        "SELECT name,stamp FROM progress WHERE owner=? AND name LIKE ?",(owner,prefix+"%"))]
    signed = db.execute("SELECT paid,inherited_high,inherited_paid FROM account_exchanges WHERE owner=? AND grade=?",
                        (owner,grade)).fetchone()
    effective = signed[0] if signed else min(max((slot for slot,_ in exchanges), default=0), maximum)
    # Imports may retain only the highest slot. Such gaps have no transaction dates.
    if signed:
        slots = [(slot,day) for slot,day in exchanges if 0<slot<=signed[2] or slot>signed[1]]
    else:
        slots = [(slot,day) for slot,day in exchanges if 0<slot<=effective]
    for slot, day in slots:
        yield line(prefix+str(slot),day,"exchange","积分换星",points=-5,stars=1)
    missing = effective-len(slots)
    if missing:
        yield line(prefix+"opening","","exchange","历史换星汇总",points=-5*missing,stars=missing)


def game_entries(db,owner,grade,scope=""):
    for kind, prefix, title, sign in (
            ("game","gamecost","游戏门票",-1),("game","flightrevive","纸翼复活",-1),
            ("game","flightstar","纸翼拾星",1),("collection","draw","角色收藏",-1),
            ("collection","drawbatch","批次星费差额",-1)):
        if scope and scope!=kind:
            continue
        for name, stamp, value in db.execute("SELECT name,stamp,value FROM progress WHERE owner=? AND name LIKE ?",
                                             (owner,f"{prefix}:{grade}:%")):
            day = name.split(":")[2] if prefix == "flightstar" else event_day(stamp)
            if prefix == "draw":
                amount = 10
            elif prefix == "drawbatch":
                amount = json.loads(value).get("extra",0)
            else:
                amount = int(value)
            if amount:
                yield line(name,day,kind,title,points=-amount if prefix == "gamecost" else 0,
                           stars=0 if prefix == "gamecost" else sign*amount)


def account_entries(db,owner,*,wallet=None,scope=""):
    if scope!="achievement":
        for g in range(1,9):
            redeemed = wallet["redeemedByGrade"][g] if scope=="exchange" and wallet else None
            for r in entries(db,owner,g,scope=scope,redeemed=redeemed):
                if r["kind"]!="achievement":
                    yield {**r,"sourceGrade":g}
    if scope and scope!="achievement":
        return
    if wallet is None:
        wallet = account_snapshot(db,owner)
    for category,rules in growth_rules().items():
        for title,_,_ in rules:
            copies = wallet["bonusCounts"][title]
            if copies:
                yield dict(key=category+":"+title,day="",kind="achievement",label=category+" · "+title,
                           points=0,xp=0,earnedPoints=0,stars=5*copies,sourceGrade=None)


def history(db, owner, grade, params):
    scope = params.get("kind","")
    if scope and scope not in KINDS:
        raise ValueError("请选择有效来源。")
    after = None
    if params.get("cursor"):
        try:
            raw = params["cursor"]
            if len(raw)>2400:
                raise ValueError
            g,k,day,key = json.loads(base64.urlsafe_b64decode(raw).decode())
            if (g,k)!=(grade,scope) or not isinstance(day,str) or not isinstance(key,str):
                raise ValueError
            after = (day,key)
        except (TypeError, ValueError, UnicodeError):
            raise ValueError("请刷新账本分页。") from None
    wallet = account_snapshot(db,owner) if grade is None else snapshot(db,owner,grade)
    if scope in DIRECT_SOURCES:
        source = direct_entries(db,owner,grade,scope,paged=True,after=after)
    elif grade is None:
        source = account_entries(db,owner,scope=scope,wallet=wallet)
    else:
        source = entries(db,owner,grade,scope=scope,redeemed=max(0,wallet["redeemed"]))
    items = (row for row in source if after is None or (row["day"],row["key"]) < after)
    page = nlargest(26,items,key=lambda row:(row["day"],row["key"]))
    cursor = None
    if len(page)>25:
        page.pop()
        last = page[-1]
        cursor = base64.urlsafe_b64encode(json.dumps([grade,scope,last["day"],last["key"]]).encode()).decode()
    return dict(items=page, cursor=cursor, wallet=wallet)
