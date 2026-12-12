"""Private paintbrush RPC over a local SSH forward. No account data or model prompts.

One request per connection. Both peers prove knowledge of the configured key
before any drawing crosses the socket. SSH provides transport confidentiality.
"""
import base64
import hmac
import io
import json
import os
from pathlib import Path
import re
import secrets
import socket

import magic_diffusion as diffusion
import magic_providers as providers

ENV = "MATHATLAS_MAGIC_GPU_LINK"
ADDRESS = ("127.0.0.1", 18786)
MAX_FRAME = 3 * 1024 * 1024  # 768-square RGB PNG, base64 and bounded metadata
DOMAIN = b"IMO-paintbrush-v1/"


def enabled():
    return bool(os.environ.get(ENV))


def key_file(path):
    try:
        with Path(path).open("rb") as f:
            value = f.read(128)
        if re.fullmatch(rb"[a-fA-F0-9]{64}(?:\r?\n)?", value):
            return bytes.fromhex(value.decode("ascii").strip())
    except (OSError, ValueError):
        pass
    raise providers.Unavailable()


def _require(ok):
    if not ok:
        raise providers.Unavailable()


def _read(sock, size):
    buf = bytearray(size)
    view = memoryview(buf)
    while view:
        received = sock.recv_into(view)
        _require(received > 0)
        view = view[received:]
    return bytes(buf)


def _prove(sock, key, role, prefix=b""):
    nonce = secrets.token_bytes(32)
    sock.sendall(nonce + hmac.digest(key, DOMAIN + role + prefix + nonce, "sha256"))
    return prefix + nonce


def _verify(sock, key, role, prefix=b""):
    nonce, proof = _read(sock, 32), _read(sock, 32)
    expected = hmac.digest(key, DOMAIN + role + prefix + nonce, "sha256")
    _require(hmac.compare_digest(proof, expected))
    return prefix + nonce


def send_frame(sock, key, label, value):
    body = json.dumps(value, separators=(",", ":")).encode("ascii")
    _require(len(body) <= MAX_FRAME)
    tag = hmac.digest(key, DOMAIN + label + body, "sha256")
    sock.sendall(len(body).to_bytes(4, "big") + tag + body)


def receive_frame(sock, key, label):
    size = int.from_bytes(_read(sock, 4), "big")
    _require(0 < size <= MAX_FRAME)
    tag, body = _read(sock, 32), _read(sock, size)
    _require(hmac.compare_digest(tag, hmac.digest(key, DOMAIN + label + body, "sha256")))
    value = json.loads(body)
    _require(type(value) is dict)
    return value


def accept(sock, key):
    return _prove(sock, key, b"host", _verify(sock, key, b"client"))


def _call(command):
    key = key_file(os.getenv(ENV, ""))
    try:
        with socket.create_connection(ADDRESS, timeout=4) as sock:
            session = _verify(sock, key, b"host", _prove(sock, key, b"client"))
            if command["op"] != "ready":
                sock.settimeout(245)  # stay inside the task's 300-second stage lease
            send_frame(sock, key, b"in" + session, command)
            result = receive_frame(sock, key, b"out" + session)
    except (OSError, ValueError, RecursionError):
        raise providers.Unavailable() from None
    if result == {"status": "rejected"}:
        raise providers.Rejected()
    _require(result.get("status") == "ok")
    return result


def ready():
    if not enabled():
        return False
    try:
        return _call({"op": "ready"}) == dict(status="ok", vision=providers.MODEL, model=diffusion.MODEL)
    except (providers.Unavailable, providers.Rejected):
        return False


def _png(image, side):
    _require(1 <= image.width <= side and 1 <= image.height <= side and image.mode == "RGB")
    clean = image.copy()
    clean.info.clear()
    buf = io.BytesIO()
    clean.save(buf, "PNG")
    return buf.getvalue()


def unpack_image(value, side):
    from PIL import Image
    _require(isinstance(value, str) and len(value) <= MAX_FRAME)
    with Image.open(io.BytesIO(base64.b64decode(value, validate=True)), formats=["PNG"]) as picture:
        _require(max(picture.size) <= side and picture.n_frames == 1 and picture.mode == "RGB")
        result = picture.copy()
        result.info.clear()
        return result


def pack_image(image, side):
    return base64.b64encode(_png(image, side)).decode("ascii")


def _subject(plan):
    _require(isinstance(plan, dict) and type(plan.get("uncertain")) is bool)
    guess = plan.get("guess")
    _require(guess == "不确定" if plan["uncertain"] else guess in providers.SUBJECTS and guess != "看不清")
    return dict(guess=guess, uncertain=plan["uncertain"])


def vision_result(result, check_only):
    if check_only:
        _require(result is None)
        return None
    safe = _subject(result)
    other = result.get("alternative")
    _require(other == "" or other in providers.SUBJECTS)
    safe["alternative"] = other
    for field, choices in (("colors", providers.COLORS), ("features", providers.FEATURES)):
        items = result.get(field)
        _require(type(items) is list and len(items) <= 3 and all(x in choices for x in items))
        safe[field] = items
    _require(isinstance(result.get("palette"), str) and result["palette"] in providers.PALETTES)
    safe["palette"] = result["palette"]
    # Recreate the two local hints. Never transmit free-form model text.
    safe["tip"] = "它可以是你想象的新伙伴。" if safe["uncertain"] else "你可以改成自己喜欢的名字。"
    return safe


def token_counts(values):
    _require(isinstance(values, dict))
    out = {}
    for key in ("input", "output"):
        if key in values:
            n = values[key]
            _require(type(n) is int and 0 <= n <= 2_000_000)
            out[key] = n
    return out


def understand(raw, meter, *, check_only=False, style="hand", release=False):
    _require(type(check_only) is bool and type(release) is bool and style in providers.STYLES)
    image = pack_image(providers.image(raw, 640), 640)
    answer = _call(dict(op="vision", image=image, check_only=check_only, style=style, release=release))
    _require(set(answer) == {"status", "result", "tokens"})
    result = vision_result(answer["result"], check_only)
    meter.update(token_counts(answer["tokens"]))
    return result


def generate(source, style, strength, plan):
    _require(style in providers.STYLES and strength in providers.STRENGTHS)
    answer = _call(dict(op="generate", image=pack_image(source, 768), style=style,
                        strength=strength, plan=_subject(plan), model=diffusion.MODEL))
    _require(set(answer) == {"status", "image"})
    image = unpack_image(answer["image"], 768)
    _require(image.size == source.size)
    return image
