"""Original, deterministic synthetic INPUTS for the paintbrush evaluation.

Coordinates are in a 256-unit sketchbook. Nothing in this module is a model
output. The paper scenes simulate capture conditions, not real camera photos.
"""
from dataclasses import dataclass
from math import cos, sin, pi
import random

from PIL import Image, ImageDraw, ImageOps

SIZE = 512
INK, WHITE, RED, PINK = "#293951", "#fffef8", "#ed4c50", "#ffa6b5"
BLUE, SKY, TEAL, MINT = "#4088dd", "#8ad9fa", "#21a695", "#93dfb5"
GOLD, ORANGE, LILAC, COCOA = "#ffce4f", "#ff974c", "#ad9bea", "#9d6546"


@dataclass(frozen=True)
class Sample:
    key: str
    group: str
    title: str
    expected: str
    traits: tuple[str, str, str]
    style: str = ""


# One explicit target for every unambiguous object. The three landmarks are
# fixed before generation. Each of four styles has three originals.
SINGLES = [
    ("小猫", "高低耳 红围巾 三条额纹", "cartoon"),
    ("汽车", "三角前窗 蓝车身 两个黄轮芯", "book"),
    ("房子", "红三角屋顶 两扇蓝窗 棕色门", "watercolor"),
    ("恐龙", "绿长颈 橙色背刺 三个黄斑", "hand"),
    ("蝴蝶", "四片翅膀 两根卷须 左右黄斑", "watercolor"),
    ("小鱼", "橙色身体 三角尾 三个泡泡", ""),
    ("火箭", "圆舷窗 红锥顶 两侧蓝翼", ""),
    ("机器人", "一根球形天线 方脑袋 红心按钮", "cartoon"),
    ("兔子", "两只长耳 粉鼻子 绿色领结", ""),
    ("火车", "黑烟囱 三只车轮 蓝车厢", ""),
    ("蘑菇", "红菌盖 白色斑点 米色菌柄", ""),
    ("轮船", "两面三角帆 红船身 三个舷窗", "book"),
    ("花朵", "八片粉花瓣 黄色花心 两片叶子", "hand"),
    ("大树", "圆树冠 棕树干 三个红果", ""),
    ("小鸟", "黄色尖喙 蓝色翅膀 两只细脚", ""),
    ("乌龟", "绿色龟壳 右侧头部 短尾巴", ""),
    ("熊猫", "两只黑耳 黑眼圈 竹枝", ""),
    ("城堡", "三座尖塔 中间旗帜 拱门", ""),
    ("桥", "两个桥拱 红栏杆 蓝河水", ""),
    ("飞机", "五个舷窗 两片机翼 红尾翼", ""),
]
# Draw order is back to front. Components use their own local coordinate frame.
GROUPS = [
    ("兔子采蘑菇", "白兔 粉耳朵 红蘑菇", ((11, 135, 90, 120), (9, 3, 32, 165)), "book"),
    ("回家的路", "小汽车 红屋顶 树上红果", ((14, 138, 14, 117), (3, 0, 15, 145), (2, 41, 100, 157)), ""),
    ("海湾来信", "帆船 鱼 水波", ((12, 3, 5, 180), (6, 119, 125, 132)), ""),
    ("春日相遇", "粉花 蝴蝶 小蘑菇", ((13, 2, 59, 176), (11, 147, 126, 101), (5, 114, 1, 120)), ""),
    ("竹林朋友", "熊猫 白兔 两棵树", ((14, -3, 1, 94), (14, 151, -8, 110), (9, 2, 83, 130), (17, 87, 76, 165)), ""),
    ("桥上小火车", "火车 拱桥 河水", ((19, 5, 49, 246), (10, 49, -3, 158)), ""),
    ("飞越城堡", "城堡 飞机 小鸟", ((18, 19, 72, 195), (20, 1, -6, 132), (15, 164, 15, 86)), ""),
    ("星际伙伴", "火箭 机器人 星星", ((7, 113, 1, 149), (8, 0, 79, 163)), ""),
]
CREATURES = [
    ("云朵邮差", "两只蓝翅 三色尾巴 双角", "cartoon"),
    ("发芽的鲸", "头顶嫩芽 粉色鲸身 左侧尾鳍", "watercolor"),
    ("旅行小岛", "龟背城堡 红色旗帜 四只脚", "hand"),
    ("茶壶小鸟", "壶嘴尖喙 圆环尾巴 两只鸟脚", ""),
    ("月亮灯鱼", "月牙灯 紫鱼身 金尾巴", ""),
    ("星星蜗牛", "黄色星壳 触角眼睛 青色身体", ""),
    ("雨伞水母", "条纹伞盖 五条触手 两片叶子", ""),
    ("菌菇猫咪", "红色菌盖 猫胡须 卷尾", ""),
]
PAPER = (4, 1, 6, 10, 13, 16, 18, 20)


def samples():
    for n, (noun, traits, style) in enumerate(SINGLES, 1):
        yield Sample(f"S{n:02}", "single", noun, noun, tuple(traits.split()), style)
    for n, (title, traits, _, style) in enumerate(GROUPS, 1):
        yield Sample(f"M{n:02}", "multi", title, "", tuple(traits.split()), style)
    for n, (title, traits, style) in enumerate(CREATURES, 1):
        yield Sample(f"F{n:02}", "fantasy", title, "", tuple(traits.split()), style)
    for n, original in enumerate(PAPER, 1):
        noun, traits, _ = SINGLES[original - 1]
        yield Sample(f"P{n:02}", "paper_sim", "模拟纸面 · " + noun, noun, tuple(traits.split()))
    for n, title in enumerate(("白纸", "奶油色空白页", "模糊的暖色", "模糊的冷色"), 1):
        yield Sample(f"U{n:02}", "unclear", title, "不确定", ("", "", ""))


class Pen:
    def __init__(self, page, x=0, y=0, span=256):
        self.d = ImageDraw.Draw(page)
        self.scale = page.width / 256
        self.x, self.y, self.span = x, y, span / 256

    def at(self, *coords):
        return tuple(round((o + self.span * v) * self.scale)
                     for i, v in enumerate(coords) for o in ((self.x, self.y)[i % 2],))

    def width(self, w):
        return max(1, round(w * self.span * self.scale))

    def oval(self, x, y, rx, ry, fill, edge=INK, w=4):
        self.d.ellipse(self.at(x-rx, y-ry, x+rx, y+ry), fill, edge, self.width(w))

    def dot(self, x, y, r, color=INK):
        self.oval(x, y, r, r, color, None)

    def box(self, left, top, right, bottom, fill, radius=5, edge=INK):
        self.d.rounded_rectangle(self.at(left, top, right, bottom), self.width(radius),
                                 fill, edge, self.width(4))

    def stroke(self, *coords, color=INK, w=4):
        self.d.line(self.at(*coords), color, self.width(w), joint="curve")
        for i in (0, len(coords)-2):
            self.dot(coords[i], coords[i+1], w/2, color)

    def shape(self, fill, *coords, edge=INK):
        self.d.polygon(self.at(*coords), fill)
        if edge:
            self.stroke(*coords, *coords[:2], color=edge)

    def arc(self, x, y, rx, ry, a, b, color=INK, w=4):
        self.d.arc(self.at(x-rx, y-ry, x+rx, y+ry), a, b, color, self.width(w))

    def star(self, x, y, r, color, edge=INK):
        coords = []
        for i in range(10):
            angle, radius = i*pi/5, r if i%2 == 0 else r*.55
            coords.extend((x + sin(angle)*radius, y - cos(angle)*radius))
        self.shape(color, *coords, edge=edge)

    def face(self, x, y, gap=24):
        for dx in (-gap, gap):
            self.oval(x+dx, y, 5, 7, INK, None)
            self.dot(x+dx+1, y-3, 1.5, WHITE)
            self.oval(x+dx*1.23, y+10, 6, 3, PINK, None)
        self.arc(x, y+3, 9, 10, 5, 175, w=3)


def waves(p, start):
    for y in (start, start+16):
        for x in range(36, 223, 36):
            p.arc(x, y, 19, 10, 0, 180, BLUE, 3)


def cat(p):
    p.shape(ORANGE, 51, 103, 48, 25, 105, 62, 157, 64, 216, 47, 207, 118)
    p.oval(129, 121, 86, 66, ORANGE)
    p.shape(PINK, 61, 48, 66, 87, 88, 66, edge=None)
    p.shape(PINK, 169, 76, 198, 63, 194, 95, edge=None)
    for x in (106, 128, 150):
        p.stroke(x, 64, x+3, 81, color=COCOA, w=7)
    p.oval(129, 142, 46, 31, WHITE, None)
    p.face(129, 112, 34)
    p.shape(INK, 121, 129, 137, 129, 129, 136, edge=None)
    for sign in (-1, 1):
        for y in (131, 145):
            p.stroke(129+sign*57, y, 129+sign*107, y+(y-138), w=3)


def turtle(p):
    p.shape(MINT, 48, 153, 13, 141, 49, 171)
    for x in (65, 91, 143, 170):
        p.oval(x, 181, 11, 17, MINT)
    p.oval(201, 143, 33, 32, MINT)
    p.dot(211, 135, 4)
    p.arc(215, 144, 9, 10, 10, 160, w=3)
    p.oval(111, 139, 85, 53, TEAL)
    p.box(25, 143, 198, 177, MINT, 14)
    for x, y in ((64, 130), (102, 114), (145, 122)):
        p.oval(x, y, 12, 9, GOLD, None)


def castle(p):
    p.stroke(123, 53, 123, 13)
    p.shape(RED, 125, 12, 165, 21, 125, 30)
    p.box(46, 115, 208, 218, GOLD)
    for x, y in ((123, 37), (50, 74), (204, 74)):
        p.box(x-22, y+39, x+22, 219, "#ffe4ad")
        p.shape(BLUE, x-30, y+42, x, y, x+30, y+42)
        p.box(x-7, y+57, x+7, y+82, TEAL, 7)
    p.box(98, 156, 151, 220, COCOA, 25)
    p.box(98, 185, 151, 220, COCOA, 1)
    p.stroke(33, 220, 224, 220)


def single(p, n):
    if n == 1:
        cat(p)
        p.shape(RED, 136, 183, 171, 176, 203, 218, 168, 231)
        p.box(68, 164, 185, 193, RED, 15)
        p.dot(130, 179, 6, GOLD)
    elif n == 2:
        p.shape(BLUE, 19, 170, 20, 123, 47, 113, 76, 67, 151, 67, 198, 111, 236, 123, 240, 170)
        p.shape(SKY, 135, 77, 179, 112, 135, 112)
        p.shape(SKY, 64, 112, 82, 78, 119, 78, 119, 112)
        p.box(220, 129, 239, 145, GOLD)
        p.stroke(120, 117, 120, 163, w=2)
        p.stroke(133, 128, 146, 128)
        for x in (64, 190):
            p.dot(x, 169, 25)
            p.dot(x, 169, 12, GOLD)
    elif n == 3:
        p.box(158, 49, 184, 97, COCOA)
        p.box(46, 94, 208, 215, GOLD)
        p.shape(RED, 20, 109, 123, 30, 235, 109)
        p.box(104, 147, 150, 214, COCOA)
        p.dot(139, 182, 4, GOLD)
        for x in (58, 159):
            p.box(x, 128, x+36, 165, SKY)
            p.stroke(x+18, 130, x+18, 162, w=2)
            p.stroke(x, 145, x+34, 145, w=2)
    elif n == 4:
        for x, y in ((72, 123), (99, 112), (129, 110), (152, 90), (158, 63)):
            p.shape(ORANGE, x-18, y+8, x-12, y-24, x+16, y)
        p.shape(MINT, 21, 139, 58, 144, 98, 109, 144, 108, 154, 53, 190, 60,
                189, 157, 171, 179, 171, 211, 145, 211, 139, 185, 106, 185, 100, 211, 74, 211, 74, 175, 40, 159)
        p.oval(189, 63, 47, 34, MINT)
        p.dot(193, 56, 5)
        p.arc(210, 65, 12, 11, 15, 168)
        for x, y in ((86, 146), (114, 134), (142, 148)):
            p.dot(x, y, 9, GOLD)
    elif n == 5:
        for x, sign in ((79, -1), (177, 1)):
            p.oval(x+8*(-sign), 168, 38, 45, LILAC)
            p.oval(x, 100, 49, 54, PINK)
            p.oval(x, 92, 22, 25, GOLD)
            p.stroke(128, 102, 128+sign*19, 40, 128+sign*35, 34)
            p.dot(128+sign*35, 34, 6)
        p.oval(128, 141, 14, 58, TEAL)
        p.oval(128, 92, 20, 21, GOLD)
        p.face(128, 89, 9)
    elif n == 6:
        p.shape(RED, 81, 135, 24, 92, 35, 140, 24, 180)
        p.shape(GOLD, 106, 101, 117, 58, 161, 96)
        p.oval(136, 137, 76, 53, ORANGE)
        p.dot(177, 123, 8)
        p.dot(180, 121, 2, WHITE)
        p.shape(GOLD, 132, 142, 95, 131, 101, 161)
        p.arc(188, 139, 11, 11, 0, 155)
        for x, y, r in ((213, 95, 7), (199, 70, 10), (216, 42, 13)):
            p.oval(x, y, r, r, WHITE, BLUE, 3)
    elif n == 7:
        p.shape(GOLD, 106, 182, 126, 239, 149, 182)
        p.shape(BLUE, 106, 119, 64, 166, 62, 203, 128, 173, 194, 203, 191, 166, 151, 119)
        p.shape(WHITE, 99, 184, 91, 100, 100, 63, 128, 22, 156, 63, 165, 100, 156, 184)
        p.shape(RED, 99, 68, 128, 21, 157, 68)
        p.oval(128, 111, 24, 24, SKY)
        p.dot(120, 104, 6, WHITE)
        p.box(98, 168, 158, 187, RED)
    elif n == 8:
        p.stroke(127, 57, 127, 25)
        p.oval(127, 24, 10, 10, RED)
        for x, end in ((85, 34), (170, 222)):
            p.stroke(x, 150, end, 175, color=INK, w=17)
            p.stroke(x+10, 189, x+10, 219, w=16)
            p.oval(end, 175, 14, 14, GOLD)
            p.box(x-13, 214, x+25, 231, BLUE)
        p.box(75, 119, 181, 198, SKY, 18)
        p.box(52, 46, 204, 128, BLUE, 22)
        p.box(65, 59, 191, 113, WHITE, 16)
        p.face(128, 79, 32)
        p.shape(RED, 127, 180, 105, 157, 109, 144, 119, 144, 128, 151, 138, 144, 148, 144, 153, 157)
    elif n == 9:
        for x in (96, 158):
            p.oval(x, 77, 24, 61, WHITE)
            p.oval(x, 75, 11, 46, PINK, None)
        p.oval(128, 150, 85, 60, WHITE)
        p.face(127, 145, 34)
        p.dot(127, 146, 6, PINK)
        p.shape(TEAL, 90, 193, 164, 230, 164, 193, 90, 230)
        p.dot(127, 211, 9, MINT)
    elif n == 10:
        p.box(38, 69, 61, 142, INK)
        p.box(28, 66, 71, 79, COCOA)
        p.box(22, 113, 226, 175, RED)
        p.box(126, 70, 222, 177, BLUE)
        p.box(117, 58, 231, 73, GOLD)
        for x in (138, 180):
            p.box(x, 87, x+30, 123, SKY)
        for x in (56, 116, 185):
            p.dot(x, 177, 24)
            p.dot(x, 177, 13, GOLD)
        for x, y in ((49, 51), (69, 36), (90, 33)):
            p.dot(x, y, 9, "#a9bcc6")
    elif n == 11:
        p.oval(128, 163, 43, 58, "#ffe5ba")
        p.oval(128, 105, 95, 67, RED)
        for x, y, r in ((81, 84, 16), (144, 76, 20), (183, 116, 14), (104, 134, 13)):
            p.dot(x, y, r, WHITE)
        p.face(128, 186, 18)
    elif n == 12:
        p.stroke(124, 30, 124, 165, w=6)
        p.shape(GOLD, 115, 44, 39, 142, 115, 142)
        p.shape(SKY, 134, 72, 204, 141, 134, 141)
        p.shape(RED, 20, 156, 236, 156, 197, 197, 57, 197)
        for x in (83, 127, 171):
            p.oval(x, 176, 9, 9, WHITE)
        waves(p, 196)
    elif n == 13:
        p.stroke(128, 126, 128, 229, color=TEAL, w=10)
        p.shape(MINT, 128, 204, 80, 195, 61, 163, 101, 168)
        p.shape(MINT, 129, 216, 171, 207, 196, 169, 151, 179)
        for a in range(8):
            p.oval(128+53*cos(a*pi/4), 91+53*sin(a*pi/4), 24, 24, PINK)
        p.oval(128, 91, 37, 37, GOLD)
        p.face(128, 86, 15)
    elif n == 14:
        p.shape(COCOA, 98, 227, 117, 133, 83, 96, 172, 93, 138, 142, 159, 227)
        for x, y, r in ((75, 108, 49), (178, 108, 52), (125, 74, 54)):
            p.oval(x, y, r, r, MINT)
        for x, y in ((69, 113), (139, 66), (171, 129)):
            p.dot(x, y, 13, RED)
            p.stroke(x, y-12, x+4, y-18, color=COCOA)
    elif n == 15:
        for x in (110, 147):
            p.stroke(x, 171, x, 208, x+15, 208)
        p.shape(BLUE, 90, 142, 26, 109, 53, 144, 29, 154)
        p.shape(GOLD, 181, 78, 236, 91, 179, 112)
        p.oval(128, 118, 73, 75, SKY)
        p.oval(103, 141, 46, 26, BLUE)
        p.dot(163, 84, 7)
        p.dot(165, 82, 2, WHITE)
    elif n == 16:
        turtle(p)
    elif n == 17:
        p.stroke(195, 217, 214, 53, color=TEAL, w=8)
        for y in (62, 107, 158):
            p.shape(MINT, 208, y+24, 242, y, 239, y+18)
        for x in (61, 171):
            p.dot(x, 73, 33)
        p.oval(115, 132, 94, 81, WHITE)
        for x in (76, 154):
            p.oval(x, 122, 22, 29, INK, None)
            p.dot(x+2, 117, 5, WHITE)
        p.oval(115, 148, 10, 6, INK, None)
        p.arc(115, 153, 13, 12, 5, 175)
    elif n == 18:
        castle(p)
    elif n == 19:
        p.box(15, 101, 241, 171, "#dcaa79")
        for x in (75, 181):
            p.arc(x, 171, 43, 50, 180, 360, w=5)
            p.oval(x, 172, 38, 45, WHITE, None)
        for x in range(25, 241, 26):
            p.stroke(x, 78, x, 101, color=RED, w=5)
        p.stroke(17, 78, 239, 78, color=RED, w=7)
        waves(p, 169)
    else:
        p.shape(BLUE, 144, 117, 86, 48, 111, 46, 186, 117)
        p.shape(RED, 40, 123, 19, 61, 49, 63, 85, 121)
        p.oval(129, 129, 112, 31, SKY)
        for x in range(84, 205, 30):
            p.oval(x, 123, 8, 8, WHITE)
        p.shape(BLUE, 132, 140, 65, 204, 94, 205, 179, 140)


def fantasy(p, n, page):
    if n == 1:
        for x, color in ((60, PINK), (128, GOLD), (196, MINT)):
            p.stroke(128, 144, x, 213, color=color, w=10)
            p.star(x, 213, 19, color)
        for x, sign in ((57, -1), (199, 1)):
            p.shape(BLUE, x, 135, x+sign*42, 79, x+sign*39, 132, x+sign*15, 153, x-sign*27, 151)
            p.shape(GOLD, x-sign*42, 89, x-sign*29, 22, x-sign*58, 69)
        for x, y, r in ((128, 101, 54), (85, 125, 42), (170, 125, 42), (128, 137, 42)):
            p.oval(x, y, r, r, SKY)
        p.oval(128, 121, 64, 43, SKY, None)
        p.face(128, 118, 28)
    elif n == 2:
        p.shape(PINK, 90, 163, 30, 135, 17, 76, 47, 83, 61, 109, 78, 79, 99, 75)
        p.stroke(160, 103, 154, 50, color=TEAL, w=8)
        p.shape(MINT, 155, 75, 126, 61, 112, 31, 146, 37)
        p.shape(MINT, 154, 63, 173, 29, 205, 25, 185, 53)
        p.oval(150, 145, 85, 63, PINK)
        p.oval(116, 166, 28, 16, LILAC)
        p.dot(182, 135, 7)
        p.arc(205, 146, 16, 19, 0, 160)
        waves(p, 200)
    elif n == 3:
        turtle(Pen(page, 3, 26, 256))
        castle(Pen(page, 45, 8, 135))
    elif n == 4:
        p.oval(61, 128, 41, 39, WHITE, TEAL, 13)
        for x in (92, 146):
            p.stroke(x, 179, x, 220, x+15, 220)
        p.shape(GOLD, 161, 137, 223, 71, 242, 87, 176, 165)
        p.oval(119, 130, 74, 66, MINT)
        p.oval(88, 144, 27, 17, TEAL)
        p.dot(164, 107, 6)
        p.oval(119, 64, 52, 15, GOLD)
        p.oval(119, 42, 12, 12, RED)
    elif n == 5:
        p.stroke(163, 113, 150, 59, 185, 41)
        p.dot(200, 52, 32, GOLD)
        p.dot(211, 44, 26, WHITE)
        p.shape(GOLD, 96, 148, 27, 108, 33, 151, 18, 187)
        p.oval(141, 151, 82, 64, LILAC)
        p.face(169, 142, 22)
        p.star(100, 156, 22, GOLD)
    elif n == 6:
        p.oval(124, 182, 104, 31, TEAL)
        for x in (178, 212):
            p.stroke(189, 163, x, 90)
            p.oval(x, 91, 15, 17, WHITE)
            p.dot(x+4, 91, 6)
        p.oval(192, 156, 38, 46, MINT)
        p.arc(195, 143, 16, 13, 10, 170)
        p.star(95, 113, 82, GOLD)
        p.arc(95, 113, 21, 21, 25, 340, ORANGE, 7)
    elif n == 7:
        p.stroke(128, 81, 128, 46, color=TEAL, w=7)
        for s in (-1, 1):
            p.shape(MINT, 128, 63, 128+s*32, 54, 128+s*45, 23, 128+s*13, 32)
        for i in range(5):
            x = 60+i*34
            p.stroke(x, 133, x-8, 172, x+9, 203, x-3, 228, color=(TEAL, BLUE)[i%2], w=10)
        p.oval(128, 118, 94, 57, PINK)
        for x in (69, 108, 147, 186):
            p.stroke(x, 88, x-9, 108, color=WHITE, w=8)
        p.face(128, 132, 31)
    else:
        p.arc(190, 193, 41, 35, 263, 510, ORANGE, 15)
        cat(Pen(page, 10, 63, 211))
        p.oval(115, 77, 95, 52, RED)
        for x, y in ((65, 67), (118, 54), (135, 103), (172, 73)):
            p.dot(x, y, 11, WHITE)


def paper(page, n):
    # Off-axis warm sheet, varying low-frequency shade and a desk behind it.
    sheet = Image.new("RGB", (444, 484), "#fff9e9")
    sheet.paste(page.resize((430, 430), Image.Resampling.LANCZOS), (7, 27))
    slope = Image.linear_gradient("L").resize(sheet.size)
    slope = slope.point(lambda x: max(0, int((x-70)*(.29+n*.04))))
    if n % 2:
        slope = ImageOps.flip(slope)
    sheet = Image.composite(Image.new("RGB", sheet.size, "#3d3c4f"), sheet, slope)
    desk = Image.new("RGB", (SIZE, SIZE), ("#ab8661", "#859d9e")[n % 2])
    sheet = sheet.convert("RGBA").rotate((4, -6, 2, -3, 5, -4, 3, -2)[n-1],
                                        Image.Resampling.BICUBIC, expand=True)
    desk.paste(sheet, ((SIZE-sheet.width)//2, (SIZE-sheet.height)//2), sheet)
    return desk


def render(sample):
    n = int(sample.key[1:])
    page = Image.new("RGB", (SIZE*2, SIZE*2), WHITE)
    p = Pen(page)
    if sample.group == "single":
        single(p, n)
    elif sample.group == "paper_sim":
        single(p, PAPER[n-1])
        return paper(page, n)
    elif sample.group == "multi":
        if n == 8:
            p.star(51, 51, 26, GOLD)
            p.star(99, 32, 12, GOLD)
        elif n in (1, 2, 4, 5, 7):
            p.oval(128, 208, 116, 18, "#d6efd7", None)
        for k, x, y, extent in GROUPS[n-1][2]:
            single(Pen(page, x, y, extent), k)
    elif sample.group == "fantasy":
        fantasy(p, n, page)
    elif n <= 2:
        page = Image.new("RGB", (SIZE, SIZE), ("white", "#faf6ed")[n-1])
    else:
        # Defocused stains rather than a blurred copy of a named subject.
        rng = random.Random(n)
        page = Image.new("RGB", (5, 5))
        for y in range(5):
            for x in range(5):
                r = rng.randrange(6, 53)
                page.putpixel((x, y), (246, 248-r, 226) if n == 3 else (250-r, 235, 247))
        return page.resize((SIZE, SIZE), Image.Resampling.BICUBIC)
    return page.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
