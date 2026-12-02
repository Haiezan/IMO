"""Grade a practice glyph and bind the result to the exact ink synced later."""
from hashlib import sha256
import hmac
from http.client import HTTPException
import json
import math
import re
from threading import BoundedSemaphore
from urllib.request import Request

import admin_console
import games
from ink_vision import LOCAL, MODEL, URL, exemplars, ink_image
import model_usage
from reward_wallet import grade_wallet


SCHEMA = """
CREATE TABLE IF NOT EXISTS ink_signing_key(id INTEGER PRIMARY KEY CHECK(id=1), secret BLOB NOT NULL);
INSERT OR IGNORE INTO ink_signing_key VALUES(1,randomblob(32));
"""
SLOT = BoundedSemaphore(1)
PENDING = {"score":None,"feedback":"AI 暂时无法判定，请家长对照笔迹复核。"}


def target_for(qid):
    match = re.fullmatch(r"basic-zh-[12]-(?:trace|copy|write)([0-7])", qid) if isinstance(qid,str) else None
    return list(exemplars())[int(match[1])] if match else None


def valid_ink(lines):
    return (isinstance(lines,list) and 1 <= len(lines) <= 24 and all(
        isinstance(line,list) and 1 <= len(line) <= 120 and all(
            isinstance(p,list) and len(p)==2 and all(type(n) is int and 0<=n<=100 for n in p)
            for p in line) for line in lines)
        and any(p != line[0] for line in lines for p in line))


def proof(db, owner, qid, lines, ai):
    key, = db.execute("SELECT secret FROM ink_signing_key WHERE id=1").fetchone()
    message = json.dumps([owner,qid,lines,ai],sort_keys=True,separators=(",",":")).encode()
    return hmac.new(key,message,sha256).hexdigest()


def trajectory(lines, reference):
    if len(lines) != len(reference):
        return f"学生有{len(lines)}笔，范字有{len(reference)}笔，请核对连笔、断笔或漏笔。"
    for i,(line,sample) in enumerate(zip(lines,reference),1):
        x,y = line[-1][0]-line[0][0], line[-1][1]-line[0][1]
        dx,dy = sample[-1][0]-sample[0][0], sample[-1][1]-sample[0][1]
        if math.hypot(x,y)<5 or x*dx+y*dy < 0.5*math.hypot(x,y)*math.hypot(dx,dy):
            return f"第{i}笔明显偏短或方向与范字不同，请核对字形、笔顺和方向。"
    return ""


def samples(line):
    """Compare traces at equal fractions of their length, independent of pen speed."""
    sections = [(a,b,math.dist(a,b)) for a,b in zip(line,line[1:]) if a != b]
    if not sections:
        return [line[0]] * 17
    total = sum(length for _,_,length in sections)
    points = []
    index, start = 0, 0
    for i in range(17):
        distance = total * i / 16
        while index < len(sections)-1 and distance > start + sections[index][2]:
            start += sections[index][2]
            index += 1
        a,b,length = sections[index]
        points.append([x + (y-x)*(distance-start)/length for x,y in zip(a,b)])
    return points


def grade_ink(lines, target):
    reference = exemplars()[target]
    def paths(strokes):
        return [[line[0], line[len(line)//2], line[-1]] for line in strokes]
    mismatch = trajectory(lines, reference)
    close = not mismatch and all(math.dist(p,q)<=4 for line,sample in zip(lines,reference)
                                 for p,q in zip(samples(line),samples(sample)))
    observation = mismatch or ("各笔轨迹都与范字高度吻合。" if close else "笔数及各笔方向接近范字。")
    prompt = (
        f"评阅低年级学生写的「{target}」。图一是实际笔迹，图二是范字。"
        f"落笔顺序按列表顺序，每笔含起、中、终点（x向右、y向下）。学生{paths(lines)}，范字{paths(reference)}。"
        f"轨迹测量结果为「{observation}」。先核对字形和关键笔画，再核对笔顺、方向、比例与居中。满分100，60分达标。"
        "错字或明显漏笔、多笔须低于60分。正确且工整可给90至100分。容许轻微偏移和正常手写差异。"
        "图像或笔迹难以确认时标记uncertain为true。feedback用简短中文指出具体笔画依据和练习建议。")
    fields = {"uncertain":{"type":"boolean"},"score":{"type":"integer","minimum":0,"maximum":100},
              "feedback":{"type":"string"}}
    if close:
        prompt += "每一笔与范字的采样位置偏差均在格宽的4%以内。应评90到100分，避免臆测结构缺陷。"
        fields["score"]["minimum"] = 90
        fields["feedback"]["enum"] = ["笔画顺序、方向、位置与范字接近。"]
    body = {"model":MODEL,"stream":False,"think":False,
            "format":{"type":"object","properties":fields,"required":list(fields),"additionalProperties":False},
            "messages":[{"role":"user","content":prompt,"images":[ink_image(lines),ink_image(reference)]}],
            "options":{"temperature":0,"num_predict":256,"num_ctx":4096}}
    request = Request(URL,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with model_usage.attempt("ollama",MODEL) as usage, LOCAL.open(request,timeout=45) as response:
        result = json.load(response)
        answer = json.loads(result["message"]["content"])
        score, feedback, uncertain = answer["score"],answer["feedback"],answer["uncertain"]
        if (type(score) is not int or not 0<=score<=100 or type(uncertain) is not bool
                or not isinstance(feedback,str) or not 1<=len(feedback.strip())<=300):
            raise ValueError("Invalid ink assessment")
        feedback.encode()
        usage.update(status="ok",input=result.get("prompt_eval_count"),output=result.get("eval_count"))
        if not uncertain and score>=60 and mismatch:
            return {"score":None,"feedback":mismatch}
        return {"score":None if uncertain else score,"feedback":feedback.strip()}


def preview(db, owner, data):
    qid, lines = data.get("question"), data.get("strokes")
    target = target_for(qid)
    if not target or not valid_ink(lines):
        return 400, {"error":"请在田字格写好题目要求的字。"}
    ai = PENDING.copy()
    if SLOT.acquire(blocking=False):
        try:
            with model_usage.account_scope(db,owner,"手写评分",qid,track=True):
                ai = grade_ink(lines,target)
        except (ValueError,KeyError,TypeError,ImportError,OSError,HTTPException,RecursionError):
            pass
        finally:
            SLOT.release()
    return 200, {"inkAI":ai,"inkProof":proof(db,owner,qid,lines,ai)}


def apply_grade(value, result):
    score = result["score"]
    ok = score is not None and score>=60
    value.update(ok=ok, confirmed=ok, inkPending=score is None, gain=int(ok), stars=0,
                 input="书写 · "+("待家长复核" if score is None else f"{score} 分"))


def bind(db, owner, value):
    # Progress may be imported from another browser. Only server-issued grades count.
    ai = value.pop("inkAI",None)
    token = value.pop("inkProof",None)
    for key in ("inkParent","inkVersion","inkPending"):
        value.pop(key,None)
    if not target_for(value["id"]):
        return
    if not valid_ink(value.get("ink")):
        raise ValueError("Missing strokes")
    if not (isinstance(token,str) and re.fullmatch("[0-9a-f]{64}",token)
            and hmac.compare_digest(proof(db,owner,value["id"],value["ink"],ai),token)):
        ai = PENDING.copy()
    value["inkAI"] = ai
    apply_grade(value,ai)


def correct(db, actor, data):
    owner, name, version = data.get("owner"),data.get("name"),data.get("version")
    score, feedback = data.get("score"),data.get("feedback","")
    if (not isinstance(owner,str) or not isinstance(name,str) or not name.startswith("attempt:")
            or type(version) is not int or type(score) is not int or not 0<=score<=100
            or not isinstance(feedback,str) or len(feedback)>300):
        return 400, {"error":"请填写 0 至 100 的整数分数，评语最多 300 字。"}
    try:
        (owner+name+feedback).encode()
    except UnicodeError:
        return 400, {"error":"文字包含无效字符。"}
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT value FROM progress WHERE owner=? AND name=?",(owner,name)).fetchone()
        value = json.loads(row[0]) if row else {}
        if not target_for(value.get("id")) or not value.get("ink"):
            return 404, {"error":"找不到这次书写记录。"}
        if version != value.get("inkVersion",0):
            return 409, {"error":"评分已更新，请刷新后重试。"}
        previous = (value.get("inkParent") or value.get("inkAI") or {}).get("score")
        was_correct = value["ok"]
        value["inkVersion"] = version+1
        value["inkParent"] = {"score":score,"feedback":feedback.strip()}
        apply_grade(value,value["inkParent"])
        db.execute("UPDATE progress SET value=? WHERE owner=? AND name=?",(json.dumps(value),owner,name))
        if was_correct and not value["ok"]:
            grade = value["grade"]
            wallet = grade_wallet(db,owner,grade)
            if (wallet["points"] - wallet["redeemed"]*5 < games.spent(db,owner,grade)
                    or wallet["stars"] < wallet["revivalSpent"] + games.sticker_spent(db,owner,grade)):
                db.rollback()
                return 409, {"error":"奖励已使用，余额不足以扣回。请补足余额后再修正。"}
        old = "未评分" if previous is None else str(previous)
        admin_console.audit(db,actor,"修正手写评分",owner,f"{name} · {old} → {score}")
    return 200, {"ok":True}
