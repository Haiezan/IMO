"""Snapshot the stopped family database with its referenced Magic Paintbrush media.

The rest of the household's private directories (including Chinese textbooks)
and server configuration still require their own backups. Keep snapshots private.
"""
import argparse
from contextlib import closing
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3

from tools.backup_family import backup as backup_database


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def _digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def _resources(snapshot):
    """Never trust filenames from the manifest. Use the checked DB as the index."""
    references = {}
    uri = snapshot.as_uri() + "?mode=ro&immutable=1"
    with closing(sqlite3.connect(uri, uri=True)) as db:
        _check(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "数据库完整性检查失败。")
        _check(not db.execute("PRAGMA foreign_key_check").fetchone(), "数据库外键检查失败。")
        tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "magic_tasks" in tables:
            # A discarded completed image has no result or object. A review
            # or a delivered image still carrying a result needs its file.
            invalid = db.execute("""SELECT 1 FROM magic_tasks WHERE
                (object_key IS NULL AND (bytes<>0 OR content_hash IS NOT NULL OR state='Pending'
                    OR (state='Completed' AND kind='beautify' AND result IS NOT NULL)))
                OR (object_key IS NOT NULL AND (kind<>'beautify' OR state NOT IN ('Pending','Completed')))
                LIMIT 1""").fetchone()
            _check(not invalid, "生成任务的图片记录不完整，请先核对待审核和已交付结果。")
        for table, directory, column, length in (
            ("magic_assets", "objects", "digest", 32),
            ("magic_tasks", "tasks", "content_hash", 48)
        ):
            if table not in tables:
                continue  # Before the first installation, only the family DB exists.
            for key, size, digest in db.execute(
                f"SELECT object_key,bytes,{column} FROM {table} WHERE object_key IS NOT NULL"
            ):
                _check(isinstance(key, str) and len(key) == length and re.fullmatch("[0-9a-f]+", key)
                       and type(size) is int and size > 0 and isinstance(digest, str)
                       and re.fullmatch("[0-9a-f]{64}", digest), "作品资源索引无效。")
                path = f"{directory}/{key}"
                _check(path not in references, "多个独立资源指向同一文件，请先核对资源引用。")
                references[path] = {"bytes": size, "sha256": digest}
        if "magic_work_versions" in tables:
            # Foreign keys alone cannot tell whether a required layer row is missing.
            for owner, work, version, manifest in db.execute(
                "SELECT owner,work,version,manifest FROM magic_work_versions"
            ):
                expected = {f"layer{i}" for i, _ in enumerate(json.loads(manifest)["layers"])}
                expected.update(("thumb", "image"))
                actual = {r[0] for r in db.execute(
                    "SELECT role FROM magic_version_assets WHERE owner=? AND work=? AND version=?",
                    (owner, work, version))}
                _check(actual == expected, "有版本缺少可编辑图层、预览或作品图。")
    return references


def _private_file(path, folder):
    _check(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(folder),
           "缺少文件或文件不在指定的备份范围内。")


def _inspect(directory, manifest):
    name = manifest["database"]
    _check(isinstance(name, str) and Path(name).name == name and name not in ("", ".", "..", "manifest.json")
           and not any(c in name for c in "/\\:"), "备份数据库名称无效。")
    database = directory / name
    _private_file(database, directory)
    _check(_digest(database) == manifest["sha256"], "备份数据库摘要不匹配。")
    _check(not any(Path(str(database) + suffix).exists() for suffix in ("-wal", "-journal")),
           "备份旁有额外的数据库写入日志，请在原始快照上核验。")
    files = _resources(database)
    _check(files == manifest["files"], "清单与数据库引用不一致。")
    root = directory / (name + ".magic")
    for key, item in files.items():
        path = root / key
        _private_file(path, directory)
        _check(path.stat().st_size == item["bytes"] and _digest(path) == item["sha256"],
               "作品或生成结果的文件摘要不匹配。")
    return dict(database=name, files=len(files), bytes=sum(v["bytes"] for v in files.values()))


def verify(directory):
    directory = Path(directory).resolve(strict=True)
    path = directory / "manifest.json"
    _private_file(path, directory)
    manifest = json.loads(path.read_text(encoding="utf-8"))
    _check(manifest.get("version") == 1, "暂不支持该清单版本。")
    return _inspect(directory, manifest)


def backup(source, directory, *, stopped=False):
    _check(stopped is True, "请先停止家庭写入、魔法任务进程和文件清理，再加 --stopped。")
    source = Path(source).resolve(strict=True)
    _check(source.is_file() and source.name != "manifest.json", "请选择家庭数据库文件。")
    directory = Path(directory).resolve()
    static = Path(__file__).resolve().parent / "dist" / "client"
    root = Path(str(source) + ".magic")
    _check(not directory.is_relative_to(static.resolve()) and not directory.is_relative_to(root.resolve()),
           "请将备份放在网站静态目录和作品目录之外。")
    directory.mkdir(mode=0o700)  # A new, private target only. Never overwrite or merge.
    target = directory / source.name
    assets = Path(str(target) + ".magic")
    # This lock additionally prevents another connection committing new work
    # or deleting existing references during the archive. Copy from a separate,
    # read-only connection so WAL entries are included in the database snapshot.
    with closing(sqlite3.connect(source.as_uri() + "?mode=rw", uri=True, timeout=1)) as lock:
        lock.execute("BEGIN IMMEDIATE")
        try:
            backup_database(source, target)
            files = _resources(target)
            for key in files:
                current, dest = root / key, assets / key
                _private_file(current, root.resolve())
                dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with current.open("rb") as src, dest.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
        finally:
            lock.rollback()
    manifest = dict(version=1, database=source.name, sha256=_digest(target), files=files)
    result = _inspect(directory, manifest)
    # Only a complete, verified snapshot receives a manifest. A failed attempt
    # leaves a private incomplete directory for the operator, never a valid backup.
    with (directory / "manifest.json").open("x", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, sort_keys=True, indent=2)
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description="离线备份家庭 SQLite 与神笔马良私有资源。其他私有目录另行备份。")
    commands = cli.add_subparsers(dest="action", required=True)
    save = commands.add_parser("backup")
    save.add_argument("database", type=Path)
    save.add_argument("directory", type=Path)
    save.add_argument("--stopped", action="store_true", required=True,
                      help="确认已停止站点写入、生成进程及文件清理。")
    check = commands.add_parser("verify")
    check.add_argument("directory", type=Path)
    args = cli.parse_args()
    try:
        report = (verify(args.directory) if args.action == "verify"
                  else backup(args.database, args.directory, stopped=args.stopped))
    except (OSError, ValueError, KeyError, sqlite3.Error, TypeError) as exc:
        cli.error(f"操作未完成。{exc}")
    print(f"核验通过。数据库 {report['database']}，私有文件 {report['files']} 个，共 {report['bytes']} 字节。")
