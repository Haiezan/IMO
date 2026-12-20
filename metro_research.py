"""Stable technology IDs. Values are absolute at each rank, starting at rank zero."""

COSTS = [(150, 1), (260, 1), (400, 2)]
# Each row links a foundation to its specialization. Rank one opens the next node.
BRANCHES = [("列车", [0, 8, 20]), ("车站", [2, 10, 12, 22]),
            ("调度", [4, 14, 24]), ("工程", [6, 16, 18, 26])]
PREREQ = {base+1: base for _, roots in BRANCHES for base in roots}
# Title, measure, unit, values at ranks 0..3. Keep the first twenty IDs for old cities.
RESEARCH = [
    ("大容量车辆", "每节增加座位", "席", [0, 3, 5, 7]),
    ("磁悬浮", "全网增加速度", "", [0, 30, 42, 54]),
    ("快速换乘", "换乘缩至 1 秒，换乘候车耐心增加", "秒", [0, 0, 10, 20]),
    ("综合枢纽", "每座站台增加容量", "人", [0, 12, 20, 28]),
    ("精准调度", "发车间隔占设定值", "%", [100, 50, 40, 30]),
    ("智能节电", "运营费减免", "%", [0, 25, 32, 40]),
    ("山岭隧道", "每段穿山附加费", "", [150, 60, 45, 30]),
    ("水下隧道", "涉水隧道每段费用", "", [175, 80, 65, 50]),
    ("高速列车", "全网增加速度", "", [0, 15, 24, 33]),
    ("全自动驾驶", "每列投运费", "", [115, 80, 65, 50]),
    ("模块化站台", "每次扩容费用", "", [90, 55, 42, 30]),
    ("智能疏导", "新乘客耐心增加", "秒", [0, 25, 40, 55]),
    ("多层换乘站", "换乘优先上车，换乘站额外增容", "人", [0, 0, 6, 12]),
    ("智能发车", "首站触发加密所需人数", "人", [0, 6, 4, 2]),
    ("高峰调度", "高峰自动加密，额外增加速度", "", [0, 0, 10, 20]),
    ("快速折返", "终点即停即发，往返线额外提速", "", [0, 0, 8, 16]),
    ("轻型高架", "高架每层附加费", "", [35, 18, 14, 10]),
    ("海底隧道", "涉水隧道每段特价", "", [175, 45, 35, 25]),
    ("多层地下线", "地下每层附加费", "", [35, 18, 14, 10]),
    ("弹性编组", "忙线每列临时增座", "席", [0, 2, 4, 6]),
    ("轻量车厢", "每节加挂费用", "", [35, 28, 22, 16]),
    ("快车座舱", "快车每节增加座位", "席", [0, 1, 2, 3]),
    ("预制车站", "每座新站造价", "", [60, 50, 40, 30]),
    ("站厅拓展", "每次扩容增加容量", "人", [16, 20, 24, 28]),
    ("抢修工坊", "故障加急维修费", "", [90, 70, 50, 30]),
    ("应急牵引", "暴雨或线路维修时保留速度", "%", [53, 65, 75, 85]),
    ("标准轨排", "每公里地铁基础造价", "", [65, 60, 55, 50]),
    ("紧凑坡道", "升降一层所需最短水平距离", "", [55, 50, 45, 40]),
]


def rank(s, key):
    # Old saves only have the unique ID list. Store overrides for upgrades only.
    if key not in s["research"]:
        return 0
    return s.get("researchLevels", {}).get(str(key), 1)


def value(s, key):
    return RESEARCH[key][3][rank(s, key)]


def tunnel_cost(s):
    if 17 in s["research"]:
        # Advanced underwater engineering also reduces deep-sea construction costs.
        return value(s, 17) - 5 * max(0, rank(s, 7) - 1)
    return value(s, 7)


def seats(s, express):
    return value(s, 0) + (value(s, 21) if express else 0)


def speed_bonus(s, rush):
    return value(s, 1) + value(s, 8) + (value(s, 14) if rush else 0)


def quote_rates(s, rush):
    """Send the actual unit rates to all client-side planners."""
    return dict(station=value(s, 22), expansion=value(s, 10), space=value(s, 23),
                rail=value(s, 26), slope=value(s, 27), mountain=value(s, 6),
                elevated=value(s, 16), underground=value(s, 18), tunnel=tunnel_cost(s),
                launch=value(s, 9), car=value(s, 20), repair=value(s, 24),
                seats=seats(s, False), expressSeats=seats(s, True),
                speed=speed_bonus(s, rush), shuttle=value(s, 15))
