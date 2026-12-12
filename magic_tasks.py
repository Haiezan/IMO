"""Durable, owner-scoped paintbrush tasks for the family host.

All calls to inference services and PNG rendering run outside SQLite write
transactions. Only a worker holding the current lease can publish an output.
Student energy and attempt counts survive project deletion.
"""
import argparse
from contextlib import closing
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time

import admin_console
from family_growth import Invalid, choice, integer, require, text_value
from homework import today
import magic_policy
import magic_providers as providers
import magic_works

ACTIVE = ("Pending", "Queued", "Running")
STATES = {
    "Pending": "等家长检查新图", "Queued": "等待施展魔法", "Running": "正在看你的画",
    "Completed": "魔法完成", "Failed": "这次没能完成", "Cancelled": "已取消", "Expired": "等待已过期",
}
DDL = (
    """CREATE TABLE IF NOT EXISTS magic_tasks(
       id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),work TEXT NOT NULL,version INTEGER NOT NULL,
       kind TEXT NOT NULL CHECK(kind IN ('vision','beautify')),engine TEXT NOT NULL,
       style TEXT NOT NULL,strength TEXT NOT NULL,subject TEXT NOT NULL,model TEXT NOT NULL,
       policy INTEGER NOT NULL,digest TEXT NOT NULL,retry_of TEXT,
       state TEXT NOT NULL CHECK(state IN ('Pending','Queued','Running','Completed','Failed','Cancelled','Expired')),
       stage TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,expires INTEGER NOT NULL,
       token TEXT,lease INTEGER NOT NULL DEFAULT 0,attempt INTEGER NOT NULL DEFAULT 0,
       result TEXT,object_key TEXT,bytes INTEGER NOT NULL DEFAULT 0,content_hash TEXT,
       error TEXT NOT NULL DEFAULT '',retryable INTEGER NOT NULL DEFAULT 0,seen INTEGER NOT NULL DEFAULT 1,
       FOREIGN KEY(owner,work,version) REFERENCES magic_work_versions(owner,work,version))""",
    "CREATE INDEX IF NOT EXISTS magic_task_queue ON magic_tasks(state,lease,created)",
    "CREATE INDEX IF NOT EXISTS magic_task_source ON magic_tasks(owner,work,version)",
    "CREATE INDEX IF NOT EXISTS magic_task_list ON magic_tasks(owner,updated DESC,id)",
    "CREATE INDEX IF NOT EXISTS magic_task_cache ON magic_tasks(owner,digest,state)",
    "CREATE INDEX IF NOT EXISTS magic_task_unread ON magic_tasks(owner) WHERE seen=0",
    """CREATE TABLE IF NOT EXISTS magic_task_requests(
       owner TEXT REFERENCES users(id),request TEXT NOT NULL,digest TEXT NOT NULL,task TEXT NOT NULL,
       PRIMARY KEY(owner,request))""",
    """CREATE TABLE IF NOT EXISTS magic_task_usage(
       task TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),day TEXT NOT NULL,
       kind TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('reserved','spent','released')))""",
    "CREATE INDEX IF NOT EXISTS magic_task_budget ON magic_task_usage(owner,day,kind,status)",
    """CREATE TABLE IF NOT EXISTS magic_task_calls(
       id TEXT PRIMARY KEY,task TEXT NOT NULL REFERENCES magic_task_usage(task),provider TEXT NOT NULL,
       model TEXT NOT NULL,stage TEXT NOT NULL,started INTEGER NOT NULL,elapsed_ms INTEGER,
       input_tokens INTEGER,output_tokens INTEGER,status TEXT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS magic_task_metrics ON magic_task_calls(task)",
    "CREATE INDEX IF NOT EXISTS magic_call_active ON magic_task_calls(task) WHERE status='running'",
    """CREATE TABLE IF NOT EXISTS magic_task_trash(object_key TEXT PRIMARY KEY)""",
)


def initialize(db):
    with db:
        for sql in DDL:
            db.execute(sql)


def _now():
    return int(time.time())


def _id(value):
    require(isinstance(value, str) and re.fullmatch("[a-f0-9]{24}", value), "编号无效。")
    return value


def _row(db, owner, key):
    rows = admin_console.rows(db, "SELECT * FROM magic_tasks WHERE owner=? AND id=?", (owner, _id(key)))
    require(rows, "找不到这个魔法任务。", 404)
    return rows[0]


def _public(row):
    keys = ("id", "kind", "work", "version", "state", "stage", "engine", "style",
            "strength", "subject", "created", "updated", "error")
    return dict({k: row[k] for k in keys},
                result=json.loads(row["result"]) if row["result"] and row["state"] == "Completed" else None,
                hasImage=bool(row["object_key"] and row["state"] == "Completed"),
                canRetry=bool(row["retryable"]), canCancel=row["state"] in ACTIVE, seen=bool(row["seen"]))


def usage(db, owner=None):
    sql = "SELECT coalesce(sum(bytes),0) FROM magic_tasks"
    if owner is None:
        return db.execute(sql).fetchone()[0]
    return db.execute(sql + " WHERE owner=?", (owner,)).fetchone()[0]


def unread(db, owner):
    return db.execute("SELECT count(*) FROM magic_tasks WHERE owner=? AND seen=0", (owner,)).fetchone()[0]


def _budget(db, owner, policy):
    day = today()
    rows = db.execute("""SELECT kind,status,sum(day=?),count(*) FROM magic_task_usage
                       WHERE owner=? AND day>=? GROUP BY kind,status""", (day, owner, day[:7] + "-01"))
    result = dict(daily=policy["daily"], monthly=policy["monthly"], usedToday=0, usedMonth=0,
                  reservedToday=0, reservedMonth=0, visionToday=0, visionMonth=0, cost=0, currency="CNY")
    attempts = 0
    for kind, status, count, month in rows:
        attempts += count
        if status == "released":
            continue
        key = "vision" if kind == "vision" else ("used" if status == "spent" else "reserved")
        result[key + "Today"] += count
        result[key + "Month"] += month
    return result, attempts


def can_review(db, owner):
    return bool(db.execute("SELECT 1 FROM magic_guardians WHERE owner=? AND scope='review'",
                           (owner,)).fetchone())


def _response(db, owner, key=None, work=None):
    policy = magic_policy.settings(db, owner)
    sql = "SELECT * FROM magic_tasks WHERE owner=?"
    args = [owner]
    if work:
        sql += " AND work=?"
        args.append(_id(work))
    rows = admin_console.rows(db, sql + " ORDER BY updated DESC,rowid DESC LIMIT 50", args)
    result = dict(tasks=[_public(r) for r in rows], usage=_budget(db, owner, policy)[0],
                  unread=unread(db, owner), img2img=bool(providers.checkpoint() and policy["beautify"]
                                                         and can_review(db, owner)))
    if key:
        result["task"] = _public(_row(db, owner, key))
    return result


def read(db, owner, params):
    if params.get("action") == "detail":
        return _response(db, owner, _id(params.get("id")))
    require(params.get("action", "list") == "list", "不支持这个查询。")
    return _response(db, owner, work=params.get("work"))


def _intent(data):
    kind = choice(data, "kind", ("vision", "beautify"))
    subject = text_value(data, "subject", 32, optional=True)
    require(not subject or (re.fullmatch(r"[a-zA-Z\u3400-\u9fff ·-]+", subject)
            and not re.search("电话|地址|微信|住址|学校|身份证|爸爸|妈妈|密码|色情|裸露|自杀|血腥", subject)),
            "请给伙伴起个简短的昵称，不要填个人资料。")
    creative = kind == "beautify"
    engine = choice({"engine": data.get("engine", "palette")}, "engine",
                    ("palette", "img2img")) if creative else "vision"
    model = providers.checkpoint() if engine == "img2img" else providers.MODEL
    require(model, "家里还没开启本地重绘，可以先试试 AI 配色。", 503)
    return dict(kind=kind, work=_id(data.get("work")), version=integer(data, "version"),
                style=choice(data, "style", providers.STYLES) if creative else "hand",
                strength=choice(data, "strength", providers.STRENGTHS) if creative else "light",
                subject=subject if creative else "", engine=engine, model=model)


def _digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _submit(db, account, data):
    owner = account[0]
    policy = magic_policy.settings(db, owner)
    retry = None
    if data["action"] == "retry":
        retry = _row(db, owner, data.get("id"))
        intent = _intent(retry)
    else:
        intent = _intent(data)
    request = text_value(data, "request", 96)
    require(re.fullmatch("[a-zA-Z0-9:._-]+", request), "请求号无效。")
    digest = _digest([intent, retry and retry["id"]])
    prior = db.execute("SELECT task,digest FROM magic_task_requests WHERE owner=? AND request=?",
                       (owner, request)).fetchone()
    if prior:
        require(prior[1] == digest, "该请求号已经用于其它任务。", 409)
        return prior[0]
    if retry:
        require(retry["retryable"], "请直接查看原任务。", 409)
    magic_policy.eligible(db, account)
    require(policy[intent["kind"]], "这项魔法还未开启，请先保留原画。", 403)
    if intent["engine"] == "img2img":
        require(can_review(db, owner), "请家长先安排新图审核。", 403)
    proof = magic_works.evidence(db, owner, intent["work"], intent["version"])
    require(not proof["draft"], "请先保存一份完成的画。", 409)
    cache = _digest([intent, policy["revision"], "vision-3"])
    prior = db.execute("""SELECT id FROM magic_tasks WHERE owner=? AND digest=?
                          AND (state IN ('Pending','Queued','Running')
                            OR (state='Completed' AND (kind='vision' OR object_key IS NOT NULL))) LIMIT 1""",
                       (owner, cache)).fetchone()
    if prior:
        key = prior[0]
    else:
        budget, attempts = _budget(db, owner, policy)
        require(attempts < 64, "今天试得有点多，明天再来吧。", 429)
        if intent["kind"] == "vision":
            require(budget["visionToday"] < 12 and budget["visionMonth"] < 180, "识物次数用完了，可以自己介绍。", 429)
        else:
            require(budget["usedToday"] + budget["reservedToday"] < policy["daily"] and
                    budget["usedMonth"] + budget["reservedMonth"] < policy["monthly"],
                    "本期魔法能量已用完，可以继续画原画。", 429)
        n = db.execute("""SELECT count(*) FROM magic_tasks WHERE owner=?
                           AND state IN ('Queued','Running','Pending')""", (owner,)).fetchone()[0]
        require(n < 3, "已有三项魔法在等待，等一项完成再试吧。", 429)
        key, now = secrets.token_hex(12), _now()
        db.execute("""INSERT INTO magic_tasks(id,owner,work,version,kind,engine,style,strength,subject,model,
            policy,digest,retry_of,state,stage,created,updated,expires)
            VALUES(:id,:owner,:work,:version,:kind,:engine,:style,:strength,:subject,:model,
            :policy,:digest,:retry,'Queued',:stage,:now,:now,:expires)""",
            dict(intent, id=key, owner=owner, policy=policy["revision"], digest=cache,
                 retry=retry and retry["id"], stage=STATES["Queued"], now=now, expires=now + 86400))
        db.execute("INSERT INTO magic_task_usage VALUES(?,?,?,?,'reserved')", (key, owner, today(), intent["kind"]))
    db.execute("INSERT INTO magic_task_requests VALUES(?,?,?,?)", (owner, request, digest, key))
    return key


def _interrupt_calls(db, key):
    # The caller holds the write lock. No new attempt can start until this
    # transaction commits. Unknown elapsed time and token counts stay NULL.
    db.execute("UPDATE magic_task_calls SET status='interrupted' WHERE task=? AND status='running'", (key,))


def _terminal(db, row, state, error="", retryable=False):
    """Only called with a write lock. Accounting is independent of media retention."""
    key = row["id"]
    spent = state == "Completed"
    _interrupt_calls(db, key)
    db.execute("""UPDATE magic_tasks SET state=?,stage=?,updated=?,error=?,token=NULL,lease=0,
                  retryable=?,seen=? WHERE id=?""",
               (state, STATES[state], _now(), error, int(retryable), int(state == "Cancelled"), key))
    db.execute("UPDATE magic_task_usage SET status=? WHERE task=? AND status='reserved'",
               ("spent" if spent else "released", key))
    if not spent and row["object_key"]:
        db.execute("INSERT OR IGNORE INTO magic_task_trash VALUES(?)", (row["object_key"],))
        db.execute("""UPDATE magic_tasks SET object_key=NULL,bytes=0,result=NULL,content_hash=NULL
                      WHERE id=?""", (key,))


def write(db, account, data):
    action = choice(data, "action", ("submit", "retry", "cancel", "seen", "discard"))
    owner = account[0]
    require(not account[2] and data.get("owner", owner) == owner, "请用学生自己的账号。", 403)
    with db:
        db.execute("BEGIN IMMEDIATE")
        if action in ("submit", "retry"):
            key = _submit(db, account, data)
        else:
            row = _row(db, owner, data.get("id"))
            key = row["id"]
            if action == "seen":
                db.execute("UPDATE magic_tasks SET seen=1 WHERE id=? AND seen=0", (key,))
            elif action == "discard":
                # Adopted copies have their own immutable asset references. The
                # delivered task remains charged and cannot be a cache hit.
                require(row["state"] == "Completed" and row["kind"] == "beautify",
                        "请先选择一张完成的美化图。", 409)
                if row["object_key"]:
                    db.execute("INSERT OR IGNORE INTO magic_task_trash VALUES(?)", (row["object_key"],))
                    db.execute("""UPDATE magic_tasks SET object_key=NULL,content_hash=NULL,result=NULL,
                                  stage='已放弃新图',seen=1,updated=?,bytes=0,subject='' WHERE id=?""",
                               (_now(), key))
            elif row["state"] in ACTIVE:
                _terminal(db, row, "Cancelled")
        return _response(db, owner, key)


def _folder(db):
    folder = magic_works.private_dir(db) / "tasks"
    folder.mkdir(mode=0o700, exist_ok=True)
    return folder


def _bytes(db, row):
    try:
        raw = (_folder(db) / row["object_key"]).read_bytes()
    except OSError:
        raise Invalid(503, "暂时无法取回这张画，请让家长检查作品备份。") from None
    require(hashlib.sha256(raw).hexdigest() == row["content_hash"], "新图校验未通过。", 503)
    return raw


def output(db, owner, taskid):
    row = _row(db, owner, taskid)
    require(row["state"] == "Completed" and row["object_key"], "没有可以使用的新图。", 404)
    metadata = {k: row[k] for k in ("kind", "style", "strength", "subject", "engine", "model")}
    return row["work"], row["version"], _bytes(db, row), metadata


def asset(db, owner, params):
    return "image/png", output(db, owner, params.get("id"))[2]


def erase(db, owner, work):
    """Invoked inside the source deletion transaction. File cleanup happens after commit."""
    rows = admin_console.rows(db, "SELECT * FROM magic_tasks WHERE owner=? AND work=?", (owner, work))
    for row in rows:
        if row["state"] in ACTIVE:
            _terminal(db, row, "Cancelled")
        if row["object_key"]:
            db.execute("INSERT OR IGNORE INTO magic_task_trash VALUES(?)", (row["object_key"],))
    db.execute("DELETE FROM magic_tasks WHERE owner=? AND work=?", (owner, work))


def pending(db, owner):
    rows = admin_console.rows(db, """SELECT * FROM magic_tasks WHERE owner=? AND state='Pending'
                                     AND expires>? ORDER BY updated""", (owner, _now()))
    return [_public(r) for r in rows]


def preview(db, owner, taskid):
    row = _row(db, owner, taskid)
    require(row["state"] == "Pending" and row["object_key"] and row["expires"] > _now(), "找不到待审图片。", 404)
    return "image/png", _bytes(db, row)


def _allowed(db, row):
    policy = magic_policy.settings(db, row["owner"])
    return policy[row["kind"]] and policy["revision"] == row["policy"] and (
        row["engine"] != "img2img" or (row["model"] == providers.checkpoint()
                                      and can_review(db, row["owner"])))


def review(db, owner, taskid, approved, actor):
    require(type(approved) is bool, "请确认审核结果。")
    with db:
        db.execute("BEGIN IMMEDIATE")
        magic_policy.granted(db, owner, actor, "review")
        row = _row(db, owner, taskid)
        require(row["state"] == "Pending" and row["expires"] > _now(), "待审任务已变化。", 409)
        if approved:
            require(_allowed(db, row), "授权已变化，请重新提交。", 403)
            _bytes(db, row)
        _terminal(db, row, "Completed" if approved else "Failed", "" if approved else "请调整画面后再试。")
        admin_console.audit(db, actor, "神笔马良审核", owner, "已通过" if approved else "未通过")
        return dict(items=pending(db, owner))


def cleanup(db):
    """Release stale reservations and collect only unreferenced private outputs."""
    now = _now()
    # Do not routinely write an empty queue. Other modules watch data_version.
    # Repair calls left by a killed worker or earlier versions, including
    # attempts whose source work was deleted. Recheck after obtaining the lock.
    stale = """status='running' AND NOT EXISTS (
        SELECT 1 FROM magic_tasks t WHERE t.id=magic_task_calls.task
        AND t.state='Running' AND t.lease>? AND t.expires>?)"""
    if db.execute("SELECT 1 FROM magic_task_calls WHERE " + stale + " LIMIT 1", (now, now)).fetchone():
        with db:
            db.execute("UPDATE magic_task_calls SET status='interrupted' WHERE " + stale, (now, now))
    candidates = admin_console.rows(db, """SELECT t.id FROM magic_tasks t LEFT JOIN magic_policy p ON p.owner=t.owner
        WHERE t.state IN ('Pending','Queued','Running') AND
              (t.expires<=? OR p.revision IS NULL OR t.policy!=p.revision OR
               (t.engine='img2img' AND (t.model!=? OR NOT EXISTS
                (SELECT 1 FROM magic_guardians g WHERE g.owner=t.owner AND g.scope='review'))))""",
        (now, providers.checkpoint()))
    for candidate in candidates:
        with db:
            db.execute("BEGIN IMMEDIATE")
            current = admin_console.rows(db, "SELECT * FROM magic_tasks WHERE id=?", (candidate["id"],))
            if current and current[0]["state"] in ACTIVE:
                if not _allowed(db, current[0]):
                    _terminal(db, current[0], "Cancelled", "授权已变化，已停止处理。")
                elif current[0]["expires"] <= now:
                    _terminal(db, current[0], "Expired", "等待时间已过，可以重新试一次。", True)
    keys = db.execute("SELECT object_key FROM magic_task_trash LIMIT 100").fetchall()
    if not keys:
        return
    folder = _folder(db)
    for key, in keys:
        try:
            (folder / key).unlink(missing_ok=True)
        except OSError:
            continue
        with db:
            db.execute("DELETE FROM magic_task_trash WHERE object_key=?", (key,))


def _orphans(db):
    """Crash between staging and publication. A live lease is at most five minutes."""
    for path in _folder(db).iterdir():
        if not re.fullmatch("[0-9a-f]{48}", path.name):
            continue
        try:
            if path.stat().st_mtime < time.time() - 86400 and not db.execute(
                    "SELECT 1 FROM magic_tasks WHERE object_key=?", (path.name,)).fetchone():
                path.unlink(missing_ok=True)
        except OSError:
            continue


def _claim(db):
    now = _now()
    query = """SELECT * FROM magic_tasks WHERE state IN ('Queued','Running') AND lease<=? AND expires>?
               AND NOT EXISTS (SELECT 1 FROM magic_tasks WHERE state='Running' AND lease>?)
               ORDER BY (kind='vision' OR created<?) DESC,created,rowid LIMIT 1"""
    # An empty poll must not grab the writer lock.
    if not db.execute(query, (now, now, now, now - 90)).fetchone():
        return None
    if os.getenv("MATHATLAS_MAGIC_GPU_LINK"):
        import magic_gpu_link
        # The bridge can be asleep for hours. Do not take a writer lock while
        # probing it or spend the child's attempt on an offline computer.
        if not magic_gpu_link.ready():
            label = "正在等家庭电脑连接，可以先离开"
            with db:
                db.execute("""UPDATE magic_tasks SET stage=?, lease=?, updated=?
                              WHERE state='Queued' AND lease<=? AND expires>?""",
                           (label, now + 15, now, now, now))
            return None
        now = _now()
    with db:
        db.execute("BEGIN IMMEDIATE")
        rows = admin_console.rows(db, query, (now, now, now, now - 90))
        if not rows:
            return None
        row = rows[0]
        if not _allowed(db, row):
            _terminal(db, row, "Cancelled", "设置已变化，请重新提交。")
            return None
        if row["attempt"] >= 3 or (row["state"] == "Running" and row["engine"] == "img2img"):
            _terminal(db, row, "Failed", "上一次绘图被中断，请检查家庭电脑后再试。", True)
            return None
        _interrupt_calls(db, row["id"])
        token = secrets.token_hex(24)
        db.execute("""UPDATE magic_tasks SET state='Running',lease=?,token=?,updated=?,stage=?,attempt=attempt+1
                      WHERE id=?""", (now + 300, token, now, STATES["Running"], row["id"]))
        return _row(db, row["owner"], row["id"])


class Stale(Exception):
    pass


def _live(db, row):
    now = _now()
    if not db.execute("""SELECT 1 FROM magic_tasks WHERE id=? AND token=? AND state='Running'
                         AND lease>? AND expires>?""", (row["id"], row["token"], now, now)).fetchone():
        raise Stale()
    if not _allowed(db, row):
        raise Stale()


def _call(db, row, stage, function, *, diffusion=False):
    uid = secrets.token_hex(12)
    model = row["model"] if diffusion else providers.MODEL
    with db:
        db.execute("BEGIN IMMEDIATE")
        _live(db, row)
        now = _now()
        db.execute("UPDATE magic_tasks SET stage=?,updated=?,lease=? WHERE id=?",
                   (stage, now, now + 300, row["id"]))
        db.execute("""INSERT INTO magic_task_calls(id,task,provider,model,stage,started,status)
                      VALUES(?,?,?,?,?,?,'running')""",
                   (uid, row["id"], "local-img2img" if diffusion else "ollama", model, stage, now))
    start = time.monotonic()
    meter, status = {}, "failed"
    try:
        result = function(meter)
        status = "ok"
        return result
    finally:
        with db:
            db.execute("""UPDATE magic_task_calls SET elapsed_ms=?,input_tokens=?,output_tokens=?,status=?
                          WHERE id=? AND status='running'""", (round((time.monotonic() - start) * 1000), meter.get("input"),
                                          meter.get("output"), status, uid))


def _render(db, row):
    raw = magic_works.image(db, row["owner"], row["work"], row["version"])
    native = row["engine"] == "img2img" and bool(os.getenv("MATHATLAS_MAGIC_DIFFUSERS")
                                               or os.getenv("MATHATLAS_MAGIC_GPU_LINK"))
    result = _call(db, row, "正在理解你的绘画",
                   lambda meter: providers.understand(raw, meter, style=row["style"], release=native))
    if row["kind"] == "vision":
        return result, None
    if row["engine"] == "img2img":
        im = _call(db, row, "家庭电脑正在重新绘制", lambda meter: providers.img2img(
            raw, row["style"], row["strength"], row["model"], plan=result), diffusion=True)
        result["tip"] = "本地模型重绘，原画仍在作品馆里。"
    else:
        _live(db, row)
        im = providers.palette(raw, result, row["style"], row["strength"])
        result["tip"] = "AI 选择了「" + result["palette"] + "」配色，家庭主机保留原来线条完成了本地调色。"
    png = providers.marked_png(im, row["engine"])
    _call(db, row, "正在检查新画", lambda meter: providers.understand(png, meter, check_only=True))
    return result, png


def _publish(db, row, result, png):
    path = None
    try:
        if png:
            magic_works.check_free_space(db, len(png))
            candidate = _folder(db) / secrets.token_hex(24)
            with candidate.open("xb") as output_file:
                path = candidate
                output_file.write(png)
                output_file.flush()
                os.fsync(output_file.fileno())
        with db:
            db.execute("BEGIN IMMEDIATE")
            _live(db, row)
            if png:
                magic_works.check_quota(db, row["owner"], len(png))
            db.execute("""UPDATE magic_tasks SET result=?,object_key=?,bytes=?,content_hash=? WHERE id=?""",
                       (json.dumps(result, ensure_ascii=False), path.name if path else None, len(png or b""),
                        hashlib.sha256(png).hexdigest() if png else None, row["id"]))
            if row["engine"] == "img2img":
                now = _now()
                db.execute("""UPDATE magic_tasks SET state='Pending',stage=?,lease=0,token=NULL,updated=?,expires=?
                              WHERE id=?""", (STATES["Pending"], now, now + 72 * 3600, row["id"]))
            else:
                _terminal(db, row, "Completed")
        path = None
    finally:
        if path:
            path.unlink(missing_ok=True)


def _fail(db, row, problem):
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT 1 FROM magic_tasks WHERE id=? AND token=?",
                          (row["id"], row["token"])).fetchone():
            return
        if not _allowed(db, row):
            _terminal(db, row, "Cancelled", "授权已变化，已停止处理。")
        elif isinstance(problem, providers.Rejected):
            _terminal(db, row, "Failed", "这张画需要再检查，请只保留适合小朋友的绘画，去掉个人信息。")
        elif isinstance(problem, Invalid):
            _terminal(db, row, "Failed", "作品馆空间不足，请先整理作品。" if problem.status == 507
                      else "暂时读不到原画，请先查看作品馆。", True)
        elif isinstance(problem, (ConnectionError, TimeoutError)) and row["attempt"] < 3 and row["engine"] != "img2img":
            now = _now()
            db.execute("""UPDATE magic_tasks SET state='Queued',stage=?,lease=?,updated=?,token=NULL WHERE id=?""",
                       ("等家庭电脑连上，再试一次", now + 5 * row["attempt"], now, row["id"]))
        elif not isinstance(problem, Stale):
            _terminal(db, row, "Failed", "家庭电脑没能完成，请检查模型服务后重试。", True)


def run_one(db):
    """Returns False when there is nothing ready. Safe across restarts."""
    row = _claim(db)
    if row is None:
        return False
    try:
        result, png = _render(db, row)
        _publish(db, row, result, png)
    except Exception as exc:
        # Do not log child input, model text, paths, credentials or personal details.
        if not isinstance(exc, (Stale, providers.Rejected)):
            logging.warning("Paintbrush worker: %s", type(exc).__name__)
        _fail(db, row, exc)
    return True


def main():
    import lan
    cli = argparse.ArgumentParser(description="家庭画室本地任务执行进程")
    cli.add_argument("--database", type=Path, required=True)
    cli.add_argument("--once", action="store_true", help="只尝试处理一项可运行任务")
    args = cli.parse_args()
    if os.getenv("MATHATLAS_MAGIC") != "1":
        cli.error("请在主机与执行进程启用 MATHATLAS_MAGIC=1。")
    if not args.database.is_file():
        cli.error("先由家庭主机初始化数据库。")
    with closing(lan.connect(args.database)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='magic_tasks'").fetchone():
            cli.error("此数据库未启用画室。")
        next_scan = 0
        while True:
            try:
                cleanup(db)
                if time.monotonic() >= next_scan:
                    _orphans(db)
                    magic_works.sweep(db)
                    next_scan = time.monotonic() + 3600
                ran = run_one(db)
            except (OSError, sqlite3.Error) as exc:
                if args.once:
                    raise
                logging.warning("Paintbrush queue: %s", type(exc).__name__)
                ran = False
            if args.once:
                return
            if not ran:
                time.sleep(1)


if __name__ == "__main__":
    main()
