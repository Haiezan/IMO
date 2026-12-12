"""Read one consistent household snapshot from the authenticated student's records."""
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, timedelta
import json
from math import isqrt

from admin_console import rows
from family_growth import CATEGORIES, PAGE_SIZE, point_scale, require, scheduled
from reward_wallet import account_snapshot
import family_shop


BADGES = (
    ("first", "迈出第一步", "全部", 1), ("ten", "十次小进步", "全部", 10),
    ("reading", "书页伙伴", "reading", 3), ("math", "数学观察员", "math", 3),
    ("chore", "家庭小帮手", "chore", 10), ("sport", "运动小将", "sport", 3),
    ("music", "旋律收藏家", "music", 3), ("art", "小小创作者", "art", 3),
    ("habit", "自己的小习惯", "habit", 5), ("english", "英语表达家", "english", 3),
    ("chinese", "文字发现者", "chinese", 3), ("custom", "探索新事物", "custom", 3),
)


def dates(start, end):
    return [(start+timedelta(days=i)).isoformat() for i in range((end-start).days+1)]


def page_number(params, key):
    value = str(params.get(key, 1))
    require(value.isascii() and value.isdigit() and len(value) <= 7 and int(value) >= 1, "页码无效。")
    return int(value)


def checkin_rows(db, sql, args):
    records = rows(db, sql, args)
    for record in records:
        terms=record.pop("dayPrice",None)
        if terms:
            record.update(json.loads(terms))
        for field in ("ai", "parent"):
            if record[field] is not None:
                record[field] = json.loads(record[field])
    return records


def planned_tasks(db, owner, days):
    from growth_budget import category_rates,daily_price
    templates = rows(db,"""SELECT id,owner,title,condition,category,difficulty,minutes,points,
        contractPoints,contractXp,contractStars,review,startDay,repeat,archivedOn,
        growthPolicy,settlementSource,priority,separateWork,linkedGoal,coalesce(contractXp,points) AS xp
        FROM family_tasks WHERE owner=? AND startDay<=? AND
        ((archivedOn IS NULL OR archivedOn>=?) AND (repeat='daily' OR startDay>=?)
         OR EXISTS(SELECT 1 FROM family_checkins WHERE task=family_tasks.id AND day BETWEEN ? AND ?))
        ORDER BY id""",(owner,days[-1],days[0],days[0],days[0],days[-1]))
    records = checkin_rows(db,"""SELECT c.task,c.day,c.status,c.note,c.version,c.ai,c.parent,m.mime AS mediaType
        FROM family_checkins c JOIN family_tasks t ON t.id=c.task
        LEFT JOIN family_media m ON m.task=c.task AND m.day=c.day
        WHERE t.owner=? AND c.day BETWEEN ? AND ?""",(owner,days[0],days[-1]))
    by_key = {(r["task"],r["day"]):r for r in records}
    slots = {(r["task"],r["day"]):r for r in rows(db,"""SELECT task,day,grade,points,xp,outcome
        FROM growth_family_slots WHERE owner=? AND day BETWEEN ? AND ?""",(owner,days[0],days[-1]))}
    result = []
    cats=category_rates(db,owner)
    quotes={ref:json.loads(terms) for ref,terms in db.execute("""SELECT ref,terms FROM activity_reward_terms
        WHERE owner=? AND source='family_day' AND substr(ref,-10) BETWEEN ? AND ?""",(owner,days[0],days[-1]))}
    for day in days:
        for task in templates:
            record = by_key.get((task["id"],day))
            if record or scheduled(task,day):
                paid=daily_price(db,task,day,existing=bool(record),quotes=quotes,categories=cats)
                slot=slots.get((task["id"],day),{})
                if slot and slot["outcome"]!="reserved" or task["settlementSource"] in ("subject","record"):
                    paid=dict(points=0,xp=0,stars=0)
                result.append({**task,**paid,"day":day,"status":"open","note":"","mediaType":None,"version":0,
                               "ai":None,"parent":None,**(record or {}),**slot})
    return result


def progress_data(db, owner, trend_days, day):
    counts = Counter()
    first_dates = {}
    distribution = Counter()
    active_days = set()
    trend = {d:{"day":d,"completed":0,"minutes":0,"xp":0} for d in trend_days}
    records = db.execute("""SELECT c.approvedOn,c.day,t.category,count(*),sum(t.minutes)
        FROM family_tasks t JOIN family_checkins c ON c.task=t.id WHERE t.owner=? AND c.status='approved'
        GROUP BY c.approvedOn,c.day,t.category ORDER BY c.approvedOn,c.day,t.category""",(owner,))
    for approved, completed, category, count, minutes in records:
        counts["全部"] += count
        counts[category] += count
        active_days.add(completed)
        if completed in trend:
            point = trend[completed]
            point["completed"] += count
            point["minutes"] += minutes
            distribution[category] += count
        for key, _, group, target in BADGES:
            if key not in first_dates and counts[group] >= target:
                first_dates[key] = approved
    badges = []
    for key, title, group, target in BADGES:
        label = CATEGORIES.get(group, "家庭")
        badges.append(dict(key=key,title=title,category=label,target=target,progress=min(counts[group],target),
                           condition=f"累计完成 {target} 项{label}任务",unlockedOn=first_dates.get(key)))
    cursor = date.fromisoformat(day)
    if day not in active_days:
        cursor -= timedelta(days=1)
    streak = 0
    while cursor.isoformat() in active_days:
        streak += 1
        cursor -= timedelta(days=1)
    running, = db.execute("SELECT coalesce(sum(xp),0) FROM family_ledger WHERE owner=? AND day<?",
                          (owner,trend_days[0])).fetchone()
    changes = dict(db.execute("""SELECT day,sum(xp) FROM family_ledger WHERE owner=? AND day BETWEEN ? AND ?
        GROUP BY day""",(owner,trend_days[0],trend_days[-1])))
    for day_key, point in trend.items():
        point["xp"] = changes.get(day_key,0)
        running += point["xp"]
        point["totalXp"] = running if day_key <= day else None
        point["level"] = level_progress(running)[0] if day_key <= day else None
    return list(trend.values()), badges, streak, dict(distribution)


def level_progress(xp):
    # Each of the first four levels adds 30 XP to its width; later stages take 150 each.
    if xp >= 300:
        completed = (xp-300)//150
        start = 300 + completed*150
        return 5 + completed, start, start+150
    level = (1+isqrt(1+4*(xp//15)))//2
    return level, 15*(level-1)*level, 15*level*(level+1)


def overview(db, owner, params, day, parent):
    current = date.fromisoformat(day)
    period = params.get("period","today")
    require(period in ("today","week","month"), "请选择今天、本周或本月。")
    start = current
    end = current
    if period == "week":
        start = current-timedelta(days=current.weekday())
        end = start+timedelta(days=6)
    if period == "month":
        start = current.replace(day=1)
        end = current.replace(day=monthrange(current.year,current.month)[1])
    days = dates(start,end)
    tasks = planned_tasks(db,owner,days)
    today_tasks = [t for t in tasks if t["day"] == day]
    trend_days = dates(current-timedelta(days=6),current) if period == "today" else days
    trend, badges, streak, distribution = progress_data(db,owner,trend_days,day)
    from english_engine import badges as english_badges
    badges.extend(english_badges(db, owner))
    balance=account_snapshot(db,owner)
    points,xp=balance["points"],balance["xp"]
    level, level_start, next_level = level_progress(xp)
    ledger_page = page_number(params,"ledgerPage")
    ledger_total, = db.execute("SELECT count(*) FROM family_ledger WHERE owner=?",(owner,)).fetchone()
    entries = rows(db,"""SELECT id,day,grade,title,reason,points,xp,stars FROM family_ledger WHERE owner=?
        ORDER BY id DESC LIMIT ? OFFSET ?""",(owner,PAGE_SIZE,(ledger_page-1)*PAGE_SIZE))
    summary = dict(points=points,xp=xp,level=level,levelStart=level_start,nextLevel=next_level,
                   streak=streak,completedToday=sum(t["status"]=="approved" for t in today_tasks),plannedToday=len(today_tasks))
    result = dict(today=day,period=period,summary=summary,tasks=tasks,trend=trend,achievements=badges,
                  distribution=distribution,ledger=entries,ledgerPage=ledger_page,ledgerTotal=ledger_total)
    result.update(family_shop.snapshot(db,owner,params,day,points,balance["stars"],
                  pending_only=parent and params.get("redemptionScope")=="pending"))
    if parent:
        from growth_budget import trial_active
        result["growthPolicy"] = "B1" if trial_active(db,owner,day) else "A"
        if result["growthPolicy"]=="B1":
            result["subjectGoals"]=rows(db,"""SELECT id,domain,purpose,day FROM growth_learning_goals
                WHERE owner=? AND day=? AND state!='cancelled' AND NOT EXISTS
                (SELECT 1 FROM family_tasks WHERE owner=? AND linkedGoal=growth_learning_goals.id)
                ORDER BY id""",(owner,day,owner))
            from growth_budget import subject_category
            for goal in result["subjectGoals"]:
                goal["category"],goal["subjectLabel"]=subject_category(db,goal["id"],goal["domain"])
        result["pointScale"] = point_scale(db, owner)
        from growth_budget import category_rates
        result["categoryRates"]=category_rates(db,owner)
        result["plans"] = rows(db,"""SELECT id,title,condition,difficulty,
            CASE WHEN settlementSource IN ('household','contribution') THEN coalesce(contractPoints,points) ELSE 0 END AS points,
            contractStars AS stars,
            minutes,review,category,startDay,repeat,growthPolicy,settlementSource,priority,separateWork,linkedGoal,coalesce(contractXp,points) AS xp
            FROM family_tasks WHERE owner=? AND archivedOn IS NULL AND (repeat='daily' OR startDay>=?)
            ORDER BY startDay,id""",(owner,day))
        today_prices={t["id"]:{k:t[k] for k in ("points","xp","stars")} for t in today_tasks}
        for plan in result["plans"]:
            plan.update(today_prices.get(plan["id"],{}))
        review_page = page_number(params,"reviewPage")
        checkin_select = """SELECT t.id task,t.title,t.condition,coalesce(s.points,t.contractPoints,t.points) AS points,
            coalesce(s.xp,t.contractXp,t.points) AS xp,CASE WHEN s.outcome IS NULL OR s.outcome='reserved'
            THEN t.contractStars ELSE 0 END AS stars,q.terms AS dayPrice,t.separateWork,t.linkedGoal,c.day,c.status,
            c.note,c.version,c.ai,c.parent,m.mime AS mediaType"""
        checkin_from = """ FROM family_tasks t JOIN family_checkins c ON c.task=t.id
            LEFT JOIN family_media m ON m.task=c.task AND m.day=c.day
            LEFT JOIN growth_family_slots s ON s.task=c.task AND s.day=c.day
            LEFT JOIN activity_reward_terms q ON q.owner=t.owner AND q.source='family_day' AND q.ref=(t.id||':'||c.day)
            WHERE t.owner=?"""
        pending_from = checkin_from + " AND c.status='pending'"
        result["pending"] = checkin_rows(db,checkin_select+pending_from+
                                 " ORDER BY c.day,t.id LIMIT ? OFFSET ?",(owner,PAGE_SIZE,(review_page-1)*PAGE_SIZE))
        result["reviewTotal"], = db.execute("SELECT count(*)"+pending_from,(owner,)).fetchone()
        if params.get("checkinScope") == "all":
            reviewed_from = checkin_from + " AND c.status IN ('approved','rejected')"
            total, = db.execute("SELECT count(*)"+reviewed_from, (owner,)).fetchone()
            page = min(page_number(params, "checkinPage"), max(1, (total+PAGE_SIZE-1)//PAGE_SIZE))
            result.update(checkinTotal=total, checkinPage=page)
            result["checkins"] = checkin_rows(db, checkin_select+reviewed_from+
                " ORDER BY c.day DESC,t.id DESC LIMIT ? OFFSET ?", (owner,PAGE_SIZE,(page-1)*PAGE_SIZE))
    return result
