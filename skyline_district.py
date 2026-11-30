"""Permanent street lots, resident counts and anonymous same-grade standings."""
import json

from park_rules import require
from skyline_honors import MILESTONES, STAR_STEP


PAGE_SIZE = 8
ORIGINAL_PLOTS = 3
BOARD_SIZE = 10
BASE_COST, COST_STEP, COST_STEPS = 200, 20, 20
SCHEMA = """
CREATE TABLE IF NOT EXISTS skyline_lots(
 owner TEXT NOT NULL, grade INTEGER NOT NULL, lot INTEGER NOT NULL, site INTEGER NOT NULL,
 height INTEGER NOT NULL DEFAULT 0, windows INTEGER NOT NULL DEFAULT 0,
 floors TEXT NOT NULL DEFAULT '[]', stamps TEXT NOT NULL DEFAULT '[]',
 PRIMARY KEY(owner,grade,lot));
CREATE TABLE IF NOT EXISTS skyline_population(
 owner TEXT NOT NULL, grade INTEGER NOT NULL, extra TEXT NOT NULL, population INTEGER NOT NULL,
 PRIMARY KEY(owner,grade));
CREATE INDEX IF NOT EXISTS skyline_grade_population ON skyline_population(grade,population DESC,owner);
"""


def price(lot):
    return BASE_COST + COST_STEP*min(lot-1,COST_STEPS)


def templates(city):
    plots=city["plots"]
    return [site for site in range(3) if site==0 or "达标" in plots[site-1]["stamps"]]


def last_lot(db,key):
    # Lots cannot be sold or deleted. The largest issued number is the count.
    return db.execute("SELECT coalesce(max(lot),0) FROM skyline_lots WHERE owner=? AND grade=?",key).fetchone()[0]


def purchase(db,key,city,data):
    require("达标" in city["plots"][0]["stamps"],"河畔住宅合同达标后可扩建。")
    site,lot,cost=data.get("site"),data.get("lot"),data.get("cost")
    require(type(site) is int and site in templates(city),"请选择已开放的建筑用途。")
    require(type(lot) is int and 1<=lot<2**63 and lot==last_lot(db,key)+1 and type(cost) is int and cost==price(lot),
            "可购地块或地价已变化，请刷新街区。")
    require(city["coins"]>=cost,"街区金币不足，可以先施工或交付合同。")
    db.execute("INSERT INTO skyline_lots(owner,grade,lot,site) VALUES(?,?,?,?)",(*key,lot,site))
    city["coins"]-=cost


def check_site(db,key,lot,site):
    require(type(lot) is int and 1<=lot<2**63,"请选择已购入的地块。")
    row=db.execute("SELECT site FROM skyline_lots WHERE owner=? AND grade=? AND lot=?",(*key,lot)).fetchone()
    require(row and row[0]==site,"地块用途已固定，请打开对应的施工合同。")


def deliver(db,key,run,windows):
    """Keep the better building; the difference alone enters the district stock."""
    args=(*key,run["lot"])
    old_windows,height,stamps=db.execute(
        "SELECT windows,height,stamps FROM skyline_lots WHERE owner=? AND grade=? AND lot=?",args).fetchone()
    count=windows(run["floors"])
    new_height=len(run["floors"])
    improved=(count,new_height)>(old_windows,height)
    run["improvedLot"]=improved
    earned=list(dict.fromkeys(json.loads(stamps)+run.get("stamps",[])))
    if improved:
        db.execute("UPDATE skyline_lots SET windows=?,height=?,floors=?,stamps=? WHERE owner=? AND grade=? AND lot=?",
                   (count,new_height,json.dumps(run["floors"]),json.dumps(earned,ensure_ascii=False),*args))
    elif earned!=json.loads(stamps):
        db.execute("UPDATE skyline_lots SET stamps=? WHERE owner=? AND grade=? AND lot=?",(json.dumps(earned,ensure_ascii=False),*args))
    return count-old_windows if improved else 0


def population(homes,jobs,services):
    return homes+min((homes+1)//2,jobs)+min(homes//2,services)


def titles(total):
    for i,(threshold,title) in enumerate(MILESTONES):
        if i+1<len(MILESTONES):
            target,label=MILESTONES[i+1]
            if total<target:
                return title,dict(title=label,population=target)
    stars=(total-threshold)//STAR_STEP
    return (title+(f" · {stars}星" if stars else ""),
            dict(title=f"{title} · {stars+1}星",population=threshold+(stars+1)*STAR_STEP))


def import_original_streets(db, grade, windows):
    # Include neighbors who have never opened the new district screen. Read
    # only their three saved plots, never a tower log or an entire city history.
    rows = db.execute("""
        SELECT c.owner, json_extract(c.state, '$.plots') FROM skyline_cities c
        LEFT JOIN skyline_population p ON c.owner=p.owner AND c.grade=p.grade
        WHERE c.grade=? AND p.owner IS NULL
    """, (grade,)).fetchall()
    for owner, raw in rows:
        base = [windows(plot.get("floors", [])) for plot in json.loads(raw)]
        db.execute("INSERT INTO skyline_population VALUES(?,?,?,?)", (owner, grade, "[0,0,0]", population(*base)))


def board(db, key, total):
    uid, grade = key
    # Stable display order for ties; rank only compares population.
    top = db.execute("""
        SELECT owner, population FROM skyline_population
        WHERE grade=? AND population>0 ORDER BY population DESC, owner LIMIT ?
    """, (grade, BOARD_SIZE))
    entries = []
    previous = None
    for index, (owner, count) in enumerate(top, 1):
        if count != previous:
            rank = index
            previous = count
        entries.append(dict(name="我" if owner == uid else "邻居街区", rank=rank, population=count, me=owner == uid))
    place = None
    if total:
        place = db.execute("SELECT 1+count(*) FROM skyline_population WHERE grade=? AND population>?",
                           (grade, total)).fetchone()[0]
    return dict(entries=entries, mine=dict(name="我", rank=place, population=total, me=True))


def lot_window(count, page, focus, segment, focus_sale):
    if focus is not None:
        require(type(focus) is int and 1 <= focus <= count, "请查找本街区已经购入的地号。")
    if segment is not None:
        # The original contracts occupy the first three addresses. A purchase
        # changes the use of its tile, never the address of an older building.
        sale_segment = (count + ORIGINAL_PLOTS) // PAGE_SIZE
        if focus_sale:
            segment = sale_segment
        elif focus is not None:
            segment = (focus - 1 + ORIGINAL_PLOTS) // PAGE_SIZE
        else:
            segment = min(segment, sale_segment)
        first = max(1, segment * PAGE_SIZE + 1 - ORIGINAL_PLOTS)
        last = (segment + 1) * PAGE_SIZE - ORIGINAL_PLOTS
        return first, min(last, count), dict(segment=segment, segments=sale_segment + 1,
                                            firstLot=first, lastLot=last, saleSegment=sale_segment)

    # Older pages display newest purchases first, without the original plots.
    pages = max(1, (count + PAGE_SIZE - 1) // PAGE_SIZE)
    page = (count - focus) // PAGE_SIZE if focus is not None else min(page, pages - 1)
    last = count - page * PAGE_SIZE
    return max(1, last - PAGE_SIZE + 1), last, dict(page=page, pages=pages, pageSize=PAGE_SIZE)


def summary(db, key, city, windows, page=0, focus=None, delivered=None, *, segment=None, focus_sale=False):
    require(type(page) is int and page >= 0, "街区页码无效。")
    count = last_lot(db, key)
    first, last, location = lot_window(count, page, focus, segment, focus_sale)

    import_original_streets(db, key[1], windows)
    old = db.execute("SELECT extra,population FROM skyline_population WHERE owner=? AND grade=?", key).fetchone()
    extra = json.loads(old[0]) if old else [0, 0, 0]
    previous = old[1] if old else 0
    if delivered and "lot" in delivered:
        extra[delivered["site"]] += deliver(db, key, delivered, windows)
    base = [windows(plot.get("floors", [])) for plot in city["plots"]]
    homes, jobs, services = [a + b for a, b in zip(base, extra)]
    total = population(homes, jobs, services)
    encoded = json.dumps(extra, separators=(",", ":"))
    if not old or (old[0], previous) != (encoded, total):
        db.execute("""
            INSERT INTO skyline_population VALUES(?,?,?,?) ON CONFLICT(owner,grade)
            DO UPDATE SET extra=excluded.extra, population=excluded.population
        """, (*key, encoded, total))
    if delivered:
        delivered["populationGain"] = total - previous

    rows = db.execute("""
        SELECT lot,site,height,windows,floors,stamps FROM skyline_lots
        WHERE owner=? AND grade=? AND lot BETWEEN ? AND ? ORDER BY lot
    """, (*key, first, last))
    lots = [
        dict(lot=lot, site=site, height=height, windows=value, floors=json.loads(floors), stamps=json.loads(stamps))
        for lot, site, height, value, floors, stamps in rows
    ]
    if segment is None:
        lots.reverse()
    title, next_title = titles(total)
    return dict(
        open="达标" in city["plots"][0]["stamps"], nextLot=count + 1, nextCost=price(count + 1),
        templates=templates(city), totalLots=count, lots=lots, **location,
        homes=homes, jobs=jobs, services=services, beds=2*homes, population=total, title=title, nextTitle=next_title,
        originalWindows=base, board=board(db, key, total),
    )
