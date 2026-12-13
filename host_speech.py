"""Synthesize a batch of bilingual practice text with the host's voices."""
from array import array
import asyncio
from functools import lru_cache
from contextlib import closing
from http.client import HTTPConnection, HTTPException
from io import BytesIO
from itertools import groupby
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import wave
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET

try:
    import edge_tts
    import aiohttp
except ImportError:
    edge_tts = None  # Offline Windows voices remain available on other installations.
    aiohttp = None

# Older aiohttp versions have no dedicated connect-timeout type. Skip the retry on those versions.
EDGE_CONNECT_TIMEOUT = getattr(aiohttp, "ConnectionTimeoutError", ())

RATE = 22050
MIN_SPEECH_RATE = 0.72  # English classroom slow replay
WORKERS = threading.BoundedSemaphore(2)
SCRIPT = Path(__file__).with_name("host-speech.ps1")
XIAOXIAO = "Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)"
XIAOXIAO_MODEL = "zh-CN-XiaoxiaoNeural"
EDGE_XIAOXIAO = "edge:" + XIAOXIAO_MODEL
HOME_XIAOXIAO = "home:" + XIAOXIAO_MODEL
# The app uses en-US as its English group. The model ID determines the actual accent.
ONLINE_VOICES = {
    XIAOXIAO_MODEL: ("zh-CN", "晓晓"),
    "en-US-JennyNeural": ("en-US", "Jenny"),
    "en-US-GuyNeural": ("en-US", "Guy"),
    "en-GB-SoniaNeural": ("en-US", "Sonia"),
}
EDGE_MODELS = {"edge:" + model: model for model in ONLINE_VOICES}
FFMPEG = shutil.which("ffmpeg")
if edge_tts is not None and not FFMPEG:
    try:
        import imageio_ffmpeg
        FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
    except (ImportError, OSError, RuntimeError):
        pass
ESPEAK = shutil.which("espeak-ng") if sys.platform.startswith("linux") else None
ESPEAK_VOICES = {("zh-CN", "普通话（离线）"): "espeak:cmn", ("en-US", "美式英语（离线）"): "espeak:en-us"}
HOME_PORT = 18779
HOME_NAMES = {"Microsoft Huihui":"慧慧", "Microsoft Yaoyao":"瑶瑶"}
MAX_HOME_WAV = 32 * 1024 * 1024


class MissingHostVoice(OSError):
    pass


class AzureSpeechUnavailable(OSError):
    pass


class OnlineVoiceUnavailable(OSError):
    def __init__(self, model):
        name = ONLINE_VOICES[model][1]
        super().__init__(f"{name} 暂时无法连接，请稍后重试，或在「音色」中选择其他声音。")


@lru_cache(maxsize=1)
def installed_voices():
    if os.name != "nt":
        return ESPEAK_VOICES.copy() if ESPEAK else {}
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


def _checked_azure_credentials(region, key):
    if (isinstance(region, str) and re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", region)
            and isinstance(key, str) and re.fullmatch(r"[!-~]+", key)):
        return region, key
    return None


@lru_cache(maxsize=1)
def _systemd_azure_credentials(directory):
    # systemd installs a fresh, read-only credential directory at service start.
    try:
        data = json.loads((Path(directory) / "azure-speech.json").read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    if isinstance(data, dict):
        return _checked_azure_credentials(data.get("region"), data.get("key"))
    return None


def azure_credentials():
    directory = os.getenv("CREDENTIALS_DIRECTORY")
    if directory:
        configured = _systemd_azure_credentials(directory)
        if configured:
            return configured
    return _checked_azure_credentials(os.getenv("SPEECH_REGION"), os.getenv("SPEECH_KEY"))


def configured_home_voices():
    return [name.strip() for name in os.getenv("MATHATLAS_HOME_VOICES", "").split(",") if name.strip()]


def voice_tokens():
    tokens = dict(installed_voices())
    home = configured_home_voices()
    if azure_credentials():
        tokens["zh-CN", XIAOXIAO] = XIAOXIAO_MODEL
    elif XIAOXIAO_MODEL in home:
        tokens["zh-CN", XIAOXIAO] = HOME_XIAOXIAO
    elif edge_tts is not None and FFMPEG:
        tokens["zh-CN", XIAOXIAO] = EDGE_XIAOXIAO
    for name in home:
        if name == XIAOXIAO_MODEL:
            continue
        if name in ONLINE_VOICES:
            tokens[ONLINE_VOICES[name]] = "home:" + name
        elif not name.endswith("Neural"):
            tokens["zh-CN", HOME_NAMES.get(name, name)] = "home:" + name
    return tokens


def choices(tokens=None):
    if tokens is None:
        tokens = voice_tokens()
    defaults = {"zh-CN":XIAOXIAO if ("zh-CN", XIAOXIAO) in tokens else "Microsoft Huihui", "en-US":"Microsoft Zira"}
    voices = []
    for lang, name in sorted(tokens, key=lambda entry: (
            entry[0], entry[1] != defaults[entry[0]], tokens[entry].startswith("home:"), entry[1])):
        voice = {"lang":lang, "name":name}
        if tokens[lang, name] == XIAOXIAO_MODEL:
            voice["provider"] = "azure"
        elif tokens[lang, name] in EDGE_MODELS:
            voice["provider"] = "edge"
        elif tokens[lang, name].startswith("home:"):
            voice["provider"] = "home"
        voices.append(voice)
    return voices


def prepare(data, tokens=None, *, require_voice=False):
    if not isinstance(data, dict):
        raise ValueError
    chunks = data.get("chunks")
    if not isinstance(chunks, list) or not 1 <= len(chunks) <= 64:
        raise ValueError
    if tokens is None:
        tokens = voice_tokens()
    available = choices(tokens)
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
                type(speed) not in (int, float) or not MIN_SPEECH_RATE <= speed <= 1.25):
            raise ValueError
        length += len(text)
        names = [v["name"] for v in available if v["lang"] == lang]
        if not require_voice and lang == "zh-CN":
            if name == "晓晓":
                name = XIAOXIAO
            elif name.endswith("（家庭电脑）"):
                name = name.removesuffix("（家庭电脑）")
        if require_voice and name not in names:
            raise ValueError
        if not names:
            language = "中文" if lang == "zh-CN" else "英文"
            raise MissingHostVoice(f"朗读服务器缺少{language}音色。")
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
    credentials = azure_credentials()
    if not credentials:
        raise AzureSpeechUnavailable("Azure speech credentials unavailable")
    region, key = credentials
    req = Request(f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
                  data=ET.tostring(root, encoding="utf-8"),
                  headers={"Ocp-Apim-Subscription-Key":key, "Content-Type":"application/ssml+xml",
                           "X-Microsoft-OutputFormat":"raw-22050hz-16bit-mono-pcm", "User-Agent":"MathAtlas"})
    try:
        with urlopen(req, timeout=12) as response:
            pcm = response.read()
    except (OSError, HTTPException) as exc:
        if isinstance(exc, HTTPError):
            exc.close()
        raise AzureSpeechUnavailable("Azure speech request failed") from exc
    if not pcm or len(pcm) % 2:
        raise AzureSpeechUnavailable("Invalid Azure speech audio")
    return pcm


async def edge_mp3(text, rate, model=XIAOXIAO_MODEL):
    audio = bytearray()
    attempts = 2 if ONLINE_VOICES[model][0] == "en-US" else 1
    for attempt in range(attempts):
        speech = edge_tts.Communicate(text, model, rate=f"{round(100*(2**(rate/10)-1)):+d}%")
        try:
            async for packet in speech.stream():
                if packet["type"] == "audio":
                    audio.extend(packet["data"])
            return audio
        except EDGE_CONNECT_TIMEOUT:
            if audio or attempt + 1 == attempts:
                raise


@lru_cache(maxsize=48)
def edge_pcm(text, rate, model=XIAOXIAO_MODEL):
    if model not in ONLINE_VOICES:
        raise ValueError("Unknown online voice")
    try:
        mp3 = asyncio.run(asyncio.wait_for(edge_mp3(text, rate, model), timeout=22))
    except (edge_tts.exceptions.EdgeTTSException, aiohttp.ClientError, TimeoutError) as exc:
        raise OnlineVoiceUnavailable(model) from exc
    return subprocess.run([FFMPEG, "-nostdin", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0",
                           "-ar", str(RATE), "-ac", "1", "-f", "s16le", "pipe:1"],
                          input=mp3, capture_output=True, timeout=10, check=True,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout


def espeak_pcm(token, text, rate):
    speed = str(round(175 * 2**(rate/10)))
    result = subprocess.run([ESPEAK, "-v", token.removeprefix("espeak:"), "-s", speed,
                             "-b", "1", "--stdin", "--stdout"], input=text.encode("utf-8"),
                            capture_output=True, timeout=10, check=True)
    try:
        with wave.open(BytesIO(result.stdout)) as audio:
            if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (RATE, 1, 2):
                raise OSError("Unexpected eSpeak NG audio format")
            return audio.readframes(len(result.stdout) // 2)
    except (EOFError, wave.Error) as exc:
        raise OSError("Invalid eSpeak NG audio") from exc


def wav_pcm(data):
    try:
        with wave.open(BytesIO(data)) as audio:
            if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth()) != (RATE, 1, 2):
                raise OSError("Unexpected voice audio format")
            pcm = audio.readframes(len(data) // 2)
            if not pcm or len(pcm) != 2 * audio.getnframes():
                raise OSError("Incomplete voice audio")
            return pcm
    except (EOFError, wave.Error) as exc:
        raise OSError("Invalid voice audio") from exc


# SSH forwards on different cloud ports all terminate at the same Windows worker port.
# Keep the worker Host header fixed, including on older installations.
class SpeechNode:
    def __init__(self, name, port):
        self.name, self.port = name, port
        self.retry_at = self.last_ok = 0
        self.voice_retry = {}
        self.busy = 0
        self.lock = threading.Lock()

    def available(self, voices):
        with self.lock:
            now = time.monotonic()
            return self.retry_at <= now and all(self.voice_retry.get(v,0) <= now for v in voices)

    def status(self):
        online = False
        voices = []
        try:
            with closing(HTTPConnection("127.0.0.1", self.port, timeout=1.5)) as conn:
                conn.request("GET", "/health", headers=worker_headers())
                with conn.getresponse() as response:
                    if response.status == 200:
                        info = json.loads(response.read(4096))
                        if isinstance(info, dict) and isinstance(info.get("voices"), list):
                            voices = [ONLINE_VOICES[v][1] if v in ONLINE_VOICES else HOME_NAMES.get(v,v)
                                      for v in configured_home_voices() if v in info["voices"]]
                            online = bool(voices)
                    elif response.status == 501:
                        # Legacy Windows worker has no GET. Confirm its /speak validator without synthesis.
                        with closing(HTTPConnection("127.0.0.1", self.port, timeout=1.5)) as legacy:
                            legacy.request("POST", "/speak", b'{"chunks":[]}', worker_headers())
                            with legacy.getresponse() as check:
                                online = check.status in (400,429) and check.getheader("Content-Length") == "0"
        except (OSError, HTTPException, ValueError):
            pass
        with self.lock:
            return dict(name=self.name, online=online, voices=voices, busy=bool(self.busy),
                        cooling=self.retry_at > time.monotonic(), lastSuccess=self.last_ok)


def worker_headers():
    return {"Content-Type":"application/json", "Host":f"127.0.0.1:{HOME_PORT}"}


SPEECH_NODES = ()


def configure_nodes(specs):
    global SPEECH_NODES
    nodes = tuple(SpeechNode(spec["name"],spec["speechPort"]) for spec in specs if "speechPort" in spec)
    ports = {node.port for node in nodes}
    if (len(ports) != len(nodes) or len(nodes)>16 or
            any(type(port) is not int or not 1024 <= port <= 65535 for port in ports)
            or ports.intersection(spec["port"] for spec in specs)):
        raise ValueError("Expected distinct speech ports")
    SPEECH_NODES = nodes
    home_pcm.cache_clear()


def speech_status():
    if not SPEECH_NODES:
        return []
    with ThreadPoolExecutor(max_workers=len(SPEECH_NODES)) as pool:
        return list(pool.map(SpeechNode.status, SPEECH_NODES))


@lru_cache(maxsize=4)
def home_pcm(batch):
    chunks = []
    online = False
    for token, rate, text in batch:
        name = token.removeprefix("home:")
        language = "zh-CN"
        if name in ONLINE_VOICES:
            online = True
            language = ONLINE_VOICES[name][0]
        # The slowest accepted speed rounds to SAPI step -5; its inverse is just below 0.72.
        speed = max(MIN_SPEECH_RATE, 2**(rate/10))
        chunks.append({"lang":language, "voice":name, "rate":speed, "text":text})
    body = json.dumps({"chunks":chunks}, ensure_ascii=False).encode("utf-8")
    # A direct connection to the SSH listener never follows redirects or proxy environment variables.
    nodes = SPEECH_NODES or (SpeechNode("家庭电脑", HOME_PORT),)
    # Leave time for offline synthesis within the textbook player's 15-second request timeout.
    deadline = time.monotonic() + (10 if online else 6)
    voices = {chunk["voice"] for chunk in chunks}
    ready = sorted((n for n in nodes if n.available(voices)), key=lambda n:n.busy)
    for i,node in enumerate(ready):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        with node.lock:
            node.busy += 1
        try:
            # An unconfirmed spare may be powered off. Reserve more time for a proven backup.
            spares = ready[i+1:]
            reserve = 0
            if spares:
                reserve = 0.5 if any(n.last_ok > time.time()-60 for n in spares) else 0.3
            timeout = remaining * (1-reserve)
            pcm = request_pcm(node.port, body, timeout)
            with node.lock:
                node.last_ok = int(time.time())
                node.retry_at = 0
                for voice in voices:
                    node.voice_retry.pop(voice, None)
            return pcm
        except (OSError, HTTPException) as exc:
            with node.lock:
                until = time.monotonic() + 10
                if isinstance(exc, ConnectionError):
                    node.retry_at = until
                else:
                    # An individual online voice can time out while SAPI and other voices still work.
                    node.voice_retry.update(dict.fromkeys(voices, until))
        finally:
            with node.lock:
                node.busy -= 1
    raise OSError("Home voices unavailable")


def request_pcm(port, body, timeout):
    with closing(HTTPConnection("127.0.0.1", port, timeout=timeout)) as conn:
        conn.request("POST", "/speak", body, worker_headers())
        with conn.getresponse() as response:
            if response.status != 200 or response.getheader("Content-Type") != "audio/wav":
                raise OSError("Home voice unavailable")
            data = response.read(MAX_HOME_WAV + 1)
            if len(data) > MAX_HOME_WAV:
                raise OSError("Home voice audio too large")
            return wav_pcm(data)


def offline_job(job):
    def local(token):
        if token is None:
            return None
        model = token.removeprefix("home:")
        lang = ONLINE_VOICES[model][0] if model in ONLINE_VOICES else "zh-CN"
        voice = next((v for (language, _),v in installed_voices().items() if language == lang), None)
        if voice is None:
            if model in ONLINE_VOICES:
                raise OnlineVoiceUnavailable(model)
            raise MissingHostVoice("朗读服务器缺少中文音色。")
        return voice
    return tuple((local(token), rate, text) for token,rate,text in job)


def home_batch_key(item):
    token, rate, _ = item
    if token and token.startswith("home:"):
        # Give each online synthesis its own network timeout. SAPI can render multiple voices in one batch.
        model = token.removeprefix("home:")
        return (model, rate) if model in ONLINE_VOICES else "sapi"
    return None


def render_with_home(job, fallback):
    result = BytesIO()
    home_unavailable = False
    start = 0
    with wave.open(result, "wb") as audio:
        audio.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        for uses_home, items in groupby(job, home_batch_key):
            batch = tuple(items)
            end = start + len(batch)
            if uses_home:
                if not home_unavailable:
                    try:
                        pcm = home_pcm(batch)
                    except (OSError, HTTPException):
                        home_unavailable = True
                if home_unavailable:
                    if fallback is not None:
                        fallback.add("offline")
                    pcm = wav_pcm(render_wav(offline_job(batch)))
                pcm = trim(pcm, start > 0 and job[start-1][0] is None, end < len(job) and job[end][0] is None)
            else:
                pcm = wav_pcm(render_local(batch))
            audio.writeframesraw(pcm)
            start = end
    return result.getvalue()


def render(job, *, fallback=None):
    if any(token and token.startswith("home:") for token, _, _ in job):
        return render_with_home(job, fallback)
    return render_local(job)


def render_local(job):
    try:
        return render_wav(job)
    except AzureSpeechUnavailable:
        offline = next((token for (lang, _), token in installed_voices().items() if lang == "zh-CN"), None)
        if offline is None:
            raise
        # The offline WAV has its own cache key. A later request for Azure will retry.
        return render_wav(tuple((offline if token == XIAOXIAO_MODEL else token, rate, text)
                                for token, rate, text in job))


@lru_cache(maxsize=12)
def render_wav(job):
    with tempfile.TemporaryDirectory(prefix="atlas-speech-") as folder:
        chunks = [{"index":i, "token":token, "rate":rate, "text":text}
                  for i, (token, rate, text) in enumerate(job)
                  if token not in (None, XIAOXIAO_MODEL) and token not in EDGE_MODELS and token not in ESPEAK_VOICES.values()]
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
                    if token in EDGE_MODELS:
                        pcm = edge_pcm(text, rate, EDGE_MODELS[token])
                    elif token == XIAOXIAO_MODEL:
                        pcm = xiaoxiao_pcm(text, rate)
                    elif token in ESPEAK_VOICES.values():
                        pcm = espeak_pcm(token, text, rate)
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
        preview = data.get("preview") is True
        job = prepare(data, require_voice=preview)
        if not WORKERS.acquire(timeout=4):
            return handler.reply(429, {"error":"主机正在朗读，请稍后重试。"})
        try:
            fallback = set()
            if preview:
                token = job[0][0]
                if not token or any(item[0] != token for item in job):
                    raise ValueError
            if preview and not token.startswith("home:"):
                audio = render_wav(job)
            else:
                audio = render(job, fallback=fallback)
        finally:
            WORKERS.release()
    except ValueError:
        return handler.reply(400, {"error":"朗读内容无效。"})
    except MissingHostVoice as exc:
        return handler.reply(503, {"error":str(exc)})
    except OnlineVoiceUnavailable as exc:
        return handler.reply(503, {"error":str(exc)})
    except (OSError, subprocess.SubprocessError):
        return handler.reply(503, {"error":"家庭主机暂时无法合成语音。"})
    send_audio(handler, audio, fallback)


def send_audio(handler, audio, fallback):
    if fallback:
        return handler.send(200, audio, "audio/wav", speech_fallback=True)
    return handler.send(200, audio, "audio/wav")
