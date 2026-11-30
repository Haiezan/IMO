"""Preview one small, parent-editable task using the household's local Ollama."""
from datetime import date, timedelta
from http.client import HTTPException
import json
from threading import BoundedSemaphore
from urllib.request import Request

from family_growth import CATEGORIES, choice, integer, text_value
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
