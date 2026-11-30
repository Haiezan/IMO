"""Server-owned household tasks, approvals, and a spendable family wallet."""
from datetime import date, timedelta
from hashlib import sha256
import json
import re
import sqlite3

from admin_console import audit, rows
from homework import today
from reward_wallet import available_points


POINTS = (3, 5, 8, 12, 15)
CATEGORIES = {
    "chinese": "语文", "math": "数学", "english": "英语", "reading": "阅读",
    "sport": "运动", "music": "乐器", "art": "艺术", "chore": "家务",
    "habit": "生活习惯", "custom": "自定义",
}
PAGE_SIZE = 25
SCHEMA = """
CREATE TABLE IF NOT EXISTS family_point_rules(
 owner TEXT PRIMARY KEY REFERENCES users(id), amounts TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS family_tasks(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
 condition TEXT NOT NULL, category TEXT NOT NULL, difficulty INTEGER NOT NULL CHECK(difficulty BETWEEN 1 AND 5),
 minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 180), points INTEGER NOT NULL CHECK(points>0),
 review INTEGER NOT NULL CHECK(review IN (0,1)), startDay TEXT NOT NULL,
 repeat TEXT NOT NULL CHECK(repeat IN ('once','daily')), archivedOn TEXT
);
CREATE INDEX IF NOT EXISTS family_tasks_owner ON family_tasks(owner,startDay);
CREATE TABLE IF NOT EXISTS family_checkins(
 task INTEGER NOT NULL REFERENCES family_tasks(id), day TEXT NOT NULL, note TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','approved','undone','rejected')),
 version INTEGER NOT NULL, approvedOn TEXT, PRIMARY KEY(task,day)
);
CREATE TABLE IF NOT EXISTS family_rewards(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
 cost INTEGER NOT NULL CHECK(cost>0), archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS family_rewards_owner ON family_rewards(owner,archived);
CREATE TABLE IF NOT EXISTS family_redemptions(
 id INTEGER PRIMARY KEY, reward INTEGER NOT NULL REFERENCES family_rewards(id), day TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','fulfilled','rejected','cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS family_redemptions_pending ON family_redemptions(reward) WHERE status='pending';
CREATE INDEX IF NOT EXISTS family_redemptions_reward ON family_redemptions(reward,id);
CREATE TABLE IF NOT EXISTS family_ledger(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), actor TEXT NOT NULL REFERENCES users(id),
 day TEXT NOT NULL, title TEXT NOT NULL, reason TEXT NOT NULL, points INTEGER NOT NULL, xp INTEGER NOT NULL,
 task INTEGER REFERENCES family_tasks(id), taskDay TEXT, redemption INTEGER REFERENCES family_redemptions(id)
);
CREATE INDEX IF NOT EXISTS family_ledger_owner ON family_ledger(owner,id);
CREATE TABLE IF NOT EXISTS family_receipts(
 actor TEXT NOT NULL REFERENCES users(id), token TEXT NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY(actor,token)
);
"""


def initialize(db):
    db.executescript("BEGIN IMMEDIATE;\n" + SCHEMA + "\nCOMMIT;")

    with db:
        db.execute("BEGIN IMMEDIATE")
        if "grade" not in {r[1] for r in db.execute("PRAGMA table_info(family_ledger)")}:
            db.execute("ALTER TABLE family_ledger ADD COLUMN grade INTEGER NOT NULL DEFAULT 3")
            db.execute("UPDATE family_ledger SET grade=(SELECT grade FROM users WHERE id=family_ledger.owner)")


def current_grade(db, owner):
    return db.execute("SELECT grade FROM users WHERE id=?", (owner,)).fetchone()[0]



class Invalid(ValueError):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def require(ok, message, status=400):
    if not ok:
        raise Invalid(status, message)


def busy_response(error):
    primary_code = getattr(error,"sqlite_errorcode",0) & 255
    if primary_code in (sqlite3.SQLITE_BUSY,sqlite3.SQLITE_LOCKED):
        return 503, {"error":"家庭主机正在保存其他记录，请稍后重试。"}
    raise error


def text_value(data, key, maximum, optional=False):
    value = data.get(key, "")
    require(isinstance(value, str), "请检查输入的文字。")
    value = value.strip()
    require((optional or value) and len(value) <= maximum, f"文字长度应在 {0 if optional else 1} 至 {maximum} 字之间。")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        raise Invalid(400, "文字包含无效字符。") from None
    return value


def integer(data, key, low=1, high=2**63-1):
    value = data.get(key)
    require(type(value) is int and low <= value <= high, f"请输入 {low} 至 {high} 之间的整数。")
    return value


def choice(data, key, choices):
    value = data.get(key)
    require(isinstance(value, str) and value in choices, "请选择列表中的选项。")
    return value


def date_value(data, key):
    value = data.get(key)
    try:
        parsed = date.fromisoformat(value)
    except (TypeError, ValueError):
        raise Invalid(400, "日期格式应为 YYYY-MM-DD。") from None
    require(parsed.isoformat() == value, "日期格式应为 YYYY-MM-DD。")
    return value


def student_owner(db, account, data):
    require(account, "请先登录。", 401)
    if not account[2]:
        require(data.get("owner", account[0]) == account[0], "只能查看自己的家庭任务。", 403)
        return account[0]
    owner = text_value(data, "owner", 128)
    found = db.execute("""SELECT 1 FROM users WHERE id=? AND NOT EXISTS
        (SELECT 1 FROM administrators WHERE owner=users.id)""", (owner,)).fetchone()
    require(found, "找不到这个学生账号。", 404)
    return owner


def wallet(db, owner):
    xp, = db.execute("SELECT coalesce(sum(xp),0) FROM family_ledger WHERE owner=?", (owner,)).fetchone()
    return available_points(db, owner, current_grade(db, owner)), xp


def task_row(db, owner, task):
    found = rows(db, "SELECT * FROM family_tasks WHERE owner=? AND id=?", (owner, task))
    require(found, "找不到这项任务。", 404)
    return found[0]


def scheduled(task, day):
    return (task["startDay"] <= day and (task["repeat"] == "daily" or task["startDay"] == day)
            and (task["archivedOn"] is None or day < task["archivedOn"]))


def point_scale(db, owner):
    row = db.execute("SELECT amounts FROM family_point_rules WHERE owner=?", (owner,)).fetchone()
    return json.loads(row[0]) if row else list(POINTS)


def set_point_scale(db, owner, actor, data, day):
    amounts = data.get("amounts")
    require(isinstance(amounts,list) and len(amounts)==5
            and all(type(n) is int and 1 <= n <= 99 for n in amounts)
            and amounts == sorted(amounts), "请按难度填写五个不递减的整数，每档 1 至 99 分。")
    previous = point_scale(db,owner)
    require(data.get("previous") == previous, "积分规则已经更新，请刷新后再调整。",409)
    db.execute("""INSERT INTO family_point_rules(owner,amounts) VALUES(?,?)
                  ON CONFLICT(owner) DO UPDATE SET amounts=excluded.amounts""", (owner,json.dumps(amounts)))
    return f"{previous} → {amounts}"


def add_task(db, owner, actor, data, day):
    title = text_value(data, "title", 60)
    condition = text_value(data, "condition", 200)
    category = choice(data, "category", CATEGORIES)
    difficulty = integer(data, "difficulty", 1, 5)
    minutes = integer(data, "minutes", 1, 180)
    repeat = choice(data, "repeat", ("daily", "once"))
    start = date_value(data, "startDay")
    require(day <= start <= (date.fromisoformat(day) + timedelta(days=366)).isoformat(), "请选择未来一年内的开始日期。")
    review = data.get("review")
    require(type(review) is bool, "请选择是否需要家长审核。")
    active, = db.execute("""SELECT count(*) FROM family_tasks WHERE owner=? AND archivedOn IS NULL
        AND (repeat='daily' OR startDay>=?)""", (owner, day)).fetchone()
    require(active < 30, "已有 30 项计划，请先归档已结束的任务。", 409)
    record = db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,points,review,startDay,repeat)
        VALUES(?,?,?,?,?,?,?,?,?,?)""", (owner,title,condition,category,difficulty,minutes,point_scale(db,owner)[difficulty-1],review,start,repeat))
    return f"任务 #{record.lastrowid} · {start}"


def archive_task(db, owner, actor, data, day):
    task = task_row(db, owner, integer(data, "task"))
    require(not task["archivedOn"], "这项任务已经归档。", 409)
    db.execute("UPDATE family_tasks SET archivedOn=? WHERE id=?", (day,task["id"]))
    return f"任务 #{task['id']} · {day}"


def ledger(db, owner, actor, day, title, reason, points, grade, xp=0, task=None, task_day=None, redemption=None):
    db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,grade,xp,task,taskDay,redemption)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""", (owner,actor,day,title,reason,points,grade,xp,task,task_day,redemption))


def change_task(db, owner, actor, data, day):
    action = data["action"]
    task = task_row(db, owner, integer(data, "task"))
    target = date_value(data, "day")
    old = db.execute("SELECT status,note,version FROM family_checkins WHERE task=? AND day=?",
                     (task["id"], target)).fetchone()
    state, note, version = old or ("open", "", 0)
    if action in STUDENT_ACTIONS and "version" in data:
        require(integer(data,"version",0) == version, "任务状态已更新，请刷新后重试。", 409)
    grade = current_grade(db, owner)
    delta = 0
    if action == "checkin":
        require(target == day and scheduled(task, day), "只能打卡今天已安排的任务。", 409)
        require(state in ("open", "undone", "rejected"), "已经提交过这项任务。", 409)
        note = text_value(data, "note", 300, optional=True)
        state = "pending" if task["review"] else "approved"
        delta = task["points"] if state == "approved" else 0
    elif action == "undo":
        require(target == day and state in ("approved", "pending"), "只能撤销今天已提交的任务。", 409)
        if state == "approved":
            delta = -task["points"]
            grade, = db.execute("SELECT grade FROM family_ledger WHERE task=? AND taskDay=? AND points>0 ORDER BY id DESC LIMIT 1", (task["id"],target)).fetchone()
            require(available_points(db,owner,grade) >= -delta, "积分已用于兑换，请先取消待审核的兑换。", 409)
        state = "undone"
    else:
        require(state == "pending" and integer(data, "version") == version, "此记录已更新，请刷新后审核。", 409)
        decision = choice(data, "decision", ("approve", "reject"))
        state = "approved" if decision == "approve" else "rejected"
        delta = task["points"] if state == "approved" else 0
    db.execute("""INSERT INTO family_checkins(task,day,status,note,version,approvedOn) VALUES(?,?,?,?,?,?)
        ON CONFLICT(task,day) DO UPDATE SET status=excluded.status,note=excluded.note,
        version=excluded.version,approvedOn=excluded.approvedOn""",
        (task["id"],target,state,note,version+1,day if state == "approved" else None))
    if delta:
        ledger(db,owner,actor,day,task["title"],"任务完成" if delta > 0 else "撤销打卡",
               delta,grade,delta,task=task["id"],task_day=target)
    return f"任务 #{task['id']} · {target} · {state}"


def add_reward(db, owner, actor, data, day):
    title = text_value(data,"title",60)
    cost = integer(data,"cost",1,9999)
    total, = db.execute("SELECT count(*) FROM family_rewards WHERE owner=? AND archived=0",(owner,)).fetchone()
    require(total < 30, "奖励已满 30 项，请先下架暂时不用的奖励。", 409)
    record = db.execute("INSERT INTO family_rewards(owner,title,cost) VALUES(?,?,?)",(owner,title,cost))
    return f"奖励 #{record.lastrowid} · {cost} 积分"


def change_reward(db, owner, actor, data, day):
    action = data["action"]
    reward = integer(data,"reward")
    found = db.execute("SELECT title,cost FROM family_rewards WHERE id=? AND owner=? AND archived=0",
                       (reward,owner)).fetchone()
    require(found, "这项奖励暂不可用。", 404)
    title, cost = found
    if action == "archiveReward":
        db.execute("UPDATE family_rewards SET archived=1 WHERE id=?", (reward,))
        return f"奖励 #{reward}"
    pending = db.execute("SELECT 1 FROM family_redemptions WHERE reward=? AND status='pending'", (reward,)).fetchone()
    require(not pending, "已申请这项奖励，正在等家长确认。", 409)
    grade = current_grade(db,owner)
    require(available_points(db,owner,grade) >= cost, "本年级可用积分不足。", 409)
    record = db.execute("INSERT INTO family_redemptions(reward,day,status) VALUES(?,?,'pending')",(reward,day))
    ledger(db,owner,actor,day,title,"申请兑换",-cost,grade,redemption=record.lastrowid)


def resolve_reward(db, owner, actor, data, day):
    redemption = integer(data,"redemption")
    found = db.execute("""SELECT r.title,r.cost,c.status FROM family_rewards r
        JOIN family_redemptions c ON c.reward=r.id WHERE r.owner=? AND c.id=?""", (owner,redemption)).fetchone()
    require(found, "找不到兑换记录。", 404)
    title, cost, status = found
    require(status == "pending", "兑换已处理，请刷新记录。", 409)
    status = ("cancelled" if data["action"] == "cancelReward"
              else choice(data,"decision",("fulfilled","rejected")))
    db.execute("UPDATE family_redemptions SET status=? WHERE id=?", (status,redemption))
    if status != "fulfilled":
        grade, = db.execute("SELECT grade FROM family_ledger WHERE redemption=? AND points<0", (redemption,)).fetchone()
        ledger(db,owner,actor,day,title,"取消兑换" if status == "cancelled" else "兑换退回",cost,grade,redemption=redemption)
    return f"兑换 #{redemption} · {status}"


STUDENT_ACTIONS = {"checkin":change_task,"undo":change_task,"redeem":change_reward,"cancelReward":resolve_reward}
PARENT_ACTIONS = {"setPointScale":set_point_scale,"createTask":add_task,"archiveTask":archive_task,"reviewTask":change_task,
                  "createReward":add_reward,"archiveReward":change_reward,"reviewReward":resolve_reward}
AUDIT_LABELS = {"setPointScale":"调整家庭任务积分","createTask":"分配家庭任务", "archiveTask":"归档家庭任务", "reviewTask":"审核家庭打卡",
                "createReward":"新增家庭奖励", "archiveReward":"下架家庭奖励", "reviewReward":"处理家庭兑换"}


def write(db, account, data):
    try:
        owner = student_owner(db, account, data)
        action = text_value(data, "action", 32)
        if action == "suggest":
            require(account[2], "只允许家长生成任务建议。", 403)
            from family_planner import suggest
            return 200, suggest(db, owner, data)
        commands = PARENT_ACTIONS if account[2] else STUDENT_ACTIONS
        require(action in commands, "当前身份无法执行这项操作。", 403)
        token = text_value(data, "requestId", 80)
        require(re.fullmatch(r"[A-Za-z0-9_-]{8,80}", token), "请求标识无效。")
        digest = sha256(json.dumps(data,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        actor = account[0]
        with db:
            db.execute("BEGIN IMMEDIATE")
            receipt = db.execute("SELECT fingerprint FROM family_receipts WHERE actor=? AND token=?", (actor,token)).fetchone()
            if receipt:
                require(receipt[0] == digest, "请求标识已用于其他操作。", 409)
            else:
                detail = commands[action](db,owner,actor,data,today())
                db.execute("INSERT INTO family_receipts VALUES(?,?,?)",(actor,token,digest))
                if account[2]:
                    audit(db,actor,AUDIT_LABELS[action],owner,detail)
        return 200, {"ok":True}
    except Invalid as error:
        return error.status, {"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)


def read(db, account, params):
    from family_overview import overview
    try:
        with db:
            if not db.in_transaction:
                db.execute("BEGIN")
            owner = student_owner(db, account, params)
            return 200, overview(db,owner,params,today(),bool(account[2]))
    except Invalid as error:
        return error.status, {"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
