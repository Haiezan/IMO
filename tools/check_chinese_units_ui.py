"""Exercise actual private primary indexes and dictation in a disposable family database."""
from argparse import ArgumentParser
from contextlib import closing
from pathlib import Path
from threading import Thread
import os
import secrets
import sqlite3
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright
import chinese_catalog
import chinese_portfolio
import chinese_units
import lan
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler


def check(database):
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
            print("Verified lesson permissions, texts and page mappings for all 12 books.",flush=True)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as srv:
            srv.database=temp
            host="127.0.0.1:"+str(srv.server_port);srv.hosts={host};url="http://"+host+"/login#chinese"
            thread=Thread(target=srv.serve_forever,daemon=True);thread.start()
            try:
                with sync_playwright() as pw, closing(pw.chromium.launch(channel="chrome")) as browser:
                    p=browser.new_page(viewport={"width":768,"height":1024})
                    login(p,url,"unit-check",password)
                    first=next(b for b in books if b["grade"]==1 and b["term"]=="上册")
                    if p.locator("[data-book]").input_value()!=first["id"]:
                        p.locator("[data-book]").select_option(first["id"])
                    p.get_by_role("button",name="按单元学习",exact=True).click()
                    p.get_by_label("选择单元").select_option("u3")
                    card=p.locator("[data-guided] section").filter(has=p.get_by_role("heading",name="秋天",exact=True))
                    with p.expect_response(lambda r:r.url.endswith("/api/chinese/narrate") and r.status==200) as audio:
                        card.get_by_role("button",name="听课文",exact=True).click()
                    assert len(audio.value.body())>100
                    expect(p.get_by_label("逐句原文")).to_contain_text("天气凉了")
                    p.get_by_role("button",name="返回单元目录").click()
                    card.get_by_role("button",name="词语默写").click()
                    p.get_by_text("在手写格输入",exact=True).click()
                    pad=p.get_by_label("汉字手写格");pad.scroll_into_view_if_needed()
                    rect=pad.bounding_box()
                    for stroke in chinese_portfolio.reference("木"):
                        for i,(x,y) in enumerate(stroke):
                            p.mouse.move(rect["x"]+x*rect["width"]/100,rect["y"]+y*rect["height"]/100)
                            if not i:p.mouse.down()
                        p.mouse.up()
                    p.get_by_role("button",name="识别这个字").click()
                    p.get_by_role("button",name="木",exact=True).click()
                    expect(p.get_by_label("写下听到的词")).to_have_value("木")
                    with closing(lan.connect(temp)) as db:
                        lessons=chinese_units.sections(db,uid,dict(book=first["id"],revision=first["revision"]))
                        lesson=next(l for u in lessons for l in u["lessons"] if l["title"]=="秋天")
                    group=lesson["words"][:8]
                    for n,word in enumerate(group):
                        p.get_by_label("写下听到的词").fill(word if n else "重试")
                        p.get_by_role("button",name="下一个" if n+1<len(group) else "核对并保存",exact=True).click()
                    expect(p.get_by_role("heading",name=f"写对 {len(group)-1} / {len(group)}")).to_be_visible()
                    with closing(browser.new_context(viewport={"width":390,"height":844})) as second:
                        q=second.new_page();login(q,url,"unit-check",password)
                        q.get_by_role("button",name="我的作品集").click()
                        q.get_by_role("button",name="打开作品").first.click()
                        expect(q.locator("[data-guided]")).to_contain_text("重试")
                        assert q.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    print("Passed audio, unit selection, dictation grading, saved work and mobile cross-device review.")
            finally:
                srv.shutdown();thread.join()


if __name__=="__main__":
    args=ArgumentParser(description=__doc__)
    args.add_argument("database",type=Path)
    check(args.parse_args().database)
