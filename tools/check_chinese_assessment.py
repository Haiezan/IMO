"""Real local vision, Mandarin and objective AI reviews in an isolated family preview."""
from contextlib import closing
from pathlib import Path
import io
import json
import secrets
import sys
import tempfile
import threading
import wave

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from PIL import Image,ImageDraw,ImageFont
import numpy as np
from playwright.sync_api import sync_playwright,expect
import chinese_assessment
import chinese_catalog as catalog
import host_speech
import lan
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler
from tools.preview_chinese_library import publish


def jpeg(text):
    im=Image.new("RGB",(830,120),"white")
    ImageDraw.Draw(im).text((12,16),text,font=ImageFont.truetype("C:/Windows/Fonts/simhei.ttf",42),fill="black")
    buf=io.BytesIO();im.save(buf,format="JPEG");return {"name":"作答.jpg","mimeType":"image/jpeg","buffer":buf.getvalue()}


def recording(text="小河边有一棵大树。"):
    voices=host_speech.installed_voices();voice=next(name for lang,name in voices if lang=="zh-CN")
    chunks={"chunks":[{"text":text,"voice":voice,"lang":"zh-CN","rate":0.85}]}
    original=host_speech.render_wav(host_speech.prepare(chunks,tokens=voices,require_voice=True))
    with wave.open(io.BytesIO(original)) as w:
        rate=w.getframerate();pcm=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2")
    xs=np.arange(round(len(pcm)*16000/rate))*rate/16000
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setparams((1,2,16000,0,"NONE",""));w.writeframes(np.interp(xs,np.arange(len(pcm)),pcm).astype("<i2").tobytes())
    return {"name":"朗读.wav","mimeType":"audio/wav","buffer":buf.getvalue()}


def main():
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"family.sqlite3";password=secrets.token_urlsafe(14)
        lan.provision_admin(path,password)
        book=json.loads(catalog.SAMPLE.read_text("utf8"));book["units"]=book["units"][:1]
        unit=book["units"][0];unit["lessons"]=unit["lessons"][:1];lesson=unit["lessons"][0]
        lesson.update(title="河边观察",paragraphs=["小河边有一棵大树。"],questions=[dict(id="opposite",kind="词语",skill="反义词",prompt="白天的反义词是什么？",options=["夜晚","蓝天"],correct=0,explanation="白天与夜晚的意思相反。")])
        with closing(lan.connect(path)) as db:
            lan.insert_student(db,"reader",password,1)
            with db:publish(db,db.execute("SELECT owner FROM administrators").fetchone()[0],book)
        with chinese_assessment.worker(path),lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}";server.hosts={host};server.database=path
            t=threading.Thread(target=server.serve_forever,daemon=True);t.start()
            try:
                with sync_playwright() as pw,closing(pw.chromium.launch(channel="chrome")) as browser:
                    p=browser.new_page();errors=[];p.on("pageerror",lambda e:errors.append(str(e)))
                    login(p,"http://"+host+"/login#chinese","reader",password)
                    button=lambda s:p.get_by_role("button",name=s,exact=True)
                    button("读课文").first.click();button("阅读回应").click()
                    p.get_by_label("选择作答照片").set_input_files(jpeg("我发现小河边有一棵大树。"))
                    expect(p.locator(".zh-studio img")).to_be_visible()
                    button("保存到作品集").click()
                    panel=p.locator(".zh-assessment").first
                    expect(panel).to_contain_text("评价依据：作答照片",timeout=90000)
                    assert "大树" in panel.inner_text().split("识别到的回答：")[-1] and "未提交" not in panel.inner_text()
                    print("Photo:",panel.inner_text(),flush=True)
                    button("返回课文").click();button("朗读").click()
                    p.locator("input[accept='audio/*']").set_input_files(recording())
                    expect(p.locator(".zh-studio audio")).to_be_visible()
                    button("保存到作品集").click()
                    expect(panel).to_contain_text("识别到的回答：",timeout=90000)
                    assert "大树" in panel.inner_text().split("识别到的回答：")[-1]
                    print("Voice:",panel.inner_text(),flush=True)
                    button("返回课文").click();button("练这一课").click()
                    p.get_by_text("拍照或语音作答",exact=True).click()
                    p.get_by_label("作答照片",exact=True).set_input_files(jpeg("蓝天"))
                    expect(p.locator('input[name="answer"]').nth(1)).to_be_checked(timeout=80000)
                    button("提交答案").click()
                    expect(panel).to_contain_text("需订正",timeout=90000)
                    expect(panel).to_contain_text("照片识读后确认的答案")
                    print("Objective:",panel.inner_text(),flush=True)
                    p.reload();button("查看语文报告").click()
                    p.get_by_text("最近作答的 AI 评价",exact=True).click()
                    p.locator("summary").filter(has_text="白天的反义词").click()
                    expect(panel).to_contain_text("需订正")
                    p.reload();button("读课文").first.click();button("练这一课").click()
                    p.get_by_text("拍照或语音作答",exact=True).click()
                    p.locator("input[accept='audio/*']").set_input_files(recording("夜晚。"))
                    expect(p.locator('input[name="answer"]').first).to_be_checked(timeout=80000)
                    button("提交答案").click();expect(panel).to_contain_text("语音转写后确认的答案",timeout=90000)
                    expect(panel).to_contain_text("正确");assert not errors,errors
            finally:server.shutdown();t.join()


if __name__=="__main__":main()
