"""Exercise the game lobby and recover a paper flight using a disposable LAN account."""
import argparse
import json
import statistics
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from measure_studio import seed


def sample_idle(page):
    # The paper flight scene creates this background gradient once per actual paint.
    return page.evaluate("""async () => {
      const proto=CanvasRenderingContext2D.prototype, original=proto.createLinearGradient;
      let paints=0;
      proto.createLinearGradient=function(...args){
        if(this.canvas.closest('.flight-stage') && args.join(',')==='0,0,0,480') paints++;
        return original.apply(this,args);
      };
      const start=performance.now();
      try{
        await new Promise(r=>setTimeout(r,2200));
        return paints*1000/(performance.now()-start);
      }finally{proto.createLinearGradient=original;}
    }""")


def run(browser, url, cookie, token, idle_only):
    from playwright.sync_api import expect
    ctx = browser.new_context(viewport={"width":390,"height":844})
    try:
        ctx.add_cookies([dict(name=cookie,value=token,url=url)])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.locator('nav [data-go="games"]:visible').first.click()
        game = page.locator('[data-park="open-flight"]')
        expect(game).to_be_visible()
        if not idle_only:
            entries = page.locator(".park-entry")
            catalog = entries.evaluate_all("els => els.map(e => e.dataset.park)")
            # Drawing entries depend on family settings. The base library is always available.
            required = {"flag-race", "extreme-skiing", "metro", "skyline", "flight",
                        "chase", "pairs", "maze", "duel", "expedition"}
            assert {"open-" + key for key in required} <= set(catalog)
            assert len(set(catalog)) == len(catalog)
            page.get_by_role("button",name="策略",exact=True).click()
            expect(entries).to_have_count(4)
            expect(page.locator('[data-park="open-flag-race"]')).to_be_visible()
            expect(page.locator('[data-park="open-extreme-skiing"]')).to_have_count(0)
            expect(page.locator('[data-park="open-metro"]')).to_be_visible()
            page.get_by_role("button",name="全部",exact=True).click()
            expect(entries).to_have_count(len(catalog))
            assert entries.evaluate_all("els => els.map(e => e.dataset.park)") == catalog
            expect(page.locator('[data-park="open-extreme-skiing"]')).to_be_visible()
            expect(page.locator('[data-park="open-chase"]')).to_be_visible()
            for width,height in [(1366,900),(768,1024),(390,844)]:
                page.set_viewport_size(dict(width=width,height=height))
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            page.locator(".park-audio-level input").fill("35")
            assert page.evaluate("duelAudio.volume") == 35
        game.click()
        expect(page.locator(".flight-stage canvas")).to_be_visible()
        page.wait_for_timeout(400)
        idle = [round(sample_idle(page),2) for _ in range(3)]
        if not idle_only:
            page.locator(".flight-primary").click()
            page.locator(".flight-pause:visible").click()
            page.reload()
            with page.expect_response(lambda r:r.url.endswith("/api/game") and
                    r.request.post_data_json["op"]=="flightSettle") as settled:
                page.get_by_role("button",name="恢复上次飞行").click()
                expect(page.locator(".flight-pause")).to_be_visible()
            assert settled.value.ok, settled.value.status
            page.evaluate("synchronize()")
            page.wait_for_function("!syncing")
            expect(page.get_by_role("button",name="再飞一次")).to_be_visible(timeout=10000)
            assert not page.evaluate("Object.keys(sessionStorage).some(k=>k.endsWith(':checkpoint'))")
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version,idle_paints_per_second=idle,
                              median=statistics.median(idle),recovery_checked=not idle_only)))
    finally:
        ctx.close()


def check_duel(browser, url, cookie, token):
    from playwright.sync_api import expect
    ctx = browser.new_context(viewport={"width":390, "height":844}, reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie, value=token, url=url)])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.locator('nav [data-go="games"]:visible').first.click()
        page.locator('[data-park="open-duel"]').click()
        page.select_option("#park-level", "hard")
        page.locator('[data-park="start-lesson"]').click()
        expect(page.locator(".duel-guide")).to_contain_text("对手先攻")
        page.locator('[data-park="guard"]').click()
        expect(page.locator(".duel-guide")).to_contain_text("举盾")
        page.locator(".battle-tactics summary").click()
        page.locator('[data-park="pierce"]').click()
        expect(page.locator(".duel-guide")).to_contain_text("抢攻")
        page.reload()
        expect(page.locator(".duel-guide")).to_contain_text("抢攻")
        page.locator(".duel-menu-toggle").click()
        page.locator(".battle-review summary").click()
        expect(page.locator(".battle-review")).to_contain_text("穿过 2 点格挡")
        page.locator(".duel-menu-toggle").click()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        for _ in range(6):
            if not page.locator('[data-park="attack"]').count():
                break
            with page.expect_response(lambda r: r.url.endswith("/api/game") and r.request.post_data_json["op"]=="play"):
                page.locator('[data-park="attack"]').click()
            expect(page.locator("#park")).not_to_have_attribute("aria-busy","true")
        expect(page.locator(".duel-result")).to_contain_text("新徽记 · 穿盾手")
        page.locator('[data-park="dismiss"]').click()
        page.locator('[data-park="open-duel"]').click()
        expect(page.get_by_text("对决徽记 · 1 / 3")).to_be_visible()
        page.select_option("#duel-format", "endurance")
        page.select_option("#park-level", "hard")
        page.locator("#elemental-mode").check()
        page.locator('[data-park="start-ai"]').click()
        expect(page.locator(".battle-round")).to_contain_text("1 / 12")
        for _ in range(12):
            if not page.locator('[data-park="attack"]').count():
                break
            with page.expect_response(lambda r: r.url.endswith("/api/game") and r.request.post_data_json["op"]=="play"):
                page.locator('[data-park="attack"]').click()
            expect(page.locator("#park")).not_to_have_attribute("aria-busy","true")
        with page.expect_response(lambda r: r.url.endswith("/api/game") and r.request.post_data_json["op"]=="start") as replay:
            page.locator('[data-park="repeat-duel"]').click()
        next_game=replay.value.json()["game"]
        assert next_game["level"]=="hard" and next_game["format"]=="endurance" and next_game["terrain"]
        expect(page.locator(".battle-round")).to_contain_text("1 / 12")
        page.locator(".duel-menu-toggle").click()
        page.once("dialog", lambda d: d.accept())
        page.locator('[data-park="leave"]').click()
        expect(page.locator('[data-park="dismiss"]')).to_be_visible()
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version, duel_tutorial=True, round_review=True, persisted_badge=True, replay=True)))
    finally:
        ctx.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument("--idle-only",action="store_true",help="Measure a compatible older build without the new UI checks.")
    parser.add_argument("--puzzles",action="store_true",help="Complete pairs and the two-objective maze, including reloads.")
    parser.add_argument("--skyline-names",action="store_true",help="Check editable building signs and rooftop surprises.")
    parser.add_argument("--name-image",type=Path,help="Screenshot destination for --skyline-names.")
    parser.add_argument("--district",action="store_true",help="Build from zero coins, buy land, deliver, rank and expand.")
    parser.add_argument("--skyline-views",type=Path,metavar="DIR",help="Verify and capture a fresh and an established city at desktop and phone sizes.")
    parser.add_argument("--skyline-modes",action="store_true",help="Build in both Skyline save slots, switch, reload and settle.")
    parser.add_argument("--skyline-compat",action="store_true",help="Run the current client against the archived single-crane host, then upgrade and recover both jobs.")
    parser.add_argument("--mode-images",type=Path,metavar="DIR",help="Save the two choices, three original parcels and tower home during --skyline-modes.")
    parser.add_argument("--duel-only", action="store_true", help="Play the duel tutorial and verify its earned badge.")
    parser.add_argument("--channel",default="chrome",help="Installed Chromium channel or webkit")
    parser.add_argument("--expedition",action="store_true",help="Retry an asset, plan an order, and restore a solo field.")
    parser.add_argument("--loading",action="store_true",help="Measure cold lobby resources across three new contexts.")
    args=parser.parse_args()
    sys.path.insert(0,str(args.root.resolve()))
    import lan
    from playwright.sync_api import sync_playwright

    class Handler(lan.Handler):
        def log_message(self,*args):
            pass

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"park.sqlite3"
        token=seed(lan,server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            import skyline_names
            with patch.object(skyline_names,"suggest",side_effect=lambda facts:dict(source="local",name=skyline_names.local_name(facts))), sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                try:
                    if args.skyline_names:
                        from check_building_names import run_names
                        run_names(browser,"http://"+host,lan.COOKIE+"_student",token,server.database,args.name_image)
                    elif args.expedition:
                        from check_expedition_ui import run_expedition
                        run_expedition(browser,"http://"+host,lan.COOKIE+"_student",token,server.database)
                    elif args.loading:
                        from check_expedition_ui import measure_loading
                        measure_loading(browser,"http://"+host,lan.COOKIE+"_student",token)
                    elif args.duel_only:
                        check_duel(browser,"http://"+host,lan.COOKIE+"_student",token)
                    elif args.skyline_compat:
                        from check_skyline_compat import run_compat
                        run_compat(browser,"http://"+host,lan.COOKIE+"_student",token,server.database)
                    elif args.skyline_modes:
                        from check_skyline_district import run_modes
                        run_modes(browser,"http://"+host,lan.COOKIE+"_student",token,args.mode_images)
                    elif args.skyline_views:
                        from check_skyline_district import capture_streets
                        capture_streets(browser,"http://"+host,lan.COOKIE+"_student",token,server.database,args.skyline_views)
                    elif args.district:
                        from check_skyline_district import run_district
                        run_district(browser,"http://"+host,lan.COOKIE+"_student",token,server.database)
                    elif args.puzzles:
                        from check_puzzles_ui import run_puzzles
                        run_puzzles(browser,"http://"+host,lan.COOKIE+"_student",token,server.database)
                    else:
                        run(browser,"http://"+host,lan.COOKIE+"_student",token,args.idle_only)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
