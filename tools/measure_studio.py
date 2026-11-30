"""Benchmark the LAN app using disposable accounts, SQLite and browser storage."""
import argparse
import hashlib
import json
import secrets
import statistics
import sys
import tempfile
import threading
import time
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener


def timed(operation, count):
    operation()
    elapsed = []
    for _ in range(count):
        start = time.perf_counter_ns()
        operation()
        elapsed.append((time.perf_counter_ns() - start) / 1_000_000)
    return round(statistics.median(elapsed), 3)


def seed(lan, dbpath):
    lan.initialize(dbpath)
    token = secrets.token_urlsafe(32)
    with closing(lan.connect(dbpath)) as db, db:
        db.execute("INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,3)",
                   ("benchmark", "测试同学", b"", b""))
        db.execute("INSERT INTO sessions VALUES (?,?,?)",
                   (hashlib.sha256(token.encode()).hexdigest(), "benchmark", int(time.time()) + 3600))
        db.execute("INSERT INTO park_settings VALUES (1,1)")
        db.execute("INSERT INTO login_streaks VALUES (?,?,1)", ("benchmark", date.today().isoformat()))
        questions = [qid for qid, values in lan.reward_assets()[0].items() if values[0] == 3]
        rows = []
        for i in range(240):
            day = (date.today() - timedelta(days=24 - i // 10)).isoformat()
            record = dict(id=questions[i % len(questions)], grade=3, day=day, key="daily-3-" + day,
                          ok=i % 3 != 0, tryNo=1, seconds=24)
            rows.append(("benchmark", "attempt:sample" + str(i), f"{i:05}", json.dumps(record)))
        db.executemany("INSERT INTO progress VALUES (?,?,?,?)", rows)
    return token


OBSERVERS = """
window.metrics={lcp:0,cls:0,ready:0,events:{}};
const observer=new MutationObserver(()=>{
  if(document.querySelector("main .hero [data-go=daily],main .atlas-hero [data-go=daily]")){
    observer.disconnect();
    requestAnimationFrame(()=>{metrics.ready=performance.now();});
  }
});
observer.observe(document,{childList:true,subtree:true});
new PerformanceObserver(list=>{ for(const e of list.getEntries()) metrics.lcp=e.startTime; })
  .observe({type:'largest-contentful-paint',buffered:true});
new PerformanceObserver(list=>{ for(const e of list.getEntries()) if(!e.hadRecentInput) metrics.cls+=e.value; })
  .observe({type:'layout-shift',buffered:true});
new PerformanceObserver(list=>{ for(const e of list.getEntries()) if(e.interactionId)
  metrics.events[e.interactionId]=Math.max(e.duration,metrics.events[e.interactionId]||0); })
  .observe({type:'event',durationThreshold:16,buffered:true});
"""


def sample(browser, base, name, token, width, height):
    context = browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
    context.add_cookies([dict(url=base, name=name, value=token, httpOnly=True, sameSite="Strict")])
    context.add_init_script(OBSERVERS)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(base, wait_until="load")
        page.locator("#main h1, #main h2").first.wait_for()
        page.wait_for_load_state("networkidle")
        data = page.evaluate("""() => {
          const r = [...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')];
          return {
            today_action_ready_ms:metrics.ready,
            fcp_ms:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
            lcp_ms:metrics.lcp,cls_before_input:metrics.cls,requests:r.length,
            body_bytes:r.reduce((n,e)=>n+e.encodedBodySize,0),
            js_bytes:r.filter(e=>e.name.split('?')[0].endsWith('.js')).reduce((n,e)=>n+e.encodedBodySize,0),
            overflow_px:Math.max(0,document.documentElement.scrollWidth-innerWidth)
          };
        }""")
        cdp = context.new_cdp_session(page)
        data["heap_bytes"] = cdp.send("Runtime.getHeapUsage")["usedSize"]
        def navigate(key):
            link = page.locator(f'nav [data-go="{key}"]:visible').first
            if not link.count():
                page.locator("#mobile-nav button:visible").last.click()
                link = page.locator(f'dialog[open] [data-go="{key}"]')
            link.click()
        navigate("basic")
        navigate("overview")
        page.wait_for_timeout(200)
        data["interaction_ms"] = page.evaluate("Math.max(0,...Object.values(metrics.events))")
        navigate("games")
        page.locator('[data-park="open-flight"]').first.click()
        page.locator(".flight-stage canvas").first.wait_for()
        page.locator(".flight-primary").click()
        page.locator(".flight-pause:visible").wait_for()
        # Paper Flight paints a single scene gradient per rendered frame.
        data["flight_fps"] = page.evaluate("""async () => {
          const proto=CanvasRenderingContext2D.prototype, original=proto.createLinearGradient;
          let draws=0;
          proto.createLinearGradient=function(...args){
            if(this.canvas.closest('.flight-stage') && args.join(',')==='0,0,0,480') draws++;
            return original.apply(this,args);
          };
          const begin=performance.now();
          try {
            await new Promise(r=>setTimeout(r,500));
            return draws*1000/(performance.now()-begin);
          } finally { proto.createLinearGradient=original; }
        }""")
        navigate("overview")
        page.wait_for_load_state("networkidle")
        data["page_errors"] = errors
        return data
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--channel", default="chrome", help="Installed Chromium channel for Playwright")
    parser.add_argument("--runs", type=int, default=3)
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    sys.path.insert(0, str(args.root.resolve()))
    import lan
    from playwright.sync_api import sync_playwright

    class QuietHandler(lan.Handler):
        def log_message(self, format, *args):
            pass

    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "fixture.sqlite3"
        token = seed(lan, path)
        with lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler) as server:
            server.database = path
            host = f"127.0.0.1:{server.server_port}"
            server.hosts = {host}
            base = f"http://{host}"
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                cookie = lan.COOKIE + "_student"
                api = Request(base + "/api/progress", headers={"Cookie": cookie + "=" + token})
                opener = build_opener(ProxyHandler({}))
                def read_progress():
                    with opener.open(api) as response:
                        return response.read()
                result = dict(api_progress_ms=timed(read_progress, 30))
                with closing(lan.connect(path)) as db:
                    result["grade_wallet_ms"] = timed(lambda: lan.grade_wallet(db, "benchmark", 3), 100)
                    query = "SELECT value FROM progress WHERE owner=? AND name LIKE 'attempt:%' ORDER BY stamp,name"
                    result["history_sql_ms"] = timed(lambda: db.execute(query, ("benchmark",)).fetchall(), 100)
                with sync_playwright() as p:
                    browser = p.chromium.launch(channel=args.channel, headless=True)
                    try:
                        result["browser"] = browser.version
                        for w, h in [(1366, 900), (768, 1024), (390, 844)]:
                            samples = [sample(browser, base, cookie, token, w, h) for _ in range(args.runs)]
                            result[f"{w}x{h}"] = {
                                k: (sorted({error for s in samples for error in s[k]}) if k == "page_errors"
                                    else round(statistics.median(s[k] for s in samples), 3))
                                for k in samples[0]
                            }
                    finally:
                        browser.close()
            finally:
                server.shutdown()
                thread.join()
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
