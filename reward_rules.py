"""Parent-set reward amounts for one student. Sources resolve terms when an activity is agreed."""
import sqlite3

from admin_console import audit


FIELDS = ("points", "xp", "stars")
MAXIMUM = 999


def catalog(db, owner):
    from english_engine import editable_prefs
    from family_growth import CATEGORIES, current_grade, point_scale
    rules = {}
    english = editable_prefs(db,owner,current_grade(db,owner))
    family_tiers = " / ".join(str(n) for n in point_scale(db,owner))

    def add(key, group, title, description, points=0, xp=0, stars=0):
        rules[key] = dict(key=key, group=group, title=title, description=description,
                          defaults=dict(points=points, xp=xp, stars=stars))

    math = "答题 · A 档"
    add("math.original", math, "奥数原题", "题库、每日、专项和整卷沿用同一题的首对资格。", 10, stars="原题难度星数")
    for subject, title in (("math","数学"), ("en","英语"), ("zh","语文"), ("life","生活")):
        add("basic."+subject, math, title+"基础题", "主机核实的基础题首次答对时结算。", 1)
    add("math.review", math, "原题到期复习", "已领过首对奖励的原题，在到期的错题复习或每日练习中再次答对。", 10, stars="原题难度星数")
    add("basic.review", math, "基础题到期复习", "已领过首对奖励的基础题，在到期的错题复习或每日练习中再次答对。", 1)
    for key, title in (("first","首次独立答对"), ("review","到期复习答对"), ("master","首次基本掌握")):
        amount = english[key+"Points"]
        add("english."+key, "教材英语 · A 档", title,
            f"以教材练习开启时的约定结算。当前每日积分上限及最多计奖作答数为 {english['cap']}。", amount, amount)
    for key, title in CATEGORIES.items():
        add("family."+key, "家庭任务与打卡", title+"任务", "按任务约定结算；B 档家庭任务沿用当日预算，纯记录任务只记足迹。",
            family_tiers, "按任务约定和难度")
    add("checkin.daily", "日常打卡", "每日登录签到", "每天首次进入学生端时结算一次，各年级共用。")
    for key,title,score,stars in (("pass","合格","60～89",1), ("excellent","优秀","90～100",2)):
        add("homework."+key, "作业打卡", "作业"+title, f"作业评分 {score} 分，更正时按提交时的约定结算。", stars=stars)
    for key,title,score,stars in (("pass","达标","4～5",3), ("good","熟练","6～7",5), ("excellent","优秀","8",7)):
        add("oral."+key, "英语口语", "口语"+title, f"结课评分 {score} 分。每日最多两项主题，同日复练按已发金额补差额。", stars=stars)
    add("trial.original","成长试点 · B 档","原题首次答对","每天前 5 道不同原题首次答对可获积分和经验；首对星每天合计最多 5 颗。",stars="按难度，日限 5 星")
    add("trial.learn", "成长试点 · B 档", "预约学习目标", "适用已启用 B 档的孩子，每天最多两个不同目的的目标。", 5, 4)
    add("trial.break", "成长试点 · B 档", "首次掌握突破", "适用已启用 B 档的孩子，每天最多一个经核实的突破。", xp=3)
    add("trial.stage", "成长试点 · B 档", "每周挑战阶段奖", "适用已启用 B 档的孩子，每周一次，需跨日行动和当周新回顾。", 5, 5)
    return rules


def initialize(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS family_reward_rule_versions(
          owner TEXT PRIMARY KEY REFERENCES users(id), version INTEGER NOT NULL CHECK(version>=1));
        CREATE TABLE IF NOT EXISTS family_reward_rules(
          owner TEXT NOT NULL REFERENCES users(id), rule TEXT NOT NULL,
          points INTEGER CHECK(points BETWEEN 0 AND 999), xp INTEGER CHECK(xp BETWEEN 0 AND 999),
          stars INTEGER CHECK(stars BETWEEN 0 AND 999), PRIMARY KEY(owner,rule));
    """)


def overrides(db, owner, key):
    try:
        row = db.execute("SELECT points,xp,stars FROM family_reward_rules WHERE owner=? AND rule=?",
                         (owner,key)).fetchone()
    except sqlite3.OperationalError as error:
        # Older standalone activity stores can still use their built-in amounts.
        if str(error) != "no such table: family_reward_rules":
            raise
        return {}
    return {field:value for field,value in zip(FIELDS, row or ()) if value is not None}


def effective(db, owner, key, *, points, xp, stars):
    return dict(points=points,xp=xp,stars=stars) | overrides(db,owner,key)


def snapshot(db, owner, rules):
    row = db.execute("SELECT version FROM family_reward_rule_versions WHERE owner=?", (owner,)).fetchone()
    saved = {key: dict(zip(FIELDS, values)) for key,*values in db.execute(
        "SELECT rule,points,xp,stars FROM family_reward_rules WHERE owner=?", (owner,))}
    return dict(version=row[0] if row else 0, maximum=MAXIMUM,
                items=[dict(rule, overrides=saved.get(key, dict.fromkeys(FIELDS))) for key,rule in rules.items()])


def manage(db, account, data, *, write=False):
    from family_growth import Invalid, busy_response, require, student_owner
    try:
        require(account and account[2], "请使用家长账号。", 403)
        with db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            owner = student_owner(db, account, {"owner":data.get("id")})
            rules = catalog(db,owner)
            current = snapshot(db,owner,rules)
            if not write:
                return 200, current
            keys = data.get("keys")
            require(isinstance(keys,list) and 0 < len(keys) <= len(rules) and
                    all(isinstance(k,str) and k in rules for k in keys) and len(keys)==len(set(keys)),
                    "请选择有效且不重复的奖励项目。")
            require(type(data.get("version")) is int and data["version"]>=0, "请重新读取规则版本。")
            require(data["version"]==current["version"], "其他设备已修改奖励规则，请重新读取后保存。", 409)
            if data.get("reset") is True and "changes" not in data:
                changes = dict.fromkeys(FIELDS)
            else:
                changes = data.get("changes")
                require("reset" not in data and isinstance(changes,dict) and bool(changes) and
                        all(k in FIELDS and (v is None or type(v) is int and 0<=v<=MAXIMUM)
                            for k,v in changes.items()), "奖励须为 0 至 999 的整数，或选择沿用原规则。")
            updated = []
            for item in current["items"]:
                key = item["key"]
                amounts = item["overrides"] | changes
                if key not in keys or amounts == item["overrides"]:
                    continue
                if all(v is None for v in amounts.values()):
                    db.execute("DELETE FROM family_reward_rules WHERE owner=? AND rule=?", (owner,key))
                else:
                    db.execute("""INSERT INTO family_reward_rules(owner,rule,points,xp,stars) VALUES(?,?,?,?,?)
                        ON CONFLICT(owner,rule) DO UPDATE SET points=excluded.points,xp=excluded.xp,stars=excluded.stars""",
                        (owner,key,*(amounts[k] for k in FIELDS)))
                updated.append(item["title"])
            if updated:
                version = current["version"]+1
                db.execute("""INSERT INTO family_reward_rule_versions VALUES(?,?)
                              ON CONFLICT(owner) DO UPDATE SET version=excluded.version""", (owner,version))
                labels = {"points":"积分", "xp":"经验", "stars":"星星"}
                terms = "、".join(f"{labels[k]}={v if v is not None else '按原规则'}" for k,v in changes.items())
                audit(db,account[0],"调整成长奖励规则",owner,f"版本 {version} · {terms} · "+ "、".join(updated))
            return 200, snapshot(db,owner,rules)
    except Invalid as error:
        return error.status, {"error":str(error)}
    except sqlite3.OperationalError as error:
        return busy_response(error)
