"""Touch-only side quests and v1 resume on an isolated family server."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading

from check_partner_ui import seed


def check(browser, url, cookie, token, images):
    from playwright.sync_api import expect

    with browser.new_context(viewport={"width": 1024, "height": 768}, is_mobile=True,
                             has_touch=True, service_workers="block") as context:
        context.add_cookies([dict(name=cookie, value=token, url=url)])
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("response", lambda r: errors.append((r.status, r.url))
                if r.status >= 400 and "/api/game" in r.url else None)
        page.set_default_timeout(30000)

        def capture(name):
            if images:
                page.screenshot(path=images / f"regions-{name}.png")

        def tap(selector):
            page.locator(selector).first.tap()

        def option(text):
            page.locator(".pq-options").get_by_role("button", name=text, exact=True).tap()

        def task(label):
            expect(page.locator(".pq-go strong")).to_contain_text(label, timeout=15000)

        def arrive(label):
            print("Arriving", label, flush=True)
            expect(page.locator(".pq-use")).to_contain_text(label, timeout=55000)
            expect(page.locator(".pq-go span")).to_contain_text("点此互动")

        def resume():
            tap("[data-park=isles]")
            expect(page.locator("[data-pi=start]").first).to_contain_text("继续旅程", timeout=20000)
            tap("[data-pi=start]")

        def camp():
            tap(".pi-tools [data-pi=options]")
            tap("[data-pi=camp]")
            expect(page.locator("[data-pi=start]").first).to_be_visible()

        try:
            page.goto(url + "/#games")
            tap("[data-park=open-expedition]")
            resume()
            task("三声钟")
            tap(".pq-map")
            capture("journal")
            option("云帆崖 · 断线风筝")
            arrive("断线风筝")
            capture("kite")
            tap(".pq-use")
            option("3 米")
            task("修补风筝")
            tap(".pq-use")
            option("5 米")
            task("风台")
            camp()
            page.reload()
            resume()
            task("风台")
            tap(".pq-go")
            arrive("乘风起跳")
            tap(".pq-jump")
            task("乘风穿过双环")
            capture("glide")
            task("云帆鼯")
            arrive("云帆鼯")
            tap(".pq-use")
            option("邀请云帆鼯同行")
            task("三声钟")
            page.set_viewport_size({"width": 768, "height": 1024})
            tap(".pq-map")
            option("晶辉洞窟 · 分光石板")
            arrive("分光石板")
            tap(".pq-use")
            option("绿光柱")
            task("读石板")
            tap(".pq-use")
            option("赤光柱")
            arrive("赤光柱")
            tap(".pq-use")
            task("蓝光柱")
            camp()
            page.reload()
            resume()
            task("蓝光柱")
            tap(".pq-go")
            arrive("蓝光柱")
            capture("cave")
            tap(".pq-use")
            option("换潮沫獭引光")
            task("棱冠犀")
            tap(".pq-go")
            arrive("棱冠犀")
            capture("crystal")
            tap(".pq-use")
            option("邀请棱冠犀同行")
            task("三声钟")
            tap(".pq-map")
            expect(page.locator(".pq-options")).not_to_contain_text("云帆崖")
            expect(page.locator(".pq-options")).not_to_contain_text("晶辉洞窟")
            tap(".pq-close")
            camp()
            assert not errors, errors
        except Exception:
            capture("failure")
            print(page.locator(".pi-root").all_inner_texts(), errors, flush=True)
            raise


def main():
    import lan
    import partner_game
    from playwright.sync_api import sync_playwright

    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path)
    args = parser.parse_args()
    if args.images:
        args.images.mkdir(exist_ok=True, parents=True)

    class Handler(lan.Handler):
        def log_message(self, *args):
            pass

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.database = Path(folder) / "regions.db"
        token = seed(lan, server.database)
        state = partner_game.fresh()
        for key in ("wind", "crystal"):
            del state["heroes"][key]
        state["flags"] = ["guide", "seed", "dew", "rescue", "beacon", "forkSun", "sluice"]
        state["discoveries"] = state["flags"].copy()
        state["roster"].append("grass")
        state["runs"]["expedition"] = dict(id="isles-test", team=state["team"], mode="explore",
            map="forest", level="easy", control="manual", grade=3,
            saved=dict(v=1, x=-11, z=15, active=0, puzzle=0, variation=2, escort=False, clock=12))
        with closing(lan.connect(server.database)) as db, db:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       ("benchmark", "draw:3:1", "1", json.dumps("pokemon-25")))
            db.execute("INSERT INTO partner_profiles VALUES(?,?,?)",
                       ("benchmark", 7, json.dumps(state)))
            db.execute("INSERT INTO partner_tickets VALUES(?,?,?)", ("benchmark", "old", "isles-test"))
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
                check(browser, "http://" + host, lan.COOKIE + "_student", token, args.images)
            with closing(lan.connect(server.database)) as db:
                result = json.loads(db.execute("SELECT state FROM partner_profiles WHERE owner='benchmark'").fetchone()[0])
                for key in ("roster", "discoveries", "flags", "badges", "heroes"):
                    assert {"wind", "crystal"} <= set(result[key]), key
                assert result["shards"] == 10
                assert result["runs"]["expedition"]["id"] == "isles-test"
                assert db.execute("SELECT count(*) FROM partner_tickets").fetchone()[0] == 1
                print("Regions passed", result["flags"], result["shards"])
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
