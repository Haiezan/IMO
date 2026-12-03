"""Household task contracts, immutable daily reservations, and their read-only budget preview."""
from datetime import date, timedelta

from admin_console import rows
import activity_rewards as awards
from family_growth import POINTS, current_grade, date_value, integer, require, scheduled, text_value


DAILY_POINTS = 15
DAILY_XP = None
SOURCES = ("household","contribution","subject","record")
PAID_SOURCES = ("household","contribution")
STUDY_CATEGORIES = ("chinese","reading","math","english","custom")


def initialize(db):
    existing = {r[1] for r in db.execute("PRAGMA table_info(family_tasks)")}
    for key,spec in {
        "growthPolicy":"TEXT NOT NULL DEFAULT 'A'", "settlementSource":"TEXT NOT NULL DEFAULT 'household'",
        "priority":"INTEGER NOT NULL DEFAULT 30 CHECK(priority BETWEEN 1 AND 30)",
        "contractXp":"INTEGER CHECK(contractXp>=0)", "contractPoints":"INTEGER CHECK(contractPoints>=0)",
        "contractStars":"INTEGER NOT NULL DEFAULT 0",
        "evidenceOrigin":"TEXT", "separateWork":"TEXT", "linkedGoal":"TEXT",
    }.items():
        if key not in existing:
            db.execute(f"ALTER TABLE family_tasks ADD COLUMN {key} {spec}")
    old=db.execute("SELECT sql FROM sqlite_master WHERE name='growth_family_slots'").fetchone()
    migrate=old and "xp BETWEEN 0 AND 15" in old[0]
    if migrate:
        db.execute("ALTER TABLE growth_family_slots RENAME TO growth_family_slots_old")
    db.execute("""CREATE TABLE IF NOT EXISTS growth_family_slots(
        task INTEGER NOT NULL REFERENCES family_tasks(id), day TEXT NOT NULL, owner TEXT NOT NULL REFERENCES users(id),
        grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 8), points INTEGER NOT NULL CHECK(points BETWEEN 0 AND 15),
        xp INTEGER NOT NULL CHECK(xp>=0), outcome TEXT NOT NULL, PRIMARY KEY(task,day))""")
    if migrate:
        db.execute("INSERT INTO growth_family_slots SELECT * FROM growth_family_slots_old")
        db.execute("DROP TABLE growth_family_slots_old")
    db.execute("CREATE INDEX IF NOT EXISTS growth_family_slot_day ON growth_family_slots(owner,day)")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS growth_family_goal ON family_tasks(owner,linkedGoal) WHERE linkedGoal IS NOT NULL")


def trial_active(db,owner,day):
    from growth_trial import is_active
    return is_active(db,owner,day)


def sync_subject(db,owner,goal):
    """A trusted subject result mirrors a completion with no family payment or second review."""
    db.execute("""INSERT INTO family_checkins(task,day,status,note,version,approvedOn)
        SELECT t.id,g.day,'approved','已由关联的学科学习目标确认。',1,g.day
        FROM family_tasks t JOIN growth_learning_goals g ON g.id=t.linkedGoal AND g.owner=t.owner
        WHERE g.owner=? AND g.id=? AND g.state='earned' AND t.growthPolicy='B1'
        AND t.settlementSource='subject' AND (t.archivedOn IS NULL OR t.archivedOn>g.day)
        ON CONFLICT(task,day) DO NOTHING""",(owner,goal))


def subject_category(db,goal,domain):
    if domain in ("original","english"):
        return ("math","奥数原题") if domain=="original" else ("english","教材英语")
    if domain!="basic":
        return None,None
    from basic_grading import STABLE, DAILY
    labels={"math":("math","基础数学"),"zh":("chinese","基础语文"),
            "en":("english","基础英语"),"life":("habit","生活常识")}
    codes=set()
    for item, in db.execute("SELECT item FROM growth_learning_items WHERE goal=?",(goal,)):
        match=STABLE.fullmatch(item)
        codes.add(match[1] if match else "math" if DAILY.fullmatch(item) else None)
    return labels.get(codes.pop(),(None,None)) if len(codes)==1 else (None,None)


def evidence_terms(db,owner,task,terms,source):
    origin = terms.get("evidenceOrigin") or None
    separate = text_value(terms,"separateWork",160,optional=True)
    linked = text_value(terms,"linkedGoal",64,optional=True)
    require(origin in (None,"platform","paper","separate","routine"),"请选择有效的成果类型。")
    if linked:
        require(source=="subject" and origin in (None,"platform"),"已关联学科目标的成果只能由学科结算。")
        goal = db.execute("""SELECT domain,day FROM growth_learning_goals WHERE id=? AND owner=?
            AND state!='cancelled'""",(linked,owner)).fetchone()
        require(goal,"未找到这个孩子可关联的目标。",404)
        require(goal[1]==task["startDay"] and task["repeat"]=="once"
                and task["category"]==subject_category(db,linked,goal[0])[0],
                "关联目标应为同一天、同学科的一次任务。")
        require(not db.execute("SELECT 1 FROM family_tasks WHERE owner=? AND linkedGoal=?",(owner,linked)).fetchone(),
                "这个目标已经关联到一项家庭任务。",409)
        origin="platform"
    if source in PAID_SOURCES:
        require(origin not in ("platform","paper"),"站内练习、口语课堂和纸笔答卷只能记录，不能再次领取家庭奖励。")
        if task["category"]=="english":
            from english_engine import editable_prefs
            cfg=editable_prefs(db,owner,current_grade(db,owner))
            require(cfg["cap"]>0 and any(cfg[k]>0 for k in ("firstPoints","reviewPoints","masterPoints")),
                    "英语奖励已关闭，可继续安排只记录的任务。",409)
        if task["category"] in STUDY_CATEGORIES or origin=="separate":
            require(origin=="separate" and separate and task["review"],
                    "学科或自定义奖励需要另有独立家庭作品，请写明成果并选择家长审核。")
        else:
            origin=origin or "routine"
    return origin, separate if origin=="separate" else None, linked or None


def agreed(task):
    return dict(points=task["points"] if task["contractPoints"] is None else task["contractPoints"],
                xp=task["points"] if task["contractXp"] is None else task["contractXp"],stars=task["contractStars"])


def category_rates(db,owner):
    return {key.removeprefix("family."):{k:v for k,v in zip(("points","xp","stars"),rates) if v is not None}
            for key,*rates in db.execute("""SELECT rule,points,xp,stars FROM household_reward_rules
                WHERE rule LIKE 'family.%'""")}


def daily_price(db,task,day,*,existing=False,lock=False,quotes=None,categories=None):
    base=agreed(task)
    if task["growthPolicy"]!="A" or task["repeat"]!="daily" or day==task["startDay"]:
        return base
    ref=f"{task['id']}:{day}"
    old=awards.saved(db,task["owner"],"family_day",ref) if quotes is None else quotes.get(ref)
    if old is not None:
        return old
    # An existing pending/approved record predates daily price snapshots and keeps its agreed terms.
    if existing:
        price=base
    elif categories is None:
        price=awards.price(db,task["owner"],"family."+task["category"],task["points"],task["points"])
    else:
        from reward_rules import priced
        price=priced(categories.get(task["category"],{}),task["points"],task["points"],0)
    if lock:
        awards.lock(db,task["owner"],"family_day",ref,price)
    return price


def day_plans(db,owner,day):
    return rows(db,"""SELECT t.*,EXISTS(SELECT 1 FROM family_checkins c WHERE c.task=t.id AND c.day=?) AS checked
        FROM family_tasks t WHERE t.owner=? AND t.startDay<=? AND
        ((t.archivedOn IS NULL OR t.archivedOn>?) AND (t.repeat='daily' OR t.startDay=?) OR
         EXISTS(SELECT 1 FROM family_checkins c WHERE c.task=t.id AND c.day=?))
        ORDER BY (t.growthPolicy!='A'),t.priority,t.id""",(day,owner,day,day,day,day))


def reservations(db, owner, day):
    """Keep previously promised slots. Then consider legacy commitments and sorted new agreements."""
    known = rows(db,"SELECT * FROM growth_family_slots WHERE owner=? AND day=?",(owner,day))
    by_task = {r["task"]:r for r in known}
    point_used = sum(r["points"] for r in known)
    plans = day_plans(db,owner,day)
    grade = current_grade(db,owner)
    legacy = {t["id"]:daily_price(db,t,day,existing=bool(t["checked"])) for t in plans if t["growthPolicy"]=="A"}
    for t in plans:
        if t["growthPolicy"] == "A":
            continue
        if t["id"] in by_task:
            continue
        p = agreed(t)["points"] if t["settlementSource"] in PAID_SOURCES else 0
        xp = t["contractXp"]
        outcome = "reserved" if t["settlementSource"] in PAID_SOURCES else t["settlementSource"]
        # An A assignment made after this contract (e.g. after returning to A) cannot reprice it.
        prior = [rate for task,rate in legacy.items() if task<t["id"]]
        if p and p+point_used+sum(a["points"] for a in prior)>DAILY_POINTS:
            outcome,p,xp = "over",0,0
        by_task[t["id"]] = dict(task=t["id"],day=day,owner=owner,grade=grade,points=p,xp=xp,outcome=outcome)
        point_used += p
    return by_task


def reserve_day(db, owner, day):
    slots = reservations(db,owner,day)
    db.executemany("""INSERT INTO growth_family_slots(task,day,owner,grade,points,xp,outcome)
        VALUES(:task,:day,:owner,:grade,:points,:xp,:outcome) ON CONFLICT(task,day) DO NOTHING""",slots.values())
    return slots


def sign(db, owner, task, terms, today, *, batch=False):
    active = trial_active(db,owner,today)
    presented = terms.get("growthPolicy")
    # Mixed rosters negotiate each child's active policy, with an owner-specific version in the request.
    if batch:
        policies = terms.get("growthPolicies",{})
        require(isinstance(policies,dict),"请核对每位孩子的奖励协议。")
        presented = policies.get(owner)
    require(presented in (None,"A","B1"),"奖励规则版本无效。")
    require((active and presented=="B1") or (not active and presented in (None,"A")),
            "孩子的奖励协议已更新，请刷新并核对分配。",409)
    r = rows(db,"SELECT * FROM family_tasks WHERE id=? AND owner=?",(task,owner))[0]
    if not active:
        rate=awards.price(db,owner,"family."+r["category"],r["points"],r["points"])
        db.execute("UPDATE family_tasks SET contractPoints=?,contractXp=?,contractStars=? WHERE id=?",
                   (rate["points"],rate["xp"],rate["stars"],task))
        return
    source = terms.get("settlementSource")
    require(source in SOURCES,"请为新任务选择家庭成果、学科结算或仅记录。")
    priority = integer({"priority":terms.get("priority",30)},"priority",1,30)
    origin,separate,linked=evidence_terms(db,owner,r,terms,source)
    p = r["points"] if source in PAID_SOURCES else 0
    xp = POINTS[r["difficulty"]-1] if source in PAID_SOURCES else 0
    if source=="contribution":
        require(r["repeat"]=="once" and r["review"]==1 and p in (3,5),
                "额外贡献应安排为一次、由家长审核，选择 3 或 5 分的档位。")
        xp = p
        start = date.fromisoformat(r["startDay"])
        monday = start-timedelta(days=start.weekday())
        conflict = db.execute("""SELECT 1 FROM family_tasks t WHERE t.owner=? AND t.settlementSource='contribution'
            AND t.startDay BETWEEN ? AND ? AND (t.archivedOn IS NULL OR
             EXISTS(SELECT 1 FROM growth_family_slots s WHERE s.task=t.id)) LIMIT 1""",
            (owner,monday.isoformat(),(monday+timedelta(days=6)).isoformat())).fetchone()
        require(not conflict,"这周已经为额外贡献留了名额，请选择其他周或只记录。",409)
    price=awards.price(db,owner,"family."+r["category"],p,xp) if source in PAID_SOURCES else dict(points=0,xp=POINTS[r["difficulty"]-1] if source=="record" else 0,stars=0)
    p,xp=price["points"],price["xp"]
    # family_tasks.points retains the inherited tier as a fallback for old clients and repeating A tasks.
    db.execute("""UPDATE family_tasks SET growthPolicy='B1',settlementSource=?,priority=?,contractXp=?,contractPoints=?,
        contractStars=?,evidenceOrigin=?,separateWork=?,linkedGoal=? WHERE id=?""",
        (source,priority,xp,p,price["stars"],origin,separate,linked,task))
    if p:
        require(p<=DAILY_POINTS,"这项任务超过单日预算，请先调整档位或选择仅记录。",409)
        # Future loads change only at a task's start or on a one-off task's day.
        days = {r["startDay"]}
        if r["repeat"]=="daily":
            days.update(d for d, in db.execute("""SELECT DISTINCT startDay FROM family_tasks
                WHERE owner=? AND archivedOn IS NULL AND startDay>=?""",(owner,r["startDay"])))
        for day in sorted(days):
            slots = reservations(db,owner,day)
            legacy=[daily_price(db,t,day,existing=bool(t["checked"])) for t in day_plans(db,owner,day)
                    if t["growthPolicy"]=="A"]
            legacy_p=sum(item["points"] for item in legacy)
            fits = (legacy_p+sum(s["points"] for s in slots.values())<=DAILY_POINTS)
            require(fits and all(s["outcome"]!="over" for s in slots.values()),
                    f"{day} 已承诺的任务超过预算，请调整日期、档位或选择仅记录。",409)
    if scheduled(r,today):
        reserve_day(db,owner,today)
    if linked:
        sync_subject(db,owner,linked)


def settlement(db, task, target, before, after):
    slots = reserve_day(db,task["owner"],target)
    r = slots[task["id"]]
    return changes(dict(r,stars=task["contractStars"] if r["outcome"]=="reserved" else 0,
                        claim=[task["owner"],task["id"],target]),before,after)


def changes(reservation, before, after):
    """An approved revision owns the full booked amount. Reversals keep the original slot and grade."""
    direction = int(after == "approved") - int(before == "approved")
    return {"points":direction*reservation["points"], "xp":direction*reservation["xp"],
            "stars":direction*reservation.get("stars",0),"grade":reservation["grade"], "claim":reservation["claim"]}


def proposed_contracts(data):
    proposed = data.get("proposed",[])
    require(isinstance(proposed,list) and len(proposed)<=30,"最多可预演 30 项家庭任务。")
    terms = {}
    for priority, record in enumerate(proposed, start=1):
        require(isinstance(record,dict),"请检查预演中的任务。")
        task = integer(record,"task")
        require(task not in terms,"请勿重复选择同一任务。")
        terms[task] = {"priority":priority, "points":integer(record,"points",0,999)}
    return terms


def preview(db, owner, data, today):
    anchor = date.fromisoformat(date_value(data,"startDay"))
    now = date.fromisoformat(today)
    require(now <= anchor <= now+timedelta(days=366),"请选择今天或未来一年内的预演日期。")
    days = integer({"days":data.get("days",7)},"days",1,7)
    end = (anchor+timedelta(days=days-1)).isoformat()
    terms = proposed_contracts(data)
    plans = rows(db,"""SELECT * FROM family_tasks t WHERE owner=? AND
        ((archivedOn IS NULL AND (repeat='daily' OR startDay>=?)) OR EXISTS
        (SELECT 1 FROM family_checkins c WHERE c.task=t.id AND c.day BETWEEN ? AND ?))
        ORDER BY startDay,id""",(owner,today,anchor.isoformat(),end))
    require(terms.keys() <= {p["id"] for p in plans if p["archivedOn"] is None},
            "预演中的任务已归档或不属于这个孩子。",409)
    # Preserve the check-in date and the actual earning grade even when the family later changes grade.
    seen = {(task,day):(status,grade) for task,day,status,grade in db.execute("""SELECT c.task,c.day,c.status,
        (SELECT l.grade FROM family_ledger l WHERE l.task=c.task AND l.taskDay=c.day AND (l.points>0 OR l.xp>0 OR l.stars>0)
         ORDER BY l.id DESC LIMIT 1) FROM family_checkins c JOIN family_tasks t ON t.id=c.task
        WHERE t.owner=? AND c.day BETWEEN ? AND ?""",(owner,anchor.isoformat(),end))}
    grade = current_grade(db,owner)
    result = []
    for offset in range(days):
        day = (anchor+timedelta(days=offset)).isoformat()
        signed = reservations(db,owner,day)
        group = []
        for task in plans:
            key = (task["id"],day)
            if key not in seen and not scheduled(task,day):
                continue
            state, prior_grade = seen.get(key,("open",None))
            held = signed.get(task["id"])
            proposed = None if key in seen or held else terms.get(task["id"])
            original = daily_price(db,task,day,existing=key in seen)
            if held:
                original.update(points=held["points"],xp=held["xp"])
                if held["outcome"]!="reserved":
                    original["stars"]=0
            requested=(awards.price(db,owner,"family."+task["category"],proposed["points"],POINTS[task["difficulty"]-1])
                       if proposed else original)
            group.append(dict(task=task["id"],title=task["title"],claim=[owner,task["id"],day],
                state=state,grade=held["grade"] if held else prior_grade or grade,
                priority=proposed["priority"] if proposed else None,held=held["outcome"] if held else None,
                oldPoints=original["points"],requestedPoints=requested["points"],requestedXp=requested["xp"],
                requestedStars=requested["stars"]))
        # Confirmed old commitments go first. Ties reuse stable assignment IDs.
        group.sort(key=lambda r:(r["priority"] is not None,r["priority"] or 0,r["task"]))
        points = xp = 0
        for r in group:
            cost, exp = r["requestedPoints"], r["requestedXp"]
            legacy = r["priority"] is None
            fits = points+cost <= DAILY_POINTS
            r.update(points=cost if legacy or fits else 0,xp=exp if legacy or fits else 0,stars=r["requestedStars"] if legacy or fits else 0,
                     outcome=r["held"] or ("legacy" if legacy else "reserved" if fits else "over"))
            points += r["points"]
            xp += r["xp"]
            r["net"] = changes(r,"open",r["state"])
        result.append(dict(day=day,tasks=group,legacyTotal=sum(r["oldPoints"] for r in group),
                           points=points,xp=xp,freePoints=max(0,DAILY_POINTS-points),freeXp=None))
    return dict(mode="preview",owner=owner,grade=grade,pointBudget=DAILY_POINTS,xpBudget=DAILY_XP,days=result)
