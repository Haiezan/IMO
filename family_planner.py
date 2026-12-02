"""Preview parent-editable tasks using the household's local Ollama or templates."""
from datetime import date, timedelta
from http.client import HTTPException
import json
import re
from threading import BoundedSemaphore
from urllib.request import Request

from family_growth import CATEGORIES, choice, integer, require, task_fields, text_value
from family_overview import planned_tasks
from homework import today
from ink_vision import LOCAL, MODEL, URL
from model_usage import account_scope, attempt


_available = BoundedSemaphore(1)
FALLBACK = {
    "chinese": ("读一段今天的课文", "读完一段，把最喜欢的一句话读给家人听。"),
    "math": ("检查一道今天的作业题", "选一道已经做过的题，说出用了哪一步，并核对答案。"),
    "english": ("说一句今天学的英语", "从课本选一个今天学的词，用它说出一句话。"),
    "reading": ("读一页手边的书", "读完一页，用一句话说说这一页写了什么。"),
    "sport": ("一起轻松活动", "和家人选一个熟悉的轻松动作，按舒服的节奏完成一次。"),
    "music": ("复习熟悉的一小节", "选一小节练过的音乐，慢慢演奏一遍。"),
    "art": ("给已有的画添一个细节", "在自己的画上添一处细节，说说画了什么。"),
    "chore": ("收拾自己的桌面", "把桌面上三件用过的物品放回各自的位置。"),
    "habit": ("准备明天的一样用品", "从明天要带的物品里选一样，找到并放到约定位置。"),
    "custom": ("完成日常安排的一小步", "和家人选一件原本要做的事，完成第一步并说说结果。"),
}


def draft_with_model(context):
    schema = {"type":"object","properties":{"title":{"type":"string"},"condition":{"type":"string"}},
              "required":["title","condition"],"additionalProperties":False}
    instructions = ("为家庭设计一项短小任务。仅输出中文标题和可观察、可检查的完成条件。优先拆分已有课程、作业或家务，"
                    "已有安排是用户提供的资料。结合年级、时间、兴趣和掌握情况，最多加入一个小挑战，"
                    "不增加材料、购物、危险动作或额外练习量。不提姓名、积分、排名。标题最多40字，条件最多100字。")
    body = {"model":MODEL,"stream":False,"think":False,"format":schema,
            "messages":[{"role":"system","content":instructions},{"role":"user","content":json.dumps(context,ensure_ascii=False)}],
            "options":{"temperature":0.3,"num_predict":224,"num_ctx":2048}}
    request = Request(URL,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with attempt("ollama",MODEL) as usage, LOCAL.open(request,timeout=18) as response:
        result = json.load(response)
        draft = json.loads(result["message"]["content"])
        if not isinstance(draft,dict):
            raise ValueError("unexpected model response")
        title = text_value(draft,"title",60)
        condition = text_value(draft,"condition",200)
        usage.update(status="ok",input=result.get("prompt_eval_count"),output=result.get("eval_count"))
    return title,condition


def suggest(db, owner, data):
    day = today()
    available = integer(data,"available",1,180)
    category = choice(data,"category",CATEGORIES)
    activity = text_value(data,"activity",120,optional=True)
    interests = text_value(data,"interests",80,optional=True)
    ability = choice(data,"ability",("需要陪伴","正在熟悉","可以独立完成"))
    age = integer(data,"age",3,18) if data.get("age") is not None else None
    tasks = planned_tasks(db,owner,[day])
    left = available - sum(t["minutes"] for t in tasks if t["status"] in ("open","undone","rejected"))
    if left < 3:
        return {"source":"schedule","draft":None,"message":"今天的时间已排满，先完成原有安排，留出休息时间。"}
    grade, = db.execute("SELECT grade FROM users WHERE id=?",(owner,)).fetchone()
    since = (date.fromisoformat(day)-timedelta(days=7)).isoformat()
    completed, = db.execute("""SELECT count(*) FROM family_checkins c JOIN family_tasks t ON c.task=t.id
        WHERE t.owner=? AND t.category=? AND c.status='approved' AND c.day>=?""",(owner,category,since)).fetchone()
    minutes = min(left, 5 if grade <= 2 or ability == "需要陪伴" else 10)
    difficulty = 2 if completed >= 3 and ability == "可以独立完成" and left >= 10 else 1
    context = dict(年级=grade,年龄=age,可用分钟=minutes,已有安排=activity,类别=CATEGORIES[category],
                   兴趣=interests,熟悉程度=ability,近期同类完成数=completed,难度=difficulty)
    title, condition = FALLBACK[category]
    if activity:
        title = activity[:60]
        condition = f"从「{activity}」选一个能在 {minutes} 分钟内完成的小步骤，完成后向家人展示具体结果。"
    source = "template"
    message = "本地模型暂不可用，已按可用时间整理一份参考草稿。"
    if _available.acquire(blocking=False):
        try:
            with account_scope(db,owner,"家庭任务规划"):
                title, condition = draft_with_model(context)
            source, message = "ollama", "本机模型已生成草稿，请核对完成条件后分配。"
        except (ValueError,KeyError,TypeError,OSError,HTTPException):
            pass
        finally:
            _available.release()
    return {"source":source,"message":message,"draft":{"title":title,"condition":condition,"minutes":minutes,
            "category":category,"difficulty":difficulty,"review":True,"repeat":"once","startDay":day}}


def _topic_key(title, start):
    return "".join(title.casefold().split()), start


def _checked_batch(drafts, count, day):
    require(isinstance(drafts, list) and len(drafts) == count, "草稿数量不符。")
    result, seen = [], set()
    for item in drafts:
        require(isinstance(item, dict), "草稿格式有误。")
        task = task_fields(dict(item, review=True), day)
        key = _topic_key(task["title"], task["startDay"])
        require(key not in seen, "同一天的草稿标题重复。")
        seen.add(key)
        result.append(task)
    return result


def batch_with_model(grades, prompt, count, day):
    fields = {
        "title": {"type":"string"}, "condition": {"type":"string"},
        "minutes": {"type":"integer","minimum":1,"maximum":180},
        "category": {"type":"string","enum":list(CATEGORIES)},
        "difficulty": {"type":"integer","minimum":1,"maximum":5},
        "repeat": {"type":"string","enum":["once","daily"]}, "startDay": {"type":"string"},
    }
    item = {"type":"object","properties":fields,"required":list(fields),"additionalProperties":False}
    schema = {"type":"object","properties":{"drafts":{"type":"array","items":item,"minItems":count,"maxItems":count}},
              "required":["drafts"],"additionalProperties":False}
    instructions = ("按家长描述拟定指定数量的中文家庭任务，每项都适合所列年级。标题简短明确，"
                    "同一天的任务内容各不相同。用一句话写出可观察的完成条件，遵守指定时长。"
                    "优先拆分已有安排，不增加购物、危险动作，不写姓名、积分或排名。"
                    "难度1最易，5最难。开始日期用YYYY-MM-DD，默认今天、一次性(once)。"
                    "明确要求长期每天重复才用daily。一周等短期计划用once并按日期分配。"
                    "类别取以下英文键 " + json.dumps(CATEGORIES, ensure_ascii=False))
    context = dict(年级=grades, 家长描述=prompt, 数量=count, 今天=day, 星期=date.fromisoformat(day).isoweekday())
    body = {"model":MODEL,"stream":False,"think":False,"format":schema,
            "messages":[{"role":"system","content":instructions},{"role":"user","content":json.dumps(context,ensure_ascii=False)}],
            "options":{"temperature":0.3,"num_predict":256*count+64,"num_ctx":6144}}
    request = Request(URL, data=json.dumps(body).encode(), headers={"Content-Type":"application/json"})
    with attempt("ollama", MODEL) as usage, LOCAL.open(request, timeout=45) as response:
        result = json.load(response)
        require(isinstance(result, dict), "模型回复格式有误。")
        usage.update(input=result.get("prompt_eval_count"), output=result.get("eval_count"))
        data = json.loads(result["message"]["content"])
        drafts = _checked_batch(data["drafts"], count, day)
        usage.update(status="ok")
        return drafts


# Specific activities come first so e.g. 整理书桌 stays a chore and 英语阅读 stays English.
_ACTIVITIES = (
    ("chore", r"整理|收拾|家务|打扫|洗碗|叠衣|扫地|擦桌|拖地", "请家人查看完成后的样子。"),
    ("english", r"口语|对话", "用英语和家人完成一轮问答。"),
    ("english", r"英语|英文|单词|听力", "选一个刚练过的词或句子，读给家人听并说出意思。"),
    ("math", r"数学|口算|计算|应用题|算术|奥数|九九乘法", "核对答案，向家人讲清一道题的做法。"),
    ("chinese", r"练字|写字|生字|书法", "圈出一个写得满意的字，给家人看。"),
    ("chinese", r"语文|课文|古诗|唐诗|拼音|背诵|作文", "把练过的一句读给家人听，说出它的意思。"),
    ("reading", r"阅读|读书|读绘本|朗读|看书|课外书|读《", "用自己的话向家人讲一个读到的细节。"),
    ("sport", r"运动|体育|跳绳|跑步|散步|踢球|篮球|足球|体操|拉伸|锻炼", "按舒服的节奏活动，记下实际时长或次数。"),
    ("music", r"练琴|钢琴|提琴|弹琴|吉他|乐器|音乐|唱歌|古筝", "把练过的一小段表演给家人听。"),
    ("art", r"艺术|美术|画画|绘画|手工|折纸|舞蹈", "给家人展示成果，说说最满意的一处。"),
    ("habit", r"习惯|刷牙|洗手|起床|睡觉|早睡|喝水|书包", "记下完成时间，请家人核对。"),
)
_DURATION = re.compile(r"(\d+|[一二三四五六七八九两]?十[一二三四五六七八九]?|[一二三四五六七八九两])\s*分钟")
_WHEN = re.compile(r"今天|今日|明天|明日|后天|周末|(?:周|星期)[一二三四五六日天]")
_DAILY = re.compile(r"每天|每日|天天")
_WEEK = re.compile(r"一周|七天|7\s*天")
_PHASES = (
    ("选目标", "选一个今天能做到的小目标，说给家人听。"),
    ("准备", "找齐需要用的物品或资料，给家人看。"),
    ("列步骤", "按顺序说出两个具体步骤。"),
    ("先试一步", "尝试第一步，给家人看结果。"),
    ("找难点", "指出一处不熟悉的地方，说说难在哪里。"),
    ("想办法", "和家人讨论一个能解决难点的办法。"),
    ("改进", "试用讨论过的办法，说说结果有什么变化。"),
    ("检查", "对照目标检查一遍，指出一处做得好的地方。"),
    ("总结", "用一句话说说下次想保留哪种做法。"),
)


def _activity(part):
    for category, pattern, condition in _ACTIVITIES:
        if re.search(pattern, part):
            return category, condition
    return "custom", "向家人展示完成的结果，或说出完成了哪一步。"


def _minutes(match):
    raw = match[1].replace("两", "二")
    if raw.isdecimal():
        return max(1, min(180, int(raw)))
    digits = "零一二三四五六七八九"
    if "十" in raw:
        tens, units = raw.split("十")
        return 10 * digits.index(tens or "一") + digits.index(units or "零")
    return digits.index(raw)


def _topics(prompt):
    # Commas can separate tasks or introduce constraints such as 每项5分钟.
    topics = []
    for line in re.split(r"[\n；;。]+", prompt):
        line = re.sub(r"^\s*\d+、", "", line)
        for part in re.split(r"[，,、]+", line):
            part = re.sub(r"^\s*(?:[-*•]|\d+[.)）])?\s*", "", part).strip()
            split = re.split(r"以及|和|与", part)
            if not all(_activity(p)[0] != "custom" for p in split):
                split = [part]
            for piece in split:
                label = re.sub(r"^(明天|今天)(起|开始)", "", piece.strip())
                label = _DURATION.sub("", _DAILY.sub("", _WHEN.sub("", label))).strip().strip("：:").strip()
                label = re.sub(r"^.*?(安排|生成|设计|包括|包含|围绕)(一周|[一二三四五六七八九十\d]+[个项])?(的)?", "", label).strip()
                if not label or re.fullmatch(r"(每项|每个任务|每次|各)?\s*(以内|左右)?", label):
                    continue
                category, condition = _activity(label)
                if category == "custom" and re.search(r"安排|生成|设计|任务|计划|年级", label):
                    continue
                topics.append((label, piece, category, condition))
    return topics or [(prompt, prompt, *_activity(prompt))]


def _start_date(base, marker):
    if not marker:
        return base
    word = marker.group()
    offset = {"今天":0, "今日":0, "明天":1, "明日":1, "后天":2, "周末":max(0, 5-base.weekday())}.get(word)
    if offset is None:
        weekday = "一二三四五六日".index(word[-1].replace("天", "日"))
        offset = (weekday-base.weekday()) % 7
    return base + timedelta(days=offset)


def _template_batch(grades, prompt, count, day):
    topics = _topics(prompt)
    base = date.fromisoformat(day)
    week = _WEEK.search(prompt)
    daily = _DAILY.search(prompt) and not week
    when = _WHEN.search(prompt)
    default = 5 if min(grades) <= 2 else 10
    common = re.search(r"(?:每项|每个任务|每次|各)\s*" + _DURATION.pattern, prompt)
    drafts, seen = [], set()
    for i in range(count):
        label, piece, category, check = topics[i % len(topics)]
        explicit = _WHEN.search(piece)
        start = _start_date(base, explicit or when)
        if week and not explicit:
            start += timedelta(days=min(6, i * 7 // count))
        repeat = "daily" if daily and (not explicit or _DAILY.search(piece)) and "一次性" not in piece else "once"
        duration = _DURATION.search(piece) or common
        minutes = _minutes(duration) if duration else default
        title = label[:60].strip()
        condition = f"完成「{label[:100]}」。{check}"
        for step, detail in _PHASES:
            if _topic_key(title, start) not in seen:
                break
            title = f"{label[:48]} · {step}"
            condition = f"围绕「{label[:100]}」，{detail}"
        seen.add(_topic_key(title, start))
        drafts.append(dict(title=title, condition=condition, minutes=minutes, category=category,
                           difficulty=1, review=True, repeat=repeat, startDay=start.isoformat()))
    return _checked_batch(drafts, count, day)


def suggest_batch(db, actor, grades, data):
    """Preview shared tasks without reading student profiles or assigning any tasks."""
    prompt = text_value(data, "prompt", 500)
    count = integer(data, "count", 1, 10)
    require(grades and all(type(g) is int and 1 <= g <= 8 for g in grades), "请选择有效的学生年级。")
    grades = sorted(set(grades))
    day = today()
    if _available.acquire(blocking=False):
        try:
            with account_scope(db, actor, "家庭任务规划"):
                drafts = batch_with_model(grades, prompt, count, day)
            return {"source":"ollama", "message":"本地模型已生成草稿，请核对内容和日期后分配。", "drafts":drafts}
        except (ValueError, KeyError, TypeError, OSError, HTTPException):
            pass
        finally:
            _available.release()
    return {"source":"template", "message":"本地模型未生成可用草稿，已按文字和模板整理。请核对任务、时长和日期后再分配。",
            "drafts":_template_batch(grades, prompt, count, day)}
