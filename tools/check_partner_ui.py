"""Exercise the real family UI on disposable data. No connection to the live site."""
import argparse
from pathlib import Path
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer

from measure_studio import seed

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

# One presentation sample for each frame in which the default framebuffer was cleared.
METER = """
const proto=WebGL2RenderingContext.prototype, clear=proto.clear,bind=proto.bindFramebuffer;
const targets=new WeakMap();
window.frames=[];
proto.bindFramebuffer=function(t,b){if(t!==this.READ_FRAMEBUFFER)targets.set(this,b);return bind.call(this,t,b)};
proto.clear=function(bits){
  if(this.canvas.classList?.contains('pi-canvas') && !targets.get(this))frames.push(performance.now());
  return clear.call(this,bits)
};
"""
SAMPLE = """async ms=>{
  frames.length=0;
  await new Promise(r=>setTimeout(r,ms));
  const n=frames.length-1;
  const intervals=frames.slice(1).map((t,i)=>t-frames[i]).sort((a,b)=>a-b);
  return {frames:n+1,fps:+(1000*n/(frames[n]-frames[0])).toFixed(1),
    p95ms:+intervals[Math.floor(.95*n)].toFixed(1),quality:document.querySelector('.pi-root').dataset.quality};
}"""


def pointer_test(page, cdp):
    box=page.locator(".pi-stick").bounding_box()
    x,y=box["x"]+box["width"]/2,box["y"]+box["height"]/2
    def send(kind,*points):
        cdp.send("Input.dispatchTouchEvent",dict(type=kind,touchPoints=[
            dict(x=px,y=py,id=i) for i,(px,py) in enumerate(points)]))
    send("touchStart",(x,y))
    send("touchMove",(x+34,y-12))
    page.wait_for_timeout(240)
    assert page.locator(".pi-stick i").evaluate("el=>!!el.style.transform")
    action=page.locator(".pq-jump").bounding_box()
    send("touchStart",(x+34,y-12),(action["x"]+20,action["y"]+22))
    page.wait_for_timeout(110)
    send("touchEnd")
    send("touchStart",(x,y))
    send("touchMove",(x+30,y+18))
    send("touchCancel")
    page.wait_for_timeout(100)
    assert page.locator(".pi-stick i").evaluate("el=>!el.style.transform")
    send("touchStart",(174,352),(254,352))
    send("touchMove",(168,357),(270,351))
    send("touchEnd")
    page.wait_for_timeout(200)
    assert page.locator(".pi-stick i").evaluate("el=>!el.style.transform")


def run(browser, url, token, cookie, args, size):
    w,h=size
    touch=w<=1024
    ctx=browser.new_context(viewport=dict(width=w,height=h),has_touch=touch,is_mobile=touch,
                            device_scale_factor=2 if touch else 1,service_workers="block")
    ctx.add_cookies([dict(name=cookie,value=token,url=url)])
    page=ctx.new_page()
    page.add_init_script(METER)
    errors=[]
    page.on("pageerror",lambda err: errors.append(str(err)))
    page.on("dialog",lambda d:(errors.append(d.message),d.dismiss()))
    page.on("response",lambda r:errors.append(str(r.status)+" "+r.url) if r.status>=400 and "/api/game" in r.url else None)
    page.set_default_timeout(55000)
    page.goto(url+"/#games",wait_until="domcontentloaded",timeout=90000)
    def save(tag):
        if args.images:
            page.screenshot(path=args.images/f"{w}-{tag}.jpg",quality=91)
    def press(selector):
        loc=page.locator(selector).first
        loc.tap() if touch else loc.click()
    def button(key,value=None):
        press(f'[data-pi="{key}"]'+(f'[data-val="{value}"]' if value else "")+":visible")
    def wait(selector):
        page.locator(selector).first.wait_for(state="visible")
    def open_app():
        press("[data-park=isles]")
        wait("[data-pi=start]")
    def home():
        button("options")
        button("camp")
        wait("[data-pi=start]")
    def metric(label):
        page.wait_for_timeout(900)
        data=page.evaluate(SAMPLE, args.sample)
        assert data["frames"]>5, data
        print(w,h,label,data,flush=True)
        return data
    try:
        press("[data-park=open-expedition]")
        assert not page.evaluate("performance.getEntriesByType('resource').some(e=>e.name.includes('three.module'))")
        open_app()
        gpu=page.evaluate("""()=>{const gl=document.querySelector('.pi-canvas').getContext('webgl2');
          return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}""")
        print(w,browser.version,gpu,flush=True)
        page.wait_for_timeout(1100)
        save("camp")
        button("tab","team")
        button("choose","dark")
        assert "月影岛" in page.inner_text(".pi-page")
        button("choose","water")
        button("train","speed")
        wait('[data-pi=train][data-val=speed][aria-pressed=true]')
        button("tab","play")
        button("start")
        wait(".pq-go")
        page.evaluate("synchronize()")
        page.wait_for_function("!syncing")
        wait(".pq-go")
        metric("explore")
        save("explore")
        if touch:
            pointer_test(page,ctx.new_cdp_session(page))
            button("options")
            assert "FPS" in page.inner_text(".pi-metrics summary")
            press(".pi-metrics summary")
            assert "三角形" in page.inner_text(".pi-metrics")
            button("reset-metrics")
            button("eco")
            button("resume")
            assert 0 < metric("eco")["fps"] <= 32
            button("options")
            button("eco")
            button("resume")
            page.set_viewport_size(dict(width=h,height=w))
            page.wait_for_timeout(650)
            save("rotated")
            press(".pq-run")
            page.set_viewport_size(dict(width=w,height=h))
        else:
            page.keyboard.down("KeyD")
            page.wait_for_timeout(360)
            page.keyboard.up("KeyD")
            page.keyboard.press("Space")
            button("full")
            page.wait_for_function("!!document.fullscreenElement")
            button("full")
        press(".pq-go")
        page.wait_for_function("""()=>document.querySelector('.pq-go').textContent.includes('点此互动') ||
            document.querySelector('.pq-cover:not([hidden])')""")
        if not page.is_visible(".pq-dialog"):
            press(".pq-use")
        press(".pq-options button")
        page.wait_for_function("document.querySelector('.pq-go').textContent.includes('星籽')")
        save("guide")
        for quality in args.quality:
            button("options")
            button("quality",quality)
            button("resume")
            metric("explore-"+quality)
        home()
        page.reload()
        open_app()
        assert "继续旅程" in page.inner_text("[data-pi=start]")
        button("start")
        wait(".pq-go")
        page.wait_for_function("document.querySelector('.pq-go').textContent.includes('星籽')")
        home()
        button("world","duel")
        button("control","auto")
        button("start")
        wait(".pa-stage")
        save("duel")
        metric("duel")
        press("[data-pa=guard]")
        button("options")
        page.wait_for_timeout(200)
        page.evaluate("frames.length=0")
        page.wait_for_timeout(400)
        assert page.evaluate("frames.length")==0
        button("camp")
        button("start")
        wait(".pa-stage")
        if args.complete:
            page.wait_for_selector(".pa-result",timeout=135000)
            page.wait_for_function("!document.querySelector('.pa-prize').textContent.includes('正在保存')")
            assert "重试" not in page.inner_text(".pa-prize")
            save("result")
            press("[data-pa=finish]")
            wait("[data-pi=start]")
            button("tab","records")
            assert "伤害" in page.inner_text(".pi-page")
        else:
            home()
        with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("op")=="status") as status:
            button("exit")
        assert status.value.ok
        page.wait_for_function("!document.querySelector('#park').hasAttribute('aria-busy')")
        assert not page.locator(".pi-root").count()
        assert not errors, errors
        print(w, "passed",flush=True)
    except Exception:
        save("failure")
        print(page.locator(".pi-root").all_inner_texts(),errors,flush=True)
        raise
    finally:
        ctx.close()


def main():
    import lan
    from playwright.sync_api import sync_playwright
    parser=argparse.ArgumentParser()
    parser.add_argument("--images",type=Path)
    parser.add_argument("--complete",action="store_true")
    parser.add_argument("--quality",nargs="*",default=[])
    parser.add_argument("--sample",type=int,default=3200)
    parser.add_argument("--sizes",nargs="+",default=["1366x800","768x1024","390x844"])
    args=parser.parse_args()
    if args.images:
        args.images.mkdir(exist_ok=True,parents=True)
    class Handler(lan.Handler):
        def log_message(self,*args):
            pass
    with sync_playwright() as p:
        browser=p.chromium.launch(channel="chrome")
        for viewport in args.sizes:
            size=tuple(map(int,viewport.split("x")))
            with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
                server.daemon_threads=False  # Close outstanding requests before removing their temporary DB.
                server.database=Path(tmp)/"park.db"
                token=seed(lan,server.database)
                host=f"127.0.0.1:{server.server_port}"
                server.hosts={host}
                thread=threading.Thread(target=server.serve_forever,daemon=True)
                thread.start()
                try:
                    run(browser,"http://"+host,token,lan.COOKIE+"_student",args,size)
                finally:
                    server.shutdown()
                    thread.join()
        browser.close()


if __name__=="__main__":
    main()
