"""Exercise the family import and two independent student browsers on a disposable database."""
import argparse
from contextlib import ExitStack, closing
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright
import lan
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler
from student_setup import provision_student


def select_host_voice(page, other=False):
    picker=page.locator(".sound-preference .voice-settings")
    picker.locator(".voice-trigger").click()
    # Choose the actual host option so this acceptance test can inspect the WAV.
    names=page.evaluate("async()=>{await narration.loadVoices();return hostNarration.voices('zh-CN').map(v=>v.name)}")
    name=names[-1] if other else names[0]
    option=picker.locator('[data-voice-lang="zh-CN"] input').filter(visible=True)
    next(el for el in reversed(option.all()) if el.input_value()==name).check()
    picker.locator(".voice-save").click()
    return name


def check(browser, dbpath, base, password, speech=False):
    with ExitStack() as stack:
        pages=[]
        errors=[]
        for width,height in [(1280,900),(1024,768),(768,1024)]:
            ctx=stack.enter_context(closing(browser.new_context(viewport={"width":width,"height":height})))
            p=ctx.new_page()
            p.on("pageerror", lambda err: errors.append(str(err)))
            pages.append(p)
        adult, a, b = pages
        login(adult,base+"/admin#chinese","admin",password)
        adult.get_by_role("button",name="载入自编示例").click()
        adult.get_by_label("我已核对来源",exact=False).check()
        adult.get_by_role("button",name="保存导入草稿").click()
        login(a,base+"/login#chinese","reader",password)
        expect(a.locator("main")).to_contain_text("书架还是空的")
        adult.get_by_role("button",name="核对并发布").click()
        adult.get_by_role("button",name="确认发布本版").click()
        expect(adult.locator("main")).to_contain_text("已发布")
        a.reload()
        expect(a.locator("main")).to_contain_text("窗边的小发现")
        keys=a.locator("#nav button").evaluate_all("(els)=>els.map(el=>el.dataset.go)")
        assert keys[keys.index("basic"):keys.index("basic")+3]==["basic","chinese","english"]
        a.get_by_role("button",name="读课文").first.click()
        expect(a.locator("main article")).to_contain_text("小雨点")
        a.locator("main summary").first.click()
        expect(a.locator("main details[open]")).to_contain_text("从云里落下的水滴")
        a.get_by_role("button",name="练这一课").click()
        if speech:
            # Observe the real media element without substituting the voice service.
            a.bring_to_front()
            select_host_voice(a)
            a.evaluate("""() => {const play=HTMLMediaElement.prototype.play;
              HTMLMediaElement.prototype.play=function(){if(this.src.startsWith("blob:"))window.quizPlayer=this;return play.call(this);};
            }""")
            with a.expect_response(lambda r:r.url.endswith("/api/chinese/narrate")) as spoken:
                a.get_by_role("button",name="朗读题目").click()
            assert spoken.value.ok and spoken.value.body()[:4]==b"RIFF"
            assert spoken.value.request.post_data_json["text"]=="哪个字表示从天上落下的水滴？"
            a.wait_for_function("""() => {const audio=window.quizPlayer;
                return audio && (audio.currentTime>0 || audio.error); }""",timeout=10000)
            code=a.evaluate("quizPlayer.error?.code || 0")
            # Windows Playwright WebKit on hosts without a WAV decoder reports MEDIA_ERR_SRC_NOT_SUPPORTED.
            if code==4 and sys.platform=="win32" and browser.browser_type.name=="webkit":
                expect(a.locator("[data-question-reader] small")).to_contain_text("没能播放")
                print("WebKit WAV decoding unavailable; verified the voice response and error feedback")
            else:
                assert code==0
                a.get_by_role("button",name="停止朗读").click()
                assert a.evaluate("quizPlayer.paused")
            with a.expect_response(lambda r:r.url.endswith("/api/chinese/narrate")) as choices:
                a.get_by_role("button",name="读选项").click()
            assert choices.value.request.post_data_json["text"]=="选项1，鱼。选项2，雨。选项3，羽。"
            with a.expect_response(lambda r:r.url.endswith("/api/chinese/narrate")) as full:
                a.get_by_label("自动读题").check()
            assert full.value.ok and full.value.body()[:4]==b"RIFF"
            assert full.value.request.post_data_json["text"]==spoken.value.request.post_data_json["text"]+"\n"+choices.value.request.post_data_json["text"]
        a.get_by_role("radio",name="雨",exact=True).check()
        expect(a.locator(".zh-status")).to_contain_text("选项已保存")
        login(b,base+"/login#chinese","reader",password)
        b.get_by_role("button",name="继续练习").click()
        expect(b.get_by_role("radio",name="雨",exact=True)).to_be_checked()
        b.get_by_role("button",name="提交答案").click()
        expect(b.locator("main")).to_contain_text("本题获得 1 积分")
        a.reload()
        if speech:
            with a.expect_response(lambda r:r.url.endswith("/api/chinese/narrate")) as auto:
                a.get_by_role("button",name="继续练习").click()
            assert auto.value.ok and auto.value.request.post_data_json["text"]==(
                "看看题目中的字词，想一想它的读音。\n选项1，yú。选项2，yù。选项3，yǔ。")
            expect(a.get_by_label("自动读题")).to_be_checked()
        else:
            a.get_by_role("button",name="继续练习").click()
        expect(a.locator("main")).to_contain_text("第 2 / 3 题")
        for answer in ("yú","叶子细细的一头"):
            a.get_by_role("radio",name=answer,exact=True).check()
            expect(a.locator(".zh-status")).to_contain_text("选项已保存")
            a.get_by_role("button",name="提交答案").click()
            next_button=a.get_by_role("button",name="下一题" if answer=="yú" else "查看本次完成情况")
            if speech and answer=="yú":
                expect(a.get_by_role("button",name="朗读题目")).to_have_count(0)
                with a.expect_response(lambda r:r.url.endswith("/api/chinese/narrate")) as next_audio:
                    next_button.click()
                assert next_audio.value.ok and next_audio.value.request.post_data_json["text"]==(
                    "小水滴挂在“叶尖”，它在哪里？\n选项1，叶子细细的一头。选项2，树根下面。选项3，花盆底下。")
                a.get_by_label("自动读题").uncheck()
                expect(a.get_by_role("button",name="停止朗读")).to_be_disabled()
            else:
                next_button.click()
        a.get_by_role("button",name="查看语文报告").click()
        expect(a.locator("main")).to_contain_text("完成 3 题 · 答对 2 题 · 获得 2 积分")
        a.get_by_role("button",name="重练",exact=True).click()
        expect(a.get_by_role("radio",name="yǔ",exact=True)).to_be_visible()
        b.locator("#atlas-more").click()
        mobile=b.locator("#inside [data-go]").evaluate_all("(els)=>els.map(el=>el.dataset.go)")
        assert mobile[mobile.index("basic"):mobile.index("basic")+3]==["basic","chinese","english"]
        b.locator("#inside [data-go=report]").click()
        expect(b.locator("section").filter(has=b.get_by_role("heading",name="语文教材 · 近七天"))).to_contain_text("完成 3 题")
        with closing(lan.connect(dbpath)) as db:
            owner=db.execute("SELECT id FROM users WHERE name='reader'").fetchone()[0]
            assert db.execute("SELECT sum(points) FROM family_ledger WHERE owner=? AND title LIKE '语文教材%'",(owner,)).fetchone()==(2,)
        adult.goto(base+"/admin#chinese?student="+owner)
        expect(adult.locator("main")).to_contain_text("近七天语文报告")
        expect(adult.locator("main table")).to_contain_text("2")
        b.locator("#atlas-more").click()
        b.locator("#inside [data-go=chinese]").click()
        b.get_by_label("小雨点",exact=True).check()
        b.get_by_label("豆子醒了",exact=True).check()
        b.get_by_label("练习类型").select_option("拼音")
        b.get_by_role("button",name="练所选课文").click()
        expect(b.locator("main")).to_contain_text("第 1 / 2 题")
        b.get_by_role("radio",name="yǔ",exact=True).check()
        expect(b.locator(".zh-status")).to_contain_text("选项已保存")
        b.get_by_role("button",name="提交答案").click()
        b.get_by_role("button",name="下一题").click()
        expect(b.locator("main")).to_contain_text("嫩芽")
        assert not errors, errors
        assert a.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert b.evaluate("document.documentElement.scrollWidth<=innerWidth")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--speech",action="store_true",help="Exercise real Mandarin speech on the family host")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"chinese.sqlite3"
        password=secrets.token_urlsafe(18)
        lan.provision_admin(path,password)
        provision_student(path,"reader",password,1)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as p:
                    browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                    with closing(browser):
                        check(browser,path,"http://"+host,password,args.speech)
                        print("Chinese family import, cross-device resume, reports and wallet passed",browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
