"""Run a full private-room game in two browser contexts with a controlled round clock."""
import argparse
from contextlib import closing
import os
from pathlib import Path
import re
import sys
import tempfile
import threading
from unittest.mock import patch

from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import guess_rooms
import lan


class Quiet(lan.Handler):
    def log_message(self, *args):
        pass


def exercise(browser, base, clock, out):
    errors = []

    def visit(student, width, entry):
        page = browser.new_page(viewport=dict(width=width, height=920), has_touch=True)
        page.set_default_timeout(30000)
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        login = page.request.post(base+"/api/login", headers={"Origin": base},
                                  data=dict(name=student, password="test-game-pass"))
        assert login.ok
        page.goto(base+entry)
        if entry == "/#games":
            page.locator('[data-park="open-draw_guess"]').click()
        expect(page.locator('[data-gg="create"]')).to_be_visible()
        return page

    def click(page, key):
        page.locator(f'[data-gg="{key}"]').first.click()

    def shot(page, name):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), name
        if out:
            page.locator(".guess-game").screenshot(path=out/(name+".png"))

    def mark(page, present):
        page.wait_for_function("""expected => {
          const el=document.querySelector('.dg-board canvas');
          if (!el) return false;
          const pixels=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
          return pixels.some((v,i)=>i%4===0 && v < 80)===expected;
        }""", arg=present)

    def exit_room(page):
        click(page, "leave")
        click(page, "leave")
        expect(page.locator("[data-join]")).to_be_visible()

    a = visit("画家甲", 1320, "/#games")
    b = visit("画家乙", 390, "/#guess")
    shot(b, "phone-home")
    click(a, "create")
    code = a.locator(".gg-code span").inner_text()
    assert re.fullmatch(r"[1-9][0-9]{5}", code)
    b.locator("[name=code]").fill(code)
    b.locator("[data-join] button").click()
    expect(a.locator(".gg-seat")).to_have_count(2)
    click(a, "add")
    expect(b.locator(".gg-seat")).to_have_count(3)
    expect(b.locator("[data-gg=start]")).to_have_count(0)
    shot(b, "phone-room")
    click(a, "remove")
    expect(b.locator(".gg-seat")).to_have_count(2)
    click(a, "start")
    expect(a.locator(".dg-writable")).to_be_visible()
    answer = re.search("「(.*?)」", a.locator(".gg-task").inner_text())[1]
    expect(b.locator("[data-answer]")).to_be_visible()
    expect(b.locator(".dg-writable")).to_have_count(0)
    expect(b.locator(".gg-task")).not_to_contain_text(answer)
    canvas = a.locator(".dg-board canvas")
    box = canvas.bounding_box()
    a.mouse.move(box["x"]+65, box["y"]+60)
    a.mouse.down()
    a.mouse.move(box["x"]+200, box["y"]+155, steps=8)
    a.mouse.up()
    mark(b, True)
    a.locator("[data-dg-tool=undo]").click()
    mark(b, False)
    canvas.tap(position=dict(x=60, y=60))
    mark(b, True)
    b.reload()
    mark(b, True)
    shot(a, "artist")
    shot(b, "phone-guess")
    b.locator("[name=word]").fill(answer)
    b.locator("[data-answer] button").first.click()
    expect(a.locator(".gg-task")).to_contain_text("答案是")
    expect(a.locator(".gg-score strong")).to_have_text(["5","10"])
    clock[0] += 5
    expect(b.locator(".dg-writable")).to_be_visible()
    # Clients poll independently. Wait for the observer to leave the first
    # reveal before looking for ink or advancing the test clock a second time.
    expect(a.locator("[data-answer]")).to_be_visible()
    expect(a.locator(".gg-kicker")).to_contain_text("第 2 / 2 回合")
    mark(a, False)
    b.locator(".dg-board canvas").tap(position=dict(x=60,y=60))
    mark(a, True)
    shot(b, "phone-artist")
    click(b, "pass")
    click(b, "pass")
    expect(a.locator(".gg-kicker")).to_contain_text("即将公布成绩")
    expect(a.locator(".gg-task")).to_contain_text("答案是")
    clock[0] += 5
    expect(a.locator(".gg-podium")).to_contain_text("10 分")
    click(a, "add")
    expect(b.locator(".gg-seat")).to_have_count(3)
    click(a, "start")
    expect(b.locator("[data-answer]")).to_be_visible()
    expect(a.locator(".gg-score strong")).to_have_text(["0","0","0"])
    exit_room(b)
    expect(a.locator(".gg-score")).to_have_count(2)
    exit_room(a)
    click(a, "solo")
    expect(a.locator(".gg-bot")).to_have_count(1)
    click(a, "start")
    expect(a.locator(".dg-writable")).to_be_visible()
    canvas.scroll_into_view_if_needed()
    box = canvas.bounding_box()
    a.mouse.move(box["x"]+50,box["y"]+50)
    a.mouse.down()
    a.mouse.move(box["x"]+175,box["y"]+100,steps=3)
    a.mouse.up()
    expect(a.locator("[data-dg-tool=undo]")).to_be_enabled()
    clock[0] += 7
    expect(a.locator(".gg-feed")).to_contain_text("图形匹配")
    if a.locator(".dg-writable").count():
        click(a, "pass")
        click(a, "pass")
    expect(a.locator(".gg-task")).to_contain_text("答案是")
    clock[0] += 22
    expect(a.locator("[data-answer]")).to_be_visible()
    mark(a, True)
    shot(a, "robot")
    a.locator("[data-word]").first.click()
    expect(a.locator(".gg-feed b")).to_have_count(1)
    clock[0] += 49
    expect(a.locator(".gg-podium")).to_be_visible()
    shot(a, "result")
    exit_room(a)
    a.locator(".guess-game [data-park=home]").click()
    expect(a.locator(".park-library")).to_be_visible()
    assert not errors, errors
    print("Two players, touch, ink sync, undo, reload, scores, replay, mixed play, AI draw/guess and exit passed.")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--channel", choices=["chrome", "msedge", "webkit"], default="chrome")
    args.add_argument("--out", type=Path)
    options = args.parse_args()
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    with (tempfile.TemporaryDirectory() as directory,
          patch.dict(os.environ, MATHATLAS_MAGIC="", MATHATLAS_GUESS="1", MATHATLAS_GUESS_VISION=""),
          lan.lan_tls.FamilyServer(("127.0.0.1", 0), Quiet) as server):
        server.database = Path(directory)/"rooms.sqlite3"
        server.family_growth = server.family_boxes = True
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        clock = [100.]
        server.guess_rooms = guess_rooms.Rooms(lambda: clock[0])
        lan.initialize(server.database)
        with closing(lan.connect(server.database)) as db, db:
            lan.sticker_boxes.initialize(db)
            for name in ("画家甲", "画家乙"):
                lan.insert_student(db, name, "test-game-pass", 3)
            db.execute("INSERT OR REPLACE INTO park_settings VALUES(1,1)")
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as p:
                expect.set_options(timeout=25000)
                browser = p.webkit.launch() if options.channel=="webkit" else p.chromium.launch(channel=options.channel)
                try:
                    exercise(browser, "http://"+host, clock, options.out)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
