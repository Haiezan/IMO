"""Real family login session, WebGL, touch and race checks. No production account."""

import argparse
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


def check(browser, base, token, args):
    touch = args.touch
    ctx = browser.new_context(
        viewport=dict(width=1024 if touch else 1366, height=768),
        has_touch=touch,
        **(
            dict(record_video_dir=str(args.output), record_video_size=dict(width=1366, height=768))
            if args.video
            else {}
        ),
    )
    ctx.add_cookies([dict(url=base, name=lan.COOKIE + "_student", value=token)])
    page = ctx.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda e: errors.append(e.stack))
    page.on("console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None)
    page.on("response", lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=str(args.output / (name + ".png")))

    def click(a):
        b = page.locator('[data-ski="' + a + '"]').first
        b.tap() if touch else b.click()

    def wait(ms):
        page.wait_for_timeout(ms)

    def frames(seconds):
        data = page.evaluate(
            """s=>new Promise(resolve=>{
          const times=[],start=performance.now()
          function next(t){
            times.push(t)
            if(t-start<s*1000)requestAnimationFrame(next)
            else resolve([times.length,(times.at(-1)-times[0])/(times.length-1)])
          }
          requestAnimationFrame(next)
        })""",
            seconds,
        )
        print("rAF", data, round(1000 / data[1], 1), flush=True)

    def start():
        page.goto(base)
        page.locator('nav [data-go="games"]:visible').first.click()
        page.locator('[data-park="open-extreme-skiing"]').click()
        if touch:
            expect(page.locator(".sk-tilt")).to_be_visible()
            click("useTouch")
        expect(page.locator(".sk-home")).to_be_visible()
        print(
            page.evaluate(
                """()=>{const gl=document.querySelector('.ski-game canvas').getContext('webgl2');return [navigator.userAgent,gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL||gl.RENDERER)]}"""
            ),
            flush=True,
        )

    try:
        start()
        if args.duel or args.pair:
            snap("duel-home")
            click("duel")
            click("offline")
            if args.pair:
                click("duelist:-1")
            else:
                page.select_option('[data-opt="opponent"]', "1")
            snap("duel-menu")
            for leg in range(2 if args.pair else 1):
                click("handover" if leg else "go")
                mission = page.locator("#sk-mission")
                expect(mission).to_contain_text(("蓝队" if leg else "橙队") if args.pair else "闪电")
                page.keyboard.down("w")
                wait(4100)
                snap("duel-race" + str(leg))
                if leg:
                    page.keyboard.up("w")
                    wait(3600)
                    page.keyboard.down("w")
                expect(page.locator(".sk-result")).to_be_visible(timeout=270000)
                page.keyboard.up("w")
                expect(page.locator(".sk-rounds>div")).to_have_count(3)
                result = page.locator(".sk-result header").inner_text()
                print(result, page.locator(".sk-rounds").inner_text(), flush=True)
                if not args.pair or leg:
                    assert "获胜" in result or "战平" in result
                else:
                    expect(page.locator('[data-ski="handover"]')).to_be_visible()
                snap("duel-finish" + str(leg))
            click("replay")
            wait(1200)
            click("endReplay")
            click("rematch" if args.pair else "again")
            expect(page.locator("#sk-mission")).to_contain_text("橙队" if args.pair else "闪电")
            click("pause")
            click("home")
        elif args.impacts:
            # Put a single prop on the start straight in this test page only.
            # Use the production physics, timing, rendering and sound paths.
            page.evaluate("""async () => {
              const {Course}=await import('/extreme-skiing/course.js')
              const original=Course.prototype.objects
              Course.prototype.objects=function(n){
                if(n!==0 || !window.fixture)return original.call(this,n)
                const {type,offset,shield}=window.fixture
                const line=[{type,s:25,u:offset-this.center(25),size:1,i:0}]
                if(shield)line.unshift({type:'item',item:3,u:0,s:9})
                return line
              }
            }""")
            for prop, offset, kind in [
                ("pine", 0, "hit"),
                ("rock", 0, "hit"),
                ("rock", 1.34, "graze"),
                ("boulder", 3, "hit"),
                ("gate", -3.4, "pole"),
                ("pine", 0, "shield"),
            ]:
                page.evaluate(
                    "cfg=>{window.fixture=cfg}", dict(type=prop, offset=offset, shield=kind == "shield")
                )
                click("modes")
                click("choose:roam")
                click("go")
                banner = page.locator('.sk-flash[data-impact="' + kind + '"]')
                expect(banner).to_be_visible(timeout=11000)
                print(prop, kind, banner.inner_text(), flush=True)
                wait(65 if kind in ("shield", "pole") else 120)
                snap(prop + "-" + kind)
                if prop == "rock" and kind == "hit" and args.output:
                    for i in range(7):
                        wait(105)
                        snap("roll-" + str(i))
                wait(1460)
                expect(banner).to_have_count(0)
                snap(prop + "-" + kind + "-after")
                click("pause")
                click("home")
        elif touch:
            click("start")
            wait(3700)
            cdp = ctx.new_cdp_session(page)

            def points(names):
                out = []
                for j, name in enumerate(names):
                    rect = page.locator('[data-hold="' + name + '"]').bounding_box()
                    out.append(
                        dict(id=j + 1, x=rect["x"] + rect["width"] / 2, y=rect["y"] + rect["height"] / 2)
                    )
                return out

            cdp.send(
                "Input.dispatchTouchEvent", dict(type="touchStart", touchPoints=points(["right", "jump"]))
            )
            wait(460)
            cdp.send("Input.dispatchTouchEvent", dict(type="touchEnd", touchPoints=[]))
            wait(330)
            snap("tablet")
            frames(2)
            for w, h in [(390, 844), (844, 390), (768, 1024)]:
                page.set_viewport_size(dict(width=w, height=h))
                wait(320)
                snap("touch" + str(w))
                click("pause")
                click("resume")
            click("pause")
            click("home")
            snap("portrait")
            page.set_viewport_size(dict(width=390, height=844))
            wait(300)
            snap("phone")
            click("duel")
            click("offline")
            click("duelist:-1")
            click("go")
            expect(page.locator("#sk-mission")).to_contain_text("橙队")
            snap("phone-duel")
            page.set_viewport_size(dict(width=844, height=390))
            wait(400)
            click("pause")
            click("home")
        elif args.lifecycle:
            click("start")
            wait(3500)
            page.evaluate("""() => {
                const canvas = document.querySelector('.ski-game canvas')
                const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
                canvas.addEventListener('webglcontextrestored', () => window.didRestore = true, {once:true})
                ext.loseContext()
                setTimeout(() => ext.restoreContext(), 500)
            }""")
            expect(page.locator("[data-ski=resume]")).to_be_visible()
            page.wait_for_function("window.didRestore")
            click("resume")
            wait(1700)
            snap("restored")
            click("pause")
            click("home")
            cdp = ctx.new_cdp_session(page)
            for i in range(21):
                page.locator(".sk-home [data-park=home]").click()
                entry = page.locator('[data-park="open-extreme-skiing"]')
                expect(entry).to_be_visible()
                expect(page.locator(".ski-game canvas")).to_have_count(0)
                if i % 5 == 0:
                    wait(300)
                    cdp.send("HeapProfiler.collectGarbage")
                    heap = cdp.send("Runtime.getHeapUsage")["usedSize"]
                    print(
                        "After exit", i, "JS heap bytes", heap, cdp.send("Memory.getDOMCounters"), flush=True
                    )
                if i < 20:
                    entry.click()
                    expect(page.locator(".sk-home")).to_be_visible()
                    wait(300)
                    expect(page.locator(".ski-game canvas")).to_have_count(1)
        elif args.cameras:
            click("gear")
            click("board")
            click("demo")
            wait(840)
            snap("snowboard")
            click("save")
            click("park")
            page.select_option("[data-opt=weather]", "6")
            page.select_option("[data-opt=hour]", "4")
            click("go")
            wait(3800)
            for i in range(4):
                page.keyboard.press("c")
                wait(570)
                snap("camera" + str(i))
            page.keyboard.press("r")
            page.keyboard.press("Escape")
            click("orbit")
            page.mouse.move(660, 400)
            page.mouse.down()
            page.mouse.move(875, 500, steps=4)
            page.mouse.up()
            page.mouse.wheel(0, 120)
            wait(180)
            snap("orbit")
            click("pauseMenu")
            click("resume")
            page.keyboard.down("Space")
            wait(510)
            page.keyboard.up("Space")
            page.keyboard.down("q")
            wait(580)
            snap("grab")
            page.keyboard.up("q")
            wait(1800)
            click("pause")
            click("finish")
            expect(page.locator(".sk-result")).to_be_visible()
            click("home")
            click("rank")
            page.select_option("[data-opt=mode]", "2")
            wait(350)
            page.select_option("[data-opt=metric]", "2")
            wait(350)
            click("personal")
            expect(page.locator(".sk-panel")).to_contain_text("个人历史")
            click("home")
            click("trophies")
            expect(page.locator(".sk-panel")).to_contain_text("1 局")
        elif args.limit:
            click("settings")
            page.check("[data-opt=debug]")
            click("save")
            click("modes")
            click("choose:endless")
            click("go")
            wait(4100)
            for i in range(5):
                frames(10)
                print(page.locator(".ski-game pre").inner_text(), flush=True)
                if i == 2:
                    snap("endless")
            expect(page.locator(".sk-result")).to_be_visible(timeout=16000)
            snap("limit")
            assert "剩余游戏时间" not in page.locator(".sk-ui").inner_text()
            print("Time limit settled the running session", flush=True)
        elif args.scenes:
            click("map")
            click("next")
            click("level:9")
            click("start")
            wait(3200)
            page.keyboard.down("w")
            wait(4150)
            snap("forest")
            page.keyboard.up("w")
            page.keyboard.down("a")
            wait(430)
            snap("spray")
            page.keyboard.up("a")
            wait(2100)
            page.keyboard.down("Space")
            wait(680)
            page.keyboard.up("Space")
            page.keyboard.down("e")
            page.keyboard.down("d")
            wait(435)
            snap("trick")
            page.keyboard.up("d")
            page.keyboard.up("e")
            click("pause")
            click("home")
            click("escape")
            click("go")
            wait(2700)
            page.keyboard.down("s")
            wait(6000)
            snap("avalanche")
            page.keyboard.up("s")
            expect(page.locator(".sk-result")).to_be_visible(timeout=13000)
            snap("rescue")
            click("home")
            click("quiz")
            click("go")
            wait(5700)
            snap("quiz")
            wait(10200)
            click("pause")
            click("finish")
            expect(page.locator(".sk-result")).to_be_visible()
            click("home")
            click("gear")
            click("wear:1")
            click("save")
            expect(page.locator(".sk-home")).to_be_visible()
            page.reload()
            expect(page.locator(".sk-home")).to_be_visible()
            click("gear")
            expect(page.locator('[data-ski="wear:1"]')).to_have_class("active")
            click("home")
            for i in range(3):
                page.locator(".sk-home [data-park=home]").click()
                page.locator('[data-park="open-extreme-skiing"]').click()
                expect(page.locator(".sk-home")).to_be_visible()
            for quality in range(4):
                click("settings")
                page.select_option("[data-opt=quality]", str(quality))
                click("save")
                expect(page.locator(".sk-home")).to_be_visible()
            click("modes")
            click("choose:roam")
            click("go")
            wait(4400)
            click("pause")
            click("lift")
            wait(2300)
            click("pause")
            click("again")
            expect(page.locator(".sk-hud")).to_be_visible()
            page.evaluate("window.dispatchEvent(new Event('blur'))")
            expect(page.locator("[data-ski=resume]")).to_be_visible()
            print("scenes, rescue, quiz, reload, equipment, repeat, quality, restart, lift and blur OK")
        elif args.video:
            click("map")
            click("next")
            click("level:9")
            click("start")
            wait(3200)
            page.keyboard.down("w")
            wait(4600)
            page.keyboard.up("w")
            for i in range(5):
                k = ["a", "d"][i % 2]
                page.keyboard.down(k)
                wait(405)
                page.keyboard.up(k)
                wait(1100)
                page.keyboard.down("Space")
                wait(660)
                page.keyboard.up("Space")
                page.keyboard.down("e")
                wait(650)
                page.keyboard.up("e")
                wait(2400)
        else:
            wait(540)
            snap("home")
            click("map")
            wait(320)
            snap("map")
            click("start")
            wait(920)
            snap("summit")
            wait(2300)
            page.keyboard.down("w")
            frames(5)
            snap("run")
            page.keyboard.up("w")
            page.keyboard.down("d")
            wait(420)
            snap("turn")
            page.keyboard.up("d")
            wait(500)
            snap("jump")
            click("pause")
            snap("pause")
            click("resume")
            if args.full:
                page.keyboard.down("w")
                expect(page.locator(".sk-result")).to_be_visible(timeout=270000)
                wait(650)
                snap("result")
                print(page.locator(".sk-result").inner_text(), flush=True)
                click("replay")
                wait(900)
                click("endReplay")
                click("home")
            else:
                click("pause")
                click("home")
            click("gear")
            wait(380)
            snap("gear")
            click("home")
            click("settings")
            page.select_option("[data-opt=quality]", "1")
            click("save")
            click("map")
            click("prev")
            click("level:26")
            click("start")
            wait(7600)
            snap("aurora")
            click("pause")
            click("home")
            page.locator(".sk-home [data-park=home]").click()
            expect(page.locator('[data-park="open-extreme-skiing"]')).to_be_visible()
        assert not errors, errors[:4]
        print("Browser checks passed", flush=True)
    except Exception:
        print(errors, page.locator("body").inner_text()[-500:], flush=True)
        snap("error")
        raise
    finally:
        ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", default="chrome")
    for flag in (
        "touch",
        "full",
        "video",
        "scenes",
        "limit",
        "cameras",
        "lifecycle",
        "impacts",
        "duel",
        "pair",
    ):
        parser.add_argument("--" + flag, action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(
        ("127.0.0.1", 0), Handler
    ) as server:
        server.database = Path(folder) / "ski.sqlite3"
        token = seed(lan, server.database)
        if args.limit:
            with lan.connect(server.database) as db:
                db.execute("INSERT INTO park_limits VALUES('benchmark',1)")
            db.close()
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                b = (
                    pw.webkit.launch()
                    if args.channel == "webkit"
                    else pw.chromium.launch(channel=args.channel)
                )
                check(b, "http://" + host, token, args)
                b.close()
        finally:
            server.shutdown()
