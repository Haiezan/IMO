"""Loopback worker for Windows SAPI voices and configured online voices."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import groupby
import json
import os
import subprocess

import host_speech


def worker_voices():
    voices = {key:token for key, token in host_speech.installed_voices().items()
              if key[0] == "zh-CN" and token.startswith("HKEY_LOCAL_MACHINE\\")}
    if host_speech.edge_tts is not None and host_speech.FFMPEG:
        for model in host_speech.configured_home_voices():
            if model in host_speech.ONLINE_VOICES:
                lang, _ = host_speech.ONLINE_VOICES[model]
                voices[lang, model] = "edge:" + model
    return voices


def prepare_job(data):
    job = host_speech.prepare(data, worker_voices(), require_voice=True)
    # Send adjacent sentences at the same speed together, keeping actual pauses intact.
    combined = []
    for (token, rate), items in groupby(job, lambda item: item[:2]):
        if token in host_speech.EDGE_MODELS:
            combined.append((token, rate, "\n".join(text for _, _, text in items)))
        else:
            combined.extend(items)
    return tuple(combined)


class VoiceHandler(BaseHTTPRequestHandler):
    timeout = 6

    def log_message(self, *args):
        pass

    def reply(self, status, audio=b""):
        self.send_response(status)
        self.send_header("Content-Length", str(len(audio)))
        if audio:
            self.send_header("Content-Type", "audio/wav")
        self.end_headers()
        if audio:
            self.wfile.write(audio)

    def do_GET(self):
        if (self.headers.get_all("Host") != [f"127.0.0.1:{self.server.server_port}"]
                or "Origin" in self.headers or "Sec-Fetch-Site" in self.headers):
            return self.reply(403)
        if self.path != "/health":
            return self.reply(404)
        body = json.dumps({"voices":[name for lang,name in worker_voices()]}).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if (self.headers.get_all("Host") != [f"127.0.0.1:{self.server.server_port}"]
                or "Origin" in self.headers or "Sec-Fetch-Site" in self.headers):
            return self.reply(403)
        if self.path != "/speak":
            return self.reply(404)
        if self.headers.get_all("Content-Type") != ["application/json"]:
            return self.reply(415)
        sizes = self.headers.get_all("Content-Length", [])
        if (len(sizes) != 1 or not sizes[0].isascii() or not sizes[0].isdigit()
                or len(sizes[0]) > 5 or not 0 < int(sizes[0]) <= 32768 or "Transfer-Encoding" in self.headers):
            return self.reply(400)
        if not host_speech.WORKERS.acquire(blocking=False):
            return self.reply(429)
        try:
            data = json.loads(self.rfile.read(int(sizes[0])))
            job = prepare_job(data)
            audio = host_speech.render_wav(job)
        except (ValueError, RecursionError):
            return self.reply(400)
        except (OSError, subprocess.SubprocessError):
            return self.reply(503)
        finally:
            host_speech.WORKERS.release()
        self.reply(200, audio)


if __name__ == "__main__":
    if os.name != "nt":
        raise SystemExit("The home speech worker requires Windows SAPI.")
    with ThreadingHTTPServer(("127.0.0.1", host_speech.HOME_PORT), VoiceHandler) as server:
        server.serve_forever()
