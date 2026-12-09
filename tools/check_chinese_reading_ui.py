"""Read poetry and prose in a temporary family, including optional real local AI calls."""
import argparse
from contextlib import closing
from pathlib import Path
import secrets
import re
import sys
import tempfile
from threading import Thread

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
from playwright.sync_api import sync_playwright, expect
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler
from tools.preview_chinese_library import add_reader, publish
from chinese_recitation import anthology
import chinese_catalog as catalog
import json


def check(p, base, password, ai):
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    login(p,base+"/login#chinese","reader",password)
    button=lambda name:p.get_by_role("button",name=name,exact=True)
    button("小学必背诗文").click()
    button("咏鹅").click()
    expect(p.locator("main")).to_contain_text("骆宾王")
    first=p.locator(".zh-passage p").first
    for theme in ("light","dark"):
        p.evaluate("(theme)=>document.documentElement.dataset.theme=theme",theme)
        text=first.locator("span").first
        before=text.evaluate("e=>getComputedStyle(e).color")
        background=p.locator(".zh-passage").evaluate("e=>getComputedStyle(e).backgroundColor")
        def luminance(rgb):
            values=[int(n)/255 for n in re.findall(r"\d+",rgb)[:3]]
            return sum(w*(c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4) for c,w in zip(values,[0.2126,0.7152,0.0722]))
        bright,dim=sorted([luminance(before),luminance(background)],reverse=True)
        assert (bright+0.05)/(dim+0.05)>=4.5,(theme,before,background)
        with p.expect_response(lambda r:"/api/chinese/narrate" in r.url) as response:
            first.get_by_role("button").click()
            expect(first).to_have_class("zh-speaking")
            assert first.evaluate("e=>getComputedStyle(e).outlineStyle")== "solid"
            assert text.evaluate("e=>getComputedStyle(e).textDecorationLine")=="underline"
            assert text.evaluate("e=>getComputedStyle(e).color")==before
            assert first.evaluate("e=>getComputedStyle(e).backgroundColor")=="rgba(0, 0, 0, 0)"
        assert response.value.ok and len(response.value.body())>1000
        expect(first).not_to_have_class("zh-speaking",timeout=20000)
    def explain(action,label):
        button(action).click()
        panel=p.locator("[data-guide]")
        expect(panel).to_contain_text(label,timeout=75000)
        quote=panel.inner_text().split("原文「",1)[1].split("」",1)[0]
        assert quote and quote in p.locator(".zh-passage").inner_text()
    if ai:explain("AI 释义","本机 AI 释义")
    button("返回必背目录").click()
    p.locator("summary").filter(has_text="文言文补充选读").click()
    button("司马光").click()
    expect(p.locator(".zh-passage")).to_contain_text("光持石击瓮破之")
    if ai:explain("AI 释义","本机 AI 释义")
    button("背诵").click()
    expect(p.locator(".zh-studio")).to_be_visible()
    button("返回课文").click()
    button("返回必背目录").click()
    button("返回书架").click()
    p.locator("[data-book]").select_option("yuwen-workshop-g1")
    button("读课文").first.click()
    if ai:explain("AI 背景知识","本机 AI 背景补充")
    button("返回书架").click()
    p.locator("[data-filter-grade]").select_option("3")
    p.locator("[data-book]").select_option(label="语文三年级下册 · 3年级下册")
    button("打开原书").click()
    image=p.locator("img.zh-page")
    expect(image).to_have_attribute("alt","教材原书第 1 页")
    p.wait_for_function("document.querySelector('img.zh-page')?.naturalWidth>0")
    button("下一页").click()
    expect(image).to_have_attribute("alt","教材原书第 2 页")
    expect(button("识别本页文字")).to_be_visible()
    expect(button("AI 背景知识")).to_have_count(0)
    p.locator("[data-source-page]").select_option("p1")
    expect(p.locator(".zh-passage")).to_contain_text("山")
    login(p,base+"/admin#chinese","admin",password)
    button("载入小学必背诗文").click()
    expect(p.get_by_label("教材 JSON")).to_have_value(re.compile("小学必背诗文"))
    imported=json.loads(p.get_by_label("教材 JSON").input_value())
    assert imported["title"]=="小学必背诗文" and len(imported["units"][-1]["lessons"])==4
    assert not errors,errors


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--live-ai",action="store_true");args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"family.sqlite3";password=secrets.token_urlsafe(16)
        lan.provision_admin(path,password)
        with closing(lan.connect(path)) as db:
            lan.insert_student(db,"reader",password,1)
            actor=db.execute("SELECT owner FROM administrators").fetchone()[0]
            with db:
                publish(db,actor,anthology())
                publish(db,actor,json.loads(catalog.SAMPLE.with_name("chinese_enrichment.json").read_text("utf8")))
            import pymupdf
            file=path.with_suffix(".pdf")
            with pymupdf.open() as pdf:
                pdf.new_page().insert_text((50,80),"远山",fontname="china-s");pdf.new_page();pdf.save(file)
            add_reader(db,path,actor,file,3,"下册")
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}";server.hosts={host};server.database=path
            thread=Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                with sync_playwright() as pw, closing(pw.chromium.launch(channel="chrome")) as browser:
                    check(browser.new_page(viewport={"width":810,"height":1080}),"http://"+host,password,args.live_ai)
                    print("Chinese reading passed; real AI:",args.live_ai)
            finally:server.shutdown();thread.join()
