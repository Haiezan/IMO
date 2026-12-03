"""Read-only comparison of shadow postings and legacy family wallet balances."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import growth_accounting


def check(path):
    with closing(sqlite3.connect(path.resolve(strict=True).as_uri()+"?mode=ro",uri=True)) as db:
        db.execute("BEGIN")
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='growth_postings'").fetchone():
            raise ValueError("此库尚未建立影子账本。")
        # Old backups predate configurable star rates. Adapt only this read-only connection.
        for table,field,value in (("family_ledger","stars","0"), ("homework_checkins","effective_stars","NULL")):
            if field not in {r[1] for r in db.execute(f"PRAGMA main.table_info({table})")}:
                db.execute(f"CREATE TEMP VIEW {table} AS SELECT *,{value} AS {field} FROM main.{table}")
        dirty, = db.execute("SELECT count(*) FROM growth_dirty").fetchone()
        differences = []
        accounts = 0
        for owner, in db.execute("SELECT id FROM users WHERE id NOT IN (SELECT owner FROM administrators)"):
            accounts += 1
            for grade in range(9):
                diff = growth_accounting.compare(db,owner,grade)
                if diff:
                    differences.append((grade,diff))
        return accounts,dirty,differences


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database",type=Path,required=True)
    try:
        accounts,dirty,differences = check(parser.parse_args().database)
    except (ValueError,OSError,sqlite3.Error) as error:
        parser.exit(2,str(error)+"\n")
    print(f"核对 {accounts} 个账号钱包及 {accounts*8} 组历史来源记录，待结算 {dirty} 项，差异 {len(differences)} 项。")
    for grade,diff in differences:
        print(f"{grade} 年级来源" if grade else "账号钱包",diff)
    sys.exit(bool(differences or dirty))
