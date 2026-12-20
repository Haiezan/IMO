"""Shared construction rules, research, map editor and revision-safe planning."""
from copy import deepcopy
from math import hypot

from metro_city import integer, wet, EVENTS
from park_rules import require
from metro_research import COSTS, RESEARCH, PREREQ, rank, value, seats

# Ticket capacity per car, speed offset, construction percentage, operating cost, section limit.
MODES = {
    "地铁": (8, 0, 100, 1, 1200), "公交": (4, -28, 32, 0, 360),
    "有轨电车": (6, -14, 60, 1, 500), "城际": (12, 25, 145, 3, 1100),
    "高铁": (16, 65, 215, 6, 1200), "轮渡": (10, -32, 48, 2, 850),
    "缆车": (3, -20, 55, 1, 450), "机场快线": (9, 45, 155, 4, 1200),
}


def mountain(s, p, q):
    dx, dy = q["x"]-p["x"], q["y"]-p["y"]
    for x,y,r in s["hills"]:
        k = min(1,max(0,((x-p["x"])*dx+(y-p["y"])*dy)/(dx*dx+dy*dy)))
        if hypot(p["x"]+dx*k-x,p["y"]+dy*k-y)<r:
            return True
    return False


def migrate(s):
    if s.get("schema")==2:
        return s
    # Retain v1 objectives, settlement keys and unfinished journeys.
    s.update(schema=2, legacy=True, version=0, research=[], population=9000*len(s["places"]),
             startPopulation=9000*len(s["places"]), peaks=0, fans=0, pupils=0, dailyBest=0,
             startDay=0, accounts=[], timeline=[], hills=[], maxLines=18, quizzes=[])
    if s["mode"]=="tutorial" and not s["end"]:
        s["lesson"]=0
    for line in s["lines"]:
        line.update(mode="地铁", heights=[0]*len(line["stops"]), name="", color=(line["id"]-1)%9+1)
    return s


def snapshot(s):
    return {k:deepcopy(v) for k,v in s.items() if k not in ("undo","redo")}


def modify(s, d, network):
    action = d["action"]
    if action in ("undo","redo"):
        require(s.get(action) and s[action]["t"]==s["t"],"仅可撤回暂停期间的最近一次施工。")
        prior = s.pop(action)
        prior["redo" if action=="undo" else "undo"] = snapshot(s)
        prior["version"] = s["version"]+1
        s.clear()
        s.update(prior)
        network.sync_hubs(s)
        return
    if action in ("relief","repair"):
        network.respond(s,d)
        s.pop("undo",None)
        s.pop("redo",None)
        return
    if action=="study":
        q=integer(d.get("question"),0,3)
        require(s["lines"] and q not in s["quizzes"],"请先建线，每题每城完成一次。")
        require(d.get("answer")==questions(s,network)[q][1],"再看看线路数据，试一次吧。")
        s["quizzes"].append(q)
        s["cash"]+=65
        s.pop("undo",None)
        s.pop("redo",None)
        return
    if action=="inspect":
        s["inspected"]=True
        return
    if action=="research":
        k=integer(d.get("key"),0,len(RESEARCH)-1)
        current=rank(s,k)
        require(current<len(COSTS), "这项技术已满级。")
        # Old clients only buy rank one. A repeated request never buys another rank.
        target=integer(d.get("level",1),1,len(COSTS))
        require(target==current+1, "请按顺序逐级研发。")
        cost,tech=COSTS[current]
        if k in PREREQ:
            require(PREREQ[k] in s["research"], f"请先研发「{RESEARCH[PREREQ[k]][0]}」。")
    s["undo"]=snapshot(s)
    s.pop("redo",None)
    if action=="research":
        network.pay(s,cost,tech=tech)
        before=value(s,k)
        if current:
            s.setdefault("researchLevels",{})[str(k)]=target
        else:
            s["research"].append(k)
        if k in (3,12):
            delta=value(s,k)-before
            for p in s["places"]:
                if k==3 or p["hub"]:
                    p["cap"]+=delta
        for line in s["lines"]:
            line["research"]=list(s["research"])
            line["seatBonus"]=seats(s,line["express"])
    elif action=="river":
        require(s["mode"]=="sandbox" and not s["lines"] and len(s["water"])<16,"请在自由模式铺轨前画河。")
        pts=d.get("points")
        require(isinstance(pts,list) and 2<=len(pts)<=60,"请拖动画一条河。")
        for p in pts:
            require(isinstance(p,list) and len(p)==2,"河道无效。")
            integer(p[0],0,1000)
            integer(p[1],0,660)
        x,y=pts[0]
        dx,dy=pts[-1][0]-x,pts[-1][1]-y
        length=hypot(dx,dy)
        require(length>40,"河道太短。")
        s["water"].append([[round(a-dy*k/length),round(b+dx*k/length)]
                           for k in (14,-14) for a,b in (pts if k>0 else reversed(pts))])
        require(not any(wet(s,p["x"],p["y"]) for p in s["places"]),"请绕开站点。")
    elif action=="event":
        require(s["mode"]=="sandbox" and d.get("event") in EVENTS, "请在自由模式选择活动。")
        require(not s["event"] and not s["notice"],"请等待本次事件结束。")
        require(s["lines"] or d["event"] not in ("列车故障","车站关闭","暴雨限速","线路维修"),"请先建线。")
        s.update(events=True,nextEvent=s["t"]+16,forced=d["event"],notice=None)
    else:
        require(action!="remove" or s["mode"]!="extreme","极限模式不能拆线。")
        network.edit(s,d)
    s["version"]+=1


def questions(s, network):
    l=s["lines"][0]
    seats=network.capacity(l)
    return [("第一条线路共设多少站？",len(l["stops"])),
            (f"每列可载 {seats} 人，{l['count']} 列最多载多少人？",seats*l["count"]),
            (f"按设定间隔 {l['gap']} 秒发车，首班至第 5 班隔多少秒？",4*l["gap"]),
            ("只用第一条线路，从首站到末站最少经过几个区间？",len(l["stops"])-1)]
