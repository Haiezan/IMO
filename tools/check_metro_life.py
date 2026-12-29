"""Exercise a pre-profile save and a mature city through the family game UI."""
import argparse
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import time

from check_metro import Handler, seed, lan, sync_playwright, expect
import metro_city as city
import metro_network as net
import metro_sim as sim


def populate(path):
    with sqlite3.connect(path) as db:
        for slot in (1,2):
            s=city.new_city(dict(mode="sandbox",terrain="plain",size=12,rate=90),15)
            s.update(run="life"+str(slot),day="2026-12-28")
            for stops in ([0,1,2,3,4,5],[7,1,6,8,9,10]):
                net.edit(s,dict(action="line",stops=stops,count=3))
            routes=None
            for _ in range(199 if slot==1 else 57):
                routes=sim.tick(s,routes)
            if slot==2:
                del s["urban"]
                for p in s["places"]:
                    del p["urban"]
                for groups in [s["wait"]]+[t["riders"] for l in s["lines"] for t in l["trains"]]:
                    for g in groups:
                        g[9].pop("role",None)
            db.execute("INSERT INTO metro_cities VALUES('benchmark',?,1,?,?,'',0,0)",
                       (slot,json.dumps(s),time.time()))


def check(browser,base,token,args):
    for width,height,slot in ((1050,740,1),(390,844,2)):
        context=browser.new_context(viewport=dict(width=width,height=height),has_touch=True)
        context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
        page=context.new_page()
        page.set_default_timeout(10000)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))

        def tap(key):
            page.locator(f'[data-m="{key}"]:visible').first.tap()

        def snap(name):
            assert page.locator(".mc-dialog").evaluate("d=>d.scrollWidth<=d.clientWidth+1")
            if args.output:
                args.output.mkdir(exist_ok=True,parents=True)
                page.screenshot(path=str(args.output/f"{name}-{width}.png"))

        try:
            page.goto(base+"/#metro",timeout=45000)
            tap("archive")
            tap("load:"+str(slot))
            if slot==2:
                tap("speed:4")
                page.wait_for_timeout(1850)
            tap("more")
            page.locator('dialog [data-m="life:people"]').tap()
            expect(page.locator(".mc-life-row")).to_have_count(9)
            expect(page.locator(".mc-life")).to_contain_text("商务旅客")
            snap("people")
            tap("life:city")
            expect(page.locator(".mc-life-map circle")).to_have_count(12)
            expect(page.locator(".mc-life")).to_contain_text("观察起点 · "+("57" if slot==2 else "0")+" 秒")
            expect(page.locator(".mc-life")).to_contain_text("上下车")
            snap("city")
            tap("life:before")
            expect(page.locator(".mc-life-key")).to_contain_text("起步 12")
            tap("life:people")
            location=page.locator('.mc-life-row button').first
            name=location.inner_text().split(" ›")[0]
            location.tap()
            expect(page.locator(".mc-info")).to_contain_text(name)
            expect(page.locator(".mc-info .mc-tags span").first).to_be_visible()
            assert not errors,errors
            print(width,"OK passenger profiles, observation baseline, migration and station focus")
        finally:
            context.close()



if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--output", type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"life.sqlite3"
        token=seed(lan,server.database)
        populate(server.database)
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
