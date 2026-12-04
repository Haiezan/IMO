"""Read-only speaker annotations for textbook playback. Never change the study snapshot."""
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re

LABEL = re.compile(r"^([A-Za-z][A-Za-z .’'-]{0,30})\s*[:：]\s*(\S.*)$")
# These are recurring textbook characters. Other speakers have no gender preference.
FEMALE = set("Janet Xiaoling Aiwen Nikki Alice Mulan Amy Mum Grandma Julia".split())
MALE = set("Ben Jiamin Lucas Sam Yiming Jim Jack Dad Grandpa Andy".split())
NEUTRAL = {"Alex", "Yafei", "Aki", "You", "Your friend", "Doctor", "Kid", "Teacher", "Lady",
           "Janet and Ben", "Bobby", "Koto"}
TITLED = re.compile(r"(Mr|Mrs|Ms|Miss)\.? [A-Z][A-Za-z'-]+")

@lru_cache(maxsize=1)
def image_roles():
    return json.loads(Path(__file__).with_name("english_speaker_map.json").read_text("utf8"))

def voice_group(name):
    if name in FEMALE or name.startswith(("Mrs ", "Mrs. ", "Miss ", "Ms ", "Ms. ")):
        return "female"
    if name in MALE or name.startswith(("Mr ", "Mr. ")):
        return "male"
    return ""

def annotate(item):
    lines = item.get("lines")
    if not lines:
        return item
    digest = hashlib.sha256("\n".join(line["en"] for line in lines).encode()).hexdigest()
    hints = image_roles().get(digest, {})
    parsed = [LABEL.fullmatch(line["en"]) for line in lines]
    labels = {m[1].strip() for m in parsed if m}
    paired = {"A", "B"}.issubset(labels) and not any(
        re.search(r"\b(choose the (?:best|correct) answer|multiple choice|answer choices)\b",
                  line["en"], re.I) for line in lines)
    annotated = []
    for index, (line, match) in enumerate(zip(lines, parsed)):
        speaker = line.get("speaker") or hints.get(str(index))
        if match:
            name = match[1].strip()
            if (name in FEMALE or name in MALE or name in NEUTRAL or TITLED.fullmatch(name)
                    or (paired and name in {"A", "B"}) or name == speaker):
                speaker = name
                line = dict(line, spoken=match[2])
        if speaker:
            line = dict(line, speaker=speaker, voiceGroup=voice_group(speaker))
        annotated.append(line)
    return dict(item, lines=annotated)

def spoken_text(text, dialogue):
    # The caller checks the *full*, unmodified line against the student's permitted book first.
    match = LABEL.fullmatch(text) if dialogue else None
    return match[2] if match else text
