"""Account-wide student wardrobe and private portrait storage."""
from datetime import date, timedelta
from functools import lru_cache
from io import BytesIO
import json
import os
import re
import secrets
import sqlite3
from threading import BoundedSemaphore

from PIL import Image, ImageOps, UnidentifiedImageError

import games
import profile_journal
import growth_awards
import growth_journey
from family_growth import Invalid, busy_response, require
from homework import today
from reward_wallet import account_snapshot

SCHEMA = """
CREATE TABLE IF NOT EXISTS profile_style(
 owner TEXT PRIMARY KEY REFERENCES users(id), frame TEXT NOT NULL DEFAULT '',
 hide_title INTEGER NOT NULL DEFAULT 0, pins TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS profile_grants(
 owner TEXT NOT NULL REFERENCES users(id), item TEXT NOT NULL, day TEXT NOT NULL,
 source TEXT NOT NULL, PRIMARY KEY(owner,item));
CREATE TABLE IF NOT EXISTS profile_photo_access(
 owner TEXT PRIMARY KEY REFERENCES users(id), allowed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS profile_photos(
 owner TEXT PRIMARY KEY REFERENCES users(id), revision TEXT NOT NULL, image BLOB NOT NULL);
"""

ITEMS = {
    "leaf": ("frame","青叶环","🌿","免费领取"),
    "summit": ("frame","山巅光环","🏔️","达到成长等级 3"),
    "owl": ("avatar","阅读小鸮","🦉","完成一次已审核的阅读打卡"),
    "comet": ("avatar","星轨探索者","☄️","积分兑换"),
    "laurel": ("frame","荣誉桂冠","🏅","获得第一枚成长勋章"),
}
PRICE = 20
PHOTO_LIMIT = 512 * 1024
DECODERS = BoundedSemaphore(2)


def price_enabled():
    return os.getenv("MATHATLAS_PROFILE_EXCHANGE") == "1"


def photo_enabled():
    return os.getenv("MATHATLAS_PROFILE_PHOTOS","1") == "1"


def photo_allowed(db, uid):
    return photo_enabled() and bool(db.execute("SELECT 1 FROM profile_photo_access WHERE owner=? AND allowed=1",(uid,)).fetchone())


def style(db, uid):
    row = db.execute("SELECT frame,hide_title,pins FROM profile_style WHERE owner=?",(uid,)).fetchone()
    frame, hidden, pins = row or ("",0,"[]")
    allowed = photo_allowed(db,uid)
    photo = db.execute("SELECT revision FROM profile_photos WHERE owner=?",(uid,)).fetchone() if allowed else None
    return dict(personalization=profile_journal.read(db,uid),frame=frame,hideTitle=bool(hidden),pins=json.loads(pins),allowPhoto=allowed,
                photo=photo[0] if photo else None)


def owned_avatar(db,uid,item):
    if item.startswith("photo:"):
        return photo_allowed(db,uid) and bool(db.execute(
            "SELECT 1 FROM profile_photos WHERE owner=? AND revision=?",(uid,item[6:])).fetchone())
    return item in ITEMS and ITEMS[item][0]=="avatar" and bool(db.execute(
        "SELECT 1 FROM profile_grants WHERE owner=? AND item=?",(uid,item)).fetchone())


def normalize(raw):
    require(0<len(raw)<=PHOTO_LIMIT,"头像文件过大或为空。",413)
    try:
        with Image.open(BytesIO(raw),formats=("JPEG","PNG")) as source:
            require(source.width*source.height<=4_000_000 and getattr(source,"n_frames",1)==1,"请选择静态小图片。")
            source.load()
            image=ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"),(256,256),method=Image.Resampling.LANCZOS)
        out=BytesIO()
        image.info.clear()
        image.save(out,"JPEG",quality=85)
        return out.getvalue()
    except (UnidentifiedImageError,OSError,ValueError,Image.DecompressionBombError) as exc:
        if isinstance(exc,Invalid):
            raise
        raise Invalid(415,"请选择有效的 JPEG 或 PNG 图片。") from exc


def ensure_profile(db,account):
    from student_profile import read
    p=read(db,account)
    db.execute("INSERT OR IGNORE INTO student_profiles VALUES(?, '', '', '[]', '', ?,0)",(account[0],p["avatar"]))
    return p


def change_photo(db,account,owner,version,raw=None):
    from student_profile import read
    try:
        require(account and not account[2] and owner==account[0],"只能更换自己的头像。",403)
        require(photo_allowed(db,owner),"家长尚未开启自定义头像。",403)
        image=None
        if raw is not None:
            require(DECODERS.acquire(blocking=False),"主机正在处理图片，请稍后再试。",503)
            try:
                image=normalize(raw)
            finally:
                DECODERS.release()
        with db:
            db.execute("BEGIN IMMEDIATE")
            require(photo_allowed(db,owner),"照片功能已关闭。",403)
            p=ensure_profile(db,account)
            require(type(version) is int and version==p["version"],"档案已更新，请重新打开。",409)
            if image:
                revision=secrets.token_hex(12)
                db.execute("INSERT OR REPLACE INTO profile_photos VALUES(?,?,?)",(owner,revision,image))
                avatar="photo:"+revision
            else:
                db.execute("DELETE FROM profile_photos WHERE owner=?",(owner,))
                avatar="mountain" if p["avatar"].startswith("photo:") else p["avatar"]
            db.execute("UPDATE student_profiles SET avatar=?,version=version+1 WHERE owner=?",(avatar,owner))
            if image:
                db.execute("DELETE FROM progress WHERE owner=? AND name='avatar'",(owner,))
            return 200,read(db,account)
    except Invalid as exc:
        return exc.status,{"error":str(exc)}
    except sqlite3.OperationalError as exc:
        return busy_response(exc)


def set_photo_access(db,uid,enabled):
    old=db.execute("SELECT allowed FROM profile_photo_access WHERE owner=?",(uid,)).fetchone()
    if bool(old and old[0]) == enabled:
        return
    db.execute("INSERT OR REPLACE INTO profile_photo_access VALUES(?,?)",(uid,enabled))
    if not enabled:
        db.execute("DELETE FROM profile_photos WHERE owner=?",(uid,))
        db.execute("""UPDATE student_profiles SET avatar=CASE WHEN avatar LIKE 'photo:%' THEN 'mountain' ELSE avatar END,
            version=version+1 WHERE owner=?""",(uid,))


@lru_cache(maxsize=1)
def cards():
    return json.loads((games.ASSETS/"stickers/catalog.json").read_text("utf8"))


def award_items(db,uid,day):
    return growth_awards.reconcile(db,uid,day)["awards"]


def grant(db,uid,item,day,source):
    db.execute("INSERT OR IGNORE INTO profile_grants VALUES(?,?,?,?)",(uid,item,day,source))


def wardrobe(db,account):
    from student_profile import PRESETS,read
    uid=account[0]
    day=today()
    awards=award_items(db,uid,day)
    p=read(db,account)
    if p["growth"]["level"]>=3:
        grant(db,uid,"summit",day,"level")
    if any(a["unlockedOn"] for a in awards):
        grant(db,uid,"laurel",day,"achievement")
    if db.execute("""SELECT 1 FROM family_checkins c JOIN family_tasks t ON t.id=c.task
            WHERE t.owner=? AND t.category='reading' AND c.status='approved' LIMIT 1""",(uid,)).fetchone():
        grant(db,uid,"owl",day,"task")
    grants=dict(db.execute("SELECT item,day FROM profile_grants WHERE owner=?",(uid,)))
    items=[]
    def add(key,kind,name,icon,owned,reason,used=False,acquired=None,**extra):
        items.append(dict(id=key,kind=kind,name=name,icon=icon,owned=bool(owned),condition=reason,
                          used=bool(used),acquired=acquired,**extra))
    for key,(name,icon) in PRESETS.items():
        add(key,"avatar",name,icon,True,"免费头像",p["avatar"]==key)
    for key,(kind,name,icon,reason) in ITEMS.items():
        price=PRICE if key=="comet" and price_enabled() else None
        if key=="comet":
            reason=f"{price} 积分兑换" if price else "兑换暂未开放"
        add(key,kind,name,icon,key=="leaf" or key in grants,reason,
            key in (p["avatar"],p["style"]["frame"]),grants.get(key),price=price)
    if p["style"]["photo"]:
        key="photo:"+p["style"]["photo"]
        add(key,"avatar","自定义头像","",True,"仅本人可见",p["avatar"]==key)
    draws=dict(db.execute("""SELECT json_extract(value,'$'),min(stamp) FROM progress WHERE owner=?
        AND name GLOB 'draw:[1-8]:*' AND json_valid(value) GROUP BY value""",(uid,)))
    for card in cards():
        key="card:"+card["id"]
        add(key,"avatar",card["name"],"",card["id"] in draws,"从现有人物收藏获得",p["avatar"]==key,
            draw_day(draws.get(card["id"])))
    level=growth_journey.level_card(db,uid)
    for stage,title,mark in growth_journey.STAGES:
        add("title:"+str(stage),"title",title+" · "+mark,"✦",stage in level["options"],f"达到等级 {stage}",
            not p["style"]["hideTitle"] and stage==level["stage"])
    for kind,options in profile_journal.LOOKS.items():
        for key,(title,icon) in options.items():
            add(key,kind,title,icon,True,"免费装扮",p["style"]["personalization"][kind]==key)
    for a in awards:
        add(a["key"],"badge",a["title"],"🏅",a["unlockedOn"],a["condition"],a["key"] in p["style"]["pins"] and a["unlockedOn"],
            a["firstEarned"],progress=a["progress"],target=a["target"])
    return dict(items=items,identity=p)


def draw_day(stamp):
    if not stamp:
        return None
    from growth_history import event_day
    return event_day(stamp) or None


def summary(db,uid):
    day=today()
    facts=growth_journey.collect(db,uid,"2000-01-01",day)
    days=set(facts.goal_days["math"]) | set(facts.goal_days["english"]) | {r["day"] for r in facts.oral}
    days.update(r[0] for r in db.execute("""SELECT DISTINCT c.day FROM family_checkins c JOIN family_tasks t ON t.id=c.task
        WHERE t.owner=? AND c.status='approved' AND t.category IN ('reading','chinese','math','english') AND c.day<=?""",(uid,day)))
    last=date.fromisoformat(day)
    if day not in days:
        last-=timedelta(days=1)
    streak=0
    while last.isoformat() in days:
        streak+=1
        last-=timedelta(days=1)
    math=[r[2] for r in facts.observations if r[0]=="math"]
    english=[r[2] for r in facts.observations if r[0]=="english"]
    wallet=account_snapshot(db,uid)
    return dict(points=wallet["points"],earned=wallet["earnedPoints"],days=len(days),streak=streak,
                math=len(set(math)),english=len(set(english)),attempts=len(math)+len(english))


def transact(db,account,data):
    from student_profile import read
    uid=account[0]
    try:
        require(not account[2] and data.get("owner")==uid,"只能查看自己的装扮。",403)
        action=data.get("action")
        if action=="timeline":
            with db:
                db.execute("BEGIN IMMEDIATE")
                math_events=[]
                day=today()
                awards=growth_awards.reconcile(db,uid,day,math_events=math_events)["awards"]
                return 200,profile_journal.timeline(db,uid,data.get("cursor"),awards,math_events,day)
        if action in ("open","overview"):
            with db:
                db.execute("BEGIN IMMEDIATE")
                result=wardrobe(db,account)
            with db:
                db.execute("BEGIN")
                result["summary"]=summary(db,uid)
            if action=="overview":
                items=result.pop("items")
                result["badges"]=[x for x in items if x["kind"]=="badge" and x["owned"]]
                result["rewardCount"]=sum(x["owned"] and (x["id"].startswith("card:") or (x["id"] in ITEMS and x["id"]!="leaf")) for x in items)
            return 200,result
        with db:
            db.execute("BEGIN IMMEDIATE")
            p=ensure_profile(db,account)
            item=data.get("item")
            if action=="redeem":
                token=data.get("requestId")
                require(item=="comet" and isinstance(token,str) and re.fullmatch(r"[A-Za-z0-9_-]{8,80}",token),"兑换参数无效。")
                fingerprint="profile:redeem:"+item
                old=db.execute("SELECT fingerprint FROM family_receipts WHERE actor=? AND token=?",(uid,token)).fetchone()
                require(not old or old[0]==fingerprint,"请求标识已用于其他操作。",409)
                if not old and not owned_avatar(db,uid,item):
                    require(price_enabled(),"兑换尚未开放。",403)
                    require(account_snapshot(db,uid)["points"]>=PRICE,"当前积分不足。",409)
                    # A purchase reduces spendable points and leaves lifetime earnings and XP intact.
                    db.execute("""INSERT INTO family_ledger(owner,actor,day,title,reason,points,grade,xp,earned_delta,stars)
                        VALUES(?,?,?,'星轨探索者','档案装扮兑换',?,?,0,0,0)""",(uid,uid,today(),-PRICE,account[3]))
                    grant(db,uid,item,today(),"redeem")
                db.execute("INSERT OR IGNORE INTO family_receipts VALUES(?,?,?)",(uid,token,fingerprint))
                return 200,{"owned":True}
            require(type(data.get("version")) is int and data["version"]==p["version"],"档案已更新，请重新打开衣柜。",409)
            db.execute("INSERT OR IGNORE INTO profile_style(owner) VALUES(?)",(uid,))
            if action in ("preferences","background","skin"):
                profile_journal.save(db,uid,action,data)
            elif action=="frame":
                require(item in ("","leaf") or (isinstance(item,str) and item in ITEMS and ITEMS[item][0]=="frame" and
                        db.execute("SELECT 1 FROM profile_grants WHERE owner=? AND item=?",(uid,item)).fetchone()),"尚未获得此头像框。",403)
                db.execute("UPDATE profile_style SET frame=? WHERE owner=?",(item,uid))
            elif action=="title":
                require(isinstance(item,str),"请选择有效的称号。")
                if item:
                    level=growth_journey.level_card(db,uid)
                    options={"title:"+str(stage):stage for stage in level["options"]}
                    require(isinstance(item,str) and item in options,"称号尚未解锁。",403)
                    db.execute("INSERT OR REPLACE INTO growth_display_titles VALUES(?,?)",(uid,options[item]))
                db.execute("UPDATE profile_style SET hide_title=? WHERE owner=?",(not item,uid))
            elif action=="pins":
                pins=data.get("pins")
                require(isinstance(pins,list) and len(pins)<=3 and all(isinstance(x,str) for x in pins)
                        and len(set(pins))==len(pins),"最多展示三枚不同的徽章。")
                eligible={a["key"] for a in award_items(db,uid,today()) if a["unlockedOn"]}
                require(set(pins)<=eligible,"请从已获得徽章中选择。",403)
                db.execute("UPDATE profile_style SET pins=? WHERE owner=?",(json.dumps(pins),uid))
            else:
                raise Invalid(400,"未知的装扮操作。")
            db.execute("UPDATE student_profiles SET version=version+1 WHERE owner=?",(uid,))
            return 200,read(db,account)
    except Invalid as exc:
        return exc.status,{"error":str(exc)}
    except sqlite3.OperationalError as exc:
        return busy_response(exc)
