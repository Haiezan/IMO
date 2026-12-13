"""Shared-clock typing races, pursuit and individual IME practice.

games.command serializes room transitions. Clients supply sequenced text, never
distance, outcome or wallet credit. Neither input nor lesson body is persisted.
"""
import hashlib
import json
import re
import secrets
import time

import game_time
from park_rules import require

SCHEMA = """
CREATE TABLE IF NOT EXISTS chase_matches(
 id TEXT PRIMARY KEY, code TEXT NOT NULL, phase TEXT NOT NULL, updated REAL NOT NULL, body TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS chase_invite ON chase_matches(code) WHERE phase='wait';
CREATE INDEX IF NOT EXISTS chase_active ON chase_matches(phase,updated);
CREATE TABLE IF NOT EXISTS chase_scores(
 owner TEXT NOT NULL REFERENCES users(id), match TEXT NOT NULL, finished REAL NOT NULL, stats TEXT NOT NULL,
 PRIMARY KEY(owner,match));
CREATE INDEX IF NOT EXISTS chase_score_time ON chase_scores(owner,finished DESC);
"""
COURSES = {"keys":"fjfj jjff fjjf asdf jkl fdsa jkl ",
           "words":"cat book blue dog apple fish milk red bird rain desk happy school sun park "}
STEP = .05
HAN = re.compile(r"[\u3400-\u9fff\uf900-\ufaff\U00020000-\U000323af]")
PUNCT = str.maketrans(",.!?:;()", "，。！？：；（）")


def books(db, uid):
    import chinese_catalog as catalog
    import chinese_learning as learning
    cfg = learning.settings(db, uid)
    rows = [dict(id=b["id"], title=b["title"], grade=b["grade"], term=b["term"], revision=b["revision"])
            for b in catalog.library(db) if 1 <= b["grade"] <= 6 and (not cfg["book"] or cfg["book"] == b["id"])]
    return sorted(rows, key=lambda b: (b["grade"],b["term"],b["title"]))


def lessons(db, uid, ref):
    import chinese_catalog as catalog
    import chinese_learning as learning
    import chinese_units
    key = catalog.identifier(ref.get("book"))
    revision = catalog.published(db, key)
    require(revision == ref.get("revision"), "教材已更新，请重新选择。")
    book = catalog.lookup(db, key, revision)
    require(1 <= book["grade"] <= 6, "请选用小学教材。")
    path = chinese_units.index_path(db, key)
    if path and path.is_file():
        for u in chinese_units.sections(db, uid, ref):
            for lesson in u["lessons"]:
                if lesson["paragraphs"]:
                    yield u["title"], str(lesson["first"]), lesson
    else:
        allowed = {l["id"] for l in learning.allowed(db, uid, book)}
        for u in book["units"]:
            for l in u["lessons"]:
                if l["id"] in allowed:
                    yield u["title"], l["id"], catalog.readable_lesson(db, book, l)


def passage(db, uid, ref):
    lesson = next((l for _, key, l in lessons(db, uid, ref) if key == ref.get("lesson")), None)
    require(lesson, "这篇课文不在可学范围，请换一篇。")
    def clean(s):
        s = re.sub(r"\s+", "", s).translate(PUNCT)
        return s if ref.get("punct") else "".join(HAN.findall(s))
    lines = [clean(p) for p in lesson["paragraphs"] if HAN.search(p)]
    part = ref.get("part", 0)
    require(lines and type(part) is int and 0 <= part <= len(lines), "没有可练习的文字，请更换段落。")
    text = lines[part-1] if part else "".join(lines)
    require(len(text) <= 30000, "课文较长，请分段练习。")
    return lesson["title"] + (f" · 第 {part} 段" if part else ""), text


def material(db, uid, room):
    if room["course"] != "zh":
        return COURSES[room["course"]]
    _, text = passage(db, uid, room["ref"])
    require(hashlib.sha256(text.encode()).hexdigest() == room["digest"], "课文已变更，请重新开局。")
    return text


def store(db, r, now):
    db.execute("""INSERT INTO chase_matches VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        phase=excluded.phase,updated=excluded.updated,body=excluded.body""",
        (r["id"], r["code"], r["phase"], now, json.dumps(r, separators=(",",":"))))


def clock(db, r, stop=False):
    for p in r["players"]:
        game_time.pulse(db, p["uid"], p["client"], stop=stop, source=(p["grade"],r["id"]), stop_room=stop)


def rank(r, p):
    return 1 + sum(q["pos"] > p["pos"] for q in r["players"])


def close(db, r, reason, winner=-1):
    if r["phase"] == "done":
        return
    clock(db, r, True)
    r.update(phase="done",reason=reason,winner=winner)
    for i,p in enumerate(r["players"]):
        if not p["ok"]+p["errors"]:
            continue
        stats = dict(mode=r["mode"], title=r["title"], course=r["course"], role=p["role"],
                     correct=p["ok"], errors=p["errors"], seconds=round(r["elapsed"],2),
                     rank=rank(r,p), won=i==winner, players=len(r["players"]), combo=p["best"],
                     inputMode=p["input"], reason=reason, day=game_time.status(db,p["uid"])["day"])
        db.execute("INSERT OR IGNORE INTO chase_scores VALUES(?,?,?,?)",
                   (p["uid"],r["id"],time.time(),json.dumps(stats)))


def pause(db, r, now):
    r.update(phase="paused",until=now+60)
    clock(db, r, True)
    for p in r["players"]:
        p["ready"]=False


def advance(db, r, now):
    phase, seats = r["phase"], r["players"]
    if phase=="done":
        return
    age=now-min(p["seen"] for p in seats)
    if age>60 or now>r["until"]:
        return close(db,r,"房间已超时")
    if phase in ("wait","paused","ready"):
        for p in seats:
            if now-p["seen"]>5:
                p["ready"]=False
        return
    if age>5:
        return pause(db,r,now)
    if now<r["tick"]:
        return
    if any(game_time.status(db,p["uid"],now)["remainingSeconds"]==0 for p in seats):
        return close(db,r,"有同学的家庭游戏时间已用完")
    clock(db,r)
    steps=int((now-r["tick"])/STEP)
    for _ in range(steps):
        r["tick"]+=STEP
        r["elapsed"]+=STEP
        for p in seats:
            # Recent correct input powers a decaying drive, capped independently of polling rate.
            p["power"]*=.975
            target=min(11,p["power"]*(1+min(.25,p["combo"]*.012)))
            p["speed"]+=max(-.38,min(.34,(target-p["speed"])*.15))
            p["pos"]+=STEP*p["speed"]
        if r["mode"]=="duel":
            officer=0 if seats[0]["role"]=="police" else 1
            if seats[1-officer]["pos"]-seats[officer]["pos"]<=.8:
                return close(db,r,"警察成功抓捕",officer)
            if seats[1-officer]["pos"]>=r["distance"] or r["elapsed"]>=r["limit"]:
                return close(db,r,"小偷成功逃脱",1-officer)
        elif r["mode"]=="race":
            leader=max(p["pos"] for p in seats)
            if leader>=r["distance"] or r["elapsed"]>=r["limit"]:
                first=[i for i,p in enumerate(seats) if p["pos"]==leader]
                return close(db,r,"并列第一" if len(first)>1 else "冲线成功" if leader>=r["distance"] else "时间到，按距离排名",
                             first[0] if len(first)==1 else -1)


def active(db, uid, now):
    row=db.execute("""SELECT body FROM chase_matches WHERE phase!='done' AND EXISTS
        (SELECT 1 FROM json_each(body,'$.players') WHERE json_extract(value,'$.uid')=?) LIMIT 1""",(uid,)).fetchone()
    if row:
        r=json.loads(row[0])
        advance(db,r,now)
        store(db,r,now)
        if r["phase"]!="done":
            return r


def create(db, uid, d, now):
    mode,course=d.get("mode"),d.get("course")
    require(mode in ("race","duel","solo") and course in ("zh","words","keys"),"请选择玩法和内容。")
    require(mode!="solo" or course=="zh","请先选择课文。")
    distance=d.get("distance",100)
    require(type(distance) is int and distance in (50,100,200,400) and d.get("map") in ("city","forest","snow","park","desert","future"),"请选择赛道。")
    code=f"{secrets.randbelow(1000000):06d}"
    while db.execute("SELECT 1 FROM chase_matches WHERE phase='wait' AND code=?",(code,)).fetchone():
        code=f"{secrets.randbelow(1000000):06d}"
    r=dict(id=secrets.token_hex(16),code=code,mode=mode,course=course,map=d["map"],distance=distance,
           phase="ready" if mode=="solo" else "wait",until=now+600,elapsed=0,players=[],
           title="基准键位" if course=="keys" else "英语单词",limit=max(90,distance*2))
    if course=="zh":
        ref={k:d.get(k) for k in ("book","revision","lesson","part","punct")}
        require(type(ref["punct"]) is bool,"请确认标点设置。")
        title,text=passage(db,uid,ref)
        r.update(ref=ref,title=title,digest=hashlib.sha256(text.encode()).hexdigest())
    return r


def appearance(db, uid, skin):
    if skin in ("fox","bunny","panda","tiger","dragon","detective"):
        return skin
    if skin in ("sport","robot"):
        from speed_chase import profiles
        if profiles(db,uid)["coins"] >= (10 if skin=="sport" else 30):
            return skin
    return "classic"


def add(db,r,uid,grade,client,d,now):
    i=len(r["players"])
    require(i < (4 if r["mode"]=="race" else 2),"房间已满。")
    role="police" if i%2==0 else "thief"
    if r["mode"]=="duel":
        if not i:role="thief" if d.get("role")=="thief" else "police"
        else:role="police" if r["players"][0]["role"]=="thief" else "thief"
    row=db.execute("SELECT nickname FROM student_profiles WHERE owner=?",(uid,)).fetchone()
    name=(row and row[0]) or "探索伙伴"
    r["players"].append(dict(uid=uid,grade=grade,client=client,name=name,role=role,skin=appearance(db,uid,d.get("skin")),
        input="touch" if d.get("inputMode")=="touch" else "keyboard",seen=now,ready=False,
        pos=12 if r["mode"]=="duel" and role=="thief" else 0,speed=0,power=0,seq=0,combo=0,best=0,ok=0,errors=0))
    game_time.visit(db,uid,grade,"chase")


def command(db,uid,grade,d,allowed):
    now=time.time()
    cmd=d.get("cmd")
    require(cmd in ("books","lessons","history","create","join","resume","poll","ready","pause","leave","finish"),"请选择有效的房间操作。")
    if cmd=="books":
        return dict(books=books(db,uid))
    if cmd=="lessons":
        return dict(lessons=[dict(unit=u,key=k,title=l["title"],parts=sum(bool(HAN.search(s)) for s in l["paragraphs"]))
            for u,k,l in lessons(db,uid,d) if any(HAN.search(s) for s in l["paragraphs"])])
    if cmd=="history":
        rows=db.execute("SELECT stats FROM chase_scores WHERE owner=? ORDER BY finished DESC LIMIT 50",(uid,))
        return dict(history=[json.loads(v) for v, in rows])
    client=d.get("parkClient")
    require(isinstance(client,str) and 0<len(client)<=80,"请重新进入游戏。")
    initial=cmd in ("create","join","resume")
    if initial:
        game_time.allow_next(db,uid)
        require(allowed(),"请先完成当天练习。")
        db.execute("DELETE FROM chase_matches WHERE updated<?",(now-86400,))
        r=active(db,uid,now)
        if cmd=="resume":
            require(r,"没有可恢复的房间。")
        else:
            require(not r,"已有进行中的房间，请先恢复或退出。")
            if cmd=="create":
                r=create(db,uid,d,now)
            else:
                code=d.get("code")
                require(isinstance(code,str) and re.fullmatch("[0-9]{6}",code),"请输入六位房间码。")
                row=db.execute("SELECT body FROM chase_matches WHERE code=? AND phase='wait'",(code,)).fetchone()
                require(row,"房间不存在或已开跑。")
                r=json.loads(row[0])
                advance(db,r,now)
                require(r["phase"]=="wait","该房间已过期。")
            add(db,r,uid,grade,client,d,now)
    else:
        require(isinstance(d.get("id"),str),"房间编号无效。")
        row=db.execute("SELECT body FROM chase_matches WHERE id=?",(d["id"],)).fetchone()
        require(row,"房间已过期。")
        r=json.loads(row[0])
    seats=r["players"]
    me=next((i for i,p in enumerate(seats) if p["uid"]==uid and p["grade"]==grade),None)
    require(me is not None,"你不在该房间。")
    p=seats[me]
    if cmd=="resume":
        if r["phase"]=="play":pause(db,r,now)
        p.update(client=client,ready=False)
    require(p["client"]==client,"已在另一页面接管房间。")
    advance(db,r,now)
    p["seen"]=now
    text=material(db,uid,r) if initial else None
    keys=d.get("keys","")
    require(isinstance(keys,str) and len(keys)<=64,"请分次输入。")
    if r["phase"]!="done":
        if cmd=="leave":
            if r["phase"]=="wait" and me:
                seats.pop(me)
                store(db,r,now)
                return dict(left=True)
            close(db,r,"玩家离开，本局结束")
        elif cmd=="pause" and r["phase"] in ("play","ready"):
            pause(db,r,now)
        elif cmd=="ready" and r["phase"] in ("wait","paused"):
            game_time.allow_next(db,uid)
            material(db,uid,r)
            p["ready"]=bool(d.get("ready"))
            if all(q["ready"] for q in seats) and (len(seats)>=2 or r["mode"]=="solo"):
                r.update(phase="play",tick=now+3,until=now+7200)
        elif cmd=="finish" and r["mode"]=="solo":
            close(db,r,"本次练习收尾")
        elif cmd=="poll" and keys and (r["phase"]=="ready" or r["phase"]=="play" and now>=r["tick"]):
            seq=d.get("seq")
            require(type(seq) is int and 0<seq<=p["seq"]+1,"请重新同步输入。")
            if seq>p["seq"]:
                line=material(db,uid,r)
                if r["phase"]=="ready":
                    game_time.allow_next(db,uid)
                    r.update(phase="play",tick=now,until=now+7200)
                    clock(db,r)
                require(p["ok"]+p["errors"]+len(keys)<=64+30*r["elapsed"],"请输入实际练习内容。")
                p["seq"]=seq
                for key in keys:
                    if key==line[p["ok"]%len(line)]:
                        p["ok"]+=1
                        p["combo"]+=1
                        p["best"]=max(p["best"],p["combo"])
                        p["power"]=min(11,p["power"]+(3 if r["course"]=="zh" else 1.6))
                        if r["mode"]=="solo" and p["ok"]==len(line):
                            close(db,r,"课文练习完成",me)
                            break
                    else:
                        p["combo"]=0
                        p["errors"]+=1
                        p["power"]*=.65
    store(db,r,now)
    result={k:r.get(k) for k in ("id","code","map","mode","title","course","phase","elapsed","distance","limit","reason","winner")}
    result.update(me=me,seq=p["seq"],countdown=max(0,r.get("tick",now)-now),players=[
        dict({k:q[k] for k in ("name","role","ready","ok","errors","best","combo","speed","pos","input")},
             skin=q.get("skin","classic")) for q in seats])
    if initial:
        result.update(text=text, punct=r.get("ref",{}).get("punct",False))
    return result
