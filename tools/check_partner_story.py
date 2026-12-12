"""Play through the expedition using only touch controls on a disposable LAN server."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import re
import tempfile
import threading

from check_partner_ui import seed


def play(browser, url, cookie, token, branch, images):
    from playwright.sync_api import expect

    with browser.new_context(viewport={"width": 1024, "height": 768}, has_touch=True,
                             is_mobile=True, service_workers="block") as context:
        context.add_cookies([dict(name=cookie, value=token, url=url)])
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: errors.append((r.status, r.url))
                if r.status >= 400 and "/api/game" in r.url else None)
        page.set_default_timeout(25000)

        def save(name):
            if images:
                page.screenshot(path=images / f"story-{branch}-{name}.png")

        def tap(selector):
            page.locator(selector).first.tap()

        def choice(label):
            page.locator(".pq-options").get_by_role("button", name=label, exact=True).tap()

        def arrive(task, place):
            print("Travelling", place, flush=True)
            expect(page.locator(".pq-go strong")).to_contain_text(task, timeout=15000)
            tap(".pq-go")
            expect(page.locator(".pq-use")).to_contain_text(place, timeout=45000)
            expect(page.locator(".pq-go span")).to_contain_text("点此互动")
            tap(".pq-use")

        try:
            page.goto(url + "/#games")
            tap("[data-park=open-expedition]")
            tap("[data-park=isles]")
            tap("[data-pi=control][data-val=auto]")
            tap("[data-pi=start]")
            arrive("守桥人", "守桥人")
            choice("交给我们")
            arrive("星籽", "星籽")
            arrive("晨露", "泉眼")
            choice("换潮沫獭潜水")
            arrive("救出", "冰晶牢笼")
            choice("换焰尾狐融冰")
            arrive("风向", "风向仪")
            clue = page.locator(".pq-dialog p").inner_text()
            start = re.search("正指向(.)方", clue).group(1)
            turn = 1 if "向右" in clue else -1
            choice("北东南西"[("北东南西".index(start) + turn) % 4])
            arrive("航线", "守风人")
            sun = branch == "sun"
            choice("走日航线" if sun else "走月航线")
            locks = [("日轮", "日之闸"), ("月轮", "月之闸")]
            if not sun:
                locks.reverse()
            arrive(*locks[0])
            expect(page.locator(".pq-go strong")).to_contain_text(locks[1][0])
            tap(".pi-tools [data-pi=options]")
            tap("[data-pi=camp]")
            page.reload()
            tap("[data-park=isles]")
            expect(page.locator("[data-pi=start]").first).to_contain_text("继续旅程", timeout=20000)
            tap("[data-pi=start]")
            arrive(*locks[1])
            arrive("三声钟", "三声钟")
            for beat in ("短短长" if sun else "长短短"):
                choice(beat + "音")
            arrive("守卫", "钟楼守卫")
            choice("进入倒影，挑战守卫")
            expect(page.locator("[data-pa=control]")).to_contain_text("自动", timeout=15000)
            expect(page.locator(".pa-result")).to_be_visible(timeout=145000)
            expect(page.locator(".pa-prize")).not_to_contain_text("正在保存", timeout=15000)
            print(page.locator(".pa-result").inner_text(), flush=True)
            save("result")
            expect(page.locator(".pa-prize")).to_contain_text("重鸣星钟")
            tap("[data-pa=finish]")
            choice("继续探索支线")
            arrive("宝箱", "弹跳宝箱")
            arrive("迷路", "迷路的磁羽鸮")
            choice("带它回塔")
            arrive("护送", "送回磁羽鸮")
            expect(page.locator(".pq-go strong")).to_contain_text("完成远征")
            tap(".pq-map")
            save("journal")
            choice("完成远征，返回营地")
            tap("[data-pi=tab][data-val=records]")
            expect(page.locator(".pi-page")).to_contain_text("钟楼守卫 · 胜")
            save("records")
            assert not errors, errors
        except Exception:
            save("failed")
            print(page.locator(".pi-root").all_inner_texts(), errors, flush=True)
            raise


def main():
    import lan
    from playwright.sync_api import sync_playwright

    parser = argparse.ArgumentParser()
    parser.add_argument("--branch", choices=["sun", "moon"], default="sun")
    parser.add_argument("--images", type=Path)
    args = parser.parse_args()
    if args.images:
        args.images.mkdir(exist_ok=True, parents=True)

    class Handler(lan.Handler):
        def log_message(self, *args):
            pass

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.database = Path(folder) / "story.db"
        token = seed(lan, server.database)
        with closing(lan.connect(server.database)) as db, db:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       ("benchmark", "draw:3:1", "1", json.dumps("pokemon-25")))
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw:
                with pw.chromium.launch(channel="chrome") as browser:
                    play(browser, "http://" + host, lan.COOKIE + "_student", token,
                         args.branch, args.images)
            with closing(lan.connect(server.database)) as db:
                state = json.loads(db.execute(
                    "SELECT state FROM partner_profiles WHERE owner='benchmark'").fetchone()[0])
                assert "expedition" not in state["runs"]
                assert {"grass", "ice", "thunder", "rock"} <= set(state["roster"])
                assert {"chest", "owl", "crown"} <= set(state["discoveries"])
                assert len(state["history"]) == 1
                assert db.execute("SELECT count(*) FROM partner_tickets").fetchone()[0] == 1
                print(args.branch, "passed", state["flags"], "shards", state["shards"])
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
