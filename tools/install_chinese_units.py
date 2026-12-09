"""Validate and atomically install reviewed, private unit indexes for published source PDFs."""
import argparse
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import tempfile
from contextlib import closing

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import chinese_catalog as catalog
from chinese_sources import private_dir


def validate(db, path):
    index=json.loads(path.read_text("utf-8"))
    source=index["source"]
    if not re.fullmatch("[0-9a-f]{64}",source):
        raise ValueError("教材指纹无效")
    book="src-"+source[:20]
    actual=catalog.lookup(db,book,catalog.published(db,book))
    if actual.get("source")!=source or path.name!=book+".units.json":
        raise ValueError("文件与已发布教材不符")
    total=db.execute("SELECT pages FROM chinese_sources WHERE id=? AND extension='.pdf'",(source,)).fetchone()[0]
    pages=set()
    units=set()
    if not 1<=len(index["units"])<=24:
        raise ValueError("单元数量无效")
    for unit in index["units"]:
        catalog.identifier(unit["id"])
        if unit["id"] in units or not unit["lessons"]:
            raise ValueError("请核对单元编号和课文")
        units.add(unit["id"])
        catalog.string(unit["title"],80)
        for lesson in unit["lessons"]:
            catalog.string(lesson["title"],100)
            a,b=lesson["first"],lesson["last"]
            if type(a)!=int or type(b)!=int or not 1<=a<=b<=total or pages.intersection(range(a,b+1)):
                raise ValueError("课文页码越界或重叠")
            pages.update(range(a,b+1))
            if (not lesson["paragraphs"] and lesson.get("visualOnly") is not True) or any(not isinstance(s,str) or not s.strip() for s in lesson["paragraphs"]):
                raise ValueError("请核对课文文字")
            for key,pattern in [("chars",r"[一-鿿]"),("words",r"[一-鿿]{2,8}")]:
                values=lesson[key]
                if not isinstance(values,list) or len(values)!=len(set(values)) or any(not re.fullmatch(pattern,w) for w in values):
                    raise ValueError("请核对字词："+lesson["title"])
    return len(units)


def install(database, folder, check=False):
    files=sorted(folder.glob("src-*.units.json"))
    if not files:
        raise ValueError("没有找到私有单元索引")
    with closing(sqlite3.connect(database.resolve().as_uri()+"?mode=ro",uri=True)) as db:
        counts=[validate(db,p) for p in files]
    if not check:
        dest=private_dir(database)
        for path in files:
            with tempfile.NamedTemporaryFile(dir=dest,delete=False) as f:
                tmp=Path(f.name)
                try:
                    f.write(path.read_bytes())
                    f.flush()
                    os.fsync(f.fileno())
                except BaseException:
                    f.close()
                    tmp.unlink(missing_ok=True)
                    raise
            try:
                os.replace(tmp,dest/path.name)
            finally:
                tmp.unlink(missing_ok=True)
    return len(files),sum(counts)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("database",type=Path)
    cli.add_argument("folder",type=Path)
    cli.add_argument("--check",action="store_true")
    args=cli.parse_args()
    print("Books and units:",*install(args.database,args.folder,args.check))
