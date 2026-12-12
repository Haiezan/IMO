"""Private paintbrush permissions, bounded play leases and first-original receipts."""
import argparse
import base64
from contextlib import closing
from pathlib import Path
import secrets
import time

import admin_console
import family_growth
import game_time
import games
from family_growth import require
from homework import today
from reward_wallet import account_snapshot

APP = "magic_paintbrush"
LEVELS = [(0,"小小画家"),(2,"魔法学徒"),(5,"神笔画师"),(9,"动画魔法师"),(14,"三维造物师"),
          (20,"游戏创造者"),(27,"梦想导演"),(35,"世界建造师"),(44,"创意大师"),(54,"神笔马良")]
SCOPES = ("manage", "view", "download", "review")
BADGES = {"first":"第一笔","beauty":"妙笔生花","themes":"创意无限"}
SCHEMA = """
CREATE TABLE IF NOT EXISTS magic_guardians(
 owner TEXT REFERENCES users(id), actor TEXT REFERENCES administrators(owner),
 scope TEXT CHECK(scope IN ('manage','view','download','review')), PRIMARY KEY(owner,actor,scope));
CREATE TABLE IF NOT EXISTS magic_policy(
 owner TEXT PRIMARY KEY REFERENCES users(id), drawing INTEGER NOT NULL, vision INTEGER NOT NULL,
 beautify INTEGER NOT NULL, rewards INTEGER NOT NULL, points INTEGER NOT NULL, xp INTEGER NOT NULL,
 daily INTEGER NOT NULL, monthly INTEGER NOT NULL, revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS magic_recovery(
 owner TEXT PRIMARY KEY REFERENCES users(id), wrapping BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS magic_sessions(
 owner TEXT REFERENCES users(id), client TEXT, generation TEXT NOT NULL, grade INTEGER NOT NULL,
 expires INTEGER NOT NULL, final INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,client));
CREATE TABLE IF NOT EXISTS magic_originals(
 owner TEXT REFERENCES users(id), digest TEXT, work_key TEXT NOT NULL, day TEXT NOT NULL, mode TEXT NOT NULL,
 PRIMARY KEY(owner,digest));
CREATE INDEX IF NOT EXISTS magic_original_work ON magic_originals(owner,work_key);
CREATE TABLE IF NOT EXISTS magic_stamps(
 owner TEXT REFERENCES users(id), day TEXT, category TEXT, PRIMARY KEY(owner,day,category));
CREATE TABLE IF NOT EXISTS magic_badges(
 owner TEXT REFERENCES users(id), badge TEXT, grade INTEGER, day TEXT, PRIMARY KEY(owner,badge));
CREATE TABLE IF NOT EXISTS magic_claims(
 owner TEXT REFERENCES users(id), day TEXT, digest TEXT, ledger INTEGER UNIQUE REFERENCES family_ledger(id),
 PRIMARY KEY(owner,day), UNIQUE(owner,digest));
"""


def initialize(db):
    db.executescript(SCHEMA)


def settings(db, owner):
    row = db.execute("""SELECT drawing,vision,beautify,rewards,points,xp,daily,monthly,revision
                        FROM magic_policy WHERE owner=?""",(owner,)).fetchone()
    drawing,vision,beautify,rewards,p,x,d,m,rev = row or (1,0,0,0,1,1,3,30,0)
    return dict(drawing=bool(drawing), vision=bool(vision and drawing), beautify=bool(beautify and vision and drawing),
                rewards=bool(rewards), points=p, xp=x, daily=d, monthly=m, revision=rev)


def granted(db, owner, actor, scope):
    require(isinstance(owner,str) and bool(db.execute(
        "SELECT 1 FROM magic_guardians WHERE owner=? AND actor=? AND scope=?", (owner,actor,scope)
    ).fetchone()),"未获得这名学生的相应监护权限。",403)


def configure(db, actor, owner, data):
    with db:
        db.execute("BEGIN IMMEDIATE")
        granted(db,owner,actor,"manage")
        old = settings(db,owner)
        require(type(data.get("revision")) is int and old["revision"] == data["revision"],
                "设置已更新，请刷新后重试。",409)
        flags = [data.get(k) for k in ("drawing","vision","beautify","rewards")]
        require(all(type(v) is bool for v in flags),"请选择开关。")
        require(not flags[2] or flags[1],"请先允许家庭电脑识物。")
        values = [family_growth.integer(data,k,0,limit) for k,limit in
                  (("points",10),("xp",10),("daily",30),("monthly",300))]
        require(values[2] <= values[3],"每日额度不能超过月额度。")
        if not flags[0]:
            flags[1:3] = [False,False]
        db.execute("INSERT OR REPLACE INTO magic_policy VALUES(?,?,?,?,?,?,?,?,?,?)",
                   (owner,*flags,*values,old["revision"]+1))
        admin_console.audit(db,actor,"神笔马良设置",owner,
                            f"画室/识物/美化/奖励 {','.join('开' if x else '关' for x in flags)}，"
                            f"积分/经验 {values[0]}/{values[1]}，日/月能量 {values[2]}/{values[3]}")
        return settings(db,owner)


def recovery(db, owner):
    # A shared browser persists ciphertext only. Return the per-account draft key
    # solely over the authenticated student route, never in a URL or HTML.
    row = db.execute("SELECT wrapping FROM magic_recovery WHERE owner=?",(owner,)).fetchone()
    if not row:
        with db:
            db.execute("INSERT OR IGNORE INTO magic_recovery VALUES(?,?)",(owner,secrets.token_bytes(32)))
        row = db.execute("SELECT wrapping FROM magic_recovery WHERE owner=?",(owner,)).fetchone()
    return dict(key=base64.b64encode(row[0]).decode("ascii"))


def _current_student(db, account):
    # The account was read before potentially slow PNG decoding or queueing.
    # Recheck under the writer lock before attributing a visit, version or award.
    row = db.execute("""SELECT grade FROM users WHERE id=?
                        AND NOT EXISTS(SELECT 1 FROM administrators WHERE owner=users.id)""",
                     (account[0],)).fetchone()
    require(bool(row) and row[0] == account[3], "账号或年级已变更，请重新打开画室。", 409)


def eligible(db, account):
    _current_student(db, account)
    owner, grade = account[0], account[3]
    require(settings(db,owner)["drawing"],"家长已暂停画室，作品仍可查看和下载。",403)
    game_time.allow_next(db,owner)
    allowed,_ = games.eligibility(db,owner,grade,account_snapshot)
    require(allowed,"先完成今天的入园任务，就可以开始画画啦。",403)


def session(db, account, data):
    owner, grade = account[0], account[3]
    action, client = data.get("action"), data.get("client")
    require(action in ("open","pulse","stop") and isinstance(client,str) and 1<=len(client)<=60,
            "请重新打开画板。")
    now = int(time.time())
    with db:
        db.execute("BEGIN IMMEDIATE")
        if action == "open":
            eligible(db,account)
            token = secrets.token_hex(12)
            db.execute("DELETE FROM magic_sessions WHERE expires<?",(now-86400,))
            db.execute("INSERT OR REPLACE INTO magic_sessions VALUES(?,?,?,?,?,0)",
                       (owner,client,token,grade,now+game_time.LEASE))
            game_time.visit(db,owner,grade,APP)
        else:
            token = data.get("generation")
            verify_session(db,account,data,stop=action=="stop")
            if action == "stop":
                db.execute("DELETE FROM magic_sessions WHERE owner=? AND client=?",(owner,client))
            else:
                require(settings(db,owner)["drawing"],"画室已暂停，请保存作品。",403)
                game_time.allow_next(db,owner)
                db.execute("UPDATE magic_sessions SET expires=? WHERE owner=? AND client=?",
                           (now+game_time.LEASE,owner,client))
        game_time.pulse(db,owner,client,stop=action=="stop",source=(grade,APP))
        return dict(generation=token,clock=game_time.status(db,owner))


def verify_session(db,account,data,*,stop=False,save=False):
    client,token = data.get("client"),data.get("generation")
    require(isinstance(token,str) and isinstance(client,str),"请重新打开画板。",409)
    row=db.execute("""SELECT expires,final FROM magic_sessions
        WHERE owner=? AND client=? AND generation=? AND grade=?""",(account[0],client,token,account[3])).fetchone()
    require(bool(row),"画板已经关闭，请重新打开。",409)
    if stop:
        return
    require(not row[1] and row[0]>=time.time()-3,"画板需要重新连接，请继续。",409)
    if save:
        _current_student(db, account)
    if save and (not settings(db,account[0])["drawing"] or game_time.status(db,account[0])["remainingSeconds"]==0):
        db.execute("UPDATE magic_sessions SET final=1 WHERE owner=? AND client=?",(account[0],client))
        return
    if not save:
        eligible(db,account)


def authorize(db, account, data):
    if data["action"] == "save":
        verify_session(db,account,data,save=True)
    elif data["action"] == "copy":
        eligible(db,account)
    else:
        _current_student(db, account)


def progress(db, owner):
    count = db.execute("SELECT count(*) FROM magic_stamps WHERE owner=?",(owner,)).fetchone()[0]
    level = sum(n<=count for n,_ in LEVELS)
    badges = [BADGES[b] for b, in db.execute(
        "SELECT badge FROM magic_badges WHERE owner=? ORDER BY day,badge",(owner,)) if b in BADGES]
    return dict(level=level,title=LEVELS[level-1][1],stamps=count,
                next=LEVELS[level][0] if level<len(LEVELS) else None,badges=badges)


def finish(db,account,data,work):
    """Called from the version commit. Never settle from AI requests or autosaves."""
    import magic_works
    owner,grade = account[0],account[3]
    day=today()
    def badge(key):
        db.execute("INSERT OR IGNORE INTO magic_badges VALUES(?,?,?,?)",(owner,key,grade,day))
    if data["action"]=="adopt":
        badge("beauty")
        return {}
    if data["action"]!="save" or data.get("draft"):
        return {}
    evidence=magic_works.evidence(db,owner,work["id"],work["version"])
    if not evidence["eligible"] or evidence["draft"]:
        return {}
    updated=bool(db.execute("SELECT 1 FROM magic_originals WHERE owner=? AND work_key=?",
                            (owner,work["id"])).fetchone())
    if not db.execute("INSERT OR IGNORE INTO magic_originals VALUES(?,?,?,?,?)",
                      (owner,evidence["digest"],work["id"],day,evidence["mode"])).rowcount:
        return {}
    badge("first")
    def stamp(category):
        return db.execute("INSERT OR IGNORE INTO magic_stamps VALUES(?,?,?)",(owner,day,category)).rowcount
    gained=stamp("revision" if updated else "original")
    if work["mode"] in ("daily","story"):
        gained+=stamp("theme")
        if db.execute("SELECT count(*) FROM magic_stamps WHERE owner=? AND category='theme'",(owner,)).fetchone()[0]>=5:
            badge("themes")
    policy=settings(db,owner)
    amounts=dict(stamps=gained,points=0,xp=0)
    if (not policy["rewards"] or not policy["drawing"] or not (policy["points"] or policy["xp"])
            or db.execute("SELECT 1 FROM magic_claims WHERE owner=? AND day=?",(owner,day)).fetchone()):
        return amounts
    family_growth.ledger(db,owner,owner,day,"神笔马良","每日首次原创",policy["points"],grade,xp=policy["xp"])
    db.execute("INSERT INTO magic_claims VALUES(?,?,?,last_insert_rowid())",(owner,day,evidence["digest"]))
    return dict(stamps=gained,points=policy["points"],xp=policy["xp"])


def assign(db, admin, student, scopes):
    require(set(scopes)<=set(SCOPES),"监护权限不正确。")
    with db:
        db.execute("BEGIN IMMEDIATE")
        row=db.execute("""SELECT a.id,s.id FROM users a JOIN administrators p ON p.owner=a.id
              JOIN users s ON s.name=? WHERE a.name=? AND NOT EXISTS
              (SELECT 1 FROM administrators b WHERE b.owner=s.id)""",(student,admin)).fetchone()
        require(bool(row),"请核对家长账号和学生账号。")
        actor,owner=row
        db.execute("DELETE FROM magic_guardians WHERE owner=? AND actor=?",(owner,actor))
        db.executemany("INSERT INTO magic_guardians VALUES(?,?,?)",[(owner,actor,s) for s in scopes])
        if not db.execute("SELECT 1 FROM magic_guardians WHERE owner=? AND scope='manage'",(owner,)).fetchone():
            db.execute("UPDATE magic_policy SET vision=0,beautify=0,rewards=0,revision=revision+1 WHERE owner=?",(owner,))
        admin_console.audit(db,actor,"主机设置画室监护权限",owner,",".join(scopes) or "全部撤销")


if __name__=="__main__":
    import lan
    parser=argparse.ArgumentParser(description="由家庭主机所有者设置一名学生的画室监护范围。")
    parser.add_argument("--database",required=True,type=Path)
    parser.add_argument("--admin",required=True)
    parser.add_argument("--student",required=True)
    parser.add_argument("--scopes",nargs="*",choices=SCOPES,required=True)
    args=parser.parse_args()
    with closing(lan.connect(args.database.resolve(strict=True))) as conn:
        assign(conn,args.admin,args.student,args.scopes)
    print("画室监护权限已更新。")
