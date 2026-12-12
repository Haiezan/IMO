"""Disposable Chrome/WebKit check for the parent weekly dashboard, coach and lazy routes."""
from argparse import ArgumentParser
from contextlib import closing
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright
import lan
from tools.check_navigation import QuietHandler
from tools.check_english_ui import login
from test_family_insights import seed


def check(browser, base, password, snapshots):
    with closing(browser.new_context(viewport={"width":390,"height":844},service_workers="block")) as ctx:
        errors=[]
        ctx.on("page",lambda p:p.on("pageerror",lambda e:errors.append(str(e))))
        student=ctx.new_page()
        login(student,base+"/login#overview","demo",password)
        expect(student.locator("[data-study-plan]")).to_contain_text("今日学习计划",timeout=15000)
        student.wait_for_load_state("networkidle")
        paths=student.evaluate("performance.getEntriesByType('resource').map(x=>new URL(x.name).pathname)")
        assert "/bank-index.js" in paths
        assert "/profile-collection.js" not in paths and "/sticker-reveal.js" not in paths
        assert not {"/bank.js","/chinese.js","/english.js"} & set(paths)
        if snapshots:
            student.screenshot(path=snapshots/"daily-mobile.png",full_page=True)
        student.locator("[data-daily-coach] summary").click()
        student.get_by_text("生成今日建议",exact=True).click()
        expect(student.locator("[data-daily-coach]")).to_contain_text("规则建议")
        # Progress sync may redraw the home page after the daily plan is saved.
        student.evaluate("render()")
        expect(student.locator("[data-daily-coach] details[open]")).to_contain_text("规则建议")
        # A failed dependency must leave navigation and the retry control usable.
        student.route("**/bank.js?*",lambda route:route.abort(),times=1)
        student.goto(base+"/#mistakes")
        student.get_by_role("button",name="重新加载",exact=True).click()

        block=student.locator("[data-coach-drill]").first
        block.get_by_role("button").click(timeout=15000)
        expect(block).to_contain_text("同知识点加练")
        block.locator("details summary").click()
        block.get_by_label("同类题答案").fill(block.locator("details p").inner_text())
        block.get_by_text("核对答案",exact=True).click()
        expect(block).to_contain_text("答对了")
        assert student.evaluate("document.documentElement.scrollWidth<=innerWidth")
        student.goto(base+"/#overview")
        student.route("**/english.js?*",lambda route:route.abort(),times=1)
        student.goto(base+"/#english")
        student.get_by_role("button",name="重新加载",exact=True).click()
        expect(student.locator("main .eng")).to_be_visible()
        student.goto(base+"/#overview")
        expect(student.locator("[data-study-plan]")).to_contain_text("今日学习计划")
        parent=ctx.new_page()
        login(parent,base+"/admin","admin",password)
        board=parent.locator(".family-week")
        expect(board).to_contain_text("答错 2 次",timeout=15000)
        board.get_by_text("生成 AI 周报").click()
        expect(board).to_contain_text("规则建议")
        assert len(board.locator("li").all())==7
        for width in (390,768,1366):
            parent.set_viewport_size({"width":width,"height":900})
            assert parent.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
            parent.evaluate("window.scrollTo(0,0)")
            if snapshots:
                parent.screenshot(path=snapshots/f"weekly-{width}.png")
        board.get_by_label("周报学生").select_option(index=1)
        expect(board).to_contain_text("本周还没有作答")
        assert not errors,errors


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--snapshots",type=Path)
    args=parser.parse_args()
    if args.snapshots:
        args.snapshots.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"week.sqlite3"
        password=secrets.token_urlsafe(16)
        lan.provision_admin(path,password)
        with closing(lan.connect(path)) as db:
            uid=lan.insert_student(db,"demo",password,3)
            lan.insert_student(db,"second",password,2)
            seed(db,uid)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server, \
             patch.object(lan.family_insights,"ask",side_effect=OSError):
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw,closing(pw.webkit.launch() if args.channel=="webkit" else
                         pw.chromium.launch(channel=args.channel)) as browser:
                    check(browser,"http://"+host,password,args.snapshots)
                    print("Learning coach, dashboard and lazy loading passed",browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
