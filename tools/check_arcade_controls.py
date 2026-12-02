"""Verify precision flight and automatic construction floors via the LAN park."""
import argparse
import json
import sys
import tempfile
import threading
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from measure_studio import seed
from check_skyline_district import place_floor, skyline_receipt

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
import paper_flight
import skyline
from playwright.sync_api import expect, sync_playwright


def build_eight_floors(page, receipt):
    root = page.locator(".sky-game")
    manual_controls = root.locator("[data-rig],[data-carry],[data-replace],[data-sky^='supply-']")
    for number in range(1, 9):
        previous = receipt["city"]["run"]
        expect(manual_controls).to_have_count(0)
        assert previous["offer"] == [] and (previous["dropTicks"], previous["driftTime"]) == (27, .09)
        receipt = place_floor(page, receipt)
        run = receipt["city"]["run"]
        assert len(run["floors"]) == len(run["log"]) == number
        installed = run["floors"][-1]["card"]
        assert installed == previous["nextCard"] == run["log"][-1]["card"]
        if number in (4, 8):
            assert installed == {4: "brace", 8: "damper"}[number] and run[installed] > 0
        if number == 4:
            root.locator('[data-sky="pause"]').click()
            expect(root.locator('[data-sky="drop"]')).to_be_disabled()
            root.locator('[data-sky="town"]').click()
            receipt = skyline_receipt(page, "skyResume", root.locator('[data-sky="resume"]').click)
            resumed = receipt["city"]["run"]
            assert resumed["id"] == run["id"] and resumed["floors"] == run["floors"]
            assert resumed["nextCard"] == run["nextCard"]
    expect(manual_controls).to_have_count(0)
    expect(root.locator('[data-sky="drop"]')).to_be_enabled()


def exercise(page):
    page.locator('nav [data-go="games"]:visible').first.click()
    expect(page.locator('[data-park="open-flight"]')).to_be_visible()
    loaded = lambda file: page.evaluate("(name)=>performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname.endsWith('/'+name))",file)
    assert not loaded("paper-flight.js") and not loaded("skyline.js")
    page.locator('[data-park="open-flight"]').click()
    expect(page.locator(".flight-stage canvas")).to_be_visible()
    assert loaded("paper-flight.js") and not loaded("skyline.js")
    # Exercise actual key events and canvas fixed steps with a known input trace.
    # Only the flight animation frame is stepped manually. The server runs its
    # own clock, validates elapsed time and recomputes the track as usual.
    page.evaluate("""() => {
      const realRAF = window.requestAnimationFrame, base = performance.now();
      let now = base, frame;
      const pen=CanvasRenderingContext2D.prototype, ellipse=pen.ellipse;
      pen.ellipse=function(x,y,rx,ry,...rest){
        if(rx===8 && this.canvas.closest('.flight-stage'))window.firstRingHeight??=ry;
        return ellipse.call(this,x,y,rx,ry,...rest);
      };
      window.requestAnimationFrame = cb => {
        if(cb.name !== 'frame')return realRAF.call(window,cb);
        frame=cb;return -1;
      };
      Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
      window.stepFlight = (count,taps=[]) => {
        const canvas=document.querySelector('.flight-stage canvas');
        for(let t=0;t<count;t++){
          if(taps.includes(t))canvas.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}));
          now+=8.33335;frame(now);
        }
      };
      window.restoreClock = () => {window.requestAnimationFrame=realRAF;delete performance.now;pen.ellipse=ellipse;};
    }""")
    with patch("paper_flight.secrets.randbelow",return_value=138840), patch.dict(paper_flight.RULES,precisionFraction=.18):
        page.locator(".flight-primary").click()
        expect(page.locator(".flight-pause")).to_be_visible()
    page.wait_for_timeout(7100)
    page.evaluate("stepFlight(880,[72,154,237,321,403,480,563,645,687,762])")
    assert abs(page.evaluate("firstRingHeight") - paper_flight.RULES_V1["gap"]*.18) < 1e-8
    expect(page.locator(".flight-loot")).to_contain_text("连续穿心 4 门")
    page.evaluate("stepFlight(90)")
    expect(page.locator(".flight-primary")).to_have_text("再飞一次")
    expect(page.locator(".flight-panel p")).to_contain_text("本段穿心 4 门，最长连穿 4 门。落到地面")
    expect(page.locator(".flight-personal")).to_contain_text("连续穿心 4 门")
    page.evaluate("restoreClock()")
    page.locator('.flight-stage [data-park="home"]').click()
    page.locator('[data-park="open-skyline"]').click()
    page.locator('[data-sky="mode-district"]').click()
    assert loaded("skyline.js")
    requests = []
    def watch_game(request):
        if request.url.endswith("/api/game"):
            requests.append(request.post_data_json)
    page.on("request", watch_game)
    district = skyline_receipt(page, "skyResume", page.locator('[data-sky="resume"]').click)
    assert district["city"]["run"]["nextCard"] == "brace"  # Old stock is usable immediately.
    build_eight_floors(page, district)
    page.locator('[data-sky="town"]').click()
    page.locator('[data-sky="modes"]').click()
    page.locator('[data-sky="mode-tower"]').click()
    tower = skyline_receipt(page, "skyStart", page.locator('[data-sky="tower-start"]').click)
    build_eight_floors(page, tower)
    assert all(request["op"] != "skySupply" for request in requests)
    drops = [request for request in requests if request["op"] == "skyDrop"]
    assert len(drops) == 16 and all("card" not in request for request in drops)
    page.remove_listener("request", watch_game)
    expect(page.locator('[data-sky="pause"]')).to_be_enabled()
    page.locator('[data-sky="pause"]').click()
    page.locator('[data-sky="town"]').click()
    page.locator('[data-sky="modes"]').click()
    page.locator('.sky-game [data-park="home"]').click()
    expect(page.locator('[data-park="open-skyline"]')).to_be_visible()
    page.locator('[data-park="open-skyline"]').click()
    expect(page.locator('.sky-game')).to_have_attribute('data-sky-view','modes')
    page.locator('.sky-game [data-park="home"]').click()
    page.wait_for_load_state("networkidle")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    args=parser.parse_args()
    class Handler(lan.Handler):
        def log_message(self,*args):
            pass
        def handle(self):
            try:
                super().handle()
            except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):
                # Closing the test browser after it sends a keepalive may close
                # the socket before Chrome reads the final park clock receipt.
                pass
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"arcade.sqlite3"
        token=seed(lan,server.database)
        city=skyline.new_city()
        run=city["run"]=skyline.new_run(1,"old-device",None,False,"")
        run.update(rules=2,inv=["brace","brace","damper"],offer=["brace","damper"],carry=None)
        for key in ("dropTicks","driftTime"):
            run.pop(key)
        with closing(lan.connect(server.database)) as db, db:
            db.execute("INSERT INTO skyline_cities VALUES(?,?,?)",("benchmark",3,json.dumps(city)))
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                try:
                    ctx=browser.new_context(viewport=dict(width=390,height=844),reduced_motion="reduce")
                    ctx.add_cookies([dict(name=lan.COOKIE+"_student",value=token,url="http://"+host)])
                    page=ctx.new_page()
                    errors=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))
                    page.goto("http://"+host)
                    exercise(page)
                    assert not errors,errors
                    print(f"{args.channel} {browser.version}: four precision gates, crash review, saved streak, "
                          "8 district and 8 tower floors, automatic brace and damper, pause and resume passed")
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__=="__main__":
    main()
