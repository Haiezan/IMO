"""Optional local Windows Chinese handwriting recognition for the practice servers."""
import json
import os
from pathlib import Path
import subprocess
import threading

from ink_vision import exemplars, vision_assessment

VISION_SLOT = threading.BoundedSemaphore(1)
SLOTS = threading.BoundedSemaphore(2)


def recognize_ink(data):
    strokes = data.get("strokes")
    if not isinstance(strokes, list) or not 1 <= len(strokes) <= 24:
        return 400, {}
    for line in strokes:
        if not isinstance(line, list) or not 1 <= len(line) <= 120:
            return 400, {}
        for point in line:
            if (not isinstance(point, list) or len(point) != 2
                    or any(type(n) is not int or not 0 <= n <= 100 for n in point)):
                return 400, {}
    target = data.get("target")
    if target is not None and (not isinstance(target, str) or target not in exemplars()):
        return 400, {}
    code, result = windows_character(strokes)
    if target and VISION_SLOT.acquire(blocking=False):
        try:
            result.update(vision_assessment(strokes, target))
            return 200, result
        except (ImportError, OSError, ValueError, KeyError, TypeError):
            pass  # Windows recognition and client stroke checks remain available.
        finally:
            VISION_SLOT.release()
    return code, result


def windows_character(strokes):
    if os.name != "nt" or not SLOTS.acquire(blocking=False):
        return 503, {}
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-File",
             str(Path(__file__).with_name("recognize-ink.ps1"))],
            input=json.dumps({"strokes": strokes}), capture_output=True, text=True,
            timeout=8, creationflags=subprocess.CREATE_NO_WINDOW)
        if result.returncode:
            return 503, {}
        digits = result.stdout.strip()
        code = int(digits) if digits.isdecimal() else 0
        return 200, {"character": chr(code) if 0x3400 <= code <= 0x9fff else ""}
    except (OSError, subprocess.TimeoutExpired):
        return 503, {}
    finally:
        SLOTS.release()
