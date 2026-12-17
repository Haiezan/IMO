"""One simulated second per tick. The browser receives only aggregate statistics."""
from collections import Counter
from metro_city import calendar, develop
from metro_network import Routes, move, capacity, service


def network(s):
    counts = Counter(a for line in s["lines"] for a in line["stops"])
    hubs = [i for i, n in counts.items() if n > 1 and s["places"][i]["hub"]]
    districts = [i for i, p in enumerate(s["places"]) if p["kind"] >= 0]
    served = {i for line in s["lines"] for i in service(s, line)}
    return dict(connected=len(counts), hubs=len(hubs), cross=any(l["water"] for l in s["lines"]),
                loop=any(l["loop"] for l in s["lines"]), size=len(districts),
                cover=round(100*len(served.intersection(districts))/len(districts)))


def stats(s):
    info = network(s)
    n = max(1, s["delivered"])
    waits = Counter()
    flows = Counter()
    for a, b, count, *_ in s["wait"]:
        waits[a] += count
        flows[a, b] += count
    info.update(waiting=[waits[i] for i in range(len(s["places"]))],
                flows=[[a,b,count] for (a,b),count in flows.most_common(18)],
                queue=sum(waits.values()), avgWait=round(s["waitTime"]/n, 1),
                avgTrip=round(s["travel"]/n, 1), avgChange=round(s["transfers"]/n, 2),
                load=round(s["loads"]*100/max(1,s["seats"])), date=calendar(s),
                efficiency=round(s["delivered"]*100/max(1, s["spent"]), 2),
                congestion=round(100*sum(waits[i] >= p["cap"] for i,p in enumerate(s["places"]))/len(s["places"])))
    quality = max(.1, (s["happy"]+info["cover"]+100-info["congestion"])/300)
    info["score"] = round((s["delivered"]*10 + min(s["t"], s["delivered"]*5) +
                           info["size"]*8 + min(100, info["efficiency"])*8)*quality/(1+info["avgWait"]/45)) if s["delivered"] else 0
    return info


def accomplished(s, info):
    lines = s["lines"]
    if s["mode"] == "city":
        return info["cross"] and s["transfers"] > 0
    if s["mode"] == "tutorial":
        return s["lesson"] >= 8
    linked = any(l["loop"] and not r["loop"] and any(s["places"][a]["hub"] and a in r["stops"]
                 for a in l["stops"]) for l in lines for r in lines)
    return [bool(lines), s["school"] > 0, len(lines) >= 2, info["cross"], s["transfers"] > 0,
            linked, s["airport"] > 0, info["avgWait"] <= 24, info["hubs"] >= 3,
            len(lines) >= 4 and s["happy"] >= 75][s["level"]-1]


def assess(s):
    info = stats(s)
    if s["mode"] == "tutorial":
        checks = [bool(s["lines"]), bool(s["lines"]), any(l["count"] >= 2 for l in s["lines"]),
                  s["places"][0]["cap"] > 8 or (s["delivered"] >= 5 and info["waiting"][0] < 4),
                  len(s["lines"]) >= 2, info["hubs"] > 0, info["loop"],
                  info["cover"] == 100 and s["delivered"] >= s["goal"]]
        while s["lesson"] < len(checks) and checks[s["lesson"]]:
            s["lesson"] += 1
    if s["mode"] not in ("endless","sandbox") and s["delivered"] >= s["goal"] and info["cover"] >= s["coverage"] and accomplished(s, info):
        s["end"] = "通关"
    if s["mode"] not in ("sandbox","tutorial") and (s["happy"] <= 0 or s["cash"] < -250):
        s["end"] = "停运"
    return info


def tick(s, routes=None):
    s["t"] += 1
    event, size = s["event"], len(s["places"])
    develop(s)
    if not routes or event != s["event"] or len(s["places"]) != size or s["t"]%6 == 0:
        routes = Routes(s)
    move(s, routes)
    if s["t"]%5 == 0:
        cost = sum(l["count"]*(l["cars"]+l["speed"]+l["express"]+l["peak"]) for l in s["lines"])
        s["cash"] -= cost
        s["expenses"] += cost
    # Limit abandoned trips and coalesce groups sharing a destination and time window.
    groups, waiting = {}, Counter()
    for g in s["wait"]:
        if s["t"]-g[3] > 125:
            s["lost"] += g[2]
            continue
        key = (g[0], g[1], g[3]//4, g[7], g[8] if g[7] else 0, g[6])
        if key in groups:
            groups[key][2] += g[2]
        else:
            groups[key] = g
        waiting[g[0]] += g[2]
    s["wait"] = list(groups.values())
    worst, damage = 0, 0
    for i, p in enumerate(s["places"]):
        n = waiting[i]
        worst = max(worst, n/p["cap"])
        p["jam"] = p["jam"]+1 if n >= p["cap"] else max(0, p["jam"]-2)
        if p["jam"] > 12:
            damage += 1 if p["jam"] < 28 else 3
    if worst >= 1:
        s["rush"] = True
    if s["rush"] and worst < .6 and s["delivered"] >= 15:
        s["cleared"] = True
    s["calm"] = s["calm"]+1 if worst < .5 and s["lines"] and s["delivered"] else 0
    if s["t"] > 75 and s["lost"] > s["generated"]*.34:
        damage += 1
    s["happy"] = max(0, min(100, s["happy"]-damage+(not damage and s["t"]%3 == 0)))
    if s["t"]%8 == 0:
        s["history"] = (s["history"]+[[s["generated"], s["delivered"], sum(waiting.values())]])[-40:]
    assess(s)
    return routes


def frame(s):
    return [[l["id"], i, tr["at"], tr["to"], round(1-tr["left"]/tr["total"], 3),
             sum(g[2] for g in tr["riders"]), capacity(l)]
            for l in s["lines"] for i, tr in enumerate(l["trains"])]


def view(s):
    result = {k:v for k,v in s.items() if k not in ("wait","lines")}
    result["lines"] = [{k:v for k,v in line.items() if k != "trains"} for line in s["lines"]]
    result["info"] = info = stats(s)
    info["met"] = accomplished(s, info)
    result["stars"] = 1+int(s["happy"] >= 80)+int(info["avgWait"] <= 18 and info["congestion"] == 0) if s["end"] == "通关" else 0
    return result
