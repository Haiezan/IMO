"""Rebuild the browser question bank from the four source directories (PyMuPDF, Pillow)."""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
import re

import fitz
from PIL import Image

BASE = Path(__file__).resolve().parent
DIST = BASE / "dist" / "client"
SCALE = 2
MARKER = re.compile(r"^(\d{1,3})[.．](?!\d)")
SIMPLE = re.compile(r"(?:-?\d+(?:\.\d+)?(?:/\d+)?%?|[A-E]|[\u4e00-\u9fff]{1,4})")
TOPICS = {
    "计数与组合": "种选法|种走法|种不同|多少种|种方法|种情况|有多少个不同|概率|选取|种走法|种排法|种分法|种取法|种颜色|涂法|路线|排列|组合|染色|涂色|排成一排|选出|抽屉|比赛场数",
    "几何图形": "三角|矩形|面积|角形|周长|长方形|正方形|立方体|圆形|半径|正方体|四边形|直线|平行|折叠|图形|∠|∥|⊥|角平分线|坐标|线段|相似|全等|菱形|棱长|正多边形|投影|旋转|梯形|体积|积木|对称|几何|垂直",
    "数论规律": "整除|余数|质数|因数|倍数|合数|约数|互质|位数|个位|十位|数列|周期|规律|自然数|奇数|偶数|完全平方数|完全立方数|正整数倍",
    "逻辑推理": "真话|假话|说谎|真假|规则|游戏|每人都说|猜|至少称|称量|扑克|保证|网线|名次|断定|推理|说法|一定|判断|天平|可能是|不可能|正确的是|错误的是|谁|密码",
    "计算巧解": "计算|因式|实数|函数|代数式|不等式|取值范围|解析式|整数部分|小数部分|算式|等式|分数|方程|的值|乘法|加法|相加|相乘|运算|平方|□|△|○|最小值|最大值|等于",
}


def topic_of(text):
    scores = {t: len(re.findall(r, text)) for t, r in TOPICS.items()}
    if any(scores.values()):
        return max(scores, key=scores.get)
    if re.search(r"[a-zA-Z][=＋+×²-]|[xyz][,，]|[=＋+×-][a-z]|[\uf020-\uf0ff]", text):
        return "计算巧解"
    return "应用问题"


def readable_summary(text):
    # Legacy equation fonts encode symbols in the private-use area and flatten
    # stacked notation. Keep the surrounding prose and refer to the exact image.
    chunks = re.split(r"([，。；：！？、])", text)
    for i, chunk in enumerate(chunks):
        if re.search(r"[\ue000-\uf8ff]", chunk):
            chunks[i] = re.sub(r"[\x20-\x7e\ue000-\uf8ff＋－×÷＝≤≥√…]+",
                               lambda m: "〔公式见原图〕" if re.search(r"[\ue000-\uf8ff]", m[0]) else m[0],
                               chunk)
    return "".join(chunks)[:220]


# SHA-256 prefixes of the inspected letterheads. Some papers embed these in
# a Form marked /Watermark that also contains the grade and contest logo.
LETTERHEADS = {
    "fcd07ed0973d362b", "70fb4d0c381a5ec3", "247435b72153d086", "6a1d15e5235b59e0",
    "62bf11c0ed117a26", "27e1b8bf1b80eeb3", "e7b0e0b15715cb62", "37fbef14a2be04e1",
    "1ac6263726f61b47", "f76093a1c81d0a4c", "50b8ad014293b378", "b03a77397631af0d",
    "958ea0a8e6ec25e2", "01ee41678fbd3a16", "d5e594e5682a6a46", "15dfbf1cd6710e3b",
    "06b1d4935cf85f55", "52780611bafec997", "ce1eaa7c2f7fc4c7", "53250b25d93e9817",
}
# WPS repeats this single GBK text run (欧拉思维) in a separate Form.
STAMP = re.compile(
    rb"q\s+BT\s+/KSPF\d+ 20\.00 Tf\s+0 i\s+0 w\s+1 0 0 1 -0 -0\s+Tm\s+"
    rb"0 0 0 rg\s+0 0 0 RG\s+\[<c5b7c0adcbbcceac>\] TJ\s+ET\s+Q\s*"
)


def remove_watermarks(doc):
    forms = {obj[0] for page in doc for obj in page.get_xobjects()}
    for xref in forms:
        if STAMP.fullmatch(doc.xref_stream(xref)):
            doc.update_stream(xref, b"")
    images = {obj[0] for page in doc for obj in page.get_images()}
    for xref in images:
        digest = sha256(doc.xref_stream_raw(xref)).hexdigest()[:16]
        if digest in LETTERHEADS:
            # Make pale pixels transparent on the letterhead alone.
            # Even faint strokes in the question artwork stay opaque.
            doc.xref_set_key(xref, "Mask", "[225 255 225 255 225 255]")


class Paper:
    def __init__(self, path, training, count):
        self.doc = fitz.open(path)
        remove_watermarks(self.doc)
        self.header_end = 52 if "2年级" in path.name else 68
        self.length = len(self.doc) - (0 if training else 1)
        self.markers = []
        self.words = []
        self.content_tops = {}
        for i in range(self.length):
            words = self.doc[i].get_text("words")
            self.words.append(words)
            anchors = [(j, w) for j, w in enumerate(words) if w[0] < 102 and MARKER.match(w[4])]
            images = [im["bbox"] for im in self.doc[i].get_image_info() if im["bbox"][3] - im["bbox"][1] < 500]
            for k, (j, w) in enumerate(anchors):
                number = int(MARKER.match(w[4])[1])
                self.markers.append((number, i, w[1], w[0]))
                # The PDF stores equation glyphs after the anchor even when a
                # tall brace or numerator starts several baselines above it.
                end = anchors[k + 1][0] if k + 1 < len(anchors) else len(words)
                tops = [t[1] for t in words[j:end] if w[1] - 75 < t[1] <= w[1]
                        and not set(t[4]) <= set("欧拉思维")]
                tops += [box[1] for box in images if w[1] - 75 < box[1] < w[1]
                         and box[3] > w[1] + 4]
                self.content_tops[(i, w[1])] = min(tops, default=w[1])
        assert [r[0] for r in self.markers] == list(range(1, count + 1)), path
        self.markers.append((count + 1, self.length, 0, 0))

    @lru_cache(maxsize=3)
    def page_image(self, page):
        pix = self.doc[page].get_pixmap(matrix=fitz.Matrix(SCALE, SCALE), alpha=False)
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)

    @lru_cache(maxsize=256)
    def boundary(self, page, y):
        # Markers may be vertically centered alongside a tall fraction or diagram.
        # Locate the gap between questions using page ink, including vector art.
        im = self.page_image(page)
        left, right = 26 * SCALE, im.width - 26 * SCALE
        y = self.content_tops[(page, y)]
        start = int((y - 2) * SCALE)
        stop = max(int((y - 80) * SCALE), int(self.header_end * SCALE))
        upper = max(start + 1, stop + 1)
        strip = im.crop((left, stop, right, upper)).convert("L")
        ink = strip.point(lambda v: 255 if v < 138 else 0).resize(
            (1, strip.height), resample=Image.Resampling.BOX)
        run, fallback = 0, None
        for py in range(start, stop - 1, -1):
            if ink.getpixel((0, py - stop)) == 0:
                run += 1
                if run == 4 and fallback is None:
                    fallback = (py + 2) / SCALE
                if run >= 10:
                    return (py + 5) / SCALE
            else:
                run = 0
        return fallback or max(self.header_end, y - 3)

    def pieces(self, num):
        _, p1, first, _ = self.markers[num - 1]
        _, p2, last, _ = self.markers[num]
        for i in range(p1, min(p2 + 1, self.length)):
            top = max(self.header_end, self.boundary(i, first)) if i == p1 else self.header_end
            footers = [w[1] for w in self.words[i] if w[4] == str(i + 1) and w[1] > 760 and 275 < w[0] < 320]
            bottom = self.boundary(i, last) if i == p2 else min(footers, default=779) - 1
            if bottom > top:
                yield i, fitz.Rect(24, top, self.doc[i].rect.width - 24, bottom)

    def close(self):
        self.boundary.cache_clear()
        self.page_image.cache_clear()
        self.doc.close()


def part_image(paper, page, rect, fullwidth=True):
    im = paper.page_image(page).crop(tuple(round(v * SCALE) for v in rect))
    bbox = im.convert("L").point(lambda p: 255 if p < 152 else 0).getbbox()
    if not bbox:
        return None
    left, top, right, bottom = bbox
    if fullwidth:
        # Standard text margins but keep any diagrams extending beyond them.
        left = min(left, max(0, int((paper.markers[0][3] - rect.x0 - 3) * SCALE)))
        right = max(right, im.width - left)
    return im.crop((max(0, left - 5), max(0, top - 5), min(im.width, right + 5), min(im.height, bottom + 5)))


def save_image(im, name):
    rel = f"questions/{name}.webp"
    im.save(DIST / rel, "WEBP", lossless=True, method=3)
    return rel


def simple_answer(s):
    s = s.strip().replace("−", "-").replace("％", "%")
    return s if SIMPLE.fullmatch(s) and "或" not in s and s not in ("答案", "略", "见图", "如图", "见解析") else None


def table_answers(paper, prefix):
    page = paper.doc[-1]
    table, = [t for t in page.find_tables().tables if t.row_count == 6 and t.col_count == 11]
    answers = {}
    for n in range(1, 26):
        row = (n - 1) // 10 * 2
        col = (n - 1) % 10 + 1
        header = page.get_textbox(table.rows[row].cells[col])
        assert re.search(rf"(?<!\d){n}(?!\d)", header), (prefix, n, header)
        rect = fitz.Rect(table.rows[row + 1].cells[col])
        # Exclude diagonal watermark text without removing mathematical symbols.
        lines = [line for b in page.get_text("dict", clip=rect)["blocks"]
                 for line in b.get("lines", []) if abs(line["dir"][1]) < 0.01]
        content = ["".join(s["text"] for s in line["spans"]).strip() for line in lines]
        value = simple_answer("\n".join(s for s in content if s))
        # Equation-editor answers may include radicals drawn as vector strokes.
        if any("MT" in s["font"] and "TimesNewRoman" not in s["font"] for line in lines for s in line["spans"]):
            value = None
        image = None
        if value is None:
            pix = page.get_pixmap(clip=rect, matrix=fitz.Matrix(3, 3))
            image = save_image(Image.frombytes("RGB", (pix.width, pix.height), pix.samples), f"{prefix}-{n}-key")
        answers[n] = (value, image)
    return answers


def training_answer(paper, n, prefix):
    pieces = list(paper.pieces(n))
    tail = ""
    answer_parts = []
    found = False
    for page, rect in pieces:
        p = paper.doc[page]
        raw = p.get_text("text", clip=rect)
        label = re.search(r"答\s*案\s*[:：]", raw)
        if label:
            found = True
            tail = raw[label.end():]
            labels = p.search_for("答案", clip=rect)
            if labels:
                rect = fitz.Rect(rect.x0, max(rect.y0, labels[-1].y0 - 9), rect.x1, rect.y1)
        elif found:
            tail += "\n" + raw
        if found:
            fragment = part_image(paper, page, rect, False)
            if fragment:
                answer_parts.append(fragment)
    value = simple_answer(tail) if found else None
    if value:
        # Inline images in the answer line can supply a sign, shape or radical.
        for page, rect in pieces:
            p = paper.doc[page]
            labels = p.search_for("答案", clip=rect)
            if labels and any(im["bbox"][3] >= labels[-1].y0 - 5 and im["bbox"][1] < rect.y1 and im["bbox"][0] > rect.x0 for im in p.get_image_info()):
                value = None
    if value:
        return value, None
    if not answer_parts:
        answer_parts = [im for page, rect in pieces if (im := part_image(paper, page, rect))]
    out = Image.new("RGB", (max(im.width for im in answer_parts), sum(im.height for im in answer_parts)), "white")
    y = 0
    for im in answer_parts:
        out.paste(im, (0, y))
        y += im.height
    return None, save_image(out, f"{prefix}-{n}-key")


# Manually transcribed single-valued keys where PDF equation glyphs or adjacent
# artwork prevent confident extraction. Retain the original reference image.
REVIEWED = {
    "2025-hmtc-5-12": "1024/59049", "2025-hmtc-6-13": "15/7",
    "2025-ihc-7-13": "1/18", "2025-ihc-7-2": "1013/2028",
    "2025-ihc-7-21": "7/92", "2025-ihc-8-15": "4/5",
    "2026-hmtc-5-2": "4095/2048", "2026-hmtc-6-1": "2181/2176",
    "2027-ihc-1-86": "85", "2027-ihc-5-68": "210", "2027-ihc-5-8": "2075",
    "2027-ihc-5-9": "5/4", "2027-ihc-6-1": "4", "2027-ihc-6-43": "4/9",
    "2027-ihc-6-5": "719/720", "2027-ihc-6-7": "2/9", "2027-ihc-6-8": "2027/2028",
    "2027-ihc-6-87": "491/11", "2027-ihc-7-13": "4", "2027-ihc-7-37": "6",
    "2027-ihc-7-40": "16/3", "2027-ihc-7-68": "7/36", "2027-ihc-7-70": "2/3",
    "2027-ihc-7-74": "15250/5151", "2027-ihc-8-20": "28.8", "2027-ihc-8-25": "17/3",
    "2027-ihc-8-26": "13/15", "2027-ihc-8-29": "1/35", "2027-ihc-8-5": "8/3",
    "2027-ihc-8-51": "10", "2027-ihc-8-68": "4/9", "2027-ihc-8-79": "34", "2027-ihc-8-8": "4",
}


def difficulty_score(q):
    """Estimate reasoning load; use competition problem order as a secondary signal."""
    text = q["text"]
    constraints = re.findall(r"至少|至多|最多|最少|恰好|不超过|互不|不同|分别|依次|任意|同时|如果|若|其中|满足", text)
    reasoning = re.findall(r"种方法|种不同|多少种|种走法|种选法|所有可能|最大值|最小值|规律|余数|整除|相似|方程组|整数解|概率|不等式|等可能|正整数解", text)
    quantities = re.findall(r"\d+(?:\.\d+)?", text)
    operations = re.findall(r"[+×÷−=]", text)
    score = min(len(text), 160) / 90 + min(len(quantities), 8) * .09
    score += min(len(constraints), 5) * .4 + min(len(reasoning), 3) * .75
    score += min(len(operations), 6) * .1
    if "培训题" not in q["source"]:
        score += (q["num"] - 1) / 24 * 2
    return round(score, 3)


def rate_questions(bank):
    # Compare with peers in the same grade. Equal scores receive the same rating.
    from bisect import bisect_left, bisect_right
    for grade in sorted({q["grade"] for q in bank}):
        questions = [q for q in bank if q["grade"] == grade]
        scores = [difficulty_score(q) for q in questions]
        ranked = sorted(scores)
        for q, score in zip(questions, scores):
            midpoint = (bisect_left(ranked, score) + bisect_right(ranked, score)) / 2
            q["difficulty"] = min(5, 1 + int(5 * midpoint / len(ranked)))


def main():
    # Extract the printed answer grid using its ruled lines.
    if hasattr(fitz, "use_layout"):
        fitz.use_layout(False)
    (DIST / "questions").mkdir(parents=True, exist_ok=True)
    (DIST / "papers").mkdir(parents=True, exist_ok=True)
    bank = []
    for path in sorted(BASE.parent.glob("*/*.pdf")):
        if "答案版" in path.name:
            continue
        training = "学生版" in path.name
        grade = int(re.search(r"(\d)年级" if training else r"-([1-8])(?:-|发布)", path.name)[1])
        count = (100 if grade <= 6 else 80) if training else 25
        series = "ihc" if "IHC" in path.name or training else "hmtc"
        prefix = f"{path.name[:4]}-{series}-{grade}"
        source = path.name[:4] + (" IHC 培训题" if training else " IHC 冬令营" if series == "ihc" else " HMTC 夏令营")
        paper = Paper(path, training, count)
        paper.doc.save(DIST / "papers" / path.name, no_new_id=True)
        if training:
            key = Paper(path.with_name(path.name.replace("学生版", "答案版")), True, count)
            answers = {n: training_answer(key, n, prefix) for n in range(1, count + 1)}
            key.close()
        else:
            answers = table_answers(paper, prefix)
        for n in range(1, count + 1):
            pics, lines = [], []
            for page, rect in paper.pieces(n):
                image = part_image(paper, page, rect)
                if image is None:
                    continue
                pics.append(save_image(image, f"{prefix}-{n}-{page + 1}"))
                for b in paper.doc[page].get_text("dict", clip=rect, flags=fitz.TEXTFLAGS_TEXT)["blocks"]:
                    for l in b.get("lines", []):
                        if abs(l["dir"][1]) < .01:
                            lines.append("".join(s["text"] for s in l["spans"]).strip())
            assert pics, (path, n)
            raw = "".join(lines)
            summary = re.sub(r"^\d+[.．]\s*", "", raw)
            value, reference = answers[n]
            q = dict(id=f"{prefix}-{n}", grade=grade, source=source, paper=path.stem, page=paper.markers[n-1][1]+1,
                     num=n, topic=topic_of(summary), images=pics, answer=value, text=readable_summary(summary))
            q["answer"] = REVIEWED.get(q["id"], value)
            if reference:
                q["answerImage"] = reference
            bank.append(q)
        paper.close()
        print(prefix, count, sum(v is not None for v, _ in answers.values()), flush=True)
    assert len(bank) == len({q["id"] for q in bank}) == 1360
    rate_questions(bank)
    from tools.bank_index import build
    (DIST / "bank-index.js").write_text(build(bank), encoding="utf8", newline="\n")
    (DIST / "bank.js").write_text("window.BANK=" + json.dumps(bank, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("Automatic:", sum(q["answer"] is not None for q in bank), Counter(q["topic"] for q in bank))


if __name__ == "__main__":
    main()

