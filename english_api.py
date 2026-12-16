"""Authenticated family entry points, separate from the anonymous preview server."""
import hashlib
import json
from functools import lru_cache
import mimetypes
from pathlib import Path
import sqlite3
import subprocess
import threading
from urllib.parse import unquote

import admin_console
import english_catalog as catalog
import english_coach
import english_engine as engine
import english_dictation_ai
import english_paper
import host_speech
import oral

HEARING = threading.BoundedSemaphore(1)
ORAL_LOCK = threading.Lock()
ORAL_BUSY = set()
DAILY_CALLS = 80
SOURCES = Path(__file__).resolve().parent / "学习资料"


def oral_class(db, owner, grade, data):
    if data.get("action") == "home":
        return oral.handle(db,owner,grade,data,family=True)
    with ORAL_LOCK:
        if owner in ORAL_BUSY or len(ORAL_BUSY)>=4:
            return 429, {"error":"老师正在回应，请稍后重试。"}
        ORAL_BUSY.add(owner)
    try:
        since = admin_console.period({"days":"1"})[0]
        calls = db.execute("""SELECT count(*) FROM model_calls
            WHERE owner=? AND finished>=? AND feature='英语口语'""",(owner,since)).fetchone()[0]
        if calls >= DAILY_CALLS:
            return 429, {"error":"今天的 AI 对话次数已用完。明天可以继续，也可以先练教材跟读。"}
        return oral.handle(db,owner,grade,data,family=True)
    finally:
        with ORAL_LOCK:
            ORAL_BUSY.discard(owner)


@lru_cache(maxsize=32)
def source_hash(path, size, modified):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def source_page(handler, db, data):
    draft = catalog.draft(db, data.get("book"))
    book, page = draft["book"], data.get("page")
    if draft["revision"] != data.get("revision") or type(page) is not int or not 1 <= page <= book["pages"]:
        raise ValueError("请检查草稿版本和来源页码。")
    path = (SOURCES / book["source"]).resolve()
    if not path.is_relative_to(SOURCES) or path.suffix.lower() != ".pdf" or not path.is_file():
        return handler.reply(404, {"error":"主机未找到来源 PDF，请打开原书核对。"})
    stat = path.stat()
    if source_hash(path, stat.st_size, stat.st_mtime_ns) != book.get("sourceHash"):
        raise ValueError("来源文件校验值不一致，请检查教材版本。")
    try:
        image = subprocess.run(["pdftoppm","-singlefile","-jpeg","-scale-to","1400","-f",str(page),
                                "-l",str(page),str(path)], capture_output=True, timeout=15, check=True,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
        if not image.startswith(b"\xff\xd8"):
            raise OSError
    except (OSError, subprocess.SubprocessError):
        return handler.reply(503, {"error":"无法预览，请打开原书或在主机安装 Poppler。"})
    return handler.send(200, image, "image/jpeg")


def initialize(db):
    catalog.initialize(db)
    engine.initialize(db)


def learning_days(db, owner):
    """Display counts only. Do not replay these events as legacy practice rewards."""
    days = [d for d, in db.execute("SELECT json_extract(event,'$') FROM english_events "
                                   "WHERE owner=? AND metric='days' ORDER BY event", (owner,))]
    start = admin_console.period({"days":"7"})[2][0]
    week = dict(db.execute("""SELECT day,count(*) FROM english_answers
               WHERE owner=? AND day>=? AND skipped=0 GROUP BY day""",(owner,start)))
    return dict(days=days, week=week)


def activity(db, data):
    _, _, (start, end) = admin_console.period(data)
    if not start:
        raise ValueError("请选择日期范围。")
    owner = data.get("owner") or ""
    page = admin_console.page_number(data)
    sql = """WITH activity AS (
        SELECT day,owner,kind,mode,game,ms,correct,reviewed,mastered,points,0 AS stars
        FROM english_answers WHERE skipped=0
        UNION ALL
        SELECT coalesce(json_extract(review,'$.completedOn'),day),owner,'oral','oral','',0,NULL,0,0,0,stars
        FROM oral_lessons WHERE review IS NOT NULL
    ), summary AS (
        SELECT u.name,owner,day,kind,mode,game,count(*) AS done,count(correct) AS graded,
            coalesce(sum(correct),0) AS correct,sum(ms) AS ms,sum(reviewed) AS reviewed,
            sum(mastered) AS mastered,sum(points) AS points,sum(stars) AS stars
        FROM activity a JOIN parent_student_labels u ON a.owner=u.id
        WHERE day BETWEEN ? AND ? AND (?='' OR owner=?)
        GROUP BY owner,day,kind,mode,game
    ) """
    args = (start, end, owner, owner)
    total = db.execute(sql+"SELECT count(*) FROM summary", args).fetchone()[0]
    items = admin_console.rows(db, sql+"SELECT * FROM summary ORDER BY day DESC,name,kind,mode,game LIMIT 25 OFFSET ?",
                               (*args, (page-1)*25))
    return dict(items=items, total=total, start=start, end=end)


def records(db, owner, data):
    """Inspect the frozen question, including after a book is withdrawn."""
    page = admin_console.page_number(data)
    if data["mode"]=="oral":
        items = admin_console.rows(db, """SELECT grade,topic,turns,review,stars FROM oral_lessons
            WHERE owner=? AND review IS NOT NULL AND coalesce(json_extract(review,'$.completedOn'),day)=?
            ORDER BY rowid DESC LIMIT 25 OFFSET ?""", (owner,data["day"],(page-1)*25))
        for item in items:
            turns = json.loads(item.pop("turns"))
            topic = item.pop("topic")
            item["title"] = (turns[0].get("title") if turns else None) or oral.TOPICS[item["grade"]-1][topic]
            item["review"] = json.loads(item["review"])
        return dict(items=items)
    items = admin_console.rows(db, """SELECT a.at,a.book,a.unit,a.item,a.answer,a.expected,a.correct,
            a.ms,a.hint,a.points,a.reviewed,json_extract(a.feedback,'$.level') level,
            json_extract(a.feedback,'$.paper') paper, json_extract(a.feedback,'$.lang') lang,
            json_extract(s.plan,'$[' || a.idx || '].prompt') prompt
        FROM english_answers a JOIN english_sessions s ON s.id=a.session
        WHERE a.owner=? AND a.day=? AND a.kind=? AND a.mode=? AND a.game=? AND a.skipped=0
        ORDER BY a.at DESC,a.rowid DESC LIMIT 25 OFFSET ?""",
        (owner,data["day"],data["kind"],data["mode"],data["game"],(page-1)*25))
    return dict(items=items)


def admin(db, actor, data):
    action = data.get("action")
    if action in english_paper.ADMIN_ACTIONS:
        return english_paper.admin(db,actor,data)
    if action in ("paperAI","paperAIStatus"):
        return english_dictation_ai.run(db,actor,data.get("owner"),data)
    if action == "overview":
        students = admin_console.rows(db, """SELECT id,name,grade FROM parent_student_labels
            WHERE NOT EXISTS(SELECT 1 FROM administrators WHERE owner=id) ORDER BY name""")
        return 200, dict(books=catalog.drafts(db), students=students)
    if action == "activity":
        return 200, activity(db, data)
    book = data.get("book")
    if action == "draft":
        return 200, catalog.draft(db, book)
    if action == "units":
        return 200, dict(units=[dict(id=u["id"], title=u["title"]) for u in catalog.load(db, book)["units"]])
    if action == "import":
        with db:
            db.execute("BEGIN IMMEDIATE")
            revision = catalog.save(db,book)
            admin_console.audit(db,actor,"导入英语草稿",None,book["id"]+" · "+revision)
        return 200, dict(revision=revision)
    if action in ("edit", "publish", "withdraw"):
        revision = data.get("revision")
        if not isinstance(revision, str) or not revision:
            raise ValueError("请重新打开草稿并核对版本。")
        with db:
            db.execute("BEGIN IMMEDIATE")
            if action == "edit":
                revision = catalog.save(db, book, revision)
                book = book["id"]
            elif action == "publish":
                if data.get("reviewed") is not True:
                    raise ValueError("请逐项核对来源、译注和资源后确认。")
                catalog.publish(db, book, revision, actor)
            else:
                catalog.withdraw(db, book, revision, actor)
            name = {"edit":"编辑", "publish":"发布", "withdraw":"下架"}[action]
            admin_console.audit(db, actor, name+"英语教材", None, book+" · "+revision)
        return 200, dict(revision=revision)
    owner = data.get("owner")
    row = db.execute("""SELECT grade FROM users WHERE id=? AND
        NOT EXISTS (SELECT 1 FROM administrators WHERE owner=id)""", (owner,)).fetchone()
    if not row:
        raise ValueError("请选择学生。")
    if action == "records":
        return 200, records(db,owner,data)
    if action == "configure":
        return engine.configure(db, owner, row[0], data["settings"], actor)
    if action in ("home", "report", "list"):
        return engine.handle(db, owner, row[0], data, parent=True)
    raise ValueError("未知的管理操作。")


VOICE_SAMPLE = "Let's read together. What do you notice about this picture?"


def online_text(db, uid, grade, text, lang="en-US"):
    """Only the public preview and published material accessible to this learner."""
    if not engine.prefs(db, uid, grade)["onlineVoice"]:
        return False
    if lang=="en-US" and text == VOICE_SAMPLE:
        return True
    ctx = engine.Context(db, uid, grade)
    if lang=="zh-CN":
        return any(item["kind"] in ("word","phrase","sentence") and item.get("zh")==text
                   for _,item in ctx.items.values())
    for _, item in ctx.items.values():
        lines = item.get("lines", [])
        if lines:
            passage = " ".join(line["en"] for line in lines)
            if text == passage:
                return True
            if text in passage and any(text == line["en"] for line in
                                       engine.speakers.annotate(item)["lines"]):
                return True
        for line in (item, *lines):
            en = line.get("en")
            if en and text in (en, f"Can you use “{en}”?"):
                return True
    return False


def speech(handler, db, uid, grade, data):
    text = data.get("text")
    lang = data.get("lang","en-US")
    if lang not in ("en-US","zh-CN") or not isinstance(text, str) or not text.strip() or len(text)>1000:
        raise ValueError("请选择一小段英文或中文释义。")
    online = data.get("online") is True
    if online and not online_text(db, uid, grade, text, lang):
        return handler.reply(403, {"error":"此片段没有在线朗读授权。"})
    if data.get("action") == "check":
        return handler.reply(200, {"allowed":online})
    text = engine.speakers.spoken_text(text, lang=="en-US" and data.get("dialogue") is True)
    chunks = [dict(lang=lang,voice=data.get("voice",""),text=text[i:i+200])
              for i in range(0,len(text),200) if text[i:i+200].strip()]
    if not host_speech.WORKERS.acquire(timeout=2):
        return handler.reply(429, {"error":"主机正在朗读，请稍后再试。"})
    try:
        fallback = set()
        if online:
            tokens = {key:token for key,token in host_speech.voice_tokens().items()
                      if key[0]==lang and (
                          (token.startswith("home:") and token[5:] in host_speech.ONLINE_VOICES)
                          or (lang=="zh-CN" and token.startswith("home:") and token[5:] in host_speech.HOME_NAMES)
                          or (lang=="zh-CN" and token==host_speech.EDGE_XIAOXIAO))}
            job = host_speech.prepare(dict(chunks=chunks), tokens=tokens, require_voice=True)
            audio = host_speech.render(job, fallback=fallback)
        else:
            job = host_speech.prepare(dict(chunks=chunks), tokens=host_speech.installed_voices())
            audio = host_speech.render_local(job)
    except (OSError, subprocess.SubprocessError):
        return handler.reply(503, {"error":"主机音色暂时不可用，请换个音色或稍后再试。"})
    finally:
        host_speech.WORKERS.release()
    return host_speech.send_audio(handler, audio, fallback)


def hear(handler, data):
    if not HEARING.acquire(blocking=False):
        return handler.reply(429, {"error":"主机正在听，请稍后再试。"})
    try:
        heard = oral.transcribe(data.get("audio"))
    except (ImportError, OSError, RuntimeError, subprocess.SubprocessError):
        return handler.reply(503, {"error":"主机转写不可用。仍可回放录音，对照原文自评。"})
    finally:
        HEARING.release()
    return handler.reply(200, dict(heard=heard))


def respond(handler, db, account, data):
    uid, _, parent, grade = account
    if bool(parent) != handler.admin_entry() or (not parent and data.get("owner") != uid):
        return handler.reply(403, {"error":"请检查登录账号。"})
    try:
        if parent:
            if data.get("action") == "source":
                return source_page(handler, db, data)
            result = admin(db, uid, data)
        elif handler.path.endswith("/speech"):
            return speech(handler, db, uid, grade, data)
        elif handler.path.endswith("/hear"):
            return hear(handler, data)
        elif data.get("action") in ("paperAI","paperAIStatus"):
            result = english_dictation_ai.run(db,uid,uid,data)
        elif data.get("action") == "coach":
            result = 200, english_coach.advise(db, uid, grade)
        else:
            result = engine.handle(db, uid, grade, data)
            if result[0]==200 and data.get("action")=="paperSubmit" and data.get("askAI") is True:
                # Submission is already committed. Inference must survive navigation
                # and can fail independently of the parent's access to the paper.
                sheet=result[1]["paper"]
                if not sheet["ai"]:
                    _,sheet["job"]=english_dictation_ai.run(db,uid,uid,dict(
                        action="paperSubmit",id=result[1]["id"],version=sheet["version"],background=True))
    except (TypeError, KeyError, OverflowError, UnicodeError, RecursionError, sqlite3.ProgrammingError):
        return handler.reply(400, {"error":"参数格式无效，请检查后重试。"})
    except ValueError as exc:
        return handler.reply(400, {"error":str(exc)[:250] or "请检查教材或学习范围。"})
    except sqlite3.OperationalError:
        return handler.reply(503, {"error":"学习记录暂时无法保存，请检查主机存储后重试。"})
    return handler.reply(*result)


def media(handler, db, account, path):
    if not account or bool(account[2]) != handler.admin_entry():
        return handler.reply(403 if account else 401, {})
    parts = unquote(path.split("/media/",1)[1]).split("/")
    if len(parts)!=2:
        return handler.reply(404, {})
    try:
        if not account[2] and engine.prefs(db,account[0],account[3])["locked"]:
            ctx = engine.Context(db,account[0],account[3])
            url = unquote(path)
            if parts[0] != ctx.book_id or not (ctx.book.get("cover")==url or any(
                    obj.get("audio")==url or obj.get("image")==url
                    for _,item in ctx.items.values() for obj in (item,*item.get("lines",[])))):
                return handler.reply(404, {})
        resource = catalog.media(db, *parts, draft=bool(account[2]))
        if not resource:
            return handler.reply(404, {})
        with resource.open("rb") as stream:
            span = handler.begin_media(mimetypes.guess_type(resource)[0] or "application/octet-stream",
                                       resource.stat().st_size)
            if span:
                start, end = span
                stream.seek(start)
                while start <= end:
                    chunk = stream.read(min(65536, end+1-start))
                    if not chunk:
                        break
                    handler.wfile.write(chunk)
                    start += len(chunk)
    except (FileNotFoundError, ValueError):
        return handler.reply(404, {})
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler.close_connection = True
