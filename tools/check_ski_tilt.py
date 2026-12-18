"""Synthetic events in real browser engines. No physical-device claims."""

import argparse
from pathlib import Path
import tempfile
import threading

from check_ski import Handler, lan, seed, expect, sync_playwright

# Synthetic orientation stream, permission API and screen rotation. Count only
# our event subscriptions, without retaining references after unsubscribe.
EMULATE = """
(() => {
 const state=window.tiltTest={rotation:90,roll:0,pitch:32,permission:'granted',
  requests:0,active:0,stream:true,invalid:false,background:false}
 const orient=new EventTarget()
 Object.defineProperty(orient,'angle',{get:()=>state.rotation})
 Object.defineProperty(screen,'orientation',{configurable:true,value:orient})
 Object.defineProperty(window,'orientation',{configurable:true,get:()=>state.rotation})
 const hidden=Object.getOwnPropertyDescriptor(Document.prototype,'hidden').get
 Object.defineProperty(document,'hidden',{get:()=>state.background || hidden.call(document)})
 const Sensor=class {
  static async requestPermission(){
    state.requests++
    if(!navigator.userActivation.isActive)throw new Error('Not a user gesture')
    if(state.permission==='error')throw new Error('Blocked')
    if(state.permission==='delay')return new Promise(r=>state.resolve=r)
    return state.permission
  }
 }
 Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:Sensor})
 Object.defineProperty(window,'DeviceMotionEvent',{configurable:true,value:Sensor})
 const tracked=['deviceorientation','devicemotion','orientationchange','change']
 for(const [target,events] of [[window,tracked.slice(0,3)],[orient,['change']]]){
  for(const [key,delta] of [['addEventListener',1],['removeEventListener',-1]]){
   const base=target[key]
   target[key]=function(k,...rest){
     if(events.includes(k))state.active+=delta
     return base.call(this,k,...rest)
   }
  }
 }
 state.rotate=(degrees)=>{
  state.rotation=degrees
  if(screen.orientation)orient.dispatchEvent(new Event('change'))
  window.dispatchEvent(new Event('orientationchange'))
 }
 state.backgrounded=hidden=>{
  state.background=hidden
  document.dispatchEvent(new Event('visibilitychange'))
 }
 setInterval(()=>{
  if(!state.stream)return
  const {rotation:r,roll:u,pitch:p}=state
  const [beta,gamma]=r===90?[u,-p]:r===270||r===-90?[-u,p]:r===180?[-p,-u]:[p,u]
  const pair=state.invalid?{beta:null,gamma:null}:{beta,gamma}
  window.dispatchEvent(Object.assign(new Event('deviceorientation'),pair))
  if(state.motion){
   const rad=Math.PI/180
   const g={x:0,y:-9.81*Math.sin(u*rad),z:-9.81*Math.cos(u*rad)}
   window.dispatchEvent(Object.assign(new Event('devicemotion'),{accelerationIncludingGravity:g}))
  }
 },20)
})()
"""


def check(browser, url, token, args, case):
    width, height = {
        "tablet": (1024, 768),
        "phone": (844, 390),
        "android": (915, 412),
        "fallback": (812, 375),
        "simulator": (1366, 768),
    }[case]
    ctx = browser.new_context(viewport=dict(width=width, height=height), has_touch=case != "simulator")
    ctx.add_cookies([dict(url=url, name=lan.COOKIE + "_student", value=token)])
    ctx.add_init_script(EMULATE)
    page = ctx.new_page()
    page.set_default_timeout(6500)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("response", lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True, parents=True)
            page.screenshot(path=args.output / (case + "-" + name + ".png"))

    def button(action):
        return page.locator('[data-ski="' + action + '"]').first

    def click(action):
        if case == "simulator":
            button(action).click()
        else:
            button(action).tap()

    def js(expr):
        return page.evaluate(expr)

    def on_screen(text):
        expect(page.locator(".sk-tilt [role=status]")).to_contain_text(text)

    def turn(value):
        page.wait_for_function(
            """v=>{
          const n=parseInt(document.querySelector('.sk-tilt-read strong').textContent.slice(3))
          return v===0?n===0:v>0?n>v:n<v
        }""",
            arg=value,
        )

    def calibrate():
        click("calibrate")
        on_screen("已校准")
        turn(0)

    def set_value(k, v):
        page.locator('[data-tilt="' + k + '"]').evaluate(
            """(e,v)=>{
            e.value=v
            e.dispatchEvent(new Event('input',{bubbles:true}))
        }""",
            v,
        )

    def start():
        click("start")
        expect(page.locator(".ski-game[data-screen=play]")).to_be_visible()

    def active():
        return js("tiltTest.active")

    try:
        page.goto(url + "/#extreme-skiing")
        if case == "simulator":
            click("settings")
            page.check("[data-opt=debug]")
            click("tilt")
            click("resetTilt")
            page.locator(".sk-simulator summary").click()
            click("simulate")
            on_screen("模拟中")
            set_value("roll", 23)
            turn(50)
            snap("debug")
            click("applyTilt")
            start()
            page.keyboard.down("l")
            expect(page.locator(".ski-game pre")).to_contain_text("模拟 转向 0.77")
            page.keyboard.up("l")
            expect(page.locator(".ski-game pre")).to_contain_text("模拟 转向 0.00")
            click("pause")
            click("home")
            page.wait_for_load_state("networkidle")
            page.reload(wait_until="networkidle")
            expect(page.locator(".sk-home")).to_be_visible()
            assert active() == 0
        else:
            expect(page.locator(".sk-tilt")).to_be_visible()
            assert not js("tiltTest.requests") and active() == 0
            snap("welcome")
            if case == "phone":
                js("Object.defineProperty(screen,'orientation',{value:undefined});tiltTest.rotate(-90)")
            if case == "android":
                js("delete DeviceOrientationEvent.requestPermission")
            if case == "fallback":
                for result in ["denied", "error"]:
                    js(f"tiltTest.permission='{result}'")
                    click("calibrate")
                    on_screen("触摸按钮")
                    assert active() == 0
                js("tiltTest.permission='granted';tiltTest.invalid=true")
                click("calibrate")
                on_screen("未收到稳定")
                assert active() == 0
                js("tiltTest.invalid=false;tiltTest.roll=0;tiltTest.permission='delay'")
                click("calibrate")
                on_screen("请允许")
                page.select_option("[data-opt=touch]", "0")
                js("tiltTest.resolve('granted');tiltTest.permission='granted'")
                assert active() == 0
                js("tiltTest.invalid=false;tiltTest.roll=0")
                click("calibrate")
                page.wait_for_timeout(130)
                js("tiltTest.roll=30")
                on_screen("晃动")
                assert active() == 0
                js("Object.defineProperty(window,'isSecureContext',{configurable:true,value:false})")
                click("calibrate")
                on_screen("HTTPS")
                js("Object.defineProperty(window,'isSecureContext',{value:true})")
                js(
                    "Object.defineProperty(window,'DeviceOrientationEvent',{value:undefined});tiltTest.motion=true;tiltTest.roll=0"
                )
                calibrate()
                js("tiltTest.roll=-30")
                turn(-85)
                js("Object.defineProperty(window,'DeviceMotionEvent',{value:undefined})")
                click("calibrate")
                on_screen("不支持")
                snap("refused")
                click("applyTilt")
                start()
                expect(page.locator("[data-hold=left]")).to_be_visible()
                click("pause")
                click("quickTilt")
                page.select_option("[data-opt=touch]", "1")
                click("applyTilt")
                expect(page.locator("[data-hold=stick]")).to_be_visible()
                page.reload()
                expect(page.locator(".sk-home")).to_be_visible()
                start()
                expect(page.locator("[data-hold=stick]")).to_be_visible()
            else:
                js("tiltTest.roll=5")
                calibrate()
                assert js("tiltTest.requests") == (0 if case == "android" else 1)
                assert active() in (2, 3, 4)
                js("tiltTest.roll=6.8")
                page.wait_for_timeout(220)
                turn(0)
                js("tiltTest.roll=35")
                turn(90)
                snap("right")
                page.check("[data-opt=invert]")
                turn(-90)
                set_value("maxAngle", 40)
                set_value("smoothing", 120)
                click("resetTilt")
                turn(90)
                expect(page.locator("[data-tilt=maxAngle]")).to_have_value("30")
                js("tiltTest.roll=5")
                turn(0)
                click("applyTilt")
                start()
                expect(page.locator("[data-hold=left],[data-hold=stick]")).to_have_count(0)
                js("tiltTest.roll=26")
                if case == "tablet" and args.channel == "chrome":
                    cdp = ctx.new_cdp_session(page)

                    def hold(keys):
                        points = []
                        for i, k in enumerate(keys):
                            b = page.locator('[data-hold="' + k + '"]').bounding_box()
                            points.append(dict(id=i, x=b["x"] + b["width"] / 2, y=b["y"] + b["height"] / 2))
                        cdp.send(
                            "Input.dispatchTouchEvent",
                            dict(type="touchStart" if keys else "touchEnd", touchPoints=points),
                        )

                    for combo in (["tuck", "jump"], ["grab", "sprint"], ["brake", "jump"]):
                        hold(combo)
                        page.wait_for_timeout(460)
                        snap("-".join(combo))
                        hold([])
                        page.wait_for_timeout(85)
                snap("race")
                js(
                    "tiltTest.roll=0;tiltTest.rotate(270)"
                    if case != "phone"
                    else "tiltTest.roll=0;tiltTest.rotate(90)"
                )
                on_screen("屏幕方向")
                assert active() == 0
                expect(page.locator(".ski-game")).to_have_attribute("data-playing", "false")
                calibrate()
                js("tiltTest.roll=-29")
                turn(-80)
                js("tiltTest.roll=0;tiltTest.rotate(0)")
                page.set_viewport_size(dict(width=height, height=width))
                calibrate()
                js("tiltTest.roll=25")
                turn(45)
                snap("portrait")
                js("tiltTest.roll=0")
                click("applyTilt")
                expect(button("quickTilt")).to_be_visible()
                snap("portrait-race")
                click("quickTilt")
                on_screen("已校准")
                turn(0)
                click("applyTilt")
                expect(button("quickTilt")).to_be_visible()
                js("tiltTest.backgrounded(true)")
                assert active() == 0
                js("tiltTest.backgrounded(false)")
                click("resume")
                calibrate()
                click("applyTilt")
                expect(button("quickTilt")).to_be_visible()
                js("tiltTest.stream=false")
                expect(page.locator("[data-hold=left]")).to_be_visible()
                assert active() == 0
                click("pause")
                click("quickTilt")
                js("tiltTest.stream=true")
                calibrate()
                set_value("sensitivity", 1.4)
                click("applyTilt")
                expect(button("quickTilt")).to_be_visible()
                click("pause")
                click("home")
                page.locator(".sk-home [data-park=home]").click()
                expect(page.locator("[data-park=open-extreme-skiing]")).to_be_visible()
                assert active() == 0
                page.wait_for_load_state("networkidle")
                page.reload(wait_until="networkidle")
                page.locator("[data-park=open-extreme-skiing]").click()
                expect(page.locator(".sk-tilt")).to_be_visible()
                expect(page.locator("[data-tilt=sensitivity]")).to_have_value("1.4")
                assert active() == 0
        assert not errors, errors[:5]
        print(case, "passed", flush=True)
    except Exception:
        print(case, errors, page.locator("body").inner_text()[-500:], flush=True)
        snap("error")
        raise
    finally:
        ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("cases", nargs="*")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(
        ("127.0.0.1", 0), Handler
    ) as server:
        server.database = Path(folder) / "tilt.sqlite3"
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        token = seed(lan, server.database)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                b = (
                    pw.webkit.launch()
                    if args.channel == "webkit"
                    else pw.chromium.launch(channel=args.channel)
                )
                for case in args.cases or ["tablet", "phone", "android", "fallback", "simulator"]:
                    check(b, "http://" + host, token, args, case)
                b.close()
        finally:
            server.shutdown()
