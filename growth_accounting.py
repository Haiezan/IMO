"""Transaction-local A-rule shadow accounting for the family preview database."""
from hashlib import sha256
import json
import sqlite3
from pathlib import Path

from growth_history import account_entries, entries
from reward_wallet import account_snapshot, snapshot

# Only hosts explicitly opening a shadow database use the settlement hook.
_observed = set()
AMOUNTS = ("points", "earnedPoints", "stars", "earnedStars", "xp")
ZERO = (0,0,0,0,0)
DDL = (
    """CREATE TABLE IF NOT EXISTS growth_dirty(owner TEXT, grade INTEGER,
           PRIMARY KEY(owner,grade)) WITHOUT ROWID""",
    """CREATE TABLE IF NOT EXISTS growth_openings(owner TEXT REFERENCES users(id),grade INTEGER,
           rule_hash TEXT NOT NULL, source_hash TEXT NOT NULL, at INTEGER NOT NULL,
           PRIMARY KEY(owner,grade)) WITHOUT ROWID""",
    """CREATE TABLE IF NOT EXISTS growth_source_amounts(owner TEXT,grade INTEGER,source TEXT,
           points INTEGER,earnedPoints INTEGER,stars INTEGER,earnedStars INTEGER,xp INTEGER,
           PRIMARY KEY(owner,grade,source)) WITHOUT ROWID""",
    """CREATE TABLE IF NOT EXISTS growth_postings(id INTEGER PRIMARY KEY,owner TEXT REFERENCES users(id),
           grade INTEGER NOT NULL, source TEXT NOT NULL,kind TEXT NOT NULL,label TEXT NOT NULL,
           activity_day TEXT NOT NULL,at INTEGER NOT NULL,points INTEGER NOT NULL,earnedPoints INTEGER NOT NULL,
           stars INTEGER NOT NULL,earnedStars INTEGER NOT NULL,xp INTEGER NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS growth_posting_owner ON growth_postings(owner,grade,id)",
)


def observed(path):
    return Path(path).resolve() in _observed


class Connection(sqlite3.Connection):
    """Flush marked grades before the existing business transaction commits."""
    def __exit__(self, exc_type, exc, tb):
        if exc_type is None and self.in_transaction:
            try:
                flush(self)
            except Exception:
                self.rollback()
                raise
        return super().__exit__(exc_type,exc,tb)

    def commit(self):
        if self.in_transaction:
            try:
                flush(self)
            except Exception:
                self.rollback()
                raise
        super().commit()


def rule_hash():
    root = Path(__file__).resolve().parent
    digest = sha256()
    for name in ("practice_rewards.py","reward_wallet.py","growth_history.py","growth_accounting.py",
                 "dist/client/bank.js","dist/client/growth-data.js"):
        digest.update((root/name).read_bytes())
    return digest.hexdigest()


def _mark_sql(table, row):
    if table == "progress":
        name = row+".name"
        # For attempts the grade lives in the row; consumption uses the grade prefix.
        grade = (f"CASE WHEN {name} LIKE 'attempt:%' THEN json_extract({row}.value,'$.grade') "
                 f"ELSE CAST(substr({name},instr({name},':')+1,1) AS INTEGER) END")
        economic = " OR ".join(f"{name} LIKE '{p}:%'" for p in
                                ("attempt","exchange","draw","drawbatch","gamecost","flightstar","flightrevive"))
    else:
        grade = row+".grade"
        economic = "1"
    return (f"INSERT INTO growth_dirty(owner,grade) SELECT {row}.owner,{grade} "
            f"WHERE ({economic}) AND {grade} BETWEEN 1 AND 8 ON CONFLICT DO NOTHING;")


def enable(db, path):
    """Install and seed once, atomically. An existing opening is never overwritten."""
    rule = rule_hash()
    with db:
        db.execute("BEGIN IMMEDIATE")
        for statement in DDL:
            db.execute(statement)
        for table in ("progress","family_ledger","oral_lessons","homework_checkins"):
            for op,refs in (("INSERT",("NEW",)),("DELETE",("OLD",)),("UPDATE",("OLD","NEW"))):
                body = " ".join(_mark_sql(table,r) for r in refs)
                db.execute(f"CREATE TRIGGER IF NOT EXISTS growth_mark_{table}_{op} AFTER {op} ON {table} "
                           f"BEGIN {body} END")
        for (owner,) in db.execute("SELECT id FROM users WHERE id NOT IN (SELECT owner FROM administrators)"):
            for grade in range(9):
                if not db.execute("SELECT 1 FROM growth_openings WHERE owner=? AND grade=?",(owner,grade)).fetchone():
                    reconcile(db,owner,grade,rule,seed=True)
        flush(db)
    _observed.add(Path(path).resolve())


def _read_sources(db, owner, grade):
    items = {}
    source = entries(db,owner,grade) if grade else account_entries(db,owner)
    for r in source:
        # Rewards/exchanges contribute earned stars. Ticket/collection/revival costs are spending.
        earned = r["stars"] if r["kind"] not in ("game","collection") or r["key"].startswith("flightstar:") else 0
        if r.get("shopOrder") is not None:
            earned=0
        values = (r["points"],r["earnedPoints"],r["stars"],earned,r["xp"])
        items[r["key"]] = (values,r["kind"],r["label"],r["day"])
    return items


def totals(db, owner, grade):
    sums = ",".join(f"coalesce(sum({col}),0)" for col in AMOUNTS)
    return db.execute(f"SELECT {sums} FROM growth_postings WHERE owner=? AND grade=?",(owner,grade)).fetchone()


def compare(db, owner, grade):
    expected = snapshot(db,owner,grade) if grade else account_snapshot(db,owner)
    held = totals(db,owner,grade)
    return {k:held[i]-expected[k] for i,k in enumerate(AMOUNTS) if held[i]!=expected[k]}


def page(db, owner, grade, params):
    """Read committed changes with a stable posting-ID cursor, including deleted legacy sources."""
    before = int(params.get("cursor",2**63-1))
    if not 1<=before<=2**63-1:
        raise ValueError
    rows = db.execute("""SELECT id,source,label,strftime('%Y-%m-%d',at,'unixepoch','+8 hours'),
                         points,stars,xp FROM growth_postings WHERE owner=? AND grade=? AND id<?
                         ORDER BY id DESC LIMIT 26""",(owner,grade,before)).fetchall()
    items = [dict(id=i,key=k,label=l,day=d,points=p,stars=s,xp=x)
             for i,k,l,d,p,s,x in rows[:25]]
    return dict(items=items,cursor=items[-1]["id"] if len(rows)>25 else None,
                wallet=snapshot(db,owner,grade) if grade else account_snapshot(db,owner),difference=compare(db,owner,grade))


def reconcile(db, owner, grade, rule=None, *,seed=False):
    current = _read_sources(db,owner,grade)
    old = {k:tuple(v) for k,*v in db.execute(
        "SELECT source,points,earnedPoints,stars,earnedStars,xp FROM growth_source_amounts WHERE owner=? AND grade=?",
        (owner,grade))}
    opening = not db.execute("SELECT 1 FROM growth_openings WHERE owner=? AND grade=?",(owner,grade)).fetchone()
    postings = []
    if opening:
        baseline = current if seed else {}
        values = tuple(sum(r[0][i] for r in baseline.values()) for i in range(len(AMOUNTS)))
        digest = sha256(json.dumps(sorted((k,r[0]) for k,r in baseline.items())).encode()).hexdigest()
        db.execute("INSERT INTO growth_openings VALUES(?,?,?,?,unixepoch())",
                   (owner,grade,rule or rule_hash(),digest))
        postings.append((owner,grade,"opening","opening","期初余额","",*values))
    changed = []
    removed = []
    for key in sorted(old.keys() | current.keys()):
        values,kind,label,day = current.get(key,(ZERO,"correction","冲回原记录",""))
        previous = old.get(key,ZERO)
        if previous==values:
            continue
        if key in current:
            changed.append((owner,grade,key,*values))
        else:
            removed.append((owner,grade,key))
        if not (opening and seed):
            postings.append((owner,grade,key,kind,label,day,*(a-b for a,b in zip(values,previous))))
    db.executemany("""INSERT INTO growth_source_amounts VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,grade,source)
        DO UPDATE SET points=excluded.points,earnedPoints=excluded.earnedPoints,stars=excluded.stars,
        earnedStars=excluded.earnedStars,xp=excluded.xp""",changed)
    db.executemany("DELETE FROM growth_source_amounts WHERE owner=? AND grade=? AND source=?",removed)
    db.executemany("""INSERT INTO growth_postings(owner,grade,source,kind,label,activity_day,
        points,earnedPoints,stars,earnedStars,xp,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,unixepoch())""",postings)


def flush(db):
    dirty = db.execute("SELECT owner,grade FROM growth_dirty ORDER BY owner,grade").fetchall()
    for owner,grade in dirty:
        reconcile(db,owner,grade)
        db.execute("DELETE FROM growth_dirty WHERE owner=? AND grade=?",(owner,grade))
    for owner in {owner for owner,_ in dirty}:
        reconcile(db,owner,0)
