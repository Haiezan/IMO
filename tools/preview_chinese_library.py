"""Publish the local primary PDF readers and the primary recitation anthology to a preview DB."""
import argparse
from contextlib import closing
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import chinese_catalog as catalog
import chinese_recitation as recitation
import chinese_sources as sources
import lan


def schoolbooks(root):
    books={}
    for path in root.rglob("*.pdf"):
        if "语文" not in path.name or any(w in str(path) for w in ("教辅","全析","全解","教材解析")):continue
        rel=path.relative_to(root)
        grade=next((i for i,ch in enumerate("一二三四五六",1) if ch+"年级" in rel.parts),None)
        term=next((s for s in ("上册","下册") if s in rel.parts[0]),None)
        if not (grade and term): continue
        if (grade,term) in books: raise ValueError(f"{grade}{term}发现多本教材，请核对文件")
        books[grade,term]=path
    if len(books)!=12: raise ValueError("目录未匹配到小学六个年级各自的上下册")
    return sorted(books.items())


def publish(db,actor,b):
    row=db.execute("SELECT version,live,draft FROM chinese_books WHERE book=?",(b["id"],)).fetchone()
    if row and row[1]!=row[2]: raise ValueError("请先处理已有的家长草稿："+b["title"])
    stamp=catalog.admin_action(db,actor,dict(action="import",bookId=b["id"],book=b,version=row[0] if row else 0,original=True))
    if not row or row[1]!=stamp["revision"]: catalog.admin_action(db,actor,dict(action="publish",bookId=b["id"],**stamp))


def add_reader(db,database,actor,path,grade,term):
    import pymupdf
    title="语文"+("一二三四五六"[grade-1])+"年级"+term
    if "预览版" in path.name:title+=" · 2026秋预览版"
    with path.open("rb") as f:
        key=sources.upload(db,database,actor,f,path.stat().st_size,path.name,grade,term,title,status="indexing")
    bid="src-"+key[:20]
    existing=db.execute("SELECT live FROM chinese_books WHERE book=?",(bid,)).fetchone()
    if existing:return
    if key==sources.G1:
        sources.process(db,database,key)
        rev,v=db.execute("SELECT draft,version FROM chinese_books WHERE book=?",(bid,)).fetchone()
        with db:catalog.admin_action(db,actor,dict(action="publish",bookId=bid,revision=rev,version=v))
        return
    with pymupdf.open(path) as pdf:
        pages=[sources.pdf_text(p) for p in pdf]
    units=[]
    for n in range(1,len(pages)+1):
        if (n-1)%20==0:units.append(dict(id=f"part-{n}",title=f"原书第 {n}–{min(n+19,len(pages))} 页",lessons=[]))
        units[-1]["lessons"].append(dict(id=f"p{n}",title=f"原书第 {n} 页",pages=[n,n],paragraphs=[],cards=[],questions=[]))
    book=dict(id=bid,title=title,grade=grade,term=term,author="家庭教材资料",rights="家庭本地学习",source=key,layout="pages",units=units)
    with db:
        db.executemany("INSERT OR IGNORE INTO chinese_source_pages VALUES(?,?,?)",((key,i,p) for i,p in enumerate(pages,1)))
        publish(db,actor,book)
        db.execute("UPDATE chinese_sources SET status='ready',pages=?,done=?,error='' WHERE id=?",(len(pages),len(pages),key))
    print(title,len(pages),"页",flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database",type=Path);parser.add_argument("materials",type=Path)
    args=parser.parse_args()
    if args.database.resolve()==lan.DEFAULT_DATABASE.resolve() or not args.database.is_file():parser.error("请选择已有的独立家庭预览库。")
    files=schoolbooks(args.materials)
    with closing(lan.connect(args.database)) as db:
        actor=db.execute("SELECT owner FROM administrators LIMIT 1").fetchone()[0]
        with db:publish(db,actor,recitation.anthology())
        for (grade,term),path in files:add_reader(db,args.database,actor,path,grade,term)
