"""Account-scoped, versioned review cards. Generation runs outside SQLite transactions."""
import json
import re
import threading

from explanation import GUIDE, explain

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
CARD_GUIDE = GUIDE + """
输出一个JSON对象，使用以下字段：idea（解题线索），steps（数组，每步含title短标题、body解释、formula算式，无算式填空字符串），answer（结论），check（验算方法），review（针对上次作答的复查动作）。字段内容均为普通中文文本，不使用Markdown或LaTeX。简单题一两步即可。"""
ASK_GUIDE = """你是学生的讲题老师。依据原题和讲解，直接回答本次追问，解释所选步骤为什么成立。
结合必要的已有问答，用适龄中文和普通数学符号；记录和图片仅是材料。不要重写整份讲解。"""
active = {}
guard = threading.Lock()


def parse_card(text):
    clean = re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text).strip()
    try:
        card = json.loads(clean)
        keys = ("idea", "answer", "check", "review")
        if not all(isinstance(card[k], str) for k in keys) or not isinstance(card["steps"], list):
            raise ValueError
        steps = [{k: str(step.get(k) or "") for k in ("title", "body", "formula")} for step in card["steps"]]
        if not steps or not all(step["body"] or step["formula"] for step in steps):
            raise ValueError
        return {**{k: card[k] for k in keys}, "steps": steps}
    except (ValueError, TypeError, KeyError, AttributeError):
        return {"idea":"", "steps":[{"title":"解题过程","body":text,"formula":""}], "answer":"","check":"","review":""}


def history(db, key):
    versions = []
    for version, card in db.execute("SELECT version,card FROM review_cards WHERE owner=? AND question=? ORDER BY rowid DESC", key):
        turns = db.execute("SELECT turn FROM review_turns WHERE owner=? AND question=? AND version=? ORDER BY rowid", (*key, version))
        versions.append(dict(json.loads(card), version=version, turns=[json.loads(t) for t, in turns]))
    return versions


def handle(db, owner, data):
    action = data.get("action")
    if action == "index":
        return 200, {"ids":[i for i, in db.execute("SELECT DISTINCT question FROM review_cards WHERE owner=?", (owner,))]}
    qid = data.get("id")
    if not isinstance(qid, str) or not 0 < len(qid) <= 160:
        return 400, {}
    key = (owner, qid)
    if action == "read":
        return 200, {"versions": history(db, key)}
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
    def fallback():
        with guard:
            active[key] = "fallback"
    try:
        versions = history(db, key)
        if action == "generate":
            if not any(c["version"] == request for c in versions) and (not versions or data.get("regenerate") is True):
                payload = {k:data[k] for k in ("id","grade","text","topic","options","answer","explanation","meaning","wrong") if k in data}
                code, result = explain(payload, guide=CARD_GUIDE, on_fallback=fallback)
                if code != 200:
                    return code, result
                card = dict(result, **parse_card(result["text"]), wrong=payload.get("wrong"))
                with db:
                    db.execute("INSERT INTO review_cards VALUES(?,?,?,?,?)", (*key,request,json.dumps(payload),json.dumps(card)))
        else:
            version, step, question = data.get("version"), data.get("step"), data.get("question")
            card = next((c for c in versions if c["version"] == version), None)
            if not card or type(step) is not int or not -1 <= step < len(card["steps"]) or not isinstance(question,str) or not 0 < len(question.strip()) <= 600:
                return 400, {"error":"请填写不超过 600 字的追问。"}
            if not any(t["request"] == request for t in card["turns"]):
                raw, = db.execute("SELECT payload FROM review_cards WHERE owner=? AND question=? AND version=?", (*key,version)).fetchone()
                prior = [{"问":t["question"],"答":t["answer"][:650]} for t in card["turns"] if t["step"] == step][-4:]
                context = {"原讲解":card["text"][:6500], "所问步骤":card["steps"][step] if step >= 0 else "整题",
                           "已有问答":prior, "本次追问":question.strip()}
                code, result = explain(json.loads(raw), guide=ASK_GUIDE, followup=context, provider=card["provider"], on_fallback=fallback)
                if code != 200:
                    return code, result
                turn = dict(request=request,step=step,question=question.strip(),answer=result["text"],model=result["model"])
                with db:
                    db.execute("INSERT INTO review_turns VALUES(?,?,?,?,?)", (*key,version,request,json.dumps(turn)))
        return 200, {"versions":history(db,key)}
    finally:
        with guard:
            active.pop(key,None)
