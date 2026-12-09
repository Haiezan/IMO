"""Durable local generation queue. Reviewed items go into a new, unpublished book revision."""
from contextlib import closing
import json
import secrets
from threading import Lock,Thread
import time

import chinese_catalog as catalog
import chinese_coach as coach
from family_growth import require

SCHEMA="""
CREATE TABLE IF NOT EXISTS chinese_generation_jobs(id TEXT PRIMARY KEY,actor TEXT REFERENCES users(id),
 book TEXT NOT NULL,revision TEXT NOT NULL,request TEXT NOT NULL,lessons TEXT NOT NULL,prompt TEXT NOT NULL,status TEXT NOT NULL,
 lease INTEGER NOT NULL DEFAULT 0,cursor INTEGER NOT NULL DEFAULT 0,results TEXT NOT NULL DEFAULT '[]',note TEXT NOT NULL DEFAULT '',
 UNIQUE(actor,request));
"""
ACTIVE=set()
LOCK=Lock()


def submit(db,account,data):
    key=catalog.identifier(data.get("book"))
    rev=catalog.published(db,key)
    book=catalog.lookup(db,key,rev)
    ids=data.get("lessons")
    require(isinstance(ids,list) and 1<=len(ids)<=16 and all(isinstance(i,str) for i in ids)
            and set(ids)<={l["id"] for l in catalog.lesson_list(book)},"每批可选 1 至 16 篇课文。")
    prompt=catalog.string(data.get("question"),500)
    req=catalog.identifier(data.get("request"));job=secrets.token_hex(12)
    encoded=catalog.encode(list(dict.fromkeys(ids)))
    with db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""INSERT OR IGNORE INTO chinese_generation_jobs(id,actor,book,revision,request,lessons,prompt,status)
              VALUES(?,?,?,?,?,?,?,'queued')""",(job,account[0],key,rev,req,encoded,prompt))
        row=db.execute("SELECT id,book,revision,lessons,prompt FROM chinese_generation_jobs WHERE actor=? AND request=?",(account[0],req)).fetchone()
        require(tuple(row[1:])==(key,rev,encoded,prompt),"批次请求已用于其他内容。",409)
    return {"id":row[0]}


def listing(db):
    return [dict(id=i,book=b,status=s,done=c,total=len(json.loads(l)),note=n) for i,b,s,c,l,n in
            db.execute("SELECT id,book,status,cursor,lessons,note FROM chinese_generation_jobs ORDER BY rowid DESC LIMIT 30")]


def process(db,row):
    job,uid,key,rev,ids,prompt,cursor,results=row
    ids=json.loads(ids);generated=json.loads(results)
    account=db.execute("SELECT u.id,u.name,1,u.grade FROM users u JOIN administrators a ON a.owner=u.id WHERE u.id=?",(uid,)).fetchone()
    require(account,"家长账号已停用。")
    for i in range(cursor,len(ids)):
        require(catalog.published(db,key)==rev,"教材已经更新，请新建批次。")
        out=coach.reply(db,account,dict(action="generate",book=key,lesson=ids[i],question=prompt),True)
        if out.get("question"): generated.append([ids[i],out["question"]])
        with db:db.execute("UPDATE chinese_generation_jobs SET cursor=?,results=?,lease=? WHERE id=?",(i+1,catalog.encode(generated),int(time.time())+160,job))
    with db:
        db.execute("BEGIN IMMEDIATE")
        draft,version=db.execute("SELECT draft,version FROM chinese_books WHERE book=?",(key,)).fetchone()
        require(draft==rev,"教材草稿已被其他人修改，请在最新发布版重新生成。",409)
        b=catalog.lookup(db,key,rev);added=0
        for identifier,q in generated:
            lesson=next(l for l in catalog.lesson_list(b) if l["id"]==identifier)
            if not any(x["id"]==q["id"] or x["prompt"]==q["prompt"] for x in lesson["questions"]):
                lesson["questions"].append(q);added+=1
        if added: catalog.admin_action(db,uid,dict(action="import",bookId=key,book=b,version=version,original=True))
        db.execute("UPDATE chinese_generation_jobs SET status='done',lease=0,note=? WHERE id=?",(f"新增 {added} 道待审题。共选 {len(ids)} 篇。",job))


def launch(database):
    key=str(database)
    with LOCK:
        if key in ACTIVE:return
        ACTIVE.add(key)
    def worker():
        import lan
        try:
            with closing(lan.connect(database)) as db:
                while True:
                    with db:
                        db.execute("BEGIN IMMEDIATE")
                        row=db.execute("""SELECT id,actor,book,revision,lessons,prompt,cursor,results FROM chinese_generation_jobs
                            WHERE status='queued' OR (status='running' AND lease<?) ORDER BY rowid LIMIT 1""",(int(time.time()),)).fetchone()
                        if not row:return
                        db.execute("UPDATE chinese_generation_jobs SET status='running',lease=? WHERE id=?",(int(time.time())+160,row[0]))
                    try:process(db,row)
                    except Exception as error:
                        with db:db.execute("UPDATE chinese_generation_jobs SET status='failed',note=? WHERE id=?",(str(error)[:250],row[0]))
        finally:
            with LOCK:ACTIVE.discard(key)
    Thread(target=worker,name="chinese-question-generator",daemon=True).start()
