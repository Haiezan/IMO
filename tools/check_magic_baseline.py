"""Serial Chrome switch comparison against one synthetic household. No model calls."""
import argparse
import json
import math
import os
from pathlib import Path
from statistics import median
import tempfile
import threading
from unittest.mock import patch
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_magic_ui import Handler
from measure_studio import seed
import lan
import progress_sync


def sample(browser, url, token, enabled):
    ctx = browser.new_context(viewport={"width":390, "height":844})
    try:
        ctx.add_cookies([dict(name=lan.COOKIE+"_student",value=token,url=url)])
        page = ctx.new_page()
        page.set_default_timeout(60000)
        errors, resources = [], []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda req: resources.append(urlsplit(req.url).path))
        page.on("requestfailed", lambda req: errors.append((urlsplit(req.url).path,req.failure)))
        page.goto(url)
        nav = page.locator('nav [data-go="games"]:visible').first
        # Same event boundary as check_expedition_ui.measure_loading.
        nav.evaluate("""el=>el.addEventListener("click",()=>{
          const start=performance.now();
          const observer=new MutationObserver(()=>{
            if(!document.querySelector(".park-entry"))return;
            observer.disconnect();
            requestAnimationFrame(()=>window.parkReadyMs=performance.now()-start);
          });
          observer.observe(document.querySelector("main"),{subtree:true,childList:true});
        },{once:true})""")
        nav.click()
        page.wait_for_function("Number.isFinite(window.parkReadyMs)")
        page.wait_for_load_state("networkidle")
        paintbrush = page.locator('.park-entry[data-park="open-magic_paintbrush"]')
        assert paintbrush.count() == int(enabled)
        page.wait_for_function("!syncing && !pendingRows().length")
        with page.expect_response(lambda r: r.request.method=="GET" and r.url.endswith("/api/progress")) as result:
            stats = page.evaluate("""async () => {
              const t=performance.now();
              await synchronize();
              const syncMs=performance.now()-t;
              const files=new Set([...parkFiles,...Object.values(parkAppFiles).flat()]);
              const entries=performance.getEntriesByType("resource").filter(
                e=>files.has(new URL(e.name).pathname.split("/").pop()));
              return {lobbyMs:window.parkReadyMs,syncMs,files:entries.length,
                      bytes:entries.reduce((total,e)=>total+e.encodedBodySize,0)};
            }""")
        assert result.value.ok and result.value.json().get("sync") == "unchanged"
        page.wait_for_load_state("networkidle")
        assert not errors, errors
        assert not any(p.startswith(("/magic-board", "/magic-studio")) for p in resources), resources
        if enabled:
            page.wait_for_function("""performance.getEntriesByType('resource').some(
                x=>new URL(x.name).pathname==='/api/magic/notice')""")
        assert ("/api/magic/notice" in resources) == enabled
        assert "/api/magic/summary" not in resources
        assert stats["files"] == 2, stats
        return stats
    except Exception:
        print("Startup diagnostics", errors[:12], page.locator("body").inner_text()[:160], flush=True)
        raise
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pairs", type=int, default=20)
    count = parser.parse_args().pairs
    if count < 1:
        parser.error("At least one pair is required")
    samples = {"off":[], "on":[]}
    with (tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(("127.0.0.1",0),Handler) as server,
          patch.dict(os.environ, MATHATLAS_MAGIC="1", MATHATLAS_PROGRESS_SYNC="1")):
        server.database = Path(folder) / "benchmark.sqlite3"
        token = seed(lan, server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with progress_sync.observe(server), sync_playwright() as p:
                browser = p.chromium.launch(channel="chrome")
                print("Chrome",browser.version,flush=True)
                try:
                    for i in range(count):
                        # Alternate which mode goes first, without overlap between contexts.
                        for key in (("off","on") if i%2==0 else ("on","off")):
                            with patch.dict(os.environ, MATHATLAS_MAGIC="1" if key=="on" else ""):
                                row = sample(browser,"http://"+host,token,key=="on")
                            samples[key].append(row)
                            print(i+1,key,json.dumps(row),flush=True)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()
    measurements = {}
    for key,rows in samples.items():
        lobby = median(r["lobbyMs"] for r in rows)
        p95 = sorted(r["syncMs"] for r in rows)[math.ceil(.95*len(rows))-1]
        measurements[key] = (lobby, p95)
        print(key, "n", len(rows), "lobby median (ms)", round(lobby,2), "sync P95 (ms)", round(p95,2))
    if count >= 20:
        if not all(t > 0 for t in measurements["off"]):
            raise RuntimeError("Baseline clock resolution is insufficient.")
        changes = [(b / a - 1) * 100 for a,b in zip(measurements["off"], measurements["on"])]
        print("Lobby median change %+.1f%%, sync P95 change %+.1f%%" % tuple(changes))
        if max(changes) > 15:
            raise SystemExit("Over 15% slower. Investigate before widening the trial.")


if __name__ == "__main__":
    main()
