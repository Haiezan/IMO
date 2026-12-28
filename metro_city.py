"""Seeded city plans, demand calendar and challenge rules. Distances in map units."""
import math
import random
from functools import cache
import metro_geography as geo
import metro_life as life
from metro_places import CITIES, choose, surprise
from park_rules import require
from metro_research import value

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
TYPES = ["家园", "中心", "学校", "商场", "公园", "火车站", "医院", "工厂", "体育场", "景区", "机场"]
PREFIX = "青松星湖南湾东港云杉金桂白沙玉兰新城海棠紫竹"
OLD_PREFIXES = {PREFIX[i:i+2] for i in range(0,len(PREFIX),2)}
GROW = {0: "新住宅落成", 2: "学校开学", 3: "商场开业", 10: "机场启用"}
MAJOR_EVENTS = {"列车故障","车站关闭","线路维修","临时停运","暴雨限速"}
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


def contains(polygons, x, y):
    for poly in polygons:
        odd = False
        for i, (u, v) in enumerate(poly):
            a, b = poly[i-1]
            if (v > y) != (b > y) and x < u+(a-u)*(y-v)/(b-v):
                odd = not odd
        if odd:
            return True
    return False


def wet(s,x,y):
    return contains(s["water"],x,y) and not contains(s.get("islands",()),x,y)


def reserved_names(s):
    """Future districts have fixed names, including the second Guangzhou campus."""
    if s.get("geography") and s["mode"] == "business" and s["title"] in CITIES:
        title = s["title"]
        main = geo.atlas(title, True)["main"] if s["geography"] == 2 else geo.sites(title)
        return {n for n, *_ in main[4:]} | set(geo.CATEGORIES[title][-1])
    return set()


# The first maps used six abbreviated labels. Match the original position too,
# since 杨浦 and 北岸 are valid suburbs elsewhere on the same map.
EARLY_NAMES = {
    "上海": {0:"浦西", 2:"杨浦", 3:"南京路", 5:"虹桥站"},
    "香港": {0:"九龙", 4:"铜锣湾", 5:"西九龙"},
    "北京": {2:"海淀", 4:"北海"}, "重庆": {4:"鹅岭"}, "武汉": {3:"光谷"},
    "杭州": {3:"武林"}, "东京": {4:"上野"}, "巴黎": {5:"北站"},
    "悉尼": {0:"北岸"}, "迪拜": {3:"市中心", 4:"海滨"},
}


def nearest_name(s, p, kind, used):
    nearest = min(((math.hypot(x-p["x"], y-p["y"]), name) for name, x, y in geo.neighbourhoods(s)
                   if name not in used), default=None)
    if nearest:
        return nearest[1]
    return choose(s["title"], kind, p["x"], p["y"], used)


def local_names(s):
    """Refresh old auto labels in the view. Leave the saved graph and user labels intact."""
    title, places = s["title"], s["places"]
    real = title in CITIES
    legacy = real and s.get("geography") != 2
    rows = geo.CATEGORIES.get(title, ())
    town = s["mode"] == "business" or "growth" in s
    fixed = geo.sites(title) if real else []
    if real and not legacy:
        fixed = geo.atlas(title, town)["main"]
    protected = {n for n,*_ in fixed} | set(rows[-1] if rows else ())
    old_pool = {n for row in rows for n in row} - protected if legacy else set()
    used, pending, seen = reserved_names(s), {}, set()
    for i, p in enumerate(places):
        name = p["name"]
        stem = name.rstrip("0123456789").removesuffix("·")
        generic = stem[:2] in OLD_PREFIXES and stem[2:] in TYPES
        numbered = stem != name and (stem in TYPES or stem == "新站" or generic or
                                     any(stem in row for row in rows))
        early = not s.get("geography") and EARLY_NAMES.get(title, {}).get(i) == name
        if early or numbered or (generic and real) or name in old_pool or name in seen:
            # Use the current name of a known opening landmark. Other stations
            # are matched geographically in stable station order.
            opening = i < len(fixed) and (not town or i < 4)
            if early or (opening and generic and p["kind"] == fixed[i][1]):
                pending[i] = fixed[i][0]
            else:
                pending[i] = None
        else:
            used.add(name)
            seen.add(name)
    translated = {}
    for i, preferred in pending.items():
        p = places[i]
        if preferred and preferred not in used:
            name = preferred
        elif real:
            name = nearest_name(s, p, p["kind"], used)
        else:
            name = surprise(title, used)
        used.add(name)
        if p["name"] != name:
            translated[i] = name
    return translated


def place_name(s, p, kind, fallback=""):
    used = {q["name"] for q in s["places"]} | reserved_names(s)
    used.update(local_names(s).values())
    if s["title"] not in CITIES:
        return fallback if fallback and fallback not in used else surprise(s["title"], used)
    return nearest_name(s,p,kind,used)


def platform_capacity(s):
    return 24 + value(s, 3)


def add_place(s, rng, kind, anchor=None, name=None):
    places = s["places"]
    fixed = name and anchor and s.get("geography") and (s["mode"]=="city" or s["geography"]==2)
    for i in range(500):
        if fixed:
            # Deterministic spiral around the real site. The old citywide
            # random fallback could put a landmark on the opposite bank.
            angle=i*2.39996322973
            radius=7*math.sqrt(i)
            x=round(anchor[0]+radius*math.cos(angle))
            y=round(anchor[1]+radius*math.sin(angle))
        elif anchor and i<20:
            x, y = anchor[0]+rng.randint(-27, 27), anchor[1]+rng.randint(-24, 24)
        elif name and anchor and i<300:
            reach=45+i//2
            x, y = anchor[0]+rng.randint(-reach,reach),anchor[1]+rng.randint(-reach,reach)
        else:
            x, y = rng.randint(75, 925), rng.randint(80, 580)
        if name and not (60<=x<=940 and 55<=y<=605):
            continue
        if fixed and any(math.hypot(x-q["x"],y-q["y"])<64 for q in places):
            continue
        bank=12 if fixed else 16
        if any(wet(s, x+dx, y+dy) for dx, dy in ((0,0),(bank,0),(-bank,0),(0,bank),(0,-bank))):
            continue
        p = dict(x=x, y=y, kind=kind, cap=platform_capacity(s), hub=False, built=False, jam=0, born=s["t"])
        spacing = 122 if i<90 else 72 if i<300 else 48
        if fixed:
            spacing=100 if s["mode"]=="business" and i<160 else 64
        elif name and i>=20:
            spacing=86 if i<90 else 69 if i<300 else 48
        if all(dist(p,q)>=spacing for q in places):
            default = PREFIX[2*(len(places)%11):2*(len(places)%11)+2]+TYPES[kind]
            p["name"] = name or place_name(s,p,kind,default)
            places.append(p)
            return True
    return False


# Name, served districts, cumulative deliveries, settlement size of new districts.
STAGES = (("小镇", 0, 0, 3500), ("县城", 6, 25, 9000), ("城市", 10, 100, 24000),
          ("省会", 16, 250, 65000), ("国际大都市", 24, 500, 150000))


@cache
def business_maps():
    return [dict(name=name, kind=kind, **geo.terrain(dict(title=name,mode="business",geography=2)),
                 core=[site[2:] for site in geo.atlas(name,True)["main"][:4]],
                 city=dict(**geo.terrain(dict(title=name,mode="city",geography=2)),
                           core=[site[2:] for site in geo.atlas(name,False)["main"][:4]]),
                 landmarks=[names[1],names[9],names[10]])
            for name, (kind, names) in CITIES.items()]


def extend_rivers(core, extent):
    """Continue open banks beyond the old tile without moving existing shoreline."""
    dx, dy = math.ceil(500*(extent-1)), math.ceil(330*(extent-1))
    result = []
    for poly in core:
        expanded = []
        for i,(x,y) in enumerate(poly):
            a,b = poly[i-1]
            if x<0 and a<0 or x>1000 and a>1000:
                shift = -dx if x<0 else dx
                expanded.extend([[a+shift,b],[x+shift,y]])
            elif y<0 and b<0 or y>660 and b>660:
                shift = -dy if y<0 else dy
                expanded.extend([[a,b+shift],[x,y+shift]])
            expanded.append([x,y])
        result.append(expanded)
    return result


def growth_status(s, info):
    served = info["served"]
    state = s.get("growth", {})
    stage = state.get("stage", 0)
    target = 8 + stage*4
    progress = s["delivered"]-state.get("last", 0)
    needs = []
    if progress < target:
        needs.append("再送达 "+str(target-progress)+" 人")
    if info["cover"] < 60:
        needs.append("覆盖率达到 60%")
    if s["happy"] < 55:
        needs.append("服务达到 55")
    if s["cash"] < 0:
        needs.append("还清负债")
    return dict(name=STAGES[stage][0], served=served, target=target, progress=progress,
                needs=needs, stages=[v[:3] for v in STAGES], supply=60-s["t"]%60)


def alignment(a,b,c):
    """Cosine of the change of heading at b. Straight ahead scores one."""
    return ((b["x"]-a["x"])*(c["x"]-b["x"])+(b["y"]-a["y"])*(c["y"]-b["y"])) / max(1,dist(a,b)*dist(b,c))


def regional_plot(s,site,first):
    name,kind,u,v=site
    terrain=geo.terrain(s,max(s["extent"],abs(u-500)/500,abs(v-330)/330)+1.3)
    # Search the shoreline locally rather than dropping a landmark at random.
    for r in range(0,420,14):
        for j in range(32 if r else 1):
            angle=j*math.tau/32
            x,y=round(u+r*math.cos(angle)),round(v+r*math.sin(angle))
            if first and 0<=x<=1000 and 0<=y<=660:
                continue
            if any(math.hypot(x-q["x"],y-q["y"])<115 for q in s["places"]):
                continue
            if any(wet(terrain,x+dx,y+dy) for dx,dy in ((0,0),(18,0),(-18,0),(0,18),(0,-18))):
                continue
            return dict(x=x,y=y,name=name,kind=kind)
    return None


def district(s, rng, served, index, population):
    """Grow a few adjacent blocks, then switch to the opposite side of town."""
    places = s["places"]
    if not served:
        return None
    belt, slot = 0, index
    while slot >= 8+4*belt:
        slot -= 8+4*belt
        belt += 1
    # Each quarter has an equal share of sites. Stagger successive rings to
    # avoid rows of identical junctions. The seed fixes the city's orientation.
    width = belt+2
    quarter, step = divmod(slot, width)
    phase = (s["seed"] % 360)*math.pi/180 + .31*belt
    target = phase + ((0,2,1,3)[quarter]+(step+.5)/width)*math.pi/2
    pitch = math.pi/(2*width)
    stations = [places[i] for i in sorted(served)]
    ends = []
    degree = {}
    for line in s["lines"]:
        ids = line["stops"]
        for i in ids:
            degree[i] = degree.get(i,0)+1
        if line["mode"]=="地铁" and not line["loop"] and len(ids)<12:
            ends.extend(((ids[0],ids[1]),(ids[-1],ids[-2])))
    regional=s.get("geography")
    core=None if regional else s.setdefault("coreWater",s["water"])
    site=geo.next_region(s)
    local=regional_plot(s,site,index==0) if site else None
    best=(0,local,None) if local else None
    # Coastlines can occupy a whole sector. Prefer under-served shores and
    # scan inland as well as around the full perimeter when a sector is sea.
    fill=None
    if regional and not local:
        counts=[0]*4
        for q in places[4:]:
            counts[int(q["x"]>=500)+2*int(q["y"]>=330)]+=1
        if min(counts)<4:
            fill=counts.index(min(counts))
            target=(-3,-1,3,1)[fill]*math.pi/4
    attempts=5 if regional else 3
    for attempt in range(-1 if fill is not None else 0, 0 if local else attempts):
        radius = 1.2+.43*belt+.33*attempt
        terrain_check = (geo.terrain(s,max(s["extent"],radius+.45)) if regional
                         else dict(water=extend_rivers(core,radius+.45)))
        for j in range(96 if attempt<0 else 48):
            # Narrow band first, with wider alternatives for coasts and old saves.
            delta = (j//2+rng.random())/24 * max(.55, pitch*1.45) * (-1 if j%2 else 1)
            if regional and attempt>=3:
                delta=(j/48-.5)*math.tau
            angle = target+delta
            ux,uy = math.cos(angle),math.sin(angle)
            r = radius+rng.uniform(-.105,.105)
            if attempt<0:
                # Look for infill between already unlocked neighbourhoods
                # before crossing open sea to reach an empty quadrant.
                r=.28+.155*(j%8)
            if regional and attempt==4:
                r=rng.uniform(.7,radius)
            k = r/(abs(ux)**4+abs(uy)**4)**.25
            x,y = round(500+500*k*ux),round(330+330*k*uy)
            if attempt<0 and int(x>=500)+2*int(y>=330)!=fill:
                continue
            if index==0 and 0<=x<=1000 and 0<=y<=660:
                continue
            p = dict(x=x,y=y)
            distance = min(dist(p,q) for q in places)
            if distance<115 or any(wet(terrain_check,x+u,y+v) for u,v in ((0,0),(20,0),(-20,0),(0,20),(0,-20))):
                continue
            neighbor = min(stations,key=lambda q:dist(p,q))
            reach = dist(p,neighbor)
            score = .4*reach + 210*abs(delta)/pitch + .55*abs(distance-195)
            # Prefer through running over a cluster of spokes from the same hub.
            for a,b in ends:
                d = dist(p,places[a])
                if d>min(480,reach+140):
                    continue
                straight = alignment(places[b],places[a],p)
                bonus = 125*max(0,straight)-.36*(d-reach)-30*(degree[a]-1)
                if bonus>0:
                    score -= bonus
                    break
            if best is None or score<best[0]:
                best = score,p,neighbor
        if best:
            break
    if not best:
        return None
    _, p, anchor = best
    radius = max(abs(p["x"]-500)/500,abs(p["y"]-330)/330)
    kind = (4,5,0,7,6,3,0,8,2,10,0,9)[index%12]
    if local:
        name,kind=p["name"],p["kind"]
    else:
        if index>=6 and anchor["hub"] and rng.random()<.4:
            kind = 3
        name = place_name(s,p,kind,PREFIX[index%11*2:index%11*2+2]+TYPES[kind])
    p.update(name=name, residents=population, kind=kind, cap=platform_capacity(s), built=False, hub=False,
             jam=0, born=s["t"])
    places.append(p)
    s["population"] += population
    s["extent"] = max(s.get("extent",1), round(radius+.24,2))
    if regional:
        s.update(geo.terrain(s,s["extent"]))
    else:
        s["water"] = extend_rivers(core,s["extent"])
    return name


def settle_business(s, info, served):
    # The same additive save fields work for existing operations. No retroactive
    # subsidy or district generation when an old save is first opened.
    state = s.setdefault("growth", dict(stage=0, districts=0, last=0, promotions=[]))
    stage = state["stage"]
    promoted = False
    if stage+1 < len(STAGES):
        _, stops, delivered, _ = STAGES[stage+1]
        if len(served)>=stops and s["delivered"]>=delivered and s["happy"]>=55 and s["cash"]>=0:
            stage += 1
            state["stage"] = stage
            state["promotions"].append([s["t"], STAGES[stage][0]])
            promoted = True
    # Capital grants taper off as the town becomes self-supporting.
    grant = max(0, 300-65*stage) + min(160, (s["delivered"]-state.get("previous",0))*4)
    grant += 400*promoted
    state["previous"] = s["delivered"]
    s["cash"] += grant
    s["subsidy"] += grant
    stock = dict(fleet=1+int(promoted), cars=2+int(promoted), bridges=1, tech=1)
    for key,n in stock.items():
        s[key] += n
    state["receipt"] = dict(t=s["t"], grant=grant, stock=stock, promoted=promoted)
    s["maxLines"] += 1
    if served and not growth_status(s,info)["needs"]:
        name = district(s,random.Random(s["seed"]+s["t"]),served,state["districts"],STAGES[stage][3])
        if name:
            state["last"] = s["delivered"]
            state["districts"] += 1
            state["latest"] = len(s["places"])-1
            s["timeline"] = (s["timeline"]+[[s["t"],name]])[-20:]
            state["receipt"]["name"] = name
            s["version"] += 1
    s["rate"] = min(240, 22+2*info["size"]+3*stage)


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
        title = options.get("city","金穗港")
        require(isinstance(title,str) and (title=="金穗港" or title in CITIES), "请选择经营城市。")
        land, names = CITIES.get(title, ("pearl", []))
        n, rate, cash, task = 4, 30, 3200, "从小镇发展为国际大都市"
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
    if mode=="business":
        s.update(water=terrain(land,random.Random(17)),population=12000,startPopulation=12000,
                 extent=1, growth=dict(stage=0,districts=0,last=0,promotions=[]))
    if mode=="tutorial":
        s["maxLines"]=5
    if mode=="challenge" and level==8:
        s["fleet"]=5
    if names:
        s["geography"]=2
        s.update(geo.terrain(s))
        landmarks=geo.atlas(title,mode=="business")["main"]
    for i in range(n):
        kind = i if i < 11 else rng.choice([0, 0, 1, 2, 3, 4, 7])
        if (level==6 or title in ("广州","东京","上海")) and i==9:
            kind=1
        anchor = ANCHORS[i] if i < 11 else None
        label=None
        if names:
            label,role,x,y=landmarks[i]
            if i>=11:
                kind=role
            anchor=x,y
        add_place(s,rng,kind,anchor,label)
    share,remaining=divmod(s["population"],len(s["places"]))
    for i,p in enumerate(s["places"]):
        p["residents"]=share+int(i<remaining)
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
    if s["mode"]=="business" and len(pools)>10 and rng.random()<.82:
        # As the network grows most journeys stay within a local catchment.
        local = [i for i in pools if i!=a and dist(s["places"][a],s["places"][i])<540]
        if local:
            preferred = [i for i in local if s["places"][i]["kind"] in dst]
            b = rng.choice(preferred or local)
    if s["mode"] == "tutorial" and s["t"] == 0:
        a, b = 0, 1
    if not s.get("legacy") and s["level"] == 9 and rng.random() < .28:
        a, b = 0, 10
    if s["mode"]=="challenge" and s["level"]==10 and event=="体育赛事":
        a,b=8,rng.choice([0,1,2,3])
    dynamic = s["mode"] in life.DYNAMIC
    if dynamic:
        a,b=life.destination(s,rng,pools,a,b,period)
    # [origin/current stop, destination, size, created, queue entry, prior wait, transfers, previous line, ready, ticket]
    role=life.identify(s,a,b,s["generated"]+1,s["t"])
    spread=rng.randrange(31)
    limit=life.patience(role,spread) if dynamic else 110+spread
    ticket = dict(origin=a, number=s["generated"]+1, role=role, ride=0, patience=limit+value(s,11))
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
        growth = s["mode"] in ("endless","extreme") and count < 110 and t//60%2 == 0
        options = [e for e in EVENTS if (e not in EVENTS[:2] or 8 in kinds) and (e != EVENTS[-1] or 5 in kinds)]
        if s["mode"] == "challenge" and s["level"] <= 3:
            options = ["节假日", "人口增长"]
        k = rng.choice([0, 2, 3, 10, 1]) if growth or (count < 100 and rng.random() < .35 and s["mode"] not in ("challenge","business")) else None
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
        if not line and name in MAJOR_EVENTS and s["mode"]!="daily":
            name = "节假日"
        if name in ("体育赛事","演唱会","火车站扩建"):
            kind = 5 if name=="火车站扩建" else 8
            stop = next((i for i,p in enumerate(s["places"]) if p["kind"]==kind),stop)
        s["notice"] = dict(name=name, kind=k, stop=stop, line=line["id"] if line else 1, until=t+38)
    if s["notice"] and t >= s["nextEvent"]:
        e = s["event"] = s["notice"]
        s["notice"] = None
        if e["kind"] is not None:
            anchors=[p for p in s["places"] if p["built"]]
            anchor=rng.choice(anchors) if anchors else None
            k=3 if anchor and anchor["hub"] else e["kind"]
            if add_place(s,rng,k,(anchor["x"]+128,anchor["y"]+68) if anchor and anchor["x"]<770 and anchor["y"]<470 else None):
                e["stop"] = len(s["places"])-1
                s["timeline"].append([t,s["places"][-1]["name"]])
                s["timeline"]=s["timeline"][-20:]
            s["rate"] += 3
        if e["name"] == "人口增长":
            s["rate"] = min(320, s["rate"]+8)
        s["nextEvent"] += 135 if s["mode"] == "challenge" and s["level"] <= 3 else 60
    if t%60 == 0 and s["mode"] not in ("sandbox","business"):
        grant = 140 if s["mode"]=="extreme" else 330+min(650, s["delivered"])
        s["maxLines"] = min(40,s["maxLines"]+1)
        if s["mode"] not in life.DYNAMIC:
            for p in s["places"]:
                growth=450 if p["hub"] else 180 if p["built"] else 50
                p["residents"]=p.get("residents",9000)+growth
                s["population"]+=growth
        s["cash"] += grant
        s["subsidy"] += grant
        for key in ("bridges", "cars", "tech", "fleet"):
            s[key] += 1
        if s["mode"] in ("endless","extreme"):
            s["rate"] += 14 if s["mode"]=="extreme" else 6
    period = calendar(s)[2]
    factor = {"早高峰": 1.6, "晚高峰": 1.4, "夜间": .42}.get(period, 1)
    if s["event"] and s["event"]["name"] in EVENTS[:3]+EVENTS[-1:]:
        factor *= 2.4
    if s["level"] == 5 and period == "早高峰":
        factor *= 1.6
    if s["mode"]=="business":
        factor *= min(1.3, 1+s["population"]/1000000)
    else:
        factor *= min(2,s["population"]/(100000 if s["mode"]=="sandbox" else s["startPopulation"]))
    for _ in range(int(min(15, s["rate"]*factor/60)+rng.random())):
        demand(s, rng)
