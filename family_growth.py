"""Server-owned household tasks, approvals, and a spendable family wallet."""
from datetime import date, timedelta
from hashlib import sha256
import json
import re
import sqlite3
import unicodedata

from admin_console import audit, rows
from homework import today
import reward_wallet
import activity_rewards
from reward_wallet import available_points
import family_shop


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
 version INTEGER NOT NULL, approvedOn TEXT, ai TEXT, parent TEXT, PRIMARY KEY(task,day)
);
CREATE TABLE IF NOT EXISTS family_media(
 task INTEGER NOT NULL, day TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(task,day),
 FOREIGN KEY(task,day) REFERENCES family_checkins(task,day) ON DELETE CASCADE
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
        if "earned_delta" not in {r[1] for r in db.execute("PRAGMA table_info(family_ledger)")}:
            db.execute("ALTER TABLE family_ledger ADD COLUMN earned_delta INTEGER")
        if "stars" not in {r[1] for r in db.execute("PRAGMA table_info(family_ledger)")}:
            db.execute("ALTER TABLE family_ledger ADD COLUMN stars INTEGER NOT NULL DEFAULT 0")
        activity_rewards.initialize(db)
        columns = {r[1] for r in db.execute("PRAGMA table_info(family_checkins)")}
        for name in ("ai", "parent"):
            if name not in columns:
                db.execute(f"ALTER TABLE family_checkins ADD COLUMN {name} TEXT")
        family_shop.initialize(db)
        from growth_budget import initialize as initialize_budget
        initialize_budget(db)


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
    balance = reward_wallet.account_snapshot(db,owner)
    return balance["points"], balance["xp"]


def task_row(db, owner, task):
    found = rows(db, "SELECT * FROM family_tasks WHERE owner=? AND id=?", (owner, task))
    require(found, "找不到这项任务。", 404)
    return found[0]


def scheduled(task, day):
    return (task["startDay"] <= day and (task["repeat"] == "daily" or task["startDay"] == day)
            and (task["archivedOn"] is None or day < task["archivedOn"]))


def point_scale(db, owner):
    row = db.execute("SELECT amounts FROM household_point_scale WHERE singleton=1").fetchone()
    return json.loads(row[0]) if row else list(POINTS)


def remaining_tasks(db, owner, day):
    active, = db.execute("""SELECT count(*) FROM family_tasks WHERE owner=? AND archivedOn IS NULL
        AND (repeat='daily' OR startDay>=?)""", (owner, day)).fetchone()
    return max(0, 30 - active)


def batch_children(db, data=None):
    sql = """SELECT id,name,grade FROM parent_student_labels AS u
        WHERE NOT EXISTS (SELECT 1 FROM administrators WHERE owner=u.id)
        AND NOT EXISTS (SELECT 1 FROM account_labels WHERE owner=u.id)"""
    if data is None:
        return rows(db, sql + " ORDER BY name")
    owners = data.get("owners")
    require(isinstance(owners, list) and owners, "请至少选择一个孩子。")
    require(all(isinstance(owner, str) and 1 <= len(owner) <= 128 for owner in owners), "请选择有效的学生账号。")
    selected = set(owners)
    require(len(selected) == len(owners), "请勿重复选择同一个孩子。")
    children = rows(db, sql + " AND id IN (SELECT value FROM json_each(?)) ORDER BY name",
                    (json.dumps(owners),))
    require({child["id"] for child in children} == selected, "所选学生账号已变更，请刷新后重新选择。", 404)
    return children


def set_point_scale(db, owner, actor, data, day):
    amounts = data.get("amounts")
    require(isinstance(amounts,list) and len(amounts)==5
            and all(type(n) is int and 1 <= n <= 99 for n in amounts)
            and amounts == sorted(amounts), "请按难度填写五个不递减的整数，每档 1 至 99 分。")
    previous = point_scale(db,owner)
    require(data.get("previous") == previous, "积分规则已经更新，请刷新后再调整。",409)
    db.execute("""INSERT INTO household_point_scale(singleton,amounts) VALUES(1,?)
                  ON CONFLICT(singleton) DO UPDATE SET amounts=excluded.amounts""", (json.dumps(amounts),))
    return f"{previous} → {amounts}"


def task_fields(data, day):
    require(isinstance(data, dict), "请检查任务内容。")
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
    return dict(title=title, condition=condition, category=category, difficulty=difficulty,
                minutes=minutes, repeat=repeat, startDay=start, review=review)


def insert_task(db, owner, fields, scale):
    record = db.execute("""INSERT INTO family_tasks(owner,title,condition,category,difficulty,minutes,points,review,startDay,repeat)
        VALUES(:owner,:title,:condition,:category,:difficulty,:minutes,:points,:review,:startDay,:repeat)""",
        dict(fields, owner=owner, points=scale[fields["difficulty"]-1]))
    return record.lastrowid


def add_task(db, owner, actor, data, day):
    from growth_budget import sign
    fields = task_fields(data, day)
    require(remaining_tasks(db, owner, day), "已有 30 项计划，请先归档已结束的任务。", 409)
    task_id = insert_task(db, owner, fields, point_scale(db, owner))
    sign(db,owner,task_id,data,day)
    return f"任务 #{task_id} · {fields['startDay']}"


def add_batch(db, actor, data, day):
    from growth_budget import sign
    children = batch_children(db, data)
    tasks = data.get("tasks")
    require(isinstance(tasks, list) and 1 <= len(tasks) <= 10, "每次可分配 1 至 10 项任务。")
    tasks = [task_fields(task, day) for task in tasks]
    for child in children:
        owner = child["id"]
        remaining = remaining_tasks(db, owner, day)
        require(len(tasks) <= remaining,
                f"{child['name']} 还可添加 {remaining} 项计划。请减少任务数量或先归档已结束的任务。", 409)
        scale = point_scale(db, owner)
        task_ids = []
        for fields,terms in zip(tasks,data["tasks"]):
            task_id = insert_task(db,owner,fields,scale)
            sign(db,owner,task_id,dict(terms,growthPolicies=data.get("growthPolicies",{})),day,batch=True)
            task_ids.append(task_id)
        audit(db, actor, "批量分配家庭任务", owner, "任务 " + "、".join(f"#{i}" for i in task_ids))


def archive_task(db, owner, actor, data, day):
    task = task_row(db, owner, integer(data, "task"))
    require(not task["archivedOn"], "这项任务已经归档。", 409)
    db.execute("UPDATE family_tasks SET archivedOn=? WHERE id=?", (day,task["id"]))
    return f"任务 #{task['id']} · {day}"


def ledger(db, owner, actor, day, title, reason, points, grade, xp=0, task=None, task_day=None, redemption=None, *, stars=0):
    earned = points if redemption is None else 0
    db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,grade,xp,task,taskDay,redemption,earned_delta,stars)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""", (owner,actor,day,title,reason,points,grade,xp,task,task_day,redemption,earned,stars))


def checkin_note(data, media):
    note = text_value(data, "note", 300, optional=True)
    # Hangul fillers and the braille blank are classified as letters or symbols.
    visible = any(unicodedata.category(c)[0] in "LNPS" and c not in "\u115f\u1160\u2800\u3164\uffa0" for c in note)
    require(visible or media is not None, "请填写文字记录，或添加一张照片或一段视频。")
    return note if visible else ""


def replace_media(db, task, day, media):
    db.execute("DELETE FROM family_media WHERE task=? AND day=?", (task, day))
    if media is None:
        return
    mime, path, fingerprint = media
    size = path.stat().st_size
    require(size > 0, "上传文件为空，请重新选择。")
    row = db.execute("INSERT INTO family_media(task,day,mime,data) VALUES(?,?,?,zeroblob(?))",
                     (task, day, mime, size))
    digest = sha256()
    with path.open("rb") as source, db.blobopen("family_media", "data", row.lastrowid) as blob:
        while chunk := source.read(1024 * 1024):
            blob.write(chunk)
            digest.update(chunk)
        require(blob.tell() == size and digest.hexdigest() == fingerprint, "上传文件不完整，请重新提交。")


def checkin_record(db, owner, data, day):
    task = task_row(db, owner, integer(data, "task"))
    require(not task["linkedGoal"],"关联任务由学科目标同步，请在原目标查看进度。",409)
    target = date_value(data, "day")
    found = rows(db, "SELECT * FROM family_checkins WHERE task=? AND day=?", (task["id"], target))
    record = found[0] if found else dict(status="open", note="", version=0, approvedOn=None, ai=None, parent=None)
    if data["action"] in PARENT_ACTIONS or "version" in data:
        require(integer(data, "version", 0) == record["version"], "任务状态已更新，请刷新后重试。", 409)
    if data["action"] == "checkin":
        require(target == day and scheduled(task, day), "只能打卡今天已安排的任务。", 409)
        require(record["status"] in ("open", "undone", "rejected"), "已经提交过这项任务。", 409)
    return task, target, record


def corrected_score(data):
    require(isinstance(data, dict), "请填写评分结果。")
    verdict = choice(data, "verdict", ("pass", "fail"))
    score = integer(data, "score", 0, 100)
    require((verdict == "pass") == (score >= 60), "60 分及以上为达标，请核对分数和结论。")
    return dict(verdict=verdict, score=score, feedback=text_value(data, "feedback", 300, optional=True))


def score_summary(result):
    if result is None:
        return "无评分"
    score = "待判断" if result["score"] is None else f"{result['score']} 分"
    if result.get("writing"):
        score += f"（书写 {score_summary(result['writing'])}）"
    return score


def change_task(db, owner, actor, data, day, *, submission=None, media=None):
    action = data["action"]
    task, target, record = checkin_record(db, owner, data, day)
    before, note, version = record["status"], record["note"], record["version"]
    ai, parent = record["ai"], record["parent"]
    details = ""
    if action == "checkin":
        assessed_task, assessed_version, note, result = submission
        require(task == assessed_task and version == assessed_version, "任务状态已更新，请刷新后重试。", 409)
        ai, parent = json.dumps(result, ensure_ascii=False), None
        state = "approved" if not task["review"] and result["verdict"] == "pass" else "pending"
    elif action == "undo":
        require(target == day and before in ("approved", "pending"), "只能撤销今天已提交的任务。", 409)
        state, note, ai, parent = "undone", "", None, None
    elif action == "correctAssessment":
        require(before in ("approved", "pending", "rejected"), "这项任务没有可修正的打卡记录。", 409)
        result = corrected_score(data.get("assessment"))
        writing = data["assessment"].get("writing")
        result["writing"] = corrected_score(writing) if writing is not None else None
        previous = json.loads(parent or ai or "null")
        details = f" · {score_summary(previous)} → {score_summary(result)}"
        parent = json.dumps(result, ensure_ascii=False)
        state = "approved" if result["verdict"] == "pass" else "rejected"
    else:
        require(before == "pending", "此记录已更新，请刷新后审核。", 409)
        decision = choice(data, "decision", ("approve", "reject"))
        verdict = "pass" if decision == "approve" else "fail"
        require(not ai or json.loads(ai)["verdict"] in ("uncertain", verdict),
                "审核决定与 AI 评分不一致，请先修正评分。", 409)
        state = "approved" if decision == "approve" else "rejected"
    if task["growthPolicy"] == "B1":
        from growth_budget import settlement
        if task["separateWork"] and state=="approved" and before!="approved":
            require(action in ("reviewTask","correctAssessment") and data.get("confirmSeparateWork") is True,
                    "请家长核对约定的独立家庭作品后，再确认发奖。",409)
        award = settlement(db,task,target,before,state)
        delta,xp,stars,grade = award["points"],award["xp"],award["stars"],award["grade"]
    else:
        from growth_budget import daily_price
        rate=daily_price(db,task,target,existing=version>0,lock=True)
        direction=int(state=="approved")-int(before=="approved")
        delta,xp,stars=(rate[k]*direction for k in ("points","xp","stars"))
        grade=current_grade(db,owner)
    approved_on = (record["approvedOn"] or day) if state == "approved" else None
    db.execute("""INSERT INTO family_checkins(task,day,status,note,version,approvedOn,ai,parent) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(task,day) DO UPDATE SET status=excluded.status,note=excluded.note,
        version=excluded.version,approvedOn=excluded.approvedOn,ai=excluded.ai,parent=excluded.parent""",
        (task["id"], target, state, note, version+1, approved_on, ai, parent))
    if action in ("checkin", "undo"):
        replace_media(db, task["id"], target, media)
    if delta or xp or stars:
        if min(delta,xp,stars)<0:
            grade, = db.execute("""SELECT grade FROM family_ledger WHERE task=? AND taskDay=? AND (points>0 OR xp>0 OR stars>0)
                ORDER BY id DESC LIMIT 1""", (task["id"],target)).fetchone()
            if delta<0:
                require(available_points(db, owner, grade) >= -delta, "积分已用于兑换，请先取消待审核的兑换或补足积分。", 409)
        reason = "家长修正评分" if action == "correctAssessment" else ("任务完成" if state=="approved" else "撤销打卡")
        ledger(db, owner, actor, day, task["title"], reason, delta, grade, xp, task=task["id"], task_day=target,stars=stars)
        if delta < 0 or stars < 0:
            # Withdrawing earned points can also reverse a growth milestone's bonus stars.
            require(reward_wallet.account_snapshot(db,owner)["stars"] >= 0,
                    "成长奖励的星星已使用，请补足账号星星后重试。", 409)
    return f"任务 #{task['id']} · {target} · {state}{details}"


STUDENT_ACTIONS = {
    "checkin":change_task, "undo":change_task, "redeem":family_shop.request_order,
    "selectWish":family_shop.change_wish, "clearWish":family_shop.change_wish,
    "cancelReward":family_shop.resolve_order, "requestCancellation":family_shop.resolve_order,
}
PARENT_ACTIONS = {
    "setPointScale":set_point_scale, "createTask":add_task, "archiveTask":archive_task, "reviewTask":change_task,
    "correctAssessment":change_task, "createReward":family_shop.save_reward, "updateReward":family_shop.save_reward,
    "archiveReward":family_shop.request_order, "reviewReward":family_shop.resolve_order, "approveReward":family_shop.resolve_order,
    "correctDelivery":family_shop.resolve_order,
}
AUDIT_LABELS = {
    "setPointScale":"调整家庭任务积分", "createTask":"分配家庭任务", "archiveTask":"归档家庭任务",
    "reviewTask":"审核家庭打卡", "correctAssessment":"修正家庭打卡评分", "createReward":"新增家庭奖励",
    "updateReward":"调整家庭奖励", "archiveReward":"下架家庭奖励", "reviewReward":"处理家庭兑换",
    "approveReward":"同意家庭兑换", "correctDelivery":"更正奖励兑现",
}


def already_saved(db, actor, token, digest):
    receipt = db.execute("SELECT fingerprint FROM family_receipts WHERE actor=? AND token=?", (actor,token)).fetchone()
    require(not receipt or receipt[0] == digest, "请求标识已用于其他操作。", 409)
    return receipt is not None


def write(db, account, data, *, media=None, allow_trial=True):
    try:
        require(account, "请先登录。", 401)
        actor = account[0]
        action = text_value(data, "action", 32)
        require(action == data["action"], "操作名称无效。")
        require(media is None or action == "checkin", "只有打卡时可以上传凭证。")
        if action == "draftReward":
            require(account[2], "只有家长可以生成奖励草稿。", 403)
            from reward_art import generate
            return 200, generate(db, actor, data)
        if action == "previewBudget":
            require(account[2], "只允许家长预演家庭任务预算。", 403)
            from growth_budget import preview
            with db:
                db.execute("BEGIN")
                return 200, preview(db,student_owner(db,account,data),data,today())
        if action == "suggestBatch":
            require(account[2], "只允许家长生成任务建议。", 403)
            from family_planner import suggest_batch
            grades = sorted({child["grade"] for child in batch_children(db, data)})
            return 200, suggest_batch(db, actor, grades, data)
        if action == "suggest":
            require(account[2], "只允许家长生成任务建议。", 403)
            from family_planner import suggest
            return 200, suggest(db, student_owner(db, account, data), data)
        commands = PARENT_ACTIONS if account[2] else STUDENT_ACTIONS
        require(action in commands or (account[2] and action == "createBatch"), "当前身份无法执行这项操作。", 403)
        token = text_value(data, "requestId", 80)
        require(re.fullmatch(r"[A-Za-z0-9_-]{8,80}", token), "请求标识无效。")
        # Preserve existing JSON-only receipts. Uploads also bind the validated MIME type and bytes.
        payload = data if media is None else [data, media[0], media[2]]
        digest = sha256(json.dumps(payload,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        options = {}
        if action == "checkin":
            from family_assessment import assess
            with db:
                db.execute("BEGIN")
                if already_saved(db, actor, token, digest):
                    return 200, {"ok":True}
                owner = student_owner(db, account, data)
                task, _, record = checkin_record(db, owner, data, today())
                note = checkin_note(data, media)
            # Release the read snapshot during inference. Recheck the receipt, schedule and
            # version in the write transaction, including for clients that omitted a version.
            result = assess(db, owner, task, note, media)
            options = dict(media=media, submission=(task, record["version"], note, result))
        with db:
            db.execute("BEGIN IMMEDIATE")
            if already_saved(db, actor, token, digest):
                return 200, {"ok":True}
            if not allow_trial and action in ("createTask","createBatch"):
                from growth_budget import trial_active
                owners=([r["id"] for r in batch_children(db,data)] if action=="createBatch"
                        else [student_owner(db,account,data)])
                require(not any(trial_active(db,uid,today()) for uid in owners),
                        "这位孩子已参加试点，请在原试点预览中签订新约。已有任务保留。",409)
            if action == "createBatch":
                add_batch(db, actor, data, today())
            else:
                catalog = action in ("createReward","updateReward","archiveReward")
                owner = actor if catalog and "owner" not in data else student_owner(db, account, data)
                detail = commands[action](db,owner,actor,data,today(),**options)
                if account[2]:
                    audit(db,actor,AUDIT_LABELS[action],None if catalog else owner,detail)
            db.execute("INSERT INTO family_receipts(actor,token,fingerprint) VALUES(?,?,?)",(actor,token,digest))
        return 200, {"ok":True}
    except Invalid as error:
        return error.status, {"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)


def read(db, account, params, *, allow_trial=True):
    from family_overview import overview
    try:
        with db:
            if not db.in_transaction:
                db.execute("BEGIN")
            if params.get("catalog") == "1":
                require(account, "请先登录。", 401)
                require(account[2], "只有家长可以管理奖励商店。", 403)
                return 200, {"rewards":family_shop.catalog(db)}
            if params.get("batch") == "1":
                require(account, "请先登录。", 401)
                require(account[2], "只允许家长查看孩子名单。", 403)
                day = today()
                children = batch_children(db)
                from growth_budget import trial_active
                for child in children:
                    child["remaining"] = remaining_tasks(db, child["id"], day)
                    child["pointScale"] = point_scale(db, child["id"])
                    from growth_budget import category_rates
                    custom=category_rates(db,child["id"])
                    if custom:
                        child["categoryRates"]=custom
                    if trial_active(db,child["id"],day):
                        child["growthPolicy"] = "B1"
                        if not allow_trial:
                            child["contractsPaused"] = True
                return 200, {"today": day, "children": children}
            owner = student_owner(db, account, params)
            info=overview(db,owner,params,today(),bool(account[2]))
            if not allow_trial and info.get("growthPolicy")=="B1":
                info["contractsPaused"]=True
                info.pop("subjectGoals",None)
            return 200, info
    except Invalid as error:
        return error.status, {"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
