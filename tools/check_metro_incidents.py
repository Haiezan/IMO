"""Touch an incident, dispatch a spare, and check pass-through on an isolated server."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
import time

from check_metro import Handler, seed, lan, sync_playwright, expect
from check_metro_sound import OBSERVE
import metro_city
import metro_network
import metro_sim


def populate(path):
    token = seed(lan, path)
    s = metro_city.new_city(dict(mode="business", city="广州"), 11)
    metro_network.edit(s, dict(action="line", stops=[0,2,1,3], loop=True, count=2, directions=[1,-1]))
    for _ in range(15):
        metro_sim.tick(s)
    with closing(lan.connect(path)) as db, db:
        for slot, name in enumerate(("列车故障", "车站关闭", "列车故障"), 1):
            s.update(run="dispatch"+str(slot), day="2026-12-19",
                     event=dict(name=name, stop=1, line=1, until=38, kind=None))
            if slot == 3:
                s.update(events=True, nextEvent=31, event=None, forced=name)
            db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                       ("benchmark", slot, 1, json.dumps(s), time.time(), "", 0, 0))
    return token


def check(browser, base, token, args):
    context = browser.new_context(viewport=dict(width=768,height=1024), has_touch=True)
    context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
    page = context.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    header = page.locator(".mc-signal")
    panel = page.locator(".mc-response")

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    def act(name, button):
        with page.expect_response(lambda r:r.url.endswith("/api/game") and
                                  r.request.post_data_json.get("action")==name) as reply:
            tap(button)
        return reply.value.json()["city"]

    def load(slot):
        page.goto(base+"/#metro")
        tap("archive")
        with page.expect_response(lambda r:r.url.endswith("/api/game") and
                                  r.request.post_data_json.get("action")=="load") as reply:
            page.locator(f'.mc-dialog [data-m="load:{slot}"]').tap()
        return reply.value.json()["city"]

    def snap(name):
        page.wait_for_timeout(350)
        if args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(args.output/(name+".png")))

    try:
        original = load(1)
        expect(header).to_contain_text("维修 23s")
        if args.channel=="chrome":
            tap("scene")
            expect(page.locator(".mc-scene canvas")).to_be_visible()
            snap("beacon")
        header.tap()
        expect(page.locator(".mc-scene")).to_have_count(0)
        expect(panel).to_contain_text("1 号车停驶")
        snap("fault")
        relief = act("relief","relief")
        assert relief["fleet"]==original["fleet"]-1
        expect(panel.locator('[data-m="relief"]')).to_be_disabled()
        repair = act("repair","repair")
        assert repair["cash"]==original["cash"]-90
        expect(header).to_contain_text("维修 8s")
        snap("relief")
        page.reload()
        restored = load(1)
        assert restored["fleet"]==relief["fleet"] and restored["event"]==repair["event"]
        act("clock","speed:8")
        expect(header).to_be_hidden()
        expect(page.locator(".mc-toast")).to_contain_text("备用车已归还")
        assert act("clock","speed:0")["fleet"]==original["fleet"]
        tap("menu")
        page.set_viewport_size(dict(width=390,height=844))
        closed = load(2)
        page.evaluate(OBSERVE)
        expect(header).to_contain_text("车站关闭")
        header.tap()
        expect(panel).to_contain_text("受影响 "+str(closed["incident"]["affected"])+" 人")
        snap("closed")
        header.tap()
        expect(panel).to_be_hidden()
        if args.channel=="chrome":
            with page.expect_response(lambda r:"closure-zh.mp3" in r.url) as audio:
                act("clock","speed:1")
            assert audio.value.ok
            page.wait_for_function("calls.length===1")
            page.evaluate("()=>calls[0].addEventListener('ended',()=>window.finishedPA=true)")
            # Trains cross the closed platform on ticks 19 and 20.
            page.wait_for_function("window.finishedPA")
            assert page.evaluate("calls.length") == 1
        else:
            act("clock","speed:1")
            page.wait_for_timeout(5500)
        passing = act("clock","speed:0")
        assert passing["event"]["passed"]>=20
        snap("passing")
        act("clock","speed:8")
        expect(header).to_be_hidden()
        expect(page.locator(".mc-toast")).to_contain_text("已重新开放")
        act("clock","speed:0")
        tap("menu")
        page.set_viewport_size(dict(width=1024,height=768))
        load(3)
        act("clock","speed:8")
        expect(header).to_contain_text("预告")
        header.tap()
        expect(header).to_contain_text("维修")
        expect(page.locator('[data-m="speed:1"]')).to_have_class("active")
        snap("slowed")
        act("relief","relief")
        expect(panel).to_contain_text("备用车正在接班")
        expect(page.locator('[data-m="speed:1"]')).to_have_class("active")
        assert act("clock","speed:0")["event"]["relief"]
        assert not errors,errors
        print(args.channel, "OK fault, relief, repair, resume, recovery, closure, slowdown")
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--output", type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"incidents.sqlite3"
        token=populate(server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel)
                check(browser,"http://"+host,token,args)
                browser.close()
        finally:
            server.shutdown()
