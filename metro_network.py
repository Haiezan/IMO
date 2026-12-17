"""Construction, routing and train service. Only plans, never balances, come from clients."""
from heapq import heappop, heappush
from math import ceil
from metro_city import dist, wet, integer, calendar
from park_rules import require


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


def evacuate(s, line):
    for train in line["trains"]:
        for g in train["riders"]:
            g[0], g[4], g[7], g[8] = train["at"], s["t"], 0, s["t"]+1
            s["wait"].append(g[:9])
    line["trains"] = []


def station(s, d):
    op = d.get("action")
    if op == "station":
        x, y = integer(d.get("x"), 20, 980), integer(d.get("y"), 25, 635)
        p = dict(x=x, y=y, cap=24, kind=-1, name="新站"+str(len(s["places"])+1),
                 born=s["t"], hub=False, built=True, jam=0)
        require(len(s["places"]) < 150 and not wet(s, x, y) and all(dist(p, q) >= 36 for q in s["places"]),
                "请在空旷陆地建站，最多 150 个地点。")
        pay(s, 60)
        s["places"].append(p)
        return
    a = integer(d.get("stop"), 0, len(s["places"])-1)
    p = s["places"][a]
    if op == "build":
        require(not p["built"], "车站已经建成。")
        pay(s, 60)
        p["built"] = True
        return
    require(p["built"], "请先建站或接入线路。")
    if op == "hub":
        require(not p["hub"] and sum(a in l["stops"] for l in s["lines"]) >= 2, "请先让两条线路共用此站。")
        pay(s, 135)
        p["hub"] = True
        p["cap"] += 16
        for line in s["lines"]:
            if line["express"] and a in line["stops"]:
                evacuate(s, line)
    elif op == "expand":
        require(p["cap"] < 120, "车站已达最大规模。")
        pay(s, 90)
        p["cap"] += 16
    else:
        require(not any(a in l["stops"] for l in s["lines"]), "请先在各线路中移除此站。")
        p.update(built=False, hub=False, jam=0, cap=24)


def build_line(s, d):
    old = find_line(s, d["id"]) if d.get("id") else None
    stops = d.get("stops")
    require(isinstance(stops, list) and 2 <= len(stops) <= 40 and
            all(type(a) is int and 0 <= a < len(s["places"]) for a in stops) and
            len(set(stops)) == len(stops), "每线选 2 至 40 个不同站点。")
    require(old or len(s["lines"]) < 18, "最多运营 18 条线路。")
    loop = d.get("loop") is True
    require(not loop or len(stops) >= 3, "环线至少需要三个站点。")
    line = dict(id=old["id"] if old else s["nextId"], stops=stops, loop=loop,
                express=d.get("express") is True, gap=integer(d.get("gap", 6), 2, 16),
                count=integer(d.get("count", 1), 1, 10), cars=integer(d.get("cars", 1), 1, 5),
                speed=integer(d.get("speed", 1), 1, 3), peak=d.get("peak") is True,
                board=old["board"] if old else 0, trains=[], bridges=[], water=0)
    original = {tuple(sorted(k)) for k in pairs(old)} if old else set()
    cost = sum(60 for a in stops if not s["places"][a]["built"])
    bridges = 0
    for a, b in pairs(line):
        key = tuple(sorted((a, b)))
        length, water = edge(s, a, b)
        line["water"] += int(water)
        if key in original:
            if list(key) in old["bridges"]:
                line["bridges"].append(list(key))
            continue
        cost += ceil(length*.65)
        if water:
            if d.get("bridge") is True:
                line["bridges"].append(list(key))
                bridges += 1
            else:
                cost += 175
    extra = line["count"]-(old["count"] if old else 0)
    cars = (line["cars"]-1)*line["count"]-((old["cars"]-1)*old["count"] if old else 0)
    tech = line["speed"]-(old["speed"] if old else 1)
    cost += max(0, extra)*115 + max(0, cars)*35 + max(0, tech)*95
    cost += 100 if line["express"] and not (old and old["express"]) else 0
    # Fleet is a pool of prepaid vehicles. Extra trains are purchased when the pool is empty.
    cost += max(0, extra-s["fleet"])*120
    pay(s, cost, bridges=bridges, cars=cars, tech=tech, fleet=min(extra, s["fleet"]))
    if old:
        s["bridges"] += len(old["bridges"])-sum(k in old["bridges"] for k in line["bridges"])
        evacuate(s, old)
        s["lines"][s["lines"].index(old)] = line
    else:
        s["nextId"] += 1
        s["lines"].append(line)
    for a in stops:
        s["places"][a]["built"] = True


def edit(s, d):
    action = d.get("action")
    if action == "line":
        build_line(s, d)
    elif action == "remove":
        line = find_line(s, d.get("id"))
        evacuate(s, line)
        s["lines"].remove(line)
        s["fleet"] += line["count"]
        s["cars"] += (line["cars"]-1)*line["count"]
        s["tech"] += line["speed"]-1
        s["bridges"] += len(line["bridges"])
    elif action in ("station", "build", "hub", "expand", "demolish"):
        station(s, d)
    else:
        require(False, "未知建设指令。")
    if action in ("line", "remove"):
        ids = {l["id"] for l in s["lines"]}
        for g in s["wait"]:
            if g[7] not in ids:
                g[7] = 0


def running(s, line):
    e = s["event"] or {}
    limited = e.get("line") == line["id"] and e["name"] in ("暴雨限速", "线路维修")
    return (49+15*line["speed"]+23*line["express"])*(.53 if limited else 1)


def interval(s, line):
    rush = line["peak"] and calendar(s)[2] in ("早高峰", "晚高峰")
    return max(2, line["gap"]//2 if rush else line["gap"])


def capacity(line):
    return (6 if line["express"] else 8)*line["cars"]


def closed(s, a):
    e = s["event"] or {}
    return e.get("name") == "车站关闭" and e["stop"] == a


class Routes:
    """Cache shortest paths by boarding state. Nodes retain the arrival line."""
    def __init__(self, s):
        self.s, self.graph, self.cache = s, {}, {}
        self.near = {}
        self.headway = {}
        for line in s["lines"]:
            lid = line["id"]
            stops = service(s, line)
            elapsed = 0
            crowd = sum(sum(g[2] for g in tr["riders"]) for tr in line["trains"])/(line["count"]*capacity(line))
            for a, b in pairs(line):
                elapsed += duration(s, line, a, b)
                if a in stops:
                    elapsed += 1
                self.graph.setdefault(a, []).append((b, lid, duration(s, line, a, b)))
                if not line["loop"]:
                    self.graph.setdefault(b, []).append((a, lid, duration(s, line, a, b)))
            self.headway[lid] = max(interval(s, line), elapsed*(1 if line["loop"] else 2)/line["count"])/2+crowd*7
        self.served = {l["id"]: set(service(s, l)) for l in s["lines"]}
        self.boardable = set().union(*self.served.values())

    def nearby(self, a):
        if a not in self.near:
            p = self.s["places"][a]
            self.near[a] = [(i, dist(p, self.s["places"][i])/15) for i in self.boardable
                            if not closed(self.s, i) and dist(p, self.s["places"][i]) <= 96
                            and (i == a or not edge(self.s, a, i)[1])]
        return self.near[a]

    def search(self, start, previous):
        key = (start, previous)
        if key in self.cache:
            return self.cache[key]
        queue, best, paths = [], {}, {}
        for i, walk in ([(start, 0)] if previous else self.nearby(start)):
            heappush(queue, (walk, i, previous, ()))
        while queue:
            cost, i, lid, path = heappop(queue)
            if (i, lid) in best:
                continue
            best[i, lid] = cost
            can_stop = i in self.served.get(lid, ()) and not closed(self.s, i)
            if path and can_stop and i not in paths:
                paths[i] = (cost, path)
            for j, nxt, travel in self.graph.get(i, []):
                change = lid != nxt
                if change and lid and (not can_stop or not self.s["places"][i]["hub"]):
                    continue
                if (change or not path) and (i not in self.served[nxt] or closed(self.s, i)):
                    continue
                wait = (self.headway[nxt]+(3 if lid else 0)) if change or not path else 0
                heappush(queue, (cost+travel+wait+int(can_stop), j, nxt, path+((i, nxt, j),)))
        self.cache[key] = paths
        return paths

    def plan(self, a, b, previous=0):
        paths = self.search(a, previous)
        choices = [(paths[j][0]+walk, paths[j][1]) for j, walk in self.nearby(b) if j in paths]
        if not choices:
            return None
        path = min(choices)[1]
        at, lid, nxt = path[0]
        dest = next((i for i, l, _ in path if l != lid), path[-1][2])
        return at, lid, nxt, dest, dest in dict(self.nearby(b))


def duration(s, line, a, b):
    return max(2, ceil(dist(s["places"][a], s["places"][b])/running(s, line))+1)


def arrive(s, line, tr):
    a = tr["at"]
    keep = []
    for g in tr["riders"]:
        if g[9] != a or closed(s, a):
            keep.append(g)
        elif g[10]:
            n = g[2]
            s["delivered"] += n
            s["waitTime"] += n*g[5]
            s["travel"] += n*(s["t"]-g[3]+round(dist(s["places"][a], s["places"][g[1]])/15))
            s["transfers"] += n*g[6]
            s["school"] += n*(s["places"][g[1]]["kind"] == 2)
            s["airport"] += n*(line["express"] and s["places"][g[1]]["kind"] == 10)
            s["income"] += n*6
            s["cash"] += n*6
        else:
            g[0], g[4], g[7], g[8] = a, s["t"], line["id"], s["t"]+3
            s["wait"].append(g[:9])
    tr["riders"] = keep


def board(s, line, tr, routes):
    room = capacity(line)-sum(g[2] for g in tr["riders"])
    for g in s["wait"]:
        if room <= 0:
            break
        if g[8] > s["t"] or not g[2]:
            continue
        plan = routes.plan(g[0], g[1], g[7])
        if not plan or plan[:3] != (tr["at"], line["id"], tr["to"]):
            continue
        walk = ceil(dist(s["places"][g[0]], s["places"][tr["at"]])/15)
        if s["t"]-g[4] < walk:
            continue
        n = min(room, g[2])
        rider = g[:]+list(plan[3:])
        rider[2] = n
        rider[5] += max(0, s["t"]-g[4]-walk)
        rider[6] += int(bool(g[7]) and g[7] != line["id"])
        tr["riders"].append(rider)
        line["board"] += n
        room -= n
        g[2] -= n
    s["wait"] = [g for g in s["wait"] if g[2]]


def move(s, routes):
    for line in s["lines"]:
        trains, stops = line["trains"], line["stops"]
        gap = interval(s, line)
        if len(trains) < line["count"] and (not trains or s["t"]-line["launch"] >= gap):
            trains.append(dict(at=stops[0], to=stops[0], direction=1, left=0, total=1, riders=[]))
            line["launch"] = s["t"]
        e = s["event"] or {}
        for i, tr in enumerate(trains):
            if i == 0 and e.get("name") == "列车故障" and e["line"] == line["id"]:
                continue
            if tr["left"]:
                tr["left"] -= 1
                if tr["left"]:
                    continue
                tr["at"] = tr["to"]
                if tr["at"] in routes.served[line["id"]] and not closed(s, tr["at"]):
                    arrive(s, line, tr)
                    continue
            idx = stops.index(tr["at"])
            if not line["loop"] and idx in (0, len(stops)-1):
                tr["direction"] = 1 if idx == 0 else -1
            if idx == 0 and len(trains) > 1 and s["t"]-line.get("last", -100) < gap:
                continue
            if idx == 0:
                line["last"] = s["t"]
            tr["to"] = stops[(idx+tr["direction"])%len(stops)]
            if tr["at"] in routes.served[line["id"]] and not closed(s, tr["at"]):
                board(s, line, tr, routes)
            tr["total"] = tr["left"] = duration(s, line, tr["at"], tr["to"])
        s["loads"] += sum(g[2] for tr in trains for g in tr["riders"])
        s["seats"] += len(trains)*capacity(line)
