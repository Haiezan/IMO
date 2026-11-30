"""Synthesize a batch of bilingual practice text with the Windows host's voices."""
from array import array
import asyncio
from functools import lru_cache
from io import BytesIO
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import wave
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

try:
    import edge_tts
    from aiohttp import ClientError
except ImportError:
    edge_tts = None  # Offline Windows voices remain available on other installations.

RATE = 22050
WORKERS = threading.BoundedSemaphore(2)
SCRIPT = Path(__file__).with_name("host-speech.ps1")
XIAOXIAO = "Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)"
XIAOXIAO_MODEL = "zh-CN-XiaoxiaoNeural"
EDGE_XIAOXIAO = "edge:" + XIAOXIAO_MODEL
FFMPEG = shutil.which("ffmpeg")


@lru_cache(maxsize=1)
def installed_voices():
    if os.name != "nt":
        return {}
    import winreg
    voices = {}
    for category in ("Speech_OneCore", "Speech"):
        base = rf"SOFTWARE\Microsoft\{category}\Voices\Tokens"
        try:
            tokens = winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, base)
        except FileNotFoundError:
            continue
        models = {}
        with tokens:
            for i in range(winreg.QueryInfoKey(tokens)[0]):
                token = winreg.EnumKey(tokens, i)
                try:
                    with winreg.OpenKey(tokens, token + r"\Attributes") as attributes:
                        name = winreg.QueryValueEx(attributes, "Name")[0].removesuffix(" Desktop")
                        lcid = winreg.QueryValueEx(attributes, "Language")[0].split(";")[0]
                    with winreg.OpenKey(tokens, token) as entry:
                        try:
                            model = winreg.QueryValueEx(entry, "VoicePath")[0].lower()
                        except FileNotFoundError:
                            model = token.lower()
                except FileNotFoundError:
                    continue
                lang = {"804":"zh-CN", "409":"en-US"}.get(lcid.lower().lstrip("0"))
                if lang and ((lang, model) not in models or model.endswith(name.split()[-1].lower())):
                    # Some Windows images register two display names for the same voice data.
                    models[lang, model] = (name, token)
        for (lang, _), (name, token) in models.items():
            voices.setdefault((lang, name), "HKEY_LOCAL_MACHINE\\" + base + "\\" + token)
    return voices


def voice_tokens():
    tokens = dict(installed_voices())
    if os.environ.get("SPEECH_KEY") and re.fullmatch(r"[a-z0-9-]+", os.getenv("SPEECH_REGION", "")):
        tokens["zh-CN", XIAOXIAO] = XIAOXIAO_MODEL
    elif edge_tts is not None and FFMPEG:
        tokens["zh-CN", XIAOXIAO] = EDGE_XIAOXIAO
    return tokens


def choices():
    tokens = voice_tokens()
    defaults = {"zh-CN":XIAOXIAO if ("zh-CN", XIAOXIAO) in tokens else "Microsoft Huihui", "en-US":"Microsoft Zira"}
    return [{"lang":lang, "name":name} for lang, name in sorted(
        tokens, key=lambda entry: (entry[0], entry[1] != defaults[entry[0]], entry[1]))]


def prepare(data):
    chunks = data.get("chunks")
    if not isinstance(chunks, list) or not 1 <= len(chunks) <= 64:
        raise ValueError
    available = choices()
    tokens = voice_tokens()
    job = []
    length = 0
    for item in chunks:
        if not isinstance(item, dict):
            raise ValueError
        if item.get("pauseMs") == 500:
            job.append((None, 0, ""))
            continue
        lang, name, text = item.get("lang"), item.get("voice", ""), item.get("text")
        speed = item.get("rate", 1)
        if (lang not in ("zh-CN", "en-US") or not isinstance(name, str) or
                not isinstance(text, str) or not text.strip() or len(text) > 200 or
                type(speed) not in (int, float) or not 0.75 <= speed <= 1.25):
            raise ValueError
        length += len(text)
        names = [v["name"] for v in available if v["lang"] == lang]
        if not names:
            raise OSError("Missing host voice")
        if name not in names:
            name = names[0]
        job.append((tokens[lang, name], round(10 * math.log2(speed)), text))
    if not 0 < length <= 1800:
        raise ValueError
    return tuple(job)


def trim(pcm, gap_before, gap_after):
    samples = array("h", pcm)
    first = next((i for i, s in enumerate(samples) if abs(s) > 70), len(samples))
    last = next((i for i, s in enumerate(reversed(samples)) if abs(s) > 70), len(samples))
    start = max(0, first - (0 if gap_before else RATE // 50))
    end = min(len(samples), len(samples) - last + (0 if gap_after else RATE // 10))
    return samples[start:end].tobytes()


def xiaoxiao_pcm(text, rate):
    root = ET.Element("speak", {"version":"1.0", "xml:lang":"zh-CN", "xmlns":"http://www.w3.org/2001/10/synthesis"})
    voice = ET.SubElement(root, "voice", {"name":XIAOXIAO_MODEL})
    ET.SubElement(voice, "prosody", {"rate":f"{round(100*(2**(rate/10)-1)):+d}%"}).text = text
    region = os.environ["SPEECH_REGION"]
    req = Request(f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
                  data=ET.tostring(root, encoding="utf-8"),
                  headers={"Ocp-Apim-Subscription-Key":os.environ["SPEECH_KEY"], "Content-Type":"application/ssml+xml",
                           "X-Microsoft-OutputFormat":"raw-22050hz-16bit-mono-pcm", "User-Agent":"MathAtlas"})
    with urlopen(req, timeout=12) as response:
        pcm = response.read()
    if not pcm or len(pcm) % 2:
        raise OSError("Invalid speech audio")
    return pcm


async def edge_mp3(text, rate):
    speech = edge_tts.Communicate(text, XIAOXIAO_MODEL, rate=f"{round(100*(2**(rate/10)-1)):+d}%")
    audio = bytearray()
    async for packet in speech.stream():
        if packet["type"] == "audio":
            audio.extend(packet["data"])
    return audio


@lru_cache(maxsize=48)
def edge_pcm(text, rate):
    try:
        mp3 = asyncio.run(asyncio.wait_for(edge_mp3(text, rate), timeout=22))
    except (edge_tts.exceptions.EdgeTTSException, ClientError, TimeoutError) as exc:
        raise OSError("Edge online voice unavailable") from exc
    return subprocess.run([FFMPEG, "-nostdin", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0",
                           "-ar", str(RATE), "-ac", "1", "-f", "s16le", "pipe:1"],
                          input=mp3, capture_output=True, timeout=10, check=True,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout


@lru_cache(maxsize=12)
def render(job):
    with tempfile.TemporaryDirectory(prefix="atlas-speech-") as folder:
        chunks = [{"index":i, "token":token, "rate":rate, "text":text}
                  for i, (token, rate, text) in enumerate(job) if token not in (None, EDGE_XIAOXIAO, XIAOXIAO_MODEL)]
        payload = json.dumps(chunks, ensure_ascii=True).encode("ascii")
        if chunks:
            subprocess.run(["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive",
                            "-ExecutionPolicy", "Bypass", "-File", str(SCRIPT)],
                           input=payload, cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                           timeout=35, check=True, creationflags=subprocess.CREATE_NO_WINDOW)
        result = BytesIO()
        with wave.open(result, "wb") as audio:
            audio.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            for i, (token, rate, text) in enumerate(job):
                if token is None:
                    audio.writeframesraw(bytes(RATE))  # 500 ms of 16-bit mono PCM
                else:
                    if token == EDGE_XIAOXIAO:
                        pcm = edge_pcm(text, rate)
                    elif token == XIAOXIAO_MODEL:
                        pcm = xiaoxiao_pcm(text, rate)
                    else:
                        pcm = (Path(folder) / f"{i}.pcm").read_bytes()
                    if not pcm:
                        raise OSError("Empty voice output")
                    audio.writeframesraw(trim(pcm, i > 0 and job[i-1][0] is None,
                                              i+1 < len(job) and job[i+1][0] is None))
        return result.getvalue()


def respond(handler, data):
    try:
        if data.get("action") == "voices":
            return handler.reply(200, {"voices":choices()})
        if data.get("action") != "speak":
            raise ValueError
        job = prepare(data)
        if not WORKERS.acquire(timeout=4):
            return handler.reply(429, {"error":"主机正在朗读，请稍后重试。"})
        try:
            audio = render(job)
        finally:
            WORKERS.release()
    except ValueError:
        return handler.reply(400, {"error":"朗读内容无效。"})
    except (OSError, subprocess.SubprocessError):
        return handler.reply(503, {"error":"家庭主机暂时无法合成语音。"})
    handler.send(200, audio, "audio/wav")
