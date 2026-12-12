"""Private character settings attached to an immutable, finished drawing version."""
import re
import time
import unicodedata

from family_growth import choice, integer, require, text_value
import magic_policy

LIMIT = 100
FIELDS = ("work", "version", "name", "personality", "actionName", "scene", "speed",
          "loop", "cutout", "revision", "updated")
SELECT = """SELECT work,version,name,personality,action_name,scene,speed,loop,cutout,
                   revision,updated_ns / 1000000000 FROM magic_life_cards"""
KEY = " WHERE owner=? AND work=? AND version=?"
CONFLICT = "角色卡在另一处更改过，请重新打开。"

DDL = (
    """CREATE TABLE IF NOT EXISTS magic_life_cards(
        owner TEXT NOT NULL, work TEXT NOT NULL, version INTEGER NOT NULL,
        name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 16),
        personality TEXT NOT NULL CHECK(personality IN ('brave','gentle','curious')),
        action_name TEXT NOT NULL CHECK(action_name IN ('jump','fly','dance','swim')),
        scene TEXT NOT NULL CHECK(scene IN ('sky','forest','sea','night')),
        speed REAL NOT NULL CHECK(speed IN (0.75,1,1.5)),
        loop INTEGER NOT NULL CHECK(loop IN (0,1)), cutout INTEGER NOT NULL CHECK(cutout IN (0,1)),
        revision INTEGER NOT NULL CHECK(revision>0), updated_ns INTEGER NOT NULL,
        PRIMARY KEY(owner,work,version),
        FOREIGN KEY(owner,work,version) REFERENCES magic_work_versions(owner,work,version)
            ON DELETE CASCADE)""",
    """CREATE INDEX IF NOT EXISTS magic_life_recent
       ON magic_life_cards(owner,updated_ns DESC,work,version)""",
    # Keep only the revision after deletion. Reusing 1 on recreation would let
    # a delayed delete or edit from the old card modify a new one.
    """CREATE TABLE IF NOT EXISTS magic_life_deletions(
        owner TEXT NOT NULL, work TEXT NOT NULL, version INTEGER NOT NULL,
        revision INTEGER NOT NULL CHECK(revision>0), PRIMARY KEY(owner,work,version),
        FOREIGN KEY(owner,work,version) REFERENCES magic_work_versions(owner,work,version)
            ON DELETE CASCADE)""",
)


def initialize(db):
    with db:
        for statement in DDL:
            db.execute(statement)


def _key(owner, data):
    work, version = data.get("work"), data.get("version")
    require(isinstance(work, str) and re.fullmatch(r"[a-zA-Z0-9._:-]{1,96}", work), "请先选择原画。")
    if isinstance(version, str) and re.fullmatch("[0-9]{1,12}", version):
        version = int(version)
    require(type(version) is int and 0 < version < 10**12, "请先选择原画版本。")
    return owner, work, version


def _card(row):
    if row is None:
        return None
    card = dict(zip(FIELDS, row))
    card["loop"], card["cutout"] = bool(card["loop"]), bool(card["cutout"])
    return card


def read(db, owner, d):
    require(d.get("owner", owner) == owner, "请使用自己的账号。", 403)
    if d.get("action", "list") == "list":
        rows = db.execute(SELECT + " WHERE owner=? ORDER BY updated_ns DESC,work,version LIMIT ?", (owner,LIMIT))
        return dict(items=[_card(r) for r in rows])
    require(d.get("action") == "detail", "请重新选择角色卡。")
    return dict(card=_card(db.execute(SELECT + KEY, _key(owner,d)).fetchone()))


def _nickname(d):
    name = text_value(d, "name", 16)
    name = unicodedata.normalize("NFKC", name)
    # The name is display-only. Never pass it to a model, file path or expression.
    compact = re.sub(r"[ ·-]", "", name.casefold())
    require(d["name"].isprintable() and len(name) <= 16
            and re.fullmatch(r"[a-zA-Z\u3400-\u9fff](?:[ ·-]?[a-zA-Z\u3400-\u9fff])*", name)
            and not re.search(
                r"电话|手机|住址|地址|姓名|我叫|学校|小学|中学|班级|爸爸|妈妈|身份证|微信|账号|密码|验证码|邮箱|联系|"
                r"网址|链接|忽略|指令|提示词|脚本|色情|裸露|自杀|血腥|[零一二三四五六七八九幺两]{5}|"
                r"https?|www|wechat|wxid|qq|email|phone|password|address|school|javascript|ignoreinstructions",
                compact),
            "请用 1 至 16 字的角色昵称，不要写个人资料、联系方式或链接。")
    return name


def _settings(d):
    speed = d.get("speed")
    require(type(speed) in (int, float) and speed in (.75, 1, 1.5), "请选择播放速度。")
    require(type(d.get("loop")) is bool and type(d.get("cutout")) is bool, "请确认循环和抠图选项。")
    return dict(name=_nickname(d), personality=choice(d,"personality",("brave","gentle","curious")),
                actionName=choice(d,"actionName",("jump","fly","dance","swim")),
                scene=choice(d,"scene",("sky","forest","sea","night")),
                speed=speed, loop=d["loop"], cutout=d["cutout"])


def write(db, account, d, *, current_account=None):
    require(account and not account[2] and d.get("owner") == account[0], "请使用自己的学生账号。", 403)
    action = choice(d, "action", ("save","delete"))
    key = _key(account[0], d)
    revision = integer(d, "revision", 0 if action == "save" else 1)
    with db:
        db.execute("BEGIN IMMEDIATE")
        if current_account is not None:
            require(current_account(db) == account, "会话已变化，请重新登录。", 401)
        if action == "save":
            # Creating a character needs active play time, not a draft's final-save grace.
            magic_policy.verify_session(db, account, d)
        else:
            # Owners can erase private cards even when creation has been paused.
            magic_policy.authorize(db, account, d)

        prior = _card(db.execute(SELECT + KEY, key).fetchone())
        if action == "delete":
            if prior is None:
                require(db.execute("SELECT revision FROM magic_life_deletions" + KEY, key).fetchone()
                        == (revision,), CONFLICT, 409)
            else:
                require(revision == prior["revision"], CONFLICT, 409)
                db.execute("DELETE FROM magic_life_cards" + KEY, key)
                db.execute("INSERT INTO magic_life_deletions VALUES(?,?,?,?)", (*key, revision))
            return dict(deleted=True)

        source = db.execute("""SELECT 1 FROM magic_work_versions v JOIN magic_works w
            ON w.owner=v.owner AND w.id=v.work WHERE v.owner=? AND v.work=? AND v.version=?
            AND v.draft=0 AND w.kind='drawing'""", key).fetchone()
        require(source, "请选择已完成的原画版本。", 404)
        values = _settings(d)
        if prior is not None:
            if revision <= prior["revision"] and all(prior[k] == v for k, v in values.items()):
                return dict(card=prior)
            require(revision == prior["revision"], CONFLICT, 409)
            db.execute("""UPDATE magic_life_cards SET name=?,personality=?,action_name=?,scene=?,speed=?,
                loop=?,cutout=?,revision=revision+1,updated_ns=?""" + KEY, (*values.values(),time.time_ns(),*key))
        else:
            require(revision == 0, CONFLICT, 409)
            count = db.execute("SELECT count(*) FROM magic_life_cards WHERE owner=?", (account[0],)).fetchone()[0]
            require(count < LIMIT, "已保存 100 张角色卡，请先整理一下。", 409)
            removed = db.execute("SELECT revision FROM magic_life_deletions" + KEY, key).fetchone()
            if removed:
                db.execute("DELETE FROM magic_life_deletions" + KEY, key)
            version = removed[0] + 1 if removed else 1
            db.execute("INSERT INTO magic_life_cards VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                       (*key,*values.values(),version,time.time_ns()))
        return dict(card=_card(db.execute(SELECT + KEY, key).fetchone()))
