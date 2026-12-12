"""Play Speed Chase through the real family UI. All records use an ephemeral account."""
import argparse
import json
import statistics
import sys
import tempfile
import threading
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path

from measure_studio import seed
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import lan
import english_catalog


def run(browser, base, token, args):
    context = browser.new_context(viewport={"width": 1366, "height": 820}, service_workers="block")
    context.add_cookies([dict(name=lan.COOKIE+"_student", value=token, url=base)])
    page = context.new_page()
    page.set_default_timeout(30000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text[:180]) if m.type == "error" else None)
    page.on("response", lambda r: errors.append(str((r.status, r.url))) if r.status >= 400 else None)
    page.add_init_script("""
        window.glStats = {contexts:0, disposed:0, draws:0, frames:[], focusLosses:0};
        window.addEventListener("blur",()=>glStats.focusLosses++);
        const proto=WebGL2RenderingContext.prototype;
        const found = new WeakSet();
        for(const name of ['drawElements','drawElementsInstanced','drawArrays']){
          const fn=proto[name];
          proto[name]=function(...args){
            if(this.canvas.closest?.('.sc-game')){
              if(!found.has(this)) { found.add(this); glStats.contexts++; }
              glStats.draws++;
            }
            return fn.apply(this,args);
          };
        }
        WEBGLlose();
        function WEBGLlose(){
          const obtain=proto.getExtension;
          proto.getExtension=function(name){
            const ext=obtain.call(this,name);
            if(ext&&name==='WEBGL_lose_context'&&!ext.imoObserved){
              const lose=ext.loseContext.bind(ext);
              ext.loseContext=()=>{if(found.has(this))glStats.disposed++;return lose()};
              ext.imoObserved=true;
            }
            return ext;
          };
        }
        let lastDraws=0, lastFrame=0;
        function sampled(time){
          if(document.querySelector('.sc-game[data-phase=play]') && glStats.draws>lastDraws){
            if(lastFrame)glStats.frames.push(time-lastFrame);
            lastFrame=time;
          }else if(!document.querySelector('.sc-game[data-phase=play]'))lastFrame=0;
          lastDraws=glStats.draws;requestAnimationFrame(sampled);
        }
        requestAnimationFrame(sampled);
    """)
    def click(cmd):
        if cmd=="pause" and page.locator(".sc-game").get_attribute("data-phase")=="paused":
            return
        page.locator(f'.sc-game [data-sc="{cmd}"]:visible').first.click()

    def phase(name, timeout=15000):
        expect(page.locator(".sc-game")).to_have_attribute("data-phase", name, timeout=timeout)

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=str(args.output / (name + ".png")))

    def type_key():
        key = page.locator(".sc-prompt mark").inner_text(timeout=1200)
        page.keyboard.press("Space" if key == "␣" else key)

    def play(label, delay=225, cap=180):
        for i in range(cap):
            state = page.locator(".sc-game").get_attribute("data-phase")
            if state == "paused":
                print("Resuming after a focus change or long frame",flush=True)
                click("resume")
            elif state not in ("play", "ready"):
                break
            type_key()
            if i == 10:
                snap(label)
            page.wait_for_timeout(delay)
        phase("result")
        print(label, page.locator(".sc-panel").inner_text(), flush=True)
        expect(page.locator(".sc-stats")).to_be_visible()
        snap(label + "-result")

    def enter():
        page.locator("[data-park=open-chase]").click()
        phase("menu")
        expect(page.locator(".sc-world canvas")).to_be_visible()
        page.wait_for_function("glStats.draws>0")
        page.wait_for_timeout(350)

    def exit_park():
        page.locator(".sc-game [data-park=home]:visible").first.click()
        expect(page.locator(".sc-game")).to_have_count(0)
        expect(page.locator("[data-park=open-flight]")).to_be_visible()

    try:
        page.goto(base + "/#games")
        enter()
        snap("menu")
        if args.smoke:
            click("story")
            expect(page.locator(".sc-trail button")).to_have_count(9)
            expect(page.locator(".sc-trail button").last).to_be_disabled()
            snap("story")
            click("chapter:1")
            click("level:1")
            phase("ready")
            click("pause")
            click("menu")
            page.set_viewport_size(dict(width=390,height=844))
            page.wait_for_timeout(400)
            snap("menu-390")
            assert page.evaluate("""() => {
              const map=document.querySelector('.sc-location').getBoundingClientRect();
              return map.y>innerHeight*.45 && map.bottom<innerHeight;
            }""")
            click("quick")
            phase("ready")
            page.wait_for_timeout(350)
            snap("play-390")
            click("pause")
            click("menu")
            page.set_viewport_size(dict(width=1366,height=820))
        click("quick")
        phase("ready")
        first = page.locator(".sc-prompt mark").inner_text()
        page.keyboard.down("x")
        page.keyboard.down("x")
        page.keyboard.up("x")
        expect(page.locator("mark.sc-error")).to_have_text(first)
        page.keyboard.press("Control+v")
        assert page.evaluate("""!document.querySelector('.sc-game').dispatchEvent(
            new Event('paste',{bubbles:true,cancelable:true}))""")
        type_key()
        expect(page.locator('[data-score=accuracy]')).to_have_text("50%")
        # A household refresh and a second tab writing the same student's cache must preserve the run.
        page.evaluate("window.dispatchEvent(new StorageEvent('storage',{key:cacheKey}))")
        page.evaluate("synchronize()")
        phase("play")
        expect(page.locator('[data-score=accuracy]')).to_have_text("50%")
        page.keyboard.press("Escape")
        phase("paused")
        current = page.locator(".sc-prompt").inner_text()
        page.keyboard.press("j")
        assert current == page.locator(".sc-prompt").inner_text()
        click("resume")
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        phase("paused")
        click("resume")
        play("chase")
        expect(page.locator(".sc-outcome")).to_contain_text("成功抓捕")
        click("again")
        phase("ready")
        click("pause")
        click("menu")
        click("role:thief")
        click("quick")
        phase("ready")
        click("camera")
        click("keyboard")
        expect(page.locator(".sc-keys")).to_be_hidden()
        play("escape")
        expect(page.locator(".sc-panelhead")).to_contain_text("挑战成功")
        click("menu")
        if not args.smoke:
            click("training")
            snap("training")
            click("lesson:1:1")
            phase("ready")
            play("keys", 190)
            click("menu")
            click("training")
            expect(page.locator('[data-sc="lesson:1:1"] .sc-stars')).not_to_have_attribute("aria-label","0 星")
            click("close")
            click("story")
            expect(page.locator(".sc-trail button")).to_have_count(9)
            click("chapter:1")
            click("level:1")
            phase("ready")
            click("pause")
            click("menu")
            click("race")
            click("start:race")
            phase("ready")
            play("race", 135)
            click("menu")
            click("race")
            click("start:race")
            phase("ready")
            expect(page.locator('[data-score=gap]')).to_contain_text("/ 5")
            snap("ghost")
            click("pause")
            click("menu")
            click("race")
            click("specials")
            click("challenge:clean")
            phase("ready")
            page.keyboard.press("x")
            phase("result")
            expect(page.locator(".sc-panel")).to_contain_text("错键")
            click("menu")
            click("english")
            expect(page.locator(".sc-count")).to_be_visible()
            select = page.locator(".sc-panel [name=cue]")
            select.select_option("zh")
            expect(page.locator("[data-sc=textbook]")).to_be_enabled()
            snap("textbook")
            click("textbook")
            phase("ready")
            expect(page.locator(".sc-prompt mark")).to_have_text("·")
            snap("spelling")
            click("hint")
            for _ in range(100):
                type_key()
                page.wait_for_timeout(190)
                if page.locator(".sc-prompt mark").inner_text()=="·":
                    break
            click("finish")
            phase("result")
            expect(page.locator(".sc-panel")).to_contain_text("教材作答 1 题")
            click("menu")
            click("report")
            expect(page.locator(".sc-heat")).to_be_visible()
            snap("report")
            click("close")
            click("medals")
            expect(page.locator(".sc-badges>div")).to_have_count(13)
            click("close")
            for scene in ["park","forest","snow","desert","future"]:
                click("map")
                click("map:"+scene)
                click("save")
                click("quick")
                phase("ready")
                for _ in range(5):
                    type_key()
                    page.wait_for_timeout(230)
                snap(scene)
                if page.locator(".sc-game").get_attribute("data-phase")!="paused":
                    page.keyboard.press("Escape")
                phase("paused")
                click("menu")
            click("settings")
            page.select_option('select[name=quality]',"low")
            page.check('[name=reduced]')
            click("save")
            for width,height in [(768,1024),(390,844),(1280,720)]:
                page.set_viewport_size(dict(width=width,height=height))
                page.wait_for_timeout(300)
                snap("menu-"+str(width))
                assert page.evaluate("document.querySelector('.sc-ui').scrollWidth<=innerWidth+1")
                click("practice")
                page.fill('textarea[name=custom]', 'Hello! Run to the exit.')
                click("start:practice")
                phase("ready")
                page.keyboard.press("Shift+H")
                page.wait_for_timeout(450)
                snap("practice-"+str(width))
                expect(page.locator(".sc-prompt mark")).to_have_text("e")
                if page.locator(".sc-game").get_attribute("data-phase")=="paused":
                    click("resume")
                click("finish")
                phase("result")
                click("menu")
        exit_park()
        page.set_viewport_size(dict(width=1366,height=820))
        page.locator('[data-go=profile]:visible').first.click()
        page.get_by_role("button",name="打字报告",exact=True).click()
        expect(page.locator(".sc-heat")).to_be_visible()
        click("close")
        exit_park()
        for _ in range(3):
            enter()
            exit_park()
        stats = page.evaluate("glStats")
        assert stats["draws"] > 100 and stats["contexts"] == stats["disposed"], (stats["contexts"],stats["disposed"])
        clock = stats.pop("frames")
        print(json.dumps(dict(channel=args.channel, version=browser.version, samples=len(clock),
            median_frame_ms=round(statistics.median(clock),2),
            p95_frame_ms=round(sorted(clock)[int(len(clock)*.95)],2),
            **stats, errors=errors)), flush=True)
        assert not errors, errors
    except Exception:
        print(page.locator('body').inner_text()[-720:], errors, flush=True)
        snap("failure")
        raise
    finally:
        context.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--smoke",action="store_true")
    parser.add_argument("--touch",action="store_true",help="Emulate a touch screen and test rotation, tapping and separate scores")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    class Handler(lan.Handler):
        def log_message(self,*args):
            pass
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        db=server.database=Path(tmp)/"speed.sqlite3"
        token=seed(lan,db)
        with closing(lan.connect(db)) as conn,conn:
            english_catalog.publish(conn,"gz-3a",english_catalog.draft(conn,"gz-3a")["revision"],"benchmark")
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pl:
                browser=pl.webkit.launch() if args.channel=="webkit" else pl.chromium.launch(channel=args.channel)
                try:
                    check=run
                    if args.touch:
                        from check_chase_touch import check
                    check(browser,"http://"+host,token,args)
                finally:
                    browser.close()
        finally:
            server.shutdown()


if __name__=="__main__":
    main()
