"""Build or reuse the approved D-style voice takes for the three films."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from hashlib import sha256
from pathlib import Path
import json
import os
import subprocess
import tempfile
import urllib.error
import urllib.request
import zipfile

MODEL = "gpt-4o-mini-tts"
VOICE = "coral"
STYLE = ("请逐字读出台词。用清亮、自然的普通话成年女声，像在桌边和孩子、家长说话。"
         "音高居中，声音靠近，音量放松。节奏流动，有呼吸感。陈述句自然带过，"
         "问句像真心等待回答，句尾保持平稳。品牌名数学习径自然带过。"
         "最后用安定、温暖的语气结束。不要添加问候、解释或其他词。只读给出的中文原文。")


def take(phrase):
    payload = dict(model=MODEL, voice=VOICE, response_format="mp3", instructions=STYLE, input=phrase)
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()
    return sha256(body).hexdigest() + ".mp3", body


def fetch(item):
    name, body = item
    key = os.environ["OPENAI_API_KEY"].strip()
    request = urllib.request.Request("https://api.openai.com/v1/audio/speech", data=body,
                                     headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=75) as response:
            return name, response.read()
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Speech API returned HTTP {error.code}") from None


def prepare(tmp, films, archive, ffmpeg, generate=False):
    queue = {}
    for k, scenes in enumerate(films.values()):
        for i, scene in enumerate(scenes):
            for j, phrase in enumerate(scene[4].split("|")):
                name, body = take(phrase)
                queue.setdefault((name, body), []).append(tmp / f"v{k}-{i}-{j}.wav")
    takes = {}
    if archive.exists():
        with zipfile.ZipFile(archive) as package:
            takes = {name: package.read(name) for name in package.namelist()}
    missing = [item for item in queue if item[0] not in takes]
    if missing:
        if not generate or not os.getenv("OPENAI_API_KEY", "").strip():
            raise RuntimeError("New narration requires --generate-voice and OPENAI_API_KEY.")
        with tempfile.TemporaryDirectory(dir=archive.parent) as work:
            new_archive = Path(work) / archive.name
            failures = []
            with zipfile.ZipFile(new_archive, "w") as package, ThreadPoolExecutor(max_workers=3) as pool:
                for name, data in takes.items():
                    package.writestr(name, data)
                pending = [pool.submit(fetch, item) for item in missing]
                for n, future in enumerate(as_completed(pending), 1):
                    try:
                        name, data = future.result()
                    except (RuntimeError, OSError) as error:
                        failures.append(error)
                        continue
                    takes[name] = data
                    package.writestr(name, data)
                    print(f"Coral {n}/{len(missing)}", flush=True)
            os.replace(new_archive, archive)
            if failures:
                raise RuntimeError(f"{len(failures)} voice takes failed; successful takes were saved.") from failures[0]
    for (name, _), targets in queue.items():
        for target in targets:
            subprocess.run([ffmpeg, "-v", "error", "-y", "-i", "pipe:0", "-ac", "1",
                            "-ar", "24000", "-c:a", "pcm_s16le", str(target)],
                           input=takes[name], check=True)
