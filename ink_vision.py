"""Local-only vision assessment of isolated student ink, with an independent reference pass."""
import ai_nodes
from model_usage import attempt

import base64
import io
import json
from functools import lru_cache
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

MODEL = "qwen3-vl:4b-instruct"
URL = "http://127.0.0.1:11434/api/chat"
LOCAL = ai_nodes.POOL or build_opener(ProxyHandler({}))


@lru_cache(maxsize=1)
def exemplars():
    path = Path(__file__).parent / "dist/client/handwriting-samples.js"
    rows = json.loads(path.read_text(encoding="utf8").split("=", 1)[1].strip().removesuffix(";"))
    return {char: strokes for char, clue, strokes in rows}


def ink_image(strokes):
    from PIL import Image, ImageDraw
    image = Image.new("RGB", (336, 336), "white")
    draw = ImageDraw.Draw(image)
    for stroke in strokes:
        points = [(round(8 + x * 3.2), round(8 + y * 3.2)) for x, y in stroke]
        draw.line(points, fill="black", width=8, joint="curve")
        for x, y in (points[0], points[-1]):
            draw.ellipse((x-3, y-3, x+3, y+3), fill="black")
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return base64.b64encode(stream.getvalue()).decode("ascii")


def choose(prompt, images, values):
    schema = {"type":"object", "properties":{"choice":{"type":"string","enum":values}},
              "required":["choice"], "additionalProperties":False}
    body = {"model":MODEL, "stream":False, "think":False, "format":schema,
            "messages":[{"role":"user","content":prompt,"images":images}],
            "options":{"temperature":0,"num_ctx":4096,"num_predict":32},"keep_alive":"15m"}
    request = Request(URL, data=json.dumps(body).encode(), headers={"Content-Type":"application/json"})
    with attempt("ollama", MODEL) as usage:
        with LOCAL.open(request, timeout=60) as response:
            result = json.load(response)
            usage.update(input=result.get("prompt_eval_count"), output=result.get("eval_count"))
            message = result["message"]["content"]
        choice = json.loads(message)["choice"]
        if choice not in values:
            raise ValueError("Unexpected model choice")
        usage["status"] = "ok"
    return choice


def vision_assessment(strokes, target):
    image = ink_image(strokes)
    chars = list(exemplars())
    char = choose(f"识别白底黑字。学生共落笔{len(strokes)}次，断笔和连笔也有可能。请观察是否有竖笔和交叉，只根据实际笔迹选择一个汉字。一、二、三、十、人、大、木、本之外或难以辨认请选择不清楚。",
                  [image], chars + ["不清楚"])
    result = {"model":MODEL, "visualCharacter":char if char in chars else ""}
    if char == target:
        tips = {"基本协调":"", "横画间距":"可以对照范字看看横画之间的距离。",
                "撇捺舒展":"可以对照范字看看撇、捺伸展的长度。",
                "交叉位置":"可以对照范字看看笔画相交的位置。", "难以判断":""}
        applicable = ["基本协调","难以判断"]
        if target in "二三本": applicable.append("横画间距")
        if target in "人大木本": applicable.append("撇捺舒展")
        if target in "十大木本": applicable.append("交叉位置")
        try:
            aspect = choose("第一张是学生笔迹，第二张是范字。只评结构，宽容正常手写差异。仅选择最明显的一项差异，差异不明显选基本协调，看不清选难以判断。",
                        [image, ink_image(exemplars()[target])], applicable)
        except (OSError, ValueError, KeyError, TypeError):
            return result  # Preserve the blind reading; trajectory measurements remain available.
        result["structureAspect"] = aspect
        result["structureTip"] = tips[aspect]
    return result

