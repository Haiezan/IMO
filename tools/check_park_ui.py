"""Exercise the game lobby and recover a paper flight using a disposable LAN account."""
import argparse
import json
import statistics
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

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
            page.get_by_role("button",name="策略",exact=True).click()
            expect(page.locator(".park-entry")).to_have_count(2)
            page.get_by_role("button",name="全部",exact=True).click()
            expect(page.locator(".park-entry")).to_have_count(6)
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
            page.get_by_role("button",name="恢复上次飞行").click()
            expect(page.locator(".flight-pause")).to_be_visible()
            expect(page.get_by_role("button",name="再飞一次")).to_be_visible(timeout=10000)
            assert not page.evaluate("Object.keys(sessionStorage).some(k=>k.endsWith(':checkpoint'))")
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version,idle_paints_per_second=idle,
                              median=statistics.median(idle),recovery_checked=not idle_only)))
    finally:
        ctx.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument("--idle-only",action="store_true",help="Measure a compatible older build without the new UI checks.")
    parser.add_argument("--channel",default="chrome",help="Installed Chromium channel or webkit")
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
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                try:
                    run(browser,"http://"+host,lan.COOKIE+"_student",token,args.idle_only)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
