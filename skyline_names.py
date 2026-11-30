"""Name a delivered street building using only its construction, on the host's local model."""
from collections import OrderedDict, deque
from dataclasses import dataclass
from http.client import HTTPException
import json
import threading
import time
from urllib.request import Request

from ink_vision import LOCAL, MODEL, URL
from model_usage import attempt, scope


TIMEOUT_SECONDS = 30
MAX_CALLS_PER_HOUR = 24
CACHE_LIMIT = 128
MAX_REPLY_BYTES = 16_384
_slot = threading.BoundedSemaphore(1)
_calls = deque()
_cache = OrderedDict()

USES = ("河畔住宅", "风口办公楼", "海湾观景楼")
MASCOTS = ("河狸", "企鹅", "橘猫", "水獭", "海鸥", "松鼠", "土拨鼠", "羊驼")
NICKNAMES = (
    ("赖床合作社", "抱枕保管处", "迷路拖鞋收容所", "深夜煎蛋公寓", "被窝气象站", "阳台晒尾巴协会"),
    ("假装很忙局", "打印机劝架室", "午休研究院", "摸鱼考勤处", "椅子转圈总部", "零食报销中心"),
    ("云朵称重站", "海风试吃台", "夕阳售后处", "浪花点名台", "望远镜配镜铺", "月亮候车亭"),
)


@dataclass(frozen=True)
class BuildingFeatures:
    site: int
    height: int
    windows: int
    profile: str
    variant: int


def building_features(site, floors, windows, address=0):
    """Summarize trusted saved floors (or legacy height); never forward the raw rows or address."""
    if type(site) is not int or not 0 <= site < len(USES):
        raise ValueError("街区用途无效")
    if type(address) is not int or address < 0:
        raise ValueError("地号无效")
    rows = floors if isinstance(floors, (list, tuple)) else ()
    height = len(rows) if isinstance(floors, (list, tuple)) else floors
    if type(height) is not int or not 1 <= height <= 256:
        raise ValueError("请先完成楼宇交付")
    if type(windows) is not int or not 0 <= windows <= 4 * height:
        raise ValueError("灯窗数无效")
    steadied = stepped = False
    for row in rows:
        if not isinstance(row, dict):
            continue
        steadied |= row.get("steadied") is True
        offset = row.get("offset")
        if type(offset) in (int, float) and -1 <= offset <= 1:
            stepped |= abs(offset) > .2
    profile = "沿岸"
    if steadied:
        profile = "稳楼"
    elif 2 * windows >= 7 * height:
        profile = "满窗灯火"
    elif stepped:
        profile = "错落"
    # Keep the variation finite and anonymous. Adjacent addresses receiving
    # the very same construction still get different palettes.
    variant = (address * 17 + site * 11 + height * 7 + windows) % 251
    return BuildingFeatures(site, height, windows, profile, variant)


def local_name(features):
    titles = NICKNAMES[features.site]
    return MASCOTS[features.variant % len(MASCOTS)] + titles[(features.variant // len(MASCOTS)) % len(titles)]


def _with_model(features):
    schema = {"type":"object","properties":{"name":{"type":"string"}},"required":["name"],"additionalProperties":False}
    brief = dict(用途=USES[features.site], 层数=features.height, 亮窗数=features.windows, 施工特色=features.profile,
                 灵感动物=MASCOTS[features.variant % len(MASCOTS)],
                 居民的怪差事=NICKNAMES[features.site][features.variant % len(NICKNAMES[features.site])])
    instructions = ("你是儿童城市游戏里的门牌作家。按建筑特点原创一个4至12个汉字的滑稽楼名。"
                    "让动物、家具或天气一本正经地做一件荒唐的小事，用具体画面制造笑点，例如拖鞋失物招领局。"
                    "把怪差事和施工特点改编成店招，例如灯太亮让枕头戴眼罩。用动作制造反差。"
                    "只给楼名，不照抄示例，不写真人名、辱骂、成人或暴力内容。")
    body = dict(model=MODEL, stream=False, think=False, format=schema,
                messages=[dict(role="system", content=instructions),
                          dict(role="user", content=json.dumps(brief, ensure_ascii=False))],
                options=dict(temperature=.8, num_ctx=2048, num_predict=96))
    request = Request(URL, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with attempt("ollama", MODEL) as usage:
        with LOCAL.open(request, timeout=TIMEOUT_SECONDS) as response:
            raw = response.read(MAX_REPLY_BYTES + 1)
        if len(raw) > MAX_REPLY_BYTES:
            raise ValueError("模型响应过长")
        reply = json.loads(raw)
        if not isinstance(reply, dict):
            raise ValueError("模型响应格式无效")
        usage.update(input=reply.get("prompt_eval_count"), output=reply.get("eval_count"))
        if reply.get("done_reason") == "length" or reply.get("done") is False:
            usage["status"] = "truncated"
            raise ValueError("模型输出不完整")
        message = reply.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise ValueError("缺少楼名")
        result = json.loads(message["content"])
        name = result.get("name") if isinstance(result, dict) else None
        if not isinstance(name, str) or not 4 <= len(name) <= 12 or not all("㐀" <= c <= "鿿" for c in name):
            raise ValueError("模型未给出可用的中文楼名")
        usage["status"] = "ok"
        return name


def suggest(features):
    """Call after the save commits, with an optional account_scope on this worker's own connection."""
    fallback = {"name": local_name(features), "source": "local"}
    tracking = scope.get()
    if (tracking and tracking[0].in_transaction) or not _slot.acquire(blocking=False):
        return fallback
    try:
        if features in _cache:
            _cache.move_to_end(features)
            return {"name": _cache[features], "source": "ai"}
        now = time.monotonic()
        while _calls and _calls[0] <= now - 3600:
            _calls.popleft()
        if len(_calls) >= MAX_CALLS_PER_HOUR:
            return fallback
        _calls.append(now)
        try:
            name = _with_model(features)
        except (OSError, ValueError, TypeError, HTTPException):
            return fallback
        _cache[features] = name
        if len(_cache) > CACHE_LIMIT:
            _cache.popitem(last=False)
        return {"name": name, "source": "ai"}
    finally:
        _slot.release()
