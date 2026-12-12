"""Private ink, recordings and versioned student compositions."""
import base64
import binascii
import difflib
from functools import lru_cache
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import time
import time
import wave

import chinese_catalog as cat
import chinese_learning as learning
from family_growth import require
from homework import today
from ink_vision import exemplars
from ink_assessment import samples

SCHEMA="""
CREATE TABLE IF NOT EXISTS chinese_works(
 id INTEGER PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),request TEXT NOT NULL,digest TEXT NOT NULL,
 grade INTEGER NOT NULL,kind TEXT NOT NULL,book TEXT NOT NULL,revision TEXT NOT NULL,lesson TEXT NOT NULL,
 title TEXT NOT NULL,version INTEGER NOT NULL,day TEXT NOT NULL,review TEXT,UNIQUE(owner,request));
CREATE TABLE IF NOT EXISTS chinese_work_versions(
 work INTEGER REFERENCES chinese_works(id) ON DELETE CASCADE,version INTEGER,stage TEXT NOT NULL,body TEXT NOT NULL,
 detail TEXT NOT NULL,media BLOB,mime TEXT,day TEXT NOT NULL,PRIMARY KEY(work,version));
CREATE TABLE IF NOT EXISTS chinese_deletions(owner TEXT REFERENCES users(id),request TEXT,attachment_version INTEGER,day TEXT NOT NULL,PRIMARY KEY(owner,request,attachment_version));
CREATE TABLE IF NOT EXISTS chinese_work_requests(owner TEXT REFERENCES users(id),request TEXT,digest TEXT,work INTEGER REFERENCES chinese_works(id) ON DELETE CASCADE,version INTEGER,PRIMARY KEY(owner,request));
CREATE INDEX IF NOT EXISTS chinese_work_owner ON chinese_works(owner,id);
"""


def strokes_root():
    return Path(os.getenv("IMO_CHINESE_STROKES",Path(os.getenv("LOCALAPPDATA",Path.home()))/"IMO"/"hanzi-writer-data-2.0.1"))


@lru_cache(512)
def reference(char):
    require(isinstance(char,str) and re.fullmatch(r"[\u3400-\u9fff]",char),"请选择一个汉字。")
    path=strokes_root()/(char+".json")
    if path.is_file():
        data=json.loads(path.read_text("utf-8"))
        return [[[round(x*100/1024),round((900-y)*100/1024)] for x,y in line] for line in data["medians"]]
    return exemplars().get(char,[])


def ink_feedback(char,strokes):
    require(isinstance(strokes,list) and 1<=len(strokes)<=64,"请先在格内写字。")
    for line in strokes:
        require(isinstance(line,list) and 1<=len(line)<=256 and all(
            isinstance(p,list) and len(p)==2 and all(type(n) is int and 0<=n<=100 for n in p) for p in line),"笔迹坐标无效。")
    require(any(len(set(map(tuple,line)))>=2 for line in strokes),"笔迹太短，请重新书写。")
    ref=reference(char) if char else []
    pts=[p for line in strokes for p in line]
    w=max(p[0] for p in pts)-min(p[0] for p in pts)
    h=max(p[1] for p in pts)-min(p[1] for p in pts)
    layout="可以给四周留一点空白。" if max(w,h)>95 else "可以写大一些。" if max(w,h)<45 else "格内大小较适中。"
    note="此字需家长对照复核。"
    if ref:
        if len(ref)!=len(strokes):
            note=f"范字有 {len(ref)} 笔，记录到 {len(strokes)} 笔。请对照连笔和漏笔。"
        else:
            for i,(a,b) in enumerate(zip(strokes,ref),1):
                actual,expected=samples(a),samples(b)
                d=sum(math.dist(p,q) for p,q in zip(actual,expected))/len(actual)
                if d>20:
                    note=f"请重看第 {i} 笔的位置、方向和落笔顺序。"
                    break
            else: note="笔数和逐笔轨迹与范字接近，可请家长核对字形。"
    return {"笔顺与位置":note,"布局":layout}


def candidates(target,strokes,lesson):
    from chinese_sources import characters
    chars=list(dict.fromkeys([*characters(),*("".join(c["text"] for c in lesson["cards"])),target]))
    def normalized(lines):
        flat=[p for line in lines for p in line]
        xs,ys=zip(*flat);cx=(min(xs)+max(xs))/2;cy=(min(ys)+max(ys))/2
        scale=max(max(xs)-min(xs),max(ys)-min(ys),1)
        return [[((x-cx)/scale,(y-cy)/scale) for x,y in samples(line)] for line in lines]
    student=normalized(strokes);distances=[]
    for ch in chars:
        if not re.fullmatch(r"[\u3400-\u9fff]",ch): continue
        ref=reference(ch)
        if len(ref)!=len(strokes): continue
        expected=normalized(ref)
        distance=sum(math.dist(a,b) for s,r in zip(student,expected) for a,b in zip(s,r))/(17*len(ref))
        distances.append((round(distance,3),ch))
    return [ch for score,ch in sorted(distances)[:3] if score<0.35]


def media_bytes(encoded,mime):
    if not encoded: return None,None
    require(isinstance(encoded,str) and len(encoded)<2_850_000,"附件过大，请缩短录音或压缩照片。")
    try:
        raw=base64.b64decode(encoded,validate=True)
        if mime=="audio/wav":
            with wave.open(io.BytesIO(raw),"rb") as wav:
                n=wav.getnframes()
                require(wav.getnchannels()==1 and wav.getsampwidth()==2 and wav.getframerate()==16000
                        and 800<=n<=960000 and len(wav.readframes(n))==2*n,"录音须为不超过 60 秒的单声道音频。")
            return raw,mime
        require(mime=="image/jpeg","不支持这种附件格式。")
        from PIL import Image,ImageOps
        with Image.open(io.BytesIO(raw),formats=["JPEG"]) as im:
            require(im.width*im.height<=8000000,"照片分辨率过高。")
            im=ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((1600,1600))
            buf=io.BytesIO();im.save(buf,format="JPEG",quality=82)
            return buf.getvalue(),mime
    except (binascii.Error,OSError,EOFError,wave.Error,ValueError) as exc:
        raise ValueError("音频或照片格式无效。") from exc


def scope(db,uid,d):
    key=cat.identifier(d.get("book"))
    rev=cat.published(db,key)
    if d.get("id"):
        prior=stored(db,uid,d["id"])
        require((prior[3],prior[5])==(key,d.get("lesson")),"作品教材不一致。",409)
        rev=prior[4]
    else:
        require(d.get("revision",rev)==rev,"教材已更新，请重新打开课文。",409)
    b=cat.lookup(db,key,rev)
    lessons=learning.allowed(db,uid,b)
    lesson=next((l for l in lessons if l["id"]==d.get("lesson")),None)
    require(lesson,"该课文不在可用范围。",403)
    return key,rev,cat.readable_lesson(db,b,lesson)


def works(db,uid):
    records=[]
    for i,k,t,v,d,s,r,b,raw in db.execute("""
        SELECT w.id,w.kind,w.title,w.version,w.day,v.stage,w.review,w.book,
               CASE WHEN w.kind='课内字词默写' THEN v.detail END FROM chinese_works w
        JOIN chinese_work_versions v ON v.work=w.id AND v.version=w.version WHERE w.owner=? ORDER BY w.id DESC""",(uid,)):
        record=dict(id=i,kind=k,title=t,version=v,day=d,stage=s,review=r,book=b)
        if raw:
            detail=json.loads(raw)
            record.update(method=detail.get("method","键盘输入"),total=len(detail["rows"]))
        records.append(record)
    return records


def stored(db,uid,work):
    require(type(work) is int,"作品编号无效。")
    row=db.execute("SELECT kind,title,version,book,revision,lesson,review FROM chinese_works WHERE id=? AND owner=?",(work,uid)).fetchone()
    require(row,"找不到这份作品。",404)
    return row


def read_work(db,uid,work):
    kind,title,version,key,rev,lesson,review=stored(db,uid,work)
    versions=[dict(version=v,stage=s,body=b,detail=json.loads(extra),mime=m,day=d) for v,s,b,extra,m,d
              in db.execute("SELECT version,stage,body,detail,mime,day FROM chinese_work_versions WHERE work=? ORDER BY version",(work,))]
    import chinese_assessment
    reviews={r[0]:chinese_assessment.summary(r[1:]) for r in db.execute("SELECT version,id,title,state,payload FROM chinese_assessments WHERE work=? AND owner=?",(work,uid))}
    for v in versions:
        if v["version"] in reviews:v["assessment"]=reviews[v["version"]]
    return dict(id=work,kind=kind,title=title,version=version,book=key,revision=rev,lesson=lesson,review=review,versions=versions)


def erase(db,uid,data,attachment=False):
    work=data.get("id")
    row=stored(db,uid,work)
    require(row[2]==data.get("version"),"作品已在其他设备更新，请重新打开。",409)
    request=db.execute("SELECT request FROM chinese_works WHERE id=?",(work,)).fetchone()[0]
    v=data.get("attachmentVersion") if attachment else 0
    if attachment:
        require(type(v) is int and 1<=v<=row[2],"附件版本无效。")
        db.execute("DELETE FROM chinese_assessments WHERE work=? AND version=? AND EXISTS(SELECT 1 FROM chinese_work_versions WHERE work=? AND version=? AND media IS NOT NULL)",(work,v,work,v))
        db.execute("UPDATE chinese_work_versions SET media=NULL,mime=NULL WHERE work=? AND version=?",(work,v))
    else: db.execute("DELETE FROM chinese_works WHERE id=? AND owner=?",(work,uid))
    db.execute("INSERT OR IGNORE INTO chinese_deletions VALUES(?,?,?,?)",(uid,request,v,today()))
    db.execute("DELETE FROM chinese_ai_cache WHERE owner=?",(uid,))
    return {"deleted":True}


def dictation_characters(lesson):
    from chinese_sources import characters
    table=lesson.get("characters",{})
    cards=[c["text"] for c in lesson["cards"]]
    targets=table.get("write") or table.get("recognize") or [s for s in cards if re.fullmatch(r"[\u3400-\u9fff]",s)]
    words=[s for s in cards if 1<len(s)<=6]
    phrases=re.findall(r"[\u3400-\u9fff]+","，".join(lesson["paragraphs"]))
    from_page=not targets and bool(lesson.get("pages"))
    if from_page: targets="".join(phrases)
    cues=[]
    for char in dict.fromkeys(targets):
        word=next((s for s in [characters().get(char,{}).get("word",""),*words] if char in s),None)
        if not word:
            phrase=next((p for p in phrases if len(p)>1 and char in p),"")
            pos=phrase.find(char)
            word=(phrase if len(phrase)<=12 else phrase[max(0,pos-3):pos+4]) or char
        cue=f"请写「{word}」的第 {word.index(char)+1} 个字。" if len(word)>1 else f"请写本课生字：{char}。"
        cues.append(dict(char=char,cue=cue,fromPage=from_page))
    return cues


def compare_dictation(expected,text):
    clean=lambda s:re.sub(r"[\W_]+","",s)
    source,answer=clean(expected),clean(text)
    require(source and answer,"请先写下默写内容。")
    edits=difflib.SequenceMatcher(None,source,answer,autojunk=False).get_opcodes()
    return {"correct":source==answer,"alignment":[{"type":op,"原文":source[i:j],"输入":answer[k:m],
            "位置":i+1} for op,i,j,k,m in edits if op!="equal"]}


def save(db,account,d):
    uid,grade=account[0],account[3]
    kind=d.get("kind")
    multi="dictationLessons" in d
    if multi:
        require(kind=="课内字词默写" and d.get("mode")=="整词" and d.get("method") is not None,
                "请选择听写内容和作答方式。")
    key,rev,l=scope(db,uid,d)
    require(kind in ("书写","拼音手写","朗读","背诵","写作","句子表达","阅读回应","生字默写","背诵默写","课内字词默写"),"作品类型无效。")
    title=cat.string(d.get("title"),100)
    text=d.get("body","")
    require(isinstance(text,str) and len(text)<=8000,"请将文字控制在 8000 字内。")
    stage=d.get("stage","初稿")
    require(stage in ("初稿","修改稿","定稿","练习记录"),"请选择保存阶段。")
    request=cat.identifier(d.get("request"))
    digest=hashlib.sha256(cat.encode(d).encode()).hexdigest()
    repeated=db.execute("SELECT digest,work FROM chinese_work_requests WHERE owner=? AND request=?",(uid,request)).fetchone()
    if repeated:
        require(repeated[0]==digest,"本次保存请求的内容已变化。",409)
        return read_work(db,uid,repeated[1])
    old=db.execute("SELECT id,digest FROM chinese_works WHERE owner=? AND request=?",(uid,request)).fetchone()
    if old and not d.get("id"):
        require(old[1]==digest,"请求内容已变更。",409)
        return read_work(db,uid,old[0])
    detail={}
    raw,mime=media_bytes(d.get("media"),d.get("mime"))
    if kind=="课内字词默写":
        import chinese_units
        require(not d.get("id"),"请新开一轮字词默写。")
        expected=d.get("targets")
        retry=d.get("mode")=="字词复习"
        if retry:
            import chinese_review
            require(d.get("method") is not None,"请选择复习方式。")
            words=chinese_review.review_pool(db,uid,key,l["id"],expected)
            unit,label="生字词本","复习"
        else:
            unit,lessons=chinese_units.selected(db,uid,d)
            require(l["id"]==lessons[0]["anchor"],"默写课文与教材不一致。",409)
            words=chinese_units.whole_words(lessons,with_source=True) if multi else chinese_units.targets(lessons,d.get("mode"),d.get("sourceChars"))
            label=lessons[0]["title"] if d.get("first") else ""
        if d.get("method") is None:
            start=d.get("offset")
            require(type(start) is int and 0<=start<len(words) and start%8==0,"默写组次无效。")
            require(expected==[w["text"] for w in words[start:start+8]],"教材字词已更新，请重开本组。",409)
        else:
            allowed={w["text"] for w in words}
            limit=20 if retry or d["mode"]=="整词" else 8
            if d["mode"]=="整词" and d["method"]=="键盘输入":
                limit=50
            require(isinstance(expected,list) and 1<=len(expected)<=limit and
                    all(isinstance(w,str) and w in allowed for w in expected) and
                    len(set(expected))==len(expected),f"请选择本课或单元的 1 至 {limit} 个不同字词。")
        method=d.get("method","键盘输入")
        require(method in ("键盘输入","田字格手写","纸笔拍照"),"请选择作答方式。")
        skipped=d.get("skipped",[])
        require(isinstance(skipped,list) and len(skipped)<=len(expected) and
                all(type(i) is int and 0<=i<len(expected) for i in skipped),"跳过的题号无效。")
        if method=="键盘输入":
            answers=d.get("answers")
            require(not raw and isinstance(answers,list) and len(answers)==len(expected) and
                    all(isinstance(a,str) and len(a)<=32 and (i in skipped or a.strip()) for i,a in enumerate(answers)),"请完成本组每一道默写。")
            rows=[dict(target=w,answer=a.strip(),correct=a.strip()==w) for w,a in zip(expected,answers)]
            text="、".join(answers)
        else:
            require((raw and mime=="image/jpeg") or (not raw and len(set(skipped))==len(expected)),"请提交手写答卷或默写照片。")
            rows=[dict(target=w,answer="",correct=None) for w in expected]
            text=""
        for i in skipped:
            rows[i].update(answer="",correct=False,skipped=True)
        hinted=d.get("hinted",[])
        require(isinstance(hinted,list) and len(hinted)<=len(expected) and
                all(type(i) is int and 0<=i<len(expected) for i in hinted),"提示题号无效。")
        for i in hinted:
            rows[i]["hinted"]=True
        if retry or multi:
            sources={w["text"]:w["source"] for w in words}
            for row in rows:
                row["source"]=sources[row["target"]]
        from_lesson=retry or d.get("lessonOnly") is True
        detail=dict(rows=rows,unit=None if from_lesson else d.get("unit"),first=None if from_lesson else d.get("first"),
                    mode=d["mode"],method=method,offset=d.get("offset",0))
        title=" · ".join(filter(None,(unit,label,"字词默写")))[:100]
    elif kind=="生字默写":
        char=d.get("char")
        require(any(item["char"]==char for item in dictation_characters(l)),"请选择本课的生字。")
        require(not raw,"生字默写支持文字和手写格。")
        strokes=d.get("strokes",[])
        detail={"char":char}
        if strokes:
            detail.update(strokes=strokes,feedback=ink_feedback(char,strokes))
        if text.strip():
            detail.update(compare_dictation(char,text))
        require(strokes or text.strip(),"请先写字或输入答案。")
    elif kind=="背诵默写":
        part=d.get("part",-1)
        require(type(part) is int and -1<=part<len(l["paragraphs"]) and (not raw or mime=="image/jpeg"),"默写范围无效。")
        expected="".join(l["paragraphs"]) if part==-1 else l["paragraphs"][part]
        require(len(expected)<=8000,"篇幅较长，请选择一段默写。")
        require(text.strip() or raw,"请填写文字或选择默写照片。")
        detail={"part":part}
        if text.strip():detail.update(compare_dictation(expected,text))
    elif kind=="书写":
        char=d.get("char")
        require(d.get("mode") in ("描红","临写","默写"),"书写模式无效。")
        detail=dict(char=char,strokes=d.get("strokes"),mode=d["mode"],feedback=ink_feedback(char,d.get("strokes")))
        if d["mode"]=="默写":
            names=candidates(char,d["strokes"],l)
            detail["feedback"]["候选字"]="供对照："+ "、".join(names) if names else "未找到足够接近的候选字，请家长核对。"
    elif kind=="拼音手写":
        sample=cat.string(d.get("syllable"),28)
        require(re.fullmatch(r"[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňḿ ]+",sample),"请使用本课的拼音。")
        ink_feedback(None,d.get("strokes"))
        detail=dict(syllable=sample,strokes=d["strokes"],feedback={"书写记录":"请家长对照字母形状、顺序和声调核对。"})
    else:
        require(text.strip() or raw,"请先完成文字或录音、照片。")
    if kind in ("朗读","背诵"):
        level=d.get("level",0)
        require(type(level) is int and 0<=level<=4,"提示等级无效。")
        detail["level"]=level
        require(raw is None or mime=="audio/wav","请使用录音。")
        if text.strip():
            normal=lambda s: re.sub(r"[\W_]+","",s)
            src=normal("".join(l["paragraphs"]))
            heard=normal(text)
            delta=difflib.SequenceMatcher(None,src,heard,autojunk=False)
            detail["alignment"]=[{"type":op,"原文":src[i:j],"输入":heard[k:m]} for op,i,j,k,m in delta.get_opcodes() if op!="equal"][:30]
    if d.get("game"):
        import game_time
        game=d["game"]
        require(learning.GAMES.get(game)==kind and kind in ("书写","写作"),"作品与挑战不符。")
        game_time.allow_next(db,uid)
        game_time.pulse(db,uid,"zh-studio-"+game,stop=True,source=(grade,"chinese"))
        detail["game"]=game
    if kind=="写作": require(stage!="练习记录","请选择作文稿次。")
    if raw:
        used=db.execute("""SELECT coalesce(sum(length(media)),0) FROM chinese_work_versions v
              JOIN chinese_works w ON w.id=v.work WHERE w.owner=?""",(uid,)).fetchone()[0]
        require(used+len(raw)<=100*1024**2,"个人附件空间已满，请先删除不需要的作品。")
    day=today()
    if d.get("id"):
        work=d["id"]
        prior=stored(db,uid,work)
        require((kind,key,rev,l["id"])==(prior[0],*prior[3:6]),"作品来源已变更。",409)
        require(d.get("version")==prior[2],"作品已在其他设备更新，请重新打开。",409)
        if kind in ("背诵默写","生字默写"):
            key_field="part" if kind=="背诵默写" else "char"
            old=json.loads(db.execute("SELECT detail FROM chinese_work_versions WHERE work=? AND version=?",(work,prior[2])).fetchone()[0])
            require(detail[key_field]==old[key_field],"请为新的默写内容另开一份记录。",409)
        version=prior[2]+1
        db.execute("UPDATE chinese_works SET version=?,day=?,title=?,review=NULL WHERE id=?",(version,day,title,work))
    else:
        version=1
        work=db.execute("""INSERT INTO chinese_works(owner,request,digest,grade,kind,book,revision,lesson,title,version,day)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)""",(uid,request,digest,grade,kind,key,rev,l["id"],title,version,day)).lastrowid
    db.execute("INSERT INTO chinese_work_versions VALUES(?,?,?,?,?,?,?,?)",(work,version,stage,text,cat.encode(detail),raw,mime,day))
    db.execute("INSERT INTO chinese_assessments(owner,title,work,version) VALUES(?,?,?,?)",(uid,title,work,version))
    db.execute("INSERT INTO chinese_work_requests VALUES(?,?,?,?,?)",(uid,request,digest,work,version))
    db.execute("INSERT OR IGNORE INTO chinese_clock VALUES(?,?,?)",(uid,day,int(time.time()//60)))
    return read_work(db,uid,work)
