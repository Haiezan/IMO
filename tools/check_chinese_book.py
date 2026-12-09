"""Exercise the supplied G1 first volume through independent family HTTP sessions using an isolated DB."""
import argparse
import base64
from contextlib import closing
import io
from pathlib import Path
import secrets
import statistics
import sys
import tempfile
import threading
import time
import wave

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import requests
import chinese_catalog as catalog
import chinese_sources as sources
import lan
from tools.check_navigation import QuietHandler


def check(path,pdf):
    password=secrets.token_urlsafe(20);lan.provision_admin(path,password)
    with closing(lan.connect(path)) as db:
        uid=lan.insert_student(db,"reader",password,1)
        lan.insert_student(db,"peer",password,1)
        actor=db.execute("SELECT owner FROM administrators").fetchone()[0]
        with pdf.open("rb") as file:
            key=sources.upload(db,path,actor,file,pdf.stat().st_size,pdf.name,1,"上册","家庭一年级上册")
        assert key==sources.G1,"本检查对应教育部审定 2016 年一年级上册"
        sources.process(db,path,key)
        b=catalog.library(db,True)[0]
        book=catalog.lookup(db,b["id"],b["revision"])
        ls=catalog.lesson_list(book);assert len(ls)==55
        assert len({ch for l in ls for ch in l["characters"].get("recognize",[])})==300
        assert len({ch for l in ls for ch in l["characters"].get("write",[])})==100
        assert db.execute("select count(*) from chinese_source_pages").fetchone()==(127,)
        with db:catalog.admin_action(db,actor,dict(action="publish",bookId=b["id"],version=b["version"],revision=b["revision"]))
    with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
        host=f"127.0.0.1:{server.server_port}";base="http://"+host;server.hosts={host};server.database=path
        t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
        def session(name,admin=False):
            s=requests.Session();s.trust_env=False;s.headers.update(Origin=base)
            r=s.post(base+("/api/admin/login" if admin else "/api/login"),json=dict(name=name,password=password));r.raise_for_status();return s
        def api(s,action,**d):
            r=s.post(base+"/api/chinese",json=dict(owner=uid,action=action,**d));r.raise_for_status();return r.json()
        try:
            a=session("reader");other_device=session("reader");peer=session("peer");parent=session("admin",True)
            scope=dict(book=b["id"],revision=b["revision"],lesson="p59")
            lesson=api(a,"lesson",**scope);assert "秋天" in lesson["title"] and lesson["characters"]["write"]
            page=base+"/api/chinese/page";params=dict(book=b["id"],page=59)
            assert a.get(page,params=params).content[:2]==b"\xff\xd8"
            anon=requests.Session();anon.trust_env=False;assert anon.get(page,params=params).status_code==401
            s=api(a,"start",**scope,lessons=["p59","p61"],kind="拼音",count=2,request="book-accept")
            qmap={q["id"]:q for l in ls for q in l["questions"]};q=qmap[s["question"]["id"]]
            form=dict(session=s["id"],slot=0,version=s["version"],choice=(q["correct"]+1)%len(q["options"]))
            draft=api(a,"draft",**form)["session"];s=api(other_device,"resume",session=s["id"]);assert s["draft"]==form["choice"]
            form["version"]=draft["version"];s=api(other_device,"answer",**form)["session"]
            q=qmap[s["question"]["id"]];answer=dict(session=s["id"],slot=1,version=s["version"],choice=q["correct"])
            api(a,"answer",**answer);api(other_device,"answer",**answer)
            wrong=api(a,"report")["mistakes"][0];s=api(a,"start",**scope,review=wrong["question"],request="remediate")
            api(a,"answer",session=s["id"],slot=0,version=s["version"],choice=qmap[s["question"]["id"]]["correct"])
            s=api(a,"start",**scope,lessons=["p59"],kind="词语",count=1,request="vocab")
            api(a,"answer",session=s["id"],version=s["version"],slot=0,choice=qmap[s["question"]["id"]]["correct"])
            ink=api(a,"workSave",**scope,kind="书写",title="写人字",stage="练习记录",request="brush",mode="临写",char="人",
                    strokes=[[[45,20],[33,53],[18,80]],[[45,31],[56,58],[81,82]]])
            assert ink["versions"][0]["detail"]["feedback"]
            buf=io.BytesIO()
            with wave.open(buf,"wb") as audio:audio.setparams((1,2,16000,0,"NONE",""));audio.writeframes(b"\x00\x00"*1600)
            voice=api(a,"workSave",**scope,kind="朗读",title="课文录音",stage="练习记录",request="read",level=1,
                      mime="audio/wav",media=base64.b64encode(buf.getvalue()).decode())
            attachment=base+"/api/chinese/attachment";params_media=dict(id=voice["id"],version=1)
            assert other_device.get(attachment,params=params_media).content[:4]==b"RIFF"
            assert peer.get(attachment,params=params_media).status_code==404
            api(a,"workDelete",id=voice["id"],version=1)
            assert a.get(attachment,params=params_media).status_code==404
            report=api(a,"report");assert (report["done"],report["correct"],report["points"])==(4,3,3) and not report["mistakes"]
            durations=[]
            for _ in range(12):
                t0=time.perf_counter();api(a,"home");durations.append(1000*(time.perf_counter()-t0))
            r=parent.post(base+"/api/admin/chinese",json=dict(action="configure",student=uid,book=b["id"],units=["u0"],goal="综合",count=6,minutes=8))
            assert r.status_code==200 and a.get(page,params=params).status_code==403
            print("PEP passed: 127 pages, 55 TOC entries, 300 / 100 distinct characters. Multi-device, media isolation, deletion, review and wallet passed.")
            print("Home P95 (12 local HTTP reads, ms)",round(statistics.quantiles(durations,n=20,method="inclusive")[-1]))
        finally:
            server.shutdown();t.join()

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("pdf",type=Path)
    with tempfile.TemporaryDirectory() as folder:check(Path(folder)/"book.sqlite3",parser.parse_args().pdf)
