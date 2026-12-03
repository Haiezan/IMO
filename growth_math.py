"""Freeze family B math decisions at host acceptance, beside immutable attempt rows."""
import json

PREFIX = "growth-math:"


def initialize(db):
    db.execute("""CREATE INDEX IF NOT EXISTS growth_math_question ON progress(
        owner,json_extract(value,'$.id')) WHERE name GLOB 'attempt:*'""")
    db.execute("""CREATE INDEX IF NOT EXISTS growth_math_day ON progress(owner,json_extract(value,'$.growthDay'))
        WHERE name GLOB 'growth-math:*'""")


def active(db, owner, day=None):
    # Hosted/standalone releases and old game-only stores have no trial tables.
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='growth_enrolments'").fetchone():
        return False
    from growth_trial import is_active
    return is_active(db, owner, day)


def enrolled(db, owner):
    return bool(db.execute("SELECT 1 FROM growth_enrolments WHERE owner=?", (owner,)).fetchone())


def strip_terms(value):
    return {k:v for k,v in value.items() if not k.startswith("growth")}


def economic_attempt(raw, receipt):
    # Pre-trial clients could upload unknown JSON fields. Only the companion row
    # lives outside the public upload namespace and can identify a B contract.
    result = strip_terms(json.loads(raw))
    if receipt is not None:
        result.update(json.loads(receipt))
    return result


def attempts(db, owner, grade):
    for name, raw, receipt in db.execute("""SELECT p.name,p.value,r.value FROM progress p
            LEFT JOIN progress r ON r.owner=p.owner AND r.name='growth-math:'||p.name
            WHERE p.owner=? AND p.name LIKE 'attempt:%' AND json_extract(p.value,'$.grade')=?
            ORDER BY p.stamp,p.name""",(owner,grade)):
        yield {**economic_attempt(raw,receipt), "_name":name}


def settle(db, owner, name, day):
    """Only call for a newly inserted, server-validated attempt in its write transaction."""
    from reward_wallet import question_assets
    raw, stamp = db.execute("SELECT value,stamp FROM progress WHERE owner=? AND name=?",(owner,name)).fetchone()
    a = json.loads(raw)
    qid = a["id"]
    original = question_assets()[0].get(qid)
    verified = bool(original or a.get("basicVerified"))
    first = False
    stars = 0
    if verified and a["ok"] and not a.get("inkPending"):
        first = not db.execute("""SELECT 1 FROM progress p LEFT JOIN progress r
                ON r.owner=p.owner AND r.name='growth-math:'||p.name
                WHERE p.owner=? AND p.name GLOB 'attempt:*' AND p.name!=?
                AND json_extract(p.value,'$.id')=? AND json_extract(p.value,'$.ok')=1
                AND coalesce(json_extract(p.value,'$.inkPending'),0)=0
                AND (r.name IS NULL OR json_extract(r.value,'$.growthPolicy')='A'
                OR json_extract(r.value,'$.growthVerified')=1) LIMIT 1""",
                (owner,name,qid)).fetchone()
        if original and first:
            used, = db.execute("""SELECT coalesce(sum(json_extract(value,'$.growthStars')),0) FROM progress
                WHERE owner=? AND name GLOB 'growth-math:*' AND json_extract(value,'$.growthDay')=?""",
                (owner,day)).fetchone()
            stars = min(original[1], max(0,5-used))
    receipt = dict(growthPolicy="B",growthDay=day,growthFirst=first,growthStars=stars,growthVerified=verified)
    db.execute("INSERT INTO progress VALUES(?,?,?,?)",
               (owner,PREFIX+name,stamp,json.dumps(receipt)))
    a.update(receipt,gain=0,stars=stars)
    db.execute("UPDATE progress SET value=? WHERE owner=? AND name=?",
               (json.dumps(a,ensure_ascii=False),owner,name))
    from growth_learning import observe_math
    observe_math(db,owner,name)
