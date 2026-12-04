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

@lru_cache(maxsize=1)
def line_wraps():
    return json.loads(Path(__file__).with_name("english_line_wraps.json").read_text("utf8"))

def join_wrapped_lines(lines, continuations):
    result = []
    for index, line in enumerate(lines):
        prev = result[-1] if result else {}
        if (index in continuations and prev and prev.get("page") == line.get("page")
                and not any(key in part for part in (prev, line) for key in ("audio", "zh"))
                and not line.get("reply") and not LABEL.fullmatch(line["en"])
                and (not line.get("speaker") or prev.get("speaker") == line["speaker"])
                and len(prev["en"]) + len(line["en"]) < 1000):
            # A middle printed line can finish one sentence and begin the next.
            # Preserve that sentence break instead of turning a paragraph into one row.
            left = line["en"]
            remainder = ""
            if index + 1 in continuations:
                for boundary in re.finditer(r'(?<=[.!?])\s+(?=["“]?[A-Z])', left):
                    prefix = left[:boundary.start()]
                    if not re.search(r"(?:\b(?:Mr|Mrs|Ms|Dr|St)|\b[A-Z])\.$", prefix):
                        remainder = left[boundary.end():]
                        left = prefix
                        break
            merged = dict(prev, en=prev["en"] + " " + left)
            if "spoken" in prev:
                merged["spoken"] = prev["spoken"] + " " + left
            result[-1] = merged
            if remainder:
                tail = dict(line, en=remainder)
                if prev.get("speaker"):
                    tail.update(speaker=prev["speaker"], voiceGroup=prev["voiceGroup"])
                result.append(tail)
        else:
            result.append(line)
    return result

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
    return dict(item, lines=join_wrapped_lines(annotated, line_wraps().get(digest, ())))

def spoken_text(text, dialogue):
    # The caller checks the *full*, unmodified line against the student's permitted book first.
    match = LABEL.fullmatch(text) if dialogue else None
    return match[2] if match else text
