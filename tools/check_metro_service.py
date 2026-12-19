"""Exercise business warnings and station fixes on an isolated family server."""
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
            s = metro_city.new_city(dict(mode="business", city="广州"), 11)
            if slot != 3:
                metro_network.edit(s, dict(action="line", stops=[0,2,1,3]))
            n = 8 if slot == 3 else 36
            s.update(run="service"+str(slot), day="2026-12-19", t=79 if slot == 3 else 16,
                     happy=21 if slot == 2 else 42, critical=0, nextEvent=120,
                     generated=n, wait=[[0,1,n,1,1,0,0,0,0]])
            s["places"][0]["jam"] = (14,28,0)[slot-1]
            db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                       ("benchmark",slot,1,json.dumps(s),time.time(),"",0,0))
    return token


def check(browser, base, token, args):
    context = browser.new_context(viewport=dict(width=390,height=844), has_touch=True)
    context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    panel = page.locator(".mc-dialog[open] .mc-service-panel")

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    def load(slot):
        if slot == 1:
            page.goto(base+"/#metro")
        else:
            page.reload()
        tap("archive")
        page.locator(f'.mc-dialog [data-m="load:{slot}"]').tap()
        expect(page.locator(".mc-hud")).to_be_visible()

    def paused(label):
        expect(panel).to_contain_text("已自动暂停")
        expect(page.locator('[data-m="speed:0"]')).to_have_class("active")
        for node in (page.locator(".mc-dialog"),page.locator(".mc-stage")):
            assert node.evaluate("n=>n.scrollWidth<=n.clientWidth")
        if args.output:
            args.output.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(args.output/(label+".png")))

    try:
        load(1)
        tap("speed:8")
        paused("warning")
        expect(panel).to_contain_text("西关连续满员")
        expect(panel).to_contain_text("扩容站台")
        expect(page.locator(".mc-service")).to_contain_text("40%")
        tap("serviceStop:0")
        expect(page.locator(".mc-info")).to_contain_text("西关")
        tap("expand")
        with page.expect_response(lambda r:r.url.endswith("/api/game") and
                                  r.request.post_data_json.get("action")=="expand") as reply:
            tap("ok")
        assert not reply.value.json()["city"]["serviceRisks"]["jams"]
        tap("service")
        expect(panel).to_contain_text("0 站满员")
        expect(panel).to_contain_text("最近扣分")
        tap("dismiss")
        page.wait_for_timeout(1100)
        expect(page.locator(".mc-service")).to_contain_text("40%")
        tap("speed:1")
        expect(page.locator(".mc-service")).to_contain_text("41%")
        tap("speed:0")
        load(2)
        paused("reload")
        tap("dismiss")
        tap("speed:8")
        paused("critical")
        expect(panel).to_contain_text("再过 9 个模拟秒")
        expect(page.locator('[data-m="speed:8"]')).to_be_disabled()
        tap("dismiss")
        tap("speed:1")
        expect(panel).to_contain_text("下一秒若再次扣掉同样的分数")
        paused("rescue")
        tap("dismiss")
        tap("speed:1")
        expect(panel).to_contain_text("再过 3 个模拟秒",timeout=15000)
        paused("last")
        page.set_viewport_size(dict(width=1024,height=768))
        load(3)
        tap("speed:8")
        paused("network")
        for text in ("覆盖率 0%","合计 −2","0 站满员","连接未通车街区"):
            expect(panel).to_contain_text(text)
        assert not errors,errors
        print(args.channel,"OK service pause, repair, red countdown, network diagnostics")
    except Exception:
        print(page.locator("body").inner_text()[-800:],errors)
        raise
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"service.sqlite3"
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
