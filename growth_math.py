"""Freeze family B math decisions at host acceptance, beside immutable attempt rows."""
import json

PREFIX = "growth-math:"


def initialize(db):
    db.execute("""CREATE INDEX IF NOT EXISTS growth_math_question ON progress(
        owner,json_extract(value,'$.id')) WHERE name GLOB 'attempt:*'""")
    db.execute("""CREATE INDEX IF NOT EXISTS growth_math_day ON progress(owner,json_extract(value,'$.growthDay'))
        WHERE name GLOB 'growth-math:*'""")
    db.execute("""CREATE TABLE IF NOT EXISTS growth_math_claims(
        owner TEXT NOT NULL REFERENCES users(id), content TEXT NOT NULL, node TEXT NOT NULL,
        entry TEXT NOT NULL, PRIMARY KEY(owner,content,node))""")


def active(db, owner, day=None):
    # Hosted/standalone releases and old game-only stores have no trial tables.
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='growth_enrolments'").fetchone():
        return False
    from growth_trial import is_active
    return is_active(db, owner, day)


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


def rule_keys(qid):
    import basic_grading
    if not qid.startswith("basic-"):
        return "math.original","math.review"
    match=basic_grading.STABLE.fullmatch(qid)
    return "basic."+(match[1] if match else "math"),"basic.review"


def rules_for(db,owner,qid):
    from reward_rules import overrides
    return {key:{"formula":True,**overrides(db,owner,key)} for key in rule_keys(qid)}


def managed_before(db,owner,qid):
    return db.execute("""SELECT 1 FROM progress p JOIN progress r ON r.owner=p.owner
        AND r.name='growth-math:'||p.name WHERE p.owner=? AND p.name GLOB 'attempt:*'
        AND json_extract(p.value,'$.id')=? AND json_extract(r.value,'$.growthManaged')=1 LIMIT 1""",
        (owner,qid)).fetchone() is not None


def exam_terms(db,owner,name,policy):
    """Read the terms of an already opened exam. An old unsigned draft keeps its original prices."""
    row=db.execute("""SELECT terms.value FROM progress draft LEFT JOIN progress terms
        ON terms.owner=draft.owner AND terms.name='growth-exam-terms:'||draft.name
        WHERE draft.owner=? AND draft.name=?""",(owner,name)).fetchone()
    if row:
        return json.loads(row[0]) if row[0] else {}
    if policy=="B":
        from reward_rules import overrides
        return {"trial.original":{"formula":True,**overrides(db,owner,"trial.original")}}
    return rules_for(db,owner,"original")


def opportunity(db,owner,name,a,day):
    """Replay the ordinary first/due rules for this one question; new appointments use host receipt days."""
    from practice_rewards import awarded_attempts
    history=db.execute("""SELECT p.value,r.value FROM progress p LEFT JOIN progress r ON r.owner=p.owner
        AND r.name='growth-math:'||p.name WHERE p.owner=? AND p.name GLOB 'attempt:*'
        AND p.name<>? AND json_extract(p.value,'$.id')=?
        ORDER BY coalesce(json_extract(r.value,'$.growthManaged'),0),CASE
        WHEN coalesce(json_extract(r.value,'$.growthManaged'),0)=0 THEN p.stamp END,
        CASE WHEN coalesce(json_extract(r.value,'$.growthManaged'),0)=0 THEN p.name END,p.rowid""",
        (owner,name,a["id"]))
    candidate=dict(a,ok=True,inkPending=False,day=day)
    has_first=False
    def sequence():
        nonlocal has_first
        for raw,proof in history:
            old=economic_attempt(raw,proof)
            if old.get("growthPolicy")=="B":
                continue
            if old.get("growthManaged"):
                old["day"]=old["growthDay"]
                has_first |= bool(old.get("growthFirst") and old.get("growthAwarded"))
            else:
                has_first |= bool(old.get("ok") and not old.get("inkPending"))
            yield old
        yield candidate
    for record,first in awarded_attempts(sequence()):
        if record is candidate:
            if not has_first:
                return "first"
            return None if first else "review:"+day
    # A correct duplicate may have been skipped while somebody else's first receipt was active.
    # Such a zero-amount non-award cannot hold the slot after the active assessment is reversed.
    return None if has_first else "first"


def capture(db,owner,name,a,stamp,day,terms,verified,ink):
    """A rule publication affects only fresh accepted rows. Store potential prices for later ink review."""
    import basic_grading
    from reward_wallet import question_assets
    basic=a["id"].startswith("basic-")
    kind,review=rule_keys(a["id"])
    content=a["id"]
    if ink:
        content="ink:"+ink
    elif basic and verified:
        identity=basic_grading.identity(a["id"],a["grade"])
        if identity:
            content="basic:"+identity
    node=opportunity(db,owner,name,a,day)
    key=review if node and node.startswith("review:") else kind
    standard=dict(points=1 if basic else 10,xp=0,stars=0 if basic else question_assets()[0][a["id"]][1])
    # Review can be priced separately. Its default is the existing practice price for this question type.
    from reward_rules import priced
    price=priced(terms[key],**standard) if terms.get(key,{}).get("formula") else standard | terms.get(key,{})
    receipt=dict(growthPolicy="A",growthManaged=True,growthDay=day,growthRule=key,growthNode=node,
        growthContent=content,growthPotential=price,growthAwarded=False,growthFirst=False,growthVerified=verified,
        growthPoints=0,growthXp=0,growthStars=0)
    db.execute("INSERT INTO progress VALUES(?,?,?,?)",(owner,PREFIX+name,stamp,json.dumps(receipt)))
    apply_price(db,owner,owner,name,a,receipt,verified,day)


def apply_price(db,owner,actor,name,a,receipt,verified,day):
    from family_growth import ledger
    node=receipt["growthNode"]
    award=False
    key=(owner,receipt["growthContent"],node)
    if verified and a["ok"] and not a.get("inkPending") and node:
        db.execute("INSERT OR IGNORE INTO growth_math_claims VALUES(?,?,?,?)",(*key,name))
        winner,=db.execute("SELECT entry FROM growth_math_claims WHERE owner=? AND content=? AND node=?",key).fetchone()
        award=winner==name
    elif receipt["growthAwarded"]:
        # A corrected wrong grade releases this particular claim atomically with its compensation.
        db.execute("DELETE FROM growth_math_claims WHERE owner=? AND content=? AND node=? AND entry=?",(*key,name))
    price=receipt["growthPotential"] if award else dict(points=0,xp=0,stars=0)
    delta=price["xp"]-receipt["growthXp"]
    if delta:
        ledger(db,owner,actor,day,"练习成长经验",a["id"]+" · "+name,0,a["grade"],xp=delta)
    receipt.update(growthVerified=verified,growthAwarded=award,growthFirst=award and node=="first",
                   growthPoints=price["points"],growthXp=price["xp"],growthStars=price["stars"])
    db.execute("UPDATE progress SET value=? WHERE owner=? AND name=?",(json.dumps(receipt),owner,PREFIX+name))


def correct_ink(db,owner,actor,name,a,day):
    row=db.execute("SELECT value FROM progress WHERE owner=? AND name=?",(owner,PREFIX+name)).fetchone()
    if row:
        receipt=json.loads(row[0])
        if receipt.get("growthManaged"):
            apply_price(db,owner,actor,name,a,receipt,not a.get("inkPending"),day)
        elif "growthInkXp" in receipt:
            from family_growth import ledger
            other=db.execute("""SELECT 1 FROM progress p LEFT JOIN progress r
                ON r.owner=p.owner AND r.name='growth-math:'||p.name
                WHERE p.owner=? AND p.name GLOB 'attempt:*' AND p.name<>?
                AND json_extract(p.value,'$.id')=? AND json_extract(p.value,'$.ok')=1
                AND coalesce(json_extract(p.value,'$.inkPending'),0)=0 AND
                (r.name IS NULL OR json_extract(r.value,'$.growthFirst')=1) LIMIT 1""",
                (owner,name,a["id"])).fetchone()
            first=bool(a["ok"] and not other)
            xp=receipt["growthInkXp"] if first else 0
            if xp!=receipt["growthXp"]:
                ledger(db,owner,actor,day,"书写首对成长经验",a["id"]+" · "+name,0,a["grade"],xp=xp-receipt["growthXp"])
            receipt.update(growthVerified=True,growthFirst=first,growthXp=xp)
            db.execute("UPDATE progress SET value=? WHERE owner=? AND name=?",(json.dumps(receipt),owner,PREFIX+name))


def settle(db, owner, name, day, exam_prices=None):
    """Only call for a newly inserted, server-validated attempt in its write transaction."""
    from reward_wallet import question_assets
    raw, stamp = db.execute("SELECT value,stamp FROM progress WHERE owner=? AND name=?",(owner,name)).fetchone()
    a = json.loads(raw)
    qid = a["id"]
    original = question_assets()[0].get(qid)
    verified = bool(original or a.get("basicVerified"))
    first = False
    points=xp=stars=0
    slot=False
    if verified and a["ok"] and not a.get("inkPending"):
        first = not db.execute("""SELECT 1 FROM progress p LEFT JOIN progress r
                ON r.owner=p.owner AND r.name='growth-math:'||p.name
                WHERE p.owner=? AND p.name GLOB 'attempt:*' AND p.name!=?
                AND json_extract(p.value,'$.id')=? AND json_extract(p.value,'$.ok')=1
                AND coalesce(json_extract(p.value,'$.inkPending'),0)=0
                AND (r.name IS NULL OR (json_extract(r.value,'$.growthPolicy')='A'
                    AND coalesce(json_extract(r.value,'$.growthVerified'),1)=1)
                OR json_extract(r.value,'$.growthVerified')=1) LIMIT 1""",
                (owner,name,qid)).fetchone()
        if original and first:
            used,used_stars=db.execute("""SELECT count(*),coalesce(sum(json_extract(r.value,'$.growthStars')),0)
                FROM progress r JOIN progress p ON p.owner=r.owner AND p.name=substr(r.name,length('growth-math:')+1)
                WHERE r.owner=? AND r.name GLOB 'growth-math:*' AND json_extract(r.value,'$.growthDay')=?
                AND json_extract(r.value,'$.growthPolicy')='B' AND json_extract(r.value,'$.growthFirst')=1
                AND json_extract(p.value,'$.id') NOT LIKE 'basic-%'""",(owner,day)).fetchone()
            slot=used<5
            from reward_rules import effective, priced
            defaults=dict(points=0,xp=0,stars=original[1])
            price=(effective(db,owner,"trial.original",**defaults) if exam_prices is None else
                   priced(exam_prices["trial.original"],**defaults) if exam_prices.get("trial.original",{}).get("formula") else
                   defaults | (exam_prices.get("trial.original") or {}))
            stars=min(price["stars"],max(0,5-used_stars))
            if slot:
                points=price["points"]
            if slot or exam_prices is None or exam_prices.get("trial.original",{}).get("formula"):
                xp=price["xp"]
        elif first and a.get("basicVerified"):
            from reward_rules import effective
            xp=effective(db,owner,rule_keys(qid)[0],points=1,xp=1,stars=0)["xp"]
        if xp:
            from family_growth import ledger
            ledger(db,owner,owner,day,"练习首对成长经验",qid+" · "+name,0,a["grade"],xp=xp)
    receipt = dict(growthPolicy="B",growthDay=day,growthFirst=first,growthStars=stars,growthVerified=verified,
                   growthPoints=points,growthXp=xp,growthOpportunity=slot)
    if a.get("ink"):
        from reward_rules import effective
        receipt["growthInkXp"]=effective(db,owner,rule_keys(qid)[0],points=1,xp=1,stars=0)["xp"]
    if original:
        receipt["growthRule"]="trial.original"
    db.execute("INSERT INTO progress VALUES(?,?,?,?)",
               (owner,PREFIX+name,stamp,json.dumps(receipt)))
    a.update(receipt,gain=points,stars=stars)
    db.execute("UPDATE progress SET value=? WHERE owner=? AND name=?",
               (json.dumps(a,ensure_ascii=False),owner,name))
    from growth_learning import observe_math
    observe_math(db,owner,name)
