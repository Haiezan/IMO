"""Back up a family database, apply the additive Chinese schema and check its integrity."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import chinese_study
import lan


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("database",type=Path)
    p.add_argument("--backup",type=Path,required=True,help="New SQLite backup file. Existing backups are preserved.")
    p.add_argument("--replay-deletions-from",type=Path,help="从较新的家庭库重放已删除的作品及附件。")
    a=p.parse_args()
    if not a.database.is_file() or a.backup.exists() or a.database.resolve()==a.backup.resolve():
        p.error("请选择已有家庭库和未使用的备份文件名。")
    with closing(lan.connect(a.database)) as db,closing(sqlite3.connect(a.backup)) as backup:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").fetchone():
            p.error("请选择家庭版数据库。")
        db.backup(backup)
        if backup.execute("PRAGMA integrity_check").fetchone()!=("ok",):raise RuntimeError("备份完整性校验失败")
        chinese_study.initialize(db)
        if a.replay_deletions_from:
            newer=a.replay_deletions_from.resolve()
            if not newer.is_file() or newer==a.database.resolve():p.error("请选择保留删除记录的较新家庭库。")
            with closing(sqlite3.connect(newer.as_uri()+"?mode=ro",uri=True)) as source,db:
                for owner,request,v,day in source.execute("SELECT owner,request,attachment_version,day FROM chinese_deletions"):
                    if not db.execute("SELECT 1 FROM users WHERE id=?",(owner,)).fetchone():continue
                    work=db.execute("SELECT id FROM chinese_works WHERE owner=? AND request=?",(owner,request)).fetchone()
                    if work:
                        if v:
                            db.execute("DELETE FROM chinese_assessments WHERE work=? AND version=? AND EXISTS(SELECT 1 FROM chinese_work_versions WHERE work=? AND version=? AND media IS NOT NULL)",(work[0],v,work[0],v))
                            db.execute("UPDATE chinese_work_versions SET mime=NULL,media=NULL WHERE work=? AND version=?",(work[0],v))
                        else: db.execute("DELETE FROM chinese_works WHERE id=?",(work[0],))
                    db.execute("INSERT OR IGNORE INTO chinese_deletions VALUES(?,?,?,?)",(owner,request,v,day))
                    db.execute("DELETE FROM chinese_ai_cache WHERE owner=?",(owner,))
        if db.execute("PRAGMA integrity_check").fetchone()!=("ok",) or db.execute("PRAGMA foreign_key_check").fetchone():
            raise RuntimeError("数据库完整性校验失败")
    print("语文表结构与备份已核验。教材私有文件目录须随库备份。")

if __name__=="__main__":main()
