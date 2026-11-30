"""Create a consistent SQLite snapshot at a new path; never overwrite an existing backup."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3


def backup(source, destination):
    source = Path(source).resolve(strict=True)
    destination = Path(destination).resolve()
    # Reserve this exact filename before opening SQLite, including under concurrent invocations.
    with destination.open("xb"):
        pass
    try:
        with closing(sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)) as original, \
             closing(sqlite3.connect(destination)) as snapshot:
            original.backup(snapshot,pages=128)
            if snapshot.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise sqlite3.DatabaseError("备份文件未通过 SQLite 完整性检查。")
            if snapshot.execute("PRAGMA foreign_key_check").fetchone():
                raise sqlite3.DatabaseError("备份文件存在外键不一致。")
    except BaseException:
        destination.unlink(missing_ok=True)
        raise
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",type=Path,help="现有数据库路径")
    parser.add_argument("destination",type=Path,help="备份路径，必须是新文件")
    args = parser.parse_args()
    print(backup(args.source,args.destination))
