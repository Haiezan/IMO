"""Local tablet emulation, recovery and paint latency. No model, camera or family data."""
import argparse
import base64
from contextlib import closing, contextmanager
from http.server import ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
import threading
from time import monotonic
from unittest.mock import patch
from urllib.parse import urlsplit

from PIL import Image, ImageChops, ImageDraw
from playwright.sync_api import expect, sync_playwright

from check_magic_ui import Handler, lan, seed
from check_magic_board import CLIENT


def navigate(page, stage, ready, base=None):
    """Measure document and app readiness separately. Do not wait for unrelated media."""
    pending = {}
    started = monotonic()
    def elapsed():
        return round((monotonic()-started)*1000)

    def track(request):
        if request.url.startswith("http"):
            pending[request] = (urlsplit(request.url).path, elapsed())

    def complete(request):
        pending.pop(request, None)

    listeners = [("request", track), ("requestfinished", complete), ("requestfailed", complete)]
    for event, callback in listeners:
        page.on(event, callback)
    print(json.dumps(dict(stage=stage, wait="domcontentloaded")), flush=True)
    try:
        if base:
            page.goto(base, wait_until="domcontentloaded", timeout=45000)
        else:
            page.reload(wait_until="domcontentloaded", timeout=45000)
        print(json.dumps(dict(stage=stage, domMs=elapsed(), wait="visible")), flush=True)
        expect(ready).to_be_visible(timeout=45000)
        print(json.dumps(dict(stage=stage, readyMs=elapsed())), flush=True)
    except Exception:
        outstanding = [(path,elapsed()-sent) for path,sent in pending.values()]
        print(json.dumps(dict(stage=stage, timeoutMs=elapsed(), pendingMs=outstanding[:15])), flush=True)
        raise
    finally:
        for event, callback in listeners:
            page.remove_listener(event, callback)


class DelayedWrites(Handler):
    """Hold a single real save so a new stroke arrives while the request is in flight."""
    def do_POST(self):
        if self.server.delay.is_set() and self.path == "/api/magic/works":
            self.server.waiting.set()
            self.server.release.wait(8)
        super().do_POST()


@contextmanager
def family():
    class Server(ThreadingHTTPServer):
        daemon_threads = False  # Finish pending writes before removing the temporary DB.

    with (tempfile.TemporaryDirectory() as folder, Server(("127.0.0.1", 0), DelayedWrites) as server,
          patch.dict(os.environ, MATHATLAS_MAGIC="1", MATHATLAS_MAGIC_SD_MODEL="")):
        server.delay, server.waiting, server.release = (threading.Event() for _ in range(3))
        server.database = Path(folder) / "tablet.sqlite3"
        seed(server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server, "http://" + host
        finally:
            server.release.set()
            server.shutdown()
            thread.join()


def pretend_photo():
    # Slanted white paper on grey, a red dinosaur and a simulated paper shadow.
    photo = Image.new("RGB", (3264, 2448), "#888888")
    draw = ImageDraw.Draw(photo)
    draw.polygon([(280, 300), (2950, 220), (3000, 2180), (350, 2200)], "#fcf9f1")
    draw.polygon([(350, 2200), (335, 1800), (2990, 1750), (3000, 2180)], "#ccc9c1")
    draw.polygon([(500, 1450), (1300, 1100), (2050, 1100), (1600, 1480)], "#d53330")
    draw.ellipse((1010, 710, 2150, 1640), "#d53330")
    draw.rectangle((1850, 590, 2120, 1280), "#d53330")
    draw.ellipse((1750, 440, 2550, 870), "#d53330")
    draw.ellipse((2030, 550, 2160, 680), "#27393a")
    for x in (1210, 1670):
        draw.rectangle((x, 1420, x + 180, 1860), "#d53330")
    with BytesIO() as buffer:
        photo.save(buffer, "JPEG", quality=90)
        return buffer.getvalue()


CONTACTS = """() => {
    const paper=()=>document.querySelector(".mb-paper");
    window.contact=(event, id, x, y, pressure=.5, pointerType="pen")=>{
        const r=paper().getBoundingClientRect();
        document.querySelector(".mb-viewport").dispatchEvent(new PointerEvent("pointer"+event,{
            pointerId:id, pointerType, pressure, button:0, bubbles:true, cancelable:true,
            clientX:r.x+x*r.width, clientY:r.y+y*r.height
        }));
    };
    window.drawLine=(y,p=.6,id=20,type="pen")=>{
        contact("down",id,.18,y,p,type);
        for(let i=1;i<=64;i++)contact("move",id,.18+i*.01,y,p,type);
        contact("up",id,.82,y,0,type);
    };
    window.inspectPixel=(x,y)=>{
        const c=paper();
        return [...c.getContext("2d").getImageData(x*c.width,y*c.height,1,1).data];
    };
    window.digest=async()=>{
        const c=paper(), pixels=c.getContext("2d").getImageData(0,0,c.width,c.height);
        const hash=await crypto.subtle.digest("SHA-256",pixels.data);
        return Array.from(new Uint8Array(hash)).join(",");
    };
    window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
}"""


def check_layout(page, viewport):
    page.set_viewport_size(viewport)
    page.evaluate("frames()")
    size = page.evaluate("""() => {
        const c=document.querySelector('.mb-paper'), box=c.getBoundingClientRect();
        const tools=[...document.querySelectorAll(".mb-actions button, .mb-tools button, .mb-color")];
        return [box.width,box.height,document.documentElement.scrollWidth-innerWidth,
            Math.min(...tools.map(el=>Math.min(el.offsetWidth,el.offsetHeight))),
            getComputedStyle(c).touchAction];
    }""")
    assert min(size[:2]) >= 245 and size[2] <= 0 and size[3] >= 44 and size[4] == "none", size
    return [round(v) for v in size[:2]]


def gestures(page):
    def button(label):
        return page.locator(".mb-board").get_by_role("button", name=label, exact=True)

    page.locator(".mb-paper").scroll_into_view_if_needed()
    page.locator(".mb-paper").tap()
    expect(button("撤销")).to_be_enabled()
    button("撤销").tap()
    button("蜡笔").tap()
    button("钢笔").tap()
    button("海蓝").tap()
    result = page.evaluate("""async() => {
        const before=scrollY;
        drawLine(.20,.10);
        contact("down",13,.12,.09,.6,"touch");
        contact("move",13,.18,.09,.6,"touch");
        contact("down",14,.18,.33,.95);
        contact("down",15,.06,.12,.6,"touch");
        for(let i=1;i<=64;i++)contact("move",14,.18+i*.01,.33,.95);
        contact("up",14,.82,.33,0);
        contact("up",13,.18,.09,0,"touch");contact("up",15,.06,.12,0,"touch");
        const thickness=y=>Array.from({length:64},(_,i)=>inspectPixel(.5,y+(i-32)/1152)[0]<200)
            .filter(Boolean).length;
        contact("down",16,.4,.72,.6,"touch");contact("down",17,.6,.72,.6,"touch");
        contact("move",16,.2,.72,.6,"touch");contact("up",17,.6,.72,0,"touch");
        contact("up",16,.2,.72,0,"touch");
        await frames();
        return {thin:thickness(.20), thick:thickness(.33), shift:scrollY-before,
            palms:[inspectPixel(.12,.09),inspectPixel(.06,.12),inspectPixel(.4,.72)],
            zoom:document.querySelector(".mb-hint button:nth-child(2)").textContent};
    }""")
    assert 0 < result["thin"] < result["thick"] and result["palms"] == [[255]*4]*3, result
    assert result["shift"] == 0 and result["zoom"] == "200%", result
    button("适合纸张").tap()
    return [result["thin"], result["thick"]]


def photo(page):
    camera = page.locator("[data-camera-file]")
    expect(camera).to_have_attribute("capture", "environment")
    camera.set_input_files(dict(name="synthetic.jpg", mimeType="image/jpeg", buffer=pretend_photo()))
    crop = page.locator(".mb-crop")
    expect(crop).to_be_visible()
    crop.scroll_into_view_if_needed()
    rect = crop.bounding_box()
    for x, y, tx, ty in ((.02,.02,.09,.13),(.98,.02,.90,.09),(.98,.98,.91,.89),(.02,.98,.11,.89)):
        page.mouse.move(rect["x"] + x*rect["width"], rect["y"] + y*rect["height"])
        page.mouse.down()
        page.mouse.move(rect["x"] + tx*rect["width"], rect["y"] + ty*rect["height"], steps=3)
        page.mouse.up()
    page.get_by_label("减淡纸面阴影").check()
    page.get_by_role("button", name="旋转 90°").tap()
    page.get_by_role("button", name="放到画纸上").tap()
    expect(crop).to_have_count(0)
    expect(page.get_by_role("button", name="图层 2/2")).to_be_visible()
    red, green, blue, _ = page.evaluate("inspectPixel(.5,.5)")
    assert red > 190 and green < 100 and blue < 100, (red, green, blue)
    assert page.evaluate("inspectPixel(.5,.2)") == [50, 131, 209, 255]


def recovery(page, server):
    status = page.locator(".mp-saving")
    board = page.locator(".mp-board")
    resume = page.locator('[data-mp="resume"]')
    save = page.locator('[data-mp="save"]')
    title = page.locator(".mp-title")

    def exported():
        png = page.evaluate("document.querySelector('.mb-paper').toDataURL().split(',')[1]")
        return Image.open(BytesIO(base64.b64decode(png))).convert("RGB")

    def reload_and_match(expected, stage):
        before = exported()
        navigate(page, stage, page.locator(".mb-paper"))
        page.evaluate(CONTACTS)
        expect(title).to_have_value("恐龙上学去")
        expect(page.get_by_role("button", name="图层 2/2")).to_be_visible()
        if page.evaluate("digest()") != expected:
            # WebKit showed differences of 1-2 levels on translucent/antialiased
            # edges. Compare every RGB channel of the opaque paper, not file hashes.
            diff = ImageChops.difference(before, exported())
            print("pixel changes", diff.getbbox(), diff.getextrema(), flush=True)
            assert max(v for _,v in diff.getextrema()) <= 2, "restored pixels differ"

    # Disconnect immediately after a pulse to give the editor one heartbeat to save locally.
    with page.expect_response(lambda r: r.url.endswith("/api/magic/session") and r.ok, timeout=15000):
        title.fill("恐龙上学去")
    page.context.set_offline(True)
    try:
        page.evaluate("drawLine(.45,.8)")
        expect(status).to_contain_text("已存本机")
        offline = page.evaluate("digest()")
        expect(board).to_have_attribute("inert", "", timeout=15000)
        expect(resume).to_be_visible()
        assert page.evaluate("digest()") == offline
    finally:
        page.context.set_offline(False)
    reload_and_match(offline, "offline recovery")
    expect(status).to_contain_text("已恢复本机")
    server.delay.set()
    try:
        save.tap()
        page.wait_for_timeout(300)
        assert server.waiting.wait(5), "save did not reach the local family service"
        page.evaluate("drawLine(.61,.75)")
        revised = page.evaluate("digest()")
        assert revised != offline
    finally:
        server.release.set()
        server.delay.clear()
    expect(status).to_contain_text("新笔迹待保存", timeout=15000)
    reload_and_match(revised, "save while drawing")
    for n,y in enumerate((.68,.74),1):
        page.evaluate("y=>drawLine(y,.75,41,'touch')", y)
        changed = page.evaluate("digest()")
        assert changed != revised
        expect(status).to_contain_text("已存本机")
        reload_and_match(changed, f"touch recovery {n}")
        revised = changed
    save.tap()
    expect(status).to_contain_text("已存作品馆", timeout=15000)
    reload_and_match(revised, "open from gallery")
    expect(status).to_contain_text("已打开作品")
    with closing(lan.connect(server.database)) as db:
        assert db.execute("SELECT count(*) FROM magic_works").fetchone()[0] == 1
        assert not db.execute("SELECT count(*) FROM magic_tasks").fetchone()[0]
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        return db.execute("SELECT count(*) FROM magic_work_versions").fetchone()[0]


def studio(browser, device, landscape):
    with family() as (server,base), closing(browser.new_context(**device)) as context:
        page = context.new_page()
        page.set_default_timeout(15000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        assert page.request.post(base + "/api/login", headers={"Origin": base},
                                 data=dict(name="小画家", password="temporary-student")).ok
        games = page.locator('nav [data-go="games"]:visible').first
        navigate(page, "family login", games, base)
        games.tap()
        page.locator('[data-park="open-magic_paintbrush"]').tap()
        page.locator('[data-mp="free"]').first.tap()
        expect(page.locator(".mb-paper")).to_be_visible(timeout=45000)
        page.evaluate(CONTACTS)
        portrait = check_layout(page, device["viewport"])
        stroke = gestures(page)
        photo(page)
        image = page.evaluate("digest()")
        page.locator(".mb-board").get_by_role("button", name="全屏", exact=True).tap()
        exit_button = page.get_by_role("button", name="退出全屏", exact=True)
        expect(exit_button).to_be_visible()
        full_mode = page.evaluate("document.fullscreenElement?'native':'css'")
        wide = check_layout(page, landscape)
        assert page.evaluate("digest()") == image
        exit_button.tap()
        expect(exit_button).to_have_count(0)
        check_layout(page, landscape)
        check_layout(page, device["viewport"])
        assert page.evaluate("digest()") == image
        print(json.dumps(dict(portrait=portrait, landscapeFull=wide, fullscreen=full_mode,
                              thickness=stroke)), flush=True)
        versions = recovery(page, server)
        assert not errors, errors
        print(json.dumps(dict(reloads=5, versions=versions, offline=True)), flush=True)


MEASUREMENT = """() => {
    window.composites = 0;
    window.edits = 0;
    const ctx = CanvasRenderingContext2D.prototype, draw = ctx.drawImage;
    ctx.drawImage=function(...args){
        const out=draw.apply(this,args);
        if(this.canvas.className==="mb-paper")composites++;
        return out;
    };
    // Observe lifecycle without retaining any canvas or intercepting its pixel data.
    const refs=[], urls=new Set(), create=document.createElement;
    document.createElement=function(tag,...args){
        const node=create.call(this,tag,...args);
        if(tag==="canvas")refs.push(new WeakRef(node));
        return node;
    };
    const make=URL.createObjectURL.bind(URL), drop=URL.revokeObjectURL.bind(URL);
    URL.createObjectURL=blob=>{const url=make(blob);urls.add(url);return url;};
    URL.revokeObjectURL=url=>{urls.delete(url);return drop(url);};
    window.surfaces=()=>{
        const alive=refs.map(r=>r.deref()).filter(c=>c?.width);
        return {urls:urls.size,canvases:alive.length,
                pixelMiB:Math.round(alive.reduce((n,c)=>n+c.width*c.height*4,0)/1048576)};
    };
    window.openBoard=async(state=null)=>{
        window.board=await MagicBoard.mount(document.querySelector("#mount"),{
            mode:"free",document:state,onChange:()=>edits++,onError:m=>{throw Error(m)}
        });
        await frames();
    };
    window.closeBoard=async()=>{
        board.destroy();window.board=null;
        await frames();
        if(document.querySelector(".mb-board,dialog"))throw Error("stale editor");
    };
    window.cycle=async n=>{
        await openBoard(window.resumeFrom);
        drawLine(.4+.01*n,.6);
        const state=await board.snapshot();
        if(state.layers.length!==2 || state.layers[0].kind!=="import")throw Error("layer recovery");
        if((await board.png()).size<100)throw Error("PNG export");
        window.resumeFrom=state;
        await closeBoard();
    };
}"""


BURST = """async seconds => {
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
    const pct=(list,q=.95)=>list.length?+list.sort((a,b)=>a-b)[Math.ceil(list.length*q)-1].toFixed(2):null;
    const visibility=new Set([document.visibilityState]), idleFrames=[];
    // Sample idle frame spacing before the first pen event. Bound the extra
    // time even when a hidden or throttled page has no animation callbacks.
    await new Promise(resolve=>{
        let previous, pending;
        const done=()=>{cancelAnimationFrame(pending);clearTimeout(timer);resolve();};
        const timer=setTimeout(done,2500);
        function sample(){
            const now=performance.now();
            visibility.add(document.visibilityState);
            if(previous!==undefined)idleFrames.push(now-previous);
            previous=now;
            if(idleFrames.length>=120)done();
            else pending=requestAnimationFrame(sample);
        }
        pending=requestAnimationFrame(sample);
    });
    const lag=[], cost=[], commits=[], started=await frame(), editsBefore=edits;
    let moves=0, strokes=0;
    do {
        const y=.1+.8*(strokes%39)/38;
        contact("down",88,.1,y,.45);
        // Four pressure-varying input samples for each screen refresh.
        for(let group=0;group<60;group++){
            const t=performance.now(), count=composites;
            for(let j=1;j<=4;j++){
                const k=group*4+j;
                contact("move",88,.1+k/300,y+.05*Math.sin(k/12),.5+.4*Math.sin(k/30));
                moves++;
            }
            cost.push(performance.now()-t);
            lag.push((await frame())-t);
            visibility.add(document.visibilityState);
            if(composites===count)throw Error("no paint command before next frame");
        }
        const release=performance.now();
        contact("up",88,.9,y+.05*Math.sin(20),0);
        commits.push(performance.now()-release);
        strokes++;
    } while(performance.now()-started<1000*seconds);
    const elapsed=performance.now()-started;
    if(edits-editsBefore!==strokes)throw Error("lost stroke");
    await frames();
    const idle=composites;
    await new Promise(resolve=>setTimeout(resolve,550));
    if(composites!==idle)throw Error("static paper is still repainting");
    return {durationS:+(elapsed/1000).toFixed(2),moves,strokes,moveHz:+(moves*1000/elapsed).toFixed(1),
            visibility:[...visibility],idleFrames:idleFrames.length,idleFrameP95ms:pct(idleFrames),
            dispatchP95ms:pct(cost),frameP95ms:pct(lag),commitP50ms:pct(commits,.5),
            commitP95ms:pct(commits),idlePaints:composites-idle};
}"""


def paint(browser, device, seconds):
    with closing(browser.new_context(**device)) as context:
        page = context.new_page()
        faults = []
        page.on("pageerror", lambda error: faults.append(str(error)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">'
                         '<div id="park"><div id="mount"></div></div>')
        for name in ("style.css", "atlas-tokens.css", "atlas.css", "game-hub.css", "magic-board.css"):
            page.add_style_tag(path=CLIENT / name)
        page.add_script_tag(path=CLIENT / "magic-board.js")
        page.evaluate(CONTACTS)
        page.evaluate(MEASUREMENT)
        cdp = context.new_cdp_session(page) if browser.browser_type.name == "chromium" else None

        def sample(label):
            reading = {"at": label}
            if cdp:
                cdp.send("HeapProfiler.collectGarbage")
                usage = cdp.send("Runtime.getHeapUsage")
                reading.update(jsHeapMiB=round(usage["usedSize"]/1048576,2),
                               backingMiB=round(usage.get("backingStorageSize", 0)/1048576,2))
                reading.update(cdp.send("Memory.getDOMCounters"))
            reading.update(page.evaluate("surfaces()"))
            assert reading["urls"] == 0, reading
            print(json.dumps(reading), flush=True)

        if cdp:
            print("JS heap limit MiB", page.evaluate("performance.memory.jsHeapSizeLimit/1048576"), flush=True)
        source_file = page.evaluate_handle("""async()=>{
            const c=document.createElement("canvas");
            c.width=1024;c.height=768;
            const ctx=c.getContext("2d");
            ctx.fillStyle="#faeddb";ctx.fillRect(0,0,c.width,c.height);
            return new File([await new Promise(resolve=>c.toBlob(resolve))],"paper.png",{type:"image/png"});
        }""")
        page.evaluate("openBoard()")
        page.evaluate("file=>{window.importing=board.importFile(file);}", source_file)
        source_file.dispose()
        page.get_by_role("button", name="放到画纸上").tap()
        assert page.evaluate("importing")
        page.evaluate("async()=>{window.resumeFrom=await board.snapshot();await closeBoard();}")
        sample("initial")
        for index in range(1, 21):
            page.evaluate("cycle", index)
            if index in (5,10,15,20):
                sample(index)
        page.evaluate("openBoard(resumeFrom)")
        page.get_by_role("button", name="图层 2/2").tap()
        for _ in range(4):
            page.get_by_role("button", name="＋ 新建图层").tap()
        page.get_by_role("button", name="回去画画").tap()
        expect(page.get_by_role("button", name="图层 6/6")).to_be_visible()
        sample("six layers")
        print(json.dumps(page.evaluate(BURST, seconds)), flush=True)
        sample("after paint")
        page.evaluate("closeBoard()")
        sample("destroyed")
        assert not faults, faults


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", choices=["chrome","webkit","msedge"], default="chrome")
    parser.add_argument("--only", choices=["studio","paint","both"], default="both")
    parser.add_argument("--seconds", type=int, default=15)
    parser.add_argument("--low-memory", action="store_true", help="Chromium only, limit old JS space to 128 MiB")
    args = parser.parse_args()
    if args.low_memory and args.channel == "webkit":
        parser.error("low-memory mode only applies to Chromium")
    if not 1 <= args.seconds <= 1800:
        parser.error("choose 1 to 1800 seconds")
    with sync_playwright() as engine:
        profile = "iPad Pro 11" if args.channel == "webkit" else "Galaxy Tab S9"
        device = engine.devices[profile].copy()
        del device["default_browser_type"]
        landscape = engine.devices[profile+" landscape"]["viewport"]
        flags = ["--js-flags=--max-old-space-size=128"] if args.low_memory else []
        with closing(engine.webkit.launch() if args.channel=="webkit" else
                     engine.chromium.launch(channel=args.channel, args=flags)) as browser:
            print(profile, browser.version, device["viewport"], landscape, flush=True)
            if args.only in ("studio","both"):
                studio(browser, device, landscape)
            if args.only in ("paint","both"):
                paint(browser, device, args.seconds)


if __name__ == "__main__":
    main()
