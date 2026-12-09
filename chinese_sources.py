"""Private source files and resumable import jobs for the family Chinese library."""
from contextlib import closing
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import tempfile
import threading
import time
from zipfile import ZipFile
from xml.etree import ElementTree

import chinese_catalog as catalog
from family_growth import require, Invalid

SCHEMA = """
CREATE TABLE IF NOT EXISTS chinese_sources(
 id TEXT PRIMARY KEY, filename TEXT NOT NULL, extension TEXT NOT NULL, kind TEXT NOT NULL,
 actor TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL, pages INTEGER NOT NULL DEFAULT 0,
 done INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
 grade INTEGER NOT NULL, term TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chinese_source_pages(
 source TEXT NOT NULL REFERENCES chinese_sources(id), page INTEGER NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(source,page));
"""
G1 = "d07fff2a1096fae7f087f90858376bb4194f03768e72baaf672becdbca9f3487"
FORMATS = {".pdf",".txt",".md",".docx",".png",".jpg",".jpeg",".wav",".mp3",".m4a",".ogg"}
LOCK = threading.Lock()
RUNNING = set()


@lru_cache(1)
def characters():
    return json.loads(Path(__file__).with_name("chinese_characters.json").read_text("utf-8"))


def private_dir(database):
    return Path(str(database)+".chinese")


def upload(db, database, actor, stream, size, filename, grade, term, title, *, status="queued"):
    suffix = Path(filename).suffix.lower()
    require(suffix in FORMATS and 0 < size <= 180*1024**2, "格式或大小超出范围（最大 180 MB）。")
    require(type(grade) is int and 1 <= grade <= 6 and term in ("上册","下册"), "请选择教材年级和册别。")
    title = catalog.string(title,80)
    folder = private_dir(database)
    folder.mkdir(parents=True,exist_ok=True)
    digest = hashlib.sha256()
    with tempfile.NamedTemporaryFile(dir=folder,delete=False) as dest:
        path = Path(dest.name)
        try:
            remaining = size
            while remaining:
                part = stream.read(min(remaining,1024**2))
                require(part, "上传未完成。")
                dest.write(part)
                digest.update(part)
                remaining -= len(part)
        except BaseException:
            dest.close()
            path.unlink(missing_ok=True)
            raise
    key = digest.hexdigest()
    try:
        final = folder/key
        if not final.exists():
            os.replace(path,final)
        with db:
            db.execute("""INSERT OR IGNORE INTO chinese_sources(id,filename,extension,kind,actor,status,grade,term,title,created)
                 VALUES(?,?,?,'家庭本地学习',?,?,?,?,?,?)""",
                       (key,Path(filename).name[:180],suffix,actor,status,grade,term,title,int(time.time())))
    finally:
        path.unlink(missing_ok=True)
    return key


def text_pages(path, suffix):
    if suffix == ".docx":
        with ZipFile(path) as z:
            require(z.getinfo("word/document.xml").file_size < 16_000_000,"Word 正文过大。")
            root = ElementTree.fromstring(z.read("word/document.xml"))
            ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            content = "\n".join("".join(e.text or "" for e in p.iter(ns+"t")) for p in root.iter(ns+"p"))
    else:
        require(path.stat().st_size <= 12_000_000,"文本文件请按册分开导入。")
        content = path.read_text("utf-8-sig")
    blocks = re.split(r"\f|(?m:^#{1,3}\s+)",content)
    pages = [b[i:i+4000].strip() for b in blocks for i in range(0,len(b),4000) if b[i:i+4000].strip()]
    require(0<len(pages)<=500,"请检查正文及分节数量。")
    return pages


def pdf_text(page,main_text=False):
    # Group Chinese spans by their printed baseline. Custom-encoded Latin pinyin can be unreadable.
    rows = {}
    for block in page.get_text("dict",flags=0)["blocks"]:
        for line in block.get("lines",[]):
            for s in line["spans"]:
                if main_text and (not s["font"].startswith(("FZKT","FZKTR")) or abs(s["size"]-21)>0.5): continue
                t = s["text"].strip()
                if not re.search(r"[\u3400-\u9fff，。！？、：；《》“”]",t): continue
                y = round(s["origin"][1]/2)
                rows.setdefault(y,[]).append((s["origin"][0],t))
    lines=["".join(t for _,t in sorted(v)) for _,v in sorted(rows.items())]
    if main_text:
        lines=[s.replace(" ","") for s in lines if not re.fullmatch(r"[\u3400-\u9fff\s]{2,}",s) or "  " not in s]
        paragraphs=[]
        for line in lines:
            if paragraphs and paragraphs[-1][-1:] not in "。！？；，：”": paragraphs[-1]+=line
            else: paragraphs.append(line)
        lines=paragraphs
    return "\n".join(lines)[:10000]


def extract_page(db, key, page):
    cached=db.execute("SELECT body FROM chinese_source_pages WHERE source=? AND page=?",(key,page)).fetchone()
    require(cached,"原页不存在。",404)
    if cached[0]: return {"text":cached[0]}
    from chinese_coach import ocr, LIMIT
    require(LIMIT.acquire(blocking=False),"主机正在识别，请稍后再试。",429)
    try:
        import pymupdf
        database=db.execute("PRAGMA database_list").fetchone()[2]
        with pymupdf.open(private_dir(database)/key) as pdf:
            p=pdf[page-1]
            scale=1450/max(p.rect.width,p.rect.height)
            text=ocr(p.get_pixmap(matrix=pymupdf.Matrix(scale,scale),alpha=False).tobytes("png")).strip()[:10000]
        if text:
            with db: db.execute("UPDATE chinese_source_pages SET body=? WHERE source=? AND page=? AND body=''",(text,key,page))
        return {"text":text}
    except (ImportError,OSError,RuntimeError):
        require(False,"本机文字识别暂不可用，请阅读原页。",503)
    finally: LIMIT.release()


def sections(doc, total):
    if doc is None:
        return []
    # The 2016 PEP first-year volume prints page 2 on physical page 7.
    entries=[]
    for i in (3,4,5):
        lines=[x.strip() for x in doc[i].get_text().splitlines() if x.strip()]
        for title, number in zip(lines,lines[1:]):
            if number.isdigit() and (re.search(r"[\u3400-\u9fff]",title) or re.match(r"[a-zü]+ [a-zü]",title)):
                start=int(number)+5
                if 7<=start<=total and (not entries or start>entries[-1][1]) and title not in ("目录","识字","汉语拼音","课文"):
                    entries.append((title,start))
    return entries


def page_quiz(ch, qid, rotation):
    entry = characters()[ch]
    other = [v["pinyin"] for v in characters().values() if v["pinyin"]!=entry["pinyin"]]
    opts = [entry["pinyin"],*list(dict.fromkeys(other))[:2]]
    idx=rotation%3
    opts=opts[-idx:]+opts[:-idx] if idx else opts
    return dict(id=qid,kind="拼音",target=ch,skill=ch+" · "+entry["word"],prompt="“"+entry["word"]+"”的“"+ch+"”怎么读？",
                options=opts,correct=idx,explanation=ch+"在这个词中读 "+entry["pinyin"]+"。")


def appendix_characters(doc):
    # The printing places the two columns of the writing list on independent baselines.
    numbering={"识字":[11,12,14,16,18,72,73,75,77,79],"课文":[59,61,63,65,85,87,89,92,98,101,103,109,111,113],
               "汉语拼音":[25,27,29,31,33,35,37,39,45,47,49,51,54]}
    out={};section=None;last_lesson=None
    for page_no in (120,121,122,123):
        page=doc[page_no-1];rows={}
        for b in page.get_text("dict",flags=0)["blocks"]:
            for line in b.get("lines",[]):
                for span in line["spans"]:
                    if round(span["size"])!=18:continue
                    x,y=span["origin"]
                    col=int(x>page.rect.width*.47) if page_no==123 else 0
                    rows.setdefault((col,round(y)),[]).append((x,span["text"].strip()))
        for _,parts in sorted(rows.items()):
            text=" ".join(t for _,t in sorted(parts) if t)
            if text in numbering: section=text;continue
            if not section:continue
            garden={18:20,39:41,65:68,79:81,103:105,113:117,72:81}
            if not re.search(r"\d",text) and last_lesson in garden:
                glyphs=re.findall(r"[\u3400-\u9fff]",text)
                if glyphs:
                    kind="write" if page_no==123 else "recognize"
                    out.setdefault(garden[last_lesson],{}).setdefault(kind,[]).extend(glyphs)
            for num,glyphs in re.findall(r"(\d+)\s*([^\d]+)",text):
                index=int(num)-1
                if 0<=index<len(numbering[section]):
                    glyphs=re.findall(r"[\u3400-\u9fff]",glyphs)
                    key=last_lesson=numbering[section][index];kind="write" if page_no==123 else "recognize"
                    out.setdefault(key,{}).setdefault(kind,[]).extend(glyphs)
    return out


def build_book(db, row, entries, doc=None):
    key,name,suffix,grade,term,title,actor=row
    pages=dict(db.execute("SELECT page,body FROM chinese_source_pages WHERE source=? ORDER BY page",(key,)))
    total=len(pages)
    if not entries:
        stride=1 if total<=48 else (total+47)//48
        entries=[(("第 "+str(i)+" 页") if suffix==".pdf" else (pages[i].splitlines() or [title])[0][:65],i)
                 for i in range(1,total+1,stride)]
    units=[]
    roles=appendix_characters(doc) if key==G1 and doc else {}
    for j,(heading,first) in enumerate(entries):
        last=entries[j+1][1]-1 if j+1<len(entries) else total
        if key==G1:
            u=sum(first>=p+5 for p in (20,40,54,67,80,93,104,115))
        else:
            u=j//12
        if not units or units[-1]["id"]!="u"+str(u):
            units.append(dict(id="u"+str(u),title=("附录" if u==8 and key==G1 else "第 "+str(u+1)+" 单元"),lessons=[]))
        lines=[]
        for page_no in range(first,last+1):
            lines.extend(pages[page_no].splitlines())
        primary=lines
        if key==G1 and first in (59,61,63,65,72,85,87,89,92,98,101,103,109,111,113) and doc:
            body=[]
            for n in range(first,last+1):
                printed=pdf_text(doc[n-1],main_text=True)
                body.extend(s for s in printed.splitlines() if s.strip())
            if body: primary=body
        text="".join([heading,*lines])
        chars=[c for c in dict.fromkeys(text) if c in characters()][:6]
        cards=[dict(text=c,pinyin=characters()[c]["pinyin"],note=characters()[c]["word"]+" · "+characters()[c]["note"]) for c in chars]
        qs=[page_quiz(c,f"p{first}-c{ord(c)}",j+i) for i,c in enumerate(chars)]
        for i,c in enumerate(chars):
            info=characters()[c]
            others=[v for k,v in characters().items() if k!=c and v["word"]!=info["word"] and c not in v["word"]]
            other=others[(i+j)%len(others)]
            options=[info["word"],other["word"]]
            idx=(i+j)%2
            if idx: options.reverse()
            qs.append(dict(id=f"p{first}-w{ord(c)}",kind="词语",target=info["word"],skill=c+"的组词",prompt="哪个词语里有“"+c+"”？",
                           options=options,correct=idx,explanation=info["word"]+"用到了“"+c+"”。"))
        if chars:
            c=chars[0];info=characters()[c]
            other=next(k for k in characters() if k!=c and k not in info["word"] and characters()[k]["pinyin"]!=info["pinyin"])
            opts=[other,c];correct=1
            if j%2: opts.reverse();correct=0
            qs.append(dict(id=f"p{first}-read",kind="识字",target=c,skill="听音认字："+c,format="listen",
                           audio=info["word"]+"的"+c,prompt="听词语，选择最后念到的字。",options=opts,correct=correct,
                           explanation=info["word"]+"里的“"+c+"”读 "+info["pinyin"]+"。"))
        if key==G1 and re.fullmatch(r"[a-zü ]+",heading):
            syllables=heading.split()
            for i,sound in enumerate(syllables):
                initial=first in (29,31,33,35,37,39) or sound in ("y","w")
                if initial: opts=["声母","韵母"]
                else: opts=["韵母","声母"]
                idx=i%2
                if idx: opts.reverse()
                qs.append(dict(id=f"p{first}-py{i}",kind="拼音",skill="认识"+sound,prompt=sound+" 在拼音表中属于哪一类？",
                        options=opts,correct=idx,explanation="本课的 "+sound+" 是"+opts[idx]+"。"))
        units[-1]["lessons"].append(dict(id=f"p{first}",title=heading,paragraphs=[l[:1000] for l in primary[:64]] or ["请阅读原页。"],
                                         cards=cards,questions=qs,pages=[first,last],characters=roles.get(first,{})))
    return dict(id="src-"+key[:20],title=title,author="人民教育出版社" if key==G1 else "家庭导入",rights="家庭本地学习",
                grade=grade,term=term,source=key,units=units,**({"edition":"教育部审定 2016","publisher":"人民教育出版社"} if key==G1 else {}))


def process(db,database,key):
    row=db.execute("SELECT id,filename,extension,grade,term,title,actor FROM chinese_sources WHERE id=?",(key,)).fetchone()
    path=private_dir(database)/key
    suffix=row[2]
    doc=None
    try:
        if suffix==".pdf":
            import pymupdf
            doc=pymupdf.open(path)
            require(not doc.needs_pass and 0<len(doc)<=500,"PDF 需要密码或页数超出范围。")
            total=len(doc)
            def read(i):
                page=doc[i-1]
                body=pdf_text(page)
                if body or key==G1: return body
                from chinese_coach import ocr
                scale=min(2,1450/max(page.rect.width,page.rect.height))
                return ocr(page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),alpha=False).tobytes("png"))
        elif suffix in (".txt",".md",".docx"):
            pages=text_pages(path,suffix)
            total=len(pages)
            def read(i): return pages[i-1]
        else:
            if suffix in (".jpg",".jpeg",".png"):
                from PIL import Image
                with Image.open(path) as im:
                    require(im.format in ("PNG","JPEG") and im.width*im.height<=25000000,"图片格式或尺寸无效。")
                    im.verify()
            total=1
            def read(i):
                if suffix in (".jpg",".jpeg",".png"):
                    from chinese_coach import ocr
                    return ocr(path.read_bytes()) or row[5]
                return row[5]
        start=db.execute("SELECT done FROM chinese_sources WHERE id=?",(key,)).fetchone()[0]
        for i in range(start+1,total+1):
            body=read(i)
            with db:
                db.execute("INSERT OR REPLACE INTO chinese_source_pages VALUES(?,?,?)",(key,i,body))
                db.execute("UPDATE chinese_sources SET pages=?,done=?,lease=? WHERE id=?",(total,i,int(time.time())+300,key))
        b=build_book(db,row,sections(doc,total) if key==G1 else [],doc)
        with db:
            db.execute("BEGIN IMMEDIATE")
            prior=db.execute("SELECT version FROM chinese_books WHERE book=?",(b["id"],)).fetchone()
            catalog.admin_action(db,row[-1],dict(action="import",bookId=b["id"],book=b,version=prior[0] if prior else 0,original=False))
            db.execute("UPDATE chinese_sources SET status='ready',lease=0,error='' WHERE id=?",(key,))
    finally:
        if doc is not None: doc.close()


def launch(database):
    import lan
    key=str(Path(database).resolve())
    with LOCK:
        if key in RUNNING: return
        RUNNING.add(key)
    def worker():
        try:
            with closing(lan.connect(database)) as db:
                while True:
                    with db:
                        db.execute("BEGIN IMMEDIATE")
                        job=db.execute("""SELECT id FROM chinese_sources WHERE status='queued' OR
                              (status='running' AND lease<?) ORDER BY created LIMIT 1""",(int(time.time()),)).fetchone()
                        if not job: return
                        db.execute("UPDATE chinese_sources SET status='running',lease=? WHERE id=?",(int(time.time())+300,job[0]))
                    try: process(db,database,job[0])
                    except Exception as exc:
                        with db: db.execute("UPDATE chinese_sources SET status='failed',lease=0,error=? WHERE id=?",
                                            (str(exc)[:200],job[0]))
        finally:
            with LOCK: RUNNING.discard(key)
    threading.Thread(target=worker,name="chinese-import",daemon=True).start()


def serve(handler,db,account,params):
    try:
        require(account,"请先登录。",401)
        book=catalog.identifier(params.get("book",""))
        row=db.execute("SELECT live,draft FROM chinese_books WHERE book=?",(book,)).fetchone()
        require(row,"教材不可用。",404)
        rev=row[1] if account[2] and handler.admin_entry() else row[0]
        require(rev,"教材已撤回。",404)
        b=catalog.lookup(db,book,rev)
        key=b.get("source")
        item=db.execute("SELECT extension,pages FROM chinese_sources WHERE id=?",(key,)).fetchone()
        require(item,"此教材没有原页。",404)
        suffix,total=item
        page=int(params.get("page","1"))
        require(1<=page<=total,"页码无效。",404)
        if not account[2]:
            import chinese_learning
            lessons=chinese_learning.allowed(db,account[0],b)
            if chinese_learning.settings(db,account[0])["units"]:
                require(any(l.get("pages",[0,0])[0]<=page<=l.get("pages",[0,0])[1] for l in lessons),"当前原页超出学习范围。",403)
        path=private_dir(handler.server.database)/key
        if suffix==".pdf":
            import pymupdf
            cache=path.parent/(key+"-"+str(page)+".jpg")
            if not cache.exists():
                with pymupdf.open(path) as pdf:
                    p=pdf[page-1]; scale=min(2,1400/max(p.rect.width,p.rect.height))
                    raw=p.get_pixmap(matrix=pymupdf.Matrix(scale,scale),alpha=False).tobytes("jpeg",jpg_quality=82)
                tmp=cache.with_suffix("."+secrets.token_hex(8)+".tmp")
                tmp.write_bytes(raw);os.replace(tmp,cache)
            return handler.send(200,cache.read_bytes(),"image/jpeg")
        mime={".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".mp3":"audio/mpeg",
              ".wav":"audio/wav",".m4a":"audio/mp4",".ogg":"audio/ogg"}.get(suffix)
        if mime: return handler.send(200,path.read_bytes(),mime)
        body=db.execute("SELECT body FROM chinese_source_pages WHERE source=? AND page=?",(key,page)).fetchone()
        return handler.send(200,body[0].encode(),"text/plain; charset=utf-8")
    except Invalid as exc: return handler.reply(exc.status,{"error":str(exc)})
    except (OSError,ValueError): return handler.reply(404,{"error":"无法读取原页。"})
