"""Touch scenarios run by check_speed_chase.py --touch in a disposable family DB."""
from contextlib import suppress
from playwright.sync_api import expect, Error
import lan


def check(browser, base, token, args):
    context=browser.new_context(viewport={"width":390,"height":844},has_touch=True,is_mobile=True,
                                device_scale_factor=2,service_workers="block")
    context.add_cookies([dict(name=lan.COOKIE+"_student", value=token, url=base)])
    page=context.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda error: errors.append(str(error)))
    page.on("console",lambda m: errors.append(m.text[:160]) if m.type=="error" else None)
    page.on("response",lambda r: errors.append((r.status,r.url)) if r.status>=400 else None)
    game=page.locator(".sc-game")
    mark=page.locator(".sc-prompt mark")
    pad=page.locator(".sc-pad")
    target=pad.locator(".sc-on")
    panel=page.locator(".sc-panel")
    def snap(name):
        if args.output:
            page.wait_for_timeout(165)
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/(name+".png")),scale="css",timeout=30000)
    def tap(key):
        game.locator(f'[data-sc="{key}"]:visible').first.tap()
    def phase(name):
        expect(game).to_have_attribute("data-phase",name,timeout=20000)
    def rotate(w,h):
        page.set_viewport_size({"width":w,"height":h})
        page.wait_for_timeout(350)
    def fit(label):
        page.wait_for_timeout(200)
        geo=page.evaluate("""() => {
          const rect=s=>document.querySelector(s).getBoundingClientRect();
          const view=rect('.sc-world canvas'),deck=rect('.sc-console');
          const keys=Array.from(document.querySelectorAll('.sc-pad button'),b=>b.getBoundingClientRect());
          return {width:innerWidth,height:innerHeight,scene:Math.round(view.height),deck:Math.round(deck.height),
             key:Math.round(keys[0].height),fullyVisible:keys.every(k=>k.x>=-1&&k.bottom<=innerHeight+1&&
               k.right<=innerWidth+1&&k.y>=view.bottom-1&&k.width>23&&k.height>=26),
             prompt:rect('mark').height>0,noOverflow:document.querySelector('.sc-ui').scrollWidth<=innerWidth+1};
        }""")
        snap(label)
        print(label,geo,flush=True)
        assert geo["scene"]>=geo["height"]*.38 and geo["fullyVisible"] and geo["prompt"] and geo["noOverflow"], geo
        return geo["key"]
    def guide():
        if game.get_attribute("data-phase")=="paused":
            tap("resume")
        for _ in range(3):
            if target.get_attribute("data-layer"):
                target.tap()
            else:
                target.tap()
                return
        raise AssertionError("No printable key for the prompt")
    def toggle(value):
        tap("controls")
        tap("input:"+value)
        tap("save")
        phase("menu")
        expect(game).to_have_attribute("data-input",value)
    try:
        page.goto(base+"/#chase")
        phase("menu")
        expect(game).to_have_attribute("data-input","touch")
        expect(game).to_have_attribute("data-quality","low")
        page.wait_for_timeout(300)
        snap("touch-home")
        tap("wordpick")
        snap("touch-topics")
        tap("words:1")
        phase("ready")
        fit("touch-phone")
        first=mark.inner_text()
        page.keyboard.press(first)
        phase("ready")
        pad.locator('[data-char="x"]' if first!="x" else '[data-char="z"]').tap()
        expect(page.locator("mark.sc-error")).to_have_text(first)
        tap("keyboard")
        expect(target).to_have_count(0)
        tap("keyboard")
        guide()
        phase("play")
        expect(page.locator("[data-score=combo]")).to_have_text("1")
        tap("pause")
        phase("paused")
        tap("resume")
        phase("play")
        for i in range(115):
            if game.get_attribute("data-phase") in ("ending","saving","result"):
                break
            guide()
            page.wait_for_timeout(205)
            if i==4:
                fit("touch-chase")
                was=mark.inner_text()
                rotate(844,390)
                expect(mark).to_have_text(was)
                fit("touch-wide")
        phase("result")
        print(panel.inner_text(),flush=True)
        expect(panel).to_contain_text("挑战成功")
        expect(panel).to_contain_text("单词挑战")
        expect(panel).to_contain_text("触屏键盘")
        rotate(390,844)
        snap("touch-result")
        tap("menu")
        tap("report")
        expect(page.locator(".sc-history")).to_have_count(1)
        snap("touch-report")
        tap("scope:keyboard:week")
        expect(panel).to_contain_text("这段时间还没有记录")
        tap("scope:touch:week")
        expect(page.locator(".sc-history")).to_have_count(1)
        tap("close")
        rotate(768,1024)
        snap("touch-tablet-home")
        tap("practice")
        page.fill("textarea[name=custom]","Hello 3#^a!")
        tap("start:practice")
        phase("ready")
        size=fit("touch-tablet")
        assert size>=65,size
        expect(pad.locator('[data-layer=shift]')).to_have_class("sc-fn sc-on")
        for i,k in enumerate("Hello 3#^a!"):
            expect(mark).to_have_text("␣" if k==" " else k)
            guide()
            if i==2:
                rotate(1024,768)
                fit("touch-tablet-wide")
            if i==6:
                snap("touch-numbers")
        expect(page.locator("[data-score=combo]")).to_have_text("11")
        tap("finish")
        phase("result")
        expect(panel).to_contain_text("11 / 0")
        tap("menu")
        tap("controls")
        page.select_option("[name=padSize]","compact")
        tap("save")
        tap("quick")
        phase("ready")
        compact=fit("touch-compact")
        assert compact<size
        for w,h in ((320,568),(568,320),(667,375),(740,360),(915,412),(1180,820)):
            rotate(w,h)
            fit(f"touch-{w}")
        tap("pause")
        tap("menu")
        rotate(844,390)
        snap("touch-home-wide")
        tap("english")
        panel.locator("[name=cue]").select_option("zh")
        tap("textbook")
        phase("ready")
        expect(target).to_have_count(0)
        expect(mark).to_have_text("·")
        assert page.evaluate("""() => {
            const rect=s=>document.querySelector(s).getBoundingClientRect();
            const clue=rect(".sc-clue"), notice=rect(".sc-notice");
            return clue.width>0 && (clue.top>=notice.bottom || clue.left>=notice.right ||
                     notice.top>=clue.bottom || notice.left>=clue.right);
        }"""), "The start prompt hides the blind spelling clue"
        snap("touch-quiz")
        tap("hint")
        for _ in range(80):
            guide()
            page.wait_for_timeout(120)
            if mark.inner_text()=="·":
                break
        expect(target).to_have_count(0)
        tap("finish")
        phase("result")
        expect(panel).to_contain_text("教材作答 1 题")
        tap("menu")
        rotate(768,1024)
        toggle("keyboard")
        tap("quick")
        phase("ready")
        expect(pad).to_have_count(0)
        page.keyboard.press(mark.inner_text())
        phase("play")
        tap("pause")
        tap("menu")
        tap("report")
        expect(panel).to_contain_text("这段时间还没有记录")
        tap("close")
        toggle("touch")
        tap("settings")
        page.select_option("[name=quality]","medium")
        tap("save")
        expect(game).to_have_attribute("data-quality","medium")
        game.locator("[data-park=home]:visible").first.tap()
        expect(game).to_have_count(0)
        page.locator("[data-park=open-chase]").tap()
        phase("menu")
        expect(game).to_have_attribute("data-input","touch")
        expect(game).to_have_attribute("data-pad","compact")
        tap("training")
        tap("lesson:1:1")
        phase("ready")
        for _ in range(20):
            guide()
            page.wait_for_timeout(145)
        phase("result")
        expect(panel).to_contain_text("20 / 0")
        tap("menu")
        tap("report")
        expect(page.locator(".sc-history")).to_have_count(4)
        expect(panel).to_contain_text("认识键盘　1 / 3")
        tap("scope:keyboard:week")
        expect(panel).to_contain_text("认识键盘　0 / 3")
        print(args.channel,browser.version,"touch checks passed",errors,flush=True)
        assert not errors,errors
    except Exception:
        print(page.locator("body").inner_text()[-600:],errors,flush=True)
        with suppress(Error):
            snap("touch-failure")
        raise
    finally:
        context.close()
