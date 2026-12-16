"""Serve the practice site and independent family accounts on a LAN."""
import argparse
import basic_grading
import admin_console
import magic_api
import guess_api
import family_growth
import family_media
import growth_history
import growth_accounting
import growth_journey
import growth_trial
import growth_learning
import growth_math
import growth_budget
import reward_rules
import profile_collection
import student_profile
import sticker_boxes
import ink_assessment
from datetime import date, timedelta
import games
import hashlib
import hmac
import homework
import ipaddress
import oral
import english_api
import chinese_study
import study_plan
import family_insights
import host_speech
import review_cards
import model_usage
import ai_nodes
import ai_owner
from reward_wallet import family_balances, grade_wallet, question_assets, reward_assets
from reward_wallet import account_snapshot, account_snapshots, exchange, initialize_accounts
import progress_sync
from progress_validation import exam_attempts, validated
from explanation import explain
from ink_recognition import recognize_ink
import json
import os
import re
import secrets
import socket
import ssl
import lan_tls
import sqlite3
import threading
import time
from contextlib import closing
from http.cookies import SimpleCookie, CookieError
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent / "dist" / "client"
DEFAULT_DATABASE = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "MathAtlas" / "lan.sqlite3"
ADMIN_PAGE = Path(__file__).with_name("admin.html")
AUTH_PAGE = Path(__file__).with_name("login.html")
COOKIE = "atlas_lan_session"
COOKIE_AGE = 30 * 86400
ROW = re.compile(r"exchange:[1-8]:[1-9]\d*|attempt:.+|plan:[1-8]-\d{4}-\d{2}-\d{2}|target:[1-8]|grade|resume|avatar"
                 r"|math-session:[1-8]:[\w-]+|math-(?:favorite|reason):[\w-]+")


def public_https_origin(value):
    """Normalize the browser's HTTPS origin, including an optional non-default port."""
    try:
        if not re.fullmatch(r"https://(?:\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9.-]+)(?::[0-9]{1,5})?/?", value):
            raise ValueError
        parsed = urlsplit(value)
        host, port = parsed.hostname, parsed.port
        if ":" in host:
            host = f"[{ipaddress.IPv6Address(host)}]"
        elif len(host) > 253 or not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                                        for label in host.split(".")):
            raise ValueError
        if port == 0:
            raise ValueError
        return "https://" + host + (f":{port}" if port and port != 443 else "")
    except ValueError:
        raise argparse.ArgumentTypeError("请提供形如 https://learn.example.org 的 HTTPS 来源，可指定端口。") from None


def connect(path):
    factory = growth_accounting.Connection if growth_accounting.observed(path) else sqlite3.Connection
    db = sqlite3.connect(path, timeout=15, factory=factory)
    db.execute("PRAGMA foreign_keys = ON")
    return db


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(connect(path)) as db:
        db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL,
                salt BLOB NOT NULL, password BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS administrators (
                owner TEXT PRIMARY KEY REFERENCES users(id));
            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS progress (
                owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
                stamp TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,name));
            CREATE TABLE IF NOT EXISTS login_streaks (
                owner TEXT PRIMARY KEY REFERENCES users(id), day TEXT NOT NULL, streak INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS failures (ip TEXT PRIMARY KEY, since INTEGER, n INTEGER);
        """)


        with db:
            db.execute("BEGIN IMMEDIATE")
            if "grade" not in {row[1] for row in db.execute("PRAGMA table_info(users)")}:
                db.execute("ALTER TABLE users ADD COLUMN grade INTEGER NOT NULL DEFAULT 3 CHECK(grade BETWEEN 1 AND 8)")
                db.execute("""UPDATE users SET grade=(SELECT CAST(value AS INTEGER) FROM progress
                              WHERE owner=users.id AND name='grade') WHERE EXISTS
                              (SELECT 1 FROM progress WHERE owner=users.id AND name='grade' AND value GLOB '[1-8]')""")
        db.executescript(games.SCHEMA)
        games.expedition.initialize_boss_history(db, games.roster)
        db.executescript(review_cards.SCHEMA)
        db.executescript(model_usage.SCHEMA)
        db.executescript(admin_console.SCHEMA)
        db.executescript(ink_assessment.SCHEMA)
        homework.initialize(db)
        db.executescript(oral.SCHEMA)
        family_growth.initialize(db)
        reward_rules.initialize(db)
        english_api.initialize(db)
        chinese_study.initialize(db)
        growth_journey.initialize(db)
        growth_trial.initialize(db)
        growth_learning.initialize(db)
        growth_math.initialize(db)
        db.executescript(student_profile.SCHEMA)
        db.executescript(profile_collection.SCHEMA)
        db.executescript(profile_collection.profile_journal.SCHEMA)
        initialize_accounts(db)
        magic_api.initialize(db)


def provision_admin(path, password):
    """Only the host operator can create or recover the administrator."""
    initialize(path)
    salt = secrets.token_bytes(16)
    hashed = digest(password, salt)
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT id,name FROM users JOIN administrators ON owner=id").fetchone()
        if row:
            uid, name = row
            db.execute("UPDATE users SET salt=?,password=? WHERE id=?", (salt, hashed, uid))
            db.execute("DELETE FROM sessions WHERE owner=?", (uid,))
        else:
            name = "admin"
            while db.execute("SELECT 1 FROM users WHERE name=?", (name,)).fetchone():
                name = "admin-" + secrets.token_hex(3)
            uid = secrets.token_hex(16)
            db.execute("INSERT INTO users(id,name,salt,password) VALUES(?,?,?,?)", (uid, name, salt, hashed))
            db.execute("INSERT INTO administrators VALUES(?)", (uid,))
        return name


def digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600000)


def account_name(name, password):
    if (not isinstance(name, str) or not 1 <= len(name.strip()) <= 48
            or not isinstance(password, str) or not 8 <= len(password) <= 128):
        raise ValueError("请填写用户名和 8 至 128 位密码。")
    return name.strip()


def insert_student(db, name, password, grade, *, actor=None):
    """Insert a student after account_name has validated the login credentials."""
    if type(grade) is not int or not 1 <= grade <= 8:
        raise ValueError("请选择一至八年级。")
    salt, uid = secrets.token_bytes(16), secrets.token_hex(16)
    with db:
        db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,?)",
                   (uid, name, salt, digest(password, salt), grade))
        if actor is not None:
            admin_console.audit(db, actor, "新增学生", uid, f"{grade} 年级")
    return uid


def draw_reward(db, owner, grade, slot, choice=None, box="basic", count=1):
    if (type(grade) is not int or not 1 <= grade <= 8 or type(slot) is not int or slot < 1
            or type(count) is not int or count not in (1,10) or box not in ("basic","middle","advanced")):
        return 400, {}
    _, cards = reward_assets()
    prefix = f"draw:{grade}:"
    receipt = f"drawbatch:{grade}:{slot}"
    price = 10
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT value FROM progress WHERE owner=? AND name=?", (owner,receipt)).fetchone()
        if row:
            result = json.loads(row[0])
            return (200,result) if (result["box"],len(result["cards"]),result.get("choice")) == (box,count,choice) else (409,{})
        owned, = db.execute("SELECT count(*) FROM progress WHERE owner=? AND name LIKE ?", (owner,prefix+"%")).fetchone()
        if slot != owned+1:
            return 409, {}
        current = db.execute("SELECT grade FROM users WHERE id=?",(owner,)).fetchone()
        if not current or grade!=current[0]:
            return 409, {"error":"账号年级已更新，请刷新后兑换。"}
        if sticker_boxes.star_balance(db,owner,grade) < price*count:
            return 422, {}
        if count != 1 or box != "basic" or not any(c["id"] == choice for c in cards):
            return 422, {"error":"请选择要兑换的角色，每张 10 星。"}
        db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                   (owner,prefix+str(slot),str(time.time_ns()),json.dumps(choice)))
        result = dict(card=choice, cards=[choice], box=box, choice=choice, extra=0)
        db.execute("INSERT INTO progress VALUES(?,?,?,?)", (owner,receipt,str(time.time_ns()),json.dumps(result)))
    return 200, result


def account_overview(db):
    accounts = account_snapshots(db)
    fields = ("id","name","grade","attempts","correct","draws")
    return [{**{k:w[k] for k in fields},"points":w["earnedPoints"],"stars":w["earnedStars"]}
            for w in sorted(accounts.values(),key=lambda w:w["name"].casefold())]


def progress_summary(db, account):
    uid = account[0]
    return {"owner":uid, "username":account[1], "grade":account[3],
            "identity":student_profile.read(db,account),"profilePresets":student_profile.PRESETS,
            "wallet":{**account_snapshot(db,uid),
                      "policy":"B" if growth_trial.is_active(db,uid) else "A",
                      "customPractice":True},
            "chineseStudy":chinese_study.learning_days(db,uid),
            "englishStudy":english_api.learning_days(db,uid),
            "familyPoints":family_balances(db,uid), "oralStars":oral.totals(db,uid),
            "homework":homework.snapshot(db,uid)}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js":"text/javascript", ".css":"text/css"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def parse_request(self):
        if not super().parse_request():
            return False
        self.public_origin = getattr(self.server, "public_origin", None)
        self.request_ip = self.client_address[0]
        if not self.public_origin:
            return True
        # Only the loopback reverse proxy may assert the public origin and client IP.
        # It must replace these headers, never append untrusted client values.
        hosts = self.headers.get_all("Host", [])
        forwarded = self.headers.get_all("X-Forwarded-For", [])
        public_url = urlsplit(self.public_origin)
        authorities = {public_url.netloc}
        if public_url.port is None:
            authorities.add(public_url.netloc + ":443")
        try:
            if (not ipaddress.ip_address(self.request_ip).is_loopback
                    or len(hosts) != 1 or hosts[0].lower() not in authorities
                    or self.headers.get_all("X-Forwarded-Proto") != ["https"]
                    or len(forwarded) != 1 or "%" in forwarded[0]):
                raise ValueError
            self.request_ip = str(ipaddress.ip_address(forwarded[0]))
        except ValueError:
            self.close_connection = True
            self.send_error(403)
            return False
        return True

    def secure_session(self):
        return bool(self.public_origin) or isinstance(self.connection, ssl.SSLSocket)

    def registration_allowed(self):
        return not self.public_origin or getattr(self.server, "allow_registration", False)

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # A navigation can cancel an in-flight game asset.
            self.close_connection = True

    def end_headers(self):
        asset = urlsplit(self.path).path
        static = not asset.startswith("/api/") and asset.endswith((".js", ".css", ".webp", ".svg", ".png", ".jpg", ".json", ".pdf"))
        self.send_header("Cache-Control", "public, max-age=0, must-revalidate" if static else "no-store")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def send(self, code, body, mime, cookie=None, *, speech_fallback=False):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        if speech_fallback:
            self.send_header("X-Speech-Fallback", "offline")
        self.send_header("Content-Length", str(len(body)))
        if cookie:
            if self.secure_session():
                cookie += "; Secure"
            self.send_header("Set-Cookie", cookie)
        try:
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # A room command has already committed when its response is written.
            self.close_connection = True

    def reply(self, status, data, cookie=None):
        self.send(status, json.dumps(data).encode(), "application/json", cookie)

    def family_feature(self, name):
        return getattr(self.server,name,False) or getattr(self.server,"growth_preview",False)

    def admin_entry(self):
        path = urlsplit(self.path).path
        return path == "/admin" or path.startswith("/api/admin/")

    def cookie_name(self, legacy=False):
        base = "__Host-atlas_family" if self.secure_session() else COOKIE
        return base if legacy else base + ("_admin" if self.admin_entry() else "_student")

    def token(self, legacy=False):
        jar = SimpleCookie()
        try:
            jar.load(self.headers.get("Cookie", ""))
        except CookieError:
            return ""
        token = jar.get(self.cookie_name(legacy))
        return hashlib.sha256(token.value.encode()).hexdigest() if token else ""

    def account(self, db):
        token = self.token() or self.token(legacy=True)
        row = db.execute("""SELECT u.id,u.name,EXISTS(SELECT 1 FROM administrators WHERE owner=u.id),u.grade FROM sessions s JOIN users u ON u.id=s.owner
                            WHERE s.token=? AND s.expires>?""", (token, time.time())).fetchone()
        if row and row[2] and not self.admin_entry():
            return None
        return row

    def do_GET(self):
        if self.path.startswith(("/api/magic/","/api/admin/magic/")):
            return magic_api.handle(self,connect,write=False)
        path = urlsplit(self.path).path
        if path in ("/api/chinese/page","/api/admin/chinese/page","/api/chinese/attachment","/api/admin/chinese/attachment"):
            with closing(connect(self.server.database)) as db:
                account=self.account(db)
                if not account or bool(account[2])!=self.admin_entry(): return self.reply(403 if account else 401,{})
                params={k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
                if path.endswith("/page"):
                    return chinese_study.sources.serve(self,db,account,params)
                uid=params.get("student") if account[2] else account[0]
                row=db.execute("""SELECT media,mime FROM chinese_work_versions v JOIN chinese_works w ON w.id=v.work
                              WHERE w.owner=? AND w.id=? AND v.version=? AND media IS NOT NULL""",
                               (uid,params.get("id"),params.get("version"))).fetchone()
                return self.send(200,*row) if row else self.reply(404,{})
        if path == "/api/admin/learning-week":
            with closing(connect(self.server.database)) as db:
                db.execute("BEGIN")
                account=self.account(db)
                if not account or not account[2]:
                    return self.reply(403 if account else 401,{})
                students=family_insights.students(db)
                owner=parse_qs(urlsplit(self.path).query).get("owner",[students[0]["id"] if students else None])[0]
                child=next((x for x in students if x["id"]==owner),None)
                if owner and not child:
                    return self.reply(404,{"error":"请重新选择学生。"})
                summary=family_insights.week(db,owner,child["grade"]) if child else None
                return self.reply(200,dict(students=students,owner=owner,week=summary))
        if path == "/api/study-plan":
            with closing(connect(self.server.database)) as db:
                db.execute("BEGIN")
                account=self.account(db)
                if not account or account[2]:
                    return self.reply(403 if account else 401,{})
                return self.reply(200,study_plan.summary(db,account))
        if path == "/api/profile/photo":
            with closing(connect(self.server.database)) as db:
                account=self.account(db)
                if not account:
                    return self.reply(401,{})
                db.execute("BEGIN")
                version=parse_qs(urlsplit(self.path).query).get("revision",[""])[0]
                if account[2] or not profile_collection.photo_allowed(db,account[0]):
                    return self.reply(403,{})
                row=db.execute("SELECT image FROM profile_photos WHERE owner=? AND revision=?",(account[0],version)).fetchone()
                return self.send(200,row[0],"image/jpeg") if row else self.reply(404,{})
        if path == "/api/profile":
            with closing(connect(self.server.database)) as db:
                account = self.account(db)
                if not account:
                    return self.reply(401,{})
                if account[2] or urlsplit(self.path).query:
                    return self.reply(403,{})
                return self.reply(200,student_profile.read(db,account))
        if path in ("/api/growth","/api/admin/growth","/api/growth/journey","/api/admin/growth/journey",
                    "/api/admin/boxes","/api/admin/reward-rules","/api/admin/growth/trial","/api/growth/learning","/api/admin/growth/learning"):
            with closing(connect(self.server.database)) as db:
                account = self.account(db)
                if not account or bool(account[2]) != self.admin_entry():
                    return self.reply(403 if account else 401, {})
                params = {k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
                if path=="/api/admin/reward-rules":
                    return self.reply(*reward_rules.manage(db,account,params))
                if path.endswith("/journey"):
                    return self.reply(*growth_journey.read(db,account,params))
                if path.endswith(("/trial","/learning")):
                    if not self.family_feature("family_growth"):
                        return self.reply(404,{})
                    if path.endswith("/trial"):
                        return self.reply(*growth_trial.manage(db,account,params))
                    return self.reply(*growth_learning.read(db,account,params))
                if path=="/api/admin/boxes":
                    if not self.family_feature("family_boxes"):
                        return self.reply(404,{})
                    return self.reply(*sticker_boxes.admin_read(db,account[0],params.get("id")))
                try:
                    db.execute("BEGIN")
                    uid = family_growth.student_owner(db,account,params)
                    if path=="/api/growth" and params.get("view")=="boxes" and self.family_feature("family_boxes"):
                        return self.reply(200,sticker_boxes.info(db,uid,account[3]))
                    view = params.get("view")
                    if path=="/api/admin/growth" and view=="summary":
                        return self.reply(200,growth_history.parent_summary(db,uid,homework.today()))
                    if path not in ("/api/growth","/api/admin/growth") or view not in ("ledger","postings"):
                        return self.reply(404,{})
                    if view=="postings":
                        if not growth_accounting.observed(self.server.database):
                            return self.reply(404,{})
                        return self.reply(200,growth_accounting.page(db,uid,0,params))
                    return self.reply(200,growth_history.history(db,uid,None,params))
                except family_growth.Invalid as error:
                    return self.reply(error.status,{"error":str(error)})
                except ValueError:
                    return self.reply(400,{"error":"请核对年级、来源和分页。"})
        if path.startswith(("/api/english/media/", "/api/admin/english/media/")):
            with closing(connect(self.server.database)) as db:
                return english_api.media(self, db, self.account(db), path)
        if path in ("/api/family/reward-image","/api/admin/family/reward-image"):
            with closing(connect(self.server.database)) as db:
                account = self.account(db)
                if not account or bool(account[2]) != self.admin_entry():
                    return self.reply(403 if account else 401, {})
                reward = parse_qs(urlsplit(self.path).query).get("reward",[""])[0]
                image = db.execute("""SELECT i.jpeg FROM family_reward_images i
                    JOIN family_rewards r ON r.id=i.reward WHERE r.archived=0 AND i.reward=?""",(reward,)).fetchone()
                return self.send(200,image[0],"image/jpeg") if image else self.reply(404,{})
        if path in ("/api/family/media", "/api/admin/family/media"):
            with closing(connect(self.server.database)) as db:
                account = self.account(db)
                if not account or bool(account[2]) != self.admin_entry():
                    return self.reply(403 if account else 401, {})
                params = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
                return family_media.serve(self, db, account, params)
        if path == "/family-root.cer" and getattr(self.server,"tls",None):
            return self.send(200,lan_tls.PUBLIC.read_bytes(),"application/x-x509-ca-cert")
        if not path.startswith("/api/admin/console/") and path not in ("/", "/oral", "/english", "/index.html", "/login", "/api/progress", "/api/family", "/api/admin/family", "/admin", "/api/admin/accounts", "/api/admin/history", "/api/admin/rewards", "/api/admin/homework-photo", "/api/admin/entertainment", "/api/admin/model-usage", "/api/admin/ai-nodes", "/api/admin/subscription"):
            if path.startswith("/api/"):
                return self.reply(404, {})
            return super().do_GET()
        with closing(connect(self.server.database)) as db:
            if path == "/api/progress":
                status, result = progress_sync.read(self, db, homework.today, progress_summary)
                return self.reply(status, result)
            account = self.account(db)
            if path in ("/api/family", "/api/admin/family"):
                if not account or bool(account[2]) != self.admin_entry():
                    return self.reply(403 if account else 401, {})
                params = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
                return self.reply(*family_growth.read(db, account, params,allow_trial=self.family_feature("family_growth")))
            if path.startswith("/api/admin/"):
                if not account or not account[2]:
                    return self.reply(403 if account else 401, {})
                if path.startswith("/api/admin/console/"):
                    name = path.rsplit("/",1)[-1]
                    params = dict((k,v[0]) for k,v in parse_qs(urlsplit(self.path).query).items())
                    db.execute("BEGIN")
                    try:
                        if name == "export":
                            return self.send(200,admin_console.usage(db,params,export=True),"text/csv; charset=utf-8")
                        result = admin_console.read(db,name,params)
                    except (ValueError, OverflowError, KeyError):
                        return self.reply(400, {"error":"请检查筛选条件或日期范围。"})
                    return self.reply(200,result)
                if path == "/api/admin/entertainment":
                    return self.reply(200, {"enabled":games.entertainment_enabled(db)})
                if path == "/api/admin/model-usage":
                    days = parse_qs(urlsplit(self.path).query).get("days", ["0"])[0]
                    if days not in ("0", "7", "30"):
                        return self.reply(400, {})
                    db.execute("BEGIN")
                    return self.reply(200, model_usage.overview(db, int(days)))
                if path == "/api/admin/ai-nodes":
                    state = ai_nodes.POOL.status() if ai_nodes.POOL else {"nodes": [], "last": None}
                    state["speech"] = host_speech.speech_status()
                    state["subscription"] = ai_owner.status()
                    return self.reply(200, state)
                if path == "/api/admin/subscription":
                    try:
                        windows = model_usage.subscription_limits()
                    except (OSError, ValueError):
                        return self.reply(503, {"error":"暂时无法读取额度，请检查主机的 Codex 登录和网络。"})
                    return self.reply(200, {"windows":windows})
                if path == "/api/admin/accounts":
                    db.execute("BEGIN")
                    return self.reply(200, account_overview(db))
                uid = parse_qs(urlsplit(self.path).query).get("id", [""])[0]
                if path == "/api/admin/homework-photo":
                    return self.homework_media(db, uid)
                if path == "/api/admin/rewards":
                    db.execute("BEGIN")
                    if not db.execute("SELECT 1 FROM users WHERE id=?",(uid,)).fetchone():
                        return self.reply(404,{})
                    wallet = account_snapshot(db,uid)
                    draws = db.execute("SELECT name,value FROM progress WHERE owner=? AND name LIKE 'draw:%' ORDER BY name", (uid,))
                    return self.reply(200, {"draws":[{"grade": int(name.split(":")[1]), "card": json.loads(value)} for name,value in draws],
                        "homeworkStars":homework.totals(db,uid),"oralStars":oral.totals(db,uid),
                        "familyPoints":family_balances(db,uid), "wallet":wallet,
                        "wallets":{wallet["grade"]:wallet},  # Older parent screens sum this collection.
                        "exchanges":wallet["exchangeSlots"]})
                rows = db.execute("""SELECT value FROM progress WHERE owner=? AND name LIKE 'attempt:%'
                    ORDER BY stamp DESC,name DESC""",(uid,))
                return self.reply(200,[json.loads(row[0]) for row in rows])
        if not account or (path == "/admin" and not account[2]):
            html = AUTH_PAGE.read_bytes()
            if not self.registration_allowed():
                html = html.replace(b'data-registration="open"', b'data-registration="closed"', 1)
            return self.send(200, html, "text/html; charset=utf-8")
        preview = b' data-growth-preview="1"' if getattr(self.server,"growth_preview",False) else b""
        if magic_api.mode():
            preview += b' data-magic="1"' if magic_api.mode()=="1" else b' data-magic="archive"'
        if basic_grading.core_catalog():
            preview += b' data-basic-catalog="core"'
        if self.family_feature("family_growth"):
            preview += b' data-family-growth="1"'
        if self.family_feature("family_boxes"):
            preview += b' data-family-boxes="1"'
        if account[2]:
            html = ADMIN_PAGE.read_bytes().replace(b'<html lang=',b'<html'+preview+b' lang=',1)
            return self.send(200, html, "text/html; charset=utf-8")
        if path == "/admin":
            return self.reply(403, {})
        html = (ROOT / "index.html").read_bytes().replace(b'<html lang=', b'<html data-lan="1"'+preview+b' lang=', 1)
        html = html.replace(b'<script defer src="narration.js', b'<script defer src="host-narration.js?v=20261213-voice1"></script><script defer src="narration.js', 1)
        self.send(200, html, "text/html; charset=utf-8")

    def begin_media(self, mime, size):
        start, end = 0, size - 1
        requested = self.headers.get("Range")
        if requested:
            match = re.fullmatch(r"bytes=([0-9]{0,19})-([0-9]{0,19})", requested)
            if match and any(match.groups()):
                left, right = match.groups()
                if left:
                    start = int(left)
                    end = min(end, int(right)) if right else end
                else:
                    start = max(0, size - int(right))
            else:
                start = size
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
        self.send_response(206 if requested else 200)
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if requested:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        return start, end

    def homework_media(self, db, uid):
        row = db.execute("SELECT media_type,length(photo) FROM homework_checkins WHERE id=?", (uid,)).fetchone()
        if not row:
            return self.reply(404, {})
        mime, inline_size = row
        size = inline_size
        if not size:
            last = db.execute("""SELECT part,length(data) FROM homework_video_chunks
                WHERE checkin=? ORDER BY part DESC LIMIT 1""", (uid,)).fetchone()
            if not last:
                return self.reply(404, {})
            size = last[0] * homework.VIDEO_CHUNK + last[1]
        interval = self.begin_media(mime, size)
        if interval is None:
            return
        start, end = interval
        try:
            while start <= end:
                part, offset = divmod(start, homework.VIDEO_CHUNK)
                count = min(homework.VIDEO_CHUNK - offset, end - start + 1)
                if inline_size:
                    block, = db.execute("SELECT substr(photo,?,?) FROM homework_checkins WHERE id=?",
                                        (start + 1, count, uid)).fetchone()
                else:
                    block, = db.execute("SELECT substr(data,?,?) FROM homework_video_chunks WHERE checkin=? AND part=?",
                                        (offset + 1, count, uid, part)).fetchone()
                self.wfile.write(block)
                start += count
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.close_connection = True

    def upload_homework_video(self):
        if self.headers.get_content_type() != "application/octet-stream":
            return self.reply(415, {})
        try:
            size = int(self.headers["Content-Length"])
            if size <= 0:
                raise ValueError
        except (ValueError, TypeError):
            return self.reply(400, {"error":"视频文件为空或缺少文件长度。"})
        with closing(connect(self.server.database)) as db:
            account = self.account(db)
            if not account:
                return self.reply(401, {})
            if account[2] or self.headers.get("X-Homework-Owner") != account[0]:
                return self.reply(403, {})
            with model_usage.account_scope(db,account[0],"作业打卡",track=True):
                try:
                    result = homework.submit(db, account[0], account[3], {}, video_upload=(self.rfile, size))
                except sqlite3.OperationalError as err:
                    if getattr(err, "sqlite_errorcode", None) == sqlite3.SQLITE_FULL:
                        return self.reply(507, {"error":"主机存储空间不足，请释放空间后重试。"})
                    raise
            return self.reply(*result)

    def do_POST(self):
        expected_origin = self.public_origin
        if not expected_origin:
            host = self.headers.get("Host")
            if host not in self.server.hosts:
                return self.reply(403, {})
            expected_origin = ("https://" if self.secure_session() else "http://") + host
        if self.headers.get_all("Origin") != [expected_origin]:
            return self.reply(403, {})
        if self.path.startswith(("/api/magic/","/api/admin/magic/")):
            return magic_api.handle(self,connect,write=True)
        if self.path == "/api/register" and not self.registration_allowed():
            return self.reply(403, {"error":"学生注册已关闭，请使用已有家庭账号登录。"})
        if urlsplit(self.path).path == "/api/admin/chinese/upload":
            with closing(connect(self.server.database)) as db:
                account=self.account(db)
                if not account or not account[2]: return self.reply(403 if account else 401,{})
                args={k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
                try:
                    key=chinese_study.sources.upload(db,self.server.database,account[0],self.rfile,
                        int(self.headers.get("Content-Length",0)),args.get("filename",""),int(args.get("grade","1")),
                        args.get("term","上册"),args.get("title",""))
                    chinese_study.sources.launch(self.server.database)
                    return self.reply(202,{"id":key})
                except (ValueError,OSError) as err:
                    return self.reply(getattr(err,"status",400),{"error":str(err)[:200]})
        if self.path == "/api/profile/photo":
            with closing(connect(self.server.database)) as db:
                account=self.account(db)
                if not account:
                    return self.reply(401,{})
                uid=self.headers.get("X-Profile-Owner")
                if account[2] or account[0]!=uid or not profile_collection.photo_allowed(db,uid):
                    return self.reply(403,{"error":"自定义头像尚未开启。"})
                try:
                    size=int(self.headers.get("Content-Length","0"))
                    version=int(self.headers.get("X-Profile-Version",""))
                except ValueError:
                    return self.reply(400,{})
                if not 0<size<=profile_collection.PHOTO_LIMIT:
                    return self.reply(413,{"error":"请选择小于 512 KiB 的图片。"})
                if self.headers.get_content_type() not in ("image/jpeg","image/png"):
                    return self.reply(415,{})
                return self.reply(*profile_collection.change_photo(db,account,uid,version,self.rfile.read(size)))
        if self.path == "/api/homework/video":
            return self.upload_homework_video()
        if self.path == "/api/family/media":
            if self.headers.get_content_type() != "application/octet-stream":
                return self.reply(415, {})
            with closing(connect(self.server.database)) as db:
                account = self.account(db)
                if not account or account[2]:
                    return self.reply(403 if account else 401, {})
                return self.reply(*family_media.submit(db, account, self.rfile,
                                  self.headers.get("Content-Length"), self.server.database))
        if self.headers.get_content_type() != "application/json":
            return self.reply(415, {})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            limit = 8192 if self.path == "/api/guess" else 3_000_000
            large_paper = self.path == "/api/english" and size > limit
            if large_paper or (self.path == "/api/homework" and size > limit):
                with closing(connect(self.server.database)) as db:
                    account = self.account(db)
                    if not account or account[2]:
                        return self.reply(403, {})
                limit = english_api.english_paper.MAX_UPLOAD if large_paper else homework.LEGACY_VIDEO_JSON_LIMIT
            if not 0 < size <= limit:
                return self.reply(413, {})
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError
            if large_paper and data.get("action")!="paperSubmit":
                return self.reply(413, {})
        except (ValueError, UnicodeError, RecursionError):
            return self.reply(400, {})
        with closing(connect(self.server.database)) as db:
            if self.path in ("/api/login", "/api/register", "/api/admin/login"):
                return self.authenticate(db, data)
            account = self.account(db)
            if not account:
                return self.reply(401, {})
            if self.path == "/api/guess":
                return self.reply(*guess_api.command(self.server, db, account, data))
            if self.path == "/api/admin/ai-lesson":
                if not account[2]:
                    return self.reply(403, {})
                return self.reply(*ai_owner.lesson(db, account[0], data.get("id")))
            if self.path in ("/api/coach","/api/admin/coach"):
                try:
                    return self.reply(*family_insights.coach(db,account,data,self.admin_entry()))
                except family_growth.Invalid as err:
                    return self.reply(err.status,{"error":str(err)})
            if self.path == "/api/profile/wardrobe":
                return self.reply(*profile_collection.transact(db,account,data))
            if self.path == "/api/profile/photo/remove":
                return self.reply(*profile_collection.change_photo(db,account,data.get("owner"),data.get("version")))
            if self.path == "/api/profile":
                return self.reply(*student_profile.update(db,account,data))
            if self.path == "/api/admin/profile-controls":
                return self.reply(*student_profile.save_student_name(db,account,data))
            if self.path=="/api/admin/reward-rules":
                return self.reply(*reward_rules.manage(db,account,data,write=True))
            if self.path in ("/api/growth/journey","/api/admin/growth/journey","/api/admin/boxes",
                             "/api/admin/growth/trial","/api/growth/learning","/api/admin/growth/learning"):
                if bool(account[2]) != self.admin_entry():
                    return self.reply(403,{})
                if self.path.endswith("/journey"):
                    return self.reply(*growth_journey.write(db,account,data))
                if self.path=="/api/admin/boxes":
                    if self.family_feature("family_boxes"):
                        return self.reply(*sticker_boxes.configure(db,account[0],data))
                    return self.reply(404,{})
                if self.family_feature("family_growth"):
                    if self.path.endswith("/trial"):
                        return self.reply(*growth_trial.manage(db,account,data,write=True))
                    if self.path.endswith("/learning"):
                        return self.reply(*growth_learning.write(db,account,data))
                return self.reply(404,{})
            if self.path in ("/api/family", "/api/admin/family"):
                if bool(account[2]) != self.admin_entry():
                    return self.reply(403, {})
                return self.reply(*family_growth.write(db, account, data,allow_trial=self.family_feature("family_growth")))
            if self.path == "/api/admin/game-time":
                if not account[2]:
                    return self.reply(403, {})
                return self.reply(*games.game_time.configure(db, account[0], data))
            if self.path == "/api/chinese/narrate":
                voice=data.get("voice") or next((name for lang,name in host_speech.installed_voices() if lang=="zh-CN"),None)
                if not voice: return self.reply(503,{"error":"主机未安装普通话音色。"})
                return host_speech.respond(self,{"action":"speak","preview":True,"chunks":[{"lang":"zh-CN","voice":voice,
                    "rate":data.get("rate",0.85),"text":data.get("text")}]})
            if self.path == "/api/narration":
                return host_speech.respond(self, data)
            if self.path in ("/api/chinese", "/api/admin/chinese"):
                if self.admin_entry() and data.get("action") in ("jobs","retryJob","batchGenerate"):
                    result=chinese_study.handle(db,account,data,admin=True)
                    chinese_study.generation.launch(self.server.database)
                    chinese_study.sources.launch(self.server.database)
                    return self.reply(*result)
                return self.reply(*chinese_study.handle(db, account, data, admin=self.admin_entry()))
            if self.path in ("/api/english", "/api/admin/english", "/api/english/speech", "/api/english/hear"):
                return english_api.respond(self, db, account, data)
            if self.path == "/api/oral":
                if account[2] or data.get("owner") != account[0]:
                    return self.reply(403,{})
                with model_usage.account_scope(db,account[0],"英语口语",track=True):
                    return self.reply(*english_api.oral_class(db,account[0],account[3],data))
            if self.path == "/api/homework":
                if account[2] or data.get("owner") != account[0]:
                    return self.reply(403,{})
                with model_usage.account_scope(db,account[0],"作业打卡",track=True):
                    return self.reply(*homework.submit(db,account[0],account[3],data))
            if self.path in ("/api/admin/ink-score", "/api/admin/homework-score"):
                if not account[2]:
                    return self.reply(403, {})
                correct = ink_assessment.correct if self.path.endswith("/ink-score") else homework.correct_score
                return self.reply(*correct(db, account[0], data))
            if self.path == "/api/admin/homework-stars":
                if not account[2]:
                    return self.reply(403,{})
                return self.reply(*homework.correct(db,account[0],data))
            if self.path == "/api/checkin":
                if account[2] or data.get("owner") != account[0]:
                    return self.reply(403, {})
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    today = date.fromisoformat(homework.today())
                    row = db.execute("SELECT day,streak FROM login_streaks WHERE owner=?", (account[0],)).fetchone()
                    fresh = not row or row[0] < today.isoformat()
                    streak = row[1] if row else 0
                    award = {}
                    if fresh:
                        streak = streak + 1 if row and row[0] == (today - timedelta(days=1)).isoformat() else 1
                        db.execute("INSERT INTO login_streaks VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET day=excluded.day,streak=excluded.streak",
                                   (account[0],today.isoformat(),streak))
                        award = reward_rules.effective(db,account[0],"checkin.daily",points=0,xp=0,stars=0)
                        if any(award.values()):
                            family_growth.ledger(db,account[0],account[0],today.isoformat(),"每日登录签到",
                                                 "当天首次签到",award["points"],account[3],xp=award["xp"],stars=award["stars"])
                return self.reply(200, {"fresh":fresh,"streak":streak,"reward":award})
            if self.path == "/api/review-card":
                with model_usage.account_scope(db, account[0], "追问" if data.get("action") == "ask" else "讲解卡", data.get("id"), track=True):
                    return self.reply(*review_cards.handle(db, account[0], data))
            if self.path == "/api/explain":
                with model_usage.account_scope(db, account[0], "直接讲题", data.get("id"), track=True):
                    return self.reply(*explain(data))
            if self.path == "/api/handwriting":
                if "question" in data:
                    if account[2] or data.get("owner") != account[0]:
                        return self.reply(403, {})
                    return self.reply(*ink_assessment.preview(db,account[0],data))
                with model_usage.account_scope(db, account[0], "手写识别", track=True):
                    return self.reply(*recognize_ink(data))
            if self.path in ("/api/logout","/api/admin/logout"):
                if bool(account[2]) != self.admin_entry():
                    return self.reply(403,{})
                with db:
                    self.clear_entry_sessions(db)
                return self.reply(200, {}, f"{self.cookie_name()}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0")
            if self.path == "/api/admin/entertainment":
                if not account[2]:
                    return self.reply(403, {})
                enabled = data.get("enabled")
                if type(enabled) is not bool:
                    return self.reply(400, {"error":"娱乐模式设置无效。"})
                with db:
                    db.execute("INSERT OR REPLACE INTO park_settings VALUES(1,?)", (enabled,))
                    admin_console.audit(db,account[0],"娱乐模式",None,"开启" if enabled else "关闭")
                return self.reply(200, {"enabled":enabled})
            if self.path == "/api/admin/test-label":
                if not account[2]:
                    return self.reply(403,{})
                uid, enabled = data.get("id"),data.get("enabled")
                if not isinstance(uid,str) or type(enabled) is not bool:
                    return self.reply(400,{})
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    if not db.execute("SELECT 1 FROM users WHERE id=? AND id NOT IN (SELECT owner FROM administrators)",(uid,)).fetchone():
                        return self.reply(404,{})
                    if enabled:
                        db.execute("INSERT OR IGNORE INTO account_labels VALUES(?)",(uid,))
                    else:
                        db.execute("DELETE FROM account_labels WHERE owner=?",(uid,))
                    admin_console.audit(db,account[0],"测试账号标记",uid,"已标记" if enabled else "已取消")
                return self.reply(200,{})
            if self.path == "/api/admin/accounts":
                if not account[2]:
                    return self.reply(403, {})
                password, grade = data.get("password"), data.get("grade")
                try:
                    name = account_name(data.get("name"), password)
                    uid = insert_student(db, name, password, grade, actor=account[0])
                except ValueError as err:
                    return self.reply(400, {"error":str(err)})
                except sqlite3.IntegrityError as err:
                    if err.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                        raise
                    return self.reply(409, {"error":"这个用户名已注册，请换一个名字。"})
                return self.reply(201, {"id":uid, "name":name, "grade":grade})
            if self.path == "/api/admin/grade":
                if not account[2]:
                    return self.reply(403, {})
                uid, grade = data.get("id"), data.get("grade")
                if not isinstance(uid,str) or type(grade) is not int or not 1 <= grade <= 8:
                    return self.reply(400, {"error":"请选择一至八年级。"})
                previous = data.get("previousGrade")
                if previous is not None and (type(previous) is not int or not 1 <= previous <= 8):
                    return self.reply(400, {"error":"原年级无效，请刷新数据。"})
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    current = db.execute("""SELECT grade FROM users WHERE id=?
                        AND id NOT IN (SELECT owner FROM administrators)""",(uid,)).fetchone()
                    if not current:
                        return self.reply(404, {"error":"找不到此练习账号，请刷新数据。"})
                    if previous is not None and current[0] not in (previous, grade):
                        return self.reply(409, {"error":f"该账号已改为 {current[0]} 年级，请刷新数据后再修改。"})
                    growth_budget.reserve_day(db,uid,homework.today())
                    db.execute("UPDATE users SET grade=? WHERE id=?", (grade,uid))
                    admin_console.audit(db,account[0],"修改年级",uid,f"{current[0]} → {grade}")
                return self.reply(200, {"grade":grade})
            if self.path == "/api/admin/password":
                if not account[2]:
                    return self.reply(403, {})
                uid = data.get("id")
                password = data.get("password")
                if not isinstance(uid,str) or not isinstance(password,str) or not 8 <= len(password) <= 128:
                    return self.reply(400, {"error":"请输入 8 至 128 位新密码。"})
                salt = secrets.token_bytes(16)
                with db:
                    updated = db.execute("""UPDATE users SET salt=?,password=? WHERE id=?
                        AND id NOT IN (SELECT owner FROM administrators)""",(salt,digest(password,salt),uid))
                    if not updated.rowcount:
                        return self.reply(404, {})
                    db.execute("DELETE FROM sessions WHERE owner=?",(uid,))
                    admin_console.audit(db,account[0],"重设密码",uid,"已完成")
                return self.reply(200, {})
            if self.path == "/api/draft":
                if data.get("owner") != account[0]:
                    return self.reply(409, {})
                question = data.get("question")
                if not isinstance(question, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", question):
                    return self.reply(400, {})
                key = (account[0], "draft:" + question)
                if "photo" not in data:
                    row = db.execute("SELECT value FROM progress WHERE owner=? AND name=?", key).fetchone()
                    return self.reply(200, {"photo": row[0] if row else None})
                photo = data["photo"]
                if not isinstance(photo, str) or len(photo) > 1600000 or not re.fullmatch(
                        r"data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}", photo):
                    return self.reply(400, {})
                with db:
                    db.execute("INSERT INTO progress(owner,name,stamp,value) VALUES(?,?,'',?) "
                               "ON CONFLICT(owner,name) DO UPDATE SET value=excluded.value", (*key, photo))
                return self.reply(200, {})
            if self.path in ("/api/game", "/api/exchange"):
                if data.get("owner") != account[0] or account[2]:
                    return self.reply(403, {})
                try:
                    if self.path == "/api/game":
                        result = games.command(db, account, data, account_snapshot,
                                               growth_preview=getattr(self.server,"growth_preview",False))
                        if magic_api.mode() and data.get("op")=="status":
                            result["magicPaintbrush"]=magic_api.mode()
                        if data.get("op")=="status" and guess_api.enabled():
                            result["drawGuess"]=True
                    else:
                        grade, slot = data.get("grade"), data.get("slot")
                        games.require(type(grade) is int and 1<=grade<=8 and type(slot) is int and 1<=slot<2**31,"兑换参数无效。")
                        with db:
                            db.execute("BEGIN IMMEDIATE")
                            games.require(exchange(db,account[0],grade,slot,str(time.time_ns())),"账号余额或换星记录已更新。")
                        result = {}
                    return self.reply(200,result)
                except games.Rule as err:
                    return self.reply(422,{"error":str(err)})
            if self.path == "/api/draw":
                if data.get("owner") != account[0]:
                    return self.reply(409, {})
                if self.family_feature("family_boxes"):
                    return self.reply(*sticker_boxes.draw(db, account, data))
                if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sticker_box_batches'").fetchone():
                    return self.reply(409, {"error":"本家庭已暂停新抽取，已有角色和收据可在陈列柜查看。"})
                code, result = draw_reward(db, account[0], data.get("grade"), data.get("slot"),data.get("choice"),data.get("box","basic"),data.get("count",1))
                return self.reply(code, result)
            if self.path != "/api/progress":
                return self.reply(404, {})
            if data.get("owner") != account[0]:
                return self.reply(409, {})
            rows = data.get("rows")
            if not isinstance(rows, list) or len(rows) > 50:
                return self.reply(400, {})
            batch, exams, retries = [], [], []
            for position, r in enumerate(rows):
                invalid = {"error":"练习记录格式有误，请核对日期和作答。", "invalidRow":position}
                if not isinstance(r,dict):
                    return self.reply(400,invalid)
                n,s,v = r.get("name"),r.get("stamp"),r.get("value")
                if not isinstance(n,str) or len(n)>320 or not ROW.fullmatch(n) or not isinstance(s,str) or len(s)>100:
                    return self.reply(400,invalid)
                try:
                    value = validated(n, v, question_assets()[1])
                    if n.startswith("attempt:"):
                        value = growth_math.strip_terms(value)
                        ink_assessment.bind(db,account[0],value)
                        value.pop("basicVerified",None)
                    encoded = json.dumps(value, ensure_ascii=False, allow_nan=False)
                    encoded.encode("utf-8")
                    s.encode("utf-8")
                except (ValueError, RecursionError):
                    return self.reply(400, invalid)
                if n.startswith("math-session:") and value["session"].get("mode"):
                    exams.append((n, s, value, encoded))
                elif n.startswith("attempt:") and value.get("tryNo", 1) > 1 and value["id"] in question_assets()[1]:
                    first = n.rsplit(":", 1)[0]
                    retries.append((account[0], n, s, encoded, account[0], first, first + ":try2"))
                elif n != "grade":  # Discard obsolete preferences from older clients.
                    batch.append((account[0],n,s,encoded))
            with db:
                db.execute("BEGIN IMMEDIATE")
                day = homework.today()
                trial = growth_math.active(db,account[0],day)
                skipped_exchanges = 0
                validate_basic = trial or getattr(self.server,"growth_preview",False)
                scheduled = {f"basic-{day}-{account[3]}-{i}" for i in range(1,21)}
                if trial:
                    scheduled.update(growth_learning.reserved_basic_ids(db,account[0]))

                current_terms = {}
                def store(sql, row, policy=None, exam_prices=None):
                    owner,name,stamp,raw,*condition = row
                    if not name.startswith("attempt:"):
                        db.execute(sql,row)
                        return
                    entry=json.loads(raw)
                    qid=entry["id"]
                    policy=policy or ("B" if trial else "A")
                    prices=exam_prices
                    managed=False
                    already_managed=False
                    if policy=="A":
                        if prices is None:
                            subject=growth_math.rule_keys(qid)[0]
                            if subject not in current_terms:
                                current_terms[subject]=growth_math.rules_for(db,owner,qid)
                            prices=current_terms[subject]
                        already_managed=growth_math.managed_before(db,owner,qid)
                        managed=any(prices.values()) or already_managed
                    ink=None
                    verified=not qid.startswith("basic-")
                    if not verified and (validate_basic or managed):
                        ink=ink_assessment.target_for(qid)
                        if ink:
                            verified=not entry.get("inkPending",True)
                        else:
                            correct=basic_grading.verify_attempt(entry,scheduled_ids=scheduled)
                            verified=correct is not None
                            if verified:
                                entry.update(ok=correct,gain=int(correct),stars=0)
                        entry["basicVerified"]=verified
                        raw=json.dumps(entry,ensure_ascii=False)
                    result = db.execute(sql,(owner,name,stamp,raw,*condition))
                    if not result.rowcount:
                        return
                    if policy=="B":
                        growth_math.settle(db,owner,name,day,exam_prices)
                    elif managed:
                        growth_math.capture(db,owner,name,entry,stamp,day,prices,verified,ink)
                    elif trial:
                        db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                                   (owner,growth_math.PREFIX+name,stamp,'{"growthPolicy":"A"}'))

                for row in batch:
                    if row[1] == "avatar":
                        if (db.execute("SELECT 1 FROM student_profiles WHERE owner=?",(account[0],)).fetchone()
                                or not games.owns_card(db,account[0],account[3],json.loads(row[3]))):
                            continue
                    if row[1].startswith("exchange:"):
                        continue
                    store("""INSERT INTO progress VALUES(?,?,?,?) ON CONFLICT(owner,name) DO UPDATE
                    SET stamp=excluded.stamp,value=excluded.value
                    WHERE excluded.name NOT LIKE 'attempt:%' AND excluded.stamp>progress.stamp""",row)
                # A second device may retry a question already closed by the first.
                # Apply the initial answer first, including legacy one-shot answers.
                for row in sorted(retries, key=lambda r:r[1]):
                    store("""INSERT OR IGNORE INTO progress SELECT ?,?,?,? WHERE NOT EXISTS (
                    SELECT 1 FROM progress WHERE owner=? AND name IN (?,?)
                    AND (json_extract(value,'$.ok')=1 OR json_extract(value,'$.tryNo') IS NULL))""",row)
                # Close the exam and write its answers in the same transaction.
                # A late device cannot reopen it or fill in a previously blank answer.
                for name, stamp, value, encoded in exams:
                    policy = None
                    contract_key = "growth-contract:"+name
                    if trial:
                        contract = db.execute("""SELECT receipt.value FROM progress draft LEFT JOIN progress receipt
                            ON receipt.owner=draft.owner AND receipt.name=? WHERE draft.owner=? AND draft.name=?""",
                            (contract_key,account[0],name)).fetchone()
                        policy = "A" if contract is not None and contract[0] is None else "B"
                    prices=growth_math.exam_terms(db,account[0],name,policy)
                    result = db.execute("""INSERT INTO progress VALUES(?,?,?,?) ON CONFLICT(owner,name) DO UPDATE
                        SET stamp=excluded.stamp,value=excluded.value
                        WHERE coalesce(json_extract(progress.value,'$.session.submitted'),0)=0
                        AND json_extract(progress.value,'$.session.ids')=json_extract(excluded.value,'$.session.ids')
                        AND json_extract(progress.value,'$.session.deadline') IS json_extract(excluded.value,'$.session.deadline')
                        AND json_extract(progress.value,'$.session.limitMs') IS json_extract(excluded.value,'$.session.limitMs')
                        AND (excluded.stamp>progress.stamp OR json_extract(excluded.value,'$.session.submitted')=1)""",
                        (account[0], name, stamp, encoded))
                    if prices and any(prices.values()) and result.rowcount:
                        db.execute("INSERT OR IGNORE INTO progress VALUES(?,?,?,?)",
                            (account[0],"growth-exam-terms:"+name,stamp,json.dumps(prices)))
                    if trial and policy=="B" and result.rowcount:
                        db.execute("INSERT OR IGNORE INTO progress VALUES(?,?,?,?)",
                                   (account[0],contract_key,stamp,'"B"'))
                    if result.rowcount and value["session"].get("submitted"):
                        for i,key,entry in exam_attempts(value, question_assets()[1]):
                            store("INSERT OR IGNORE INTO progress VALUES(?,?,?,?)",
                                  (account[0],key,f"{stamp}:{i:04}",json.dumps(entry,ensure_ascii=False)),policy,prices)
                for owner,name,stamp,_ in batch:
                    if name.startswith("exchange:"):
                        _,g,n = name.split(":")
                        if not exchange(db,owner,int(g),int(n),stamp,imported=True):
                            skipped_exchanges += 1
            return self.reply(200, {"owner":account[0],"skippedExchanges":skipped_exchanges})

    def clear_entry_sessions(self, db):
        db.execute("""DELETE FROM sessions WHERE token IN (?,?) AND
                   EXISTS(SELECT 1 FROM administrators a WHERE a.owner=sessions.owner)=?""",
                   (self.token(), self.token(legacy=True), self.admin_entry()))

    def authenticate(self, db, data):
        password = data.get("password")
        try:
            name = account_name(data.get("name"), password)
        except ValueError as err:
            return self.reply(400, {"error":str(err)})
        now, ip = int(time.time()), self.request_ip
        limited = db.execute("SELECT 1 FROM failures WHERE ip=? AND since>? AND n>=12",(ip,now-300)).fetchone()
        if limited:
            return self.reply(429, {"error":"尝试过多，请在五分钟后重试。"})
        if self.path == "/api/register":
            try:
                uid = insert_student(db, name, password, data.get("grade"))
            except ValueError as err:
                return self.reply(400, {"error":str(err)})
            except sqlite3.IntegrityError:
                return self.reply(409, {"error":"这个用户名已注册，请登录或换一个名字。"})
        else:
            row = db.execute("SELECT id,salt,password FROM users WHERE name=?",(name,)).fetchone()
            candidate = digest(password,row[1] if row else bytes(16))
            if not row or not hmac.compare_digest(row[2],candidate):
                with db:
                    db.execute("""INSERT INTO failures VALUES(?,?,1) ON CONFLICT(ip) DO UPDATE SET
                        n=CASE WHEN since<=? THEN 1 ELSE n+1 END,
                        since=CASE WHEN since<=? THEN excluded.since ELSE since END""",(ip,now,now-300,now-300))
                return self.reply(401, {"error":"用户名或密码有误。"})
            uid = row[0]
        token = secrets.token_urlsafe(32)
        with db:
            db.execute("BEGIN IMMEDIATE")
            if self.path != "/api/register" and not db.execute(
                    "SELECT 1 FROM users WHERE id=? AND password=?", (uid, candidate)).fetchone():
                return self.reply(401, {"error":"密码已更新，请重新登录。"})
            admin = bool(db.execute("SELECT 1 FROM administrators WHERE owner=?",(uid,)).fetchone())
            if admin != self.admin_entry():
                return self.reply(403, {"error":"请使用管理员账号登录后台。" if self.admin_entry() else "请使用学生账号进入课堂。管理员请从管理后台登录。"})
            self.clear_entry_sessions(db)
            db.execute("DELETE FROM sessions WHERE expires<=?",(now,))
            db.execute("DELETE FROM failures WHERE ip=?",(ip,))
            db.execute("INSERT INTO sessions VALUES(?,?,?)",(hashlib.sha256(token.encode()).hexdigest(),uid,now+COOKIE_AGE))
        self.reply(200, {}, f"{self.cookie_name()}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={COOKIE_AGE}")


def lan_address():
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        sock.connect(("192.0.2.1",9))
        return sock.getsockname()[0]


if __name__ == "__main__":
    # Optional per-user FFmpeg tools for the Windows family server.
    if os.name == "nt":
        media_bin = DEFAULT_DATABASE.parent / "media" / "bin"
        if media_bin.is_dir():
            os.environ["PATH"] = os.pathsep.join((os.environ.get("PATH", ""), str(media_bin)))
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind")
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--database", type=Path, default=DEFAULT_DATABASE)
    parser.add_argument("--public-origin", type=public_https_origin, help="同机 HTTPS 反向代理使用的唯一公网来源")
    parser.add_argument("--allow-registration", action="store_true", help="在公网模式下开放学生自助注册")
    parser.add_argument("--growth-preview", action="store_true", help="在指定的独立家庭库启用成长试点及角色盲盒")
    parser.add_argument("--growth-shadow", action="store_true", help="沿用兼容版规则，记录影子账本供核对")
    args = parser.parse_args()
    if args.growth_preview and (args.public_origin or args.database.resolve()==DEFAULT_DATABASE.resolve()):
        parser.error("--growth-preview 要求指定独立测试库并使用本地家庭入口。")
    if args.public_origin and args.bind not in (None, "127.0.0.1", "localhost"):
        parser.error("--public-origin 要求同机代理，--bind 必须是 127.0.0.1 或 localhost。")
    host = "127.0.0.1" if args.public_origin else args.bind or lan_address()
    family_plans=os.getenv("MATHATLAS_FAMILY_GROWTH")=="1"
    family_boxes=os.getenv("MATHATLAS_FAMILY_BOXES")=="1"
    if not (args.growth_preview or family_plans) and args.database.is_file():
        # An opted-in child must keep access to the exercise and claim routes for existing agreements.
        with closing(sqlite3.connect(args.database.resolve().as_uri()+"?mode=ro",uri=True)) as check:
            if (check.execute("SELECT 1 FROM sqlite_master WHERE name='growth_enrolments'").fetchone()
                    and check.execute("SELECT 1 FROM growth_enrolments LIMIT 1").fetchone()):
                parser.error("该库有已签成长试点约定。请启用家庭成长协议或用原预览模式启动，保留孩子已预约的权益。")
    initialize(args.database)
    if ai_nodes.POOL:
        host_speech.configure_nodes(ai_nodes.SETTINGS["nodes"])
        ai_nodes.POOL.start()
    chinese_study.sources.launch(args.database)
    chinese_study.generation.launch(args.database)
    if args.growth_preview or family_boxes:
        with closing(connect(args.database)) as db:
            sticker_boxes.initialize(db)
    if args.growth_preview or args.growth_shadow:
        with closing(connect(args.database)) as db:
            growth_accounting.enable(db,args.database)
    server = lan_tls.FamilyServer((host,args.port), Handler)
    server.family_growth = family_plans
    server.family_boxes = family_boxes
    server.growth_preview = args.growth_preview
    server.tls = None if args.public_origin else lan_tls.context()
    server.database = args.database
    server.public_origin = args.public_origin
    server.allow_registration = args.allow_registration
    port = server.server_port
    server.hosts = {f"{host}:{port}"}
    loopback_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    with server, progress_sync.observe(server), chinese_study.assessment.worker(args.database):
        if not args.bind and host != "127.0.0.1":
            with lan_tls.FamilyServer(("127.0.0.1", port), Handler) as local:
                local.tls = server.tls
                local.database = args.database
                local.family_growth = family_plans
                local.family_boxes = family_boxes
                local.growth_preview = args.growth_preview
                local.hosts = loopback_hosts
                local.progress_revisions = server.progress_revisions
                if guess_api.enabled():
                    # The host's browser and tablets on the LAN must share one room list.
                    local.guess_rooms = guess_api.rooms(server)
                threading.Thread(target=local.serve_forever, daemon=True).start()
                print(f"http://{host}:{port}  http://127.0.0.1:{port}", flush=True)
                try:
                    server.serve_forever()
                finally:
                    local.shutdown()
        else:
            if host in ("localhost", "127.0.0.1", "0.0.0.0"):
                server.hosts.update(loopback_hosts)
            print(args.public_origin or f"http://{host}:{port}", flush=True)
            server.serve_forever()
