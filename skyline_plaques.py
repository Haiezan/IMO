"""Permanent names and rooftop visitors for completed district buildings."""
import json
import math
import secrets
import time
import unicodedata

import model_usage
import skyline_names
from park_rules import require


SCHEMA = """
CREATE TABLE IF NOT EXISTS skyline_plaques (
    owner TEXT NOT NULL, grade INTEGER NOT NULL, address INTEGER NOT NULL,
    name TEXT NOT NULL, source TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
    egg TEXT NOT NULL DEFAULT '', retry_at REAL NOT NULL DEFAULT 0, claim TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(owner,grade,address)
);
"""
NAME_LIMIT = 16
CLAIM_SECONDS = 120
RETRY_SECONDS = 60
EGGS = {
    "cat": ("猫咪验楼员", "三层都落在正中。橘猫顺着笔直的窗台爬上来，盖了一个梅花爪印。"),
    "pigeon": ("鸽子快递站", "楼里的工程卡稳住了风口。信鸽决定在屋顶设站，第一封信寄给了楼下。"),
    "cloud": ("云朵失物招领处", "观景台伸到了第十六层。一朵云把影子落在这里，每天下午都回来找。"),
}


def rooftop_visitor(site, floors, grade_offset):
    if site == 0 and sum(not f.get("steadied") and grade_offset(f["offset"]) == "PERFECT" for f in floors) >= 3:
        return "cat"
    if site == 1 and any(f.get("card") in ("brace", "damper") for f in floors):
        return "pigeon"
    if site == 2 and len(floors) >= 16:
        return "cloud"
    return ""


def identity(row):
    name, source, version, egg, retry_at = row
    delay = max(0, math.ceil(retry_at - time.time())) if source == "local" else 0
    visitor = dict(id=egg, title=EGGS[egg][0], text=EGGS[egg][1]) if egg in EGGS else None
    return dict(name=name, source=source, version=version, autoName=source == "local" and not delay,
                retryIn=delay, egg=visitor)


def read_row(db, key, address):
    return db.execute("SELECT name,source,version,egg,retry_at FROM skyline_plaques "
                      "WHERE owner=? AND grade=? AND address=?", (*key, address)).fetchone()


def ensure_row(db, key, address, site, plot, row, windows, grade_offset):
    floors = plot["floors"]
    if row and row[3]:
        return row
    egg = rooftop_visitor(site, floors, grade_offset)
    if row:
        if egg:
            db.execute("UPDATE skyline_plaques SET egg=? WHERE owner=? AND grade=? AND address=?", (egg,*key,address))
            return (*row[:3], egg, row[4])
        return row
    facts = skyline_names.building_features(site, floors, windows(floors), address=max(0, address))
    name = skyline_names.local_name(facts)
    db.execute("INSERT INTO skyline_plaques(owner,grade,address,name,source,egg) VALUES(?,?,?,?,'local',?)",
               (*key, address, name, egg))
    return (name, "local", 0, egg, 0)


def attach(db, key, city, district, windows, grade_offset):
    # Original plots have permanent negative addresses. Purchased lot numbers
    # stay positive and can never collide with an original of the same use.
    plots = [(-i-1, i, p) for i,p in enumerate(city["plots"]) if p.get("height")]
    if district:
        plots.extend((p["lot"], p["site"], p) for p in district["lots"] if p.get("height"))
    if not plots:
        return
    marks = ",".join("?" for _ in plots)
    rows = db.execute(f"SELECT address,name,source,version,egg,retry_at FROM skyline_plaques "
                      f"WHERE owner=? AND grade=? AND address IN ({marks})", (*key, *(a for a,_,_ in plots)))
    existing = {row[0]: row[1:] for row in rows}
    for address, site, plot in plots:
        row = ensure_row(db, key, address, site, plot, existing.get(address), windows, grade_offset)
        plot["identity"] = identity(row)


def standing_building(db, key, site, lot):
    if lot is None:
        row = db.execute("SELECT json_extract(state,?) FROM skyline_cities WHERE owner=? AND grade=?",
                         (f"$.plots[{site}]", *key)).fetchone()
        plot = json.loads(row[0]) if row and row[0] else None
    else:
        row = db.execute("SELECT height,floors FROM skyline_lots WHERE owner=? AND grade=? AND lot=? AND site=?",
                         (*key, lot, site)).fetchone()
        plot = dict(height=row[0], floors=json.loads(row[1])) if row else None
    require(plot and plot.get("height") and plot.get("floors"), "楼要先封顶，才能挂上门牌。")
    return plot


def custom_name(raw):
    require(isinstance(raw,str), "请输入建筑名称。")
    raw = unicodedata.normalize("NFC", raw)
    require(not any(unicodedata.category(c).startswith("C") or c in "<>\u2028\u2029" for c in raw),
            "名称不能含换行、尖括号或不可见字符。")
    name = raw.strip()
    require(1 <= len(name) <= NAME_LIMIT, f"建筑名称须为 1 至 {NAME_LIMIT} 个字。")
    return name


def command(db, key, data, windows, grade_offset):
    op, site, lot, version = (data.get(k) for k in ("op","site","lot","nameVersion"))
    require(data.get("mode") == "district" and type(site) is int and 0 <= site <= 2, "请选择街区里的正式建筑。")
    require("lot" not in data or type(lot) is int and 0 < lot < 2**63, "请选择有效地块。")
    require(type(version) is int and 0 <= version < 2**63, "请重新读取门牌。")
    name = custom_name(data.get("name")) if op == "skyRename" else None
    address = lot if lot is not None else -site-1

    def reply(row, conflict=False):
        return dict(mode="district", site=site, lot=lot, identity=identity(row), conflict=conflict)

    with db:
        db.execute("BEGIN IMMEDIATE")
        plot = standing_building(db, key, site, lot)
        row = ensure_row(db, key, address, site, plot, read_row(db, key, address), windows, grade_offset)
        current, source, revision, _, retry_at = row
        if op == "skyRename":
            if source == "custom" and current == name:
                return reply(row)
            # An automatic name arriving while someone types may be replaced.
            # A human edit in another tab always gets an explicit conflict.
            if revision != version and not (source == "ai" and revision == version + 1):
                return reply(row, conflict=True)
            db.execute("UPDATE skyline_plaques SET name=?,source='custom',version=version+1,claim='',retry_at=0 "
                       "WHERE owner=? AND grade=? AND address=?", (name, *key, address))
            return reply(read_row(db, key, address))
        if source != "local" or revision != version or retry_at > time.time():
            return reply(row)
        claim = secrets.token_hex(12)
        db.execute("UPDATE skyline_plaques SET claim=?,retry_at=? WHERE owner=? AND grade=? AND address=?",
                   (claim, time.time()+CLAIM_SECONDS, *key, address))

    # The model runs between transactions, so another tab can name the same
    # building or continue construction even during a cold model start.
    floors = plot["floors"]
    facts = skyline_names.building_features(site, floors, windows(floors), address=max(0, address))
    with model_usage.account_scope(db, key[0], "街区楼名", track=True):
        suggestion = skyline_names.suggest(facts)
    with db:
        db.execute("BEGIN IMMEDIATE")
        if suggestion["source"] == "ai":
            db.execute("UPDATE skyline_plaques SET name=?,source='ai',version=version+1,claim='',retry_at=0 "
                       "WHERE owner=? AND grade=? AND address=? AND claim=? AND source='local'",
                       (suggestion["name"], *key, address, claim))
        else:
            db.execute("UPDATE skyline_plaques SET claim='',retry_at=? WHERE owner=? AND grade=? AND address=? AND claim=?",
                       (time.time()+RETRY_SECONDS, *key, address, claim))
        return reply(read_row(db, key, address))
