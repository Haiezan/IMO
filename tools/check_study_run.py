"""Run the family planner through real subject screens with an isolated database."""
import argparse
import secrets
import tempfile
from contextlib import closing
from pathlib import Path
from threading import Thread
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from check_study_plan import seed
from check_navigation import QuietHandler
import lan
import english_engine


def check(context, base, password, path):
    assert context.request.post(base+"/api/login", headers={"Origin": base},
                                data={"name": "plan-student", "password": password}).ok
    page = context.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(base+"/#overview")
    page.set_viewport_size({"width": 360, "height": 800})
    def run(action):
        page.locator("[data-run="+action+"]").click()
    def minutes(n):
        page.locator(f'[data-minutes="{n}"]').click()
    def state():
        return page.evaluate("JSON.parse(localStorage.getItem([cacheKey,'study-run',grade,dayKey()].join(':')))")
    def fit():
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    try:
        for n in (5,10,20,30):
            minutes(n)
            fit()
            assert not state()
        minutes(20)
        run("rotate")
        expect(page.locator("[data-run-hero] h2")).to_contain_text("英语")
        run("go")
        skip = page.get_by_role("button",name="跳过这题")
        skip.click()
        expect(page.locator("#run-strip")).to_contain_text("1 / 3")
        fit()
        sid=state()["queue"][0]["sid"]
        page.reload()
        expect(page.locator("[data-run-hero] h2")).to_contain_text("接着练")
        run("go")
        expect(skip).to_be_visible()
        assert state()["queue"][0]["sid"]==sid
        run("pause")
        run("go")
        skip.click()
        expect(page.locator("#run-strip")).to_contain_text("2 / 3")
        skip.click()
        expect(page.locator("#run-strip")).to_contain_text("跳过 3 项")
        run("next")
        for i in range(4):
            page.locator(".zh-choices input").first.check()
            expect(page.locator(".zh-status")).to_contain_text("已保存")
            page.locator("[data-zh=answer]").click()
            expect(page.locator("[data-zh=next]")).to_be_visible()
            if i<3:
                page.locator("[data-zh=next]").click()
        run("next")
        expect(page.locator(".atlas-task.run-task")).to_have_count(1)
        with patch("family_assessment._judge",side_effect=ValueError):
            page.locator(".run-task [data-family-action=checkin]").click()
            page.locator("#atlas-note-form textarea[name=note]").fill("今天的练习完成了。")
            page.locator("#atlas-note-form button[type=submit]").click()
            expect(page.locator("#run-strip")).to_contain_text("待审核")
        run("next")
        expect(page.locator("#answerform")).to_be_visible()
        assert state()["queue"][0]["count"]==5
        run("adjust")
        minutes(5)
        run("go")
        expect(page.locator("#answerform")).to_be_visible()
        fit()
        assert page.evaluate("daily().ids.length")==5
        assert state()["queue"][0]["count"]==2
        run("adjust")
        expect(page.locator(".run-panel")).to_contain_text("本次记录")
        run("go")
        expect(page.locator("#answerform")).to_be_visible()
        run("end")
        expect(page.locator("[data-run-hero]")).to_contain_text("这次学习结束")
        run("new")
        minutes(5)
        run("go")
        expect(page.locator("#answerform")).to_be_visible()
        count=state()["queue"][0]["count"]
        for i in range(count):
            page.evaluate("""async()=>{const q=questionById(session.ids[session.index]);
              await submit(q,String(q.answer),1);}""")
            if i+1<count:
                page.locator("#next").click()
        run("report")
        expect(page.locator(".run-panel")).to_contain_text("已练完")
        assert page.evaluate("daily().ids.length")==5
        assert not errors, errors
    except Exception:
        print("Errors",errors,"UI",page.locator("body").inner_text()[:850])
        raise


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        path,password=Path(folder)/"run.db",secrets.token_urlsafe(18)
        seed(path,password)
        # The run test is about session handoff. Keep its questions text-only
        # so skipping a prompt never depends on a running household TTS host.
        with closing(lan.connect(path)) as db, db:
            uid,=db.execute("SELECT id FROM users WHERE name='plan-student'").fetchone()
            prefs=english_engine.editable_prefs(db,uid,1)
            prefs["disabled"]=["listen","dictation"]
            english_engine.put_prefs(db,uid,prefs)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as engine:
                    browser=(engine.webkit.launch() if args.channel=="webkit" else
                             engine.chromium.launch(channel=args.channel))
                    with closing(browser),browser.new_context() as context:
                        check(context,"http://"+host,password,path)
                        print("Planner checks passed",browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
