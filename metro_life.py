"""Passenger preferences and station catchments. No balance, award or map edits."""

# Fixed order also used by the client. Saved tickets store a stable string key.
ROLES = ("commuter", "student", "elder", "visitor", "business", "fan", "local")
DYNAMIC = {"city", "business", "sandbox", "endless", "extreme"}


# The original student ticket stays readable by older clients. Only the
# simulation view and speech events distinguish the three school stages.
STUDENTS = ("primary", "secondary", "student")
SCHOOL_HOURS = {
    # morning start, late reminder, last morning cue, dismissal, end of return window
    "primary": (390, 460, 510, 900, 1110),
    "secondary": (360, 440, 490, 990, 1170),
    "student": (390, 450, 540, 930, 1170),
}


def student_stage(s, origin, destination, number, born):
    campus=next((s["places"][i] for i in (destination,origin) if s["places"][i]["kind"]==2),{})
    name=campus.get("name","")
    if "小学" in name:
        return "primary"
    if any(word in name for word in ("中学","初中","高中")):
        return "secondary"
    # A university town is a district with neighbourhood schools, unlike a
    # stop dedicated to a particular university.
    if ("大学城" not in name and "大学" in name) or "学院" in name or name in ("深大","华师","早稻田"):
        return "student"
    # Mixed catchments. Use original ticket data, never the current platform,
    # current clock, save slot, or a fresh random draw after a transfer.
    if not number:
        return "student"
    minute=(390+born*10)%1440
    if 1230<=minute<1350 and s["places"][origin]["kind"]==2:
        return ("secondary","student")[number%2]
    if minute>=1200 or minute<360:
        return "student"
    if 900<=minute<990 and s["places"][origin]["kind"]==2:
        return "primary"
    if 1110<=minute<1200:
        return ("secondary","student")[number%2]
    return STUDENTS[(s["seed"]+number+born+origin+destination)%3]


def school_voice(s,g,role,*,aboard=False,arrival=False):
    """An active school journey must have started on this same school day."""
    day,minute=divmod(390+s["t"]*10,1440)
    born_day,born=divmod(390+g[3]*10,1440)
    if day!=born_day or day%7>=5 or (s.get("event") or {}).get("name")=="节假日":
        return
    origin=s["places"][profile_origin(g)]["kind"]
    dest=s["places"][g[1]]["kind"]
    begin,rush,end,leave,latest=SCHOOL_HOURS[role]
    if (origin,dest)==(0,2) and begin<=born<=minute<end:
        if arrival:
            if role=="student":
                return "campus" if minute<480 else "uniDoor"
            return role+"Door"
        if aboard:
            return "uniRide" if role=="student" else role+"Ride"
        waited=s["t"]-g[4]
        if minute>=rush and waited>=6:
            if role=="student":
                return "class" if minute<480 else "uniWait"
            return role+"Wait"
        if waited<3 and minute<rush and not g[6] and not g[7]:
            return "uniMorning" if role=="student" else role+"Morning"
    if (origin,dest)!=(2,0):
        return
    if arrival:
        if role!="student" and leave<=born<latest and minute<latest+60:
            return role+"Home"
        return
    if leave<=born<=minute<latest:
        if role=="student":
            return "uniBack"
        return role+("Return" if aboard else "Back")
    if role=="student" and 1200<=born<=minute<1380:
        return "uniNight"
    if role=="secondary" and 1230<=born<=minute<1350:
        return "secondaryNight"


def identify(s, a, b, number, t):
    """Infer from trip purpose in either direction, including the return journey."""
    kinds = (s["places"][a]["kind"], s["places"][b]["kind"])
    roll = (s["seed"] + 37*number + 11*a + 19*b + 7*t) % 100
    if 8 in kinds:
        return "fan"
    if 10 in kinds or 5 in kinds:
        return "business" if roll < (65 if 10 in kinds else 35) else "visitor"
    if 2 in kinds:
        return "student" if roll < 88 else "local"
    if 6 in kinds:
        return "elder" if roll < 72 else "local"
    if 9 in kinds:
        return "visitor"
    if 4 in kinds:
        return "elder" if roll < 45 else "visitor"
    if 1 in kinds or 7 in kinds:
        return "commuter" if roll < 82 else "business"
    return "local" if roll < 75 else "elder"


def profile(s, group):
    # v1 groups lack the ticket dictionary. Never modify a group to display it.
    ticket = group[9] if len(group)>9 and isinstance(group[9], dict) else {}
    origin=ticket.get("origin",group[0])
    number=ticket.get("number",0)
    role=ticket.get("role") or identify(s,origin,group[1],number,group[3])
    if role=="student":
        return student_stage(s,origin,group[1],number,group[3])
    return role


def patience(role, spread):
    # Preserve the minimum patience guaranteed by station research.
    if role == "business":
        return 110 + spread//4
    if role=="commuter" or role in STUDENTS:
        return 110 + spread//2
    return 110 + spread + {"elder":22, "visitor":12, "fan":8}.get(role,0)


def preference(role):
    if role == "elder":
        return "accessible"
    if role=="visitor" or role in STUDENTS:
        return "direct"
    if role in ("business","commuter"):
        return "fast"
    return "normal"


def destination(s, rng, pools, a, b, period):
    """Redirect a share of flexible trips without adding passengers or breaking local catchments."""
    event = s.get("event") or {}
    places = s["places"]
    if event.get("name") in ("体育赛事","演唱会") and "stop" in event and "until" in event:
        arena = event["stop"]
        if 0<=arena<len(places) and places[arena]["kind"] == 8:
            if event["until"]-s["t"] <= 10:
                return arena, a if a != arena else b
            return (a, arena) if a != arena else (b, arena)
    # Use a small share of existing trips for weekday dismissals. Preserve
    # overall trip counts, local catchments and any dedicated event traffic.
    minute=(390+s["t"]*10)%1440
    if (not event and period!="周末" and (900<=minute<1140 or 1230<=minute<1350)
            and (s["generated"]+s["seed"])%10==0):
        schools=[i for i in pools if places[i]["kind"]==2]
        homes=[i for i in pools if places[i]["kind"]==0]
        if schools and homes:
            school=schools[(s["generated"]//10)%len(schools)]
            nearby=[i for i in homes if (places[i]["x"]-places[school]["x"])**2+
                    (places[i]["y"]-places[school]["y"])**2<540**2]
            if nearby:
                return school,nearby[(s["generated"]//10)%len(nearby)]
    if event.get("name") in ("节假日","火车站扩建") or rng.random() >= .32:
        return a,b
    preferred = {"早高峰":(1,2,7), "晚高峰":(0,), "周末":(3,4,8,9),
                 "平峰":(3,4,5,6,10), "夜间":(0,5,10)}[period]
    home = places[a]
    local = s["mode"]=="business" and len(pools)>10
    options = [i for i in pools if i!=a and (not local or
               (places[i]["x"]-home["x"])**2+(places[i]["y"]-home["y"])**2<540**2)]
    if not options:
        return a,b
    def weight(i):
        p=places[i]
        level=p.get("urban",{}).get("level",0)
        return (5 if p["kind"] in preferred else 1)*(4+level*2+int(p["hub"]))
    return a,rng.choices(options,weights=[weight(i) for i in options])[0]


def start(s):
    """New and resumed cities begin observation on the next live step."""
    if s["mode"] not in DYNAMIC:
        return
    if "urban" not in s:
        s["urban"]=dict(since=s["t"],base=s["population"],history=[],news=[])
    pending=[p for p in s["places"] if p["kind"]>=0 and "urban" not in p]
    if pending:
        # First-generation saves only tracked a city total.
        missing=[p for p in pending if "residents" not in p]
        if missing:
            left=max(0,s["population"]-sum(p.get("residents",0) for p in s["places"]))
            share,rest=divmod(left,len(missing))
            for i,p in enumerate(missing):
                p["residents"]=share+int(i<rest)
        for p in pending:
            p["urban"]=dict(base=p["residents"],level=0,score=0,served=0,
                            traffic=0,changes=0,jams=0,steps=0)


def exchange(s, stop, count, transfer=False):
    area = s["places"][stop].get("urban")
    if area is not None:
        area["traffic"] += count
        if transfer:
            area["changes"] += count


def settle(s, open_stops):
    """One assessment per 60 simulated seconds. Only actual service earns growth."""
    if s["mode"] not in DYNAMIC:
        return
    city=s["urban"]
    stage=1+s.get("growth",{}).get("stage",0) if s["mode"]=="business" else 1
    incoming, outgoing = [], []
    for i,p in enumerate(s["places"]):
        u=p.get("urban")
        if u is None:
            continue
        u["steps"]+=1
        u["served"]+=int(i in open_stops)
        u["jams"]+=int(p["jam"]>0)
        if s["t"]%60:
            continue
        # A save opened just before settlement only accrues its observed share.
        busy=min(16,u["traffic"])
        gain=round((12*u["served"]-22*u["jams"])/60)+busy+min(9,u["changes"]*2)
        u["score"]=min(100,max(0,u["score"]+gain))
        level=sum(u["score"]>=x for x in (16,40,72))
        if level>u["level"]:
            city["news"].append([s["t"],i,level])
        u["level"]=level
        base=round((30*u["steps"]+(250 if p["hub"] else 135)*u["served"])/60)
        added=max(0,base+busy*4+min(18,u["changes"])*5-4*u["jams"])*stage
        u["last"]=dict(traffic=u["traffic"],changes=u["changes"],jams=u["jams"],
                       served=u["served"],steps=u["steps"],added=added,moved=0)
        if u["served"]>=30 and u["traffic"] and u["jams"]<10:
            incoming.append((u["traffic"]+2*u["changes"],i))
        elif u["steps"]>=30 and (not u["served"] or u["jams"]>=20):
            outgoing.append(i)
        p["residents"]+=added
        s["population"]+=added
        u.update(steps=0,served=0,traffic=0,changes=0,jams=0)
    if s["t"]%60:
        return
    # A household moves only if a better-served neighbourhood can receive it.
    moved=0
    if incoming:
        incoming.sort(reverse=True)
        for j,i in enumerate(outgoing):
            src=s["places"][i]
            dst=s["places"][incoming[j%len(incoming)][1]]
            count=min(40*stage,src["residents"]//150)
            src["residents"]-=count
            dst["residents"]+=count
            src["urban"]["last"]["moved"]-=count
            dst["urban"]["last"]["moved"]+=count
            moved+=count
    city["news"]=city["news"][-12:]
    city["history"]=(city["history"]+[[s["t"],s["population"],moved]])[-12:]


def trip_voice(s, g, role, period, hour, train=None):
    """Only facts from this ticket. A trip back from school is not a trip to school."""
    if role in STUDENTS:
        return school_voice(s,g,role,aboard=train is not None)
    place=s["places"][g[1]]["kind"]
    event=s.get("event") or {}
    morning=period=="早高峰" and hour<9
    waited=s["t"]-g[4]
    if train is None and waited>=6:
        if morning and role=="commuter" and place in (1,7):
            return "rush"
        if role=="business" and place==10:
            return "flight"
    if role=="fan" and event.get("name")=="体育赛事":
        stadium=event.get("stop")
        finish=event.get("until",0)
        if stadium is None or not s["t"]<finish or s["places"][stadium]["kind"]!=8:
            return
        if g[1]==stadium and s["t"]<finish-10:
            return "game"
        if (train and place==0 and g[3]>=finish-10 and profile_origin(g)==stadium
                and train["mode"]=="地铁"):
            return "matchEnd"
    if train and train["status"]=="出发" and isinstance(g[9],dict) and g[9].get("ride")==0:
        if morning and role=="commuter" and place in (1,7) and g[5]<=8 and not g[6]:
            return "office"
        if role=="local" and place==0 and period=="晚高峰" and hour<19:
            return "home"
    if 6<=hour<19:
        if role=="visitor" and place==9:
            return "tour"
        if role=="elder" and place==6:
            return "clinic"
        if role=="elder" and place==4 and train and train["mode"]=="地铁":
            return "park"
        if role=="local" and place==3 and hour>=9:
            return "market"


def profile_origin(g):
    return g[9].get("origin",g[0]) if len(g)>9 and isinstance(g[9],dict) else g[0]


def walking(g):
    return g[9].get("walk") if len(g)>9 and isinstance(g[9],dict) else None


def manifest(s, view, grace):
    """Only return aggregate counts. Pedestrians are counted separately from platform and train passengers."""
    waiting=[{} for _ in s["places"]]
    aboard={}
    anxious=0
    period=view["info"]["date"][2]
    hour=int(view["info"]["date"][1][:2])
    voices=set()
    for g in s["wait"]:
        if walking(g):
            continue
        role=profile(s,g)
        cue=trip_voice(s,g,role,period,hour)
        if cue:
            voices.add((cue,role,g[0]))
        if s["t"]-g[4]>=36:
            voices.add(("wait",role,g[0]))
        group=waiting[g[0]]
        group[role]=group.get(role,0)+g[2]
        ticket=g[9] if len(g)>9 and isinstance(g[9],dict) else {}
        limit=ticket.get("patience",125)+(grace if g[7] or g[6] else 0)
        if s["t"]-g[3]>=.75*limit:
            anxious+=g[2]
    trains=((t,l.get("mode","地铁")) for l in s["lines"] for t in l["trains"])
    for (tr,mode),row in zip(trains,view["trains"]):
        train=dict(mode=mode,status=row["status"])
        row["rerouted"]=sum(g[2] for g in tr["riders"] if len(g)>9 and isinstance(g[9],dict) and g[9].get("rerouted"))
        cargo=row["profiles"]={}
        for g in tr["riders"]:
            role=profile(s,g)
            cue=trip_voice(s,g,role,period,hour,train)
            if cue:
                voices.add((cue,role,row["line"],row["number"]))
            cargo[role]=cargo.get(role,0)+g[2]
            aboard[role]=aboard.get(role,0)+g[2]
    view["people"]=dict(waiting=waiting,aboard=aboard,anxious=anxious,voices=sorted(voices),
                        dynamic=s["mode"] in DYNAMIC)
