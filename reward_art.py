"""Editable reward descriptions and illustrations drafted by the household Ollama."""
import base64
from http.client import HTTPException
from io import BytesIO
import json
import re
from threading import BoundedSemaphore
from urllib.request import Request

from PIL import Image, ImageDraw, ImageOps

import family_growth as family
from ink_vision import LOCAL, MODEL, URL
from model_usage import account_scope, attempt


_slots = BoundedSemaphore(1)
JPEG_PREFIX = "data:image/jpeg;base64,"


def jpeg_bytes(image):
    out = BytesIO()
    image.save(out, "JPEG", quality=86, optimize=True)
    return out.getvalue()


def normalize_image(value):
    family.require(isinstance(value,str) and value.startswith(JPEG_PREFIX) and len(value)<=1_000_000,
                   "请选择有效的奖励图片。")
    try:
        raw = base64.b64decode(value[len(JPEG_PREFIX):], validate=True)
        with Image.open(BytesIO(raw), formats=["JPEG"]) as source:
            if max(source.size)>1280:
                raise ValueError
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((640,640),Image.Resampling.LANCZOS)
            return jpeg_bytes(image)
    except (ValueError, OSError, Image.DecompressionBombError) as exc:
        raise family.Invalid(400,"无法读取奖励图片，请重新选择。") from exc


COLOR = {"type":"string","pattern":"^#[0-9A-Fa-f]{6}$"}
SHAPE = {"type":"object","required":["detail","shape","color","points"],"properties":{
    "detail":{"type":"string"},
    "shape":{"enum":["ellipse","rectangle","polygon"]},"color":COLOR,
    "points":{"type":"array","minItems":4,"maxItems":24,"items":{"type":"integer","minimum":0,"maximum":100}}}}
SCENE = {"type":"object","required":["symbol","background","layers"],"properties":{
    "symbol":{"type":"string","minLength":1,"maxLength":12},
    "background":COLOR,"layers":{"type":"array","minItems":5,"maxItems":20,"items":SHAPE}}}
DESCRIPTION = {"type":"object","properties":{"description":{"type":"string"}},"required":["description"]}


def color(s):
    if not isinstance(s,str) or not re.fullmatch(r"#[0-9a-fA-F]{6}",s):
        raise ValueError("invalid color")
    return s


def illustration(scene):
    image = Image.new("RGB",(600,600),color(scene["background"]))
    draw = ImageDraw.Draw(image)
    layers = scene["layers"]
    if not isinstance(layers,list) or not 2<=len(layers)<=20:
        raise ValueError("invalid layer count")
    for layer in layers:
        points = layer["points"]
        if (not isinstance(points,list) or not 4<=len(points)<=24 or len(points)%2
                or any(type(n) is not int or not 0<=n<=100 for n in points)):
            raise ValueError("invalid points")
        xy = [(6*x,6*y) for x,y in zip(points[::2],points[1::2])]
        fill = color(layer["color"])
        if layer["shape"]=="polygon" and len(xy)>=3:
            draw.polygon(xy,fill=fill)
        elif layer["shape"] in ("rectangle","ellipse"):
            xs,ys = zip(*xy)
            box = (min(xs),min(ys),max(xs),max(ys))
            if layer["shape"]=="ellipse":
                draw.ellipse(box,fill=fill)
            else:
                draw.rectangle(box,fill=fill)
        else:
            raise ValueError("invalid shape")
    image.thumbnail((400,400),Image.Resampling.LANCZOS)
    return JPEG_PREFIX+base64.b64encode(jpeg_bytes(image)).decode("ascii")


def generate(db, actor, data):
    part = family.choice(data,"part",{"image","description"})
    title = family.text_value(data,"title",60)
    context = {"奖励名称":title,"奖励类型":family.choice(data,"kind",family.family_shop.KINDS),
               "兑现说明":family.text_value(data,"instructions",200,optional=True)}
    if part=="image":
        context["奖励介绍"] = family.text_value(data,"description",400,optional=True)
        prompt = ("为儿童家庭奖励设计方形贴纸插画。symbol选一个最贴合奖品的彩色emoji，稍后会绘在正中央。"
                  "根据奖品场景设计背景图层，与中央主体呼应，例如露营可以用远山、夕阳和草坡衬托帐篷。"
                  "按从远到近的遮挡顺序绘制，每层detail只写部件名。画布左上角为(0,0)，右下角为(100,100)。"
                  "让图形铺满画面四周，中间留出主体空间。用polygon画轮廓，"
                  "points为至少三个顶点的扁平数字列表，ellipse和rectangle用四个数字[x1,y1,x2,y2]。"
                  "用柔和明亮的底色、清晰的剪影和对比色，不写文字。")
    else:
        prompt = "为孩子写一两句自然、具体且有吸引力的中文奖励介绍。60字以内。只描述提供的奖励，不编造价格、数量和兑现承诺。"
    family.require(_slots.acquire(blocking=False),"奖励 AI 正在生成另一份草稿，请稍后再试。",429)
    try:
        body = dict(model=MODEL,stream=False,think=False,format=SCENE if part=="image" else DESCRIPTION,
                    messages=[{"role":"system","content":prompt},{"role":"user","content":json.dumps(context,ensure_ascii=False)}],
                    options={"temperature":0.45,"num_predict":1600 if part=="image" else 180,"num_ctx":4096})
        request = Request(URL,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
        with account_scope(db,actor,"奖励插画" if part=="image" else "奖励介绍"), attempt("ollama",MODEL) as usage:
            with LOCAL.open(request,timeout=90) as response:
                result = json.load(response)
            draft = json.loads(result["message"]["content"])
            if part=="image":
                result_fields = {"image":illustration(draft),"symbol":family.text_value(draft,"symbol",12)}
            else:
                result_fields = {"description":family.text_value(draft,"description",400)}
            usage.update(status="ok",input=result.get("prompt_eval_count"),output=result.get("eval_count"))
            return result_fields
    except (ValueError, KeyError, TypeError, AttributeError, OSError, HTTPException) as exc:
        raise family.Invalid(503,"家庭 AI 暂时无法生成这份草稿。可以重试，或自行填写介绍、上传图片。") from exc
    finally:
        _slots.release()
