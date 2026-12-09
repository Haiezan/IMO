"""Import a local schoolbook into a separate Chinese family preview database."""
import argparse
from contextlib import closing
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
import chinese_catalog as catalog
import chinese_sources as sources


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("database", type=Path)
    p.add_argument("schoolbook",type=Path)
    p.add_argument("--publish",action="store_true")
    p.add_argument("--refresh",action="store_true",help="按当前解析器更新草稿，已发布的旧题单保留原版本。")
    p.add_argument("--workbooks",action="store_true",help="同时导入家庭原创和分级读写教材。")
    args=p.parse_args()
    if args.database.resolve()==lan.DEFAULT_DATABASE.resolve():
        p.error("请选择独立预览库。")
    import hashlib
    with args.schoolbook.open("rb") as check:
        if hashlib.file_digest(check,"sha256").hexdigest()!=sources.G1:
            p.error("此预置命令适用于已核验的一年级上册。其他版本请从家长资料上传入口选择书名、年级与册别。")
    lan.initialize(args.database)
    with closing(lan.connect(args.database)) as db:
        actor=db.execute("SELECT owner FROM administrators LIMIT 1").fetchone()[0]
        with args.schoolbook.open("rb") as stream:
            key=sources.upload(db,args.database,actor,stream,args.schoolbook.stat().st_size,args.schoolbook.name,1,"上册","语文一年级上册 · 教育部审定 2016")
        if args.refresh or db.execute("SELECT status FROM chinese_sources WHERE id=?",(key,)).fetchone()[0]!="ready":
            sources.process(db,args.database,key)
        b=next(x for x in catalog.library(db,True) if x["id"]=="src-"+key[:20])
        if args.publish and b["live"]!=b["revision"]:
            with db: catalog.admin_action(db,actor,dict(action="publish",bookId=b["id"],revision=b["revision"],version=b["version"]))
        print(b["title"],len(b["units"]),sum(len(u["lessons"]) for u in b["units"]),sum(l["count"] for u in b["units"] for l in u["lessons"]))
        if args.workbooks:
            import json
            for filename in ("chinese_original.json","chinese_enrichment.json","chinese_reading_g1.json","chinese_reading_g4.json"):
                book=json.loads((catalog.SAMPLE.parent/filename).read_text("utf8"))
                prior=next((x for x in catalog.library(db,True) if x["id"]==book["id"]),{})
                with db:
                    stamp=catalog.admin_action(db,actor,dict(bookId=book["id"],action="import",version=prior.get("version",0),book=book,original=True))
                    if args.publish and prior.get("live")!=stamp["revision"]:
                        catalog.admin_action(db,actor,dict(action="publish",bookId=book["id"],**stamp))

if __name__=="__main__": main()
