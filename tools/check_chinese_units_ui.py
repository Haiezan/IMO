"""Exercise actual private primary indexes and dictation in a disposable family database."""
from argparse import ArgumentParser
from contextlib import closing
from pathlib import Path
from threading import Thread
import os
import json
import secrets
import sqlite3
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright
import chinese_catalog
import chinese_units
import lan
from tools.check_chinese_ui import select_host_voice
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler


def check(database,channel):
    with tempfile.TemporaryDirectory() as folder:
        temp=Path(folder)/"fixture.sqlite3"
        with closing(sqlite3.connect(database.resolve().as_uri()+"?mode=ro",uri=True)) as src, closing(sqlite3.connect(temp)) as dst:
            src.backup(dst)
        blobs=Path(str(temp)+".chinese");blobs.mkdir()
        password=secrets.token_urlsafe(20)
        with closing(lan.connect(temp)) as db:
            uid=lan.insert_student(db,"unit-check",password,1)
            books=[b for b in chinese_catalog.library(db) if b["id"].startswith("src-")]
            assert len(books)==12
            for book in books:
                key=book["id"]
                for file in Path(str(database)+".chinese").glob(key[4:]+"*"):
                    if len(file.name)==64:os.link(file,blobs/file.name)
                name=key+".units.json"
                os.link(Path(str(database)+".chinese")/name,blobs/name)
                units=chinese_units.sections(db,uid,dict(book=key,revision=book["revision"]))
                assert units and all(l["paragraphs"] or l.get("visualOnly") for u in units for l in u["lessons"])
                for unit in units:
                    for lesson in unit["lessons"]:
                        words=chinese_units.whole_words([lesson])
                        assert set(lesson["chars"])=={c for w in words for c in w["chars"]}
                        assert len(words)==len({w["text"] for w in words})
                        assert all(w["text"]==w["cue"] and len(w["text"])>=2 for w in words)
            print("Verified lesson permissions, texts and page mappings for all 12 books.",flush=True)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as srv:
            srv.database=temp
            host="127.0.0.1:"+str(srv.server_port);srv.hosts={host};url="http://"+host+"/login#chinese"
            thread=Thread(target=srv.serve_forever,daemon=True);thread.start()
            try:
                with sync_playwright() as pw, closing(pw.webkit.launch() if channel=="webkit" else pw.chromium.launch(channel=channel)) as browser:
                    p=browser.new_page(viewport={"width":768,"height":1024})
                    login(p,url,"unit-check",password)
                    first=next(b for b in books if b["grade"]==1 and b["term"]=="上册")
                    if p.locator("[data-book]").input_value()!=first["id"]:
                        p.locator("[data-book]").select_option(first["id"])
                    select_host_voice(p)
                    p.get_by_role("button",name="按单元学习",exact=True).click()
                    p.get_by_label("选择单元").select_option("u3")
                    card=p.locator("[data-guided] section").filter(has=p.get_by_role("heading",name="秋天",exact=True))
                    with p.expect_response(lambda r:r.url.endswith("/api/chinese/narrate") and r.status==200) as audio:
                        card.get_by_role("button",name="听课文",exact=True).click()
                    assert len(audio.value.body())>100
                    expect(p.get_by_label("逐句原文")).to_contain_text("天气凉了")
                    p.get_by_role("button",name="返回单元目录").click()
                    action=lambda name:p.get_by_role("button",name=name,exact=True)
                    name=select_host_voice(p,other=True)
                    def begin(method,count=2):
                        card.get_by_role("button",name="字词默写").click()
                        p.get_by_text("自选词目",exact=True).click()
                        action("清空选择").click()
                        options=p.locator(".zh-word-picks label").all_text_contents()
                        group=[w.strip() for w in options[:count]]
                        for word in group:p.get_by_label(word,exact=True).check()
                        p.get_by_label("乱序",exact=True).uncheck()
                        p.get_by_label(method,exact=True).check()
                        with p.expect_response(lambda r:r.url.endswith("/api/chinese/narrate") and r.status==200) as cue:
                            action("开始默写").click()
                        assert cue.value.request.post_data_json["voice"]==name and cue.value.body()[:4]==b"RIFF"
                        assert cue.value.request.post_data_json["text"]==group[0]
                        return group
                    group=begin("田字格手写")
                    for n,word in enumerate(group):
                        pads=p.get_by_label("汉字手写格")
                        assert pads.count()==len(word)
                        for j in range(len(word)):
                            pad=pads.nth(j);pad.scroll_into_view_if_needed();r=pad.bounding_box()
                            p.mouse.move(r["x"]+15,r["y"]+15);p.mouse.down()
                            p.mouse.move(r["x"]+65,r["y"]+75,steps=5);p.mouse.up()
                        action("下一题" if n==0 else "保存本轮").click()
                    expect(p.get_by_alt_text("已提交的默写答卷")).to_be_visible()
                    action("返回单元目录").click()
                    spoken=[]
                    p.on("request",lambda req:spoken.append(req.post_data_json["text"]) if req.url.endswith("/api/chinese/narrate") else None)
                    begin("纸笔拍照")
                    delay=p.get_by_label("读完 3 遍等")
                    expect(delay).to_have_value("20")
                    delay.select_option("10")
                    action("连续听写").click()
                    if channel=="chrome":
                        status=p.locator(".zh-dict-focus > small").last
                        expect(status).to_contain_text("已读完 3 遍",timeout=20000)
                        assert spoken.count(group[0])==3
                        expect(p.locator(".zh-dict-top strong")).to_have_text("2 / 2",timeout=14000)
                        expect(action("连续听写")).to_have_count(0)
                        assert spoken.count(group[0])==3
                    else:
                        action("暂停连续听写").click()
                        expect(action("连续听写")).to_have_attribute("aria-pressed","false")
                        action("下一题").click()
                    action("拍照交卷").click()
                    image=Path(folder)/"page.jpg"
                    from PIL import Image,ImageDraw
                    paper=Image.new("RGB",(400,160),"white");ImageDraw.Draw(paper).text((10,10),"1. 123",fill="black");paper.save(image)
                    p.locator("[data-photos]").set_input_files(str(image))
                    expect(p.get_by_alt_text("本轮默写答卷")).to_be_visible()
                    action("上传并请 AI 批改").click()
                    expect(p.get_by_alt_text("已提交的默写答卷")).to_be_visible()
                    with closing(lan.connect(temp)) as db:
                        for detail,mime,size in db.execute("SELECT detail,mime,length(media) FROM chinese_work_versions v JOIN chinese_works w ON w.id=v.work WHERE w.owner=?",(uid,)):
                            assert [r["target"] for r in json.loads(detail)["rows"]]==group and mime=="image/jpeg" and size>500
                    action("返回单元目录").click()
                    group=begin("键盘输入")
                    for n,word in enumerate(group):
                        if not n:
                            action("给我提示").click();expect(p.locator(".eng-feedback")).to_contain_text("个字")
                            action("暂停").click();action("继续默写").click()
                            with p.expect_request(lambda r:r.url.endswith("/api/chinese/narrate") and r.post_data_json["rate"]==0.72):
                                action("慢速播放").click()
                            action("停止").click()
                        p.get_by_label("写下听到的词语").fill(word if n else word[0])
                        action("确认答案").click()
                        expect(p.locator(".eng-feedback")).to_contain_text("写对了" if n else "需要订正")
                        action("下一题" if n==0 else "保存本轮").click()
                    expect(p.get_by_role("heading",name="写对 1 / 2")).to_be_visible()
                    with closing(browser.new_context(viewport={"width":390,"height":844})) as second:
                        q=second.new_page();login(q,url,"unit-check",password)
                        q.get_by_role("button",name="我的作品集").click()
                        q.get_by_role("button",name="打开作品").first.click()
                        expect(q.locator("[data-guided]")).to_contain_text(group[0])
                        q.get_by_role("button",name="返回书架").click()
                        q.get_by_role("button",name="我的作品集").click()
                        q.get_by_role("button",name="打开作品").nth(1).click()
                        q.wait_for_function("document.querySelector('img.zh-answer-photo')?.naturalWidth>0")
                        assert q.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    # Use a controlled audio completion and clock to test cancellation races.
                    action("返回单元目录").click()
                    group=begin("键盘输入",3);action("停止").click()
                    p.clock.install()
                    p.evaluate("() => {chineseMedia.speak=(word,rate,done)=>setTimeout(done,1);}")
                    delay=p.get_by_label("读完 3 遍等")
                    delay.select_option("30")
                    action("连续听写").click()
                    p.clock.run_for(1400)
                    expect(p.locator(".zh-dict-focus")).to_contain_text("30 秒后读下一个词")
                    action("暂停连续听写").click();p.clock.fast_forward(31000)
                    expect(p.locator(".zh-dict-top strong")).to_have_text("1 / 3")
                    action("连续听写").click();p.clock.run_for(1400)
                    p.evaluate("window.dispatchEvent(new Event('pagehide'))")
                    expect(action("连续听写")).to_have_attribute("aria-pressed","false")
                    p.clock.fast_forward(31000)
                    expect(p.locator(".zh-dict-top strong")).to_have_text("1 / 3")
                    p.get_by_label("写下听到的词语").fill(group[0][0])
                    action("连续听写").click();p.clock.run_for(1400)
                    delay.select_option("10");p.clock.fast_forward(10001)
                    expect(p.locator(".zh-dict-focus")).to_contain_text("请写完这个词")
                    p.get_by_label("写下听到的词语").fill(group[0])
                    action("连续听写").click();p.clock.run_for(1400);p.clock.fast_forward(10001)
                    expect(p.locator(".zh-dict-top strong")).to_have_text("2 / 3")
                    expect(action("暂停连续听写")).to_have_attribute("aria-pressed","true")
                    p.get_by_label("写下听到的词语").fill(group[1])
                    p.clock.run_for(1400);p.clock.fast_forward(10001)
                    expect(p.locator(".zh-dict-top strong")).to_have_text("3 / 3")
                    p.clock.run_for(1400);p.clock.fast_forward(31000)
                    expect(action("确认答案")).to_be_visible()
                    print("Passed audio, unit selection, dictation grading, saved work and mobile cross-device review.")
            finally:
                srv.shutdown();thread.join()


if __name__=="__main__":
    args=ArgumentParser(description=__doc__)
    args.add_argument("database",type=Path)
    args.add_argument("--channel",default="chrome")
    config=args.parse_args()
    check(config.database,config.channel)
