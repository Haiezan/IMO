"""Account-scoped provider attempts and provider-reported usage."""
import uuid
import json
import os
import shutil
import subprocess
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar

scope = ContextVar("usage_scope", default=None)
current = ContextVar("model_attempt", default=None)


def route(name, model):
    info = current.get()
    if info is not None:
        info.update(machine=name, actual=model)


def route_failed(name, model, started):
    info = current.get()
    if info is not None:
        info.setdefault("failures", []).append((name, model, round((time.monotonic()-started)*1000)))


SCHEMA = """
CREATE TABLE IF NOT EXISTS model_calls (
    id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), feature TEXT NOT NULL,
    provider TEXT NOT NULL, model TEXT NOT NULL, finished INTEGER NOT NULL, elapsed_ms INTEGER NOT NULL,
    status TEXT NOT NULL, input_tokens INTEGER, output_tokens INTEGER, cached_tokens INTEGER
);
CREATE TABLE IF NOT EXISTS model_machines (
    call_id INTEGER PRIMARY KEY REFERENCES model_calls(id) ON DELETE CASCADE, machine TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS model_calls_finished ON model_calls(finished);
"""


@contextmanager
def account_scope(db, owner, feature, question=None, *, track=False):
    token = scope.set((db, owner, feature, uuid.uuid4().hex if track else None, question if isinstance(question,str) else None))
    try:
        yield
    finally:
        scope.reset(token)


@contextmanager
def attempt(provider, model):
    start = time.monotonic()
    info = {"status": "failed"}
    token = current.set(info)
    try:
        yield info
    finally:
        current.reset(token)
        if scope.get():
            db, owner, feature, batch, question = scope.get()
            counts = [info.get(k) for k in ("input", "output", "cached")]
            counts = [n if type(n) is int and 0 <= n < 2**63 else None for n in counts]
            failures = info.get("failures", [])
            elapsed = round((time.monotonic()-start)*1000)
            records = [(name, m, ms, "failed", (None, None, None)) for name,m,ms in failures]
            if not failures or info["status"] != "failed" or info.get("received"):
                records.append((info.get("machine"), info.get("actual", model),
                                max(0, elapsed-sum(f[2] for f in failures)), info["status"], counts))
            with db:
                for machine, actual, ms, status, totals in records:
                    cursor = db.execute("""INSERT INTO model_calls(owner,feature,provider,model,finished,elapsed_ms,status,
                        input_tokens,output_tokens,cached_tokens) VALUES(?,?,?,?,?,?,?,?,?,?)""",
                        (owner, feature, provider, actual, int(time.time()), ms, status, *totals))
                    if machine:
                        db.execute("INSERT INTO model_machines VALUES(?,?)", (cursor.lastrowid, machine))
                    if batch:
                        db.execute("INSERT INTO call_links VALUES(?,?,?)",(cursor.lastrowid,batch,question))


def codex_counts(events):
    for line in reversed((events or b"").splitlines()):
        try:
            row = json.loads(line)
        except (ValueError, UnicodeError):
            continue
        if isinstance(row, dict) and row.get("type") == "turn.completed":
            usage = row.get("usage")
            if isinstance(usage, dict):
                return dict(input=usage.get("input_tokens"), output=usage.get("output_tokens"),
                            cached=usage.get("cached_input_tokens"))
    return {}


def overview(db, days):
    since = int(time.time()) - days * 86400 if days else 0
    metrics = """COUNT(c.id) AS calls, COUNT(CASE WHEN status='failed' THEN 1 END) AS failed,
        COUNT(CASE WHEN status='truncated' THEN 1 END) AS truncated,
        SUM(input_tokens) AS input, SUM(output_tokens) AS output, SUM(cached_tokens) AS cached,
        COUNT(input_tokens) AS inputKnown, COUNT(output_tokens) AS outputKnown, COUNT(cached_tokens) AS cachedKnown"""
    def rows(query):
        cursor = db.execute(query, (since,))
        keys = [d[0] for d in cursor.description]
        return [dict(zip(keys, row)) for row in cursor]
    return {
        "total": rows(f"SELECT {metrics} FROM model_calls c WHERE finished>=?")[0],
        "accounts": rows(f"""SELECT u.name, {metrics} FROM users u LEFT JOIN model_calls c
            ON c.owner=u.id AND finished>=? GROUP BY u.id ORDER BY calls DESC,u.name"""),
        "models": rows(f"""SELECT provider,model,{metrics} FROM model_calls c WHERE finished>=?
            GROUP BY provider,model ORDER BY calls DESC"""),
        "recent": rows("""SELECT u.name,feature,model,status,finished,elapsed_ms,input_tokens AS input,
            output_tokens AS output,cached_tokens AS cached FROM model_calls c JOIN users u ON u.id=c.owner
            WHERE finished>=? ORDER BY finished DESC,c.id DESC LIMIT 30""")}


def subscription_limits():
    import ai_nodes
    if ai_nodes.POOL:
        from ai_owner import remote
        return remote("limits")["windows"]
    return local_limits()


def local_limits():
    cli = shutil.which("codex.exe") or shutil.which("codex")
    if not cli:
        raise ValueError("Codex CLI unavailable")
    env = os.environ.copy()
    for key in ("OPENAI_API_KEY", "CODEX_API_KEY"):
        env.pop(key, None)
    with subprocess.Popen([cli, "app-server", "--stdio"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, env=env, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)) as proc:
        timer = threading.Timer(12, proc.kill)
        timer.start()
        def send(message):
            proc.stdin.write(json.dumps(message).encode() + b"\n")
            proc.stdin.flush()
        try:
            send(dict(id=1, method="initialize", params=dict(clientInfo=dict(name="math_atlas", version="1"))))
            for line in proc.stdout:
                row = json.loads(line)
                if row.get("id") == 1 and "result" in row:
                    send(dict(method="initialized"))
                    send(dict(id=2, method="account/rateLimits/read", params={}))
                elif row.get("id") == 2:
                    limits = row.get("result", {}).get("rateLimits") or {}
                    windows = [{k: w.get(k) for k in ("windowDurationMins","usedPercent","resetsAt")}
                               for w in (limits.get("primary"), limits.get("secondary"))
                               if isinstance(w,dict) and isinstance(w.get("usedPercent"),(int,float))]
                    if windows:
                        return windows
                    break
                elif "error" in row:
                    break
        finally:
            timer.cancel()
            proc.kill()
    raise ValueError("Quota unavailable")
