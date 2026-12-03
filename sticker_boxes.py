"""Family preview sticker boxes. The batch receipt and numbered collection slots settle together."""
from datetime import datetime, timedelta, timezone
from contextlib import nullcontext
from functools import lru_cache
import hashlib
import json
import re
import secrets

import games
from admin_console import audit
from reward_wallet import grade_wallet, reward_assets

TIERS = ("N", "R", "SR", "SSR", "UR")
BOXES = {
    "basic": ("初级 · 林间", 10, (45, 34, 15, 5, 1)),
    "middle": ("中级 · 山径", 20, (25, 33, 30, 10, 2)),
    "advanced": ("高级 · 云巅", 30, (10, 27, 45, 15, 3)),
}
VERSION = "family-boxes-v1"
ZONE = timezone(timedelta(hours=8))
SCHEMA = """
CREATE TABLE IF NOT EXISTS sticker_box_controls(
 owner TEXT PRIMARY KEY REFERENCES users(id), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 ten INTEGER NOT NULL CHECK(ten IN (0,1)), weekly INTEGER NOT NULL CHECK(weekly>=0),
 version INTEGER NOT NULL CHECK(version>0));
CREATE TABLE IF NOT EXISTS sticker_box_batches(
 owner TEXT NOT NULL REFERENCES users(id), request TEXT NOT NULL, grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 8),
 slot INTEGER NOT NULL CHECK(slot>0), week TEXT NOT NULL, count INTEGER NOT NULL CHECK(count IN (1,10)),
 fingerprint TEXT NOT NULL, PRIMARY KEY(owner, request), UNIQUE(owner,grade,slot));
CREATE INDEX IF NOT EXISTS sticker_box_week ON sticker_box_batches(owner,week);
"""


def initialize(db):
    catalog()
    db.executescript(SCHEMA)


@lru_cache(maxsize=1)
def catalog():
    cards = reward_assets()[1]
    pools = {tier: sorted(c["id"] for c in cards if c["tier"] == tier) for tier in TIERS}
    previous = (0, 0, 0)
    for _, _, weights in BOXES.values():
        tails = tuple(sum(weights[i:]) for i in (2, 3, 4))
        if (sum(weights) != 100 or len(weights) != len(TIERS) or
                any(type(w) is not int or w < 0 or (w and not pools[t]) for t, w in zip(TIERS, weights)) or
                not all(a < b for a, b in zip(previous, tails))):
            raise ValueError("角色盲盒概率或图鉴配置有误。")
        previous = tails
    encoded = json.dumps(pools, sort_keys=True, separators=(",", ":")).encode()
    return pools, hashlib.sha256(encoded).hexdigest()[:16]


def week_start():
    today = datetime.now(ZONE).date()
    return (today - timedelta(days=today.weekday())).isoformat()


def controls(db, owner):
    row = db.execute("SELECT enabled,ten,weekly,version FROM sticker_box_controls WHERE owner=?", (owner,)).fetchone()
    enabled, ten, weekly, version = row or (1, 1, 10, 0)
    week = week_start()
    used, = db.execute("SELECT COALESCE(SUM(count),0) FROM sticker_box_batches WHERE owner=? AND week=?",
                       (owner, week)).fetchone()
    return dict(enabled=bool(enabled), tenEnabled=bool(ten), weeklyLimit=weekly, version=version,
                week=week, weekUsed=used, remaining=max(0, weekly-used))


def star_balance(db, owner, grade):
    earned = grade_wallet(db, owner, grade)
    return earned["stars"] - earned["revivalSpent"] - games.sticker_spent(db, owner, grade)


def info(db, owner, grade):
    with (nullcontext() if db.in_transaction else db):
        if not db.in_transaction:
            db.execute("BEGIN")
        rows = db.execute("SELECT value FROM progress WHERE owner=? AND name LIKE ?",
                          (owner, f"draw:{grade}:%")).fetchall()
        pools, version = catalog()
        owned = {json.loads(v) for v, in rows}
        return dict(ruleVersion=VERSION, catalogVersion=version, grade=grade, balance=star_balance(db, owner, grade),
                    nextSlot=len(rows)+1, controls=controls(db, owner), tiers=TIERS,
                    pools={t:dict(size=len(ids), missing=sum(i not in owned for i in ids)) for t, ids in pools.items()},
                    boxes={k:dict(name=n, price=p, weights=w) for k, (n, p, w) in BOXES.items()})


def admin_access(db, actor, owner):
    if not db.execute("SELECT 1 FROM administrators WHERE owner=?", (actor,)).fetchone():
        return 403, {"error":"请使用家长账号。"}
    if not isinstance(owner, str) or not db.execute(
            "SELECT 1 FROM users WHERE id=? AND NOT EXISTS(SELECT 1 FROM administrators WHERE owner=users.id)",
            (owner,)).fetchone():
        return 404, {"error":"找不到这个学生账号。"}


def admin_read(db, actor, owner):
    return admin_access(db, actor, owner) or (200, controls(db, owner))


def configure(db, actor, data):
    owner, enabled, ten = data.get("id"), data.get("enabled"), data.get("tenEnabled")
    weekly, version = data.get("weeklyLimit"), data.get("version")
    with db:
        db.execute("BEGIN IMMEDIATE")
        denied = admin_access(db, actor, owner)
        if denied:
            return denied
        if (type(enabled) is not bool or type(ten) is not bool or type(weekly) is not int or
                not 0 <= weekly <= 2**31-1 or type(version) is not int):
            return 400, {"error":"请输入有效的每周张数和设置。"}
        if controls(db, owner)["version"] != version:
            return 409, {"error":"另一台设备已调整设置，请刷新后再保存。"}
        db.execute("""INSERT INTO sticker_box_controls VALUES(?,?,?,?,?)
                      ON CONFLICT(owner) DO UPDATE SET enabled=excluded.enabled,ten=excluded.ten,
                      weekly=excluded.weekly,version=excluded.version""", (owner, enabled, ten, weekly, version+1))
        audit(db, actor, "角色盲盒设置", owner, f"开启={enabled}，十连={ten}，每周 {weekly} 张")
        return 200, controls(db, owner)


def choose_cards(weights, pools, owned, count):
    chosen = []
    for _ in range(count):
        roll = secrets.randbelow(100)
        for tier, weight in zip(TIERS, weights):
            if roll < weight:
                pool = pools[tier]
                candidates = [card for card in pool if card not in owned] or pool
                card = candidates[secrets.randbelow(len(candidates))]
                chosen.append(card)
                owned.add(card)
                break
            roll -= weight
    return chosen


def draw(db, account, data):
    owner, _, admin, _ = account
    if admin or data.get("owner") != owner:
        return 403, {"error":"请使用学生本人账号。"}
    # A legacy client may retry an already committed self-selection or old box.
    # Its receipt is immutable. Never translate a fresh legacy request into a draw.
    if "requestId" not in data and set(data) <= {"owner","grade","slot","box","count","choice"}:
        g, s = data.get("grade"), data.get("slot")
        if type(g) is int and 1<=g<=8 and type(s) is int and 1<=s<=2**31-1:
            row = db.execute("SELECT value FROM progress WHERE owner=? AND name=?",
                             (owner,f"drawbatch:{g}:{s}")).fetchone()
            if row:
                old = json.loads(row[0])
                if ("requestId" not in old and (old["box"],len(old["cards"]),old.get("choice")) ==
                        (data.get("box","basic"),data.get("count",1),data.get("choice"))):
                    return 200,old
                return 409, {"error":"这个位置已有另一张收据，请查看收藏记录。"}
    fields = {"owner","grade","slot","count","box","requestId","ruleVersion","catalogVersion"}
    if set(data) != fields:
        return 400, {"error":"请刷新收藏馆，选择盒型和抽数后再确认。"}
    grade, slot, count = data["grade"], data["slot"], data["count"]
    box, request = data["box"], data["requestId"]
    if (type(grade) is not int or not 1 <= grade <= 8 or type(slot) is not int or not 1 <= slot <= 2**31-10 or
            type(count) is not int or count not in (1, 10) or not isinstance(box,str) or box not in BOXES or
            not isinstance(request,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", request) or
            any(not isinstance(data[k], str) or len(data[k]) > 80 for k in ("ruleVersion","catalogVersion"))):
        return 400, {"error":"盲盒请求格式有误，请刷新收藏馆。"}
    fingerprint = json.dumps([grade,slot,count,box,data["ruleVersion"],data["catalogVersion"]])
    batch_key = f"drawbatch:{grade}:{slot}"
    with db:
        db.execute("BEGIN IMMEDIATE")
        prior = db.execute("SELECT fingerprint FROM sticker_box_batches WHERE owner=? AND request=?",
                           (owner, request)).fetchone()
        if prior:
            if prior[0] != fingerprint:
                return 409, {"error":"请求号已在其他批次使用。"}
            saved = db.execute("SELECT value FROM progress WHERE owner=? AND name=?", (owner,batch_key)).fetchone()
            if not saved:
                return 409, {"error":"原批次收据待核对，请联系家长。"}
            return 200, json.loads(saved[0])
        current = db.execute("SELECT grade FROM users WHERE id=?", (owner,)).fetchone()
        if not current or grade != current[0]:
            return 409, {"error":"账号年级已变更，请刷新收藏馆。"}
        pools, version = catalog()
        if (data["catalogVersion"], data["ruleVersion"]) != (version, VERSION):
            return 409, {"error":"价格、概率或角色目录已更新，请重新确认。"}
        limits = controls(db, owner)
        if not limits["enabled"] or (count == 10 and not limits["tenEnabled"]):
            return 403, {"error":"家长已关闭本次抽取方式。"}
        if count > limits["remaining"]:
            return 409, {"error":f"本周还可获得 {limits['remaining']} 张，本批未扣星。"}
        records = db.execute("SELECT name,value FROM progress WHERE owner=? AND name LIKE ?",
                             (owner,f"draw:{grade}:%")).fetchall()
        names = {name for name, _ in records}
        if (slot != len(names)+1 or any(f"draw:{grade}:{i}" not in names for i in range(1,len(names)+1)) or
                db.execute("SELECT 1 FROM progress WHERE owner=? AND name=?", (owner,batch_key)).fetchone()):
            return 409, {"error":"收藏位置已变化，请刷新并核对收据。"}
        _, price, weights = BOXES[box]
        cost = price*count
        balance = star_balance(db, owner, grade)
        if balance < cost:
            return 422, {"error":f"本年级还差 {cost - balance} 星。"}
        cards = choose_cards(weights, pools, {json.loads(v) for _,v in records}, count)
        stamp = datetime.now(ZONE).isoformat()
        result = dict(box=box, cards=cards, card=cards[0], choice=None, extra=cost-10*count, cost=cost,
                      ruleVersion=VERSION, catalogVersion=version, requestId=request, eventId=secrets.token_hex(16),
                      grade=grade, slot=slot, balance=balance-cost, week=limits["week"], remaining=limits["remaining"]-count)
        db.execute("INSERT INTO sticker_box_batches VALUES(?,?,?,?,?,?,?)",
                   (owner,request,grade,slot,limits["week"],count,fingerprint))
        db.executemany("INSERT INTO progress VALUES(?,?,?,?)",
                       [(owner,f"draw:{grade}:{slot+i}",stamp,json.dumps(card)) for i,card in enumerate(cards)])
        db.execute("INSERT INTO progress VALUES(?,?,?,?)", (owner,batch_key,stamp,json.dumps(result)))
    return 200, result
