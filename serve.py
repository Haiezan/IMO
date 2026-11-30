"""Run the local practice site, including its authenticated Codex report service."""
import re
import sqlite3
from contextlib import closing
import review_cards
import oral
from explanation import explain
from ink_recognition import recognize_ink
import json
import os
import shutil
import subprocess
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "dist" / "client"
TOPICS = {"计算巧解", "几何图形", "计数与组合", "数论规律", "逻辑推理", "应用问题"}
SLOT = threading.BoundedSemaphore(1)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def reply(self, code, value):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path not in ("/api/report", "/api/review-card", "/api/handwriting", "/api/explain", "/api/oral"):
            return self.reply(404, {})
        port = self.server.server_address[1]
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        host = self.headers.get("Host")
        if host not in hosts or self.headers.get("Origin") != f"http://{host}":
            return self.reply(403, {})
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            limit = {"/api/oral": 3_000_000, "/api/report": 3000}.get(self.path, 35000)
            if not 0 < size <= limit:
                return self.reply(413, {})
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload, dict):
                return self.reply(400, {})
            if self.path in ("/api/oral","/api/review-card"):
                owner = self.headers.get("X-Review-Profile", "")
                if not re.fullmatch(r"[a-zA-Z0-9-]{32,64}", owner):
                    return self.reply(400, {})
                folder = Path(os.getenv("LOCALAPPDATA", Path.home())) / "MathAtlas"
                folder.mkdir(parents=True, exist_ok=True)
                with closing(sqlite3.connect(folder / "single-review.sqlite3", timeout=15)) as db:
                    if self.path == "/api/oral":
                        db.executescript(oral.SCHEMA)
                        return self.reply(*oral.handle(db, owner, payload.get("grade"), payload))
                    db.executescript(review_cards.SCHEMA)
                    return self.reply(*review_cards.handle(db, owner, payload))
            if self.path == "/api/explain":
                return self.reply(*explain(payload))
            if self.path == "/api/handwriting":
                return self.reply(*recognize_ink(payload))
            grade, rows = payload["grade"], payload["topics"]
            if type(grade) is not int or not 1 <= grade <= 8 or not isinstance(rows, list) or not 1 <= len(rows) <= 6:
                return self.reply(400, {})
            summary = []
            for row in rows:
                name, n, wrong = row["topic"], row["total"], row["wrong"]
                if name not in TOPICS or type(n) is not int or type(wrong) is not int or not 0 <= wrong <= n <= 1000000:
                    return self.reply(400, {})
                summary.append(f"{name}：练习{n}次，其中答错{wrong}次")
        except (KeyError, ValueError, TypeError, RecursionError):
            return self.reply(400, {})
        if not SLOT.acquire(blocking=False):
            return self.reply(429, {})
        try:
            cli = shutil.which("codex.exe") or shutil.which("codex")
            if not cli:
                return self.reply(503, {})
            prompt = f"你是{grade}年级的奥数辅导老师。根据以下学习记录，用简体中文为学生写一份约150字的学习报告，概括观察，点出值得巩固的知识点，给出两个可操作的练习步骤。样本少时说明样本量。只使用所给统计，不虚构具体题目、错误原因或天数。仅输出报告正文，不使用工具。\n" + "\n".join(summary)
            with tempfile.TemporaryDirectory() as temp:
                out = Path(temp) / "response.txt"
                args = [cli, "exec", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check", "-s", "read-only", "-o", str(out), "-"]
                proc = subprocess.run(args, input=prompt.encode(), cwd=temp, stdout=subprocess.DEVNULL,
                                      stderr=subprocess.DEVNULL, timeout=150, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if proc.returncode or not out.exists():
                    return self.reply(503, {})
                self.reply(200, {"text": out.read_text(encoding="utf-8").strip()})
        except (OSError, subprocess.TimeoutExpired):
            self.reply(503, {})
        finally:
            SLOT.release()


if __name__ == "__main__":
    port = int(os.getenv("MATH_ATLAS_PORT", "8765"))
    print(f"http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
