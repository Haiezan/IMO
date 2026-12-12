"""Draw with original step-by-step sketches. Guess only from visible ink.

The drawing bot knows its word. Guessers receive an anonymous canvas, never
room state, shuffled choices, or a target. The small matcher is independent
of the optional local vision service. Neither persists players' drawings.
"""
from functools import lru_cache
from http.client import HTTPException
import io
from math import cos, pi, sin

# First name is shown in the word bank. Match only complete, known answers.
_GROUPS = {
    "动物": (
        "小猫 猫 猫咪 小猫咪 喵喵 cat kitten", "小狗 狗 狗狗 小狗狗 汪汪 dog puppy",
        "兔子 兔 小兔 小兔子 小白兔 白兔 rabbit bunny", "熊猫 大熊猫 panda",
        "小猪 猪 猪猪 小猪猪 pig piglet", "小鱼 鱼 鱼儿 小鱼儿 金鱼 fish",
        "蝴蝶 小蝴蝶 蝶 butterfly", "乌龟 小乌龟 龟 海龟 小海龟 turtle tortoise",
        "小鸟 鸟 鸟儿 小鸟儿 bird", "小熊 熊 熊熊 棕熊 bear",
    ),
    "交通工具": (
        "汽车 小汽车 车 小车 轿车 小轿车 赛车 car", "公交车 公交 公共汽车 大巴 大巴车 巴士 bus",
        "飞机 小飞机 客机 plane airplane", "火箭 火箭发射 rocket", "轮船 船 小船 轮渡 ship boat",
        "自行车 脚踏车 单车 bike bicycle", "火车 小火车 列车 火车头 train",
    ),
    "大自然": (
        "花朵 花 小花 鲜花 向日葵 花儿 flower", "大树 树 小树 树木 tree",
        "小草 草 草地 草丛 grass", "蘑菇 小蘑菇 mushroom", "森林 树林 小树林 forest",
        "山 高山 大山 山峰 山脉 雪山 群山 mountain",
    ),
    "天空": (
        "太阳 小太阳 太阳公公 sun", "月亮 月 月牙 月球 弯月 moon",
        "星星 星 小星星 五角星 star", "彩虹 虹 rainbow",
    ),
    "建筑": (
        "房子 房 屋 小屋 房屋 小房子 house home", "城堡 堡垒 castle",
        "高楼 大楼 摩天大楼 摩天楼 大厦 楼 高楼大厦 楼房 skyscraper building",
        "桥 大桥 桥梁 拱桥 小桥 bridge",
    ),
}
WORDS = {names.split()[0]: category for category, group in _GROUPS.items() for names in group}
_ALIASES = {name: names.split()[0] for group in _GROUPS.values() for names in group for name in names.split()}


def canonical(text):
    return _ALIASES.get(text.strip().lower(), "") if isinstance(text, str) else ""


def available():
    try:
        from PIL import Image, ImageChops, ImageDraw, ImageOps
        return hasattr(Image, "Resampling")
    except (ImportError, OSError):
        return False


INK, RED, PINK = "#283651", "#e64746", "#ed6788"
GOLD, ORANGE, BROWN = "#f3ac13", "#eb732d", "#996246"
TEAL, GREEN, BLUE, PURPLE = "#008579", "#4b9c37", "#2789d6", "#8951c8"


class _Pen:
    """Same geometry as the human brush. Four coordinates mean a quadratic curve."""
    def __init__(self):
        self.strokes = []

    def path(self, start, *segments, color=INK, size=12):
        points = [list(start)]
        for segment in segments:
            if len(segment) == 2:
                points.append(list(segment))
                continue
            x, y = points[-1]
            cx, cy, end_x, end_y = segment
            for i in range(1, 17):
                t, u = i / 16, 1 - i / 16
                points.append([round(u*u*x + 2*u*t*cx + t*t*end_x),
                               round(u*u*y + 2*u*t*cy + t*t*end_y)])
        self.strokes.append(dict(color=color, size=size, points=points))

    def oval(self, x, y, rx, ry, color=INK, size=12):
        points = [(round(x+rx*cos(i*pi/24)), round(y+ry*sin(i*pi/24))) for i in range(49)]
        self.path(*points, color=color, size=size)

    def dot(self, x, y, color=INK, size=23):
        self.path((x, y), (x+1, y), color=color, size=size)

    def box(self, x, y, w, h, color=INK):
        self.path((x, y), (x+w, y), (x+w, y+h), (x, y+h), (x, y), color=color)

    def smile(self, x, y, gap):
        for dx in (-gap, gap):
            self.dot(x+dx, y)
        self.path((x-26, y+25), (x, y+60, x+26, y+25), size=9)

    def wheel(self, x, y, radius=48):
        self.oval(x, y, radius, radius, size=16)
        self.dot(x, y, ORANGE, 32)


def _face(p, word):
    if word == "小猫":
        p.path((288, 300), (302, 102), (410, 186), (480, 167, 550, 186),
               (658, 102), (672, 300), (712, 488, 480, 490), (248, 488, 288, 300), size=16)
        for x in (451, 480, 509):
            p.path((x, 200), (x, 235), color=ORANGE, size=16)
        for d in (-1, 1):
            p.path((480+d*132, 350), (480+d*250, 325), size=9)
            p.path((480+d*132, 380), (480+d*250, 405), size=9)
    else:
        if word == "兔子":
            for x in (410, 550):
                left, right = (222, 195) if x < 480 else (195, 222)
                p.path((x-41, left), (x-76, 43, x, 52), (x+76, 43, x+41, right))
                p.path((x, 100), (x, 190), color=PINK, size=22)
        elif word == "小狗":
            for d in (-1, 1):
                p.path((480+d*90, 213), (480+d*230, 70, 480+d*254, 293),
                       (480+d*275, 450, 480+d*185, 355), color=BROWN, size=20)
        elif word == "小猪":
            p.path((332, 259), (282, 99, 407, 200), color=PINK, size=16)
            p.path((628, 259), (678, 99, 553, 200), color=PINK, size=16)
        else:
            for x in (347, 613):
                p.oval(x, 190, 51, 51, INK if word == "熊猫" else BROWN, 32)
        color = {"小熊": BROWN, "小猪": PINK}.get(word, INK)
        p.oval(480, 350, 186, 157, color, 16)
    if word == "熊猫":
        for x in (395, 565):
            p.oval(x, 314, 36, 47, INK, 22)
            p.path((x-16, 390), (x+16, 390), color=PINK, size=18)
    for x in (395, 565):
        p.dot(x, 315, size=26)
    if word == "小猪":
        p.oval(480, 388, 67, 42, PINK, 16)
        for x in (455, 505):
            p.dot(x, 388, BROWN)
    else:
        p.dot(480, 357, PINK if word == "小猫" else INK, 32)
        p.path((420, 385), (456, 429, 480, 374), (504, 429, 540, 385), size=10)
        if word == "小狗":
            p.path((459, 412), (480, 493, 501, 412), color=PINK, size=19)


def _animal(p, word):
    if word == "小鱼":
        p.path((190, 307), (400, 29, 659, 307), (400, 585, 190, 307), color=BLUE, size=18)
        p.path((659, 307), (788, 200), (752, 307), (788, 414), (659, 307), color=ORANGE, size=17)
        p.path((333, 192), (433, 300, 333, 422), color=TEAL)
        p.dot(286, 282, size=32)
        for x in (460, 530):
            p.path((x, 262), (x+54, 307, x, 352), color=ORANGE)
        p.oval(163, 210, 21, 21, BLUE)
        p.oval(207, 136, 30, 30, BLUE)
    elif word == "蝴蝶":
        for d in (-1, 1):
            x = 480+d*182
            p.path((480, 286), (x, -44, 480+d*260, 177), (480+d*302, 304, x, 310),
                   (480+d*303, 505, x, 506), (480+d*62, 526, 480, 335), color=PURPLE, size=19)
            p.oval(x, 215, 44, 49, PINK, 17)
            p.dot(480+d*142, 408, GOLD, 43)
            p.path((480, 225), (480+d*8, 120, 480+d*73, 99))
        p.path((480, 221), (480, 414), size=35)
    elif word == "乌龟":
        p.path((208, 360), (248, 27, 643, 190), (728, 235, 720, 360), (208, 360), color=GREEN, size=19)
        p.path((258, 365), (230, 515, 355, 365), color=TEAL, size=16)
        p.path((572, 365), (612, 517, 662, 365), color=TEAL, size=16)
        p.path((709, 293), (818, 136, 863, 285), (890, 375, 720, 346), color=TEAL, size=16)
        p.dot(807, 262)
        p.path((212, 358), (134, 333), (231, 304), color=TEAL)
        p.path((263, 238), (376, 284), (469, 199), (580, 288), (669, 235), color=GREEN)
        p.path((376, 284), (374, 360), color=GREEN)
        p.path((580, 288), (594, 360), color=GREEN)
    elif word == "小鸟":
        p.path((270, 268), (436, 433, 464, 231), (527, 30, 683, 185),
               (764, 404, 546, 440), (336, 481, 270, 268), color=BLUE, size=17)
        p.path((681, 189), (794, 226), (701, 247), color=ORANGE)
        p.dot(620, 192, size=29)
        p.path((402, 333), (458, 220, 569, 301), (484, 409, 402, 333), color=TEAL)
        for x in (466, 535):
            p.path((x, 451), (x, 509), (x+30, 509), color=ORANGE)
    else:
        _face(p, word)


def _transport(p, word):
    if word in ("汽车", "公交车"):
        if word == "汽车":
            p.path((184, 390), (176, 281, 286, 277), (365, 145), (586, 145),
                   (676, 277), (814, 279, 794, 390), color=RED, size=18)
            p.path((352, 264), (390, 184), (553, 184), (611, 264), (352, 264), color=BLUE)
            p.path((482, 186), (482, 261), color=BLUE)
            p.dot(764, 331, GOLD, 36)
        else:
            p.path((183, 390), (183, 153), (183, 118, 220, 118), (748, 118),
                   (794, 118, 794, 175), (794, 390), color=ORANGE, size=18)
            for x in range(220, 720, 114):
                p.box(x, 164, 82, 91, BLUE)
            p.path((206, 305), (769, 305), color=GOLD, size=21)
        p.path((183, 390), (794, 390), color=INK)
        for x in (313, 661):
            p.wheel(x, 439)
    elif word == "火车":
        p.box(246, 149, 200, 254, RED)
        p.box(294, 191, 104, 100, BLUE)
        p.box(446, 270, 264, 133, TEAL)
        p.path((597, 269), (565, 183), (655, 183), (627, 269), color=BROWN)
        p.path((216, 141), (473, 141), color=INK, size=22)
        for x in (307, 475, 643):
            p.wheel(x, 447, 41)
        p.oval(566, 120, 35, 23, BLUE)
        p.oval(483, 85, 31, 20, BLUE)
        p.path((164, 504), (807, 504))
    elif word == "自行车":
        for x in (286, 677):
            p.oval(x, 382, 112, 112)
        p.path((286, 382), (383, 226), (599, 226), (464, 382), (286, 382), color=TEAL, size=15)
        p.path((465, 382), (347, 154), color=TEAL, size=15)
        p.path((298, 153), (403, 153), size=27)
        p.path((677, 382), (558, 150), (610, 111), (684, 110), color=TEAL, size=15)
        p.path((446, 348), (477, 416), (512, 416))
        p.dot(465, 382, ORANGE, 34)
    elif word == "轮船":
        p.path((169, 312), (810, 312), (688, 442), (248, 442), (169, 312), color=BLUE, size=19)
        p.box(284, 200, 371, 109, TEAL)
        for x in (344, 466, 588):
            p.oval(x, 254, 23, 23, BLUE)
        p.box(331, 108, 75, 92, RED)
        p.path((529, 193), (529, 56), (666, 98), (529, 133), color=RED)
        p.path((163, 477), *((x+50, 515, x+100, 477) for x in range(163, 859, 100)), color=BLUE)
    elif word == "火箭":
        p.path((399, 373), (340, 195, 480, 58), (620, 195, 561, 373), (399, 373), color=BLUE, size=18)
        p.path((408, 165), (480, 200, 552, 165), color=RED, size=18)
        p.oval(480, 247, 42, 42, TEAL)
        p.path((380, 283), (286, 350, 294, 449), (397, 373), color=RED, size=15)
        p.path((580, 283), (674, 350, 666, 449), (563, 373), color=RED, size=15)
        p.path((421, 391), (420, 453, 480, 542), (540, 453, 539, 391), color=ORANGE, size=15)
        p.path((480, 401), (480, 452), color=GOLD, size=26)
    else:
        p.path((165, 249), (719, 249), (909, 300, 719, 351), (165, 351), (101, 174),
               (165, 174), (226, 247), color=BLUE, size=17)
        for d in (-1, 1):
            p.path((471, 300+d*55), (313, 300+d*227), (402, 300+d*227),
                   (613, 300+d*55), color=TEAL, size=16)
        for x in range(318, 699, 85):
            p.dot(x, 300, size=30)
        p.path((733, 274), (767, 293), color=ORANGE, size=18)


def _nature(p, word):
    if word in ("大树", "森林"):
        for x in ([480] if word == "大树" else [230, 480, 730]):
            r = 184 if word == "大树" else 106
            y = 211 if x == 480 else 313
            p.path((x, 511), (x, y+17), color=BROWN, size=28)
            p.path((x-64, y+35), (x, y+92), (x+64, y+35), color=BROWN, size=15)
            p.oval(x, y, r, round(.87*r), GREEN, 21)
            for dx in (-r//2, r//2):
                p.dot(x+dx, y-22, RED, 31)
    elif word == "花朵":
        p.path((480, 286), (480, 529), color=TEAL, size=18)
        p.path((480, 478), (355, 492, 300, 372), (443, 369, 480, 478), color=GREEN, size=16)
        p.oval(480, 213, 62, 62, GOLD, 26)
        for dx, dy in ((0,-106), (92,-53), (92,53), (0,106), (-92,53), (-92,-53)):
            p.oval(480+dx, 213+dy, 51, 51, PINK, 15)
        p.smile(480, 195, 22)
    elif word == "小草":
        p.path((312, 455), (266, 284, 160, 228), (294, 210, 394, 346), color=GREEN, size=19)
        p.path((394, 346), (389, 206, 491, 104), (565, 207, 549, 340), color=TEAL, size=19)
        p.path((549, 340), (675, 167, 794, 209), (708, 253, 638, 455), color=GREEN, size=19)
        p.path((201, 455), (752, 455), color=BROWN, size=15)
        p.path((480, 413), (473, 323, 490, 231), color=GREEN)
        p.path((593, 415), (637, 330), color=TEAL)
    elif word == "蘑菇":
        p.path((246, 320), (261, 102, 480, 92), (699, 102, 714, 320), (246, 320), color=RED, size=20)
        p.path((412, 331), (330, 519, 480, 513), (630, 519, 548, 331), color=BROWN, size=18)
        for x, y in ((368, 232), (480, 163), (592, 232)):
            p.oval(x, y, 30, 30, ORANGE)
        p.smile(480, 398, 43)
    else:
        p.path((100, 448), (319, 176), (411, 293), color=TEAL, size=19)
        p.path((296, 448), (551, 100), (805, 448), color=BLUE, size=19)
        p.path((704, 302), (755, 233), (889, 448), color=TEAL, size=19)
        p.path((470, 226), (511, 264), (546, 204), (599, 259), (632, 226), color=BLUE)
        p.path((106, 455), (886, 455), color=GREEN)


def _sky(p, word):
    if word == "太阳":
        p.oval(480, 300, 150, 150, ORANGE, 20)
        for i in range(12):
            a = i*pi/6
            p.path(*[(round(480+r*cos(a)), round(300+r*sin(a))) for r in (192, 248)], color=GOLD, size=18)
        p.smile(480, 272, 65)
    elif word == "星星":
        points = [(round(480+r*sin(i*pi/5)), round(318-r*cos(i*pi/5)))
                  for i in range(10) for r in [118 if i % 2 else 250]]
        for i in range(0, 10, 2):
            p.path(points[i], points[i+1], points[(i+2) % 10], color=GOLD, size=22)
        p.smile(480, 288, 55)
    elif word == "月亮":
        p.path((518, 83), (210, 135, 314, 396), (507, 666, 717, 352), color=GOLD, size=22)
        p.path((518, 83), (420, 399, 717, 352), color=GOLD, size=22)
        p.path((361, 295), (383, 320, 405, 295), size=11)
        p.path((399, 351), (431, 381, 449, 347), size=10)
        for x, y in ((645, 160), (756, 240)):
            p.path((x, y-27), (x, y+27), color=GOLD)
            p.path((x-27, y), (x+27, y), color=GOLD)
    else:
        for i, color in enumerate((RED, ORANGE, GOLD, GREEN, TEAL, BLUE, PURPLE)):
            r = 328 - i*28
            p.path(*[(round(480+r*cos(j*pi/40)), round(448-r*sin(j*pi/40))) for j in range(41)],
                   color=color, size=24)


def _building(p, word):
    if word == "房子":
        p.path((274, 249), (480, 84), (686, 249), (274, 249), color=RED, size=20)
        p.path((309, 261), (309, 496), (651, 496), (651, 261), color=BROWN, size=18)
        p.box(362, 311, 90, 90, BLUE)
        p.path((407, 311), (407, 401), color=BLUE)
        p.path((362, 356), (452, 356), color=BLUE)
        p.box(509, 337, 88, 152, TEAL)
        p.dot(574, 421, ORANGE)
        p.path((572, 144), (572, 82), (625, 82), (625, 193), color=BROWN)
    elif word == "城堡":
        for x in (289, 671):
            p.box(x-70, 230, 140, 270, PURPLE)
            p.path((x-84, 222), (x, 94), (x+84, 222), (x-84, 222), color=RED, size=18)
            p.path((x, 281), (x, 340), color=BLUE, size=27)
        p.path((359, 299), (359, 244), (409, 244), (409, 299), (453, 299),
               (453, 244), (507, 244), (507, 299), (551, 299), (551, 244), (601, 244), (601, 299), color=PURPLE)
        p.path((359, 500), (601, 500), color=PURPLE)
        p.path((428, 493), (428, 347, 480, 347), (532, 347, 532, 493), color=BROWN, size=15)
        p.path((480, 235), (480, 61), (568, 99), (480, 141), color=RED)
    elif word == "高楼":
        p.box(318, 126, 324, 388, BLUE)
        p.box(378, 71, 204, 55, TEAL)
        p.path((480, 67), (480, 28))
        for y in range(180, 451, 76):
            for x in (390, 480, 570):
                p.path((x, y), (x, y+30), size=40, color=TEAL if x != 480 else ORANGE)
        p.path((246, 517), (713, 517))
    else:
        p.path((107, 361), (107, 175, 480, 175), (853, 175, 853, 361), color=RED, size=20)
        p.path((108, 378), (253, 376), (265, 239, 480, 239),
               (695, 239, 707, 376), (852, 378), color=BROWN, size=17)
        for x, y in ((228, 242), (348, 195), (480, 174), (612, 195), (732, 242)):
            p.path((x, y), (x, y-64), color=RED)
        p.path((213, 177), (480, 53, 747, 177), color=RED)
        for y in (425, 473):
            p.path((146, y), *((x+50, y+33, x+100, y) for x in range(146, 802, 100)), color=BLUE)


_PAINTERS = {"动物": _animal, "交通工具": _transport, "大自然": _nature,
             "天空": _sky, "建筑": _building}


def draw(word):
    pen = _Pen()
    _PAINTERS[WORDS[word]](pen, word)
    return pen.strokes


def _canvas(strokes, *, mask=False):
    """Replay validated server strokes in their original order, including erasers."""
    from PIL import Image, ImageDraw
    # Matching uses a tiny monochrome canvas to keep the room lock short.
    scale = 4 if mask else 1
    image = Image.new("L" if mask else "RGB", (960//scale, 600//scale), "white")
    brush = ImageDraw.Draw(image)
    for s in strokes:
        points = [(x//scale, y//scale) for x, y in s["points"]]
        size = max(1, round(s["size"]/scale))
        color = s["color"]
        if mask:
            color = 255 if min(bytes.fromhex(color[1:])) >= 243 else 0
        brush.line(points, fill=color, width=size, joint=None if mask else "curve")
        for x, y in (points[0], points[-1]):
            radius = size//2
            brush.ellipse((x-radius, y-radius, x+radius, y+radius), fill=color)
    return image


def _features(strokes):
    from PIL import Image, ImageOps
    ink = ImageOps.invert(_canvas(strokes, mask=True))
    bbox = ink.getbbox()
    if not bbox or max(bbox[2]-bbox[0], bbox[3]-bbox[1]) < 8:
        return None
    # Crop whitespace, preserve proportions and soften small hand movements.
    patch = ink.crop(bbox)
    factor = 24 / max(patch.size)
    shape = tuple(max(1, round(n * factor)) for n in patch.size)
    tile = Image.new("L", (24, 24))
    tile.paste(patch.resize(shape, Image.Resampling.BOX), tuple((24-n)//2 for n in shape))
    return ImageOps.autocontrast(tile)


@lru_cache(maxsize=len(WORDS))
def _template(word):
    # Cache only our own reference tiles, never drawings by children.
    return _features(draw(word))


def rank(strokes, category=""):
    """Offline nearest-sketch simulation, restricted by the public hint if any."""
    if not strokes or not available():
        return []
    from PIL import ImageChops, ImageOps
    ink = _features(strokes)
    if ink is None:
        return []
    mirrored = ImageOps.mirror(ink)

    def similarity(word):
        ref = _template(word)
        # Fuzzy intersection over union avoids favouring sparse sketches.
        return max(sum(ImageChops.darker(query, ref).tobytes()) /
                   sum(ImageChops.lighter(query, ref).tobytes()) for query in (ink, mirrored))

    return sorted((w for w in WORDS if not category or WORDS[w] == category), key=similarity, reverse=True)


def vision(strokes):
    """Only for opt-in rooms. Never present arbitrary model text to children."""
    if not strokes:
        return ""
    try:
        import magic_providers
        picture = _canvas(strokes)
        if not magic_providers.has_lines(picture):
            return ""
        data = io.BytesIO()
        picture.save(data, "PNG")
        result = magic_providers.understand(data.getvalue(), {})
        if result["uncertain"]:
            return ""
        # A broad class (e.g. 幻想伙伴) can come with a specific, safe
        # foreground suggestion. Neither can supply a free-text message.
        return canonical(result["guess"]) or canonical(result.get("alternative"))
    except (ImportError, OSError, HTTPException, ValueError, KeyError, TypeError):
        # Includes a local safety rejection, malformed replies and offline Ollama.
        return ""
