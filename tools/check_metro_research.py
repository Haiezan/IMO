"""Exercise research through the real family UI with a disposable database."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
import time

from check_metro import Handler, seed, lan, sync_playwright, expect
import metro_city
import metro_network


def populate(path):
    token = seed(lan, path)
    with closing(lan.connect(path)) as db, db:
        for slot in (1, 2, 3):
            state = metro_city.new_city(dict(mode="sandbox" if slot==3 else "business"), 11)
            metro_network.edit(state,dict(action="line",stops=[0,1],cars=2,count=2))
            state.update(run="lab"+str(slot),day="2026-12-20",cash=300 if slot==1 else 90,tech=int(slot==1))
            db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                       ("benchmark",slot,1,json.dumps(state),time.time(),"",0,0))
    return token


def check(browser,base,token,args):
    context=browser.new_context(viewport=dict(width=390,height=844),has_touch=True)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    page.set_default_timeout(9000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    panel=page.locator(".mc-dialog[open] .mc-lab")
    action=panel.locator(".mc-lab-action")
    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()
    def load(slot):
        if page.url=="about:blank":
            page.goto(base+"/#metro")
        else:
            page.reload()
        tap("archive")
        page.locator(f'dialog [data-m="load:{slot}"]').tap()
        expect(page.locator(".mc-hud")).to_be_visible()
        tap("research")
        expect(panel).to_be_visible()
    def snap(label):
        assert page.locator(".mc-dialog").evaluate("n=>n.scrollWidth<=n.clientWidth")
        if args.output:
            args.output.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(args.output/(label+".png")))
    try:
        load(1)
        expect(panel).to_contain_text("共增加 12 个座位")
        expect(action).to_contain_text("研发后剩 150 资金 · 0 技术")
        snap("mobile")
        tap("tech:1")
        expect(action).to_contain_text("查看大容量车辆")
        expect(panel.locator("[data-m^='develop:']")).to_have_count(0)
        action.locator("button").tap()
        expect(panel).to_contain_text("资金 300")
        tap("develop:0")
        expect(panel.locator(".mc-lab-title")).to_contain_text("1 级已生效")
        expect(panel).to_contain_text("资金 150")
        expect(action).to_contain_text("还差 110 资金、1 技术")
        expect(panel).to_contain_text("共增加 8 个座位")
        tap("undoResearch:0")
        expect(panel).to_contain_text("资金 300")
        expect(panel).to_contain_text("0 / 28")
        tap("develop:0")
        expect(panel.locator(".mc-lab-title")).to_contain_text("1 级已生效")
        tap("tech:1")
        expect(action).to_contain_text("还差 1 技术")
        expect(action.locator("button")).to_be_disabled()
        tap("dismiss")
        tap("undoBuild")
        expect(page.locator('[data-m="redoBuild"]')).to_be_visible()
        tap("redoBuild")
        expect(page.locator('[data-m="undoBuild"]')).to_be_visible()
        load(1)
        expect(panel).to_contain_text("1 / 28")
        expect(panel.locator("h3")).to_have_text("精准调度")
        tap("topic:1")
        tap("tech:0")
        expect(panel).not_to_contain_text("撤回本次研发")
        tap("dismiss")
        tap("speed:1")
        tap("research")
        expect(page.locator('[data-m="speed:0"]')).to_have_class("active")
        expect(panel).to_contain_text("还差 1 技术")
        page.set_viewport_size(dict(width=1024,height=768))
        load(2)
        expect(action).to_contain_text("还差 60 资金、1 技术")
        expect(action.locator("button")).to_be_disabled()
        tap("topic:2")
        snap("tablet")
        page.set_viewport_size(dict(width=1366,height=820))
        load(3)
        expect(action).to_contain_text("免费研发")
        for index,keys in enumerate(((0,1,8,9,20,21),(2,3,10,11,12,13,22,23),
                                     (4,5,14,15,24,25),(6,7,16,17,18,19,26,27))):
            panel.locator(".mc-topics button").nth(index).tap()
            for key in keys:
                tap("tech:"+str(key))
                for rank in range(1,4):
                    tap("develop:"+str(key))
                    expect(panel.locator(".mc-lab-title")).to_contain_text(f"{rank} 级已生效")
                    if key==0 and rank==2:
                        snap("upgrade")
                        tap("undoResearch:0")
                        expect(panel.locator(".mc-lab-title")).to_contain_text("1 级已生效")
                        tap("develop:0")
                        expect(action).to_contain_text("升至 3 级")
                    if key==23 and rank==2:
                        snap("desktop")
                expect(action).to_contain_text("已达最高等级")
                expect(panel.locator("[data-m^='develop:']")).to_have_count(0)
        expect(panel).to_contain_text("28 / 28")
        expect(panel).to_contain_text("全城技术已全部满级")
        page.set_viewport_size(dict(width=375,height=667))
        load(3)
        expect(panel).to_contain_text("84 / 84")
        snap("complete")
        assert not errors,errors
        print(args.channel,"OK research, costs, undo/redo, reload, sandbox, all 28 technologies at 3 ranks")
    except Exception:
        print(ascii(page.locator("body").inner_text()[-900:]),errors)
        raise
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"research.sqlite3"
        token=populate(server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel)
                check(browser,"http://"+host,token,args)
                browser.close()
        finally:
            server.shutdown()
