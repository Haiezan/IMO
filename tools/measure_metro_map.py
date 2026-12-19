"""Measure actual Metro City canvas draws. Times exclude later GPU composition."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import statistics
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

from check_metro import Handler, lan, seed
from check_metro_business import operate


# Count only callbacks that paint the visible map. A cached network layer can
# have its own context and the surrounding park also schedules animation frames.
OBSERVER = """
{
  const raf=window.requestAnimationFrame, transform=CanvasRenderingContext2D.prototype.setTransform;
  let paint=0;
  CanvasRenderingContext2D.prototype.setTransform=function(...args){
    if(this.canvas.matches('.mc-world>canvas'))paint++;
    return transform.apply(this,args);
  };
  window.timings=[];
  window.requestAnimationFrame=function(cb){
    return raf.call(window,t=>{
      const n=paint,start=performance.now();
      cb(t);
      if(paint!==n)timings.push([start,performance.now()-start]);
    });
  };
}
"""


def measure(browser,base,token):
    page=browser.new_page(viewport={"width":1024,"height":768},device_scale_factor=2,has_touch=True)
    page.context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.set_default_timeout(15000)
    page.add_init_script(OBSERVER)
    page.goto(base+"/#metro")

    def tap(key):
        page.locator(f'[data-m="{key}"]:visible').first.tap()

    tap("load:1")
    page.locator(".mc-world canvas").wait_for()
    page.wait_for_timeout(650)
    tap("speed:1")
    for zoom in (1,1.25**5):
        if zoom>1:
            for _ in range(5):
                tap("in")
        page.wait_for_timeout(750)
        page.evaluate("timings.length=0")
        page.wait_for_timeout(5000)
        rows=page.evaluate("timings")
        assert not errors and len(rows)>1,errors
        assert page.locator('[data-m="speed:1"].active').is_visible()
        durations=sorted(row[1] for row in rows)
        rate=(len(rows)-1)*1000/(rows[-1][0]-rows[0][0])
        print(dict(browser=browser.version,zoom=round(zoom,2),draws=len(rows),
                   draws_per_second=round(rate,2),callback_median_ms=round(statistics.median(durations),2),
                   callback_p95_ms=round(durations[int(.95*len(rows))],2)),flush=True)
    page.close()


def run(channel):
    state=operate()
    state.update(run="atlas-benchmark",day="2026-12-19")
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"city.sqlite3"
        token=seed(lan,server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        with closing(lan.connect(server.database)) as db, db:
            db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                       ("benchmark",1,1,json.dumps(state),time.time(),"",0,0))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if channel=="webkit" else p.chromium.launch(channel=channel)
                try:
                    measure(browser,"http://"+host,token)
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome",choices=["chrome","webkit"])
    run(parser.parse_args().channel)
