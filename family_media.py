"""Private attachments for family check-ins, independent of homework grading."""
import errno
from hashlib import file_digest
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile

import family_growth as family
import homework


MIB = 1024 * 1024
LIMITS = {"photo": 2 * MIB, "video": 50 * MIB}
METADATA_LIMIT = 4096


def normalize_photo(path):
    from PIL import Image, ImageOps

    try:
        with Image.open(path, formats=["JPEG"]) as source:
            if max(source.size) > 2400:
                raise ValueError
            image = ImageOps.exif_transpose(source).convert("RGB")
    except Image.DecompressionBombError as exc:
        raise ValueError from exc
    # Strip the original EXIF data, including GPS coordinates.
    image.save(path, "JPEG", quality=90)


def submit(db, account, stream, length, database):
    """Read one UTF-8 JSON line and one file. Validate before taking the write lock."""
    try:
        size = int(length or 0)
        family.require(size > 0, "请选择非空的照片或视频。")
        family.require(size <= max(LIMITS.values()) + METADATA_LIMIT, "视频最大为 50 MB。", 413)
        line = stream.readline(min(size, METADATA_LIMIT))
        family.require(line.endswith(b"\n"), "打卡信息不完整。")
        data = json.loads(line)
        family.require(isinstance(data, dict) and data.get("action") == "checkin", "打卡信息无效。")
        family.require(data.get("owner") == account[0], "请用自己的账号打卡。", 403)
        kind = family.choice(data, "kind", LIMITS)
        size -= len(line)
        family.require(size > 0, "附件为空，请重新选择。")
        family.require(size <= LIMITS[kind], "照片最大为 2 MB，视频最大为 50 MB。", 413)
        family.integer(data, "version", 0)
        family.task_row(db, account[0], family.integer(data, "task"))
        # Reserve room for the temporary upload, database and WAL.
        if shutil.disk_usage(Path(database).parent).free < 3 * size + 128 * MIB:
            return 507, {"error":"主机存储空间不足，请联系管理员或改用文字打卡。"}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "upload"
            fingerprint = homework.stage_video(stream, size, path)
            if kind == "photo":
                normalize_photo(path)
                mime = "image/jpeg"
                with path.open("rb") as photo:
                    fingerprint = file_digest(photo, "sha256").hexdigest()
            else:
                mime, _ = homework.prepare_video(path)
            return family.write(db, account, data, media=(mime, path, fingerprint))
    except family.Invalid as exc:
        return exc.status, {"error":str(exc)}
    except (FileNotFoundError, ImportError):
        return 503, {"error":"主机缺少图片或视频处理组件，请联系管理员或改用文字打卡。"}
    except sqlite3.OperationalError as exc:
        if exc.sqlite_errorcode != sqlite3.SQLITE_FULL:
            return family.busy_response(exc)
        return 507, {"error":"主机存储空间不足，请联系管理员。"}
    except (ValueError, OSError, SyntaxError, RecursionError, subprocess.SubprocessError) as exc:
        if getattr(exc, "errno", None) == errno.ENOSPC:
            return 507, {"error":"主机存储空间不足，请联系管理员。"}
        return 400, {"error":"无法读取附件，请重新选择照片或可播放的 MP4、MOV、WebM 视频。"}


def serve(handler, db, account, params):
    # Keep the access check and the blob read on one snapshot, even during resubmission.
    with db:
        db.execute("BEGIN")
        row = db.execute("""SELECT m.rowid,m.mime FROM family_media m
            JOIN family_checkins c ON c.task=m.task AND c.day=m.day
            JOIN family_tasks t ON t.id=m.task
            WHERE m.task=? AND m.day=? AND c.version=? AND (t.owner=? OR ?)""",
            (params.get("task"), params.get("day"), params.get("version"), account[0], account[2])).fetchone()
        if not row:
            return handler.reply(404, {"error":"附件不存在或打卡已更新，请刷新后重试。"})
        with db.blobopen("family_media", "data", row[0], readonly=True) as blob:
            interval = handler.begin_media(row[1], len(blob))
            if interval is None:
                return
            start, end = interval
            blob.seek(start)
            try:
                while blob.tell() <= end:
                    handler.wfile.write(blob.read(min(256 * 1024, end + 1 - blob.tell())))
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                handler.close_connection = True
