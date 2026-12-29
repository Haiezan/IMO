"""One simulated second per tick. The browser receives only aggregate statistics."""
from collections import Counter
import metro_life as life
from metro_ops import MODES
from metro_research import value, quote_rates
from metro_city import calendar, develop, growth_status, settle_business, local_names
from metro_places import ATLAS
from metro_geography import next_region, area, surroundings
from metro_network import Routes, closed, reconsider, move, capacity, service, ticket, access_plan, available_fleet, line_colors


def network(s):
    counts = Counter(a for line in s["lines"] for a in line["stops"])
    hubs = [i for i, n in counts.items() if n > 1 and s["places"][i]["hub"]]
    districts = [i for i, p in enumerate(s["places"]) if p["kind"] >= 0]
    served = {i for line in s["lines"] for i in service(s, line)}
    return dict(connected=len(counts), hubs=len(hubs), cross=any(l["water"] for l in s["lines"]),
                loop=any(l["loop"] for l in s["lines"]), size=len(districts),
                served=len(served.intersection(districts)),
                cover=round(100*len(served.intersection(districts))/len(districts)))


def stats(s, *, all_flows=False):
    info = network(s)
    n = max(1, s["delivered"])
    waits = Counter()
    flows = Counter()
    delays, changes = Counter(), Counter()
    for g in s["wait"]:
        if life.walking(g):
            continue
        delays[g[0]] += (s["t"]-g[4])*g[2]
        if g[7]:
            changes[g[0]] += g[2]
        a,b,count = g[:3]
        waits[a] += count
        flows[a, b] += count
    info.update(delay=[round(delays[i]/max(1,waits[i])) for i in range(len(s["places"]))],
                changing=[changes[i] for i in range(len(s["places"]))],
                ride=round(s.get("ride",0)/n,1), waiting=[waits[i] for i in range(len(s["places"]))],
                flows=[[a,b,count] for (a,b),count in flows.most_common(None if all_flows else 18)],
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
        return s["lesson"] >= 10
    linked = any(l["loop"] and not r["loop"] and any(s["places"][a]["hub"] and a in r["stops"]
                 for a in l["stops"]) for l in lines for r in lines)
    if not s.get("legacy"):
        served=set(a for l in lines for a in service(s,l))
        centers=sum(s["places"][a]["kind"]==1 for a in served)
        return [bool(lines),s["pupils"]>0,info["hubs"]>0,info["cross"],s["peaks"]>=10,
                centers>=2 and s["transfers"]>0,linked,info["avgWait"]<=36,s["airport"]>0,
                s["fans"]>=12,sum(l["water"] for l in lines)>=3 and info["hubs"]>=3,
                len(lines)>=4 and s["happy"]>=75][s["level"]-1]
    return [bool(lines), s["school"] > 0, len(lines) >= 2, info["cross"], s["transfers"] > 0,
            linked, s["airport"] > 0, info["avgWait"] <= 24, info["hubs"] >= 3,
            len(lines) >= 4 and s["happy"] >= 75][s["level"]-1]


def assess(s):
    info = stats(s)
    if s["mode"] == "tutorial":
        checks = [s.get("inspected") or bool(s["lines"]), bool(s["lines"]), s["delivered"]>0,
                  any(len(l["stops"])>=3 for l in s["lines"]), any(l["count"]>=2 for l in s["lines"]),
                  len(s["lines"])>=2, info["hubs"]>0, s["places"][0]["cap"]>8 or s["cleared"],
                  s["peaks"]>=6, info["cover"]==100 and s["delivered"]>=s["goal"]]
        while s["lesson"] < len(checks) and checks[s["lesson"]]:
            s["lesson"] += 1
    if s["mode"]=="daily" and s["t"]>=180:
        s["end"]="到时"
    if s["mode"] in ("tutorial","challenge","city") and s["delivered"] >= s["goal"] and info["cover"] >= s["coverage"] and accomplished(s, info):
        s["end"] = "通关"
    if s["mode"] not in ("sandbox","tutorial") and (s.get("critical",0) >= 10 or s["cash"] < -250):
        s["end"] = "停运"
        s["reason"]="负债超过 250" if s["cash"] < -250 else "服务指数连续 10 秒低于 20"
    return info


def clear_resolved_jams(s):
    """Reconcile older saves and capacity changes made while paused."""
    if not any(p["jam"] for p in s["places"]):
        return
    waiting = Counter()
    for g in s["wait"]:
        if not life.walking(g):
            waiting[g[0]] += g[2]
    for i, p in enumerate(s["places"]):
        if waiting[i] < p["cap"]:
            p["jam"] = 0


def service_penalties(s, waiting, check_network):
    """Describe the same penalties used to score a tick. Network checks share a cap."""
    jams = [[i, 3 if p["jam"] >= 28 else 1] for i,p in enumerate(s["places"])
            if p["jam"] > 12 and waiting[i] >= p["cap"]]
    reasons = dict(jams=jams)
    if s["t"] > 75 and not s["lines"]:
        reasons["noLines"] = True
    if s["t"] > 75 and s["lost"] > s["generated"]*.34:
        reasons["loss"] = [s["lost"], s["generated"]]
    checks = {}
    if check_network and s["t"] > 30:
        served = network(s)["cover"]
        queue = sum(waiting)
        mean = sum((s["t"]-g[4])*g[2] for g in s["wait"] if not life.walking(g))/max(1,queue)
        if mean > 46:
            checks["wait"] = round(mean, 2)
        if served < 40:
            checks["cover"] = served
        if s["delivered"] < (s["generated"]-queue)*.4:
            checks["delivery"] = [s["delivered"], s["generated"]-queue]
    reasons["checks"] = checks
    reasons["points"] = (sum(cost for _,cost in jams) + int("noLines" in reasons)
                         + int("loss" in reasons) + 2*bool(checks))
    return reasons


def tick(s, routes=None, journeys=None, speakers=None):
    s.pop("undo",None)
    s.pop("redo",None)
    life.start(s)
    day,_,period=calendar(s)
    s["t"] += 1
    event, size = s["event"], len(s["places"])
    develop(s)
    if s["t"]%6 == 0:
        for line in s["lines"]:
            if 13 in s["research"]:
                line["busyStart"]=sum(g[2] for g in s["wait"] if not life.walking(g) and g[0]==line["stops"][0])>=value(s,13)
            line["crowd"] = sum(g[2] for tr in line["trains"] for g in tr["riders"])/(line["count"]*capacity(line))
    if not routes or period!=calendar(s)[2] or routes.version != s.get("version",0) or event != s["event"] or len(s["places"]) != size or s["t"]%6 == 0:
        routes = Routes(s)
    if len(s["places"])!=size:
        life.start(s)
    move(s, routes, journeys, speakers)
    if s["mode"]=="business" and s["t"]%60==0:
        served={a for line in s["lines"] for a in service(s,line) if s["places"][a]["kind"]>=0}
        settle_business(s,network(s),served)
    if s["t"]%5 == 0:
        cost = sum(l["count"]*(l["cars"]+l["speed"]+l["express"]+l["peak"]) for l in s["lines"])
        if s["mode"]=="business":
            cost += sum(p["built"] for p in s["places"])+sum(l["count"]*MODES[l["mode"]][3] for l in s["lines"])
            served = {a for line in s["lines"] for a in service(s,line)}
            rent = sum(4 for a,p in enumerate(s["places"]) if a in served and (p["hub"] or p["kind"]==3))
            # Mature districts can support station upkeep through retail leases.
            if s.get("growth",{}).get("stage")==4 and s["happy"]>=70:
                rent += sum(p["kind"]>=0 and p.get("residents",0)>=50000
                            for a,p in enumerate(s["places"]) if a in served)
            s["cash"]+=rent
            s["income"]+=rent
        if 5 in s["research"]:
            cost=round((100-value(s,5))*cost/100)
        s["cash"] -= cost
        s["expenses"] += cost
    s["dailyBest"]=max(s["dailyBest"],s["delivered"]-s["startDay"])
    if day!=calendar(s)[0]:
        s["accounts"]=(s["accounts"]+[[day,s["income"],s["expenses"],s["subsidy"],s["spent"],s["cash"]]])[-30:]
        s["startDay"]=s["delivered"]
    # Tickets keep individual waiting times, including after a train is withdrawn.
    groups, waiting = [], [0]*len(s["places"])
    grace = value(s,2)
    for g in s["wait"]:
        if s["t"]-g[3] > ticket(g)["patience"] + (grace if g[7] or g[6] else 0):
            s["lost"] += g[2]
            continue
        groups.append(g)
        if not life.walking(g):
            waiting[g[0]] += g[2]
    s["wait"] = groups
    worst = 0
    for i, p in enumerate(s["places"]):
        n = waiting[i]
        worst = max(worst, n/p["cap"])
        # Only consecutive seconds at capacity count toward overcrowding.
        p["jam"] = p["jam"]+1 if n >= p["cap"] else 0
    if s["mode"] in life.DYNAMIC:
        incident=s.get("event") or {}
        open_stops=routes.boardable
        if incident.get("name")=="车站关闭":
            open_stops=open_stops-{incident["stop"]}
        elif incident.get("name")=="列车故障" and not incident.get("relief"):
            open_stops={a for l in s["lines"] if l["id"]!=incident["line"] or l["count"]>1
                        for a in routes.served.get(l["id"],())}
        life.settle(s,open_stops)
    if worst >= 1:
        s["rush"] = True
    if s["rush"] and worst < .6 and s["delivered"] >= 15:
        s["cleared"] = True
    s["calm"] = s["calm"]+1 if worst < .5 and s["lines"] and s["delivered"] else 0
    penalties = service_penalties(s, waiting, s["t"]%5 == 0)
    damage = penalties["points"]
    recovering = s["mode"] == "business" and worst < 1 and s["happy"] < 55
    if damage:
        if s["mode"] == "business" and s["happy"]:
            s["serviceLoss"] = dict(penalties, t=s["t"], points=min(s["happy"], damage))
        s["happy"] = max(0, s["happy"]-damage)
    elif recovering or s["t"]%3 == 0:
        s["happy"] = min(100, s["happy"]+1)
    s["critical"] = s.get("critical",0)+1 if s["happy"]<20 else 0
    if s["t"]%8 == 0:
        s["history"] = (s["history"]+[[s["generated"], s["delivered"], sum(waiting)]])[-40:]
    assess(s)
    return routes


def frame(s):
    return [[l["id"], i, tr["at"], tr["to"], round(1-tr["left"]/tr["total"], 3),
             sum(g[2] for g in tr["riders"]), capacity(l)]
            for l in s["lines"] for i, tr in enumerate(l["trains"])]


def destinations(riders):
    # Ticket slot 1 is the final destination. Slot 10 is only the next alighting stop.
    counts = Counter()
    for g in riders:
        counts[g[1]] += g[2]
    return [[stop, n] for stop, n in counts.most_common()]


def incident_status(s):
    e = s["event"] or s["notice"]
    if not e:
        return None
    active=bool(s["event"])
    remaining=(e["until"] if active else s["nextEvent"])-s["t"]
    line=next((l for l in s["lines"] if l["id"]==e["line"]),None)
    stop=e["stop"]
    waiting=aboard=0
    if e["name"]=="车站关闭":
        # Count a ticket once even if both its next transfer and final station
        # are affected. Riders and platform queues are mutually exclusive.
        waiting=sum(g[2] for g in s["wait"] if not life.walking(g) and stop in (g[0],g[1]))
        aboard=sum(g[2] for l in s["lines"] for tr in l["trains"]
                   for g in tr["riders"] if stop in (g[1],g[10]))
    elif line and e["name"] in ("列车故障","临时停运","暴雨限速","线路维修"):
        trains=line["trains"][:1] if e["name"]=="列车故障" else line["trains"]
        aboard=sum(g[2] for tr in trains for g in tr["riders"])
        stops=set(service(s,line))
        waiting=sum(g[2] for g in s["wait"] if not life.walking(g) and g[0] in stops)
    return dict(active=active,remaining=max(0,remaining),waiting=waiting,aboard=aboard,
                repairCost=value(s,24),speedPercent=value(s,25),affected=waiting+aboard)


def walking_groups(s):
    groups = Counter()
    for g in s["wait"]:
        walk = life.walking(g)
        if walk:
            groups[g[0],*walk,g[1]] += g[2]
    return [[*key,n] for key,n in groups.items()]


def passenger_status(s,info):
    """Read-only. Group identical decisions without exposing individual tickets."""
    info["walks"] = walking_groups(s)
    info["walking"] = sum(row[-1] for row in info["walks"])
    info["queues"] = queues = [[] for _ in s["places"]]
    info["blocked"] = [0]*len(queues)
    if not info["queue"]:
        return
    routes = Routes(s)
    estimates,groups = {},{}
    for g in s["wait"]:
        if life.walking(g):
            continue
        a,b,n = g[:3]
        plan,_ = routes.preferred(g)
        ready = max(0,g[8]-s["t"])
        smart = bool(plan and plan[0]==a and not ready and reconsider(s,g))
        if not plan:
            if closed(s,a) or closed(s,b):
                reason = "closed"
            elif not routes.nearby(a):
                reason = "noService"
            elif not routes.nearby(b):
                reason = "noAccess"
            else:
                reason = "disconnected"
            info["blocked"][a] += n
        elif plan[0]!=a:
            reason = "walk"
        elif ready and g[7]:
            reason = "transfer"
        elif len(g)>9 and g[9].get("missed")==list(plan[:3]):
            reason = "full"
        else:
            reason = "wait"
        key = (a,b,plan,reason,smart,ready)
        if key not in groups:
            row = groups[key] = dict(dest=b,count=0,wait=0,reason=reason,ready=ready,smart=smart)
            if plan:
                track = (plan[:3],ready)
                if track not in estimates:
                    estimates[track] = (routes.toward(plan),routes.estimate(plan,ready))
                toward,eta = estimates[track]
                row.update(at=plan[0],line=plan[1],toward=toward,off=plan[3],final=plan[4],eta=eta)
            queues[a].append(row)
        row = groups[key]
        row["count"] += n
        row["wait"] = max(row["wait"],s["t"]-g[4])


def view(s):
    result = {k:v for k,v in s.items() if k not in ("wait","lines","undo","redo")}
    if s["title"] in ATLAS:
        result["waterName"]=ATLAS[s["title"]].water
    translated=local_names(s)
    if translated:
        # Adapt the outgoing view, including historical labels, without
        # writing back to old saves or duplicating the passenger queues.
        places=result["places"]=s["places"].copy()
        changes={}
        for i,name in translated.items():
            p=places[i]
            changes[p.get("born",0),p["name"]]=name
            places[i]=dict(p,name=name)
        result["timeline"]=[[t,changes.get((t,name),name)] for t,name in s.get("timeline",[])]
        growth=s.get("growth",{})
        receipt=growth.get("receipt",{})
        if receipt and (receipt.get("t"),receipt.get("name")) in changes:
            label=changes[receipt["t"],receipt["name"]]
            result["growth"]=dict(growth,receipt=dict(receipt,name=label))
    if s["title"] in ATLAS:
        result.setdefault("features",[])
        result["nearby"]=surroundings(result)
    result["incident"]=incident_status(s)
    result["fleet"]=available_fleet(s)
    result["lines"] = [{k:v for k,v in line.items() if k != "trains"} for line in line_colors(s["lines"])]
    result["trains"]=[dict(line=l["id"],number=j+1,at=tr["at"],to=tr["to"],direction=tr["direction"],turn=tr.get("turn",False),
                           load=sum(g[2] for g in tr["riders"]),capacity=capacity(l),
                           destinations=destinations(tr["riders"]),
                           status="停站" if not tr["left"] else "进站" if tr["left"]==1 else "出发" if tr["left"]==tr["total"] else "运行")
                       for l in s["lines"] for j,tr in enumerate(l["trains"])]
    result.update(canUndo=bool(s.get("undo")),canRedo=bool(s.get("redo")))
    result["info"] = info = stats(s, all_flows=True)
    passenger_status(s,info)
    life.manifest(s,result,value(s,2))
    result["rates"] = quote_rates(s, info["date"][2] in ("早高峰","晚高峰"))
    if s["mode"]=="business":
        result["serviceRisks"] = service_penalties(s, info["waiting"], True)
        if info["cover"] < 40:
            served = {a for line in s["lines"] for a in service(s,line)}
            result["serviceRisks"]["unserved"] = [a for a,p in enumerate(s["places"])
                                                   if p["kind"] >= 0 and a not in served]
        result["development"] = growth_status(s,info)
        site=next_region(s)
        if site:
            name,kind,x,y=site
            result["development"]["upcoming"]=dict(name=name,kind=kind,area=area(x,y),x=x,y=y)
        result["development"]["plan"] = access_plan(s,s.get("growth",{}).get("latest"))
    info["met"] = accomplished(s, info)
    result["stars"] = 1+int(s["happy"] >= 80)+int(info["avgWait"] <= 18 and info["congestion"] == 0) if s["end"] == "通关" else 0
    return result
