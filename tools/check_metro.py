"""Exercise the real family entry, save/restore and touch layouts with a temporary DB."""
import argparse
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
import tempfile
import threading

from measure_studio import seed
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import lan


class Handler(lan.Handler):
    def log_message(self, *args):
        pass


def check(browser, base, token, args, width, height):
    context = browser.new_context(viewport=dict(width=width, height=height), has_touch=width<1200)
    context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/f"{width}-{name}.png"))
    def click(name):
        b = page.locator(f'[data-m="{name}"]:visible').first
        if width < 1200:
            b.tap()
        else:
            b.click()

    def station(i):
        hud = page.locator("canvas").bounding_box()
        z = min(hud["width"]/1000,hud["height"]/660)
        p = data["places"][i]
        xy = (hud["x"]+hud["width"]/2+z*(p["x"]-500), hud["y"]+hud["height"]/2+z*(p["y"]-330))
        if hud["height"] > hud["width"]*1.23:
            z = min(hud["width"]/660,hud["height"]/1000)
            xy = (hud["x"]+hud["width"]/2+z*(330-p["y"]), hud["y"]+hud["height"]/2+z*(p["x"]-500))
        if width < 1200:
            page.touchscreen.tap(*xy)
        else:
            page.mouse.click(*xy)

    try:
        page.goto(base+"/#metro")
        expect(page.locator(".mc-home")).to_be_visible()
        snap("menu")
        with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
            click("tutorial")
        data = res.value.json()["city"]
        expect(page.locator(".mc-stage")).to_be_visible()
        page.wait_for_timeout(550)
        snap("start")
        assert page.evaluate("document.querySelector('.mc-game').scrollWidth<=innerWidth")
        click("theme")
        click("theme")
        page.wait_for_timeout(160)
        snap("night")
        if width==1024 and args.channel=="chrome":
            # Real touch event stream through Chromium, including pointer capture.
            r = page.locator(".mc-world canvas").bounding_box()
            z = min(r["width"]/1000,r["height"]/660)
            cdp = context.new_cdp_session(page)
            def send(kind,k):
                a,b=data["places"][:2]
                point=dict(x=r["x"]+r["width"]/2+z*(a["x"]+(b["x"]-a["x"])*k-500),
                           y=r["y"]+r["height"]/2+z*(a["y"]+(b["y"]-a["y"])*k-330))
                cdp.send("Input.dispatchTouchEvent",dict(type=kind,touchPoints=[] if kind=="touchEnd" else [point]))
            send("touchStart",0)
            for j in range(1,13):
                send("touchMove",j/12)
            send("touchEnd",1)
            cdp.detach()
            page.wait_for_timeout(350)
        else:
            click("newLine")
            station(0)
            station(1)
        click("details")
        snap("draft")
        click("commit")
        expect(page.locator(".mc-task")).to_contain_text("3/10")
        click("speed:4")
        page.wait_for_timeout(3000)
        snap("run")
        click("speed:0")
        page.wait_for_timeout(300)
        click("save")
        expect(page.locator(".mc-toast")).to_contain_text("存档")
        click("menu")
        click("load:"+str(res.value.json()["slot"]))
        expect(page.locator(".mc-task")).to_contain_text("4/10")
        if width==1366 and args.channel=="chrome":
            click("scene")
            expect(page.locator(".mc-scene canvas")).to_be_visible()
            page.wait_for_timeout(900)
            snap("scene")
            page.locator('[data-view="layer"]').click()
            page.locator('[data-view="ground"]').click()
            page.locator('[data-view="follow"]').click()
            click("scene")
            expect(page.locator(".mc-scene")).to_have_count(0)
            click("more")
            click("full")
            page.wait_for_function("!!document.fullscreenElement")
            page.evaluate("document.exitFullscreen()")
        click("more")
        page.locator('dialog [data-m="report"]').click()
        expect(page.locator(".mc-dialog")).to_contain_text("调度建议")
        snap("report")
        click("dismiss")
        if width == 1366:
            click("tools")
            click("edit:1")
            click("details")
            station(2)
            click("details")
            page.locator('[data-field="count"]').select_option("2")
            click("commit")
            expect(page.locator(".mc-task")).to_contain_text("实习")
            click("tools")
            expect(page.locator(".mc-route small")).to_contain_text("2 列")
            click("tools")
            station(0)
            click("expand")
            click("ok")
            expect(page.locator(".mc-task")).to_contain_text("6/10")
            click("newLine")
            for a in (1,2,3,4,5):
                station(a)
            click("undo")
            click("redo")
            click("details")
            click("commit")
            expect(page.locator(".mc-task")).to_contain_text("7/10")
            station(1)
            click("hub")
            click("ok")
            expect(page.locator(".mc-task")).to_contain_text("10/10")
            click("speed:8")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("城市运营报告", timeout=25000)
            snap("tutorial")
            with page.expect_download() as download:
                click("export")
            assert download.value.path().stat().st_size > 10000
            page.locator('dialog [data-m="menu"]').click()
            click("challenge")
            with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
                click("level:1")
            data = res.value.json()["city"]
            expect(page.locator(".mc-stage")).to_be_visible()
            click("newLine")
            for a in (0,2,1,3):
                station(a)
            click("details")
            click("commit")
            expect(page.locator(".mc-build")).to_be_hidden()
            click("speed:8")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("首通奖励已入账",timeout=26000)
            page.wait_for_timeout(500)
            snap("win")
            page.locator('dialog [data-m="menu"]').click()
        else:
            click("menu")
        if width==1366:
            click("sandbox")
            page.locator("select[name=terrain]").select_option("plain")
            with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
                click("free")
            data=res.value.json()["city"]
            expect(page.locator(".mc-stage")).to_be_visible()
            page.wait_for_timeout(160)
            click("newLine")
            station(0)
            station(1)
            saved_slot=res.value.json()["slot"]
            page.reload()
            expect(page.locator(".mc-home")).to_be_visible()
            click("load:"+str(saved_slot))
            expect(page.locator(".mc-build")).to_contain_text("2 站")
            click("details")
            page.locator('[data-field="insert"]').select_option("1")
            station(2)
            click("details")
            page.locator('[data-field="color"]').select_option("4")
            page.locator('[data-field="name"]').fill("环岛")
            page.locator('[data-field="loop"]').check()
            page.locator("details summary").first.click()
            page.locator('[data-height="1"]').select_option("-1")
            click("commit")
            expect(page.locator(".mc-build")).to_be_hidden()
            click("undoBuild")
            expect(page.locator('[data-m="redoBuild"]')).to_be_visible()
            click("redoBuild")
            expect(page.locator('[data-m="undoBuild"]')).to_be_visible()
            click("research")
            click("tech:0")
            expect(page.locator(".mc-toast")).to_contain_text("研发")
            click("more")
            click("study")
            page.fill("#mc-q0","3")
            click("answer:0")
            expect(page.locator(".mc-toast")).to_contain_text("回答正确")
            click("menu")
            click("archive")
            i=saved_slot
            click("rename:"+str(i))
            page.fill("#mc-name","新港")
            click("ok")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("新港")
            click("delete:"+str(i))
            click("ok")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("城市存档")
            expect(page.locator(".mc-dialog[open]")).not_to_contain_text("新港")
            click("dismiss")
        page.locator(".mc-home [data-park=home]").click()
        expect(page.locator('[data-park="open-metro"]')).to_be_visible()
        assert not errors, errors
        print("OK", width,height,flush=True)
    except Exception:
        print(errors,page.locator("body").inner_text()[-600:],flush=True)
        snap("error")
        raise
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path)
    parser.add_argument("--channel",default="chrome")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"city.sqlite3"
        token=seed(lan,server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                for width,height in [(1366,820),(1024,768),(768,1024),(390,844)]:
                    check(browser,"http://"+host,token,args,width,height)
                browser.close()
        finally:
            server.shutdown()
