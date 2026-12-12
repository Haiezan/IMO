"""Household reward catalog with shared stock and per-account orders and wishes."""
from datetime import date, timedelta
from math import ceil
from statistics import quantiles

from admin_console import rows
import family_growth as family
import growth_history
from reward_wallet import available_points


KINDS = {"physical", "experience", "family", "decoration", "custom"}
CURRENCY = "TEXT NOT NULL DEFAULT 'points' CHECK(currency IN ('points','stars'))"
REWARD_COLUMNS = {
    "description": "TEXT NOT NULL DEFAULT ''",
    "currency":CURRENCY,
    "kind": "TEXT NOT NULL DEFAULT 'custom'", "instructions": "TEXT NOT NULL DEFAULT ''",
    "stock": "INTEGER CHECK(stock>=0)", "weeklyLimit": "INTEGER CHECK(weeklyLimit>0)",
    "version": "INTEGER NOT NULL DEFAULT 1",
}
ORDER_COLUMNS = {
    "buyer": "TEXT REFERENCES users(id)",
    "currency":CURRENCY,
    "grade": "INTEGER CHECK(grade BETWEEN 1 AND 8)", "cost": "INTEGER CHECK(cost>0)", "title": "TEXT",
    "rewardVersion": "INTEGER", "debit": "INTEGER REFERENCES family_ledger(id)",
    "wish": "INTEGER REFERENCES growth_wishes(id)", "heldStock": "INTEGER NOT NULL DEFAULT 0",
    "instructions": "TEXT", "feedback": "TEXT", "approvedOn": "TEXT", "dueDay": "TEXT", "closedOn": "TEXT",
    "cancelAskedOn": "TEXT", "version": "INTEGER NOT NULL DEFAULT 1",
}


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS growth_wishes(
        id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), reward INTEGER NOT NULL REFERENCES family_rewards(id),
        grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 8), title TEXT NOT NULL, createdOn TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('active','replaced','cleared','fulfilled')), endedOn TEXT)""")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS growth_wish_active ON growth_wishes(owner) WHERE status='active'")
    db.execute("CREATE INDEX IF NOT EXISTS growth_wish_history ON growth_wishes(owner,id)")
    db.execute("""CREATE TABLE IF NOT EXISTS family_delivery_corrections(
        redemption INTEGER PRIMARY KEY REFERENCES family_redemptions(id), day TEXT NOT NULL,
        actor TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
        refunded INTEGER NOT NULL CHECK(refunded IN (0,1)), restocked INTEGER NOT NULL CHECK(restocked IN (0,1)))""")
    for table, fields in (("family_rewards", REWARD_COLUMNS), ("family_redemptions", ORDER_COLUMNS)):
        existing = {r[1] for r in db.execute(f"PRAGMA table_info({table})")}
        for key, spec in fields.items():
            if key not in existing:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {key} {spec}")
    db.execute("""CREATE INDEX IF NOT EXISTS family_order_debits ON family_ledger(redemption,id)
                  WHERE redemption IS NOT NULL AND points<0""")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS family_order_debit ON family_redemptions(debit)")
    db.execute("""CREATE TABLE IF NOT EXISTS family_reward_images(
        reward INTEGER PRIMARY KEY REFERENCES family_rewards(id), jpeg BLOB NOT NULL)""")
    db.execute("""UPDATE family_redemptions SET buyer=(SELECT owner FROM family_rewards WHERE id=reward)
        WHERE buyer IS NULL""")
    db.execute("DROP INDEX IF EXISTS family_redemptions_pending")
    db.execute("""CREATE UNIQUE INDEX IF NOT EXISTS family_buyer_pending
        ON family_redemptions(buyer,reward) WHERE status='pending'""")
    db.execute("CREATE INDEX IF NOT EXISTS family_buyer_history ON family_redemptions(buyer,id)")
    db.execute("""CREATE TRIGGER IF NOT EXISTS family_legacy_buyer AFTER INSERT ON family_redemptions
        WHEN NEW.buyer IS NULL BEGIN UPDATE family_redemptions SET buyer=(
        SELECT owner FROM family_rewards WHERE id=NEW.reward) WHERE id=NEW.id; END""")
    db.execute("CREATE INDEX IF NOT EXISTS family_order_period ON family_redemptions(reward,day,status)")
    # Also covers orders created by an older compatible host between restarts. Never infer a debit.
    db.execute("""UPDATE family_redemptions AS c SET (debit,title,cost,grade)=(
        SELECT l.id,l.title,-l.points,l.grade FROM family_ledger l JOIN family_rewards r ON r.id=c.reward
        WHERE l.redemption=c.id AND l.points<0 AND l.owner=r.owner)
        WHERE c.debit IS NULL AND 1=(SELECT count(*) FROM family_ledger l JOIN family_rewards r ON r.id=c.reward
        WHERE l.redemption=c.id AND l.points<0 AND l.owner=r.owner)""")


PRODUCT_FIELDS = """r.id,r.title,r.cost,r.kind,r.currency,r.stock,r.weeklyLimit,r.instructions,r.description,r.version,
    EXISTS(SELECT 1 FROM family_reward_images i WHERE i.reward=r.id) AS hasImage"""


def catalog(db):
    return rows(db, "SELECT " + PRODUCT_FIELDS + " FROM family_rewards r WHERE r.archived=0 ORDER BY r.id")


def product(db, reward):
    result = rows(db, "SELECT * FROM family_rewards WHERE id=? AND archived=0", (reward,))
    family.require(result, "这项奖励已下架或不存在。", 404)
    return result[0]


def check_version(data, key, version, *, required=False):
    if required or key in data:
        family.require(family.integer(data,key) == version, "内容已更新，请刷新后核对。", 409)


def optional_int(data, key, low):
    return family.integer(data,key,low,9999) if data.get(key) is not None else None


def save_reward(db, owner, actor, data, day):
    new = data["action"] == "createReward"
    title, cost = family.text_value(data,"title",60), family.integer(data,"cost",1,9999)
    currency=family.choice(data,"currency",{"points","stars"}) if "currency" in data else None
    kind = family.choice(data,"kind",KINDS) if "kind" in data else "custom"
    instructions = family.text_value(data,"instructions",200,optional=True)
    description = family.text_value(data,"description",400,optional=True) if "description" in data else None
    stock, limit = optional_int(data,"stock",0), optional_int(data,"weeklyLimit",1)
    if new:
        total, = db.execute("SELECT count(*) FROM family_rewards WHERE archived=0").fetchone()
        family.require(total < 30, "奖励已满 30 项，请先下架暂时不用的奖励。", 409)
        item = db.execute("""INSERT INTO family_rewards(owner,title,cost,kind,instructions,stock,weeklyLimit,currency,description)
            VALUES(?,?,?,?,?,?,?,?,?)""", (owner,title,cost,kind,instructions,stock,limit,currency or "points",description or "")).lastrowid
    else:
        item = family.integer(data,"reward")
        old = product(db,item)
        check_version(data,"rewardVersion",old["version"],required=True)
        family.require(kind == old["kind"], "已上架的奖励不能更改类型。")
        db.execute("""UPDATE family_rewards SET title=?,cost=?,stock=?,weeklyLimit=?,instructions=?,currency=?,
            description=coalesce(?,description),version=version+1 WHERE id=?""",
            (title,cost,stock,limit,instructions,currency or old["currency"],description,item))
    if "image" in data:
        if data["image"] is None:
            db.execute("DELETE FROM family_reward_images WHERE reward=?", (item,))
        else:
            from reward_art import normalize_image
            db.execute("INSERT OR REPLACE INTO family_reward_images VALUES(?,?)",(item,normalize_image(data["image"])))
    unit=currency or ("points" if new else old["currency"])
    return f"奖励 #{item} · {cost} " + ("星" if unit=="stars" else "积分")


def week_start(day):
    value = date.fromisoformat(day)
    return value - timedelta(days=value.weekday())


def change_wish(db, owner, actor, data, day):
    wish = db.execute("SELECT id,reward,grade FROM growth_wishes WHERE owner=? AND status='active'",(owner,)).fetchone()
    previous = family.integer(data,"previousWish",0)
    family.require(previous == (wish[0] if wish else 0), "当前心愿已更新，请刷新。", 409)
    if data["action"] == "clearWish":
        family.require(wish, "当前没有心愿。",409)
        db.execute("UPDATE growth_wishes SET status='cleared',endedOn=? WHERE id=?", (day,wish[0]))
        return
    r = product(db,family.integer(data,"reward"))
    check_version(data,"rewardVersion",r["version"],required=True)
    if wish and wish[1] == r["id"]:
        return
    if wish:
        db.execute("UPDATE growth_wishes SET status='replaced',endedOn=? WHERE id=?", (day,wish[0]))
    db.execute("""INSERT INTO growth_wishes(owner,reward,grade,title,createdOn,status)
        VALUES(?,?,?,?,?,'active')""", (owner,r["id"],family.current_grade(db,owner),r["title"],day))


def request_order(db, owner, actor, data, day):
    r = product(db,family.integer(data,"reward"))
    check_version(data,"rewardVersion",r["version"])
    if data["action"] == "archiveReward":
        db.execute("UPDATE family_rewards SET archived=1,version=version+1 WHERE id=?", (r["id"],))
        return f"奖励 #{r['id']}"
    # Old clients never confirmed a changed price or stock policy.
    family.require("rewardVersion" in data or r["version"] == 1, "奖励信息已更新，请刷新并确认价格。",409)
    pending = db.execute("SELECT 1 FROM family_redemptions WHERE reward=? AND buyer=? AND status='pending'",(r["id"],owner)).fetchone()
    family.require(not pending, "已申请这项奖励，请查看兑换记录。",409)
    if r["kind"] == "decoration":
        owned = db.execute("""SELECT 1 FROM family_redemptions c WHERE reward=? AND buyer=? AND status='fulfilled'
            AND NOT EXISTS (SELECT 1 FROM family_delivery_corrections x WHERE x.redemption=c.id)""",(r["id"],owner)).fetchone()
        family.require(not owned, "已经收藏了这项装饰。",409)
    if r["weeklyLimit"] is not None:
        used, = db.execute("""SELECT count(*) FROM family_redemptions c WHERE reward=? AND buyer=? AND day>=? AND day<=?
            AND status IN ('pending','fulfilled') AND NOT EXISTS
            (SELECT 1 FROM family_delivery_corrections x WHERE x.redemption=c.id)""",
            (r["id"],owner,week_start(day).isoformat(),day)).fetchone()
        family.require(used < r["weeklyLimit"], "本周这项奖励的兑换名额已用完。",409)
    family.require(r["stock"] is None or r["stock"] > 0,"这项奖励暂时没有库存。",409)
    grade = family.current_grade(db,owner)
    unit=r["currency"]
    family.require(family.reward_wallet.account_snapshot(db,owner)[unit]>=r["cost"],"账号余额不足。",409)
    if unit=="stars" or "currency" in data:
        family.require(data.get("currency")==unit,"奖励币种已更新，请刷新后确认。",409)
        check_version(data,"rewardVersion",r["version"],required=True)
    wish = db.execute("""SELECT id,grade FROM growth_wishes WHERE owner=? AND reward=? AND status='active'""",
                      (owner,r["id"])).fetchone()
    if "wish" in data:
        requested = family.integer(data,"wish",0)
        # Previous clients sent zero for an existing wish created under a different grade.
        legacy_wish = wish and requested==0 and "grade" in data and wish[1]!=data["grade"]
        family.require(requested==(wish[0] if wish else 0) or legacy_wish, "相关心愿已更新，请刷新。",409)
    order = db.execute("""INSERT INTO family_redemptions(reward,day,status,grade,cost,title,rewardVersion,
        instructions,wish,heldStock,currency,buyer) VALUES(?,?,'pending',?,?,?,?,?,?,?,?,?)""",
        (r["id"],day,grade,r["cost"],r["title"],r["version"],r["instructions"],wish[0] if wish else None,
         int(r["stock"] is not None),unit,owner)).lastrowid
    if r["stock"] is not None:
        db.execute("UPDATE family_rewards SET stock=stock-1,version=version+1 WHERE id=?", (r["id"],))
    family.ledger(db,owner,actor,day,r["title"],"申请兑换",-r["cost"] if unit=="points" else 0,grade,redemption=order,stars=-r["cost"] if unit=="stars" else 0)
    debit, = db.execute("SELECT id FROM family_ledger WHERE redemption=? AND (points<0 OR stars<0)",(order,)).fetchone()
    db.execute("UPDATE family_redemptions SET debit=? WHERE id=?",(debit,order))
    return f"兑换 #{order}"


def refund_order(db, owner, actor, day, c, reason):
    debit = db.execute("""SELECT title,-points,-stars,grade FROM family_ledger
        WHERE id=? AND owner=? AND redemption=? AND (points<0 OR stars<0)""",(c["debit"],owner,c["id"])).fetchone()
    family.require(debit,"无法核对原扣款，请家长核对记录后处理。",409)
    refunded = db.execute("SELECT 1 FROM family_ledger WHERE redemption=? AND (points>0 OR stars>0)",(c["id"],)).fetchone()
    family.require(not refunded,"这笔订单已有退款记录，请核对账本。",409)
    title,cost,stars,grade = debit
    family.ledger(db,owner,actor,day,title,reason,cost,grade,redemption=c["id"],stars=stars)


def restore_stock(db, c):
    if c["heldStock"]:
        return db.execute("""UPDATE family_rewards SET stock=stock+1,version=version+1
            WHERE id=? AND stock IS NOT NULL""",(c["reward"],)).rowcount
    return 0


def resolve_order(db, owner, actor, data, day):
    order = family.integer(data,"redemption")
    records = rows(db,"SELECT * FROM family_redemptions WHERE id=? AND buyer=?",(order,owner))
    family.require(records,"找不到兑换记录。",404)
    c = records[0]
    check_version(data,"version",c["version"])
    action = data["action"]
    if action == "correctDelivery":
        check_version(data,"version",c["version"],required=True)
        family.require(c["status"]=="fulfilled","只有已兑现订单可更正。",409)
        previous = db.execute("SELECT 1 FROM family_delivery_corrections WHERE redemption=?",(order,)).fetchone()
        family.require(not previous,"这笔兑现记录已经更正。",409)
        reason = family.text_value(data,"reason",200)
        refund, restock = data.get("refund"), data.get("restock")
        family.require(type(refund) is bool and type(restock) is bool,"请选择退款和库存处理方式。")
        if refund:
            refund_order(db,owner,actor,day,c,"兑现更正退款")
        restored = restore_stock(db,c) if restock else 0
        db.execute("INSERT INTO family_delivery_corrections VALUES(?,?,?,?,?,?)",
                   (order,day,actor,reason,int(refund),restored))
        db.execute("UPDATE family_redemptions SET version=version+1 WHERE id=?",(order,))
        return f"更正兑换 #{order} · {reason}"
    family.require(c["status"]=="pending","兑换已处理，请刷新记录。",409)
    family.require(c["debit"] is not None,"缺少可核实的原扣款，请家长核对旧订单。",409)
    if c["approvedOn"]:
        family.require("version" in data, "这笔订单已进入兑现阶段，请刷新后核对。", 409)
    if action == "approveReward":
        family.require(not c["approvedOn"],"这笔申请已获同意。",409)
        due = family.date_value(data,"dueDay") if data.get("dueDay") else None
        family.require(due is None or due >= day, "请选择今天或以后的兑现日期。")
        note = family.text_value(data,"feedback",200,optional=True)
        db.execute("UPDATE family_redemptions SET approvedOn=?,dueDay=?,feedback=?,version=version+1 WHERE id=?",
                   (day,due,note,order))
        return f"已同意兑换 #{order}"
    if action == "requestCancellation":
        family.require(c["approvedOn"] and not c["cancelAskedOn"], "当前订单无法申请取消。",409)
        db.execute("UPDATE family_redemptions SET cancelAskedOn=?,version=version+1 WHERE id=?", (day,order))
        return
    if action == "cancelReward":
        family.require(not c["approvedOn"], "家长已同意这笔申请，请先申请取消。",409)
        status = "cancelled"
    else:
        decision = family.choice(data,"decision",("fulfilled","rejected","cancelled"))
        family.require(decision!="cancelled" or c["approvedOn"], "尚未同意的申请可以直接退回。",409)
        family.require(decision!="rejected" or not c["approvedOn"], "已同意的订单请核对后取消。",409)
        status = decision
    if status == "fulfilled":
        db.execute("""UPDATE growth_wishes SET status='fulfilled',endedOn=? WHERE id=? AND owner=?""",
                   (day,c["wish"],owner))
        db.execute("""UPDATE family_redemptions SET status=?,approvedOn=coalesce(approvedOn,?),closedOn=?,version=version+1
            WHERE id=?""",(status,day,day,order))
    else:
        refund_order(db,owner,actor,day,c,"兑换退回" if status=="rejected" else "取消兑换")
        restore_stock(db,c)
        db.execute("UPDATE family_redemptions SET status=?,closedOn=?,version=version+1 WHERE id=?", (status,day,order))
    return f"兑换 #{order} · {status}"


def week_range(totals, remaining):
    """Inclusive quartiles of four complete weeks, or no estimate for sparse or volatile history."""
    if remaining <= 0 or sum(n > 0 for n in totals) < 3:
        return None
    low, _, high = quantiles(totals, n=4, method="inclusive")
    if low <= 0 or high > low*3:
        return None
    return [max(1,ceil(remaining/high)),max(1,ceil(remaining/low))]


def estimate(db, owner, day, remaining):
    if remaining <= 0:
        return None
    end = week_start(day)
    start = end-timedelta(weeks=4)
    changed = db.execute("""SELECT 1 FROM admin_audit WHERE (target=? OR target IS NULL) AND action IN
        ('调整家庭任务积分','调整家庭奖励','设置英语学习计划','调整成长奖励规则') AND
        date(stamp,'unixepoch','+8 hours')>=? LIMIT 1""",(owner,start.isoformat())).fetchone()
    policy_change = db.execute("SELECT 1 FROM growth_enrolments WHERE owner=? AND start_day>=?",
                               (owner,start.isoformat())).fetchone()
    if changed or policy_change:
        return None
    totals = [0]*4
    observed_start = False

    def add(when, delta):
        nonlocal observed_start
        elapsed = (date.fromisoformat(when)-start).days
        if elapsed <= 0:
            observed_start = True
        if 0 <= elapsed < 28:
            totals[elapsed//7] += delta

    excluded = {"family:"+str(row[0]) for row in db.execute("""SELECT l.id FROM family_ledger l
        LEFT JOIN family_redemptions c ON c.id=l.redemption
        WHERE l.owner=? AND (l.reason='家长修正评分' OR c.wish IS NOT NULL OR EXISTS
        (SELECT 1 FROM family_delivery_corrections x WHERE x.redemption=c.id AND x.refunded)
        OR c.status IN ('cancelled','rejected'))""",(owner,))}
    for entry in growth_history.account_entries(db,owner):
        if entry["points"] and entry["key"] not in excluded:
            if not entry["day"]:
                return None
            try:
                add(entry["day"],entry["points"])
            except ValueError:
                return None
    return week_range(totals,remaining) if observed_start else None


def snapshot(db, owner, params, day, points, stars, *, pending_only=False):
    grade = family.current_grade(db,owner)
    rewards = rows(db,"SELECT " + PRODUCT_FIELDS + """,EXISTS(SELECT 1 FROM family_redemptions c
            WHERE c.reward=r.id AND c.buyer=? AND c.status='pending') AS pending,
        (SELECT count(*) FROM family_redemptions c WHERE c.reward=r.id AND c.buyer=? AND c.status IN ('pending','fulfilled')
            AND c.day BETWEEN ? AND ? AND NOT EXISTS
            (SELECT 1 FROM family_delivery_corrections x WHERE x.redemption=c.id)) AS usedThisWeek,
        EXISTS(SELECT 1 FROM family_redemptions c WHERE r.kind='decoration' AND c.reward=r.id AND c.buyer=?
            AND c.status='fulfilled' AND NOT EXISTS
            (SELECT 1 FROM family_delivery_corrections x WHERE x.redemption=c.id)) AS owned
        FROM family_rewards r WHERE r.archived=0 ORDER BY r.id""",
        (owner,owner,week_start(day).isoformat(),day,owner))
    current = rows(db,"""SELECT w.id,w.grade,w.reward,r.cost,r.currency,r.title,r.archived FROM growth_wishes w
        JOIN family_rewards r ON r.id=w.reward WHERE w.owner=? AND w.status='active'""",(owner,))
    wish = current[0] if current else None
    if wish:
        wish["points"] = stars if wish["currency"]=="stars" else points
        wish["remaining"] = max(0,wish["cost"]-wish["points"])
        want_estimate = params.get("wishEstimate","0")=="1" and not wish["archived"]
        wish["etaWeeks"] = estimate(db,owner,day,wish["remaining"]) if want_estimate and wish["currency"]=="points" else None
    from family_overview import page_number
    page = page_number(params,"redemptionPage")
    source = """ FROM family_redemptions c JOIN family_rewards r ON c.reward=r.id
        LEFT JOIN family_delivery_corrections x ON x.redemption=c.id WHERE c.buyer=?"""
    if pending_only:
        source += " AND c.status='pending'"
    count, = db.execute("SELECT count(*)"+source,(owner,)).fetchone()
    if pending_only:
        page = min(page, max(1, ceil(count / family.PAGE_SIZE)))
    history = rows(db,"""SELECT c.id,c.day,c.status,c.reward,c.currency,coalesce(c.title,r.title) title,coalesce(c.cost,r.cost) cost,
        c.grade,c.version,c.approvedOn,c.dueDay,c.closedOn,c.cancelAskedOn,c.wish,c.instructions,c.feedback,
        x.reason AS correction,x.refunded,x.restocked""" + source
        + " ORDER BY c.id DESC LIMIT ? OFFSET ?",(owner,family.PAGE_SIZE,(page-1)*family.PAGE_SIZE))
    wish_page = page_number(params,"wishPage")
    past = rows(db,"""SELECT w.id,w.reward,w.title,w.grade,w.endedOn,x.reason AS correction FROM growth_wishes w
        JOIN family_redemptions c ON c.wish=w.id AND c.status='fulfilled'
        LEFT JOIN family_delivery_corrections x ON x.redemption=c.id WHERE w.owner=? AND w.status='fulfilled'
        ORDER BY w.endedOn DESC,w.id DESC LIMIT ? OFFSET ?""",(owner,family.PAGE_SIZE,(wish_page-1)*family.PAGE_SIZE))
    past_count, = db.execute("SELECT count(*) FROM growth_wishes WHERE owner=? AND status='fulfilled'",(owner,)).fetchone()
    return dict(rewards=rewards,redemptions=history,redemptionPage=page,redemptionTotal=count,
                wish=wish,pastWishes=past,pastWishTotal=past_count,wishPage=wish_page,
                currentGrade=grade,shopGrade=grade,shopPoints=points,shopStars=stars)
