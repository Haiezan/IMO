"""Family-only routes for the painting studio. No dependency on a remote provider."""
from contextlib import closing
import json
import os
import sqlite3
import threading
from urllib.parse import urlsplit, parse_qs

import family_growth
from family_growth import Invalid, require
import magic_policy as policy
import magic_tasks
import magic_works
from park_rules import Rule

UPLOADS = threading.BoundedSemaphore(2)


def mode():
    return os.getenv("MATHATLAS_MAGIC","") if os.getenv("MATHATLAS_MAGIC") in ("1","archive") else ""


def life_enabled():
    return bool(mode()) and os.getenv("MATHATLAS_MAGIC_LIFE") == "1"


def initialize(db):
    # Existing households only opt in on explicit activation. The archive is
    # also available during rollback and keeps the existing student routes.
    if mode():
        policy.initialize(db)
        magic_works.initialize(db)
        magic_tasks.initialize(db)
        if life_enabled():
            import magic_life
            magic_life.initialize(db)


def summary(db,owner):
    result = dict(policy=policy.settings(db,owner),growth=policy.progress(db,owner),
                  day=policy.today(),unread=magic_tasks.unread(db,owner),archive=mode()=="archive")
    if life_enabled():
        result["life"] = True
    return result


def admin(db,account,route,d,write):
    actor=account[0]
    if route=="students" and not write:
        students={}
        for uid,name,scope in db.execute("""SELECT u.id,u.name,g.scope FROM magic_guardians g
                JOIN users u ON u.id=g.owner WHERE g.actor=? ORDER BY u.name""",(actor,)):
            students.setdefault(uid,dict(id=uid,name=name,scopes=[]))["scopes"].append(scope)
        return dict(students=list(students.values()))
    owner=d.get("owner")
    if route=="review":
        policy.granted(db,owner,actor,"review")
        if write:
            require(type(d.get("approved")) is bool and isinstance(d.get("id"),str),"审核请求不完整。")
            return magic_tasks.review(db,owner,d["id"],d["approved"],actor)
        return dict(items=magic_tasks.pending(db,owner))
    if route=="preview" and not write:
        policy.granted(db,owner,actor,"review")
        return magic_tasks.preview(db,owner,d.get("id"))
    if route=="asset" and not write:
        policy.granted(db,owner,actor,"view")
        if d.get("kind")!="thumb":
            policy.granted(db,owner,actor,"download")
        return magic_works.asset(db,owner,d)
    if route=="works" and not write:
        policy.granted(db,owner,actor,"view")
        require(d.get("action")=="list","仅可查看作品列表。",403)
        return magic_works.read(db,owner,d)
    if route=="settings":
        policy.granted(db,owner,actor,"manage")
        if write:
            return policy.configure(db,actor,owner,d)
        tasks=magic_tasks.read(db,owner,{"action":"list"})
        counts=dict(db.execute("SELECT state,count(*) FROM magic_tasks WHERE owner=? GROUP BY state",(owner,)))
        return dict(policy=policy.settings(db,owner),usage=tasks["usage"],counts=counts,
                    bytes=magic_works.usage(db,owner)+magic_tasks.usage(db,owner),
                    img2img=tasks["img2img"])
    raise Invalid(404,"找不到这个操作。")


def student(db,account,route,d,write,*,current_account=None):
    owner=account[0]
    require(d.get("owner")==owner,"账号已切换，请重新登录。",403)
    if route=="summary" and not write:
        return summary(db,owner)
    if route=="notice" and not write:
        return dict(unread=magic_tasks.unread(db,owner))
    if route=="recovery" and not write:
        return policy.recovery(db,owner)
    if route=="session" and write:
        return policy.session(db,account,d)
    if route=="life" and life_enabled():
        import magic_life
        if not write:
            return magic_life.read(db,owner,d)
        return magic_life.write(db,account,d,current_account=current_account)
    if route=="works":
        if not write:
            return magic_works.read(db,owner,d)
        def authorize(conn, original, payload):
            if current_account:
                require(current_account(conn)==original,"会话已变化，请重新登录。",401)
            policy.authorize(conn, original, payload)
        result=magic_works.write(db,account,d,authorize=authorize,finish=policy.finish)
        return {**result,"growth":policy.progress(db,owner)}
    if route=="tasks":
        if not write:
            return magic_tasks.read(db,owner,d)
        if d.get("action") in ("submit","retry"):
            policy.verify_session(db,account,d)
        return magic_tasks.write(db,account,d)
    if route=="asset" and not write:
        return magic_works.asset(db,owner,d)
    if route=="result" and not write:
        return magic_tasks.asset(db,owner,d)
    raise Invalid(404,"找不到这个操作。")


def handle(handler,connect,*,write):
    if not mode():
        return handler.reply(404,{})
    path=urlsplit(handler.path)
    is_admin=handler.admin_entry()
    route=path.path.removeprefix("/api/admin/magic/" if is_admin else "/api/magic/")
    big=write and route=="works" and not is_admin
    acquired=False
    try:
        with closing(connect(handler.server.database)) as db:
            account=handler.account(db)
            require(bool(account),"请重新登录。",401)
            require(bool(account[2])==is_admin,"身份不匹配。",403)
            if write:
                require(handler.headers.get_content_type()=="application/json","需要 JSON 请求。",415)
                length=int(handler.headers.get("Content-Length","0"))
                require(0<length<=(36*1024**2 if big else 16384),"画作太大，请合并图层后重试。",413)
                if big:
                    acquired=UPLOADS.acquire(blocking=False)
                    require(acquired,"其他画作还在保存，请稍后重试。",503)
                data=json.loads(handler.rfile.read(length))
                require(isinstance(data,dict),"请求无效。")
                require(handler.account(db)==account,"请重新登录。",401)
                if mode()=="archive":
                    require((route in ("works","life") and data.get("action")=="delete") or
                            (route=="tasks" and data.get("action") in ("cancel","seen")),
                            "画室已暂停，可查看、下载和删除作品。",403)
            else:
                data={k:v[0] for k,v in parse_qs(path.query,max_num_fields=20).items()}
                if route!="recovery":
                    db.execute("BEGIN")
            response=(admin(db,account,route,data,write) if is_admin else
                      student(db,account,route,data,write,current_account=handler.account))
        if isinstance(response,tuple):
            mime,raw=response
            return handler.send(200,raw,mime)
        return handler.reply(200,response)
    except Invalid as exc:
        return handler.reply(exc.status,{"error":str(exc)})
    except Rule as exc:
        return handler.reply(403,{"error":str(exc)})
    except (ValueError,TypeError,KeyError,RecursionError,OverflowError):
        return handler.reply(400,{"error":"画室没有读懂这次操作，请核对后再试。"})
    except (sqlite3.Error,OSError,ImportError) as exc:
        full=getattr(exc,"sqlite_errorcode",0)==sqlite3.SQLITE_FULL or getattr(exc,"errno",0)==28
        return handler.reply(507 if full else 503,{"error":"家庭主机空间不足。" if full else "画室暂时不可用，请稍后再试。"})
    finally:
        if acquired:
            UPLOADS.release()
