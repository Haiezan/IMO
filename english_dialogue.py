"""Build a bounded tutor vocabulary from the student's published scope."""
import hashlib
import json

from english_engine import Context

FREE = "自由聊天 · 聊聊爱好和日常生活"


def scope(db, owner, grade):
    ctx = Context(db, owner, grade)
    if not ctx.selected:
        return None
    items = ctx.concepts(ctx.selected, ctx.lessons)
    if not items:
        return None
    identity = json.dumps([ctx.book_id, ctx.revision, sorted(ctx.selected), sorted(ctx.lessons)])
    # A separate resumable lesson for each scope. All share one reward slot.
    key = 10 + int(hashlib.sha256(identity.encode()).hexdigest()[:15], 16)
    title = "教材对话 · " + str(ctx.book["grade"])+"年级"+ctx.book["volume"]+" · "+ctx.units[ctx.selected[0]]["title"]
    if len(ctx.selected)>1:
        title += f" 等 {len(ctx.selected)} 个单元"
    questions, expressions = {}, {}
    for item in items:
        for entry in item.get("lines", [item]):
            text = entry["en"].strip()
            if len(text)>150:
                continue
            if text.endswith(("?", "？")):
                questions[text] = entry.get("zh", "")
            else:
                expressions[text] = entry.get("zh", "")
    # Spread a large book across the prompt budget instead of taking only unit one.
    def sample(pool):
        values = list(pool.items())
        return values[::max(1,len(values)//16)][:20]
    prompts = [(en, zh) for en,zh in sample(questions)]
    for en,zh in sample(expressions):
        prompts.append((f'Can you use “{en}”?', f"试着用“{zh or en}”说一句话，也可以替换人物或物品。"))
    if not prompts:
        return None
    return dict(key=key,title=title,prompts=prompts,words=sample(expressions))


def turn(ai, grade, scope, turns):
    asked = {t.get("teacher") for t in turns}
    remaining = [(q,h) for q,h in scope["prompts"] if q not in asked]
    candidates = remaining or scope["prompts"]
    instruction = (scope["title"] + "。根据上次回答，从下面的候选中选择最合适的一句，"
                   "say 必须逐字引用，不附加其它文字。候选：" +
                   json.dumps([q for q,_ in candidates],ensure_ascii=False))
    response = ai(grade,instruction,turns)
    question,hint = next(((q,h) for q,h in candidates if q==response["say"]), candidates[0])
    words = [en+" "+zh for en,zh in scope["words"] if len(en)<32][:3]
    return dict(teacher=question,keywords=words,frame=hint,scoped=True)
