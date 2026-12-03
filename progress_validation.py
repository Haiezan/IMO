"""Validate legacy practice sync writes without modifying stored history."""
import re
import unicodedata
from datetime import date, datetime, timedelta


class InvalidProgress(ValueError):
    pass


def require(condition):
    if not condition:
        raise InvalidProgress("练习记录格式有误，请检查日期、题目和作答内容。")


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def text_value(value, limit):
    return isinstance(value, str) and 0 < len(value) <= limit


def valid_day(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        # Time zones of offline devices can differ from the family host.
        return date.fromisoformat(value) <= date.today() + timedelta(days=1)
    except ValueError:
        return False


def fraction(value):
    parts = re.fullmatch(r"([+-]?)([0-9]+)(?:\.([0-9]+))?(?:/([0-9]+)|(%))?", value)
    if not parts:
        return None
    sign, whole, digits, divisor, percent = parts.groups()
    digits = digits or ""
    denominator = 10 ** len(digits) * int(divisor or (100 if percent else 1))
    if denominator:
        return int(sign + whole + digits), denominator
    return None


def matches(submitted, answer):
    """Mirror the original-question forms, including percent, fractions and 或."""
    def normalized(value):
        compact = "".join(unicodedata.normalize("NFKC", value).split())
        return compact.translate(str.maketrans("−–⁄", "--/")).upper()
    x, y = normalized(submitted), normalized(answer)
    if x == y:
        return True
    if "或" in y:
        options = y.split("或")
        return x in options or sorted(re.split("[或、,]", x)) == sorted(options)
    a, b = fraction(x), fraction(y)
    return bool(a and b and a[0] * b[1] == b[0] * a[1])


def subject_for(qid, grade, answers):
    if not text_value(qid, 120):
        return None
    if qid in answers:
        item_grade, answer = answers[qid]
        return "original" if grade == item_grade and answer is not None else None
    basic = re.fullmatch(r"basic-(\d{4}-\d{2}-\d{2})-([1-8])-([1-9]|1\d|20)", qid)
    if basic and int(basic[2]) == grade and valid_day(basic[1]):
        return "math"
    expanded = re.fullmatch(r"basic-math-([1-8])-more([1-9][0-9]{0,3})", qid)
    if expanded and int(expanded[1]) == grade and int(expanded[2]) <= 1800:
        return "math"
    course = re.fullmatch(r"basic-(en|zh|life)-([1-8])-([a-z]{1,12}[0-9]{1,4})", qid)
    if course and int(course[2]) == grade:
        return course[1]
    return None


def validate_attempt(name, value, answers):
    require(isinstance(value, dict))
    grade, day, key, qid = (value.get(k) for k in ("grade", "day", "key", "id"))
    require(integer(grade, 1, 8) and valid_day(day) and text_value(key, 150))
    require(bool(re.fullmatch(r"[\w-]+", key)))
    subject = subject_for(qid, grade, answers)
    require(subject and type(value.get("ok")) is bool and text_value(value.get("input"), 512))
    attempt = value.get("tryNo", 1)
    require(integer(attempt, 1, 3))
    slot = value.get("basicSlot")
    if slot is not None:
        require(subject != "original" and integer(slot, 1, 20))
        scope = value.get("basicSubject")
        require(scope == subject or (scope is None and subject == "math"))
        expected = f"attempt:basic-slot:{scope + ':' if scope else ''}{day}:{slot}:try{attempt}"
    else:
        require(subject == "original" or key == f"review-{grade}-{day}")
        expected = f"attempt:{key}:{qid}" + (f":try{attempt}" if attempt > 1 else "")
    require(name == expected)
    for field, maximum in (("gain", 10), ("stars", 5), ("durationMs", 2**53-1)):
        if field in value:
            require(integer(value[field], 0, maximum))
    for field in ("inkAdvice", "inkOrder", "inkShape", "recognized", "actualMode"):
        if field in value:
            require(isinstance(value[field], str) and len(value[field]) <= 2048)
    for field in ("ink", "firstDraft"):
        if field in value:
            strokes = value[field]
            require(isinstance(strokes, list) and 1 <= len(strokes) <= 24 and all(
                isinstance(line, list) and 1 <= len(line) <= 120 and all(
                    isinstance(p, list) and len(p) == 2 and all(integer(n, 0, 100) for n in p)
                    for p in line) for line in strokes))
    if subject == "original":
        ok = matches(value["input"], answers[qid][1])
        return {**value, "ok": ok, **({} if ok else {"gain": 0, "stars": 0})}
    return value


def validate_math_session(name, value, answers):
    require(isinstance(value, dict) and integer(value.get("grade"), 1, 8))
    grade, session = value["grade"], value.get("session")
    require(value.get("page") in ("daily", "topics", "library", "mistakes"))
    require(isinstance(session, dict) and text_value(session.get("title"), 100))
    key, ids = session.get("key"), session.get("ids")
    require(text_value(key, 150) and re.fullmatch(r"[\w-]+", key))
    require(name == f"math-session:{grade}:{key}")
    require(isinstance(ids, list) and 0 < len(ids) <= len(answers))
    require(all(subject_for(qid, grade, answers) == "original" for qid in ids))
    selected = set(ids)
    require(len(selected) == len(ids) and integer(session.get("index", 0), -1, len(ids)))
    mode = session.get("mode")
    require(mode in (None, "paper", "challenge"))
    if mode:
        require(value["page"] == "library" and key.startswith(mode + "-"))
    else:
        require(not key.startswith(("paper-", "challenge-")))
    if mode == "challenge":
        require(integer(session.get("limitMs"), 1, 86_400_000))
        require(integer(session.get("deadline"), 1, 2**53-1))
    drafts, times = session.get("drafts", {}), session.get("times", {})
    require(isinstance(drafts, dict) and isinstance(times, dict))
    require(all(qid in selected and isinstance(s, str) and len(s) <= 150 for qid, s in drafts.items()))
    require(all(qid in selected and integer(n, 0, 2**53-1) for qid, n in times.items()))
    require(type(session.get("submitted", False)) is bool)
    if session.get("submitted"):
        require(mode and valid_day(session.get("day")))
        require(text_value(session.get("at"), 24))
        datetime.fromisoformat(session["at"])


def exam_attempts(value, answers):
    """Expand a validated submission into ordinary, immutable attempt rows."""
    session = value["session"]
    key = session["key"]
    for i, qid in enumerate(session["ids"]):
        response = session.get("drafts", {}).get(qid, "")
        if not response.strip():
            continue
        entry = dict(id=qid, key=key, grade=value["grade"], tryNo=1, day=session["day"],
                     at=session["at"], durationMs=session.get("times", {}).get(qid, 0),
                     input=response, ok=matches(response, answers[qid][1]))
        yield i, f"attempt:{key}:{qid}", entry


def validated(name, value, answers):
    if name.startswith("attempt:"):
        require(not name.startswith(("attempt:paper-", "attempt:challenge-")))
        return validate_attempt(name, value, answers)
    if name == "grade":
        require(integer(value, 1, 8))
    elif name == "avatar":
        require(text_value(value, 120) and re.fullmatch("[a-zA-Z0-9_-]+", value))
    elif name.startswith("exchange:"):
        require(integer(value, 1, 2**31 - 1) and str(value) == name.split(":")[2])
    elif name.startswith("target:"):
        grade = int(name[-1])
        require(integer(value, 1, sum(g == grade and a is not None for g, a in answers.values())))
    elif name.startswith("plan:"):
        grade = int(name[5])
        require(valid_day(name[7:]) and isinstance(value, list) and len(value) <= len(answers))
        require(all(subject_for(q, grade, answers) == "original" for q in value))
    elif name.startswith("math-favorite:"):
        require(name.split(":", 1)[1] in answers and type(value) is bool)
    elif name.startswith("math-reason:"):
        qid = name.split(":", 1)[1]
        require(qid in answers and answers[qid][1] is not None)
        require(value in ("", "概念理解错误", "计算错误", "审题错误", "解题方法错误", "粗心失误", "不会解答"))
    elif name.startswith("math-session:"):
        validate_math_session(name, value, answers)
    elif name == "resume":
        require(isinstance(value, dict) and integer(value.get("grade"), 1, 8))
        require(value.get("page") in ("daily", "topics", "library", "mistakes", "basic", "all-mistakes"))
        session = value.get("session")
        require(isinstance(session, dict) and text_value(session.get("key"), 150) and text_value(session.get("title"), 100))
        ids = session.get("ids")
        require(isinstance(ids, list) and len(ids) <= 10_000 and all(subject_for(q, value["grade"], answers) for q in ids))
    else:
        require(False)
    return value
