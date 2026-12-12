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
from tools.check_chinese_ui import select_host_voice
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
    expect(button("小学必背诗文").locator("use")).to_have_attribute("href",re.compile("#scroll$"))
    select_host_voice(p)
    button("小学必背诗文").click()
    expect(button("咏鹅").locator("svg")).to_have_count(0)
    button("咏鹅").click()
    expect(p.locator("main")).to_contain_text("骆宾王")
    first=p.locator(".zh-passage p").first
    listen=first.get_by_role("button",name="听这一段",exact=True)
    expect(listen.locator("svg")).to_have_attribute("aria-hidden","true")
    expect(listen).to_have_attribute("title","听这一段")
    assert listen.bounding_box()["width"]>=44 and listen.bounding_box()["height"]>=44
    toggle=button("显示或隐藏拼音");toggle.click();expect(toggle).to_have_attribute("aria-pressed","true")
    toggle.click();expect(toggle).to_have_attribute("aria-pressed","false")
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
    if ai:
        explain("AI 释义","本机 AI 释义")
        entries=p.locator("[data-explained]")
        expect(entries).to_have_count(4)
        expect(entries.last).to_contain_text("红掌拨清波")
        button("返回必背目录").click();button("长歌行").click()
        p.get_by_label("释义范围").select_option("2")
        expect(entries).to_have_count(2,timeout=75000)
        expect(entries.last).to_contain_text("第 10 句")
        expect(entries.last).to_contain_text("老大徒伤悲")
        p.get_by_label("释义范围").select_option("1")
        expect(entries).to_have_count(4,timeout=75000)
        button("下一组释义").click();expect(entries).to_have_count(2)
        button("返回必背目录").click();button("咏鹅").click()
    button("逐句听读").click()
    for width,height in [(390,844),(1080,810),(810,1080)]:
        p.set_viewport_size({"width":width,"height":height})
        p.wait_for_function("document.querySelector('.zh-transport svg use')?.getBBox().width>0")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert p.locator(".zh-transport").evaluate("el=>new Set(Array.from(el.children,b=>b.offsetTop)).size===1")
        for item in p.locator(".zh-transport button").all():
            size=item.bounding_box();assert size["width"]>=44 and size["height"]>=44
    expect(button("暂停").locator("use")).to_have_attribute("href",re.compile("#pause$"))
    expect(button("听第 1 句").locator("use")).to_have_attribute("href",re.compile("#speaker$"))
    with p.expect_response(lambda r:"/api/chinese/narrate" in r.url) as audio:
        button("连续播放").click()
    assert audio.value.ok
    button("暂停").click()
    expect(button("从这句继续").locator("use")).to_have_attribute("href",re.compile("#play$"))
    # Hold sentence completions to exercise looping, stepping and stale callbacks.
    p.evaluate("""() => {
      window.savedSpeak=chineseMedia.speak;
      window.spoken=[];chineseMedia.speak=(txt,rate,end)=>{spoken.push(txt);window.finishLine=end;};
    }""")
    p.get_by_label("循环方式").select_option("one");button("听第 2 句").click()
    p.evaluate("finishLine()");assert p.evaluate("spoken.at(-1)===spoken.at(-2)")
    p.get_by_label("循环方式").select_option("range")
    p.get_by_label("从第几句").fill("1");p.get_by_label("到第几句").fill("2")
    button("听第 1 句").click();p.evaluate("finishLine()");p.evaluate("finishLine()")
    assert p.evaluate("spoken.at(-1)===spoken.at(-3)&&spoken.at(-2)!==spoken.at(-1)")
    button("暂停").click();n=p.evaluate("spoken.length");p.evaluate("finishLine()");assert p.evaluate("spoken.length")==n
    p.evaluate("chineseMedia.speak=savedSpeak")
    chunks=[]
    def short_audio(route):
        chunks.append(route.request.post_data_json["text"])
        route.fulfill(content_type="audio/wav",body=audio.value.body())
    p.route("**/api/chinese/narrate",short_audio)
    long_text="春风吹绿了柳树。"*52
    try:
        p.evaluate("t=>{window.longDone=false;chineseMedia.speak(t,1,e=>window.longDone=e?'failed':'ok');}",long_text)
        p.wait_for_function("window.longDone",timeout=30000)
        assert p.evaluate("longDone")=="ok" and "".join(chunks)==long_text and max(map(len,chunks))<=200
    finally:p.unroute("**/api/chinese/narrate",short_audio)
    button("返回课文").click();button("背诵默写").click()
    source="鹅，鹅，鹅，曲项向天歌。"
    expect(p.locator(".zh-studio")).not_to_contain_text(source)
    p.get_by_label("默写范围").select_option("0")
    if ai:
        import io
        from PIL import Image,ImageDraw,ImageFont
        paper=Image.new("RGB",(550,110),"white")
        ImageDraw.Draw(paper).text((12,10),"白毛浮绿水",fill="black",font=ImageFont.truetype("msyh.ttc",56))
        data=io.BytesIO();paper.save(data,format="JPEG")
        p.get_by_label("识别纸上默写照片").set_input_files({"name":"默写.jpg","mimeType":"image/jpeg","buffer":data.getvalue()})
        expect(p.get_by_label("写下背诵内容")).to_have_value(re.compile("白毛浮绿水"),timeout=30000)
    p.get_by_label("写下背诵内容").fill("鹅鹅鹅曲项向天哥")
    button("核对并保存").click();expect(p.locator(".zh-dictation-feedback")).to_contain_text("原文是「歌」")
    p.get_by_label("写下背诵内容").fill(source)
    button("核对并保存").click();expect(p.locator(".zh-dictation-feedback")).to_contain_text("文字核对正确")
    button("返回课文").click()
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
    p.locator("[data-book]").select_option("primary-recitations")
    p.locator(".zh-unit summary").first.click()
    button("单元连读").first.click()
    expect(p.locator(".zh-reader-lines h3")).to_have_count(15)
    expect(p.locator(".zh-reader-lines h3").nth(1)).to_have_text("长歌行")
    button("返回书架").click()
    p.locator("[data-book]").select_option("yuwen-workshop-g1")
    button("读课文").first.click()
    if ai:explain("AI 背景知识","本机 AI 背景补充")
    button("字词默写").click()
    p.get_by_text("自选词目",exact=True).click()
    button("清空选择").click()
    target=next(s.strip() for s in p.locator(".zh-word-picks label").all_text_contents() if "鹿" in s)
    p.get_by_label(target,exact=True).check()
    p.get_by_label("键盘输入").check()
    with p.expect_response(lambda r:"/api/chinese/narrate" in r.url) as cue:button("开始听写").click()
    assert cue.value.ok
    expect(p.locator(".zh-studio")).not_to_contain_text("鹿")
    p.get_by_label("写下听到的词语").fill(target);button("确认答案").click()
    button("保存本轮").click();expect(p.get_by_role("heading",name="写对 1 / 1")).to_be_visible()
    with closing(p.context.browser.new_context()) as second:
        remote=second.new_page();login(remote,base+"/login#chinese","reader",password)
        remote.get_by_role("button",name="我的作品集").click()
        row=remote.locator(".zh-row").filter(has_text="咏鹅 · 背诵默写")
        row.get_by_role("button",name="打开作品").click()
        expect(remote.get_by_label("写下背诵内容")).to_have_value(source)
        expect(remote.locator(".zh-studio summary")).to_contain_text("历史版本 · 2")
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
    p.get_by_text("自选本页生字默写",exact=True).click()
    p.get_by_label("输入要练的本页汉字").fill("山")
    button("开始生字默写").click();p.get_by_label("键盘输入").check()
    button("开始听写").click();p.get_by_label("写下听到的词语").fill("山")
    button("确认答案").click();expect(p.locator(".eng-feedback")).to_contain_text("需要订正")
    button("保存本轮").click();expect(p.get_by_role("heading",name="写对 0 / 1")).to_be_visible()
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
