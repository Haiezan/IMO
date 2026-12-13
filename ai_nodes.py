"""Household Ollama pool. Only deployment-configured loopback forwards are eligible."""
import io
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from pathlib import Path

import model_usage

HOST = "127.0.0.1"
CONFIG = Path(os.environ.get("MATHATLAS_AI_CONFIG") or Path(__file__).with_name("ai-nodes.json"))
SETTINGS = json.loads(CONFIG.read_text(encoding="utf-8-sig")) if CONFIG.is_file() else {}
LARGE = "qwen3.5:9b"


def http(port, path, data=None, *, timeout=2, limit=512_000, headers=None):
    # Even a misconfigured proxy or redirect must never receive a student's work.
    with closing(HTTPConnection(HOST, port, timeout=min(timeout, 2))) as conn:
        conn.connect()
        conn.sock.settimeout(timeout)
        conn.request("GET" if data is None else "POST", path, data,
                     {"Content-Type": "application/json", **(headers or {})})
        response = conn.getresponse()
        if response.status != 200:
            raise OSError(f"AI HTTP {response.status}")
        raw = response.read(limit + 1)
        if len(raw) > limit:
            raise ValueError("AI response too large")
        value = json.loads(raw)
        if not isinstance(value, dict):
            raise ValueError("Invalid AI response")
        return value


ERRORS = (OSError, HTTPException, ValueError, RecursionError)


class Node:
    def __init__(self, spec):
        self.name = spec["name"]
        self.port = spec["port"]
        if not isinstance(self.name, str) or not self.name or not 1024 <= self.port <= 65535:
            raise ValueError("Invalid AI node")
        self.models = set()
        self.online = False
        self.busy = False
        self.last_ok = self.failures = self.successes = 0
        self.cooldown = {}


class Pool:
    def __init__(self, specs):
        self.nodes = [Node(spec) for spec in specs]
        if not 1 <= len(self.nodes) <= 16 or any(
                len({getattr(n, key) for n in self.nodes}) != len(self.nodes) for key in ("name", "port")):
            raise ValueError("Expected 1–16 distinct AI nodes")
        self.lock = threading.Condition()
        self.probing = threading.Lock()
        self.checked = None
        self.last = None
        self.started = False

    def probe(self, node):
        try:
            tags = http(node.port, "/api/tags").get("models")
            if not isinstance(tags, list):
                raise ValueError
            models = {v["name"] for v in tags if isinstance(v, dict) and isinstance(v.get("name"), str)}
        except ERRORS:
            with self.lock:
                node.failures += 1
                node.successes = 0
                if node.failures >= 2:
                    node.online = False
            return
        with self.lock:
            node.models = models
            node.failures = 0
            node.successes += 1
            if self.checked is None or node.successes >= 2:
                node.online = True
            node.last_ok = int(time.time())

    def refresh(self, age=15):
        with self.probing:
            if self.checked is not None and time.monotonic() - self.checked < age:
                return
            with ThreadPoolExecutor(max_workers=len(self.nodes)) as workers:
                list(workers.map(self.probe, self.nodes))
            self.checked = time.monotonic()

    def start(self):
        with self.lock:
            if self.started:
                return
            self.started = True

        def heartbeat():
            while True:
                self.refresh(1)
                time.sleep(15)
        threading.Thread(target=heartbeat, name="ollama-health", daemon=True).start()

    def status(self):
        self.refresh(2)
        with self.lock:
            return dict(nodes=[dict(name=n.name, online=n.online, busy=n.busy, lastSeen=n.last_ok,
                                    models=sorted(n.models), failures=n.failures,
                                    cooling=[m for m,t in n.cooldown.items() if t > time.monotonic()])
                               for n in self.nodes], last=self.last)

    def reserve(self, models, tried, deadline):
        with self.lock:
            while time.monotonic() < deadline:
                candidates = [(n, m) for m in models for n in self.nodes
                              if n.online and m in n.models and (n, m) not in tried
                              and n.cooldown.get(m, 0) <= time.monotonic()]
                if not candidates:
                    break
                for n, m in candidates:
                    if not n.busy:
                        n.busy = True
                        return n, m, any(other is not n and not other.busy for other, _ in candidates)
                self.lock.wait(max(0, deadline-time.monotonic()))
        raise OSError("暂无可用的家庭模型")

    def chat(self, body, timeout, *, limit=4_000_000, alternatives=()):
        deadline = time.monotonic() + timeout
        self.refresh()
        tried = set()
        models = (body["model"], *alternatives)
        while True:
            n, m, spare = self.reserve(models, tried, deadline)
            tried.add((n, m))
            started = time.monotonic()
            try:
                model_usage.route(n.name, m)
                payload = json.dumps({**body, "model": m}, ensure_ascii=False).encode()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError
                # Reserve part of the original deadline for a second live machine.
                budget = remaining * 0.65 if spare and len(tried) == 1 else remaining
                result = http(n.port, "/api/chat", payload, timeout=budget, limit=limit)
                message = result.get("message")
                if (not isinstance(message, dict) or not isinstance(message.get("content"), str)
                        or (not message["content"].strip() and result.get("done_reason") != "length")):
                    raise ValueError("Invalid Ollama reply")
                with self.lock:
                    self.last = dict(name=n.name, model=m, at=int(time.time()))
                info = model_usage.current.get()
                if info is not None:
                    info["received"] = True
                return {**result, "model": m}
            except ERRORS as exc:
                with self.lock:
                    n.cooldown[m] = time.monotonic() + 30
                    if isinstance(exc, (TimeoutError, ConnectionError)):
                        tried.update((n, model) for model in models)
                model_usage.route_failed(n.name, m, started)
                if time.monotonic() >= deadline:
                    raise OSError("家庭模型响应超时") from exc
            finally:
                with self.lock:
                    n.busy = False
                    self.lock.notify_all()

    def open(self, request, timeout):
        return io.BytesIO(json.dumps(self.chat(json.loads(request.data), timeout)).encode())


POOL = Pool(SETTINGS["nodes"]) if SETTINGS else None
