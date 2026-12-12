"""Recheck basic exercises with the actual browser generators, independently of client scoring.

The optional Node compiler runs once per stable grade/subject or reserved date. Prewarm the
stable catalogs with 'python basic_grading.py' to provision a Python-only family host.
MATHATLAS_BASIC_CACHE points to the host's private, writable cache outside the static site.
"""
from datetime import date
from functools import lru_cache
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from threading import Lock

from progress_validation import matches


ROOT = Path(__file__).resolve().parent
COMPILER = ROOT / "tools" / "basic_answers.cjs"
SCRIPTS = ("basic-questions","handwriting-samples","curriculum","expand-math","expand-en",
           "expand-zh","expand-zh-skills","expand-life","subjects")
SOURCES = (COMPILER, *(ROOT / "dist" / "client" / (name+".js") for name in SCRIPTS))
STABLE = re.compile(r"basic-(math|en|zh|life)-([1-8])-[a-z]{1,12}[0-9]{1,4}")
DAILY = re.compile(r"basic-(\d{4}-\d{2}-\d{2})-([1-8])-(?:[1-9]|1\d|20)")
BUILD_LOCK = Lock()


@lru_cache(maxsize=4)
def source_hash(stamps):
    digest = sha256()
    for path in SOURCES:
        digest.update(path.read_bytes())
    return digest.hexdigest()


def signature():
    return source_hash(tuple((s.st_mtime_ns,s.st_size) for s in (p.stat() for p in SOURCES)))


def core_catalog():
    return os.getenv("MATHATLAS_BASIC_CATALOG") == "core"


def core_question(qid):
    """Restrict recommendations only. All old IDs still resolve and can be reviewed."""
    return not re.search(r"-(?:(?:more|skill)\d+|(?:gap|spell|listen)(?:[2-9]\d|\d{3,}))$", qid)


def cache_dir():
    override = os.getenv("MATHATLAS_BASIC_CACHE")
    if override:
        return Path(override)
    base = Path(os.getenv("LOCALAPPDATA") or os.getenv("XDG_CACHE_HOME") or Path.home()/".cache")
    return base / "MathAtlas" / "basic-answers"


def check_packet(packet, digest, prefix):
    if not isinstance(packet,dict) or packet.get("signature") != digest:
        return None
    answers = packet.get("answers")
    if not isinstance(answers,dict) or not answers or len(answers)>10000:
        return None
    if any(not key.startswith(prefix) or not isinstance(value,str) or not 0<len(value)<=1024
           for key,value in answers.items()):
        return None
    identities = packet.get("identities")
    if not isinstance(identities,dict) or identities.keys()!=answers.keys() or any(
            not isinstance(v,str) or not re.fullmatch("[a-f0-9]{64}",v) for v in identities.values()):
        return None
    return answers, identities


@lru_cache(maxsize=72)
def load_catalog(digest, root, grade, selector):
    # User input is validated before reaching this function. Only the application scripts are executed.
    path = root / digest / (str(grade)+"-"+selector+".json")
    stable = selector in ("math","en","zh","life")
    prefix = f"basic-{selector}-{grade}-"
    with BUILD_LOCK:
        if stable:
            try:
                packet = json.loads(path.read_bytes())
            except (OSError,ValueError,UnicodeError):
                packet = None
            cached = check_packet(packet,digest,prefix)
            if cached is not None:
                return cached
        node = shutil.which("node")
        if not node:
            raise OSError("No matching catalog and no Node compiler")
        result = subprocess.run([node,str(COMPILER),str(grade),selector],check=True,stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL,timeout=8,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        packet = json.loads(result.stdout)
        checked = check_packet(packet,digest,prefix)
        if checked is None:
            raise ValueError("Question catalog version mismatch")
        # Dated sets only live in bounded memory. Never accumulate a file for every historical date.
        if stable:
            path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
            pending = None
            try:
                with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as out:
                    pending = Path(out.name)
                    out.write(result.stdout)
                os.replace(pending,path)
            finally:
                if pending is not None:
                    pending.unlink(missing_ok=True)
        return checked


def load_answers(digest, root, grade, selector):
    return load_catalog(digest,root,grade,selector)[0]


def identities(grade, selector):
    """Return gradeable stable contents for one subject, or an empty map without a matching host catalog."""
    if type(grade) is not int or not 1<=grade<=8 or selector not in ("math","en","zh","life"):
        return {}
    try:
        return load_catalog(signature(),cache_dir(),grade,selector)[1]
    except (ValueError,OSError,subprocess.SubprocessError,UnicodeError):
        return {}


def identity(qid, grade):
    """Return the content key only for an ID independently selected by the household host."""
    match = STABLE.fullmatch(qid) or DAILY.fullmatch(qid)
    if not match or grade != int(match[2]):
        return None
    try:
        return load_catalog(signature(),cache_dir(),grade,match[1])[1].get(qid)
    except (ValueError,OSError,subprocess.SubprocessError,UnicodeError):
        return None


def verify_attempt(record, *, scheduled_ids=()):
    """Return True/False for a server-verified answer, None for an unsupported or untrusted record.

    scheduled_ids must come from a trusted server-side reservation. Dated IDs use the original
    question date, which can precede today's review. The caller retains the existing ink rubric.
    """
    if not isinstance(record,dict):
        return None
    qid, grade, answer = (record.get(k) for k in ("id","grade","input"))
    if type(grade) is not int or not isinstance(qid,str) or not isinstance(answer,str) or not 0<len(answer)<=512:
        return None
    stable = STABLE.fullmatch(qid)
    if stable:
        selector = stable[1]
        if grade != int(stable[2]):
            return None
        math = selector == "math"
    else:
        dated = DAILY.fullmatch(qid)
        if not dated or grade != int(dated[2]) or qid not in scheduled_ids:
            return None
        selector, math = dated[1], True
        try:
            date.fromisoformat(selector)
        except ValueError:
            return None
    try:
        answers = load_answers(signature(),cache_dir(),grade,selector)
        expected = answers.get(qid)
        if expected is None:
            return None
        return matches(answer,expected) if math else answer.strip().lower() == expected.lower()
    except (ValueError,OSError,subprocess.SubprocessError,UnicodeError):
        return None


if __name__ == "__main__":
    revision = signature()
    total = sum(len(load_answers(revision,cache_dir(),grade,subject)) for grade in range(1,9)
                for subject in ("math","en","zh","life"))
    print(f"{total} gradeable exercises · {cache_dir() / revision}")
