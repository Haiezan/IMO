"""Account-bound English study. All mutations, including wallet writes, commit together."""
from collections import defaultdict, deque
from functools import cached_property
from hashlib import sha256
import json
import math
import os
import random
import re
import secrets
import sqlite3
import time

from admin_console import rows, audit
from family_growth import Invalid, busy_response, choice, integer, ledger, require, text_value
import english_catalog as catalog
import english_memory as memory
import english_paper as paper
import english_progress as progress
import english_questions as questions
import english_speakers as speakers
import activity_rewards as awards

SCHEMA = """
CREATE TABLE IF NOT EXISTS english_prefs(
 owner TEXT PRIMARY KEY REFERENCES users(id), prefs TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS english_concepts(
 owner TEXT NOT NULL REFERENCES users(id), book TEXT NOT NULL, item TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT '{}', saved INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,book,item));
CREATE TABLE IF NOT EXISTS english_sessions(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), request TEXT NOT NULL,
 digest TEXT NOT NULL, book TEXT NOT NULL, revision TEXT NOT NULL, scope TEXT NOT NULL, game TEXT NOT NULL,
 plan TEXT NOT NULL, total INTEGER NOT NULL, cursor INTEGER NOT NULL DEFAULT 0,
 hinted INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, UNIQUE(owner,request));
CREATE INDEX IF NOT EXISTS english_active ON english_sessions(owner,book,updated) WHERE cursor<total;
CREATE TABLE IF NOT EXISTS english_answers(
 session TEXT NOT NULL REFERENCES english_sessions(id), idx INTEGER NOT NULL, owner TEXT NOT NULL REFERENCES users(id),
 book TEXT NOT NULL, unit TEXT NOT NULL, item TEXT NOT NULL, kind TEXT NOT NULL, mode TEXT NOT NULL,
 game TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL, answer TEXT NOT NULL, expected TEXT NOT NULL,
 ms INTEGER NOT NULL, hint INTEGER NOT NULL, skipped INTEGER NOT NULL, correct INTEGER,
 introduced INTEGER NOT NULL, reviewed INTEGER NOT NULL, mastered INTEGER NOT NULL,
 points INTEGER NOT NULL, ledger INTEGER REFERENCES family_ledger(id), feedback TEXT NOT NULL,
 PRIMARY KEY(session,idx));
CREATE INDEX IF NOT EXISTS english_days ON english_answers(owner,day);
CREATE INDEX IF NOT EXISTS english_items ON english_answers(owner,book,item,at);
CREATE TABLE IF NOT EXISTS english_events(
 owner TEXT NOT NULL REFERENCES users(id), metric TEXT NOT NULL, event TEXT NOT NULL,
 PRIMARY KEY(owner,metric,event));
CREATE TABLE IF NOT EXISTS english_badges(
 owner TEXT NOT NULL REFERENCES users(id), badge TEXT NOT NULL, title TEXT NOT NULL, at INTEGER NOT NULL,
 session TEXT REFERENCES english_sessions(id), PRIMARY KEY(owner,badge));
"""


def initialize(db):
    db.executescript("BEGIN IMMEDIATE;\n" + SCHEMA + paper.SCHEMA + "\nCOMMIT;")
    # Open sessions present at upgrade keep the old parent's prices, including paper waiting for review.
    with db:
        awards.initialize(db)
        for sid,owner,grade in db.execute("""SELECT s.id,s.owner,u.grade FROM english_sessions s
            JOIN users u ON u.id=s.owner WHERE s.cursor<s.total AND NOT EXISTS
            (SELECT 1 FROM activity_reward_terms t WHERE t.owner=s.owner AND t.source='english' AND t.ref=s.id)"""):
            awards.lock(db,owner,"english",sid,english_rates(db,owner,editable_prefs(db,owner,grade,legacy=True),legacy=True))


def english_rates(db,owner,cfg,*,legacy=False):
    from reward_rules import overrides,priced
    result={"cap":cfg["cap"],"formula":not legacy}
    if cfg.get("unlimitedPoints") and not legacy:
        result["unlimitedPoints"] = True
    for key,name in (("first","firstPoints"),("review","reviewPoints"),("master","masterPoints")):
        default=cfg[name] if legacy else (3 if key=="master" else 1)
        custom={} if legacy else overrides(db,owner,"english."+key)
        result[key]=dict(points=default,xp=default,stars=0) if legacy else priced(custom,default,default,0)
        result[key]["linkedXp"]="xp" not in custom
    return result


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",",":"))


def online_voice_default():
    return os.getenv("MATHATLAS_ENGLISH_ONLINE_VOICE") == "1"


def editable_prefs(db, owner, grade, *, legacy=False):
    """Keep inherited voice permissions absent from preference writes and audits."""
    record = db.execute("SELECT prefs FROM english_prefs WHERE owner=?", (owner,)).fetchone()
    basics = grade <= 3
    config = dict(minutes=5, goal=8 if basics else 12, new=4 if basics else 6, review=12 if basics else 20,
                  cap=10, firstPoints=1, reviewPoints=1, masterPoints=3, locked=False, allowedUnits=[],
                  disabled=[], intervals=memory.INTERVALS.copy(), thresholds=progress.THRESHOLDS.copy())
    if record:
        config.update(json.loads(record[0]))
    if not legacy:
        from reward_rules import DEFAULT_ENGLISH_BUDGET, ENGLISH_BUDGET, UNLIMITED, overrides
        budget = overrides(db,owner,ENGLISH_BUDGET).get("points",DEFAULT_ENGLISH_BUDGET)
        config["unlimitedPoints"] = budget == UNLIMITED
        config["cap"] = DEFAULT_ENGLISH_BUDGET if config["unlimitedPoints"] else budget
        for key,default in (("first",1),("review",1),("master",3)):
            config[key+"Points"]=overrides(db,owner,"english."+key).get("points",default)
    if config["locked"]:
        config.setdefault("allowedRangeMode", infer_mode(config["allowedUnits"]))
    return config


def prefs(db, owner, grade):
    """Effective settings for read-only callers such as the speech service."""
    return {"onlineVoice":online_voice_default(), **editable_prefs(db,owner,grade)}


def badges(db, owner):
    return progress.badges(db,owner,prefs(db,owner,3)["thresholds"])


def oral_complete(db,owner):
    """Called inside the original oral settlement transaction; no second reward."""
    now = int(time.time())
    count = progress.oral_stats(db,owner)["done"]
    db.executemany("INSERT OR IGNORE INTO english_events VALUES (?,?,?)",
                   [(owner,"first",encode(["oral",count])),
                    (owner,"days",encode(memory.date_at(now).isoformat()))])
    progress.unlock(db,owner,prefs(db,owner,3),now)


def allowed_list(value, options, label):
    require(isinstance(value,list) and len(value) <= len(options) and
            all(isinstance(x,str) and x in options for x in value) and len(set(value)) == len(value),
            f"请重新选择{label}。")
    return value


def boolean(data, key, default=False):
    value = data.get(key,default)
    require(type(value) is bool, "请选择有效的开关设置。")
    return value


def put_prefs(db, owner, settings):
    # Preserve archived personal prices while writing the current learning plan.
    previous=db.execute("SELECT prefs FROM english_prefs WHERE owner=?",(owner,)).fetchone()
    old=json.loads(previous[0]) if previous else {}
    economic={"cap","firstPoints","reviewPoints","masterPoints"}
    settings={k:v for k,v in settings.items() if k not in economic} | {k:v for k,v in old.items() if k in economic}
    db.execute("INSERT OR REPLACE INTO english_prefs VALUES (?,?)", (owner, encode(settings)))


def book_order(book, grade, volume):
    # Prefer the current semester, then another volume of the same grade.
    # Tie-breaks are stable across imports and publication order.
    return (abs(book["grade"] - grade), book["volume"] != volume, book["id"])


def infer_mode(ids):
    return "all" if not ids else "single" if len(ids)==1 else "multi"


def range_spec(data, options, current_mode, selected):
    """Keep explicit lists fixed, including ones containing every current id."""
    if "rangeMode" in data:
        mode = choice(data,"rangeMode",("single","multi","all"))
    else:
        mode = infer_mode(data["units"]) if isinstance(data.get("units"),list) else current_mode
    ids = allowed_list(data.get("units",[] if mode=="all" else selected),options,"单元")
    if mode=="all":
        require(not ids or set(ids)==set(options),"全册范围已变更，请刷新后重选。",409)
        return mode,[]
    require(ids and (mode=="multi" or len(ids)==1),"请选择与范围对应的单元。")
    return mode,ids


def clear_range(cfg):
    for key in ("book","rangeMode","units","lessons"):
        cfg.pop(key,None)


class Context:
    def __init__(self, db, owner, grade, parent=False, *, review_book=None):
        self.db, self.owner, self.grade = db, owner, grade
        self.now = int(time.time())
        local_date = memory.date_at(self.now)
        self.day = local_date.isoformat()
        self.settings = cfg = editable_prefs(db,owner,grade)
        volume = "下册" if 2 <= local_date.month <= 7 else "上册"
        self.books = sorted(catalog.books(db),key=lambda b: book_order(b,grade,volume))
        restricted = not parent and cfg["locked"]
        if restricted:
            self.books = [b for b in self.books if b["id"] == cfg.get("book")]
        default = next((b["id"] for b in self.books if b["grade"]==grade),None)
        source = "auto" if cfg.get("auto",not cfg.get("book")) else "manual"
        if cfg["locked"]:
            source = "locked"
        self.match = dict(source=source,volume=volume,defaultBook=default)
        if source=="auto" and cfg.get("book")!=default:
            clear_range(cfg)
        key = default if source=="auto" else cfg.get("book")
        # Internal review of a submitted sheet may outlive a change of the
        # selected book, but it must still respect all parental restrictions.
        if review_book is not None:
            key = review_book
        self.book_id = key if any(b["id"]==key for b in self.books) else None
        self.book = catalog.load(db,self.book_id) if self.book_id else None
        self.revision = catalog.revision(db,self.book_id) if self.book else None
        allowed = cfg["allowedUnits"] if restricted else []
        self.units = {u["id"]:u for u in (self.book or {}).get("units",[])
                      if not allowed or u["id"] in allowed}
        if restricted and not self.units:
            self.book_id = self.book = self.revision = self.match["defaultBook"] = None
            self.books = []
        # A parent sees the whole catalog for editing. Even then, the learner's
        # selection is a subset of the permitted units, never of the larger view.
        allowed = set(cfg["allowedUnits"]) if cfg["locked"] else set()
        selectable = [key for key in self.units if not allowed or key in allowed]
        current = cfg.get("book")==self.book_id
        ids = cfg.get("units",[]) if current else []
        self.range_mode = cfg.get("rangeMode",infer_mode(ids) if ids else "single") if current else "single"
        self.selected = selectable if self.range_mode=="all" else [key for key in ids if key in selectable]
        if not self.selected:
            self.selected = selectable[:1]
            self.range_mode = "single"
        self.items = {i["id"]:(u,i) for u in self.units.values() for i in u["items"]}
        lessons = self.lesson_names(self.selected)
        self.lessons = [s for s in cfg.get("lessons",[]) if s in lessons] if current and self.range_mode!="all" else []
        self.states, self.saved = {}, set()
        for key,state,saved in db.execute("SELECT item,state,saved FROM english_concepts WHERE owner=? AND book=?",
                                          (owner,self.book_id)):
            if state != "{}":
                self.states[key] = json.loads(state)
            if saved:
                self.saved.add(key)
        self.scope = encode([sorted(self.units),sorted(cfg["disabled"])])
        self.examples, self.modes = {}, {}

    @cached_property
    def pool(self):
        return questions.OptionPool([i for _,i in self.items.values()])

    @cached_property
    def reading_units(self):
        return {}

    def reading_item(self, unit, item):
        if item["kind"] != "text":
            return item
        if unit["id"] not in self.reading_units:
            passages = [speakers.annotate(x) for x in unit["items"] if x["kind"] == "text"]
            cast = {line["speaker"]:line["voiceGroup"] for passage in passages
                    for line in passage["lines"] if line.get("speaker")}
            self.reading_units[unit["id"]] = {p["id"]:dict(p, cast=cast) for p in passages}
        return self.reading_units[unit["id"]][item["id"]]

    def available(self, item):
        key = item["id"]
        if key not in self.modes:
            unit,_ = self.items[key]
            if unit["id"] not in self.examples:
                self.examples[unit["id"]] = questions.contexts(unit)
            context = self.examples[unit["id"]].get(key)
            self.modes[key] = questions.available(item,self.pool,self.settings["disabled"],context)
        return self.modes[key]

    def lesson_names(self, units):
        return {i["lesson"] for key in units for i in self.units[key]["items"]}

    def range(self, data):
        units = allowed_list(data.get("units",self.selected),self.units,"单元") or list(self.units)
        lessons = data.get("lessons",self.lessons if units == self.selected else [])
        return units, allowed_list(lessons,self.lesson_names(units),"课时")

    def concepts(self, units, lessons):
        lessons = set(lessons)
        return [i for u in units for i in self.units[u]["items"] if not lessons or i["lesson"] in lessons]


def daily_group(state, kind, now):
    if state and state["due"]<=now:
        return "due"
    if not state and kind=="word":
        return "new"
    return "extra" if not state.get("passed") else None


def daily_limits(settings,today,count):
    left = max(0,settings["goal"]-today["done"])
    return (min(count,left) if left else count, max(0,settings["review"]-today["reviewed"]),
            max(0,settings["new"]-today["introduced"]))


def home(ctx):
    today = progress.daily_counts(ctx,1)[0]
    selected = ctx.concepts(ctx.selected,ctx.lessons)
    learned = [ctx.states[i["id"]] for i in selected if i["id"] in ctx.states]
    groups = defaultdict(int)
    for item in selected:
        if ctx.available(item):
            groups[daily_group(ctx.states.get(item["id"],{}),item["kind"],ctx.now)] += 1
    seconds = seconds_per_item(ctx, today)
    count = max(1,min(100,int(ctx.settings["minutes"]*60/seconds)))
    size,reviews,intros = daily_limits(ctx.settings,today,count)
    new = min(intros,groups["new"])
    planned = min(size,min(groups["due"],reviews) + new + groups["extra"])
    mastered = sum(i["kind"] == "word" and memory.level(ctx.states.get(k),"word",ctx.now) in memory.LEVELS[3:5]
                   for k,(_,i) in ctx.items.items())
    today.update(due=groups["due"], new=new, recommended=planned,
                 nextDue=min((s["due"] for s in learned if s["due"]>ctx.now),default=None),
                 soon=sum(ctx.now < s["due"] <= ctx.now+86400 for s in learned),
                 weak=sum(s["weak"] for s in learned), masteredWords=mastered,
                 minutes=min(ctx.settings["minutes"],math.ceil(planned*seconds/60)))
    book = None if not ctx.book else {**ctx.book,"units":progress.unit_views(ctx)}
    sessions = rows(ctx.db, """SELECT s.id,coalesce(p.position,s.cursor) AS 'index',s.total,s.book,s.plan,
          p.session IS NOT NULL AS paper FROM english_sessions s LEFT JOIN english_papers p ON p.session=s.id
        WHERE s.owner=? AND s.book=? AND s.revision=? AND s.cursor<s.total
          AND s.scope = CASE WHEN p.session IS NULL THEN ? ELSE ? END
          AND (p.status IS NULL OR p.status IN ('writing','returned'))
        ORDER BY s.updated DESC,s.rowid DESC LIMIT 1""",
        (ctx.owner,ctx.book_id,ctx.revision,ctx.scope,paper.scope(ctx)))
    active = sessions[0] if sessions else None
    if active:
        active["paper"] = bool(active["paper"])
        remaining = json.loads(active.pop("plan"))[0 if active["paper"] else active["index"]:]
        selected_ids = {i["id"] for i in selected}
        active["outside"] = any(q["item"] not in selected_ids for q in remaining)
    last = [k for k, in ctx.db.execute("""SELECT unit FROM english_answers
        WHERE owner=? AND book=? AND skipped=0 GROUP BY unit ORDER BY max(rowid) DESC""",
        (ctx.owner,ctx.book_id)) if k in ctx.units]
    voice_default = online_voice_default()
    from growth_trial import is_active
    return dict(books=ctx.books, book=book, grade=ctx.grade, match=ctx.match,growthTrial=is_active(ctx.db,ctx.owner,ctx.day),
                onlineVoiceDefault=voice_default, settings={"onlineVoice":voice_default, **ctx.settings},
                rangeMode=ctx.range_mode, units=ctx.selected, lessons=ctx.lessons, lastUnits=last[:3],
                today=today, active=active, papers=paper.recent(ctx),
                achievements=progress.earned(ctx.db,ctx.owner))


def select(ctx, data):
    key = choice(data,"book",{b["id"] for b in ctx.books})
    automatic = boolean(data,"auto")
    if automatic:
        require(ctx.match["source"]=="auto" and key==ctx.book_id,"当前教材已变，请刷新后重新选择。",409)
    if key != ctx.book_id:
        clear_range(ctx.settings)
        put_prefs(ctx.db,ctx.owner,{**ctx.settings,"auto":False,"book":key})
        ctx = Context(ctx.db,ctx.owner,ctx.grade)
    mode,ids = range_spec(data,ctx.units,ctx.range_mode,ctx.selected)
    units,lessons = ctx.range({**data,"units":ids})
    if mode=="all":
        lessons = []
    ctx.selected,ctx.lessons,ctx.range_mode = units,lessons,mode
    ctx.settings.update(auto=automatic,book=key,units=ids,lessons=lessons,rangeMode=mode)
    if not automatic and not ctx.settings["locked"]:
        ctx.match["source"] = "manual"
    put_prefs(ctx.db,ctx.owner,ctx.settings)
    return home(ctx)


def use_automatic(cfg, default):
    # The saved book only binds the range in auto mode. Context ignores that
    # range when a different book becomes the current grade/term default.
    if cfg.get("book")!=default:
        clear_range(cfg)
    cfg.pop("allowedRangeMode",None)
    cfg.update(auto=True,locked=False,allowedUnits=[])


def configure_scope(ctx,data):
    cfg = ctx.settings
    locked = boolean(data,"locked",cfg["locked"])
    has_range = "units" in data or "rangeMode" in data
    auto = boolean(data,"auto",ctx.match["source"]=="auto" and "book" not in data and not locked)
    if auto:
        require(not locked,"限定范围前请先指定一本教材。")
        key = ctx.match["defaultBook"]
        require(data.get("book",key)==key,"自动匹配的教材已变，请刷新后重选单元。",409)
        use_automatic(cfg,key)
        if not has_range:
            return
        require(key,"该年级暂无已发布教材。",409)
    elif "book" in data or has_range or locked!=cfg["locked"]:
        key = choice({"book":data.get("book",ctx.book_id)},"book",{b["id"] for b in ctx.books})
    else:
        return
    book = ctx.book if key==ctx.book_id else catalog.load(ctx.db,key)
    ids = [u["id"] for u in book["units"]]
    if locked and cfg["locked"] and key!=cfg.get("book") and cfg["allowedUnits"]:
        require("units" in data or data.get("rangeMode")=="all",
                "更换锁定教材时，请为新书明确选择允许的单元。",409)
    if key==ctx.book_id and cfg["locked"] and locked:
        base,chosen = cfg["allowedRangeMode"],cfg["allowedUnits"]
    elif key==ctx.book_id:
        base,chosen = ctx.range_mode,ctx.selected
    else:
        base,chosen = "single",ids[:1]
    mode,units = range_spec(data,ids,base,chosen)
    cfg.update(auto=auto,book=key,rangeMode=mode,units=units,lessons=[],locked=locked,
               allowedUnits=units if locked else [])
    if locked:
        cfg["allowedRangeMode"] = mode
    else:
        cfg.pop("allowedRangeMode",None)


def configure(db,owner,grade,data,actor):
    """Only the authenticated administrator can set limits. Audit in the same transaction."""
    try:
        require(isinstance(data,dict),"请检查英语学习计划。")
        with db:
            db.execute("BEGIN IMMEDIATE")
            require(db.execute("SELECT 1 FROM administrators WHERE owner=?", (actor,)).fetchone(),
                    "只有家长可以设置学习计划。",403)
            student = db.execute("""SELECT grade FROM users WHERE id=? AND NOT EXISTS
                (SELECT 1 FROM administrators WHERE owner=users.id)""",(owner,)).fetchone()
            require(student,"请选择学生账号。",404)
            grade = student[0]
            ctx = Context(db,owner,grade,True)
            cfg = ctx.settings
            require(all(k not in data or data[k]==cfg[k] for k in ("cap","firstPoints","reviewPoints","masterPoints")),
                    "请在全家奖励规则中调整教材奖励和每日积分预算。",409)
            for key,low,high in (("minutes",1,60),("goal",1,100),("new",0,50),("review",0,100)):
                if key in data:
                    cfg[key] = integer(data,key,low,high)
            if "disabled" in data:
                cfg["disabled"] = allowed_list(data["disabled"],set(questions.MODES)|{"games"},"学习模式")
            if "onlineVoice" in data:
                cfg["onlineVoice"] = boolean(data,"onlineVoice")
            if "intervals" in data:
                schedule = data["intervals"]
                require(isinstance(schedule,list) and len(schedule)==len(memory.INTERVALS)
                        and all(type(m) is int and 1<=m<=525600 for m in schedule)
                        and schedule==sorted(set(schedule)), "复习间隔需要九个递增的分钟数（最长一年）。")
                cfg["intervals"] = schedule
            if "thresholds" in data:
                values = data["thresholds"]
                require(isinstance(values,dict) and values.keys() <= progress.THRESHOLDS.keys(), "成就名称无效。")
                for k in values:
                    cfg["thresholds"][k] = integer(values,k,1,10000)
            configure_scope(ctx,data)
            put_prefs(db,owner,cfg)
            audit(db,actor,"设置英语学习计划",owner,encode(cfg))
            progress.unlock(db,owner,cfg,ctx.now)
            return 200,home(Context(db,owner,grade,True))
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)


def seconds_per_item(ctx,today):
    base = 30 if ctx.grade <= 3 else 22
    if today["done"] >= 3:
        return max(12, min(60, (base + today["ms"] / today["done"] / 1000) / 2))
    return base


def ordered(ctx, items, shuffle, priority):
    """No replacement. Round-robin across units on shuffle; oldest at risk first."""
    if not shuffle and not priority:
        return items
    buckets = defaultdict(list)
    for item in items:
        unit,_ = ctx.items[item["id"]]
        buckets[unit["id"]].append(item)

    def order(item):
        state = ctx.states.get(item["id"],{})
        recent = state.get("at",0) > ctx.now-600
        risk = state.get("due",ctx.now) - min(state.get("wrong",0),5)*3600
        return (risk if priority else recent, random.random() if shuffle else 0)

    groups = [deque(sorted(group,key=order)) for group in buckets.values()]
    groups.sort(key=lambda g:order(g[0]))
    result = []
    while groups:
        result.extend(g.popleft() for g in groups)
        groups = [g for g in groups if g]
    return result


def plan(ctx, data):
    cfg = ctx.settings
    units,lessons = ctx.range(data)
    game = choice(data,"game",{"",*questions.GAMES}) if "game" in data else ""
    require(not game or "games" not in cfg["disabled"],"家长暂时关闭了小游戏。",403)
    fields = dict(mode="mixed", filter="all", count=100 if "minutes" in data else 10)
    fields.update(data)
    mode = choice(fields,"mode",("mixed",*questions.MODES))
    mode = questions.GAMES.get(game) or mode
    require(mode not in cfg["disabled"],"家长暂时关闭了这项练习。",403)
    lang = choice(data,"lang",("en","zh","both")) if "lang" in data else "en"
    on_paper = boolean(data,"paper")
    require(not on_paper or (mode=="dictation" and not game),"纸笔模式只适用于听写。")
    require(mode=="dictation" or lang=="en","请在听写模式选择朗读语言。")
    filter_by = choice(fields,"filter",("daily","all","wrong","due","weak","saved"))
    kinds = allowed_list(data.get("kinds",list(questions.KINDS)),questions.KINDS,"内容")
    if game in ("train","puzzle"):
        kinds = ["sentence"] if game=="train" else ["word"]
    shuffle = boolean(data,"shuffle",True)
    daily = filter_by == "daily"
    today = progress.daily_counts(ctx,1)[0]
    # Keep one numbered plan for the entire paper, including a whole textbook.
    count = integer(fields,"count",1,max(100,len(ctx.items)) if on_paper else 100)
    if daily or "minutes" in data:
        minutes = integer(data,"minutes",1,60) if "minutes" in data else cfg["minutes"]
        count = min(count,max(1,int(minutes*60 / seconds_per_item(ctx,today))))
    keys = set(allowed_list(data.get("items",[]),ctx.items,"知识点"))
    # Explicit item ids (e.g. one notebook word) may come from any permitted unit.
    eligible = ctx.concepts(units,lessons)
    if keys and "units" not in data and "lessons" not in data:
        eligible = [ctx.items[key][1] for key in data["items"]]

    groups = defaultdict(list)
    unit_ids = {ctx.items[i["id"]][0]["id"] for i in eligible}
    pool = ctx.pool if unit_ids == ctx.units.keys() else questions.OptionPool(
        [item for u in unit_ids for item in ctx.units[u]["items"]])
    for item in eligible:
        kind, key = item["kind"],item["id"]
        if kind not in kinds or keys and key not in keys:
            continue
        if lang!="en" and not item.get("zh","").strip():
            continue
        state = ctx.states.get(key,{})
        due = bool(state and state["due"] <= ctx.now)
        if filter_by == "due" and not due or filter_by == "wrong" and not state.get("weak"):
            continue
        if filter_by == "saved" and key not in ctx.saved:
            continue
        if filter_by == "weak" and memory.level(state,kind,ctx.now) in memory.LEVELS[3:5]:
            continue
        modes = ctx.available(item)
        if not modes or (mode != "mixed" and mode not in modes):
            continue
        group = daily_group(state,kind,ctx.now) if daily else "all"
        if group:
            groups[group].append(item)

    if daily:
        size,review,new = daily_limits(cfg,today,count)
        due_items = ordered(ctx,groups["due"],shuffle,True)[:review]
        new_items = ordered(ctx,groups["new"],shuffle,False)[:new]
        # Reserve one introduction in longer sessions, even after a long absence.
        n = size-1 if new_items and size>=4 else size
        selected = due_items[:n] + new_items + ordered(ctx,groups["extra"],shuffle,False)
        selected = selected[:size]
        require(selected,"今天这部分暂时没有新任务。可以稍后复习，或从地图选择其他练习。",409)
    else:
        selected = ordered(ctx,groups["all"],shuffle,filter_by in ("due","wrong"))[:count]
        require(selected,"这里没有适合这次练习的内容，试试其他题型或单元。",409)
    exercise = []
    supplemental = {i["id"] for i in groups["extra"]} if daily and mode=="mixed" and not game else set()
    for item in selected:
        key = item["id"]
        method = mode if mode != "mixed" else questions.recommend(
            item,ctx.available(item),ctx.states.get(key,{}),ctx.grade,daily)
        # Prefer distractors from the selected units. A one-phrase unit needs
        # alternatives from the rest of this student's allowed book.
        choices = pool if pool.eligible(item,method=="picture") else ctx.pool
        unit,_ = ctx.items[key]
        q = questions.make(item,method,choices,ctx.examples[unit["id"]].get(key),lang)
        if key in supplemental:
            q["supplemental"] = True
        exercise.append(q)
    return game,exercise


def interleave(ctx,s):
    """Use an optional daily slot for a different test of a now-due introduction.

    Freeze the replacement in the same transaction *before* showing the next
    question. Resuming never changes a displayed question or the session length.
    """
    idx = s["cursor"]
    if idx>=s["total"] or not s["plan"][idx].get("supplemental"):
        return
    seen = [q["item"] for q in s["plan"][:idx] if q["mode"]=="card"]
    practiced = {q["item"] for q in s["plan"] if q["mode"]!="card"}
    for key in seen:
        unit,item = ctx.items[key]
        state = ctx.states.get(key,{})
        if key in practiced or item["kind"]!="word" or state.get("due",ctx.now+1)>ctx.now:
            continue
        if progress.daily_counts(ctx,1)[0]["reviewed"] >= ctx.settings["review"]:
            return
        pool = questions.OptionPool(unit["items"])
        modes = questions.available(item,pool,ctx.settings["disabled"]) - questions.SELF
        if not modes:
            continue
        mode = questions.recommend(item,modes,state,ctx.grade,False)
        s["plan"][idx] = questions.make(item,mode,pool)
        ctx.db.execute("UPDATE english_sessions SET plan=? WHERE id=? AND owner=?",
                       (encode(s["plan"]),s["id"],ctx.owner))
        return


def session(ctx,key):
    found = rows(ctx.db,"SELECT * FROM english_sessions WHERE id=? AND owner=?", (key,ctx.owner))
    require(found,"没有找到该账号的练习。",404)
    row = found[0]
    row["paper"] = paper.find(ctx.db,key)
    scope = paper.scope(ctx) if row["paper"] else ctx.scope
    require((row["book"],row["revision"],row["scope"]) == (ctx.book_id,ctx.revision,scope),
            "教材或允许的学习范围变了，请回首页重新选择。已经答过的题都保存好了。",409)
    row["plan"] = json.loads(row["plan"])
    require(not row["paper"] or row["paper"]["status"]!="discarded","这份听写已作废，请开始新的练习。",409)
    return row


def summary(ctx,key):
    attempts = rows(ctx.db,"""SELECT item,correct,ms,points,mastered,feedback FROM english_answers
                       WHERE session=? AND owner=? AND skipped=0 ORDER BY idx""", (key,ctx.owner))
    result = dict(done=len(attempts),graded=0,correct=0,ms=0,points=0,goalPoints=0,goalXp=0,goalStars=0,stars=0,xp=0,mastered=[],weak=[],
                  achievements=progress.earned(ctx.db,ctx.owner,key),due=None)
    last = {}
    for a in attempts:
        feedback = json.loads(a["feedback"])
        result["graded"] += a["correct"] is not None
        result["correct"] += bool(a["correct"])
        result["ms"] += a["ms"]
        result["points"] += a["points"]
        growth = feedback.get("growthTarget",{})
        result["goalPoints"] += growth.get("points",0)
        result["goalXp"] += growth.get("xp",0)
        result["goalStars"] += growth.get("stars",0)
        result["xp"] += feedback.get("xp",a["points"])
        result["stars"] += feedback.get("stars",0)
        en = ctx.items[a["item"]][1]["en"]
        if a["mastered"]:
            result["mastered"].append(en)
        last[a["item"]] = (en,feedback)
    result["weak"] = [en for en,fb in last.values() if fb["weak"]]
    result["due"] = min((fb["due"] for _,fb in last.values()),default=None)
    return result


def view(ctx,s,feedback=None):
    from growth_trial import use_b_english
    public = None
    idx = s["paper"]["position"] if s["paper"] else s["cursor"]
    if idx < s["total"]:
        q = s["plan"][idx]
        unit,item = ctx.items[q["item"]]
        level = memory.level(ctx.states.get(q["item"]),item["kind"],ctx.now)
        public = questions.visible(q,ctx.reading_item(unit,item),unit,level)
    result = dict(id=s["id"],index=idx,book=s["book"],total=s["total"],game=s["game"],growthTrial=use_b_english(ctx,s),
                  question=public,summary=summary(ctx,s["id"]))
    if s["paper"]:
        result["paper"] = paper.student_view(ctx,s)
    if feedback:
        result["feedback"] = feedback
    return result


def start(ctx,data):
    token = text_value(data,"requestId",80)
    require(re.fullmatch(r"[A-Za-z0-9_-]{8,80}",token), "请求标识无效。")
    digest = sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
    old = ctx.db.execute("SELECT id,digest FROM english_sessions WHERE owner=? AND request=?",
                         (ctx.owner,token)).fetchone()
    if old:
        require(old[1]==digest,"请重新开始这次练习。",409)
        return view(ctx,session(ctx,old[0]))
    game, exercise = plan(ctx,data)
    key = secrets.token_hex(16)
    scope = paper.scope(ctx) if data.get("paper") else ctx.scope
    ctx.db.execute("""INSERT INTO english_sessions
        (id,owner,request,digest,book,revision,scope,game,plan,total,updated)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
        (key,ctx.owner,token,digest,ctx.book_id,ctx.revision,scope,game,encode(exercise),len(exercise),ctx.now))
    awards.lock(ctx.db,ctx.owner,"english",key,english_rates(ctx.db,ctx.owner,ctx.settings))
    if data.get("paper"):
        paper.create(ctx,key,exercise)
    return view(ctx,session(ctx,key))


def reward(ctx,item,facts,s):
    from growth_trial import use_b_english
    if use_b_english(ctx,s):
        return 0,None
    if not facts["independent"]:
        return 0,None
    paid,count,previous = ctx.db.execute("""SELECT coalesce(sum(points),0),count(ledger),
        coalesce(sum((points>0 OR ledger IS NOT NULL) AND book=? AND item=?),0) FROM english_answers WHERE owner=? AND day=?""",
        (ctx.book_id,item["id"],ctx.owner,ctx.day)).fetchone()
    cfg = awards.saved(ctx.db,ctx.owner,"english",s["id"]) or english_rates(ctx.db,ctx.owner,ctx.settings,legacy=True)
    if facts["mastered"]:
        rate,reason = cfg["master"],"首次基本掌握"
    elif facts["new_success"] and not previous:
        rate,reason = cfg["first"],"首次独立答对"
    elif facts["reviewed"] and not previous:
        rate,reason = cfg["review"],"到期复习答对"
    else:
        return 0,None
    cap=cfg["cap"]
    unlimited = cfg.get("unlimitedPoints",False)
    points = rate["points"] if unlimited else min(rate["points"],max(0,cap-paid))
    # Unchanged A rules grant XP in proportion to the points that fit the daily cap.
    xp=min(points,rate["xp"]) if rate["linkedXp"] and rate["points"]==rate["xp"] else rate["xp"]
    stars=rate["stars"]
    if cfg.get("formula"):
        xp=rate["xp"]
        if count>=cap:
            stars=0
            if not unlimited:
                points=0
    if (count>=cap and not cfg.get("formula")) or not (points or xp or stars):
        return 0,None
    ledger(ctx.db,ctx.owner,ctx.owner,ctx.day,"英语练习 · " + item["en"][:60],reason,points,ctx.grade,xp=xp,stars=stars)
    return points,ctx.db.execute("SELECT last_insert_rowid()").fetchone()[0]


def hint(ctx,s,data):
    idx = integer(data,"index",0,s["total"]-1)
    require(idx==s["cursor"],"进度已更新，请重新进入练习。",409)
    q = s["plan"][idx]
    ctx.db.execute("UPDATE english_sessions SET hinted=1 WHERE owner=? AND id=?", (ctx.owner,s["id"]))
    key = q["expected"]
    return {"hint":f"开头是 {key[0]}，共有 {len(key)} 个字符。"}


def advance(ctx,s,data):
    idx = integer(data,"index",0,s["total"]-1)
    require(idx <= s["cursor"],"请先完成当前题。",409)
    q = s["plan"][idx]
    _,item = ctx.items[q["item"]]
    answer = text_value(data,"answer",1000)
    if idx < s["cursor"]:
        stored,feedback = ctx.db.execute("SELECT answer,feedback FROM english_answers WHERE session=? AND idx=?",
                                         (s["id"],idx)).fetchone()
        require(stored==answer,"这题已经答过了，请重新进入练习。",409)
        return view(ctx,s,dict(json.loads(feedback),item=item))
    hinted = boolean(data,"hint") or bool(s["hinted"])
    ms = integer(data,"ms",0,2**53-1) if "ms" in data else 0
    ms = min(ms,600000,max(0,(ctx.now-s["updated"]+1)*1000))
    feedback = record(ctx,s,answer,ms,hinted)
    interleave(ctx,s)
    return view(ctx,s,dict(feedback,item=item))


def record(ctx,s,answer,ms,hinted,*,mark=None):
    """Record one slot atomically. Only the parent review path can pass a mark."""
    idx = s["cursor"]
    q = s["plan"][idx]
    key,mode = q["item"],q["mode"]
    if mode=="dictation" and q.get("lang")=="zh":
        mode = "spell"  # No evidence of English listening.
    unit,item = ctx.items[key]
    kind = item["kind"]
    skipped = mark is None and answer == "__skip__"
    first = reviewed = mastered = False
    points,receipt,correct = 0,None,None
    state = ctx.states.get(key,{})
    why = "已跳过这题。"
    if not skipped:
        if mode in questions.SELF:
            require(answer in ("good","hard","again"),"请选择熟悉程度。")
        elif q["options"]:
            require(answer in q["options"],"请选择其中一个答案。")
        correct = questions.matches(q,answer) if mark is None else mark
        facts = memory.update(state,now=ctx.now,kind=kind,mode=mode,correct=correct,answer=answer,
                              ms=ms if mark is None else 0,hint=hinted,intervals=ctx.settings["intervals"],
                              practiced=s["paper"]["submitted"] if mark is not None else None)
        first,reviewed,mastered = facts["first"],facts["reviewed"],facts["mastered"]
        if correct is False:
            state["lastWrong"] = dict(mode=mode,at=ctx.now,answer=answer,expected=q["expected"],
                                      prompt=q["prompt"],options=q["options"],page=item["page"])
        ctx.states[key] = state
        ctx.db.execute("""INSERT INTO english_concepts(owner,book,item,state) VALUES(?,?,?,?)
            ON CONFLICT(owner,book,item) DO UPDATE SET state=excluded.state""",
            (ctx.owner,ctx.book_id,key,encode(state)))
        points,receipt = reward(ctx,item,facts,s)
        progress.milestones(ctx,s["id"],idx,unit,item,state,facts)
        why = item.get("grammar") or item.get("example") or (item["en"]+" · "+item["zh"])
        if correct is None:
            why = "已记录你的感受。自评不计入正确率和积分。"
        elif hinted and correct:
            why = "借助提示完成了。下次试着独立答对，就有机会获得积分。"
    feedback = dict(correct=correct,skipped=skipped,expected="" if skipped else q["expected"],
                    points=points,level=memory.level(state,kind,ctx.now),why=why,
                    due=state.get("due"),weak=state.get("weak",False))
    if receipt:
        feedback["xp"],feedback["stars"]=ctx.db.execute("SELECT xp,stars FROM family_ledger WHERE id=?",(receipt,)).fetchone()
    if not skipped and facts.get("reviewNode") is not None:
        feedback["reviewNode"]=facts["reviewNode"]
    if q["mode"]=="dictation":
        feedback.update(lang=q.get("lang","en"),paper=mark is not None)
    ctx.db.execute("""INSERT INTO english_answers
        (session,idx,owner,book,unit,item,kind,mode,game,at,day,answer,expected,ms,hint,
         skipped,correct,introduced,reviewed,mastered,points,ledger,feedback)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (s["id"],idx,ctx.owner,ctx.book_id,unit["id"],key,kind,mode,s["game"],ctx.now,ctx.day,
         answer,q["expected"],ms,hinted,skipped,correct,first,reviewed,mastered,points,receipt,encode(feedback)))
    from growth_trial import use_b_english
    if use_b_english(ctx,s):
        import growth_learning
        goal_receipt=growth_learning.observe_english(ctx.db,ctx.owner,s["id"],idx)
        breakthrough_receipt=None
        if mastered and not skipped and correct and not hinted and ctx.settings["cap"] and ctx.settings["masterPoints"]:
            breakthrough_receipt=growth_learning.breakthrough(ctx.db,ctx.owner,ctx.grade,
                growth_learning.english_key(item),f'english:{s["id"]}:{idx}')
        payment=ctx.db.execute("""SELECT coalesce(sum(points),0),coalesce(sum(xp),0),coalesce(sum(stars),0)
            FROM family_ledger WHERE owner=? AND id IN (?,?)""",(ctx.owner,goal_receipt,breakthrough_receipt)).fetchone()
        feedback["growthTarget"]=dict(points=payment[0],xp=payment[1])
        if payment[2]:
            feedback["growthTarget"]["stars"]=payment[2]
        ctx.db.execute("UPDATE english_answers SET feedback=? WHERE session=? AND idx=?",(encode(feedback),s["id"],idx))
    ctx.db.execute("UPDATE english_sessions SET cursor=cursor+1,hinted=0,updated=? WHERE owner=? AND id=?",
                   (ctx.now,ctx.owner,s["id"]))
    s["cursor"] += 1
    return feedback


def listing(ctx,data):
    filter_by = choice(data,"filter",("saved","wrong","due","all","weak")) if "filter" in data else "all"
    unit_id = choice(data,"unit",ctx.units) if data.get("unit") else None
    kind = choice(data,"kind",(*questions.KINDS,"listen","shadow")) if data.get("kind") else None
    history = boolean(data,"history")
    word = questions.normalize(text_value(data,"word",400,optional=True))
    result = []
    for key,(unit,item) in ctx.items.items():
        state = ctx.states.get(key,{})
        if unit_id and unit_id != unit["id"]:
            continue
        weak_mode = state.get("weakMode",state.get("mode")) if state.get("weak") else None
        if kind in ("listen","shadow"):
            relevant = ("listen","dictation") if kind=="listen" else ("shadow",)
            if weak_mode not in relevant and state.get("lastWrong",{}).get("mode",state.get("mode")) not in relevant:
                continue
        elif kind and item["kind"] != kind:
            continue
        if word and questions.normalize(item["en"]) != word:
            continue
        if filter_by=="saved" and key not in ctx.saved or filter_by=="due" and state.get("due",ctx.now+1)>ctx.now:
            continue
        if filter_by=="wrong" and not (state.get("weak") or history and state.get("wrong")):
            continue
        if filter_by=="weak" and memory.level(state,item["kind"],ctx.now) in memory.LEVELS[3:5]:
            continue
        result.append(dict(ctx.reading_item(unit,item),unit=unit["title"],unitId=unit["id"],level=memory.level(state,item["kind"],ctx.now),
                           due=state.get("due"),saved=key in ctx.saved,wrong=state.get("wrong",0),
                           weak=state.get("weak",False),weakMode=weak_mode,attempts=state.get("attempts",0),
                           correct=state.get("correct",0),graded=state.get("graded",0),
                           lastWrong=state.get("lastWrong"),skills=state.get("skills",{})))
    if filter_by=="wrong":
        result.sort(key=lambda i:(i["weak"],i["wrong"],(i["lastWrong"] or {}).get("at",0)),reverse=True)
    elif filter_by=="due":
        result.sort(key=lambda i:i["due"])
    return {"items":result}


def command(ctx,data,action):
    if action=="home":
        return home(ctx)
    if action=="report":
        return progress.report(ctx)
    if action=="select":
        return select(ctx,data)
    if action=="auto":
        require(not ctx.settings["locked"],"请家长先解除教材范围限制。",403)
        use_automatic(ctx.settings,ctx.match["defaultBook"])
        put_prefs(ctx.db,ctx.owner,ctx.settings)
        return home(Context(ctx.db,ctx.owner,ctx.grade))
    require(ctx.book and ctx.units, "当前没有可学习的教材，请家长审核教材或重新选择学习范围。",409)
    if "book" in data:
        require(data["book"]==ctx.book_id,"当前教材已经切换，请从首页重新进入。",409)
    if action=="start":
        return start(ctx,data)
    if action in ("resume","hint","answer","paperMove"):
        current = session(ctx,text_value(data,"id",64))
        if action=="resume":
            return view(ctx,current)
        if action=="paperMove":
            return paper.move(ctx,current,data)
        require(not current["paper"],"纸笔听写请整卷拍照交给家长。",403)
        return (hint if action=="hint" else advance)(ctx,current,data)
    if action=="list":
        return listing(ctx,data)
    key = choice(data,"item",ctx.items)
    args = (ctx.owner,ctx.book_id,key)
    if action=="save":
        saved = boolean(data,"saved",True)
        ctx.db.execute("""INSERT INTO english_concepts(owner,book,item,saved) VALUES(?,?,?,?)
            ON CONFLICT(owner,book,item) DO UPDATE SET saved=excluded.saved""",(*args,saved))
        return {"saved":saved}
    history = rows(ctx.db,"""SELECT at,mode,correct,answer,expected,ms,points,hint,reviewed,
        json_extract(feedback,'$.level') level,json_extract(feedback,'$.due') due
        FROM english_answers WHERE owner=? AND book=? AND item=? AND skipped=0
        ORDER BY rowid DESC LIMIT 50""",args)
    for entry in history:
        if entry["correct"] is not None:
            entry["correct"] = bool(entry["correct"])
    return {"answers":history}


def handle(db,owner,grade,data,*,parent=False):
    reads = {"home","report","list","history","resume"}
    writes = {"select","auto","start","hint","answer","save","paperMove","paperSubmit"}
    try:
        require(isinstance(data,dict),"请输入练习设置。")
        require(data.get("owner",owner)==owner,"只能查看自己的练习。",403)
        action = choice(data,"action",reads | writes)
        require(not parent or action in reads,"请使用学生账号进行练习。",403)
        require("onlineVoice" not in data,"在线语音权限只能由家长设置。",403)
        if action=="paperSubmit":
            return 200,paper.submit(db,owner,data)
        with db:
            db.execute("BEGIN IMMEDIATE" if action in writes else "BEGIN")
            row = db.execute("""SELECT grade FROM users WHERE id=? AND NOT EXISTS
                             (SELECT 1 FROM administrators WHERE owner=users.id)""",(owner,)).fetchone()
            require(row,"请选择有效的学生账号。",403)
            return 200,command(Context(db,owner,row[0],parent),data,action)
    except Invalid as error:
        return error.status,{"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
