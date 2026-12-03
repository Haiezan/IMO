"""Student display identity for the family server."""
import json
import profile_collection
import unicodedata

from admin_console import audit
from games import owns_card
from growth_journey import level_card

DEFAULT_NAME = "小小探索者"
PRESETS = {"mountain": ["山间探索者", "⛰️"], "fox": ["森林小狐", "🦊"],
           "robot": ["科学小助手", "🤖"], "space": ["星际探险家", "🚀"]}
SCHEMA = """
CREATE TABLE IF NOT EXISTS student_profiles(
 owner TEXT PRIMARY KEY REFERENCES users(id), nickname TEXT NOT NULL, signature TEXT NOT NULL,
 interests TEXT NOT NULL, goal TEXT NOT NULL, avatar TEXT NOT NULL, version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS student_profile_controls(
 owner TEXT PRIMARY KEY REFERENCES users(id), student_name TEXT NOT NULL, version INTEGER NOT NULL);
CREATE VIEW IF NOT EXISTS parent_student_labels AS
 SELECT u.id,u.grade,coalesce(nullif(c.student_name,'') || ' · ','') || u.name AS name
 FROM users u LEFT JOIN student_profile_controls c ON c.owner=u.id;
"""


def clean(value, limit):
    if not isinstance(value, str) or any(unicodedata.category(ch) in ("Cc","Cs","Zl","Zp")
            or ch in "<>" or unicodedata.bidirectional(ch) in ("RLO","LRO","LRE","RLE","PDF","LRI","RLI","FSI","PDI") for ch in value):
        raise ValueError("请使用单行文字，去掉控制字符和尖括号。")
    value = value.strip()
    if len(value) > limit:
        raise ValueError(f"这项内容最多可写 {limit} 个字。")
    return value


def read(db, account):
    uid = account[0]
    row = db.execute("SELECT nickname,signature,interests,goal,avatar,version FROM student_profiles WHERE owner=?", (uid,)).fetchone()
    if row:
        nickname, signature, tags, goal, avatar, version = row
    else:
        nickname, signature, tags, goal, avatar, version = "", "", "[]", "", "mountain", 0
        old = db.execute("SELECT value FROM progress WHERE owner=? AND name='avatar'", (uid,)).fetchone()
        if old:
            try:
                card = json.loads(old[0])
                if owns_card(db, uid, account[3], card):
                    avatar = "card:" + card
            except ValueError:
                pass
    style=profile_collection.style(db,uid)
    if avatar.startswith("photo:") and avatar != "photo:"+str(style["photo"]):
        avatar="mountain"
    level = level_card(db,uid)
    return dict(style=style,growth={k:level[k] for k in ("level","xp","start","end","title")},owner=uid, nickname=nickname, displayName=nickname or DEFAULT_NAME, signature=signature,
                interests=json.loads(tags), goal=goal, avatar=avatar, version=version, grade=account[3])


def update(db, account, data):
    if account[2] or data.get("owner") != account[0]:
        return 403, {"error": "只能修改自己的档案。"}
    if set(data) != {"owner","version","nickname","signature","interests","goal","avatar"} or type(data["version"]) is not int:
        return 400, {"error": "请重新打开编辑档案。"}
    try:
        nick = clean(data["nickname"], 16)
        sig = clean(data["signature"], 48)
        goal = clean(data["goal"], 40)
        tags = data["interests"]
        if not isinstance(tags,list) or len(tags)>5:
            raise ValueError("最多选择五项兴趣。")
        tags = list(dict.fromkeys(clean(t,10) for t in tags))
        if "" in tags:
            raise ValueError("兴趣标签需要填写名称。")
        avatar = clean(data["avatar"], 128)
    except ValueError as err:
        return 400, {"error": str(err)}
    with db:
        db.execute("BEGIN IMMEDIATE")
        current = read(db,account)
        if current["version"] != data["version"]:
            return 409, {"error":"档案在其他页面有更新，请重新读取后再保存。"}
        if avatar not in PRESETS and not profile_collection.owned_avatar(db,account[0],avatar) and not (avatar.startswith("card:") and owns_card(db,account[0],account[3],avatar[5:])):
            return 403, {"error":"请先取得这个头像。"}
        db.execute("""INSERT INTO student_profiles VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner) DO UPDATE SET
            nickname=excluded.nickname,signature=excluded.signature,interests=excluded.interests,
            goal=excluded.goal,avatar=excluded.avatar,version=excluded.version""",
            (account[0],nick,sig,json.dumps(tags,ensure_ascii=False),goal,avatar,current["version"]+1))
        if avatar.startswith("card:"):
            db.execute("""INSERT INTO progress VALUES(?,'avatar',strftime('%s','now'),?) ON CONFLICT(owner,name)
                DO UPDATE SET value=excluded.value,stamp=excluded.stamp""",(account[0],json.dumps(avatar[5:])))
        else:
            db.execute("DELETE FROM progress WHERE owner=? AND name='avatar'",(account[0],))
        return 200, read(db,account)


def save_student_name(db, account, data):
    if not account[2]:
        return 403, {}
    if set(data)-{"allowPhoto"} != {"id","studentName","version"} or ("allowPhoto" in data and type(data["allowPhoto"]) is not bool) or not isinstance(data["id"],str) or type(data["version"]) is not int:
        return 400, {}
    try:
        name = clean(data["studentName"],32)
    except ValueError as err:
        return 400, {"error":str(err)}
    uid = data["id"]
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("SELECT id FROM users WHERE id=? AND id NOT IN (SELECT owner FROM administrators)",(uid,)).fetchone():
            return 404, {}
        row = db.execute("SELECT version FROM student_profile_controls WHERE owner=?",(uid,)).fetchone()
        version = row[0] if row else 0
        if version != data["version"]:
            return 409, {"error":"姓名在其他页面有更新，请刷新。"}
        db.execute("""INSERT INTO student_profile_controls VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET
            student_name=excluded.student_name,version=excluded.version""",(uid,name,version+1))
        if "allowPhoto" in data:
            profile_collection.set_photo_access(db,uid,data["allowPhoto"])
        audit(db,account[0],"更新档案管理设置",uid,"")
        return 200, {"version":version+1}
