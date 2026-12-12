"""Spaced practice, parent plans and evidence-based Chinese reports."""
from datetime import date,timedelta
import hashlib
import json
import random
import time

import chinese_catalog as catalog
from family_growth import require
import growth_learning
import growth_trial
import game_time
from homework import today

INTERVALS=(1,3,7,14,30)
GAMES={"拼音大冒险":"拼音","汉字积木":"识字","汉字消消乐":"识字","笔顺小画家":"书写","词语列车":"词语",
       "成语接龙":"词语","古诗寻宝":"古诗词","句子拼图":"句子","阅读侦探":"阅读","故事创造家":"写作",
       "听写挑战":"书写","语文知识闯关":"综合"}
SCHEMA="""
CREATE TABLE IF NOT EXISTS chinese_mastery(owner TEXT REFERENCES users(id),book TEXT,skill TEXT,kind TEXT,
 stage INTEGER NOT NULL,attempts INTEGER NOT NULL,correct INTEGER NOT NULL,streak INTEGER NOT NULL,
 due TEXT NOT NULL,day TEXT NOT NULL,PRIMARY KEY(owner,book,skill,kind));
CREATE INDEX IF NOT EXISTS chinese_review_due ON chinese_mastery(owner,due);
CREATE TABLE IF NOT EXISTS chinese_bookmarks(owner TEXT PRIMARY KEY REFERENCES users(id),book TEXT NOT NULL,lesson TEXT NOT NULL,page INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chinese_plans(owner TEXT PRIMARY KEY REFERENCES users(id),settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chinese_item_times(session TEXT REFERENCES chinese_sessions(id),slot INTEGER,opened REAL NOT NULL,elapsed INTEGER,PRIMARY KEY(session,slot));
CREATE TABLE IF NOT EXISTS chinese_daily_sets(owner TEXT REFERENCES users(id),day TEXT,signature TEXT,session TEXT REFERENCES chinese_sessions(id),PRIMARY KEY(owner,day,signature));
CREATE TABLE IF NOT EXISTS chinese_session_modes(session TEXT PRIMARY KEY REFERENCES chinese_sessions(id),
 mode TEXT NOT NULL,game TEXT NOT NULL,started INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chinese_hints(session TEXT REFERENCES chinese_sessions(id),slot INTEGER,PRIMARY KEY(session,slot));
CREATE TABLE IF NOT EXISTS chinese_saved(owner TEXT REFERENCES users(id),book TEXT,lesson TEXT,word TEXT,
 day TEXT NOT NULL,PRIMARY KEY(owner,book,lesson,word));
CREATE TABLE IF NOT EXISTS chinese_badges(owner TEXT REFERENCES users(id),name TEXT,day TEXT NOT NULL,PRIMARY KEY(owner,name));
CREATE TABLE IF NOT EXISTS chinese_vocabulary(owner TEXT REFERENCES users(id),kind TEXT,term TEXT,day TEXT NOT NULL,PRIMARY KEY(owner,kind,term));
CREATE TABLE IF NOT EXISTS chinese_clock(owner TEXT REFERENCES users(id),day TEXT,minute INTEGER,PRIMARY KEY(owner,day,minute));
"""


def settings(db,uid):
    row=db.execute("SELECT settings FROM chinese_plans WHERE owner=?",(uid,)).fetchone()
    return json.loads(row[0]) if row else {"count":8,"minutes":8,"book":"","units":[],"goal":"综合"}


def configure(db,uid,d):
    cfg={k:d.get(k) for k in ("count","minutes","book","units","goal")}
    for k,limit in (("count",80),("minutes",60)):
        require(type(cfg[k]) is int and 1<=cfg[k]<=limit,"请检查时长与题量。")
    require(cfg["goal"] in (*catalog.KINDS,"综合"),"专项无效。")
    require(isinstance(cfg["units"],list) and all(isinstance(i,str) for i in cfg["units"]),"单元无效。")
    if cfg["book"]:
        b=catalog.lookup(db,cfg["book"],catalog.published(db,cfg["book"]))
        require(set(cfg["units"])<={u["id"] for u in b["units"]},"请选择本书的单元。")
    else: require(cfg["book"]=="" and not cfg["units"],"请先选书。")
    preferred=settings(db,uid).get("preferredBook")
    if preferred:cfg["preferredBook"]=preferred
    db.execute("INSERT OR REPLACE INTO chinese_plans VALUES(?,?)",(uid,catalog.encode(cfg)))
    return cfg


def allowed(db,uid,b):
    cfg=settings(db,uid)
    require(not cfg["book"] or cfg["book"]==b["id"],"家长已限定教材范围。",403)
    return [l for u in b["units"] if not cfg["units"] or u["id"] in cfg["units"] for l in u["lessons"]]


def observe(db,uid,book,q,ok,sid,slot):
    day=today()
    prior=db.execute("""SELECT stage,streak,due,day FROM chinese_mastery WHERE owner=? AND book=? AND skill=? AND kind=?""",
                     (uid,book,q["skill"],q["kind"])).fetchone()
    hint=db.execute("SELECT 1 FROM chinese_hints WHERE session=? AND slot=?",(sid,slot)).fetchone()
    independent=ok and not hint
    stage,streak,due,last=prior or (0,0,day,"")
    if independent:
        if last!=day and due<=day: stage=min(5,stage+1)
        streak+=1
    else: stage=max(0,stage-1) if ok else 0;streak=0
    if not prior or not independent or due<=day:
        interval=INTERVALS[max(0,stage-1)]
        timing=db.execute("SELECT elapsed FROM chinese_item_times WHERE session=? AND slot=?",(sid,slot)).fetchone()
        if independent and timing and timing[0] and timing[0]>75: interval=max(1,round(interval*.75))
        due=(date.fromisoformat(day)+timedelta(days=interval)).isoformat()
    db.execute("""INSERT INTO chinese_mastery VALUES(?,?,?,?,?,1,?,?,?,?)
               ON CONFLICT(owner,book,skill,kind) DO UPDATE SET stage=excluded.stage,attempts=attempts+1,
               correct=correct+excluded.correct,streak=excluded.streak,due=excluded.due,day=excluded.day""",
               (uid,book,q["skill"],q["kind"],stage,int(ok),streak,due,day))
    term=q.get("target")
    if term and independent and stage>=3:
        category="汉字" if len(term)==1 else "词语"
        db.execute("INSERT OR IGNORE INTO chinese_vocabulary VALUES(?,?,?,?)",(uid,category,term,day))
        if category=="汉字":
            n=db.execute("SELECT count(*) FROM chinese_vocabulary WHERE owner=? AND kind='汉字'",(uid,)).fetchone()[0]
            if n>=100: badge(db,uid,"百字小能手")
            if n>=1000: badge(db,uid,"千字探索家")
    if independent and stage>=3 and q.get("game")=="成语接龙": badge(db,uid,"成语小专家")
    minute=int(time.time()//60)
    db.execute("INSERT OR IGNORE INTO chinese_clock VALUES(?,?,?)",(uid,day,minute))
    if independent and stage>=3: badge(db,uid,{"拼音":"拼音小达人","识字":"汉字小博士","古诗词":"古诗小诗人","阅读":"阅读小侦探"}.get(q["kind"],"独立复习小能手"))
    from admin_console import rows
    goals=rows(db,"""SELECT * FROM growth_learning_goals WHERE owner=? AND domain='chinese' AND session_key=? AND day=? AND state='open'""",(uid,sid,day))
    if goals and growth_trial.is_active(db,uid):
        return growth_learning.observe_item(db,goals[0],q["id"],bool(independent),f"chinese:{sid}:{slot}")


def reserve(db,uid,grade,sid,book,qs,purpose="new"):
    require(growth_trial.is_active(db,uid),"该账号没有启用 B 档目标。")
    day=today()
    keys=[]
    for i,q in enumerate(qs):
        ck="chinese:"+book+":"+q["kind"]+":"+q["skill"]
        if ck not in [x[1] for x in keys]:
            prior=db.execute("SELECT stage,due FROM chinese_mastery WHERE owner=? AND book=? AND skill=? AND kind=?",
                             (uid,book,q["skill"],q["kind"])).fetchone()
            stage=0 if not prior else prior[0]
            eligible=(purpose=="new" and not prior) or (purpose=="review" and prior and prior[1]<=day)
            if eligible and growth_learning.unclaimed(db,uid,ck,purpose,stage):
                keys.append((q["id"],ck,stage,i))
    require(keys,"所选题单没有符合预约条件的知识点。",409)
    require(not db.execute("SELECT 1 FROM growth_learning_goals WHERE owner=? AND day=? AND purpose=? AND state<>'cancelled'",(uid,day,purpose)).fetchone(),"今天已预约同类目标。",409)
    import secrets
    token=secrets.token_hex(16)
    db.execute("INSERT INTO growth_learning_goals(id,owner,grade,day,purpose,domain,session_key,state) VALUES(?,?,?,?,?,'chinese',?,'open')",(token,uid,grade,day,purpose,sid))
    db.executemany("INSERT INTO growth_learning_items(goal,item,content_key,stage,idx) VALUES(?,?,?,?,?)",[(token,*k) for k in keys])
    growth_trial.lock_price(db,uid,"learn",token)


def badge(db,uid,name):
    db.execute("INSERT OR IGNORE INTO chinese_badges VALUES(?,?,?)",(uid,name,today()))


def daily_limit(cfg):
    return min(cfg["count"], max(1, 2 * cfg["minutes"]))


def pick(db,uid,b,qs,d):
    mode=d.get("mode","顺序")
    require(mode in ("顺序","乱序","每日","到期","薄弱","游戏"),"练习模式无效。")
    level=d.get("difficulty","全部")
    require(level in (*catalog.LEVELS,"全部"),"难度无效。")
    skill=d.get("skill","")
    require(isinstance(skill,str) and len(skill)<=500,"知识点无效。")
    qs=[q for q in qs if (not skill or q["skill"]==skill) and (level=="全部" or q.get("difficulty",catalog.LEVELS[0])==level)]
    if mode=="游戏":
        game=d.get("game")
        require(game in GAMES,"游戏不存在。")
        game_time.allow_next(db,uid)
        qs=[q for q in qs if game=="语文知识闯关" or q.get("game")==game]
    if mode in ("每日","到期","薄弱"):
        states={(s,k):(st,due) for s,k,st,due in db.execute("SELECT skill,kind,stage,due FROM chinese_mastery WHERE owner=? AND book=?",(uid,b["id"]))}
        day=today()
        rng=random.Random(hashlib.sha256((day+uid+b["id"]).encode()).digest())
        rng.shuffle(qs)
        def rank(q):
            s=states.get((q["skill"],q["kind"]))
            return (0 if s and s[1]<=day else 1 if s and s[0]<2 else 2 if not s else 3)
        if mode=="到期":
            # A single answer reschedules the entire skill, not just one prompt.
            unique={}
            for q in qs:
                if rank(q)==0: unique.setdefault((q["skill"],q["kind"]),q)
            qs=list(unique.values())
        if mode=="薄弱": qs=[q for q in qs if (q["skill"],q["kind"]) in states and states[(q["skill"],q["kind"])][0]<2]
        qs.sort(key=rank)
        if mode=="每日":
            qs=qs[:daily_limit(settings(db,uid))]
    if mode in ("乱序","游戏"): random.SystemRandom().shuffle(qs)
    return qs


def progress(db,uid):
    entries=db.execute("""SELECT s.book,a.qid,count(*),sum(a.correct),min(a.day),max(a.day)
        FROM chinese_answers a JOIN chinese_sessions s ON s.id=a.session WHERE s.owner=? GROUP BY s.book,a.qid""",(uid,)).fetchall()
    tried={(b,q): (n,c,first,last) for b,q,n,c,first,last in entries}
    units=[]
    for key,rev in db.execute("SELECT book,live FROM chinese_books WHERE live IS NOT NULL"):
        book=catalog.lookup(db,key,rev)
        try: permitted={l["id"] for l in allowed(db,uid,book)}
        except ValueError: continue
        for u in book["units"]:
            qs=[q for l in u["lessons"] if l["id"] in permitted for q in l["questions"]]
            if qs: units.append(dict(book=book["title"],title=u["title"],done=sum((key,q["id"]) in tried for q in qs),total=len(qs)))
    counts=db.execute("""SELECT day,count(DISTINCT minute) FROM chinese_clock WHERE owner=? GROUP BY day ORDER BY day""",(uid,)).fetchall()
    vocab=list(db.execute("SELECT day,kind,count(*) FROM chinese_vocabulary WHERE owner=? GROUP BY day,kind ORDER BY day",(uid,)))
    days={}
    for b,r in db.execute("SELECT DISTINCT book,revision FROM chinese_sessions WHERE owner=?",(uid,)):
        mapping={q["id"]:q["kind"] for l in catalog.lesson_list(catalog.lookup(db,b,r)) for q in l["questions"]}
        for qid,day in db.execute("""SELECT DISTINCT a.qid,a.day FROM chinese_answers a JOIN chinese_sessions s ON s.id=a.session
                                   WHERE s.owner=? AND s.book=? AND s.revision=?""",(uid,b,r)):
            if qid in mapping: days.setdefault(mapping[qid],set()).add(day)
    return dict(units=units,minutes=dict(counts),vocabulary=[dict(day=d,kind=k,n=n) for d,k,n in vocab],skillDays={k:len(v) for k,v in days.items()})


def snapshot(db,uid):
    import chinese_review
    reviews=chinese_review.summary(db,uid)
    mastery=[dict(skill=s,kind=k,stage=st,attempts=n,correct=c,due=d,book=b) for s,k,st,n,c,d,b in
             db.execute("SELECT skill,kind,stage,attempts,correct,due,book FROM chinese_mastery WHERE owner=? ORDER BY due,skill",(uid,))]
    badges=[dict(name=n,day=d) for n,d in db.execute("SELECT name,day FROM chinese_badges WHERE owner=? ORDER BY day,name",(uid,))]
    saved=[dict(book=b,lesson=l,word=w) for b,l,w in db.execute("SELECT book,lesson,word FROM chinese_saved WHERE owner=? ORDER BY day DESC,word",(uid,))]
    counts=db.execute("""SELECT count(DISTINCT minute) FROM chinese_clock WHERE owner=? AND day=?""",(uid,today())).fetchone()[0]
    return dict(progress=progress(db,uid),trial=growth_trial.is_active(db,uid),mastery=mastery,badges=badges,saved=saved,activeMinutes=counts,settings=settings(db,uid),
                due=sum(reviews["skills"].values()),reviews=reviews,games=GAMES)
