"""Two independent students play a live match on a disposable family server."""
import argparse
from contextlib import closing, ExitStack
import hashlib
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import tempfile
import threading
import time

from check_partner_ui import seed


def students(lan, path):
    first, second = seed(lan, path), secrets.token_urlsafe(32)
    with closing(lan.connect(path)) as db, db:
        db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,3)",
                   ("friend", "好友同学", b"", b""))
        db.execute("INSERT INTO sessions VALUES(?,?,?)",
                   (hashlib.sha256(second.encode()).hexdigest(), "friend", int(time.time()) + 3600))
        db.execute("INSERT INTO login_streaks SELECT 'friend',day,streak FROM login_streaks WHERE owner='benchmark'")
        db.execute("INSERT INTO progress SELECT 'friend',name,stamp,value FROM progress WHERE owner='benchmark'")
        for owner in ("benchmark", "friend"):
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       (owner, "draw:3:1", "1", json.dumps("pokemon-25")))
    return first, second


def check(browser, url, cookie, students, images):
    from playwright.sync_api import expect

    with ExitStack() as stack:
        pages, rooms, errors = [], [None, None], []
        latest = [None, None]

        def listen(side, response):
            request = response.request
            if not request.url.endswith("/api/game") or request.method != "POST":
                return
            if request.post_data_json.get("op") != "partnerLive":
                return
            if response.ok:
                latest[side] = response
            else:
                errors.append((side, request.post_data_json.get("cmd"), response.status))

        def read_rooms():
            # Consume response bodies only while their documents are active.
            for side, response in enumerate(latest):
                if response:
                    latest[side] = None
                    rooms[side] = response.json().get("room")

        for side, token in enumerate(students):
            tablet = side == 1
            width, height = (1024, 768) if tablet else (1366, 800)
            ctx = stack.enter_context(browser.new_context(viewport=dict(width=width, height=height),
                has_touch=tablet, is_mobile=tablet, service_workers="block"))
            ctx.add_cookies([dict(name=cookie, value=token, url=url)])
            page = ctx.new_page()
            page.on("pageerror", lambda e, i=side: errors.append((i, str(e))))
            page.on("response", lambda r, i=side: listen(i, r))
            page.set_default_timeout(60000)
            page.goto(url + "/#games", wait_until="domcontentloaded", timeout=90000)
            page.locator("[data-park=open-duel]").first.wait_for(state="visible")
            pages.append(page)
        host, guest = pages

        def press(page, selector):
            loc = page.locator(selector + ":visible").first
            loc.tap() if page == guest else loc.click()

        def enter(page):
            page.locator("[data-park=open-duel],[data-park=isles]").first.wait_for(state="visible")
            if not page.locator("[data-park=isles]").is_visible():
                press(page, "[data-park=open-duel]")
            press(page, "[data-park=isles]")
            press(page, "[data-pi=live]")
            print("opened", pages.index(page), flush=True)

        def capture(name):
            if images:
                for side, page in enumerate(pages):
                    page.screenshot(path=images / f"live-{name}-{side}.png")

        def synced(label, condition, timeout=12):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                read_rooms()
                if all(room and condition(room) for room in rooms):
                    print(label, flush=True)
                    return
                host.wait_for_timeout(50)
            raise AssertionError((label, [r and (r["phase"], r.get("match")) for r in rooms]))

        try:
            enter(host)
            enter(guest)
            press(host, "[data-live=create]")
            code = host.locator(".pl-code").inner_text().strip()
            assert re.fullmatch(r"[0-9]{6}", code)
            guest.locator("input.pl-join").fill(code)
            press(guest, "[data-live=join]")
            synced("two seats", lambda r: r["phase"] == "waiting" and len(r["players"]) == 2)
            assert rooms[0]["id"] == rooms[1]["id"] and [r["side"] for r in rooms] == [0, 1]
            capture("ready")
            for page in pages:
                press(page, "[data-live=ready]")
            for page in pages:
                expect(page.locator(".pa-stage")).to_be_visible()
            synced("start", lambda r: r["phase"] == "running" and r["match"]["time"] > .05)
            host.keyboard.down("KeyD")
            try:
                synced("approach", lambda r: r["match"]["players"][0]["x"] >= .65)
            finally:
                host.keyboard.up("KeyD")
            host.wait_for_timeout(350)
            press(host, "[data-pa=attack]")
            synced("damage", lambda r: r["match"]["players"][1]["team"][0]["hp"] <
                   r["match"]["players"][1]["team"][0]["maxHp"])
            press(guest, "[data-pa=swap]")
            synced("relay", lambda r: r["match"]["players"][1]["active"] == 1)
            capture("battle")
            press(guest, "[data-pi=options]")
            synced("paused", lambda r: r["phase"] == "paused")
            before = rooms[0]["match"]["time"]
            guest.wait_for_timeout(700)
            read_rooms()
            assert all(r["match"]["time"] == before for r in rooms)
            guest.reload()
            latest[1] = rooms[1] = None
            enter(guest)
            press(guest, "[data-live=resume]")
            synced("reconnected", lambda r: r["phase"] == "running" and r["match"]["time"] > before)
            assert all(r["match"]["players"][1]["active"] == 1 for r in rooms)
            press(guest, "[data-pi=options]")
            press(guest, "[data-live=leave]")
            press(guest, "[data-live=confirm]")
            synced("settled", lambda r: r["phase"] == "done" and r["match"]["result"] ==
                   {"reason": "left", "winner": 0})
            expect(host.locator(".pa-result")).to_contain_text("对手已认输")
            expect(guest.locator(".pa-result")).to_contain_text("你已认输")
            capture("result")
            for page in pages:
                press(page, "[data-pa=finish]")
                expect(page.locator("[data-pi=live]")).to_be_visible()
            assert not errors, errors
        except Exception:
            capture("failure")
            print([page.locator(".pi-root").all_inner_texts() for page in pages], errors, flush=True)
            raise


def main():
    import lan
    from playwright.sync_api import sync_playwright

    parser = argparse.ArgumentParser()
    parser.add_argument("--images", type=Path)
    args = parser.parse_args()
    if args.images:
        args.images.mkdir(exist_ok=True, parents=True)

    class Handler(lan.Handler):
        def log_message(self, *args):
            pass

    class Server(ThreadingHTTPServer):
        # Two separate Chrome connection pools already exceed the default five.
        request_queue_size = 64

    with tempfile.TemporaryDirectory() as folder, Server(("127.0.0.1", 0), Handler) as server:
        server.database = Path(folder) / "live.db"
        tokens = students(lan, server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
                check(browser, "http://" + host, lan.COOKIE + "_student", tokens, args.images)
            with closing(lan.connect(server.database)) as db:
                assert db.execute("SELECT phase FROM partner_live_rooms").fetchall() == [("done",)]
                assert db.execute("SELECT owner FROM progress WHERE name GLOB 'gamecost:*:live-*' ORDER BY owner"
                                  ).fetchall() == [("benchmark",), ("friend",)]
                assert db.execute("SELECT count(*) FROM partner_badges").fetchone()[0] == 0
                print("Two students passed, one ticket per student.")
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
