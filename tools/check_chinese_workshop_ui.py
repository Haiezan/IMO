"""Browser acceptance for Chinese writing, ink, games, reports and file ingestion in a temporary family."""
import argparse
import re
import json
from contextlib import closing
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
from playwright.sync_api import sync_playwright,expect
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler
import chinese_catalog as catalog


def check(browser,base,password,uid,fake_microphone):
    errors=[]
    with closing(browser.new_context(viewport={"width":810,"height":1080})) as ctx:
        p=ctx.new_page();p.on("pageerror",lambda e:errors.append(str(e)))
        login(p,base+"/login#chinese","reader",password)
        p.get_by_role("button",name="读课文",exact=True).first.click()
        p.get_by_role("button",name="显示或隐藏拼音").click()
        expect(p.locator(".zh-passage rt").first).to_be_visible()
        p.get_by_role("button",name="书写",exact=True).click()
        pad=p.locator(".zh-pad");expect(pad).to_be_visible();pad.scroll_into_view_if_needed()
        r=pad.bounding_box();x,y=r["x"]+.15*r["width"],r["y"]+.5*r["height"]
        p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+.6*r["width"],y,steps=8);p.mouse.up()
        p.get_by_role("button",name="保存到作品集").click();expect(p.locator(".zh-studio [role=status]")).to_contain_text("已保存第 1 版")
        p.get_by_role("button",name="返回课文").click()
        p.get_by_role("button",name="朗读",exact=True).click()
        if fake_microphone:
            ctx.grant_permissions(["microphone"],origin=base)
            p.get_by_role("button",name="开始录音").click()
            expect(p.get_by_role("button",name="停止录音").locator("use")).to_have_attribute("href",re.compile("#stop$"))
            # Wait for an actual non-empty MediaRecorder chunk.
            p.wait_for_timeout(1100)
            p.get_by_role("button",name="停止录音").click()
        else:
            import io,wave
            buf=io.BytesIO()
            with wave.open(buf,"wb") as audio:
                audio.setparams((1,2,16000,0,"NONE",""));audio.writeframes(bytes(32000))
            p.locator('input[accept="audio/*"]').set_input_files({"name":"家庭录音.wav","mimeType":"audio/wav","buffer":buf.getvalue()})
        expect(p.locator(".zh-studio audio")).to_be_visible(timeout=12000)
        expect(p.get_by_role("button",name="开始录音").locator("use")).to_have_attribute("href",re.compile("#microphone$"))
        p.get_by_role("button",name="保存到作品集").click();expect(p.locator(".zh-studio [role=status]")).to_contain_text("第 1 版")
        p.get_by_role("button",name="返回课文").click()
        p.get_by_role("button",name="写作",exact=True).click()
        p.get_by_label("我的文字").fill("我看见树叶在风中跳舞。")
        p.get_by_role("button",name="保存到作品集").click();expect(p.locator(".zh-studio [role=status]")).to_contain_text("第 1 版")
        p.get_by_label("我的文字").fill("风一吹，黄叶打着转儿落下来。")
        p.get_by_label("稿次").select_option("定稿")
        p.get_by_role("button",name="保存到作品集").click();expect(p.locator(".zh-studio [role=status]")).to_contain_text("第 2 版")
        p.get_by_role("button",name="返回课文").click()
        p.get_by_role("button",name="返回书架").click()
        p.get_by_role("button",name="趣味语文",exact=True).click()
        p.get_by_role("button",name="句子拼图",exact=True).click()
        tokens=p.locator("[data-tokens] button")
        expect(tokens.first).to_be_visible()
        for i in range(tokens.count()):tokens.nth(i).click()
        expect(p.locator(".zh-status")).to_contain_text("选项已保存")
        p.get_by_role("button",name="提交答案").click()
        expect(p.locator("main")).to_contain_text("参考答案")
        p.reload();p.get_by_role("button",name="我的作品集").click()
        p.get_by_role("button",name="打开作品").first.click()
        expect(p.get_by_label("我的文字")).to_have_value("风一吹，黄叶打着转儿落下来。")
        p.locator(".zh-studio summary").filter(has_text="历史版本").click();expect(p.locator(".zh-studio")).to_contain_text("第 1 版 · 初稿")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    with closing(browser.new_context(viewport={"width":1080,"height":810})) as ctx:
        p=ctx.new_page();p.on("pageerror",lambda e:errors.append(str(e)))
        login(p,base+"/admin#chinese","admin",password)
        p.locator('input[type=file]').filter(visible=True).first.set_input_files({"name":"家庭小诗.txt","mimeType":"text/plain","buffer":"小雨来到窗前。".encode()})
        p.get_by_role("button",name="上传并解析").click();expect(p.locator("main")).to_contain_text("已生成教材草稿",timeout=15000)
        p.goto(base+"/admin#chinese?student="+uid)
        p.get_by_role("button",name="去河边找朋友 · 写作 · 定稿").click()
        p.get_by_label("家长评语").fill("把动作写清楚了。");p.get_by_role("button",name="保存评语并确认完成").click()
        expect(p.locator("main")).to_contain_text("每日语文任务")
    assert not errors,errors


def main():
    parser=argparse.ArgumentParser();parser.add_argument("--channel",default="chrome");args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"family.sqlite3";password=secrets.token_urlsafe(16)
        lan.provision_admin(path,password)
        with closing(lan.connect(path)) as db:
            uid=lan.insert_student(db,"reader",password,1);actor=db.execute("SELECT owner FROM administrators").fetchone()[0]
            book=json.loads((catalog.SAMPLE.parent/"chinese_enrichment.json").read_text("utf8"))
            with db:
                version=catalog.admin_action(db,actor,dict(action="import",bookId=book["id"],book=book,version=0,original=True))
                catalog.admin_action(db,actor,dict(action="publish",bookId=book["id"],**version))
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}";server.hosts={host};server.database=path
            t=Thread(target=server.serve_forever,daemon=True);t.start()
            try:
                with sync_playwright() as pw:
                    browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel,args=["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
                    with closing(browser):check(browser,"http://"+host,password,uid,args.channel!="webkit");print("Chinese workshop passed",browser.version)
            finally:server.shutdown();t.join()

if __name__=="__main__":main()
