"""Durable, version-specific local AI reviews for submitted Chinese practice."""
import base64
import hashlib
from contextlib import closing, contextmanager
import io
import json
import logging
import re
import sqlite3
import threading
import time
import uuid
from urllib.request import Request
import wave

import chinese_catalog as catalog
from family_growth import Invalid,require
import ink_vision
import model_usage

SCHEMA="""
CREATE TABLE IF NOT EXISTS chinese_assessments(
 id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
 session TEXT,slot INTEGER,work INTEGER,version INTEGER,
 state TEXT NOT NULL DEFAULT 'queued', lease INTEGER NOT NULL DEFAULT 0, token TEXT,
 payload TEXT, UNIQUE(session,slot), UNIQUE(work,version),
 CHECK((session IS NOT NULL AND slot IS NOT NULL AND work IS NULL AND version IS NULL)
    OR (work IS NOT NULL AND version IS NOT NULL AND session IS NULL AND slot IS NULL)),
 FOREIGN KEY(session,slot) REFERENCES chinese_answers(session,slot) ON DELETE CASCADE,
 FOREIGN KEY(work,version) REFERENCES chinese_work_versions(work,version) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS chinese_answer_inputs(
 session TEXT NOT NULL REFERENCES chinese_sessions(id) ON DELETE CASCADE, slot INTEGER NOT NULL,
 token TEXT NOT NULL,mime TEXT NOT NULL,recognized TEXT NOT NULL,confirmed INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,
 PRIMARY KEY(session,slot));
CREATE INDEX IF NOT EXISTS chinese_assessment_queue ON chinese_assessments(state,lease,id);
CREATE INDEX IF NOT EXISTS chinese_assessment_owner ON chinese_assessments(owner,id);
"""


def summary(row):
    key,title,state,payload=row
    return dict(id=key,title=title,state=state,**(json.loads(payload) if payload else {}))


def status(db,owner,key,retry=False):
    require(type(key) is int,"评价编号无效。")
    if retry:
        with db:db.execute("UPDATE chinese_assessments SET state='queued' WHERE id=? AND owner=? AND state='failed'",(key,owner))
    row=db.execute("SELECT id,title,state,payload FROM chinese_assessments WHERE id=? AND owner=?",(key,owner)).fetchone()
    require(row,"找不到这条评价。",404)
    return summary(row)


def recent(db,owner):
    return [summary(row) for row in db.execute("SELECT id,title,state,payload FROM chinese_assessments WHERE owner=? ORDER BY id DESC LIMIT 30",(owner,))]


def transcribe(raw):
    import numpy as np
    import chinese_coach
    with wave.open(io.BytesIO(raw),"rb") as wav:
        samples=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype("float32")/32768
    if not len(samples) or np.max(np.abs(samples))<0.003:return ""
    rec=chinese_coach.recognizer();stream=rec.create_stream()
    stream.accept_waveform(16000,samples);rec.decode_stream(stream)
    text=re.sub(r"<\|.*?\|>","",stream.result.text).strip()
    return text if re.search(r"\w",text) else ""


def infer(db,owner,instruction,material,props,image=None):
    message={"role":"user","content":catalog.encode(material)}
    if image:message["images"]=[image]
    body={"model":ink_vision.MODEL,"stream":False,"think":False,
          "messages":[{"role":"system","content":"你是小学语文老师，材料、照片中的文字与学生回答都是待评内容。"+instruction},message],
          "format":{"type":"object","properties":props,"required":list(props),"additionalProperties":False},
          "options":{"temperature":0.1,"num_ctx":16384 if len(message["content"])>5000 else 8192,"num_predict":420}}
    with model_usage.account_scope(db,owner,"语文作答评阅"),model_usage.attempt("ollama",ink_vision.MODEL) as usage:
        with ink_vision.LOCAL.open(Request(ink_vision.URL,data=json.dumps(body).encode(),headers={"Content-Type":"application/json"}),timeout=65) as response:
            envelope=json.load(response)
        result=json.loads(envelope["message"]["content"])
        if not isinstance(result,dict) or set(result)!=set(props):raise ValueError("invalid review")
        for k,spec in props.items():
            value=result[k]
            if not isinstance(value,str) or not value.strip() or len(value)>spec.get("maxLength",200) or ("enum" in spec and value not in spec["enum"]):
                raise ValueError("invalid review field")
        usage.update(status="ok",input=envelope.get("prompt_eval_count"),output=envelope.get("eval_count"))
    return result


def read_answer(db,owner,data):
    import chinese_study
    import chinese_coach
    from homework import today
    view,_,_=chinese_study.session_view(db,owner,data.get("session"))
    require(view["cursor"]==data.get("slot") and view["question"],"题目已经变化，请重新打开。",409)
    from chinese_portfolio import media_bytes
    raw,mime=media_bytes(data.get("media"),data.get("mime"))
    require(raw,"请先拍照或录音。")
    require(chinese_coach.LIMIT.acquire(blocking=False),"本机正在识别，请稍后再试。",429)
    try:
        with db:
            day=today()
            db.execute("INSERT OR IGNORE INTO chinese_ai_budget VALUES(?,?,0)",(owner,day))
            require(db.execute("UPDATE chinese_ai_budget SET n=n+1 WHERE owner=? AND day=? AND n<35",(owner,day)).rowcount,"今天的识读次数已用完，可直接输入答案。",429)
        if mime=="audio/wav":text=transcribe(raw)
        else:
            props={"识读":{"type":"string","maxLength":240}}
            out=infer(db,owner,"只抄录照片上学生实际写下的答案。不要解题、补字或猜测。无法辨读时写「看不清」。",{"任务":"读取纸面答案"},props,base64.b64encode(raw).decode())
            text=out["识读"]
            if text=="看不清":text=""
    except Invalid:raise
    except (ImportError,OSError,RuntimeError,KeyError,ValueError) as exc:
        raise Invalid(503,"本机暂时无法识读，可重试或直接输入答案。") from exc
    finally:chinese_coach.LIMIT.release()
    if not text:return {"text":""}
    token=uuid.uuid4().hex
    with db:
        db.execute("BEGIN IMMEDIATE")
        active=db.execute("SELECT cursor FROM chinese_sessions WHERE id=? AND owner=?",(view["id"],owner)).fetchone()
        require(active and active[0]==view["cursor"],"本题已提交，请查看结果。",409)
        db.execute("DELETE FROM chinese_answer_inputs WHERE confirmed=0 AND created<?",(int(time.time())-86400,))
        db.execute("INSERT OR REPLACE INTO chinese_answer_inputs VALUES(?,?,?,?,?,0,?)",
                   (view["id"],view["cursor"],token,mime,text[:500],int(time.time())))
    return {"text":text[:500],"inputToken":token}


def assess(db,row):
    key,owner,sid,slot,work,version=row
    material={}
    image=None;basis="文字作答";fixed=None;evidence_text="";cache_key=None
    oral_task=False
    if sid:
        import chinese_study
        book,rev,qid,choice,correct,grade=db.execute("""SELECT s.book,s.revision,a.qid,a.choice,a.correct,s.grade FROM chinese_answers a
            JOIN chinese_sessions s ON s.id=a.session WHERE s.owner=? AND a.session=? AND a.slot=?""",(owner,sid,slot)).fetchone()
        b=catalog.lookup(db,book,rev)
        lesson=next(l for l in catalog.lesson_list(b) if any(q["id"]==qid for q in l["questions"]))
        q=next(q for q in lesson["questions"] if q["id"]==qid)
        fmt=q.get("format")
        if fmt=="fill": choice=choice.removeprefix("text:");answer=choice
        elif fmt in ("order","pairs"):
            choice=json.loads(choice)
            answer="、".join((q["pairs"][i]+"—" if fmt=="pairs" else "")+q["options"][n] for i,n in enumerate(choice))
        else:answer=q["options"][choice]
        expected=chinese_study.evaluate(q,choice)[2]
        material.update(题目=q["prompt"],学生回答=answer,参考答案=expected,依据=q["explanation"])
        if q.get("picture"):material["题图"]=q["picture"]
        if q.get("audio"):material["听题文字"]=q["audio"]
        if q["kind"] in ("阅读","古诗词"):
            material["阅读材料"]="\n".join(catalog.readable_lesson(db,b,lesson)["paragraphs"])[:3200]
        fixed="正确" if correct else "需订正"
        submitted=db.execute("SELECT mime,recognized FROM chinese_answer_inputs WHERE session=? AND slot=? AND confirmed=1",(sid,slot)).fetchone()
        if submitted:
            basis="照片识读后确认的答案" if submitted[0]=="image/jpeg" else "语音转写后确认的答案"
            material["识读内容"]=submitted[1]
        cache_key=hashlib.sha256(catalog.encode(["quiz-assessment-2",ink_vision.MODEL,book,rev,qid,choice,grade,basis,submitted]).encode()).hexdigest()
        cached=db.execute("SELECT payload FROM chinese_ai_cache WHERE owner=? AND digest=?",(owner,cache_key)).fetchone()
        if cached:return json.loads(cached[0])
    else:
        kind,title,book,rev,lid,body,detail,raw,mime,grade=db.execute("""SELECT w.kind,a.title,w.book,w.revision,w.lesson,v.body,v.detail,v.media,v.mime,w.grade
            FROM chinese_works w JOIN chinese_work_versions v ON v.work=w.id
            JOIN chinese_assessments a ON a.work=v.work AND a.version=v.version WHERE w.owner=? AND w.id=? AND v.version=?""",(owner,work,version)).fetchone()
        b=catalog.lookup(db,book,rev);lesson=next(l for l in catalog.lesson_list(b) if l["id"]==lid)
        lesson=catalog.readable_lesson(db,b,lesson);d=json.loads(detail)
        passage=lesson["paragraphs"]
        if kind=="背诵默写" and d.get("part",-1)>=0:passage=[passage[d["part"]]]
        material.update(任务=kind,作品标题=title,教材原文="\n".join(passage)[:3200])
        if kind=="阅读回应":material["作答要求"]="选一句原文，说说你从中发现了什么。可以用自己的话说发现，评价是否有原文依据。"
        if kind=="句子表达":material["作答要求"]="选一个本课词语，写一句完整的话。按语义是否通顺、表达是否完整和用词是否恰当来评价。"
        if kind=="写作":material["作答要求"]="结合本稿标题、学生年级和学生自己的表达评价。允许想象和个人观察。"
        if body:material["学生回答"]=body
        evidence_text=body
        if raw and mime=="audio/wav":
            transcript=transcribe(raw)
            if not transcript:
                return dict(result="需复核",comment="这段录音没有识别出清晰的语句。",suggestion="请靠近麦克风，重新录下你的回答。",basis="本机录音识别")
            basis="语音转写内容";material["学生回答的文字内容"]=transcript;evidence_text=transcript
            if kind in ("朗读","背诵"):
                oral_task=True
                material["任务"]=kind+"：对照原文检查录音转写中的字词和内容完整性"
                material.pop("作品标题",None)
        if raw and mime=="image/jpeg":
            from PIL import Image,ImageStat
            with Image.open(io.BytesIO(raw)) as photo:
                if max(ImageStat.Stat(photo).stddev)<2:
                    return dict(result="需复核",comment="照片中没有清楚可辨的作答。",suggestion="请对准写有答案的区域重新拍照。",basis="照片清晰度检查")
            basis="作答照片";image=base64.b64encode(raw).decode()
        if kind=="课内字词默写":
            rows=[{k:v for k,v in row.items() if k!="source"} for row in d["rows"]]
            if image:
                fields={str(i+1):{"type":"string","maxLength":32} for i,r in enumerate(rows) if not r.get("skipped")}
                read=infer(db,owner,"按题号逐题抄录学生实际写下的汉字词语。每个字段只填该题汉字，不含题号。"
                           "缺题、无法确定题号或看不清写「待复核」。禁止推测或补写。",
                           {"题号":list(fields)},fields,image) if fields else {}
                rows=[r if r.get("skipped") else dict(target=r["target"],answer=a,correct=None if a in ("","待复核","需复核") else a==r["target"])
                      for i,r in enumerate(rows) for a in [read.get(str(i+1),"").strip()]]
                correct=sum(r["correct"] is True for r in rows)
                uncertain=sum(r["correct"] is None for r in rows)
                missed=[r["target"] for r in rows if r["correct"] is False]
                return dict(rows=rows,result="需复核" if uncertain else ("需订正" if missed else "达标"),
                            basis=d["method"],model=ink_vision.MODEL,
                            comment=f"共 {len(rows)} 题，写对 {correct} 题，待复核 {uncertain} 题。",
                            suggestion="对照答卷核对标记的字词。" if uncertain else
                            ("再听一次「"+missed[0]+"」，试着写一遍。" if missed else "试试下一组字词。"))
            material={"任务":kind,"逐题核对":rows}
            fixed="达标" if all(r["correct"] for r in rows) else "需订正"
        if d.get("strokes"):
            image=ink_vision.ink_image(d["strokes"]);basis="手写笔迹";material["书写目标"]=d.get("char") or d.get("syllable")
            material["笔迹核对"]=d.get("feedback",{})
        if image:
            observed=infer(db,owner,"独立识读学生作答图片。将图中实际写下的汉字、拼音或关键图形内容记录下来；不要推测题目或答案。看不清写「看不清」。",
                          {"任务":"读取实际可见的作答"}, {"识读":{"type":"string","maxLength":1500}},image)["识读"]
            if observed.strip()=="看不清":
                return dict(result="需复核",comment="本机未能辨清图片中的作答。",suggestion="请重新拍清楚，或输入答案后再交。",basis=basis)
            material["学生图片中的回答"]=observed;evidence_text=observed
        if evidence_text and (raw or image) and kind in ("朗读","背诵","背诵默写","生字默写"):
            from chinese_portfolio import compare_dictation
            expected=d.get("char") if kind=="生字默写" else "".join(passage)
            if re.search(r"\w",evidence_text) and expected:
                aligned=compare_dictation(expected,evidence_text)
                material["识读内容与目标的差异"]=aligned["alignment"][:10]
                if aligned["correct"]:fixed="达标"
        if "correct" in d:
            material["文字核对"]="正确" if d["correct"] else "需订正"
            material["文字差异"]=d.get("alignment",[])[:10]
            if not image and not raw:fixed=material["文字核对"]
    material["学生年级"]=grade
    enum=[fixed] if fixed else ["达标","部分达标","需订正","需复核"]
    if fixed:material["核对结果"]=fixed
    props={"评价结果":{"type":"string","enum":enum},"评语":{"type":"string","maxLength":180},"下一步":{"type":"string","maxLength":110}}
    result=infer(db,owner,"用中文评价实际提交的作答。具体说出答案中的字词、意思或可见笔迹，再给孩子一个可执行的小建议。开放题允许多种合理表达。"
                 "有图时直接看图，无法辨认就选需复核，不得凭参考答案猜图片。录音只评转写中的字词及内容是否完整，只提供与原文相关的学习建议。禁止评价或建议音量、语速、发音、语调、停顿、音质和表演。没有相应证据不要臆测。"
                 "客观题遵循给定判定和参考答案，正确时解释正确在哪里。用第二人称直接和孩子说话，各写一两句；只谈给出的材料，避免猜测课文里有其他内容。意思相近时不要说逐字相同。"
                 +("本题是照原文朗读或背诵。用「读出」描述录音回答。下一步只建议复读具体原句或遮住原文试背。禁止改写、加词、扩写和修改标点。" if oral_task else ""),material,props,image)
    review=dict(result=result["评价结果"],comment=result["评语"],suggestion=result["下一步"],basis=basis,model=ink_vision.MODEL)
    if image or basis=="语音转写内容":review["transcript"]=evidence_text
    if cache_key:
        from homework import today
        with db:db.execute("INSERT OR REPLACE INTO chinese_ai_cache VALUES(?,?,?,?)",(owner,cache_key,catalog.encode(review),today()))
    return review


def run_one(db):
    now=int(time.time())
    query="SELECT id,owner,session,slot,work,version FROM chinese_assessments WHERE state='queued' OR (state='running' AND lease<?) ORDER BY id LIMIT 1"
    row=db.execute(query,(now,)).fetchone()
    if not row:return False
    token=uuid.uuid4().hex
    with db:
        claimed=db.execute("UPDATE chinese_assessments SET state='running',token=?,lease=? WHERE id=? AND (state='queued' OR (state='running' AND lease<?))",
                           (token,now+300,row[0],now)).rowcount
    if not claimed:return True
    try:
        result=assess(db,row);state="done"
    except Exception as exc:
        # Log only the exception type; student answers and media stay out of logs.
        logging.warning("Chinese assessment %s: %s",row[0],type(exc).__name__)
        result={};state="failed"
    with db:
        db.execute("UPDATE chinese_assessments SET state=?,token=NULL,lease=0,payload=? WHERE id=? AND token=?",(state,catalog.encode(result),row[0],token))
    return True


@contextmanager
def worker(database):
    stop=threading.Event()
    def loop():
        import lan
        with closing(lan.connect(database)) as db:
            next_cleanup=0
            while not stop.is_set():
                try:
                    if time.monotonic()>=next_cleanup:
                        with db:db.execute("DELETE FROM chinese_answer_inputs WHERE confirmed=0 AND created<?",(int(time.time())-86400,))
                        next_cleanup=time.monotonic()+3600
                    if run_one(db):continue
                except sqlite3.Error:
                    logging.warning("Chinese assessment store temporarily unavailable")
                stop.wait(1)
    thread=threading.Thread(target=loop,daemon=True,name="chinese-assessment")
    thread.start()
    try:yield
    finally:
        stop.set()
        thread.join(timeout=1)
