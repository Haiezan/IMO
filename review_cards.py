"""Account-scoped, versioned review cards. Generation runs outside SQLite transactions."""
import json
import re
import threading

import ai_owner
from explanation import ASK_GUIDE, CARD_GUIDE, FAMILY_MODELS, SUBSCRIPTION_MODELS, explain, paper_questions
from progress_validation import matches

SCHEMA = """
CREATE TABLE IF NOT EXISTS review_cards (
    owner TEXT NOT NULL, question TEXT NOT NULL, version TEXT NOT NULL,
    payload TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY(owner,question,version)
);
CREATE TABLE IF NOT EXISTS review_turns (
    owner TEXT NOT NULL, question TEXT NOT NULL, version TEXT NOT NULL,
    request TEXT NOT NULL, turn TEXT NOT NULL, PRIMARY KEY(owner,question,version,request)
);
"""
GEOMETRY = """几何题沿外轮廓计数，区分长度和数量、内部公共边与外边界。遇到多幅图找规律，第一步必须逐图列出对应关系，特别检查凸起的形状是否随原图形边数而变、是否与原图形同种，不能只套第一个例子。用第二幅图代入验证通式。"""
RETRY = """
上一版未通过核对。请重新读题、换一种方法独立求解，先验证规律再计算。复核最后一步和 answer 是否一致。精简成两到三步，只输出完整 JSON。"""
active = {}
guard = threading.Lock()


def parse_card(text):
    clean = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text).strip()
    try:
        card = json.loads(clean)
        keys = ("idea", "answer", "check", "review")
        if type(card["answer"]) in (int, float):
            card["answer"] = str(card["answer"])
        if not all(isinstance(card[k], str) for k in keys) or not isinstance(card["steps"], list):
            raise ValueError
        steps = [{k: str(step.get(k) or "") for k in ("title", "body", "formula")} for step in card["steps"]]
        if not steps or not all(step["body"] or step["formula"] for step in steps):
            raise ValueError
        return {**{k: card[k] for k in keys}, "steps": steps}
    except (ValueError, TypeError, KeyError, AttributeError):
        return {"idea":"", "steps":[{"title":"解题过程","body":text,"formula":""}], "answer":"","check":"","review":""}


def agrees(answer, question):
    expected = question.get("answer")
    if expected is None or expected == "":
        return True
    if not isinstance(answer, str) or not 0 < len(answer) <= 512:
        return False
    if matches(answer, str(expected)):
        return True
    value = re.sub(r"^(?:正确)?(?:答案|结果)\s*(?:是|为|[:：])\s*", "", answer.strip()).rstrip("。.")
    options = question.get("options")
    if isinstance(options, list) and re.fullmatch("[A-Z]", value.upper()):
        index = ord(value.upper()) - ord("A")
        if index < len(options) and expected in options:
            value = str(options[index])
    return matches(value, str(expected))


def history(db, key):
    versions = []
    original = paper_questions().get(key[1])
    for version, card, payload in db.execute(
            "SELECT version,card,payload FROM review_cards WHERE owner=? AND question=? ORDER BY rowid DESC", key):
        saved = json.loads(card)
        if not agrees(saved.get("answer"), original or json.loads(payload)):
            continue  # Keep legacy data, but never display or build on a rejected lesson.
        turns = db.execute("SELECT turn FROM review_turns WHERE owner=? AND question=? AND version=? ORDER BY rowid", (*key, version))
        versions.append(dict(saved, version=version, turns=[json.loads(t) for t, in turns]))
    return versions


def generate(payload, model, phase):
    original = paper_questions().get(payload["id"])
    question = original or payload
    check = question.get("answer") not in (None, "")
    guide = CARD_GUIDE
    if question.get("topic") == "几何图形":
        guide += GEOMETRY
        text = question.get("text", "")
        if "向外作" in text and ("正多边形" in text or re.search(r"正\s*\d+\s*边形", text)):
            guide += "正多边形规律题可设边数为 n，沿一条原边数出两端保留的线段和新增多边形的外露边。若中段为公共边，需从新增多边形的边数中扣除它。"
    if question.get("options"):
        guide += "选项没有字母时，answer 填所选选项的完整原文。"
    subscription = model in SUBSCRIPTION_MODELS
    for attempt in range(1 if subscription else 2):
        if attempt:
            phase("retry")
            guide += RETRY
        if subscription:
            code, result = ai_owner.student_card(payload["id"], model)
        else:
            code, result = explain(payload, guide=guide, model=model, independent=bool(original and check),
                                   retry=bool(attempt), on_fallback=lambda: phase("fallback"))
        if code != 200:
            if result.get("truncated") and not attempt and not subscription:
                continue
            return code, result
        fields = parse_card(result["text"])
        if agrees(fields["answer"], question):
            return 200, dict(result, **fields, wrong=payload.get("wrong"), checked=check,
                             retried=bool(attempt), subscription=subscription)
    if subscription:
        return 422, {"error": "订阅讲解未通过答案核对，未保存，也未再次调用订阅。"}
    return 422, {"error": "两次讲解都未通过答案核对，未保存。请换个模型再试。"}


def handle(db, owner, data):
    action = data.get("action")
    if action == "index":
        return 200, {"ids":[i for i, in db.execute("SELECT DISTINCT question FROM review_cards WHERE owner=?", (owner,))]}
    qid = data.get("id")
    if not isinstance(qid, str) or not 0 < len(qid) <= 160:
        return 400, {}
    key = (owner, qid)
    if action == "read":
        return 200, {"versions": history(db, key), "subscriptions": ai_owner.student_models(qid)}
    if action == "status":
        with guard:
            return 200, {"phase":active.get(key, "")}
    request = data.get("request")
    if action not in ("generate","ask") or not isinstance(request,str) or not re.fullmatch("[a-zA-Z0-9-]{16,64}",request):
        return 400, {}
    with guard:
        if key in active:
            return 409, {"error":"这道题正在生成讲解，请稍后重试。"}
        active[key] = "generating"
    def phase(name):
        with guard:
            active[key] = name
    try:
        versions = history(db, key)
        if action == "generate":
            model = data.get("model")
            if model in SUBSCRIPTION_MODELS:
                if data.get("confirmSubscription") is not True or model not in ai_owner.student_models(qid):
                    return 403, {"error": "此题需开放订阅并确认使用订阅额度。"}
            elif model is not None and model not in FAMILY_MODELS:
                return 400, {"error": "请选择可用的家庭模型。"}
            exists = db.execute("SELECT 1 FROM review_cards WHERE owner=? AND question=? AND version=?", (*key, request)).fetchone()
            if exists and not any(c["version"] == request for c in versions):
                return 422, {"error": "该版本未通过答案核对，请重新讲解。"}
            if not exists and (not versions or data.get("regenerate") is True or model):
                payload = {k:data[k] for k in ("id","grade","text","topic","options","answer","explanation","meaning","wrong") if k in data}
                code, card = generate(payload, model, phase)
                if code != 200:
                    return code, card
                with db:
                    db.execute("INSERT INTO review_cards VALUES(?,?,?,?,?)", (*key,request,json.dumps(payload),json.dumps(card)))
        else:
            version, step, question = data.get("version"), data.get("step"), data.get("question")
            card = next((c for c in versions if c["version"] == version), None)
            if not card or type(step) is not int or not -1 <= step < len(card["steps"]) or not isinstance(question,str) or not 0 < len(question.strip()) <= 600:
                return 400, {"error":"请填写不超过 600 字的追问。"}
            if not any(t["request"] == request for t in card["turns"]):
                model = card["model"]
                subscription = card.get("subscription") or (card["provider"] == "codex" and model in SUBSCRIPTION_MODELS)
                # Earlier versions sent follow-ups to local models only. Keep those exchanges local.
                prior = [{"问":t["question"],"答":t["answer"][:650]} for t in card["turns"]
                         if t["step"] == step and (not subscription or t["model"] == model)][-4:]
                focus = "整题"
                if step >= 0:
                    item = card["steps"][step]
                    focus = f"第{step+1}步 {item['title']} {item['body']} {item['formula']}"[:2400]
                context = {"原讲解":card["text"][:6500], "所问步骤":focus,
                           "已有问答":prior, "本次追问":question.strip()}
                if subscription:
                    if data.get("confirmSubscription") is not True:
                        return 403, {"error": "请确认使用本版模型的订阅额度发送追问。"}
                    code, result = ai_owner.student_card(qid, model, followup=context)
                else:
                    raw, = db.execute("SELECT payload FROM review_cards WHERE owner=? AND question=? AND version=?",
                                      (*key, version)).fetchone()
                    code, result = explain(json.loads(raw), guide=ASK_GUIDE, followup=context, provider=card["provider"],
                                           model=model, on_fallback=lambda: phase("fallback"))
                if code != 200:
                    return code, result
                turn = dict(request=request,step=step,question=question.strip(),answer=result["text"],model=result["model"])
                with db:
                    db.execute("INSERT INTO review_turns VALUES(?,?,?,?,?)", (*key,version,request,json.dumps(turn)))
        return 200, {"versions":history(db,key)}
    finally:
        with guard:
            active.pop(key,None)
