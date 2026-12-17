"""Seeded city plans, demand calendar and challenge rules. Distances in map units."""
import math
import random
from park_rules import require

# name, districts, terrain, passengers, coverage, demand/minute, funds, objective
LEGACY = [
    ("小镇地铁", 4, "plain", 18, 75, 25, 1150, "建成线路"),
    ("上学之路", 5, "lake", 30, 80, 34, 1450, "送达学校"),
    ("繁忙都市", 7, "plain", 55, 70, 44, 1950, "运营两线"),
    ("跨江城市", 8, "river", 65, 75, 52, 2350, "跨江通车"),
    ("换乘枢纽", 9, "river", 85, 77, 58, 2750, "完成换乘"),
    ("环线之城", 10, "lake", 100, 80, 65, 3300, "环线接驳支线"),
    ("机场快线", 11, "coast", 120, 80, 68, 3900, "快车送达机场"),
    ("超级早高峰", 13, "river", 150, 80, 88, 5650, "平均候车 ≤ 24 秒"),
    ("国际大都市", 16, "harbour", 210, 85, 98, 7500, "三个换乘站"),
    ("未来城市", 21, "harbour", 300, 90, 115, 10100, "四线运营 · 满意度 ≥ 75"),
]
LEVELS = [
    ("第一条地铁", 4, "plain", 18, 75, 25, 1250, "建成线路"),
    ("连接居民区与学校", 5, "lake", 30, 80, 34, 1600, "从家园送达学校"),
    ("第一个换乘站", 7, "plain", 45, 70, 42, 2200, "开通换乘站"),
    ("跨越河流", 8, "river", 60, 75, 49, 2600, "跨江通车"),
    ("早高峰来临", 9, "river", 75, 77, 56, 3200, "高峰送达 10 人"),
    ("双中心城市", 10, "lake", 90, 80, 62, 3750, "两座中心通车并完成换乘"),
    ("环形线路挑战", 11, "coast", 110, 80, 68, 4450, "环线接驳支线"),
    ("有限列车挑战", 13, "river", 130, 80, 65, 5900, "最多 5 列车，候车 ≤ 36 秒"),
    ("机场快线", 16, "harbour", 160, 81, 80, 8900, "快车送达机场"),
    ("体育赛事散场", 18, "pearl", 190, 83, 88, 10200, "散场后从体育场送出 12 人"),
    ("群岛城市", 20, "isles", 220, 85, 96, 12100, "跨越三段水域，开通 3 座换乘站"),
    ("超大城市交通规划", 24, "harbour", 280, 90, 110, 14800, "四线运营 · 服务 ≥ 75"),
]
CITIES = {
    "广州": ("pearl", ["西关", "珠江新城", "大学城", "北京路", "天河公园", "广州南站"]),
    "上海": ("river", ["浦西", "陆家嘴", "杨浦", "南京路", "世纪公园", "虹桥站"]),
    "香港": ("harbour", ["九龙", "中环", "沙田", "尖沙咀", "铜锣湾", "西九龙"]),
    "伦敦": ("thames", ["南岸", "金融城", "布卢姆斯伯里", "西区", "海德公园", "滑铁卢站"]),
    "深圳": ("coast", ["南山","福田","大学城","罗湖","莲花山","深圳北站"]),
    "北京": ("lake", ["西城","国贸","海淀","王府井","北海","北京南站"]),
    "重庆": ("gorge", ["沙坪坝","解放碑","大学城","观音桥","鹅岭","重庆北站"]),
    "武汉": ("fork", ["汉阳","江汉路","珞珈山","光谷","东湖","汉口站"]),
    "成都": ("thames", ["青羊","天府广场","华西","春熙路","人民公园","成都东站"]),
    "南京": ("river", ["浦口","新街口","仙林","鼓楼","玄武湖","南京南站"]),
    "杭州": ("lake", ["滨江","钱江新城","紫金港","武林","西湖","杭州东站"]),
    "东京": ("coast", ["世田谷","丸之内","本乡","新宿","上野","东京站"]),
    "巴黎": ("thames", ["左岸","拉德芳斯","拉丁区","歌剧院","卢森堡公园","北站"]),
    "纽约": ("isles", ["布鲁克林","曼哈顿","晨边高地","第五大道","中央公园","中央车站"]),
    "新加坡": ("coast", ["女皇镇","滨海湾","肯特岗","乌节路","植物园","兀兰"]),
    "首尔": ("harbour", ["麻浦","江南","新村","明洞","南山","首尔站"]),
    "悉尼": ("isles", ["北岸","环形码头","达灵顿","岩石区","海德公园","中央站"]),
    "迪拜": ("coast", ["德拉","商业湾","知识村","市中心","海滨","联合站"]),
}
TYPES = ["家园", "中心", "学校", "商场", "公园", "火车站", "医院", "工厂", "体育场", "景区", "机场"]
PREFIX = "青松星湖南湾东港云杉金桂白沙玉兰新城海棠紫竹"
GROW = {0: "新住宅落成", 2: "学校开学", 3: "商场开业", 10: "机场启用"}
EVENTS = ["体育赛事", "演唱会", "节假日", "暴雨限速", "列车故障", "车站关闭", "线路维修", "人口增长", "火车站扩建"]
ANCHORS = [(210, 285), (714, 235), (395, 165), (606, 450), (320, 485), (840, 380),
           (116, 440), (595, 106), (415, 334), (750, 537), (883, 123)]


def integer(n, low, high):
    require(type(n) is int and low <= n <= high, "参数超出规划范围。")
    return n


def dist(a, b):
    return math.hypot(a["x"]-b["x"], a["y"]-b["y"])


def terrain(kind, rng):
    # Schematic, original coastlines. Polygon outlines are shared with Canvas.
    if kind in ("isles","fork","gorge"):
        main = terrain("river",rng)
        if kind=="isles":
            main += terrain("pearl",rng)
        else:
            main.append([[-20,390],[240,405],[510,280],[510,330],[245,456],[-20,430]])
        return main
    if kind == "plain":
        return []
    if kind == "lake":
        return [[[463, 215], [510, 192], [571, 214], [560, 304], [515, 353], [459, 298]]]
    if kind == "coast":
        return [[[1020, 80], [925, 260], [958, 410], [842, 545], [645, 625], [558, 690], [1020, 690]]]
    if kind == "harbour":
        return [[[-10, 345], [200, 335], [330, 385], [554, 351], [810, 312], [1020, 180],
                 [1020, 600], [902, 475], [780, 365], [510, 446], [338, 456], [170, 395], [-10, 440]]]
    if kind in ("thames", "pearl"):
        pts = [[-10, 350], [230, 330], [406, 403], [515, 380], [620, 267], [692, 330], [800, 318], [1010, 400]]
        if kind == "pearl":
            pts = [[-10, 338], [138, 361], [223, 330], [500, 342], [777, 312], [1010, 212]]
        water = [pts + [[x, y+38] for x, y in reversed(pts)]]
        if kind == "pearl":
            water.append([[180, 374], [335, 557], [657, 585], [1005, 452], [1005, 482], [644, 620], [310, 590], [137, 380]])
        return water
    pts = [[480+rng.randint(-42, 32), i*100-20] for i in range(8)]
    return [pts+[[x+55, y] for x, y in reversed(pts)]]


def wet(s, x, y):
    for poly in s["water"]:
        odd = False
        for i, (u, v) in enumerate(poly):
            a, b = poly[i-1]
            if (v > y) != (b > y) and x < u+(a-u)*(y-v)/(b-v):
                odd = not odd
        if odd:
            return True
    return False


def add_place(s, rng, kind, anchor=None, name=None):
    places = s["places"]
    for i in range(500):
        x, y = (anchor[0]+rng.randint(-27, 27), anchor[1]+rng.randint(-24, 24)) if anchor and i < 20 else (
            rng.randint(75, 925), rng.randint(80, 580))
        if any(wet(s, x+dx, y+dy) for dx, dy in ((0, 0), (16, 0), (-16, 0), (0, 16), (0, -16))):
            continue
        p = dict(x=x, y=y, kind=kind, cap=24, hub=False, built=False, jam=0, born=s["t"])
        if all(dist(p, q) >= (122 if i < 90 else 72 if i < 300 else 48) for q in places):
            p["name"] = name or PREFIX[2*(len(places)%11):2*(len(places)%11)+2]+TYPES[kind]
            places.append(p)
            return True
    return False


def new_city(options, seed):
    mode = options.get("mode")
    require(mode in ("tutorial", "challenge", "endless", "sandbox", "city", "daily", "extreme", "business"), "请选择游戏模式。")
    level = integer(options.get("level", 1), 1, len(LEVELS)) if mode == "challenge" else 1
    title, n, land, goal, coverage, rate, cash, task = LEVELS[level-1]
    names, fleet, events = [], max(3, level), True
    if mode=="challenge":
        seed = 3100+level
    if mode=="daily":
        title, n, land, goal, coverage, rate, cash, task = "今日快线", 10, ("river","lake","pearl","harbour")[seed%4], 125, 80, 68, 4000, "限时 180 秒 · 冲刺家庭榜"
    if mode=="extreme":
        title, n, land, rate, cash, fleet = "断崖湾", 10, "gorge", 78, 3450, 4
    if mode=="business":
        title, n, land, rate, cash = "金穗港", 9, "pearl", 53, 3200
    if mode == "tutorial":
        title, n, cash, rate, events = "海棠学园", 6, 3600, 30, False
        task, goal, coverage = "完成十步实习", 12, 100
    if mode == "city":
        title = options.get("city")
        require(isinstance(title, str) and title in CITIES, "请选择城市。")
        land, names = CITIES[title]
        n, goal, coverage, rate, cash, task = 13, 160, 84, 78, 4600, "换乘并跨水通车"
        if title in ("东京","上海","广州"):
            n,rate,cash = 18,105,7100
        if title=="重庆":
            cash = 6000
    if mode == "endless":
        title, n, land, rate, cash = "潮汐湾", 8, "river", 43, 2400
    if mode == "sandbox":
        title, land, cash = "自由港", options.get("terrain", "coast"), 0
        require(land in ("plain", "river", "lake", "coast", "harbour"), "请选择地形。")
        population = integer(options.get("population", 100000),1000,1000000)
        rate = integer(options.get("rate", 60), 5, 300)
        fleet = integer(options.get("fleet", 6), 1, 30)
        events = options.get("events") is True
        n = integer(options.get("size", 12), 2, 100)
    rng = random.Random(seed)
    s = dict(mode=mode, title=title, level=level, seed=seed, land=land, water=terrain(land, rng),
             goal=goal, coverage=coverage, task=task, t=0, rate=rate, cash=cash, fleet=fleet,
             bridges=1+level//4, cars=4+level, tech=1+level//3, places=[], lines=[], nextId=1,
             wait=[], delivered=0, income=0, expenses=0, spent=0, subsidy=0, happy=100,
             waitTime=0, travel=0, transfers=0, loads=0, seats=0, history=[], lesson=0,
             school=0, airport=0, calm=0, cleared=False, rush=False, generated=0, lost=0,
             event=None, notice=None, end="", events=events, nextEvent=100 if level <= 3 and mode == "challenge" else 60)
    s.update(schema=2, version=0, research=[], population=population if mode=="sandbox" else n*9000,
             peaks=0, fans=0, pupils=0, dailyBest=0, startDay=0, accounts=[], timeline=[],
             hills=[[335,295,76],[692,420,58]] if land=="gorge" else [], maxLines=min(40,3+level//2),
             advice=False, quizzes=[], baseRate=rate, startPopulation=population if mode=="sandbox" else n*9000)
    if mode=="tutorial":
        s["maxLines"]=5
    if mode=="challenge" and level==8:
        s["fleet"]=5
    for i in range(n):
        kind = i if i < 11 else rng.choice([0, 0, 1, 2, 3, 4, 7])
        if (level==6 or title in ("广州","东京","上海")) and i==9:
            kind=1
        anchor = ANCHORS[i] if i < 11 else None
        if names and title in ("广州", "香港", "伦敦"):
            anchor = {"广州": [(143, 240), (656, 216), (785, 458), (361, 234), (843, 131), (408, 510)],
                      "香港": [(432, 225), (422, 521), (633, 102), (580, 293), (655, 491), (243, 267)],
                      "伦敦": [(579, 485), (732, 240), (462, 135), (388, 283), (211, 211), (402, 532)]}[title][i] if i < 6 else anchor
        add_place(s, rng, kind, anchor, names[i] if i < len(names) else None)
    for p in s["places"]:
        p["residents"]=s["population"]//len(s["places"])
    if mode=="extreme":
        for p in s["places"]:
            p["cap"]=16
    if mode == "tutorial":
        s["places"][0]["cap"] = 8
    for _ in range(7 if mode == "tutorial" else n):
        demand(s, rng)
    return s


def calendar(s):
    minute = (390+s["t"]*10) % 1440
    day = (390+s["t"]*10)//1440
    period = "周末" if day%7 >= 5 else "早高峰" if 390 <= minute < 600 else "晚高峰" if 990 <= minute < 1200 else "夜间" if minute < 360 or minute >= 1320 else "平峰"
    return day+1, f"{minute//60:02d}:{minute%60:02d}", period


def demand(s, rng):
    period = calendar(s)[2]
    weights = {"早高峰": ([0], [1, 2, 7]), "晚高峰": ([1, 2, 7], [0]),
               "周末": ([0], [3, 4, 9])}
    src, dst = weights.get(period, ([], []))
    event = (s["event"] or {}).get("name")
    if event in ("体育赛事", "演唱会"):
        src, dst = [0, 1], [8]
    if event in ("节假日", "火车站扩建"):
        src, dst = [0, 3], [5, 10]
    pools = [i for i, p in enumerate(s["places"]) if p["kind"] >= 0]
    def pick(kinds, omit=-1):
        items = [i for i in pools if i != omit]
        preferred = [i for i in items if s["places"][i]["kind"] in kinds]
        return rng.choice(preferred if preferred and rng.random() < .82 else items)
    a = pick(src)
    b = pick(dst, a)
    if s["mode"] in ("endless","city","business","extreme","sandbox"):
        # Local population and jobs attract more trips around busy districts.
        if rng.random()<.23:
            a=rng.choices(pools,weights=[(s["places"][i].get("residents",9000)+500)*
                         (2 if s["places"][i]["kind"] in (1,5,6) else 1) for i in pools])[0]
            b=pick(dst,a)
            if s["places"][a]["kind"]==10:
                b=max(pools,key=lambda i:dist(s["places"][a],s["places"][i]))
    if s["mode"] == "tutorial" and s["t"] == 0:
        a, b = 0, 1
    if not s.get("legacy") and s["level"] == 9 and rng.random() < .28:
        a, b = 0, 10
    if s["mode"]=="challenge" and s["level"]==10 and event=="体育赛事":
        a,b=8,rng.choice([0,1,2,3])
    # [origin/current stop, destination, size, created, queue entry, prior wait, transfers, previous line, ready, ticket]
    ticket = dict(origin=a, number=s["generated"]+1, ride=0, patience=110+rng.randrange(31)+25*(11 in s["research"]))
    s["wait"].append([a, b, 1, s["t"], s["t"], 0, 0, 0, s["t"]+int(s["t"]>0), ticket])
    s["generated"] += 1


def develop(s):
    t = s["t"]
    rng = random.Random(s["seed"]+t*37)
    if s["event"] and t >= s["event"]["until"]:
        s["event"] = None
    if s["events"] and t == s["nextEvent"]-15:
        count = len(s["places"])
        kinds = {p["kind"] for p in s["places"]}
        growth = s["mode"] in ("endless","business","extreme") and count < 110 and t//60%2 == 0
        options = [e for e in EVENTS if (e not in EVENTS[:2] or 8 in kinds) and (e != EVENTS[-1] or 5 in kinds)]
        if s["mode"] == "challenge" and s["level"] <= 3:
            options = ["节假日", "人口增长"]
        k = rng.choice([0, 2, 3, 10, 1]) if growth or (count < 100 and rng.random() < .35 and s["mode"] != "challenge") else None
        name = GROW.get(k, "新区开发") if k is not None else rng.choice(options)
        if s["mode"]=="challenge" and s["level"]==10 and t==45:
            name,k="体育赛事",None
        if s["mode"]=="extreme" and t%120==105:
            name,k="临时停运",None
        if "forced" in s:
            name,k=s.pop("forced"),None
        line = rng.choice(s["lines"]) if s["lines"] and s["mode"]!="daily" else None
        stop = rng.choice(line["stops"]) if line else 0
        if s["mode"]=="daily":
            # A daily event must not depend on line count or edit order.
            k,name,line,stop=None,("演唱会","节假日","暴雨限速")[(s["seed"]+t//60)%3],None,0
        s["notice"] = dict(name=name, kind=k, stop=stop, line=line["id"] if line else 1, until=t+38)
    if s["notice"] and t >= s["nextEvent"]:
        e = s["event"] = s["notice"]
        s["notice"] = None
        if e["kind"] is not None:
            anchors=[p for p in s["places"] if p["built"]]
            anchor=rng.choice(anchors) if anchors else None
            k=3 if anchor and anchor["hub"] else e["kind"]
            if add_place(s,rng,k,(anchor["x"]+128,anchor["y"]+68) if anchor and anchor["x"]<770 and anchor["y"]<470 else None):
                s["timeline"].append([t,s["places"][-1]["name"]])
                s["timeline"]=s["timeline"][-20:]
            s["rate"] += 3
        if e["name"] == "人口增长":
            s["rate"] = min(320, s["rate"]+8)
        s["nextEvent"] += 135 if s["mode"] == "challenge" and s["level"] <= 3 else 60
    if t%60 == 0 and s["mode"] != "sandbox":
        grant = 140 if s["mode"]=="extreme" else 330+min(650, s["delivered"])
        s["maxLines"] = min(40,s["maxLines"]+1)
        for p in s["places"]:
            growth=450 if p["hub"] else 180 if p["built"] else 50
            p["residents"]=p.get("residents",9000)+growth
            s["population"]+=growth
        s["cash"] += grant
        s["subsidy"] += grant
        for key in ("bridges", "cars", "tech", "fleet"):
            s[key] += 1
        if s["mode"] in ("endless","extreme","business"):
            s["rate"] += 14 if s["mode"]=="extreme" else 6
    period = calendar(s)[2]
    factor = {"早高峰": 1.6, "晚高峰": 1.4, "夜间": .42}.get(period, 1)
    if s["event"] and s["event"]["name"] in EVENTS[:3]+EVENTS[-1:]:
        factor *= 2.4
    if s["level"] == 5 and period == "早高峰":
        factor *= 1.6
    factor *= min(2,s["population"]/(100000 if s["mode"]=="sandbox" else s["startPopulation"]))
    for _ in range(int(min(15, s["rate"]*factor/60)+rng.random())):
        demand(s, rng)
