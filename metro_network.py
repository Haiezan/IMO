"""Construction, routing and train service. Only plans, never balances, come from clients."""
from collections import Counter
from heapq import heappop, heappush
from math import ceil
import re
import metro_life as life
from metro_city import dist, wet, integer, calendar, alignment, place_name, platform_capacity
from park_rules import require
from metro_ops import MODES, mountain
from metro_research import value, seats, speed_bonus, tunnel_cost


def edge(s, a, b):
    p, q = s["places"][a], s["places"][b]
    length = dist(p, q)
    n = ceil(length/8)
    crosses = any(wet(s, p["x"]+(q["x"]-p["x"])*i/n, p["y"]+(q["y"]-p["y"])*i/n) for i in range(1, n))
    return length, crosses


def pairs(line):
    stops = line["stops"]
    return list(zip(stops, stops[1:]+(stops[:1] if line["loop"] else [])))


def service(s, line):
    ids = line["stops"]
    if line["express"]:
        ids = [a for i, a in enumerate(ids) if i%2 == 0 or i == len(ids)-1 or
               s["places"][a]["hub"] or s["places"][a]["kind"] in (5, 10)]
    return ids


def sync_hubs(s):
    """Only shared station IDs connect lines. Preserve paid platforms in older saves."""
    counts = Counter(a for line in s["lines"] for a in set(line["stops"]))
    for a,p in enumerate(s["places"]):
        shared = counts[a] >= 2
        if shared == p["hub"]:
            continue
        p["hub"] = shared
        p["cap"] += value(s,12) * (1 if shared else -1)
        if shared:
            if not p.get("paidHub"):
                p["cap"] += 16
                p["autoHub"] = True
        elif p.pop("autoHub", False):
            p["cap"] -= 16
        else:
            # An old manual upgrade already included the extra 16 places.
            p["paidHub"] = True


def available_fleet(s):
    # The spare substitutes for the disabled motor unit in its existing slot.
    # A lease lives only on the event, including across saves and rollback.
    return s["fleet"]-int(bool((s.get("event") or {}).get("relief")) and s["mode"]!="sandbox")


def respond(s,d):
    e = s["event"]
    require(e and e["name"]=="列车故障" and e["line"]==d.get("line") and
            e["until"]==d.get("until") and e["until"]>s["t"], "故障状态已变化，请查看最新调度信息。")
    find_line(s,e["line"])
    if d["action"]=="relief":
        require(not e.get("relief"),"备用列车已接班。")
        require(s["mode"]=="sandbox" or available_fleet(s)>0,"暂无空闲列车，可先从其他线路回收。")
        e["relief"] = True
    else:
        left=e["until"]-s["t"]
        require(not e.get("expedited") and left>1,"已加急或即将修复。")
        pay(s,value(s,24))
        e["expedited"]=True
        e["until"]=s["t"]+ceil(left/3)
    s["version"]+=1


def pay(s, cost, **resources):
    if s["mode"] != "sandbox":
        require(s["cash"] >= cost, "资金不足，请缩短线路或等待补贴。")
        for key, n in resources.items():
            require(s[key] >= n, "工程资源不足，请等待下一笔补贴。")
            s[key] -= n
        s["cash"] -= cost
    s["spent"] += cost


def find_line(s, key):
    line = next((l for l in s["lines"] if l["id"] == key), None)
    require(line is not None, "线路已变更，请重新选择。")
    return line


def ticket(g):
    # Pre-v2 saves grouped passengers and lacked a ticket. Preserve group counts.
    if len(g) == 9 or not isinstance(g[9], dict):
        g.insert(9, dict(origin=g[0], ride=0, patience=125, number=0))
    return g[9]


def unload(s, train, seats=0):
    """Keep seated groups aboard. Return only displaced passengers to the platform."""
    kept = []
    for g in train["riders"]:
        ticket(g)
        n = min(g[2], seats)
        if n < g[2]:
            waiting = g[:10]
            waiting[0], waiting[2], waiting[4] = train["at"], g[2]-n, s["t"]
            waiting[7], waiting[8], waiting[9] = 0, s["t"]+1, dict(g[9])
            s["wait"].append(waiting)
        if n:
            g[2] = n
            seats -= n
            kept.append(g)
    train["riders"] = kept


def evacuate(s, line):
    for train in line["trains"]:
        unload(s, train)
    line["trains"] = []


def resize_fleet(s, old, line, recall):
    # Dispatches still awaiting their first departure are recalled first unless
    # the player explicitly picked a moving train. The schedule stays in force.
    for key in ("launch", "last", "lastReverse", "reserve", "busyStart", "crowd"):
        if key in old:
            line[key] = old[key]
    trains = line["trains"] = old["trains"][:]
    if recall is not None:
        unload(s, trains.pop(recall))
    while len(trains) > line["count"]:
        unload(s, trains.pop())
    if line["cars"] < old["cars"]:
        for train in trains:
            unload(s, train, capacity(line))


def station(s, d):
    op = d.get("action")
    if op == "station":
        extent = s.get("extent",1)
        dx,dy = round(500*extent),round(330*extent)
        x = integer(d.get("x"),520-dx,480+dx)
        y = integer(d.get("y"),355-dy,305+dy)
        p = dict(x=x, y=y, cap=platform_capacity(s), kind=integer(d.get("kind",-1),-1,10) if s["mode"]=="sandbox" else -1,
                 born=s["t"], hub=False, built=True, jam=0)
        require(s["mode"]=="business" or len(s["places"])<300, "最多 300 个地点。")
        require(not wet(s,x,y) and all(dist(p,q)>=36 for q in s["places"]), "请在空旷陆地建站。")
        pay(s, value(s,22))
        p["name"] = place_name(s,p,p["kind"])
        s["places"].append(p)
        return
    a = integer(d.get("stop"), 0, len(s["places"])-1)
    p = s["places"][a]
    if op == "build":
        require(not p["built"], "车站已经建成。")
        pay(s, value(s,22))
        p["built"] = True
        return
    require(p["built"], "请先建站或接入线路。")
    if op == "hub":
        # Old clients may still submit this command after the line was built.
        require(p["hub"], "请先让两条线路共用此站。")
    elif op == "expand":
        require(p["cap"] < 120, "车站已达最大规模。")
        pay(s, value(s,10))
        p["cap"] += value(s,23)
    else:
        require(not any(a in l["stops"] for l in s["lines"]), "请先在各线路中移除此站。")
        p.update(built=False, hub=False, jam=0, cap=platform_capacity(s))
        p.pop("paidHub", None)
        p.pop("autoHub", None)


def directions(line):
    # Saves predating per-train dispatch ran all trains in stop order.
    return line.get("directions") or [1]*line["count"]


def turn_train(s, d):
    line = find_line(s, d.get("id"))
    index = integer(d.get("number"), 1, len(line["trains"])) - 1
    train = line["trains"][index]
    if line["loop"]:
        plan = directions(line).copy()
        plan[index] *= -1
        line["directions"] = plan
    else:
        require(train["to"] not in (line["stops"][0], line["stops"][-1]), "终点站会自动折返。")
        train["turn"] = not train.get("turn", False)


def access_plan(s, a):
    """Offer a draft, never spend or change the network on a growth tick."""
    places = s["places"]
    if a is None or not s["lines"] or any(a in l["stops"] for l in s["lines"]):
        return None
    p = places[a]
    served = {b for l in s["lines"] for b in service(s,l)}
    near = sorted(served,key=lambda b:(dist(p,places[b]),b))
    slope = value(s,27)
    reach = min(510,dist(p,places[near[0]])+185)
    options = []
    for l in s["lines"]:
        ids = l["stops"]
        if l["mode"]!="地铁" or l["express"] or len(ids)>=12:
            continue
        if not l["loop"]:
            for b,c,j in ((ids[0],ids[1],0),(ids[-1],ids[-2],len(ids))):
                d = dist(p,places[b])
                turn = alignment(places[c],places[b],p)
                if slope*abs(l["heights"][ids.index(b)])<=d<=reach and turn>=-.24:
                    options.append((d+145*(1-turn)+9*len(ids)-85*(len(ids)==2),l["id"],j))
        for j,(b,c) in enumerate(pairs(l),1):
            u,v = places[b],places[c]
            d,e,length = dist(p,u),dist(p,v),dist(u,v)
            if (d+e<=length*1.22 and max(d,e)<=1200 and
                    min(d-slope*abs(l["heights"][j-1]),e-slope*abs(l["heights"][j%len(ids)]))>=0):
                options.append((65+2*(d+e-length),l["id"],j))
    if options:
        _,lid,j = min(options)
        return dict(id=lid,insert=j,stop=a)
    # When no extension fits, run through a nearby interchange towards a
    # second district. Prefer an unserved chord over duplicating existing rail.
    if len(s["lines"])>=s["maxLines"]:
        return None
    spans = {tuple(sorted(k)) for l in s["lines"] for k in pairs(l)}
    paths = []
    for b in near[:8]:
        d = dist(p,places[b])
        if d>min(1200,reach+190):
            continue
        for c in near[:16]:
            if c==b:
                continue
            e = dist(places[b],places[c])
            turn = alignment(p,places[b],places[c])
            if e<=min(680,d+350) and turn>=-.36:
                parallel = tuple(sorted((b,c))) in spans
                score = d+.56*e+175*(1-turn)+240*parallel-75*places[b]["hub"]
                paths.append((score,b,c))
    if paths:
        _,b,c = min(paths)
        return dict(stops=[c,b,a])
    return None


def free_color(lines, preferred=None):
    used = {line["color"] for line in lines}
    if preferred and preferred not in used:
        return preferred
    return next(i for i in range(1,len(used)+2) if i not in used)


def line_colors(lines):
    """Keep the first owner of each legacy colour, then fill unused slots."""
    taken = {line["color"] for line in lines}
    if len(taken)==len(lines):
        return lines
    slots = (i for i in range(1,len(lines)+1) if i not in taken)
    result=[]
    seen=set()
    for line in lines:
        color=line["color"]
        result.append(dict(line,color=next(slots)) if color in seen else line)
        seen.add(color)
    return result


def build_line(s, d):
    old = find_line(s, d["id"]) if d.get("id") else None
    stops = d.get("stops")
    require(isinstance(stops, list) and 2 <= len(stops) <= 40 and
            all(type(a) is int and 0 <= a < len(s["places"]) for a in stops) and
            len(set(stops)) == len(stops), "每线选 2 至 40 个不同站点。")
    require(old or len(s["lines"]) < (40 if s["mode"]=="sandbox" else s["maxLines"]), "线路额度已用完，请等下一次补给。")
    mode = d.get("mode","地铁")
    require(isinstance(mode,str) and mode in MODES,"请选择交通方式。")
    heights = d.get("heights",[0]*len(stops))
    require(isinstance(heights,list) and len(heights)==len(stops)
            and all(type(h) is int and -2<=h<=1 for h in heights),"请核对各站高度。")
    if mode=="机场快线":
        require(any(s["places"][i]["kind"]==10 for i in stops),"机场快线必须途经机场。")
    if old and s["mode"]=="extreme":
        require(all(i in stops for i in old["stops"]),"极限模式须保留原站。")
    loop = d.get("loop") is True
    require(not loop or len(stops) >= 3, "环线至少需要三个站点。")
    line = dict(id=old["id"] if old else s["nextId"], stops=stops, loop=loop,
                express=d.get("express") is True or mode=="机场快线", gap=integer(d.get("gap", 6), 2, 16),
                count=integer(d.get("count", 1), 1, 10), cars=integer(d.get("cars", 1), 1, 5),
                speed=integer(d.get("speed", 1), 1, 3), peak=d.get("peak") is True,
                board=old["board"] if old else 0, trains=[], bridges=[], water=0)
    name = d.get("name", "")
    require(isinstance(name, str) and re.fullmatch(r"[一-鿿A-Za-z0-9 ·-]{0,12}", name), "线路名称限 12 个汉字、字母或数字。")
    others=[l for l in s["lines"] if l is not old]
    preferred=integer(d["color"],1,max(40,s["nextId"])) if "color" in d else old and old["color"]
    line.update(name=name.strip(), color=free_color(others,preferred),
                revenue=old.get("revenue",0) if old else 0, full=old.get("full",0) if old else 0)
    line.update(mode=mode,heights=heights,research=list(s["research"]),seatBonus=seats(s,line["express"]),mountains=0)
    depth=dict(zip(stops,heights))
    prev=dict(zip(old["stops"],old.get("heights",[0]*len(old["stops"])))) if old else {}
    original = {tuple(sorted(k)) for k in pairs(old)} if old and old.get("mode","地铁")==mode else set()
    cost = sum(value(s,22) for a in stops if not s["places"][a]["built"])
    bridges = 0
    for a, b in pairs(line):
        key = tuple(sorted((a, b)))
        length, water = edge(s, a, b)
        line["water"] += int(water)
        require(length<=MODES[mode][4], "区间超出服务范围，请增设中间站。")
        require(abs(depth[a]-depth[b])*value(s,27)<=length,"坡度太陡，请调整站点高度或拉长区间。")
        require(mode!="轮渡" or water, "轮渡的每个区间都须跨水。")
        hill=mountain(s,s["places"][a],s["places"][b]) and mode!="缆车"
        line["mountains"]+=int(hill)
        if key in original and all(depth[j]==prev[j] for j in key):
            if list(key) in old["bridges"]:
                line["bridges"].append(list(key))
            continue
        cost += ceil(length*value(s,26)*MODES[mode][2]/10000)
        for h in (depth[a],depth[b]):
            cost += abs(h)*value(s,16 if h>0 else 18)
        if hill:
            cost += value(s,6)
        if water and mode not in ("轮渡","缆车"):
            if d.get("bridge") is True and min(depth[a],depth[b])>=0:
                line["bridges"].append(list(key))
                bridges += 1
            else:
                cost += tunnel_cost(s)
    extra = line["count"]-(old["count"] if old else 0)
    if (s["mode"]=="challenge" and s["level"]==8 and not s.get("legacy")) or s["mode"]=="extreme":
        maximum = 5 if s["mode"]=="challenge" else sum(l["count"] for l in s["lines"])+available_fleet(s)
        require(sum(l["count"] for l in s["lines"])+extra<=maximum,"本局列车额度不足。")
    cars = (line["cars"]-1)*line["count"]-((old["cars"]-1)*old["count"] if old else 0)
    tech = line["speed"]-(old["speed"] if old else 1)
    cost += max(0, extra)*value(s,9) + max(0, cars)*value(s,20) + max(0, tech)*95
    cost += 100 if line["express"] and not (old and old["express"]) else 0
    # Fleet is a pool of prepaid vehicles. Extra trains are purchased when the pool is empty.
    cost += max(0, extra-available_fleet(s))*120
    # Timetable and dispatch changes leave trains on the same track.
    resize = old and all(old[key] == line[key] for key in
        ("mode", "stops", "heights", "loop", "express", "speed"))
    recall = d.get("recall")
    if recall is not None:
        require(resize and extra == -1 and type(recall) is int and 0 <= recall < len(old["trains"]),
                "车辆已变更，请重新选择。")
    prior = directions(old) if old else []
    plan = d.get("directions", prior)
    require(isinstance(plan, list) and len(plan)<=10 and
            all(type(sign) is int and sign in (-1,1) for sign in plan), "请选择列车方向。")
    # A drag operation sends the previous plan with a new fleet size.
    if plan == prior:
        plan = prior.copy()
        if recall is not None:
            plan.pop(recall)
        while len(plan) < line["count"]:
            plan.append(plan[0] if plan else 1)
        plan = plan[:line["count"]]
    require(len(plan)==line["count"], "方向设置与列车数不符。")
    line["directions"] = plan.copy()
    pay(s, cost, bridges=bridges, cars=cars, tech=tech, fleet=min(extra, available_fleet(s)))
    if old:
        if s["mode"]!="sandbox":
            # A retained bridge requires the same pair, mode and elevation.
            retained=sum(k in old["bridges"] and tuple(k) in original and all(depth[j]==prev[j] for j in k) for k in line["bridges"])
            s["bridges"] += len(old["bridges"])-retained
        if resize:
            resize_fleet(s, old, line, recall)
        else:
            evacuate(s, old)
        s["lines"][s["lines"].index(old)] = line
    else:
        s["nextId"] += 1
        s["lines"].append(line)
    for a in stops:
        s["places"][a]["built"] = True


def resection(s, sources, stops, loop, count):
    """Partition or concatenate paid edges. Do not accept track data from clients."""
    first = sources[0]
    height, built = {}, {}
    for l in sources:
        for a,h in zip(l["stops"],l["heights"]):
            require(height.setdefault(a,h)==h, "共用端站的高度不同，请先调整纵断面。")
        for a,b in pairs(l):
            key = tuple(sorted((a,b)))
            built[key] = list(key) in l["bridges"]
    require(len(stops)<=40 and len(set(stops))==len(stops),"合并后需为不超过 40 站的无重复线路。")
    require(first["mode"]!="机场快线" or any(s["places"][a]["kind"]==10 for a in stops),"两段机场快线都须经过机场。")
    l = {k:first[k] for k in ("id","name","color","mode","speed","gap","cars","peak","express")}
    l.update(stops=stops, heights=[height[i] for i in stops], loop=loop, count=count,
             trains=[], bridges=[], water=0, mountains=0, research=list(s["research"]), seatBonus=seats(s,l["express"]),
             directions=[1 if i%2==0 else -1 for i in range(count)])
    for k in ("board","full","revenue"):
        l[k] = sum(r.get(k,0) for r in sources)
    for a,b in pairs(l):
        key = tuple(sorted((a,b)))
        require(key in built,"请先补建缺失区间。")
        if built[key]:
            l["bridges"].append(list(key))
        l["water"] += int(edge(s,a,b)[1])
        l["mountains"] += int(l["mode"]!="缆车" and mountain(s,s["places"][a],s["places"][b]))
    return l


def reshape(s,d):
    require(s["mode"]!="extreme","极限模式不能重组线路。")
    first = find_line(s,integer(d.get("id"),1,s["nextId"]-1))
    ids = first["stops"]
    if d["action"]=="merge":
        other = find_line(s,integer(d.get("other"),1,s["nextId"]-1))
        require(first is not other and not first["loop"] and not other["loop"],"请选择两条往返线。")
        require(first["mode"]==other["mode"] and first["express"]==other["express"],"请统一交通方式与快慢车类型。")
        tail = other["stops"]
        common = set(ids)&set(tail)
        require(common and common<={ids[0],ids[-1]} and common<={tail[0],tail[-1]},"仅可在共用端站合并，不可重复经过中途站。")
        ring = len(common)==2
        require(not ring or len(ids)+len(tail)>4,"不能合并两条完全相同的区间。")
        # Preserve the primary line's station order, also when prepending.
        if ids[-1] in common:
            span = tail if ids[-1]==tail[0] else tail[::-1]
            stops = ids+(span[1:-1] if ring else span[1:])
        else:
            span = tail if ids[0]==tail[-1] else tail[::-1]
            stops = span[:-1]+ids
        both = [first,other]
        total = sum(l["count"] for l in both)
        count = min(10,total)
        line = resection(s,both,stops,ring,count)
        cars = sum(l["count"]*(l["cars"]-1) for l in both)
        line.update(cars=min(5,1+cars//count),speed=max(l["speed"] for l in both))
        if s["mode"]!="sandbox":
            s["fleet"] += total-count
            s["cars"] += cars-count*(line["cars"]-1)
            s["tech"] += min(l["speed"] for l in both)-1
        for event in (s["notice"],s["event"]):
            if event and event.get("line")==other["id"]:
                event["line"] = first["id"]
        for old in both:
            evacuate(s,old)
        s["lines"][s["lines"].index(first)] = line
        s["lines"].remove(other)
    else:
        require(len(s["lines"])<(40 if s["mode"]=="sandbox" else s["maxLines"]),"线路额度不足。")
        cut = integer(d.get("stop"),0,len(s["places"])-1)
        require(cut in ids,"请选择本线车站。")
        i = ids.index(cut)
        if first["loop"]:
            second = integer(d.get("second"),0,len(s["places"])-1)
            require(second in ids and second!=cut,"请在环线上选择两个不同的换乘站。")
            j = ids.index(second)
            i,j = sorted((i,j))
            left,right = ids[i:j+1],ids[j:]+ids[:i+1]
        else:
            require(0<i<len(ids)-1,"请从中间站拆分。")
            left,right = ids[:i+1],ids[i:]
        extra = int(first["count"]==1)
        if s["mode"]=="challenge" and s["level"]==8 and not s.get("legacy"):
            require(sum(l["count"] for l in s["lines"])+extra<=5,"本局列车额度不足。")
        total = first["count"]+extra
        n = max(1,min(total-1,int(total*(len(left)-1)/(len(left)+len(right)-2)+.5)))
        line = resection(s,[first],left,False,n)
        new = resection(s,[first],right,False,total-n)
        new.update(id=s["nextId"],color=free_color(s["lines"]),name="",speed=1,board=0,full=0,revenue=0)
        cars = extra*(first["cars"]-1)
        cost = 100*first["express"]
        cost += extra*(value(s,9)+120*(available_fleet(s)==0))+value(s,20)*cars
        pay(s,cost,cars=cars,fleet=min(extra,available_fleet(s)))
        evacuate(s,first)
        s["lines"][s["lines"].index(first)] = line
        s["lines"].append(new)
        s["nextId"] += 1


def edit(s, d):
    s["lines"]=line_colors(s["lines"])
    s["version"] = s.get("version", 0)+1
    action = d.get("action")
    if action == "line":
        build_line(s, d)
    elif action in ("merge","split"):
        reshape(s,d)
    elif action == "turn":
        turn_train(s,d)
    elif action == "remove":
        line = find_line(s, d.get("id"))
        evacuate(s, line)
        s["lines"].remove(line)
        for key in ("event","notice"):
            e=s[key]
            if e and e["line"]==line["id"] and e["name"] in ("列车故障","暴雨限速","临时停运","线路维修"):
                if key=="notice":
                    s["nextEvent"]+=60
                s[key]=None
        if s["mode"]!="sandbox":
            s["fleet"] += line["count"]
            s["cars"] += (line["cars"]-1)*line["count"]
            s["tech"] += line["speed"]-1
            s["bridges"] += len(line["bridges"])
    elif action in ("station", "build", "hub", "expand", "demolish"):
        station(s, d)
    else:
        require(False, "未知建设指令。")
    if action in ("line", "remove", "merge", "split") and s["mode"]!="sandbox":
        require(len(s["lines"])<=s["maxLines"],"线路额度不足。")
    if action in ("line", "remove", "merge", "split"):
        sync_hubs(s)
        ids = {l["id"] for l in s["lines"]}
        for g in s["wait"]:
            if g[7] not in ids or not any(l["id"]==g[7] and g[0] in service(s,l) for l in s["lines"]):
                g[7] = 0


def running(s, line):
    e = s["event"] or {}
    limited = e.get("line") == line["id"] and e["name"] in ("暴雨限速", "线路维修")
    rush = 14 in s["research"] and calendar(s)[2] in ("早高峰","晚高峰")
    speed = 49+15*line["speed"]+23*line["express"]+MODES[line.get("mode","地铁")][1]
    speed += speed_bonus(s,rush) + (0 if line["loop"] else value(s,15))
    return speed*(value(s,25)/100 if limited else 1)


def interval(s, line):
    if 13 in s["research"] and line.get("busyStart"):
        return 2
    rush = (line["peak"] or 14 in s["research"]) and calendar(s)[2] in ("早高峰", "晚高峰")
    percent = min(50 if rush else 100, value(s,4))
    return max(2, line["gap"]*percent//100)


def capacity(line):
    bonus = line.get("seatBonus", 3*(0 in line.get("research",())))
    return (MODES[line.get("mode","地铁")][0]-2*line["express"]+bonus)*line["cars"]+line.get("reserve",0)


def closed(s, a):
    e = s["event"] or {}
    return e.get("name") == "车站关闭" and e["stop"] == a


class Routes:
    """Cache shortest paths by boarding state. Nodes retain the arrival line."""
    def __init__(self, s):
        self.s, self.graph, self.cache = s, {}, {}
        self.version = s.get("version",0)
        self.near = {}
        self.plans, self.costs = {}, {}
        self.lines = {line["id"]:line for line in s["lines"]}
        self.signs = {}
        event = s["event"] or {}
        self.broken = event.get("line") if event.get("name")=="列车故障" and not event.get("relief") else None
        self.headway, self.cycles = {}, {}
        for line in s["lines"]:
            lid = line["id"]
            if suspended(s,line):
                continue
            stops = service(s, line)
            plan = directions(line)
            self.cycles[lid] = {sign:ServiceCycle(s,line,stops,sign)
                                for sign in ((1,-1) if line["loop"] else (1,))}
            forward = self.cycles[lid][1]
            sections = [(a,b,forward.travel[a,1]) for a,b in pairs(line)]
            cycle = forward.length
            # An anticlockwise train does not reduce the clockwise wait.
            for sign in (1,-1):
                count = plan.count(sign) if line["loop"] else line["count"]
                if lid==self.broken and (not line["loop"] or sign==plan[0]):
                    count -= 1
                if not count:
                    continue
                wait = max(interval(s,line), cycle/count)/2 + line.get("crowd",0)*7
                for a,b,travel in sections:
                    start,end = (a,b) if sign==1 else (b,a)
                    self.graph.setdefault(start, []).append((end,lid,travel))
                    self.headway[start,lid,end] = wait
                    self.signs[start,lid,end] = sign
        self.served = {l["id"]: set(service(s, l)) for l in s["lines"] if not suspended(s,l)}
        self.boardable = set().union(*self.served.values())

    def nearby(self, a):
        if a not in self.near:
            p = self.s["places"][a]
            self.near[a] = [(i, dist(p, self.s["places"][i])/15) for i in self.boardable
                            if not closed(self.s, i) and dist(p, self.s["places"][i]) <= 96
                            and (i == a or not edge(self.s, a, i)[1])]
        return self.near[a]

    def search(self, start, previous, style="normal", fixed=False, first=None):
        key = (start, previous, style, fixed, first)
        if key in self.cache:
            return self.cache[key]
        queue, best, paths = [], {}, {}
        walking = 2.5 if style=="accessible" else 1
        for i, walk in ([(start, 0)] if previous or fixed or first else self.nearby(start)):
            heappush(queue, (walk*walking, i, previous, ()))
        while queue:
            cost, i, lid, path = heappop(queue)
            if (i, lid) in best:
                continue
            best[i, lid] = cost
            can_stop = i in self.served.get(lid, ()) and not closed(self.s, i)
            if path and can_stop and i not in paths:
                paths[i] = (cost, path)
            for j, nxt, travel in self.graph.get(i, []):
                if first and ((not path and (nxt,j)!=first) or j==start):
                    continue
                change = lid != nxt
                if change and lid and (not can_stop or not self.s["places"][i]["hub"]):
                    continue
                if (change or not path) and (i not in self.served[nxt] or closed(self.s, i)):
                    continue
                wait = (self.headway[i,nxt,j]+((1 if 2 in self.s["research"] else 3) if lid else 0)) if change or not path else 0
                if change and lid:
                    wait += 14 if style=="accessible" else 7 if style=="direct" else 0
                if first and not path:
                    wait = 0  # This specific train is about to leave.
                if style=="fast":
                    wait *= 1.35
                heappush(queue, (cost+travel+wait+int(can_stop), j, nxt, path+((i, nxt, j),)))
        self.cache[key] = paths
        return paths

    def plan(self, a, b, previous=0, style="normal", fixed=False, first=None):
        key = (a,b,previous,style,fixed,first)
        if key not in self.plans:
            self.plans[key] = self._plan(key)
        return self.plans[key]

    def _plan(self,key):
        a,b,previous,style,fixed,first = key
        paths = self.search(a,previous,style,fixed,first)
        walking = 2.5 if style=="accessible" else 1
        choices = [(paths[j][0]+walk*walking, paths[j][1]) for j, walk in self.nearby(b) if j in paths]
        if not choices:
            return None
        self.costs[key], path = min(choices)
        at, lid, nxt = path[0]
        dest = next((i for i, l, _ in path if l != lid), path[-1][2])
        return at, lid, nxt, dest, dest in dict(self.nearby(b))

    def toward(self,plan):
        """The next advertised stop can be beyond an express or closed platform."""
        a,lid,nxt = plan[:3]
        stops = self.lines[lid]["stops"]
        sign = self.signs[a,lid,nxt]
        index = stops.index(a)
        for step in range(1,len(stops)):
            stop = stops[(index+sign*step)%len(stops)]
            if stop in self.served[lid] and not closed(self.s,stop):
                return stop
        return nxt

    def estimate(self,plan,ready=0):
        """Seconds to the first departure this group could catch on the chosen track."""
        a,lid,nxt = plan[:3]
        line = self.lines[lid]
        sign = self.signs[a,lid,nxt]
        cycle = self.cycles[lid][sign if line["loop"] else 1]
        departures = []
        for i,tr in enumerate(line["trains"]):
            if i==0 and lid==self.broken:
                continue
            direction = tr["direction"]
            if not tr["left"]:
                if line["loop"]:
                    direction = directions(line)[i]
                elif tr.get("turn") and tr["at"] not in (line["stops"][0],line["stops"][-1]):
                    direction *= -1
            if line["loop"] and direction!=sign:
                continue
            delta = (cycle.departure[a,sign]-cycle.position(tr,direction)) % cycle.length
            departures.append(delta or cycle.length)
        # A pending first launch starts at its selected terminal, not half a cycle away.
        index = len(line["trains"])
        if index<line["count"] and not (index==0 and lid==self.broken):
            start_sign = directions(line)[index]
            if not line["loop"] or (index==0 and start_sign==sign):
                origin = line["stops"][0 if line["loop"] or start_sign==1 else -1]
                launch = max(1,line["launch"]+interval(self.s,line)-self.s["t"]) if index else 1
                departures.append(launch+(cycle.departure[a,sign]-cycle.departure[origin,start_sign])%cycle.length)
        if not departures:
            return max(ready,ceil(self.headway[a,lid,nxt]))
        return min(ceil(t) + max(0,ceil((ready-ceil(t))/cycle.length))*cycle.length for t in departures)

    def preferred(self, g):
        style = life.preference(life.profile(self.s,g)) if self.s["mode"] in life.DYNAMIC else "normal"
        fixed = bool(len(g)>9 and g[9].get("walked"))
        key = (g[0],g[1],g[7],style,fixed,None)
        plan = self.plan(*key)
        if fixed and not plan:  # A closure or edit can invalidate the walking destination.
            key = (*key[:4],False,None)
            plan = self.plan(*key)
        return plan,key

    def alternative(self, g, key, plan, lid, nxt):
        # Never send someone back along a shuttle, or back to the last boarding stop.
        if (lid==plan[1] and not self.lines[lid]["loop"]) or (g[7] and lid==g[7]):
            return
        other = (*key[:4],True,(lid,nxt))
        route = self.plan(*other)
        previous = g[9].get("path") if g[7] and len(g)>9 else None
        if not route or (previous and previous[0] in (nxt,route[3])):
            return
        # Compare complete itineraries, retaining the rider's transfer and walk costs.
        weight = 1.35 if key[3]=="fast" else 1
        remaining = self.costs[key] + weight*(self.estimate(plan)-self.headway[plan[:3]])
        if self.costs[other] <= remaining:
            return route


def reconsider(s,g):
    return s["t"]-g[4]>=18 or (len(g)>9 and bool(g[9].get("missed")))


def advance_walks(s,routes):
    for g in s["wait"]:
        walk = life.walking(g)
        if walk:
            target,_,end = walk
            if s["t"]<end:
                continue
            g[0],g[4],g[8] = target,end,end
            del g[9]["walk"]
            g[9]["walked"] = True
        if g[7] or g[8]>s["t"]:
            continue
        near = routes.nearby(g[0])
        if not near or len(near)==1 and near[0][0]==g[0]:
            continue
        plan,_ = routes.preferred(g)
        if plan and plan[0]!=g[0]:
            seconds = ceil(dict(near)[plan[0]])
            data = ticket(g)
            data.pop("missed",None)
            data["walk"] = [plan[0],s["t"],s["t"]+max(1,seconds)]
            g[5] += max(0,s["t"]-g[4])


def duration(s, line, a, b):
    return max(2, ceil(dist(s["places"][a], s["places"][b])/running(s, line))+1)


def arrive(s, line, tr, speakers=None, number=None):
    a = tr["at"]
    keep = []
    feedback = None
    for g in tr["riders"]:
        ticket(g)
        if g[10] != a or closed(s, a):
            keep.append(g)
        elif g[11]:
            n = g[2]
            life.exchange(s,a,n)
            scene = "arrival"
            # No published timetable. Only compare a single direct hop with
            # its normal running time. Elapsed time includes any suspension.
            path = g[9].get("path")
            if (path and path[:3] == [g[0], line["id"], a] and not g[6]
                    and g[5] <= 8 and a == g[1] and not s["event"]
                    and s["t"]-g[3]-g[5] == g[9]["ride"] == tr["total"] == duration(s,line,g[0],a)):
                scene = "onTime"
            if scene=="onTime" or not feedback:
                feedback=scene
            if speakers is not None:
                role=life.profile(s,g)
                speakers.add((scene,role,line["id"],number,a))
                if a==g[1]:
                    kind=s["places"][a]["kind"]
                    if role in life.STUDENTS:
                        cue=life.school_voice(s,g,role,arrival=True)
                        if cue:
                            speakers.add((cue,role,line["id"],number,a))
                    if role=="elder" and kind==6:
                        speakers.add(("clinicEnd",role,line["id"],number,a))
            s["delivered"] += n
            s["waitTime"] += n*g[5]
            s["travel"] += n*(s["t"]-g[3]+round(dist(s["places"][a], s["places"][g[1]])/15))
            s["transfers"] += n*g[6]
            s["school"] += n*(s["places"][g[1]]["kind"] == 2)
            s["airport"] += n*(line["express"] and s["places"][g[1]]["kind"] == 10)
            origin = s["places"][g[9]["origin"]]["kind"]
            s["peaks"] += n*(calendar(s)[2]=="早高峰")
            s["fans"] += n*(origin==8 and s["t"]>=60 and g[3]>=60)
            s["pupils"] += n*(origin==0 and s["places"][g[1]]["kind"]==2)
            s["ride"] = s.get("ride",0)+n*g[9]["ride"]
            line["revenue"] = line.get("revenue",0)+n*6
            s["income"] += n*6
            s["cash"] += n*6
        else:
            life.exchange(s,a,g[2])
            previous = line["id"] if s["places"][a]["hub"] else 0
            g[0], g[4], g[7], g[8] = a, s["t"], previous, s["t"]+(1 if 2 in s["research"] else 3)
            s["wait"].append(g[:10])
    tr["riders"] = keep
    return feedback


def board(s, line, tr, routes, queues, speakers=None, number=None):
    quick_change = False
    room = capacity(line)-sum(g[2] for g in tr["riders"])
    # Index platform groups once per departure wave. Newly transferred
    # riders cannot be ready until the next tick.
    if not queues:
        queues.update({a:[] for a in routes.boardable})
        for g in s["wait"]:
            if g[8]<=s["t"] and g[0] in queues and not life.walking(g):
                queues[g[0]].append(g)
        if 12 in s["research"]:
            # Stable priority within the departure wave, preserving FIFO in each lane.
            for a, groups in queues.items():
                if s["places"][a]["hub"]:
                    groups.sort(key=lambda g: not g[7])
    for g in queues.get(tr["at"],()):
        if not g[2]:
            continue
        plan,key = routes.preferred(g)
        if not plan or plan[0]!=tr["at"]:
            continue
        changed = plan[1:3] != (line["id"],tr["to"])
        if changed:
            if room<=0 or not reconsider(s,g):
                continue
            plan = routes.alternative(g,key,plan,line["id"],tr["to"])
            if not plan:
                continue
        data = ticket(g)
        if room<g[2] and not changed:
            data["missed"] = list(plan[:3])
        if room<=0:
            continue
        n = min(room, g[2])
        if "role" not in g[9]:
            role=life.profile(s,g)
            g[9]["role"]="student" if role in life.STUDENTS else role
        rider = g[:9]+[dict(g[9], path=list(plan))]+list(plan[3:])
        for field in ("walked","missed","rerouted"):
            rider[9].pop(field,None)
        if changed:
            rider[9]["rerouted"] = True
            s["rerouted"] = s.get("rerouted",0)+n
        rider[2] = n
        rider[5] += max(0,s["t"]-g[4])
        change=bool(g[7]) and g[7]!=line["id"]
        life.exchange(s,tr["at"],n,change)
        if change:
            rider[6] += 1
            if s["t"]-g[4] <= 6 and s["places"][tr["at"]]["hub"]:
                quick_change = True
                if speakers is not None:
                    speakers.add(("transfer",life.profile(s,g),line["id"],number,tr["at"]))
        tr["riders"].append(rider)
        line["board"] += n
        room -= n
        g[2] -= n
    line["full"] = line.get("full",0)+1 if not room else 0
    return quick_change


def suspended(s,line):
    event=s["event"] or {}
    return event.get("name")=="临时停运" and event["line"]==line["id"]


class ServiceCycle:
    """Position in travel seconds, measured around a loop or a full shuttle trip."""

    def __init__(self, s, line, served, sign):
        stops = line["stops"]
        if line["loop"]:
            order = stops if sign == 1 else stops[:1] + stops[:0:-1]
        else:
            order = stops + stops[-2:0:-1]
        self.departure, self.travel, self.dwell = {}, {}, {}
        self.loop = line["loop"]
        self.platforms, self.boarding = [], {}
        clock = 0
        for i, a in enumerate(order):
            b = order[(i+1) % len(order)]
            direction = sign if line["loop"] else (1 if i < len(stops)-1 else -1)
            leg = (a, direction)
            self.departure[leg] = clock
            self.travel[leg] = duration(s, line, a, b)
            if not self.loop and a in (stops[0],stops[-1]):
                self.boarding[a] = min(5,self.travel[leg])
            if a in served and not closed(s,a):
                self.platforms.append(leg)
            self.dwell[b] = int(b in served and not closed(s,b) and not
                                (not line["loop"] and 15 in s["research"] and b in (stops[0],stops[-1])))
            clock += self.travel[leg] + self.dwell[b]
        self.length = clock

    def position(self, tr, sign):
        leg = (tr["at"], sign)
        if leg not in self.departure:  # An arriving shuttle at a terminus.
            leg = (tr["at"], -sign)
        start = self.departure[leg]
        if not tr["left"]:
            return (start-self.dwell[tr["at"]]) % self.length
        # The speed limit may have changed since the train entered this span.
        return start + self.travel[leg]*(1-tr["left"]/tr["total"])

    def entry(self, group, preferred):
        if not self.platforms:
            return None
        if not group and preferred in self.platforms:
            return preferred[0]
        def clearance(leg):
            at = (self.departure[leg]-self.dwell[leg[0]]) % self.length
            return min((min(abs(at-p), self.length-abs(at-p)) for p,_ in group), default=self.length)
        # Insert additional loop trains at a station in a free gap. A shuttle
        # must still depart from the terminus selected by the player.
        choices = self.platforms if preferred is None else [preferred]
        best = max(choices, key=clearance)
        if len(group)>=self.length:
            return None
        # A dense line may have no four-second gap. Reserve one step for
        # insertion and let the following train wait until its guard is clear.
        minimum = 1 if self.length < 4*(len(group)+1) else 2
        return best[0] if clearance(best)+1e-6 >= minimum else None

    def holds(self, group, trains, broken, interval):
        if len(group)<2:
            return set()
        ordered = sorted(group)
        gaps = [ordered[(i+1)%len(group)][0]-p for i,(p,_) in enumerate(ordered)]
        gaps[-1] += self.length
        target = self.length/len(group)
        guard = min(2, max(1,int(target)))
        held = set()
        for j,(_,i) in enumerate(ordered):
            front, back = gaps[j], gaps[j-1]
            # Regulate at platforms, not by repeatedly braking in open track.
            # A shuttle serves a directional rush from its chosen terminal.
            # Spacing it across an entire round trip would starve that platform.
            if self.loop:
                regulate = front < int(target)-.01 or back > ceil(target)+.01
            else:
                # Allow a short boarding window at a busy terminus, even
                # when peak dispatch halves the scheduled interval.
                boarding = self.boarding.get(trains[i]["at"],0)
                regulate = front < min(max(interval,boarding),int(target))-.01
            if i==broken or front < guard-1e-6 or (
                    not trains[i]["left"] and regulate and back > front+.99):
                held.add(i)
        # A stopped leader protects the section behind it. Work backward
        # through the queue, including across the circular origin.
        for j in range(2*len(ordered)-1,-1,-1):
            k=j%len(ordered)
            if gaps[k]<=guard+.001 and ordered[(k+1)%len(ordered)][1] in held:
                held.add(ordered[k][1])
        if len(held)==len(group) and broken not in held:
            held.remove(ordered[gaps.index(max(gaps))][1])
        return held


def dispatch(s, line, routes):
    trains, stops = line["trains"], line["stops"]
    plan = directions(line)
    e = s["event"] or {}
    broken = 0 if e.get("name")=="列车故障" and e["line"]==line["id"] and not e.get("relief") else None
    groups = {1:[], -1:[]}
    cycles = routes.cycles[line["id"]]
    for i,tr in enumerate(trains):
        sign = tr["direction"]
        if not tr["left"]:
            if line["loop"]:
                sign = plan[i]
            elif tr.get("turn") and tr["at"] not in (stops[0],stops[-1]):
                sign *= -1
        key = sign if line["loop"] else 1
        groups[key].append((cycles[key].position(tr,sign),i))
    if len(trains)<line["count"] and (not trains or s["t"]-line["launch"]>=interval(s,line)):
        sign = plan[len(trains)]
        key = sign if line["loop"] else 1
        cycle = cycles[key]
        origin = stops[0] if line["loop"] or sign==1 else stops[-1]
        preferred = None if line["loop"] and groups[key] else (origin,sign)
        start = cycle.entry(groups[key],preferred)
        if start is not None:
            tr = dict(at=start,to=start,direction=sign,left=0,total=1,riders=[])
            groups[key].append((cycle.position(tr,sign),len(trains)))
            trains.append(tr)
            line["launch"] = s["t"]
    held = {broken} if broken is not None else set()
    for key,group in groups.items():
        if group:
            held.update(cycles[key].holds(group,trains,broken,interval(s,line)))
    return held


def move(s, routes, journeys=None, speakers=None):
    advance_walks(s,routes)
    queues = {}
    for line in s["lines"]:
        if suspended(s,line):
            continue
        trains, stops = line["trains"], line["stops"]
        if 19 in s["research"]:
            if line.get("crowd",0)>.7:
                line["reserve"]=value(s,19)
            elif not any(sum(g[2] for g in tr["riders"])>capacity(line)-line.get("reserve",0) for tr in trains):
                line["reserve"]=0
        held = dispatch(s,line,routes)
        for i, tr in enumerate(trains):
            for g in tr["riders"]:
                ticket(g)["ride"] += 1
            if i in held:
                continue
            if tr["left"]:
                tr["left"] -= 1
                if tr["left"]:
                    continue
                tr["at"] = tr["to"]
                if closed(s,tr["at"]):
                    # The client may receive several simulation steps together.
                    s["event"]["passed"]=s["t"]
                # Honour onboard tickets even if an express lost a transfer stop en route.
                if (tr["at"] in routes.served[line["id"]] or any(g[10]==tr["at"] for g in tr["riders"])) and not closed(s, tr["at"]):
                    feedback = arrive(s, line, tr, speakers, i+1)
                    if feedback and journeys is not None:
                        journeys.add((feedback,line["id"],i+1,tr["at"]))
                    if line["loop"] or 15 not in s["research"] or tr["at"] not in (stops[0],stops[-1]):
                        continue
            idx = stops.index(tr["at"])
            # Never reverse mid-section. The train completes its current leg
            # and exchanges passengers before changing tracks.
            if not line["loop"] and idx in (0, len(stops)-1):
                tr["direction"] = 1 if idx == 0 else -1
                tr.pop("turn", None)
            elif tr["at"] in routes.served[line["id"]] and not closed(s,tr["at"]):
                if line["loop"]:
                    tr["direction"] = directions(line)[i]
                elif tr.pop("turn", False):
                    tr["direction"] *= -1
            dest = stops[(idx+tr["direction"])%len(stops)]
            tr["to"] = dest
            if tr["at"] in routes.served[line["id"]] and not closed(s, tr["at"]):
                changed = board(s, line, tr, routes, queues, speakers, i+1)
                if changed and journeys is not None:
                    journeys.add(("transfer",line["id"],i+1,tr["at"]))
            tr["total"] = tr["left"] = duration(s, line, tr["at"], tr["to"])
        s["loads"] += sum(g[2] for tr in trains for g in tr["riders"])
        s["seats"] += len(trains)*capacity(line)
    if queues:
        s["wait"] = [g for g in s["wait"] if g[2]]
