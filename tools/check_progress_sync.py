"""Disposable end-to-end sync, offline recovery and loopback payload check."""
import argparse
from contextlib import closing
from datetime import date, timedelta
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import sys
import tempfile
from threading import Thread
from urllib.request import ProxyHandler, Request, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
import progress_sync
from measure_studio import seed, timed
from playwright.sync_api import sync_playwright


class Quiet(lan.Handler):
    def log_message(self, *_):
        pass


def history(n):
    for i in range(n):
        day = (date.today() - timedelta(days=i//20+1)).isoformat()
        slot = i % 20 + 1
        name = f"attempt:basic-slot:math:{day}:{slot}:try1"
        value = dict(id=f"basic-{day}-3-{slot}",key=f"basic-{day}-3",grade=3,day=day,ok=True,input="3",
                     basicSlot=slot,tryNo=1,basicSubject="math",durationMs=1234,at=f"{day}T08:00:{slot:02}.000Z",
                     gain=1,stars=0)
        yield "benchmark",name,value["at"]+":"+"0"*36,json.dumps(value)


def measure(url,token,path):
    opener = build_opener(ProxyHandler({}))
    def get(cursor=None):
        headers = {"Cookie":lan.COOKIE+"_student="+token}
        if cursor is not None:
            headers.update({"X-Progress-Sync":"1","X-Progress-Version":cursor})
        with opener.open(Request(url+"/api/progress",headers=headers),timeout=15) as reply:
            return reply.read()
    first = json.loads(get(""))
    cursor = first["version"]
    idle = get(cursor)
    assert json.loads(idle)["sync"]=="unchanged" and len(idle)<200
    print(f"History={len(first['rows'])}, legacy={len(get())} B / {timed(get,7)} ms, "
          f"idle={len(idle)} B / {timed(lambda:get(cursor),7)} ms (median of 7 loopback reads)")
    with closing(lan.connect(path)) as db, db:
        db.execute("INSERT INTO progress VALUES('benchmark','target:2','0','3')")
    patch = get(cursor)
    assert json.loads(patch)["rows"]==[dict(name="target:2",stamp="0",value=3)]
    print(f"One changed row={len(patch)} B")


def exercise(browser,url,token):
    with closing(browser.new_context(viewport={"width":390,"height":844})) as context:
        context.add_cookies([dict(name=lan.COOKIE+"_student",value=token,url=url)])
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error:errors.append(str(error)))
        ready = "mounted && !syncing && !pendingRows().length"
        page.goto(url)
        page.wait_for_function(ready)
        assert page.evaluate("""async()=>{
            await synchronize();
            const logs=state.logs;
            await synchronize();
            return logs===state.logs;
        }"""), "Idle poll rebuilt history"
        context.set_offline(True)
        page.evaluate("""async()=>{
            queueRow('target:1',0);
            queueRow('target:2',4);
            await synchronize();
        }""")
        assert page.evaluate("pendingRows().length") == 2
        context.set_offline(False)
        page.wait_for_function(ready)
        assert page.evaluate("state.dailyTargets[2]===4 && syncIssues().length===1")
        page.reload()
        page.wait_for_function(ready)
        page.locator("#sync-status").click()
        page.locator("#sync-issues").wait_for()
        with page.expect_download() as backup:
            page.locator('[data-sync="export"]').click()
        issue = json.loads(backup.value.path().read_text(encoding="utf8"))["issues"][0]
        assert json.loads(issue["records"][0]["raw"])["value"] == 0
        page.locator('[data-sync="retry"]').click()
        page.wait_for_function(ready)
        assert page.evaluate("syncIssues().length===1 && state.dailyTargets[2]===4")
        assert not errors,errors
        print(f"{browser.version}: idle skips replay, offline queue, isolated rejection, reload, export and retry passed")


if __name__=="__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--channel",default="chrome")
    args.add_argument("--rows",type=int,default=5000)
    options=args.parse_args()
    with tempfile.TemporaryDirectory() as root, ThreadingHTTPServer(("127.0.0.1",0),Quiet) as server:
        server.database = Path(root)/"synthetic.db"
        token = seed(lan,server.database)
        with closing(lan.connect(server.database)) as db, db:
            db.execute("DELETE FROM progress")
            db.executemany("INSERT INTO progress VALUES(?,?,?,?)",history(options.rows))
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        with progress_sync.observe(server):
            t=Thread(target=server.serve_forever,daemon=True)
            t.start()
            try:
                measure("http://"+host,token,server.database)
                with sync_playwright() as p:
                    browser=p.webkit.launch() if options.channel=="webkit" else p.chromium.launch(channel=options.channel)
                    with closing(browser):
                        exercise(browser,"http://"+host,token)
            finally:
                server.shutdown()
                t.join()
