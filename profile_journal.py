"""Private learning preferences and milestones projected from dated family records."""
from collections import defaultdict
from datetime import date, timedelta
import json
import re

import growth_awards
import growth_journey
from family_growth import require
from family_overview import level_progress

SCHEMA = """
CREATE TABLE IF NOT EXISTS profile_personalization(
 owner TEXT PRIMARY KEY REFERENCES users(id), background TEXT NOT NULL DEFAULT '',
 skin TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT 'math', quantity INTEGER NOT NULL DEFAULT 5,
 review TEXT NOT NULL DEFAULT 'standard', rate TEXT NOT NULL DEFAULT '0.94', reminder TEXT NOT NULL DEFAULT '');
"""
LOOKS = {"background":{"ridge":("青山清晨","⛰"),"orbit":("星空航线","✧")},
         "skin":{"forest":("森林绿","♧"),"ocean":("海洋蓝","≈")}}
DEFAULTS = ("","","math",5,"standard","0.94","")
FIELDS = ("background","skin","subject","quantity","review","rate","reminder")


def read(db,uid):
    row=db.execute("SELECT background,skin,subject,quantity,review,rate,reminder FROM profile_personalization WHERE owner=?",(uid,)).fetchone()
    return dict(zip(FIELDS,row or DEFAULTS))


def save(db,uid,action,data):
    db.execute("INSERT OR IGNORE INTO profile_personalization(owner) VALUES(?)",(uid,))
    if action in LOOKS:
        item=data.get("item")
        require(isinstance(item,str) and (not item or item in LOOKS[action]),"请选择衣柜中的装扮。")
        db.execute(f"UPDATE profile_personalization SET {action}=? WHERE owner=?",(item,uid))
        return
    prefs=data.get("preferences")
    require(isinstance(prefs,dict) and set(prefs)==set(FIELDS[2:]),"请检查学习偏好。")
    subject,quantity,review,rate,reminder=(prefs[k] for k in FIELDS[2:])
    require(subject in ("math","english","chinese") and type(quantity) is int and quantity in (3,5,10)
            and review in ("standard","due") and rate in ("0.72","0.94","1.1")
            and isinstance(reminder,str) and (not reminder or re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]",reminder)),
            "偏好选项无效，请重新选择。")
    db.execute("""UPDATE profile_personalization SET subject=?,quantity=?,review=?,rate=?,reminder=?
        WHERE owner=?""",(subject,quantity,review,rate,reminder,uid))


def timeline(db,uid,cursor,awards,math_events,end):
    if cursor is not None:
        require(isinstance(cursor,list) and len(cursor)==2 and isinstance(cursor[0],str)
                and growth_awards.valid_day(cursor[0],end) and isinstance(cursor[1],str)
                and 0<len(cursor[1])<=160,"请重新打开成长历程。")
    events=[]
    def add(day,key,title,source):
        if growth_awards.valid_day(day,end):
            events.append(dict(day=day,key=key,title=title,source=source))
    days=set()
    first_math={}
    sessions=defaultdict(dict)
    for day,qid,key in math_events:
        days.add(day)
        first_math[qid]=min(day,first_math.get(qid,day))
        if key.startswith(("daily-","topic-")):
            sessions[key][qid]=min(day,sessions[key].get(qid,day))
    dates=sorted(first_math.values())
    if dates:
        add(dates[0],"math-first","首次练习奥数原题","原题作答记录")
    if len(dates)>=100:
        add(dates[99],"math-100","练过 100 道不同的奥数原题","按原题编号去重")
    completed={}
    for key,raw in db.execute("""SELECT 'daily-'||substr(name,6),value FROM progress WHERE owner=? AND name LIKE 'plan:%' AND json_valid(value) AND json_type(value)='array'
        UNION ALL SELECT json_extract(value,'$.session.key'),json_extract(value,'$.session.ids') FROM progress
        WHERE owner=? AND name LIKE 'math-session:%' AND json_valid(value) AND json_type(value,'$.session.ids')='array' AND json_extract(value,'$.session.key') LIKE 'topic-%'""",(uid,uid)):
        if key not in sessions or not raw:
            continue
        ids=json.loads(raw)
        if isinstance(ids,list) and ids and all(isinstance(i,str) and i in sessions[key] for i in ids):
            finished=max(sessions[key][i] for i in ids)
            mode=key.split("-",1)[0]
            completed[mode]=min(finished,completed.get(mode,finished))
    for mode,day in completed.items():
        add(day,"complete-"+mode,"首次完成"+("每日奥数练习" if mode=="daily" else "奥数专项练习"),"已保存题单中的每道题均有作答")
    review_days=[]
    for day,reviewed in db.execute("""SELECT day,max(reviewed) FROM english_answers WHERE owner=? AND skipped=0
        AND correct IS NOT NULL GROUP BY day""",(uid,)):
        if growth_awards.valid_day(day,end):
            days.add(day)
            if reviewed:
                review_days.append(day)
    if review_days:
        add(min(review_days),"english-review","首次完成教材英语复习","已评且标记为复习的教材作答")
    for day, in db.execute("""SELECT DISTINCT coalesce(json_extract(review,'$.completedOn'),day) FROM oral_lessons
        WHERE owner=? AND review IS NOT NULL UNION SELECT c.day FROM family_checkins c JOIN family_tasks t ON t.id=c.task
        WHERE t.owner=? AND c.status='approved' AND t.category IN ('reading','chinese','math','english')""",(uid,uid)):
        if growth_awards.valid_day(day,end):
            days.add(day)
    if days:
        add(min(days),"first","最早的学习足迹","现存可核对的学习记录")
    previous=None
    reached=set()
    streak=0
    for day in sorted(days):
        d=date.fromisoformat(day)
        streak=streak+1 if previous and (d-previous).days==1 else 1
        if streak in (7,30) and streak not in reached:
            add(day,"streak-"+str(streak),f"首次连续学习 {streak} 天","同一业务日只计一次")
            reached.add(streak)
        previous=d
    xp=0
    peak=1
    for day,delta in db.execute("SELECT day,sum(xp) FROM family_ledger WHERE owner=? GROUP BY day ORDER BY day",(uid,)):
        if not growth_awards.valid_day(day,end):
            if delta and (not isinstance(day,str) or day<=end):
                break
            continue
        xp+=delta
        level=level_progress(max(xp,0))[0]
        if level>peak:
            add(day,"level-"+str(level),f"成长等级达到 Lv. {level}","按当日累计经验和既有等级曲线核对")
            peak=level
    for award in awards:
        if award["unlockedOn"]:
            add(award["firstEarned"],"badge-"+award["key"],"获得「"+award["title"]+"」","成长勋章首次获得记录")
    from profile_collection import ITEMS
    for item,day in db.execute("SELECT item,day FROM profile_grants WHERE owner=?",(uid,)):
        if item in ITEMS:
            add(day,"grant-"+item,"获得「"+ITEMS[item][1]+"」","个人装扮授予记录")
    for ident,kind,day in db.execute("SELECT id,kind,ended FROM growth_goals WHERE owner=? AND state='complete'",(uid,)):
        add(day,"goal-"+str(ident),"完成自选挑战 · "+growth_journey.GOALS.get(kind,"学习目标"),"已完成的成长目标")
    events.sort(key=lambda e:(e["day"],e["key"]),reverse=True)
    if cursor:
        events=[e for e in events if (e["day"],e["key"])<tuple(cursor)]
    batch=events[:10]
    weeks=[]
    for i in range(4):
        last=date.fromisoformat(end)-timedelta(days=7*(3-i))
        start=(last-timedelta(days=6)).isoformat()
        weeks.append(dict(start=start,end=last.isoformat(),days=sum(start<=d<=last.isoformat() for d in days)))
    return dict(events=batch,next=[batch[-1]["day"],batch[-1]["key"]] if len(events)>len(batch) else None,weeks=weeks)
