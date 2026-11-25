"""Run the local practice site, including its authenticated Codex report service."""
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
        if self.path != "/api/report":
            return self.reply(404, {})
        port = self.server.server_address[1]
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        if self.headers.get("Host") not in hosts or self.headers.get("Origin") not in {f"http://{h}" for h in hosts}:
            return self.reply(403, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            assert 0 < size <= 3000
            payload = json.loads(self.rfile.read(size))
            grade, rows = payload["grade"], payload["topics"]
            assert type(grade) is int and 1 <= grade <= 8 and 0 < len(rows) <= 6
            summary = []
            for row in rows:
                name, n, wrong = row["topic"], row["total"], row["wrong"]
                assert name in TOPICS and type(n) is int and type(wrong) is int and 0 <= wrong <= n <= 1000000
                summary.append(f"{name}：练习{n}次，其中答错{wrong}次")
        except (AssertionError, KeyError, ValueError, TypeError):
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
