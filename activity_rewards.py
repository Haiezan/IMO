"""Immutable prices for a submitted activity, an accepted task, or an open learning session."""
import json


ZERO = {"points":0,"xp":0,"stars":0}


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS activity_reward_terms(
        owner TEXT NOT NULL REFERENCES users(id), source TEXT NOT NULL, ref TEXT NOT NULL,
        terms TEXT NOT NULL, PRIMARY KEY(owner,source,ref))""")


def price(db,owner,key,points=0,xp=0,stars=0):
    from reward_rules import effective
    return effective(db,owner,key,points=points,xp=xp,stars=stars)


def saved(db,owner,source,ref):
    row=db.execute("SELECT terms FROM activity_reward_terms WHERE owner=? AND source=? AND ref=?",
                   (owner,source,str(ref))).fetchone()
    return json.loads(row[0]) if row else None


def lock(db,owner,source,ref,terms):
    db.execute("INSERT INTO activity_reward_terms(owner,source,ref,terms) VALUES(?,?,?,?)",
               (owner,source,str(ref),json.dumps(terms,separators=(",",":"))))
