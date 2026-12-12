"""Private, layered Magic Paintbrush works stored beside the family database.

PNG decoding and staging happen before taking the SQLite writer lock. Files
have random names and immutable contents. The transaction owns their references,
including those held by other versions, copies and accepted AI results.
"""
import base64
import binascii
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import tempfile
import threading
import time
import zipfile

from family_growth import Invalid, choice, integer, require, text_value

MIB = 1024**2
OWNER_LIMIT = int(os.getenv("MATHATLAS_MAGIC_OWNER_MIB", "512")) * MIB
HOUSEHOLD_LIMIT = int(os.getenv("MATHATLAS_MAGIC_HOUSEHOLD_MIB", "2048")) * MIB
DISK_RESERVE = max(160, int(os.getenv("MATHATLAS_MAGIC_RESERVE_MIB", "160"))) * MIB
MAX_BODY = 36 * MIB
MAX_LAYER = 12 * MIB
PNG_URL = "data:image/png;base64,"
MODES = ("free", "daily", "guide", "color", "complete", "story", "family")
DECODERS = threading.BoundedSemaphore(1)
FIELDS = ("id", "title", "mode", "kind", "draft", "favorite", "revision",
          "version", "created", "updated", "sourceId", "sourceVersion")
COLUMNS = "id,title,mode,kind,draft,favorite,revision,version,created,updated,source_id,source_version"

# Migration 1. Do not repurpose progress rows or the family ledger for media.
DDL = (
    """CREATE TABLE IF NOT EXISTS magic_work_schema(
        version INTEGER PRIMARY KEY, applied INTEGER NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS magic_works(
        owner TEXT NOT NULL REFERENCES users(id), id TEXT NOT NULL,
        title TEXT NOT NULL, mode TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('drawing','image')),
        draft INTEGER NOT NULL CHECK(draft IN (0,1)), favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1)),
        revision INTEGER NOT NULL CHECK(revision>0), version INTEGER NOT NULL CHECK(version>0),
        created INTEGER NOT NULL, updated INTEGER NOT NULL,
        source_id TEXT, source_version INTEGER, task TEXT,
        PRIMARY KEY(owner,id), UNIQUE(owner,task),
        FOREIGN KEY(owner,source_id,source_version) REFERENCES magic_work_versions(owner,work,version),
        FOREIGN KEY(owner,id,version) REFERENCES magic_work_versions(owner,work,version)
            DEFERRABLE INITIALLY DEFERRED)""",
    """CREATE INDEX IF NOT EXISTS magic_works_recent ON magic_works(owner,updated DESC,id)""",
    """CREATE INDEX IF NOT EXISTS magic_works_source ON magic_works(owner,source_id,source_version)""",
    """CREATE TABLE IF NOT EXISTS magic_work_versions(
        owner TEXT NOT NULL, work TEXT NOT NULL, version INTEGER NOT NULL,
        draft INTEGER NOT NULL CHECK(draft IN (0,1)), grade INTEGER NOT NULL, created INTEGER NOT NULL,
        manifest TEXT NOT NULL, metadata TEXT NOT NULL, evidence TEXT NOT NULL, eligible INTEGER NOT NULL,
        PRIMARY KEY(owner,work,version),
        FOREIGN KEY(owner,work) REFERENCES magic_works(owner,id) ON DELETE CASCADE)""",
    """CREATE TABLE IF NOT EXISTS magic_assets(
        owner TEXT NOT NULL REFERENCES users(id), digest TEXT NOT NULL, object_key TEXT NOT NULL UNIQUE,
        bytes INTEGER NOT NULL CHECK(bytes>0), PRIMARY KEY(owner,digest))""",
    """CREATE TABLE IF NOT EXISTS magic_version_assets(
        owner TEXT NOT NULL, work TEXT NOT NULL, version INTEGER NOT NULL, role TEXT NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(owner,work,version,role),
        FOREIGN KEY(owner,work,version) REFERENCES magic_work_versions(owner,work,version) ON DELETE CASCADE,
        FOREIGN KEY(owner,digest) REFERENCES magic_assets(owner,digest))""",
    """CREATE INDEX IF NOT EXISTS magic_asset_refs ON magic_version_assets(owner,digest)""",
    """CREATE TABLE IF NOT EXISTS magic_work_requests(
        owner TEXT NOT NULL REFERENCES users(id), request TEXT NOT NULL, digest TEXT NOT NULL,
        work TEXT NOT NULL, result TEXT, PRIMARY KEY(owner,request))""",
    """CREATE INDEX IF NOT EXISTS magic_request_work ON magic_work_requests(owner,work)""",
)


def initialize(db):
    db.execute("SAVEPOINT magic_work_migration")
    try:
        for statement in DDL:
            db.execute(statement)
        db.execute("INSERT OR IGNORE INTO magic_work_schema VALUES(1,?)", (int(time.time()),))
    except Exception:
        db.execute("ROLLBACK TO magic_work_migration")
        raise
    finally:
        db.execute("RELEASE magic_work_migration")
    path = next(row[2] for row in db.execute("PRAGMA database_list") if row[1] == "main")
    if path and Path(path + ".magic").is_dir():
        sweep(db)


def private_dir(db):
    """The browser never receives a path or an object key."""
    path = next(row[2] for row in db.execute("PRAGMA database_list") if row[1] == "main")
    require(path, "作品馆需要独立的家庭数据库文件。", 503)
    directory = Path(path + ".magic")
    directory.mkdir(mode=0o700, exist_ok=True)
    return directory


def _objects(db):
    folder = private_dir(db) / "objects"
    folder.mkdir(mode=0o700, exist_ok=True)
    return folder


def _has_tasks(db):
    return db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='magic_tasks'").fetchone()


def usage(db, owner=None):
    sql = "SELECT coalesce(sum(bytes),0) FROM magic_assets"
    if owner is None:
        return db.execute(sql).fetchone()[0]
    return db.execute(sql + " WHERE owner=?", (owner,)).fetchone()[0]


def _used(db, owner=None):
    used = usage(db, owner)
    if _has_tasks(db):
        import magic_tasks
        used += magic_tasks.usage(db, owner)
    return used


def check_free_space(db, added=0):
    require(shutil.disk_usage(private_dir(db)).free >= DISK_RESERVE + added,
            "家庭主机空间不足，请联系家长。", 507)


def check_quota(db, owner, added):
    require(type(added) is int and added >= 0, "作品大小无效。")
    if added:
        check_free_space(db)
        require(_used(db, owner) + added <= OWNER_LIMIT, "你的作品馆装满了，请先下载整理。", 507)
        require(_used(db) + added <= HOUSEHOLD_LIMIT, "家庭作品馆空间不足，请联系家长。", 507)


def _encode(value):
    try:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=True,
                          separators=(",", ":")).encode("utf-8")
    except (ValueError, TypeError, RecursionError):
        raise Invalid(400, "作品数据格式无效。") from None


def _token(value):
    require(isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9._:-]{1,96}", value), "编号无效。")
    return value


def _positive(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,12}", value):
        value = int(value)
    require(type(value) is int and 0 < value < 10**12, "请输入有效的页码或版本。")
    return value


def _label(data, field, limit):
    value = text_value(data, field, limit)
    require(not re.search(r"[\x00-\x1f\x7f]", value), "名称中不能加入控制字符。")
    return value


def _work_row(row):
    require(row, "找不到这件作品。", 404)
    work = dict(zip(FIELDS, row))
    work["draft"] = bool(work["draft"])
    work["favorite"] = bool(work["favorite"])
    return work


def _work(db, owner, key):
    return _work_row(db.execute(f"SELECT {COLUMNS} FROM magic_works WHERE owner=? AND id=?",
                                (owner, _token(key))).fetchone())


def _version(db, owner, key, version):
    row = db.execute("""SELECT manifest,metadata,draft,evidence,eligible FROM magic_work_versions
        WHERE owner=? AND work=? AND version=?""", (owner, _token(key), _positive(version))).fetchone()
    require(row, "找不到这个版本，请重新打开作品。", 404)
    return row


def evidence(db, owner, work, version):
    """Only the family host uses these fields, never the student's progress payload."""
    row = _version(db, owner, work, version)
    stored = _work(db, owner, work)
    return dict(eligible=bool(row[4]), digest=row[3], mode=stored["mode"], draft=bool(row[2]))


def _decode(raw, size=None):
    from PIL import Image
    require(0 < len(raw) <= MAX_LAYER, "单个图层不能超过 12 MiB。", 413)
    try:
        with Image.open(io.BytesIO(raw), formats=("PNG",)) as source:
            require(max(source.size) <= 2048 and (size is None or source.size == size),
                    "图层和画纸的尺寸不匹配。")
            require(getattr(source, "n_frames", 1) == 1, "画板只支持静态 PNG 图层。", 415)
            source.load()
            result = source.convert("RGBA")
            result.info.clear()
            return result
    except Invalid:
        raise
    except (Image.DecompressionBombError, OSError, ValueError, SyntaxError, EOFError, OverflowError):
        raise Invalid(415, "图片无法打开，请换一张有效的 PNG 图片。") from None


def _unpack(encoded):
    require(isinstance(encoded, str) and encoded.startswith(PNG_URL), "图层需要 PNG 图片。", 415)
    require(len(encoded) <= len(PNG_URL) + (MAX_LAYER // 3) * 4, "单个图层不能超过 12 MiB。", 413)
    try:
        return base64.b64decode(encoded[len(PNG_URL):], validate=True)
    except (binascii.Error, ValueError):
        raise Invalid(415, "无法读取图层数据。") from None


def _png(picture, meta=None):
    buf = io.BytesIO()
    info = None
    if meta:
        from PIL.PngImagePlugin import PngInfo
        info = PngInfo()
        info.add_text("Software", "IMO Magic Paintbrush")
        info.add_text("Description", "AI-assisted work / " + str(meta.get("engine", ""))[:64])
    picture.save(buf, format="PNG", compress_level=3, pnginfo=info)
    return buf.getvalue()


def _ink_points(doc, width, height):
    """Sample bounded brush paths, including sparse line segments on slow devices."""
    strokes = doc.get("ink", [])
    require(isinstance(strokes, list) and len(strokes) <= 64, "手绘记录过长。")
    samples = set()
    for stroke in strokes:
        points = stroke.get("points") if isinstance(stroke, dict) else None
        require(isinstance(points, list) and 1 <= len(points) <= 64, "手绘记录不完整。")
        previous = None
        for pt in points:
            require(isinstance(pt, list) and len(pt) == 2 and all(type(n) is int for n in pt)
                    and 0 <= pt[0] < width and 0 <= pt[1] < height, "笔尖不在画布上。")
            x, y = pt
            samples.add((x, y))
            if previous:
                x0, y0 = previous
                for i in (1, 2, 3):
                    samples.add(((x0 * (4 - i) + x * i) // 4, (y0 * (4 - i) + y * i) // 4))
            previous = pt
    return samples


def _prepare_document(doc, folder, metadata=None, original=None):
    from PIL import Image, ImageChops
    require(isinstance(doc, dict), "请提交可编辑的画布。")
    size = integer(doc, "width", 1, 2048), integer(doc, "height", 1, 2048)
    background = doc.get("background")
    require(isinstance(background, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", background), "画纸颜色无效。")
    layers = doc.get("layers")
    require(isinstance(layers, list) and 1 <= len(layers) <= 6, "画板支持 1 至 6 层。")
    points = _ink_points(doc, *size)
    manifest = dict(width=size[0], height=size[1], background=background, layers=[])
    merged = Image.new("RGBA", size, background)
    base = merged.copy()
    files = {}

    def stage(role, raw):
        code = hashlib.sha256(raw).hexdigest()
        path = folder / code
        if not path.exists():
            with path.open("xb") as f:
                f.write(raw)
                f.flush()
                os.fsync(f.fileno())
        files[role] = code

    for index, layer in enumerate(layers):
        require(isinstance(layer, dict), "请检查画板图层。")
        name = _label(layer, "name", 24)
        kind = choice({"kind": layer.get("kind", "paint")}, "kind", ("paint", "import", "template"))
        visible, locked, opacity = layer.get("visible"), layer.get("locked"), layer.get("opacity")
        require(type(visible) is bool and type(locked) is bool
                and type(opacity) in (float, int) and 0 <= opacity <= 1, "图层状态无效。")
        manifest["layers"].append(dict(name=name, kind=kind, visible=visible, locked=locked, opacity=opacity))
        picture = _decode(_unpack(layer.get("image")), size)
        # Only an approved, internally marked task may supply an original.
        stage(f"layer{index}", original or _png(picture))
        if visible and opacity:
            if opacity != 1:
                picture.putalpha(picture.getchannel("A").point([round(n * opacity) for n in range(256)]))
            merged.alpha_composite(picture)
            if kind != "paint":
                base.alpha_composite(picture)

    # Exclude imports, template art, hidden layers and background-only changes.
    delta = ImageChops.difference(merged.convert("RGB"), base.convert("RGB"))
    r, g, b = delta.split()
    paint = ImageChops.lighter(ImageChops.lighter(r, g), b).point([255 if n >= 8 else 0 for n in range(256)])
    visible_samples = sum(bool(paint.getpixel(pt)) for pt in points)
    eligible = visible_samples >= 3 and visible_samples * 3 >= len(points)
    paint.thumbnail((256, 256), Image.Resampling.BOX)
    fingerprint = hashlib.sha256(paint.tobytes()).hexdigest()

    result = merged.convert("RGB")
    stage("image", original or _png(result, metadata))
    result.thumbnail((320, 320), Image.Resampling.LANCZOS)
    stage("thumb", _png(result, metadata))
    return dict(manifest=_encode(manifest).decode(), metadata=_encode(metadata or {}).decode(),
                evidence=fingerprint, eligible=eligible, files=files)


def _reference(db, owner, key, version, role):
    row = db.execute("""SELECT a.object_key,a.digest FROM magic_assets a
        JOIN magic_version_assets r ON r.owner=a.owner AND r.digest=a.digest
        WHERE r.owner=? AND r.work=? AND r.version=? AND r.role=?""",
        (owner, _token(key), _positive(version), role)).fetchone()
    require(row, "找不到这件作品的图片。", 404)
    path = _objects(db) / row[0]
    try:
        raw = path.read_bytes()
    except OSError:
        raise Invalid(503, "暂时无法读取这件作品，请联系家长检查作品馆备份。") from None
    require(hashlib.sha256(raw).hexdigest() == row[1], "作品数据校验未通过，请联系家长。", 503)
    return raw


def image(db, owner, work, version):
    """A worker may read only this version's visible, flattened image."""
    return _reference(db, owner, work, version, "image")


def _document(db, owner, key, version, manifest):
    doc = json.loads(manifest)
    for index, layer in enumerate(doc["layers"]):
        raw = _reference(db, owner, key, version, f"layer{index}")
        layer["image"] = PNG_URL + base64.b64encode(raw).decode("ascii")
    return doc


def asset(db, owner, params):
    work = _work(db, owner, params.get("id"))
    key, version = work["id"], _positive(params.get("version", work["version"]))
    kind = choice({"kind": params.get("kind", "image")}, "kind", ("thumb", "image", "bundle"))
    if kind != "bundle":
        return "image/png", _reference(db, owner, key, version, kind)
    manifest, metadata, *_ = _version(db, owner, key, version)
    doc = json.loads(manifest)
    bundle = io.BytesIO()
    with zipfile.ZipFile(bundle, "w") as archive:
        for index, layer in enumerate(doc["layers"]):
            layer["file"] = f"layers/{index+1}.png"
            archive.writestr(layer["file"], _reference(db, owner, key, version, f"layer{index}"))
        archive.writestr("image.png", image(db, owner, key, version))
        archive.writestr("thumb.png", _reference(db, owner, key, version, "thumb"))
        archive.writestr("drawing.json", _encode(dict(schemaVersion=1, version=version, title=work["title"],
                                                   document=doc, origin=json.loads(metadata))))
        archive.writestr("说明.txt", "image.png 是作品图，thumb.png 是预览图。请保留 drawing.json 和 layers 目录。"
                         "图层自下而上排列，drawing.json 中包含可见性、锁定状态和透明度。")
    return "application/zip", bundle.getvalue()


def read(db, owner, params):
    """Read within the request's authenticated SQLite snapshot."""
    action = params.get("action", "list")
    if action == "receipt":
        # Recover the exact committed revision after a lost response. Avoid
        # merging a stale browser copy over later changes from another device.
        request = _token(params.get("request"))
        row = db.execute("SELECT result FROM magic_work_requests WHERE owner=? AND request=?",
                         (owner, request)).fetchone()
        if not row:
            return {"work": None}
        require(row[0] is not None, "原画已删除，请另存为新作品。", 410)
        return {"work": json.loads(row[0]).get("work")}
    if action == "list":
        page = _positive(params.get("page", "1"))
        limit = min(_positive(params.get("limit", "20")), 50)
        query = text_value(params, "q", 60, optional=True)
        kind = params.get("kind", "all")
        filters = {"all": "", "draft": " AND draft=1", "favorite": " AND favorite=1",
                   "drawing": " AND kind='drawing' AND draft=0", "image": " AND kind='image' AND draft=0"}
        orders = {"updated": "updated DESC", "created": "created DESC", "title": "title COLLATE NOCASE",
                  "favorite": "favorite DESC,updated DESC"}
        order = params.get("sort", "updated")
        require(isinstance(kind, str) and kind in filters and isinstance(order, str) and order in orders,
                "请选择有效的作品分类或排序。")
        sql = " FROM magic_works WHERE owner=? AND instr(lower(title),lower(?))>0" + filters[kind]
        total = db.execute("SELECT count(*)" + sql, (owner, query)).fetchone()[0]
        rows = db.execute(f"SELECT {COLUMNS}" + sql + " ORDER BY " + orders[order] + ",id LIMIT ? OFFSET ?",
                          (owner, query, limit, (page - 1) * limit))
        return dict(items=[_work_row(row) for row in rows], total=total, page=page,
                    usage=_used(db, owner), limit=OWNER_LIMIT)
    require(action in ("detail", "version"), "请选择作品。")
    work = _work(db, owner, params.get("id"))
    key = work["id"]
    if action == "detail":
        versions = [dict(version=v, created=t, draft=bool(d))
                    for v, t, d in db.execute("""SELECT version,created,draft FROM magic_work_versions
                       WHERE owner=? AND work=? ORDER BY version DESC""", (owner, key))]
        related = db.execute(f"""SELECT {COLUMNS} FROM magic_works WHERE owner=? AND id!=?
            AND (source_id=? OR id=? OR source_id=?) ORDER BY updated DESC,id""",
            (owner, key, key, work["sourceId"], work["sourceId"]))
        return dict(work=work, versions=versions, related=[_work_row(row) for row in related])
    version = _positive(params.get("version", work["version"]))
    manifest, metadata, *_ = _version(db, owner, key, version)
    return dict(work=work, version=version, meta=json.loads(metadata),
                document=_document(db, owner, key, version, manifest))


def _remove(paths):
    for path in paths:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            # An interrupted cleanup is retried by the orphan sweep.
            pass


def sweep(db, *, now=None):
    """Collect files left by a crash, never an object referenced by a live version."""
    cutoff = (time.time() if now is None else now) - 86400
    root = private_dir(db)
    for path in _objects(db).iterdir():
        try:
            if re.fullmatch(r"[0-9a-f]{32}", path.name) and path.is_file() and path.stat().st_mtime < cutoff:
                if not db.execute("SELECT 1 FROM magic_assets WHERE object_key=?", (path.name,)).fetchone():
                    _remove([path])
        except OSError:
            continue
    for path in root.glob("upload-*"):
        try:
            if (not path.is_symlink() and path.is_dir() and path.stat().st_mtime < cutoff
                    and path.resolve().parent == root.resolve()):
                _remove(p for p in path.iterdir() if re.fullmatch("[0-9a-f]{64}", p.name))
                path.rmdir()
        except OSError:
            continue


def _collect(db, owner, discarded, retain=()):
    # The caller unlinks only after commit. A later upload will get a new key.
    orphaned = db.execute("""SELECT digest,object_key FROM magic_assets a WHERE a.owner=?
        AND NOT EXISTS(SELECT 1 FROM magic_version_assets r WHERE r.owner=a.owner AND r.digest=a.digest)""",
        (owner,)).fetchall()
    for digest, key in orphaned:
        if digest not in retain:
            db.execute("DELETE FROM magic_assets WHERE owner=? AND digest=?", (owner, digest))
            discarded.append(_objects(db) / key)


def _bind(db, owner, key, version, files, folder, installed):
    incoming = {}
    for digest in set(files.values()):
        existing = db.execute("SELECT object_key FROM magic_assets WHERE owner=? AND digest=?",
                              (owner, digest)).fetchone()
        if not existing:
            incoming[digest] = (folder / digest).stat().st_size
        elif not (_objects(db) / existing[0]).is_file():
            # Safe to restore this immutable object even if another operation fails.
            os.replace(folder / digest, _objects(db) / existing[0])
    check_quota(db, owner, sum(incoming.values()))
    for digest, size in incoming.items():
        name = secrets.token_hex(16)
        path = _objects(db) / name
        db.execute("INSERT INTO magic_assets(owner,digest,object_key,bytes) VALUES(?,?,?,?)",
                   (owner, digest, name, size))
        os.replace(folder / digest, path)
        installed.append(path)
    db.executemany("INSERT INTO magic_version_assets VALUES(?,?,?,?,?)",
                   [(owner, key, version, role, digest) for role, digest in files.items()])


def _discard_draft(db, owner, work, discarded, retain):
    if not work["draft"]:
        return
    args = owner, work["id"], work["version"]
    # Never overwrite an AI task's source, or the revision a saved copy came from.
    if _has_tasks(db) and db.execute("SELECT 1 FROM magic_tasks WHERE owner=? AND work=? AND version=?",
                                     args).fetchone():
        return
    if db.execute("SELECT 1 FROM magic_works WHERE owner=? AND source_id=? AND source_version=?", args).fetchone():
        return
    db.execute("DELETE FROM magic_work_versions WHERE owner=? AND work=? AND version=?", args)
    _collect(db, owner, discarded, retain)


def _receipt(db, owner, request, digest):
    row = db.execute("SELECT digest,result FROM magic_work_requests WHERE owner=? AND request=?",
                     (owner, request)).fetchone()
    if row:
        require(row[0] == digest, "这次保存编号已用于其他内容，请重新保存。", 409)
        require(row[1] is not None, "原作品已被删除，不能恢复之前的操作。", 410)
        return json.loads(row[1])


def _current(db, owner, data):
    old = _work(db, owner, data.get("id"))
    require(type(data.get("revision")) is int and data["revision"] == old["revision"],
            "作品在另一处修改过了，请保留副本或重新打开。", 409)
    return old


def _adoptable(db, owner, task):
    import magic_tasks
    source, version, raw, meta = magic_tasks.output(db, owner, task)
    parent = _work(db, owner, source)
    _version(db, owner, source, version)
    return parent, version, raw, meta


def _prepare(db, owner, data, folder):
    """No writer lock during PNG validation, compositing, hashing or compression."""
    action = data["action"]
    if action == "adopt":
        parent, v, raw, meta = _adoptable(db, owner, _token(data.get("task")))
        picture = _decode(raw)
        doc = dict(width=picture.width, height=picture.height, background="#FFFFFF",
                   layers=[dict(name="美化图", kind="import", visible=True, locked=False,
                                opacity=1, image=PNG_URL + base64.b64encode(raw).decode("ascii"))])
        prepared = _prepare_document(doc, folder, meta, original=raw)
        prepared.update(source=parent["id"], source_version=v)
        return prepared
    meta = None
    if data.get("id"):
        old = _current(db, owner, data)
        if old["kind"] == "image":
            meta = json.loads(_version(db, owner, old["id"], old["version"])[1])
    return _prepare_document(data.get("document"), folder, meta)


def _save(db, account, data, now, prepared, folder, installed, discarded):
    owner, grade = account[0], account[3]
    action = data["action"]
    source = source_version = task = None
    draft = data.get("draft", False)
    require(type(draft) is bool, "请确认是否保存为草稿。")
    old = None
    if action == "adopt":
        task = _token(data.get("task"))
        parent, source_version, raw, meta = _adoptable(db, owner, task)
        source = parent["id"]
        require((source, source_version) == (prepared["source"], prepared["source_version"])
                and hashlib.sha256(raw).hexdigest() == prepared["files"]["image"]
                and _encode(meta).decode() == prepared["metadata"], "美化结果已更新，请重新查看。", 409)
        require(not db.execute("SELECT id FROM magic_works WHERE owner=? AND task=?", (owner, task)).fetchone(),
                "这张美化图已在作品馆中。", 409)
        title = _label(data, "title", 60) if data.get("title") else (parent["title"][:55] + " · 美化")
        kind, mode, draft = "image", parent["mode"], False
    else:
        title = _label(data, "title", 60)
        mode = choice(data, "mode", MODES)
        kind = "drawing"
        require(data.get("id") in (None, "") or isinstance(data["id"], str), "作品编号无效。")
        if data.get("id"):
            old = _current(db, owner, data)
            mode, kind = old["mode"], old["kind"]
    if old:
        key, version = old["id"], old["version"] + 1
        if old["draft"] and not prepared["eligible"]:
            # An interrupted session may finish on another device without
            # retransmitting historical pen paths. Only the identical visible
            # original can inherit verified draft evidence.
            prior = _version(db, owner, key, old["version"])
            prepared["eligible"] = bool(prior[4] and prior[3] == prepared["evidence"])
        db.execute("""UPDATE magic_works SET title=?,updated=?,draft=?,version=?,revision=revision+1
                      WHERE owner=? AND id=?""", (title, now, draft, version, owner, key))
        _discard_draft(db, owner, old, discarded, prepared["files"].values())
    else:
        key, version = secrets.token_hex(12), 1
        db.execute("""INSERT INTO magic_works(owner,id,title,mode,kind,draft,revision,version,
                      created,updated,source_id,source_version,task) VALUES(?,?,?,?,?,?,1,1,?,?,?,?,?)""",
                   (owner, key, title, mode, kind, draft, now, now, source, source_version, task))
    db.execute("""INSERT INTO magic_work_versions(owner,work,version,draft,grade,created,manifest,metadata,
                  evidence,eligible) VALUES(?,?,?,?,?,?,?,?,?,?)""",
               (owner, key, version, draft, grade, now, prepared["manifest"], prepared["metadata"],
                prepared["evidence"], prepared["eligible"] and kind == "drawing"))
    _bind(db, owner, key, version, prepared["files"], folder, installed)
    return _work(db, owner, key)


def _manage(db, account, data, now, discarded):
    owner, grade = account[0], account[3]
    old = _current(db, owner, data)
    key, action = old["id"], data["action"]
    if action == "copy":
        version = _positive(data.get("version", old["version"]))
        manifest, metadata, draft, fingerprint, _ = _version(db, owner, key, version)
        title = _label(data, "title", 60) if data.get("title") else old["title"][:55] + " · 副本"
        new = secrets.token_hex(12)
        db.execute("""INSERT INTO magic_works(owner,id,title,mode,kind,draft,revision,version,
                      created,updated,source_id,source_version) VALUES(?,?,?,?,?,?,1,1,?,?,?,?)""",
                   (owner, new, title, old["mode"], old["kind"], draft, now, now, key, version))
        db.execute("""INSERT INTO magic_work_versions(owner,work,version,draft,grade,created,manifest,metadata,
                      evidence,eligible) VALUES(?,?,1,?,?,?,?,?,?,0)""",
                   (owner, new, draft, grade, now, manifest, metadata, fingerprint))
        db.execute("""INSERT INTO magic_version_assets(owner,work,version,role,digest)
                      SELECT owner,?,1,role,digest FROM magic_version_assets
                      WHERE owner=? AND work=? AND version=?""", (new, owner, key, version))
        key = new
    elif action == "rename":
        db.execute("""UPDATE magic_works SET title=?,revision=revision+1,updated=? WHERE owner=? AND id=?""",
                   (_label(data, "title", 60), now, owner, key))
    elif action == "favorite":
        require(type(data.get("favorite")) is bool, "请确认是否收藏。")
        db.execute("UPDATE magic_works SET favorite=?,revision=revision+1 WHERE owner=? AND id=?",
                   (data["favorite"], owner, key))
    else:
        if _has_tasks(db):
            import magic_tasks
            magic_tasks.erase(db, owner, key)
        # Copies retain their immutable snapshots; no links point back to deleted content.
        db.execute("""UPDATE magic_works SET source_id=NULL,source_version=NULL,task=NULL,
                      revision=revision+1 WHERE owner=? AND source_id=?""", (owner, key))
        db.execute("UPDATE magic_work_requests SET result=NULL WHERE owner=? AND work=?", (owner, key))
        db.execute("DELETE FROM magic_works WHERE owner=? AND id=?", (owner, key))
        _collect(db, owner, discarded)
        return {"deleted": key}
    return {"work": _work(db, owner, key), "reward": {}}


def _commit(db, account, data, request, digest, prepared, folder, authorize, finish):
    owner, action = account[0], data["action"]
    installed, discarded = [], []
    try:
        with db:
            db.execute("BEGIN IMMEDIATE")
            previous = _receipt(db, owner, request, digest)
            if previous is not None:
                return previous
            if authorize:
                authorize(db, account, data)
            now = int(time.time())
            if prepared:
                work = _save(db, account, data, now, prepared, folder, installed, discarded)
                reward = finish(db, account, data, work) if finish and not work["draft"] else {}
                result = {"work": work, "reward": reward or {}}
            else:
                result = _manage(db, account, data, now, discarded)
            key = result["deleted"] if action == "delete" else result["work"]["id"]
            db.execute("INSERT INTO magic_work_requests(owner,request,digest,work,result) VALUES(?,?,?,?,?)",
                       (owner, request, digest, key, _encode(result).decode()))
    except BaseException:
        _remove(installed)
        raise
    _remove(discarded)
    return result


def write(db, account, data, *, authorize=None, finish=None):
    require(account and not account[2] and data.get("owner", account[0]) == account[0],
            "请用自己的学生账号打开作品馆。", 403)
    owner = account[0]
    action = choice(data, "action", ("save", "adopt", "copy", "rename", "favorite", "delete"))
    request = _token(data.get("request"))
    # Session leases are short-lived and change on reconnect. Ownership and
    # the request token already scope the receipt.
    payload = _encode({k: v for k, v in data.items() if k not in ("client", "generation")})
    require(len(payload) <= MAX_BODY, "画作太大，请先合并图层。", 413)
    digest = hashlib.sha256(payload).hexdigest()
    del payload
    previous = _receipt(db, owner, request, digest)
    if previous is not None:
        return previous
    if action not in ("save", "adopt"):
        return _commit(db, account, data, request, digest, None, None, authorize, finish)

    require(DECODERS.acquire(timeout=5), "正在保存其他画作，请稍后再试。", 503)
    try:
        # A concurrent save may have completed while this request waited.
        previous = _receipt(db, owner, request, digest)
        if previous is not None:
            return previous
        root = private_dir(db)
        check_free_space(db)
        with tempfile.TemporaryDirectory(prefix="upload-", dir=root) as name:
            folder = Path(name)
            prepared = _prepare(db, owner, data, folder)
            return _commit(db, account, data, request, digest, prepared, folder, authorize, finish)
    finally:
        DECODERS.release()
