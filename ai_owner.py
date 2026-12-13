"""Signed subscription bridge for confirmed catalog lessons and their follow-ups."""
import argparse
import hashlib
import hmac
import json
import secrets
import shutil
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import ai_nodes
import model_usage

OWNER = ai_nodes.SETTINGS.get("owner")
SLOT = threading.Lock()
NONCES = {}
LOCK = threading.Lock()


def sign(key, data):
    return hmac.new(key, data, hashlib.sha256).hexdigest()


def remote(action, question=None, *, model=None, followup=None):
    if not OWNER:
        raise OSError("Subscription host not configured")
    key = Path(OWNER["keyFile"]).read_bytes()
    if len(key) != 32:
        raise ValueError("Invalid bridge configuration")
    message = dict(action=action, id=question, stamp=int(time.time()), nonce=secrets.token_hex(16))
    if model is not None:
        message["model"] = model
    if followup is not None:
        message["followup"] = followup
    data = json.dumps(message, ensure_ascii=False).encode()
    try:
        reply = ai_nodes.http(OWNER["port"], "/owner", data,
                              timeout={"status": 3, "limits": 16, "lesson": 190, "card": 190, "ask": 190}[action],
                              headers={"X-Signature": sign(key, data)})
        body = reply["body"].encode()
        if not hmac.compare_digest(sign(key, data + body), reply["signature"]):
            raise ValueError
        return json.loads(body)
    except (*ai_nodes.ERRORS, KeyError, TypeError, AttributeError) as exc:
        raise OSError("Subscription host unavailable") from exc


def status():
    if not OWNER:
        return None
    try:
        info = remote("status")
        return dict(name=OWNER["name"], online=True, **info)
    except (ValueError, OSError):
        return dict(name=OWNER["name"], online=False)


def lesson(db, who, qid):
    import explanation
    if not OWNER or not isinstance(qid, str) or qid not in explanation.paper_questions():
        return 400, {"error": "请选择题库内的试题。"}
    if not SLOT.acquire(False):
        return 429, {"error": "已有订阅讲解正在生成，请稍后再试。"}
    try:
        with model_usage.account_scope(db, who, "家长订阅讲解", qid, track=True), \
                model_usage.attempt("codex", explanation.CODEX_MODEL) as usage:
            model_usage.route(OWNER["name"], explanation.CODEX_MODEL)
            result = remote("lesson", qid)
            usage.update(result.pop("counts", {}))
            usage["status"] = "ok"
            return 200, result
    except (ValueError, OSError):
        return 503, {"error": "订阅讲解暂不可用，请核对主机连接、登录和额度。"}
    finally:
        SLOT.release()


def student_models(qid):
    import explanation
    if OWNER and OWNER.get("studentLessons") is True and qid in explanation.paper_questions():
        return explanation.SUBSCRIPTION_MODELS
    return ()


def student_card(qid, model, *, followup=None):
    if model not in student_models(qid):
        return 403, {"error": "此题未开放订阅讲解。"}
    if not SLOT.acquire(False):
        return 429, {"error": "已有订阅讲解正在生成，请稍后再试。"}
    try:
        with model_usage.attempt("codex", model) as usage:
            model_usage.route(OWNER["name"], model)
            if followup is None:
                result = remote("card", qid, model=model)
            else:
                result = remote("ask", qid, model=model, followup=followup)
            if result.get("model") != model or result.get("provider") != "codex" or not result.get("text"):
                raise ValueError
            usage.update(result.pop("counts", {}))
            usage["status"] = "ok"
            return 200, result
    except (ValueError, OSError):
        return 503, {"error": "订阅讲解暂不可用，请检查订阅主机、登录和额度，或选择家庭 AI。"}
    finally:
        SLOT.release()


def valid_followup(data):
    def text(value, limit):
        return isinstance(value, str) and 0 < len(value.strip()) and len(value) <= limit
    if not isinstance(data, dict) or set(data) != {"原讲解", "所问步骤", "已有问答", "本次追问"}:
        return False
    prior = data["已有问答"]
    return (text(data["原讲解"], 6500) and text(data["所问步骤"], 2400)
            and text(data["本次追问"], 600) and isinstance(prior, list) and len(prior) <= 4
            and all(isinstance(t, dict) and set(t) == {"问", "答"} and
                    text(t["问"], 600) and text(t["答"], 650) for t in prior))


def dispatch(action, qid, model=None, followup=None):
    if action == "ask":
        if not valid_followup(followup):
            raise ValueError
    elif followup is not None:
        raise ValueError
    if action == "status":
        import explanation
        return dict(installed=bool(shutil.which("codex")), busy=SLOT.locked(),
                    cardModels=explanation.SUBSCRIPTION_MODELS, followups=True)
    if action == "limits":
        return dict(windows=model_usage.local_limits())
    if action not in ("lesson", "card", "ask") or not isinstance(qid, str):
        raise ValueError
    import explanation
    if action in ("card", "ask"):
        if model not in explanation.SUBSCRIPTION_MODELS:
            raise ValueError
    elif model is not None:
        raise ValueError
    q = explanation.paper_questions().get(qid)
    if not q or not SLOT.acquire(False):
        raise ValueError
    try:
        # Image paths, lesson instructions and original questions stay host-controlled.
        keys = ("grade","text","topic","options")
        if action == "lesson":
            keys += ("answer","explanation")
        payload = {k: q[k] for k in keys if k in q}
        guide = explanation.CARD_GUIDE if action == "card" else explanation.GUIDE
        if action == "ask":
            payload["追问材料"] = followup
            guide = explanation.ASK_GUIDE
        counts = {}
        code, reply = explanation.codex_solution(q.get("images", []), json.dumps(payload, ensure_ascii=False),
                                                 guide=guide,
                                                 counts=counts, model=model or explanation.CODEX_MODEL)
        if code != 200:
            raise OSError
        return dict(**reply, counts=counts)
    finally:
        SLOT.release()


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        self.connection.settimeout(5)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.path != "/owner" or not 0 < size <= 96 * 1024:
                raise ValueError
            raw = self.rfile.read(size)
            key = self.server.key
            if not hmac.compare_digest(sign(key, raw), self.headers.get("X-Signature", "")):
                raise ValueError
            msg = json.loads(raw)
            now = time.time()
            if abs(now - msg["stamp"]) > 60:
                raise ValueError
            with LOCK:
                for nonce in list(NONCES):
                    if NONCES[nonce] < now:
                        del NONCES[nonce]
                if msg["nonce"] in NONCES:
                    raise ValueError
                NONCES[msg["nonce"]] = now + 125
            body = json.dumps(dispatch(msg["action"], msg["id"], msg.get("model"), msg.get("followup")),
                              ensure_ascii=False).encode()
            data = json.dumps(dict(body=body.decode(), signature=sign(key, raw + body))).encode()
        except (OSError, ValueError, KeyError, TypeError):
            self.send_error(503)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--key-file", type=Path, required=True)
    parser.add_argument("--port", type=int, default=19435)
    args = parser.parse_args()
    with ThreadingHTTPServer((ai_nodes.HOST, args.port), Handler) as server:
        server.key = args.key_file.read_bytes()
        if len(server.key) != 32:
            raise ValueError("Expected a 32-byte bridge key")
        server.serve_forever()
