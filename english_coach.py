"""Optional local prioritization of verified advice. No open-ended AI output."""
import json
import threading
from functools import lru_cache
from urllib.request import Request

import admin_console
import english_engine as engine
import model_usage
from ink_vision import LOCAL, MODEL, URL

WORKER = threading.Lock()


def suggestions(ctx):
    items = ctx.concepts(ctx.selected, ctx.lessons)
    pairs = [(item, ctx.states.get(item["id"], {})) for item in items]
    options = []
    if not items:
        return ["先去书架选一个单元吧。书架空的时候，可以先练英语口语。"]
    due = sum(bool(s) and s["due"] <= ctx.now for _,s in pairs)
    if due:
        options.append(f"选中的内容有 {due} 项到期了。去智能复习练一小组，想不起来时可以点提示。")
    weak = [(i,s) for i,s in pairs if s.get("weak")]
    if weak:
        i,s = max(weak,key=lambda pair:pair[1]["wrong"])
        mode = (s.get("lastWrong") or {}).get("mode")
        strategy = ("先慢速听，再闭眼听一遍" if mode in ("listen","dictation") else
                    "遮住原文拼一次，再对照字母或语序" if mode in ("spell","cloze","sort") else
                    "先说出意思，再换种题型试一次")
        options.append(f"有 {len(weak)} 项需要巩固。去我的错题找「{i['en'][:60]}」，{strategy}。")
    only_read = sum(i["kind"]=="word" and "recognition" in s.get("skills",{}) and
                    "spelling" not in s["skills"] for i,s in pairs)
    if only_read and "spell" not in ctx.settings["disabled"]:
        options.append(f"选中的单词里有 {only_read} 个练过认读，还没练拼写。挑一个熟悉的词，试着自己拼出来。")
    if ctx.settings["new"] and any(not s and i["kind"]=="word" for i,s in pairs):
        options.append("还有新单词可以认识。先挑两个，听一遍，再说说它们的意思。")
    return options or ["选一段熟悉的内容，试着不看原文说一遍。下次复习时间可以在学习报告中查看。"]


@lru_cache(maxsize=128)
def choose(day, grade, options):
    # The caller has already removed textbook words. No student identifiers or raw answers.
    body = dict(model=MODEL, stream=False, think=False, format="json",
                messages=[dict(role="system",content=f"为{grade}年级孩子选择一项最适合现在做的短练习。"
                               '优先考虑遗忘和错题。只返回 JSON {"index":序号}，序号从 0 开始。'),
                          dict(role="user",content=json.dumps(options,ensure_ascii=False))],
                options=dict(num_predict=32,temperature=0))
    req = Request(URL,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with model_usage.attempt("ollama",MODEL) as usage:
        with LOCAL.open(req,timeout=10) as response:
            packet = json.loads(response.read(32768))
        index = json.loads(packet["message"]["content"])["index"]
        if type(index) is not int or not 0 <= index < len(options):
            raise ValueError("Invalid advice choice")
        usage.update(status="ok",input=packet.get("prompt_eval_count"),output=packet.get("eval_count"))
    return index


def advise(db, owner, grade):
    with db:
        db.execute("BEGIN")
        ctx = engine.Context(db,owner,grade)
        choices = suggestions(ctx)
    fallback = dict(source="规则建议",message=choices[0])
    if len(choices)<2 or not WORKER.acquire(blocking=False):
        return fallback
    try:
        since = admin_console.period({"days":"1"})[0]
        calls = db.execute("""SELECT count(*) FROM model_calls WHERE owner=? AND finished>=?
            AND feature='英语学习建议'""",(owner,since)).fetchone()[0]
        if calls>=3:
            return fallback
        options = tuple(s.partition("「")[0]+"这一项"+s.rpartition("」")[2] if "「" in s else s for s in choices)
        with model_usage.account_scope(db,owner,"英语学习建议",track=True):
            selected = choose(ctx.day,grade,options)
        return dict(source="本机 AI 选择",message=choices[selected])
    except (OSError, ValueError, KeyError, TypeError, IndexError, RecursionError):
        return fallback
    finally:
        WORKER.release()
