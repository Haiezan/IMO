"""Exercise the real paint surface in a disposable, network-free browser page."""
import argparse
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

CLIENT = Path(__file__).resolve().parents[1] / "dist/client"


def check(browser):
    page = browser.new_page(viewport={"width": 980, "height": 900}, has_touch=True)
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("request", lambda req: requests.append(req.url) if req.url.startswith("http") else None)
    page.set_content('<!doctype html><main><div id="park"><div id="mount"></div></div></main>')
    for name in ("style.css", "atlas-tokens.css", "atlas.css", "game-hub.css", "magic-board.css"):
        page.add_style_tag(path=CLIENT / name)
    page.add_script_tag(path=CLIENT / "magic-board.js")
    page.evaluate("""() => {
        window.events=[];
        window.restart=async(mode, state=null)=>{
            if(window.board)board.destroy();
            window.board=await MagicBoard.mount(document.getElementById('mount'),{
                mode,document:state,onChange:reason=>events.push(reason),onError:m=>{throw Error(m)}
            });
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        };
        window.pixel=(x=.5,y=.5)=>{
            const c=document.querySelector('.mb-paper');
            return Array.from(c.getContext('2d').getImageData(c.width*x,c.height*y,1,1).data);
        };
    }""")
    page.evaluate("restart('free')")
    canvas = page.locator(".mb-paper")

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    def stroke(a=(.2, .5), b=(.8, .5)):
        canvas.scroll_into_view_if_needed()
        rect = canvas.bounding_box()

        def pos(pt):
            return rect["x"] + pt[0]*rect["width"], rect["y"] + pt[1]*rect["height"]

        page.mouse.move(*pos(a))
        page.mouse.down()
        page.mouse.move(*pos(b), steps=8)
        page.mouse.up()

    assert page.evaluate("pixel()") == [255]*4
    button("蜡笔").click()
    button("钢笔").click()
    button("朱红").click()
    stroke()
    red = page.evaluate("pixel()")
    assert red == [228, 73, 69, 255], red
    button("撤销").click()
    assert page.evaluate("pixel()") == [255]*4
    button("重做").click()
    assert page.evaluate("pixel()") == red
    assert page.evaluate("async()=>{window.s=await board.snapshot();return s.ink.length}") == 1
    page.evaluate("board.markSaved(s)")
    assert page.evaluate("async()=>(await board.snapshot()).ink.length") == 0
    button("橡皮").click()
    stroke((.5,.15),(.5,.85))
    assert page.evaluate("pixel()") == [255]*4
    assert page.evaluate("pixel(.25,.5)") == red
    page.keyboard.press("Control+z")
    assert page.evaluate("pixel()") == red
    page.evaluate("restart('free',s)")
    assert page.evaluate("pixel()") == red
    assert page.evaluate("async()=>(await board.png()).type") == "image/png"
    button("图层 1/1").click()
    button("＋ 新建图层").click()
    page.get_by_label("图层名称").fill("小雨")
    button("改名").click()
    button("回去画画").click()
    button("蜡笔").click()
    button("钢笔").click()
    button("海蓝").click()
    stroke((.5,.15),(.5,.85))
    blue = page.evaluate("pixel()")
    assert blue == [50,131,209,255], blue
    button("图层 2/2").click()
    button("隐藏小雨").click()
    assert page.evaluate("pixel()") == red
    button("显示小雨").click()
    button("向下合并").click()
    button("回去画画").click()
    assert page.evaluate("pixel()") == blue
    button("撤销").click()
    expect(button("图层 2/2")).to_be_visible()
    button("清空").click()
    button("清空所有图层").click()
    button("确认清空").click()
    assert page.evaluate("pixel()") == [255]*4
    button("撤销").click()
    assert page.evaluate("pixel()") == blue
    button("图章").click()
    button("爱心").click()
    stroke((.25,.1),(.25,.2))
    expect(button("重做")).to_be_disabled()
    page.evaluate("restart('color')")
    canvas.tap()
    assert page.evaluate("pixel()") == [244,139,57,255]
    assert page.evaluate("pixel(.1,.5)") == [255]*4
    button("撤销").click()
    assert page.evaluate("pixel()") == [255]*4
    # Reference graphics should be visible locally but never in exported guide-mode images.
    page.evaluate("restart('guide')")
    button("下一步").click()
    assert page.evaluate("""async()=>{
        const im=new Image();
        const url=URL.createObjectURL(await board.png());
        im.src=url;await im.decode();
        const c=document.createElement("canvas");c.width=im.width;c.height=im.height;
        const ctx=c.getContext("2d");ctx.drawImage(im,0,0);URL.revokeObjectURL(url);
        return ctx.getImageData(0,0,c.width,c.height).data.every(value=>value===255);
    }""")
    page.evaluate("restart('family')")
    button("交给下一位").click()
    expect(button("图层 2/2")).to_be_visible()
    page.evaluate("restart('complete')")
    button("旋转起笔").click()
    expect(button("撤销")).to_be_enabled()
    page.evaluate("restart('story')")
    assert page.evaluate("async()=>(await board.snapshot()).layers[1].kind") == "template"
    page.evaluate("restart('free')")
    # Synthetic two-finger events and stylus contacts test gesture arbitration, not hardware.
    page.evaluate("""() => {
        const view=document.querySelector(".mb-viewport"), rect=document.querySelector(".mb-paper").getBoundingClientRect();
        window.contact=(type,id,x,y,pointerType='touch')=>view.dispatchEvent(new PointerEvent(type,{
            pointerId:id,pointerType,clientX:rect.left+x*rect.width,clientY:rect.top+y*rect.height,
            pressure:.6,button:0,bubbles:true,cancelable:true
        }));
        contact('pointerdown',1,.4,.5);contact('pointerdown',2,.6,.5);
        contact('pointermove',1,.2,.5);contact('pointermove',2,.8,.5);
        contact('pointerup',2,.8,.5);contact('pointerup',1,.2,.5);
    }""")
    assert page.evaluate("async()=>(await board.snapshot()).ink.length") == 0
    assert page.evaluate("document.querySelector('.mb-hint button:nth-child(2)').textContent") == "300%"
    button("适合纸张").click()
    page.evaluate("""() => {
        contact('pointerdown',3,.2,.5,'pen'); contact('pointerdown',4,.1,.2);
        contact('pointermove',3,.8,.5,'pen'); contact('pointerup',4,.1,.2);
        contact('pointerup',3,.8,.5,'pen');
    }""")
    assert page.evaluate("async()=>(await board.snapshot()).ink.length") == 1
    assert page.evaluate("pixel(.1,.2)") == [255]*4
    page.evaluate("restart('free')")
    page.evaluate("""async()=>{
        const c=document.createElement('canvas');c.width=150;c.height=100;
        const ctx=c.getContext("2d");ctx.fillStyle='#ea7733';ctx.fillRect(0,0,150,100);
        const blob=await new Promise(ok=>c.toBlob(ok));
        window.importing=board.importFile(new File([blob],'sample.png',{type:'image/png'}));
    }""")
    button("旋转 90°").click()
    button("放到画纸上").click()
    assert page.evaluate("importing")
    assert page.evaluate("pixel()") == [234,119,51,255]
    assert page.evaluate("""async()=>{const d=await board.snapshot();return d.layers.length===2 &&
        d.layers[0].locked && d.layers[0].kind==='import' && !d.ink.length}""")
    button("撤销").click()
    assert page.evaluate("pixel()") == [255]*4
    button("图形").click()
    page.get_by_label("实心形状").check()
    button("矩形").click()
    stroke((.25,.25),(.75,.75))
    assert page.evaluate("pixel()") == [37,58,57,255]
    assert page.evaluate("async()=>(await board.snapshot()).ink.length") == 0
    button("撤销").click()
    previous="蜡笔"
    for brush in ("铅笔","毛笔","水彩","荧光笔","蜡笔"):
        button(previous).click()
        button(brush).click()
        stroke()
        assert page.evaluate("pixel()") != [255]*4
        button("撤销").click()
        previous=brush
    button("蜡笔").click()
    page.evaluate('document.getElementById("mount").inert=true')
    expect(page.locator(".mb-modal")).to_have_count(0)
    assert page.evaluate("board.importFile(new File([], 'empty.png'))") is False
    page.evaluate('document.getElementById("mount").inert=false')
    # A new top layer still previews over the right part of a painted bottom
    # layer. Empty intermediate layers must not participate in a frame.
    page.evaluate("restart('free')")
    button("蜡笔").click()
    button("钢笔").click()
    button("朱红").click()
    stroke((.2,.28),(.8,.28))
    button("图层 1/1").click()
    for _ in range(5):
        button("＋ 新建图层").click()
    page.get_by_label("图层不透明度").fill("50")
    button("回去画画").click()
    button("海蓝").click()
    trial = page.evaluate("""async()=>{
        const c=document.querySelector('.mb-paper'), ctx=c.getContext('2d');
        const view=document.querySelector('.mb-viewport'), r=c.getBoundingClientRect();
        const control=document.querySelector('.mb-settings input');
        const picker=document.querySelector('.mb-palette input');
        const send=(type,x,y)=>view.dispatchEvent(new PointerEvent('pointer'+type,{
            pointerId:77,pointerType:'pen',pressure:.6,button:0,bubbles:true,cancelable:true,
            clientX:r.left+x*r.width,clientY:r.top+y*r.height
        }));
        const frame=()=>new Promise(ok=>requestAnimationFrame(ok));
        const draw=ctx.drawImage;
        let copies=0;
        ctx.drawImage=function(...args){copies++;return draw.apply(this,args);};
        try {
            send('down',.2,.68);send('move',.8,.68);await frame();
            const disjoint=copies, preview=pixel(.5,.68);
            send('cancel',.8,.68);
            const cancelled=pixel(.5,.68);
            copies=0;
            send('down',.5,.1);send('move',.5,.8);await frame();
            const overlap=copies, mixed=pixel(.5,.28);
            send('up',.5,.8);
            return {disjoint,preview,cancelled,overlap,mixed,
                    unchanged:control.isConnected && picker.isConnected,
                    ink:(await board.snapshot()).ink.length};
        }finally{ctx.drawImage=draw;}
    }""")
    assert trial["disjoint"] == 1 and trial["overlap"] == 2, trial
    assert trial["preview"] != [255]*4 and trial["cancelled"] == [255]*4, trial
    assert trial["unchanged"] and trial["ink"] == 2, trial
    assert trial["mixed"] not in (red,blue) and page.evaluate("pixel(.5,.28)") == trial["mixed"], trial
    for _ in range(4):
        button("撤销").click()
        assert page.evaluate("pixel(.5,.28)") == red
        button("重做").click()
        restored = page.evaluate("pixel(.5,.28)")
        # WebKit rounds a half-opacity channel differently on the full canvas
        # redraw. Compare every round to the original, so drift cannot compound.
        assert restored[3] == 255 and max(abs(x-y) for x,y in zip(
            restored, trial["mixed"])) <= 1, (restored, trial)
    for width, height in ((1366,900), (820,1024), (844,390), (390,844), (320,690)):
        page.set_viewport_size(dict(width=width,height=height))
        page.evaluate("() => new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert canvas.bounding_box()["width"]>150
    page.evaluate("board.destroy()")
    assert not page.locator(".mb-board").count()
    assert not errors, errors
    assert not requests, requests
    print(browser.version, "OK", page.evaluate("events.length"), "edits, 7 modes, layered recovery, import, gestures, responsive controls")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with sync_playwright() as engine:
        channel = engine.webkit.launch() if args.channel=="webkit" else engine.chromium.launch(channel=args.channel)
        try:
            check(channel)
        finally:
            channel.close()
