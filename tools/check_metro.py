"""Exercise the real family entry, save/restore and touch layouts with a temporary DB."""
import argparse
import math
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
import tempfile
import threading

from measure_studio import seed
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import lan


class Handler(lan.Handler):
    def log_message(self, *args):
        pass


def check(browser, base, token, args, width, height):
    context = browser.new_context(viewport=dict(width=width, height=height), has_touch=width<1200)
    context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
    page = context.new_page()
    if args.channel=="webkit" and width==1024:
        # Include the first moving, occupied train in the compatibility path.
        page.add_init_script("delete CanvasRenderingContext2D.prototype.roundRect")
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/f"{width}-{name}.png"))
    def click(name):
        b = page.locator(f'[data-m="{name}"]:visible').first
        if width < 1200:
            b.tap()
        else:
            b.click()

    def xy_for(i):
        hud = page.locator("canvas").bounding_box()
        z = min(hud["width"]/1000,hud["height"]/660)
        p = data["places"][i]
        xy = (hud["x"]+hud["width"]/2+z*(p["x"]-500), hud["y"]+hud["height"]/2+z*(p["y"]-330))
        if hud["height"] > hud["width"]*1.23:
            z = min(hud["width"]/660,hud["height"]/1000)
            xy = (hud["x"]+hud["width"]/2+z*(330-p["y"]), hud["y"]+hud["height"]/2+z*(p["x"]-500))
        return xy

    def station(i):
        xy = xy_for(i)
        if width < 1200:
            page.touchscreen.tap(*xy)
        else:
            page.mouse.click(*xy)

    try:
        page.goto(base+"/#metro")
        expect(page.locator(".mc-home")).to_be_visible()
        snap("menu")
        with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
            click("tutorial")
        data = res.value.json()["city"]
        expect(page.locator(".mc-stage")).to_be_visible()
        page.wait_for_timeout(550)
        snap("start")
        click("legend")
        key=page.locator(".mc-dialog[open] .mc-signs")
        expect(key.locator("svg")).to_have_count(12)
        expect(key).to_contain_text("自建站")
        expect(page.locator(".mc-key")).to_contain_text("换乘站")
        assert page.locator(".mc-dialog").evaluate("el=>el.scrollWidth<=el.clientWidth")
        page.select_option('[data-signs="labels"]',"1")
        page.check('[data-signs="largeSigns"]')
        snap("legend")
        click("dismiss")
        page.wait_for_timeout(170)
        snap("uses")
        click("legend")
        expect(page.locator('[data-signs="labels"]')).to_have_value("1")
        expect(page.locator('[data-signs="largeSigns"]')).to_be_checked()
        page.select_option('[data-signs="labels"]',"2")
        page.uncheck('[data-signs="largeSigns"]')
        click("dismiss")
        page.wait_for_timeout(150)
        snap("symbols")
        click("legend")
        page.select_option('[data-signs="labels"]',"0")
        click("dismiss")
        assert page.evaluate("document.querySelector('.mc-game').scrollWidth<=innerWidth")
        click("theme")
        click("theme")
        page.wait_for_timeout(160)
        snap("night")
        direct = width==1366 or args.channel=="chrome"
        touch = width<1200 and direct
        cdp = context.new_cdp_session(page) if touch else None

        def pointer(kind, xy):
            if touch:
                point = dict(x=xy[0], y=xy[1])
                cdp.send("Input.dispatchTouchEvent", dict(type="touch"+kind,
                         touchPoints=[] if kind=="End" else [point]))
            else:
                page.mouse.move(*xy)
                if kind=="Start":
                    page.mouse.down()
                if kind=="End":
                    page.mouse.up()

        def stroke(start, end, label, cancel=False):
            pointer("Start", start)
            for j in range(1, 10):
                pointer("Move", tuple(a+(b-a)*j/9 for a,b in zip(start,end)))
            expect(page.locator(".mc-hint")).to_contain_text(label)
            if cancel:
                page.keyboard.press("Escape")
                pointer("End",end)
                expect(page.locator(".mc-hint")).to_be_hidden()
                return
            with page.expect_response(command("line")) as result:
                pointer("End", end)
            return result.value.json()["city"]

        def command(action):
            return lambda r: r.url.endswith("/api/game") and r.request.post_data_json.get("action")==action

        def mid():
            return tuple((a+b)/2 for a,b in zip(xy_for(0),xy_for(1)))

        def tile(attr, field):
            locator=page.locator(f'[data-{attr}="{field}"]')
            expect(locator).to_be_visible()
            r=locator.bounding_box()
            return (r["x"]+r["width"]/2, r["y"]+r["height"]/2)

        def fleet_drag(start,end,label,preview=None):
            pointer("Start",start)
            for j in range(1,9):
                pointer("Move",tuple(a+(b-a)*j/8 for a,b in zip(start,end)))
            expect(page.locator(".mc-hint")).to_contain_text(label)
            if preview:
                snap(preview)
            with page.expect_response(command("line")) as result:
                pointer("End",end)
            city=result.value.json()["city"]
            page.wait_for_timeout(160)
            return city

        if direct:
            station(0)
            expect(page.locator(".mc-task")).to_contain_text("2/10")
            stroke(xy_for(0),xy_for(1),"松手确认",cancel=True)
            pointer("Start",xy_for(0))
            pointer("Move",xy_for(1))
            expect(page.locator(".mc-hint")).to_contain_text("松手确认")
            if touch:
                # Second finger cancels the sketch, even if the first has snapped.
                pts = [dict(x=x,y=y,id=j) for j,(x,y) in enumerate([xy_for(1),xy_for(2)])]
                cdp.send("Input.dispatchTouchEvent", dict(type="touchStart",touchPoints=pts))
                pts[1]["x"] += 28
                cdp.send("Input.dispatchTouchEvent", dict(type="touchMove",touchPoints=pts))
                cdp.send("Input.dispatchTouchEvent", dict(type="touchEnd",touchPoints=[]))
                click("reset")
                page.wait_for_timeout(150)
            else:
                box=page.locator(".mc-world canvas").bounding_box()
                pointer("End",(box["x"]+15,box["y"]+90))
            expect(page.locator(".mc-hint")).to_be_hidden()
            assert page.locator('[data-m="undoBuild"]').count()==0
            line = stroke(xy_for(0),xy_for(1),"新建")
            assert line["lines"][0]["stops"] == [0,1]
            assert line["t"] == 0
            page.wait_for_timeout(150)
            snap("direct")
            trains=tile("stock","count")
            cars=tile("stock","cars")
            two=fleet_drag(trains,mid(),"分配 1 列","dispatch")
            assert two["lines"][0]["count"]==2 and two["fleet"]==line["fleet"]-1
            long=fleet_drag(cars,mid(),"分配 2 节")
            assert long["lines"][0]["cars"]==2 and long["cars"]==line["cars"]-2
            snap("fleet")
            # On narrow screens the map hides the two-icon handle when it
            # would cover a station. Exercise direct track return there.
            source=mid() if width==390 else tile("recall","cars")
            short=fleet_drag(source,cars,"收回 2 节","recall")
            assert short["lines"][0]["cars"]==1 and short["cars"]==line["cars"]
            single=fleet_drag(tile("recall","count"),trains,"收回 1 列")
            assert single["fleet"]==line["fleet"] and single["t"]==line["t"]
            assert single["cash"]==long["cash"] and single["lines"][0]["count"]==1
            pointer("Start",mid())
            pointer("Move",trains)
            expect(page.locator(".mc-hint")).to_contain_text("至少保留")
            pointer("End",trains)
            expect(page.locator(".mc-toast")).to_contain_text("至少保留")
        else:
            click("newLine")
            station(0)
            station(1)
            snap("draft")
            click("quickCommit")
        expect(page.locator(".mc-task")).to_contain_text("3/10")
        station(0)
        expect(page.locator(".mc-info")).to_contain_text("候车乘客目的站")
        expect(page.locator('.mc-info [data-destination="1"]')).to_contain_text("7 人")
        expect(page.locator('.mc-info [data-destination="1"] svg')).to_have_count(1)
        snap("waiting")
        click("close")
        with page.expect_response(command("clock")):
            click("speed:4")
        page.wait_for_timeout(1130)
        with page.expect_response(lambda r: command("clock")(r) and r.request.post_data_json["speed"]==0) as stopped:
            click("speed:0")
        live=stopped.value.json()
        first=live["city"]["trains"][0]
        assert first["load"]==7 and first["destinations"]==[[1,7]], first
        page.wait_for_timeout(200)
        snap("aboard")
        if args.channel=="chrome":
            page.evaluate("""()=>{
              window.trainCalls=0;
              const start=AudioBufferSourceNode.prototype.start;
              AudioBufferSourceNode.prototype.start=function(...args){
                const result=start.apply(this,args);
                if(args.length===3 && args[1]===0 && this.buffer.duration<3)trainCalls++;
                return result;
              };
            }""")
        _,_,a,b,t,*_=live["frames"][-1][0]
        u=3.125*t*t if t<.2 else 1-3.125*(1-t)**2 if t>.8 else (t-.1)*1.25
        train=tuple(x+(y-x)*u for x,y in zip(xy_for(a),xy_for(b)))
        if width<1200:
            page.touchscreen.tap(*train)
        else:
            page.mouse.click(*train)
        expect(page.locator(".mc-info")).to_contain_text("乘客最终目的站")
        expect(page.locator('.mc-info [data-destination="1"]')).to_contain_text("7 人")
        expect(page.locator(".mc-info")).to_contain_text("下一站，星湖中心")
        if args.channel=="chrome":
            page.wait_for_function("trainCalls===1")
        click("reannounce")
        if args.channel=="chrome":
            page.wait_for_function("trainCalls===2")
        expect(page.locator(".mc-cabin")).to_contain_text("7 人 · 空 1 位")
        expect(page.locator(".mc-seats svg")).to_have_count(7)
        expect(page.locator(".mc-seats i")).to_have_count(1)
        snap("onboard-detail")
        click("close")
        click("details")
        click("passengers")
        expect(page.locator(".mc-dialog[open] .mc-manifest")).to_contain_text("车上 7 人")
        snap("passenger-board")
        click("dismiss")
        click("details")
        if direct:
            longer=fleet_drag(tile("stock","cars"),mid(),"分配 1 节")
            assert longer["trains"][0]["capacity"]==16
            expect(page.locator("[data-recall]")).to_have_count(0)
            snap("two-cars")
            scale=math.dist(xy_for(a),xy_for(b))/math.dist(
                [data["places"][a][k] for k in ("x","y")],
                [data["places"][b][k] for k in ("x","y")])
            rear=page.evaluate("""async ([s,a,b,u,scale])=>{
                const {coaches}=await import('/metro/coaches.js?v=20261219-size1');
                const t={...s.trains[0],seats:[{},{}]};
                return coaches(s,s.lines[0],{a,b,u,i:0},t,scale,false)[1];
            }""",[longer,a,b,u,scale])
            data["places"].append(rear)
            station(-1)
            expect(page.locator(".mc-cabin")).to_have_count(2)
            expect(page.locator(".mc-cabin").first).to_contain_text("4 人 · 空 4 位")
            expect(page.locator(".mc-cabin").last).to_contain_text("3 人 · 空 5 位")
            snap("seat-plan")
            click("close")
            shorter=fleet_drag(xy_for(-1),tile("stock","cars"),"收回 1 节")
            assert shorter["trains"][0]["load"]==7 and shorter["trains"][0]["capacity"]==8
            data["places"].pop()
        click("speed:4")
        expect(page.locator(".mc-task")).to_contain_text("4/10",timeout=10000)
        snap("run")
        click("speed:0")
        page.wait_for_timeout(300)
        click("save")
        expect(page.locator(".mc-toast")).to_contain_text("存档")
        click("menu")
        click("load:"+str(res.value.json()["slot"]))
        expect(page.locator(".mc-task")).to_contain_text("4/10")
        if direct:
            inserted = stroke(mid(),xy_for(2),"插站")
            assert inserted["lines"][0]["stops"] == [0,2,1]
            with page.expect_response(command("undo")) as undone:
                click("undoBuild")
            assert undone.value.json()["city"]["lines"][0]["stops"] == [0,1]
            expect(page.locator('[data-m="redoBuild"]')).to_be_visible()
            a,b=xy_for(0),xy_for(1)
            handle=tuple(v+(v-u)*37/math.dist(a,b) for u,v in zip(a,b))
            extended=stroke(handle,xy_for(2),"延长")
            assert extended["lines"][0]["stops"]==[0,1,2]
            expect(page.locator(".mc-task")).to_contain_text("5/10")
            # The bent first segment no longer passes through the chord midpoint.
            point=page.evaluate("""async city=>{
                const {curve,onCurve}=await import('/metro/plan.js?v=20261218-seat1');
                return onCurve(curve(city,city.lines[0],0,1),.5);
            }""",extended)
            data["places"].append(point)
            station(-1)
            expect(page.locator(".mc-build")).to_contain_text("列车")
            page.wait_for_timeout(150)
            snap("quick")
            with page.expect_response(command("line")) as boosted:
                click("boost:count")
            assert boosted.value.json()["city"]["lines"][0]["count"]==2
            expect(page.locator(".mc-task")).to_contain_text("6/10")
            if cdp:
                cdp.detach()
            if width==1366:
                # Edit in motion. A line update must not silently stop the clock.
                with page.expect_response(command("clock")):
                    click("speed:1")
                with page.expect_response(lambda r:command("clock")(r) and r.request.post_data_json.get("speed")==1):
                    reduced = stroke(xy_for(2),xy_for(1),"缩短")
                    assert reduced["lines"][0]["stops"]==[0,1]
                expect(page.locator('[data-m="speed:1"]')).to_have_class("active")
                with page.expect_response(command("clock")):
                    click("speed:0")
                page.wait_for_timeout(150)
                restored = stroke(xy_for(1),xy_for(2),"延长")
                assert restored["lines"][0]["stops"]==[0,1,2]
                expect(page.locator(".mc-task")).to_contain_text("6/10")
        if width==1366 and args.channel=="chrome":
            click("scene")
            expect(page.locator(".mc-scene canvas")).to_be_visible()
            page.wait_for_timeout(900)
            snap("scene")
            page.locator('[data-view="layer"]').click()
            page.locator('[data-view="ground"]').click()
            page.locator('[data-view="follow"]').click()
            click("scene")
            expect(page.locator(".mc-scene")).to_have_count(0)
            click("more")
            click("full")
            page.wait_for_function("!!document.fullscreenElement")
            page.evaluate("document.exitFullscreen()")
        click("more")
        page.locator('dialog [data-m="report"]').click()
        expect(page.locator(".mc-dialog")).to_contain_text("调度建议")
        snap("report")
        click("dismiss")
        if width == 1366:
            click("edit:1")
            page.locator('[data-field="gap"]').select_option("5")
            click("commit")
            expect(page.locator(".mc-task")).to_contain_text("实习")
            expect(page.locator(".mc-route small")).to_contain_text("2 列")
            station(0)
            click("expand")
            # Expansion can leave the tutorial at 6/10. Wait for the new balance
            # before starting a draft, which the server response would clear.
            with page.expect_response(command("expand")) as expanded:
                click("ok")
            expect(page.locator(".mc-hud")).to_contain_text(f"资金 {expanded.value.json()['city']['cash']}")
            expect(page.locator(".mc-task")).to_contain_text("6/10")
            click("newLine")
            for a in (1,2,3,4,5):
                station(a)
            click("undo")
            click("redo")
            click("details")
            click("commit")
            expect(page.locator(".mc-task")).to_contain_text("10/10")
            click("speed:8")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("城市运营报告", timeout=25000)
            snap("tutorial")
            with page.expect_download() as download:
                click("export")
            assert download.value.path().stat().st_size > 10000
            page.locator('dialog [data-m="menu"]').click()
            click("challenge")
            with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
                click("level:1")
            data = res.value.json()["city"]
            expect(page.locator(".mc-stage")).to_be_visible()
            click("newLine")
            for a in (0,2,1,3):
                station(a)
            click("details")
            click("commit")
            expect(page.locator(".mc-build")).to_be_hidden()
            click("speed:8")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("首通奖励已入账",timeout=26000)
            page.wait_for_timeout(500)
            snap("win")
            page.locator('dialog [data-m="menu"]').click()
        else:
            click("menu")
        if width==1366:
            click("sandbox")
            page.locator("select[name=terrain]").select_option("plain")
            with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="new") as res:
                click("free")
            data=res.value.json()["city"]
            expect(page.locator(".mc-stage")).to_be_visible()
            page.wait_for_timeout(160)
            # Trace a loop without visiting the planner or confirming in a drawer.
            pointer("Start",xy_for(0))
            for stop in (1,2,0):
                pointer("Move",xy_for(stop))
            expect(page.locator(".mc-hint")).to_contain_text("闭环")
            with page.expect_response(command("line")) as loop:
                pointer("End",xy_for(0))
            ring=loop.value.json()["city"]["lines"][0]
            assert ring["loop"] and ring["stops"]==[0,1,2]
            with page.expect_response(command("undo")) as undone:
                click("undoBuild")
            assert not undone.value.json()["city"]["lines"]
            expect(page.locator('[data-m="redoBuild"]')).to_be_visible()
            click("newLine")
            station(0)
            station(1)
            saved_slot=res.value.json()["slot"]
            page.reload()
            expect(page.locator(".mc-home")).to_be_visible()
            click("load:"+str(saved_slot))
            expect(page.locator(".mc-task")).to_contain_text("2 站")
            click("details")
            page.locator('[data-field="insert"]').select_option("1")
            station(2)
            click("details")
            page.locator('[data-field="color"]').select_option("4")
            page.locator('[data-field="name"]').fill("环岛")
            page.locator('[data-field="loop"]').check()
            page.locator("details summary").first.click()
            page.locator('[data-height="1"]').select_option("-1")
            click("commit")
            expect(page.locator(".mc-build")).to_be_hidden()
            click("undoBuild")
            expect(page.locator('[data-m="redoBuild"]')).to_be_visible()
            click("redoBuild")
            expect(page.locator('[data-m="undoBuild"]')).to_be_visible()
            click("research")
            click("tech:0")
            click("develop:0")
            expect(page.locator(".mc-lab-title")).to_contain_text("1 级已生效")
            click("dismiss")
            click("more")
            click("study")
            page.fill("#mc-q0","3")
            click("answer:0")
            expect(page.locator(".mc-toast")).to_contain_text("回答正确")
            click("edit:1")
            page.locator('[data-field="loop"]').uncheck()
            click("drop:1")
            page.locator('[data-field="count"]').select_option("2")
            page.locator('[data-field="cars"]').select_option("2")
            click("commit")
            expect(page.locator(".mc-build")).to_be_hidden()
            with page.expect_response(command("clock")):
                click("speed:1")
            page.wait_for_timeout(3250)
            with page.expect_response(lambda r:command("clock")(r) and not r.request.post_data_json["speed"]) as pause:
                click("speed:0")
            paused=pause.value.json()
            page.wait_for_timeout(200)
            snap("bodies")
            _,idx,a,b,t,*_=paused["frames"][-1][0]
            assert (idx,a,b)==(0,0,1)
            u=3.125*t*t if t<.2 else 1-3.125*(1-t)**2 if t>.8 else (t-.1)*1.25
            def body(j):
                p,q=data["places"][:2]
                along=u-j*37/math.hypot(p["x"]-q["x"],p["y"]-q["y"])
                return tuple(x+(y-x)*along for x,y in zip(xy_for(0),xy_for(1)))
            short=fleet_drag(body(1),tile("stock","cars"),"收回 2 节")
            assert short["lines"][0]["cars"]==1 and len(short["trains"])==1
            with page.expect_response(command("clock")):
                click("speed:1")
            with page.expect_request(lambda r:r.url.endswith("/api/game") and r.post_data_json.get("action")=="line") as sent:
                one=fleet_drag(body(0),tile("stock","count"),"收回 1 列")
            assert sent.value.post_data_json["recall"]==0 and one["lines"][0]["count"]==1
            with page.expect_response(lambda r:command("clock")(r) and not r.request.post_data_json["speed"]):
                click("speed:0")
            page.wait_for_timeout(180)
            click("menu")
            click("archive")
            i=saved_slot
            click("rename:"+str(i))
            page.fill("#mc-name","新港")
            click("ok")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("新港")
            click("delete:"+str(i))
            click("ok")
            expect(page.locator(".mc-dialog[open]")).to_contain_text("城市存档")
            expect(page.locator(".mc-dialog[open]")).not_to_contain_text("新港")
            click("dismiss")
        page.locator(".mc-home [data-park=home]").click()
        expect(page.locator('[data-park="open-metro"]')).to_be_visible()
        assert not errors, errors
        print("OK", width,height,flush=True)
    except Exception:
        print(errors,page.locator("body").inner_text()[-600:],flush=True)
        snap("error")
        raise
    finally:
        context.close()


def check_dispatch(browser,base,token,args):
    """Exercise a real loop with both directions and a single-train change."""
    context=browser.new_context(viewport={"width":768,"height":1024},has_touch=True)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    def command(action):
        return page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")==action)

    try:
        page.goto(base+"/#metro")
        tap("sandbox")
        page.select_option("[name=terrain]","plain")
        with command("new") as start:
            tap("free")
        data=start.value.json()["city"]
        expect(page.locator(".mc-stage")).to_be_visible()
        tap("newLine")
        box=page.locator(".mc-world canvas").bounding_box()
        w,h=box["width"],box["height"]
        portrait=h>w*1.23
        scale=min(w/660,h/1000) if portrait else min(w/1000,h/660)
        for p in data["places"][:3]:
            x,y=p["x"]-500,p["y"]-330
            if portrait:
                x,y=-y,x
            page.touchscreen.tap(box["x"]+w/2+x*scale,box["y"]+h/2+y*scale)
        tap("details")
        page.check('[data-field="loop"]')
        pick=page.locator("[data-dispatch]")
        expect(pick).to_contain_text("逆时针")
        pick.select_option("0")
        expect(page.locator('[data-field="count"]')).to_have_value("2")
        tap("flip:1")
        expect(pick).to_have_value("1")
        tap("flip:1")
        expect(pick).to_have_value("0")
        pick.scroll_into_view_if_needed()
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/"loop-directions.png"))
        with command("line") as built:
            tap("commit")
        line=built.value.json()["city"]["lines"][0]
        assert line["directions"]==[1,-1],line
        expect(page.locator(".mc-build")).to_be_hidden()
        tap("speed:1")
        size=page.locator(".mc-train-size")
        toggle=page.locator("[data-size-toggle]")
        toggle.tap()
        size.locator('[data-size="65"]').tap()
        expect(size.locator("output")).to_have_text("65%")
        with command("clock") as running:
            pass
        assert running.value.json()["city"]["speed"]==1
        toggle.tap()
        tap("details")
        expect(page.locator('[data-m="train:1-2"]')).to_be_visible(timeout=15000)
        tap("speed:0")
        tap("train:1-2")
        expect(page.locator('[data-m="turn"]')).to_contain_text("改为")
        with command("turn") as changed:
            tap("turn")
        result=changed.value.json()["city"]
        assert result["lines"][0]["directions"]==[1,1]
        assert result["trains"][1]["direction"]==-1
        expect(page.locator('[data-m="turn"]')).to_contain_text("取消换向")
        if args.output:
            page.screenshot(path=str(args.output/"train-direction.png"))
        with command("turn") as undo:
            tap("turn")
        assert undo.value.json()["city"]["lines"][0]["directions"]==[1,-1]
        # Let the real dispatcher bring the two trains together on the
        # second span, then pause and tap each separated car on the canvas.
        tap("close")
        def travel(a,b):
            p,q=data["places"][a],data["places"][b]
            return 1+math.ceil(math.hypot(p["x"]-q["x"],p["y"]-q["y"])/64)

        meet=round(2+(travel(0,1)+line["gap"]+travel(0,2)+travel(1,2))/2)
        with command("clock") as tick:
            tap("speed:1")
        for _ in range(20):
            if tick.value.json()["city"]["t"]>=meet:
                break
            with command("clock") as tick:
                pass
        with command("clock") as stopped:
            tap("speed:0")
        paused=stopped.value.json()
        assert [f[2:4] for f in paused["frames"][-1]]==[[1,2],[2,1]]
        page.wait_for_timeout(220)
        if args.output:
            page.screenshot(path=str(args.output/"passing.png"))
        gap,heads=page.evaluate("""async ({city:s,frames})=>{
          const {coaches,separateTrains}=await import('/metro/coaches.js?v=20261219-size1');
          const box=document.querySelector('.mc-world canvas').getBoundingClientRect();
          const portrait=box.height>box.width*1.23;
          const k=Math.min(box.width/(portrait?660:1000),box.height/(portrait?1000:660));
          const cars=frames.at(-1).map(([id,i,a,b,t])=>{
            const u=t<.2?3.125*t*t:t>.8?1-3.125*(1-t)**2:(t-.1)*1.25;
            return coaches(s,s.lines[0],{i,a,b,u},{...s.trains[i],seats:[{}]},k,false,2,.65);
          });
          separateTrains(cars,k);
          const [[p],[q]]=cars;
          // Project the actual coach bodies, including curved approaches, onto
          // their possible separating axes. Centre distance depends on zoom.
          const radius=(v,a)=>v.hw*Math.abs(Math.cos(v.angle-a))+v.hh*Math.abs(Math.sin(v.angle-a));
          const gap=Math.max(...[p.angle,q.angle,p.angle+Math.PI/2,q.angle+Math.PI/2].map(a=>
            k*Math.abs((p.x-q.x)*Math.cos(a)+(p.y-q.y)*Math.sin(a))-radius(p,a)-radius(q,a)));
          return [gap,cars.map(([v])=>[box.x+box.width/2+(portrait?330-v.y:v.x-500)*k,
            box.y+box.height/2+(portrait?v.x-500:v.y-330)*k])];
        }""",paused)
        assert gap>=2.9,(gap,heads)
        for number,head in enumerate(heads,1):
            page.touchscreen.tap(*head)
            expect(page.locator(".mc-info")).to_contain_text(f"第 {number} 列车")
            tap("close")
        if args.channel=="chrome":
            tap("scene")
            expect(page.locator(".mc-scene canvas")).to_be_visible()
            toggle.tap()
            expect(size.locator("output")).to_have_text("65%")
            size.locator('[data-size="130"]').tap()
            toggle.tap()
            page.wait_for_timeout(450)
            if args.output:
                page.screenshot(path=str(args.output/"passing-3d.png"))
            tap("scene")
        toggle.tap()
        expect(size.locator("output")).to_have_text("130%" if args.channel=="chrome" else "65%")
        size.locator('[data-size="100"]').tap()
        expect(size.locator("output")).to_have_text("100%")
        toggle.tap()
        print("OK live resizing, compact passing trains selected separately",flush=True)
        tap("tools")
        tap("edit:1")
        page.select_option('[data-field="count"]',"4")
        pick.select_option("1")
        with command("line") as enlarged:
            tap("commit")
        assert enlarged.value.json()["city"]["lines"][0]["directions"]==[1]*4
        with command("clock") as tick:
            tap("speed:4")
        for _ in range(16):
            if tick.value.json()["city"]["t"]>=48:
                break
            with command("clock") as tick:
                pass
        assert tick.value.json()["city"]["t"]>=48
        with command("clock") as stopped:
            tap("speed:0")
        fleet=stopped.value.json()["frames"][-1]
        assert len(fleet)==4 and len({tuple(v[2:5]) for v in fleet})==4,fleet
        page.wait_for_timeout(220)
        if args.output:
            page.screenshot(path=str(args.output/"pack.png"))
        print("OK four clockwise trains at 4x",flush=True)
        assert not errors,errors
        print("OK loop counter-running, individual reversal and cancellation",flush=True)
    finally:
        context.close()


def check_reshape(browser,base,token,args):
    context=browser.new_context(viewport=dict(width=1024,height=768),has_touch=True)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.set_default_timeout(8000)
    def snap(label):
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/f"reshape-{label}.png"))
        assert page.locator(".mc-dialog").evaluate("e=>!e.open||e.scrollWidth<=e.clientWidth+1")
    def tap(key):
        page.locator(f'[data-m="{key}"]:visible').first.tap()
    def legend(opened):
        panel=page.locator(".mc-tools")
        tab=page.get_by_role("button",name="展开线路图例")
        if opened:
            expect(panel).to_be_visible()
            expect(tab).to_be_hidden()
        else:
            expect(panel).to_be_hidden()
            expect(tab).to_be_visible()
            box=tab.bounding_box()
            assert box["x"]==0 and box["width"]>=40
    def action(name,key):
        with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")==name) as response:
            tap(key)
        data=response.value.json()
        assert "city" in data,data.get("error")
        return data["city"]
    try:
        page.goto(base+"/#metro")
        old=action("load","load:1")
        assert old["places"][2]["hub"] and old["places"][2]["cap"]==40
        page.set_viewport_size(dict(width=1366,height=820))
        expect(page.locator(".mc-route")).to_have_count(2)
        legend(True)
        tap("tools")
        legend(False)
        snap("legend-folded")
        tap("openTools")
        legend(True)
        tap("tools")
        legend(False)
        tap("tools")
        legend(True)
        tap("trace:1")
        expect(page.locator(".mc-platform")).to_have_count(3)
        tap("trace:1")
        expect(page.locator(".mc-platform")).to_have_count(0)
        legend(True)
        tap("trace:1")
        expect(page.locator(".mc-platform.interchange")).to_contain_text(old["places"][2]["name"])
        snap("legend")
        page.locator('.mc-platform [data-m="trace:2"]').tap()
        expect(page.locator(".mc-platform")).to_have_count(2)
        tap("routeStop:2")
        expect(page.locator(".mc-info")).to_contain_text("换乘")
        tap("closeTools")
        legend(False)
        tap("openTools")
        legend(True)
        expect(page.locator(".mc-platform")).to_have_count(2)
        tap("organize")
        snap("short")
        tap("join:1-2")
        snap("through")
        merged=action("merge","ok")
        assert merged["lines"][0]["stops"]==[0,1,2,3] and len(merged["lines"])==1
        expect(page.locator('[data-m="undoBuild"]')).to_be_visible()
        assert action("undo","undoBuild")["lines"]==old["lines"]
        assert action("redo","redoBuild")["lines"]==merged["lines"]
        page.set_viewport_size(dict(width=390,height=844))
        legend(False)
        tap("openTools")
        legend(True)
        tap("closeTools")
        legend(False)
        snap("legend-folded-mobile")
        tap("tools")
        legend(True)
        tap("tools")
        legend(False)
        tap("tools")
        tap("organize")
        tap("organize:1")
        snap("split")
        page.select_option('[data-cut="1"]',"1")
        tap("divide:1")
        snap("split-plan")
        split=action("split","ok")
        assert [l["stops"] for l in split["lines"]]==[[0,1],[1,2,3]]
        assert split["places"][1]["hub"]
        tap("tools")
        tap("trace:1")
        snap("legend-mobile")
        tap("showTrace:1")
        expect(page.locator(".mc-tools")).to_be_hidden()
        tap("tools")
        tap("organize")
        tap("organize:3")
        tap("order:3")
        tap("down:1")
        snap("order")
        tap("ordered")
        adjusted=action("line","quickCommit")
        assert adjusted["lines"][1]["stops"]==[1,3,2]
        assert not errors,errors
        print("OK short-line consolidation, undo, redo, split, reorder",flush=True)
    finally:
        context.close()


def check_business(browser,base,token,args):
    context=browser.new_context(viewport=dict(width=768,height=1024),has_touch=True)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    def command(action):
        return page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")==action)

    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/f"business-{name}.png"))

    try:
        page.goto(base+"/#metro")
        tap("business")
        expect(page.locator(".mc-atlas button")).to_have_count(18)
        snap("cities")
        with command("new") as start:
            tap("town:0")
        city=start.value.json()["city"]
        assert city["title"]=="广州" and len(city["places"])==4
        expect(page.locator('[data-m="ledger"]')).to_contain_text("小镇")
        tap("newLine")
        box=page.locator(".mc-world canvas").bounding_box()
        w,h=box["width"],box["height"]
        portrait=h>w*1.23
        scale=min(w/660,h/1000) if portrait else min(w/1000,h/660)
        for i in (0,2,1,3):
            p=city["places"][i]
            x,y=p["x"]-500,p["y"]-330
            if portrait:
                x,y=-y,x
            page.touchscreen.tap(box["x"]+w/2+x*scale,box["y"]+h/2+y*scale)
        tap("details")
        page.check('[data-field="loop"]')
        page.select_option('[data-field="count"]',"3")
        with command("line"):
            tap("commit")
        expect(page.locator(".mc-build")).to_be_hidden()
        for _ in range(3):
            with command("clock"):
                tap("speed:8")
            for _ in range(15):
                with command("clock") as tick:
                    pass
                city=tick.value.json()["city"]
                if not city["speed"] or city["t"]>=60:
                    break
            if city["t"]>=60:
                break
        assert city["t"]==60 and len(city["places"])==5 and city["extent"]>1,city["development"]
        page.wait_for_timeout(400)
        snap("growth")
        if city["speed"]:
            with command("clock") as stopped:
                tap("speed:0")
            city=stopped.value.json()["city"]
            assert not city["speed"]
        tap("ledger")
        expect(page.locator(".mc-growth")).to_contain_text("天河公园")
        snap("ledger")
        tap("district")
        expect(page.locator(".mc-dialog")).to_be_hidden()
        page.wait_for_timeout(200)
        snap("focus")
        tap("reset")
        with command("save"):
            tap("save")
        expect(page.locator(".mc-toast")).to_contain_text("已保存")
        tap("menu")
        tap("archive")
        expect(page.locator(".mc-dialog")).to_contain_text("小镇")
        with command("load") as loaded:
            page.locator('.mc-dialog [data-m="load:1"]').tap()
        restored=loaded.value.json()["city"]
        for key in ("growth","extent","places","trains","lines","t","cash"):
            assert restored[key]==city[key],key
        page.set_viewport_size(dict(width=390,height=844))
        tap("ledger")
        assert page.locator(".mc-dialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        snap("phone")
        if city["development"]["plan"]:
            tap("access")
            expect(page.locator('[data-m="quickCommit"]')).to_be_visible()
            snap("access")
            with command("line") as issued:
                tap("quickCommit")
            connected=issued.value.json()["city"]
            assert any(4 in l["stops"] for l in connected["lines"])
            assert not connected["development"]["plan"]
        assert not errors,errors
        print("OK enterprise city selection, expansion, ledger, resume",flush=True)
    finally:
        context.close()


def check_wayfinding(browser,base,token,args):
    context=browser.new_context(viewport=dict(width=1024,height=768),has_touch=True,device_scale_factor=2)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()
    def snap(name):
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/f"atlas-{name}.png"),scale="css")
    try:
        if args.channel=="webkit":
            page.add_init_script("""{
              const get=HTMLCanvasElement.prototype.getContext;
              HTMLCanvasElement.prototype.getContext=function(kind,...rest){
                if(kind==="2d"&&!this.isConnected&&this.width>1100){
                  window.noCache=true;
                  return null;
                }
                return get.call(this,kind,...rest);
              };
            }""")
        page.goto(base+"/#metro")
        tap("load:1")
        mini=page.locator(".mc-mini")
        expect(mini).to_be_visible()
        expect(mini.locator("rect")).to_have_count(1)
        snap("overview")
        if args.channel=="webkit":
            assert page.evaluate("window.noCache")
        def view():
            return mini.locator("rect").evaluate("r=>['x','y','width','height'].map(k=>+r.getAttribute(k))")
        original=view()
        box=mini.bounding_box()
        page.touchscreen.tap(box["x"]+box["width"]*.3,box["y"]+box["height"]*.6)
        page.wait_for_timeout(260)
        assert view()[2]<original[2]*.8
        x,y=box["x"]+box["width"]*.3,box["y"]+box["height"]*.6
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+box["width"]*.42,y,steps=8)
        page.mouse.up()
        page.wait_for_timeout(260)
        assert view()[0]>original[2]*.35
        tap("mini")
        expect(mini).to_be_hidden()
        tap("mini")
        expect(mini).to_be_visible()
        tap("locate")
        page.locator(".mc-query").fill("不存在")
        expect(page.locator(".mc-results")).to_contain_text("没有匹配")
        page.locator(".mc-query").fill("西关")
        snap("search")
        page.locator('.mc-results [data-m="jump:0"]').tap()
        expect(page.locator(".mc-toast")).to_contain_text("西关")
        page.wait_for_timeout(220)
        snap("stop")
        # The planning canvas rotates when its own aspect ratio passes 1.23.
        page.set_viewport_size(dict(width=640,height=1024))
        expect(mini).to_have_class("mc-mini upright")
        tap("locate")
        page.locator(".mc-query").fill("1号线")
        tap("route:1")
        page.wait_for_timeout(220)
        snap("route")
        tap("reset")
        page.wait_for_timeout(220)
        assert view()[2]>view()[0] and view()[0]==0
        page.set_viewport_size(dict(width=390,height=844))
        tap("locate")
        page.locator(".mc-shortcuts button").nth(1).tap()
        expect(page.locator(".mc-toast")).to_contain_text("人候车")
        tap("mini")
        expect(mini).to_be_hidden()
        with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("action")=="save") as resp:
            tap("save")
        result=resp.value.json()["city"]
        assert result["t"]==0 and len(result["lines"])==1 and len(result["places"])==60
        toggle=page.locator("[data-size-toggle]")
        slider=page.locator(".mc-train-size input")
        toggle.tap()
        expect(slider).to_have_value("100")
        box=slider.bounding_box()
        page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
        page.mouse.down()
        page.mouse.move(box["x"]+box["width"]*.2,box["y"]+box["height"]/2,steps=5)
        page.mouse.up()
        changed=slider.input_value()
        assert 50<=int(changed)<90
        expect(page.locator(".mc-train-size output")).to_have_text(changed+"%")
        snap("size")
        page.reload()
        tap("load:1")
        toggle.tap()
        expect(slider).to_have_value(changed)
        slider.press("Escape")
        expect(slider).to_be_hidden()
        print("OK slider drag, local preference reload and Escape",flush=True)
        assert not errors,errors
        print("OK minimap, touch, drag, station/line search, rotations, unchanged city",flush=True)
    finally:
        context.close()


def check_ipad(browser, device, base, token, args):
    # Reproduce a missing Canvas API, then repeat with no memory for a backdrop.
    for no_background in (False, True):
        context = browser.new_context(**device)
        context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
        try:
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.add_init_script("delete CanvasRenderingContext2D.prototype.roundRect")
            if no_background:
                page.add_init_script("""{
                    const get = HTMLCanvasElement.prototype.getContext;
                    HTMLCanvasElement.prototype.getContext = function(kind, ...rest) {
                        if (kind === '2d' && !this.isConnected && this.width >= 1100) {
                            window.blockedLayers = (window.blockedLayers || 0) + 1;
                            return null;
                        }
                        return get.call(this,kind,...rest);
                    };
                }""")
            page.goto(base+"/#metro")
            page.locator('[data-m="tutorial"]').first.tap()
            canvas = page.locator(".mc-world canvas")
            expect(canvas).to_be_visible()
            assert page.evaluate("typeof CanvasRenderingContext2D.prototype.roundRect")=="undefined"

            def painted():
                # Check actual pixels. A valid DOM and a correctly sized canvas
                # alone did not catch a fatal error on the first drawing call.
                page.wait_for_function("""()=>{
                    const c=document.querySelector('.mc-world canvas');
                    if (!c || c.height<400 || c.width<400) return false;
                    const ctx=c.getContext('2d'), colors=new Set();
                    const data=ctx.getImageData(0,0,c.width,c.height).data;
                    const pixels=new Uint32Array(data.buffer);
                    for(let i=0;i<pixels.length;i+=337) {
                        colors.add(pixels[i]);
                        if(colors.size>25)return true;
                    }
                    return false;
                }""", timeout=6000)
                assert not errors, errors

            painted()
            if no_background:
                assert page.evaluate("window.blockedLayers")>=2
            if args.output:
                args.output.mkdir(exist_ok=True,parents=True)
                page.screenshot(path=str(args.output/f"ipad-background-{not no_background}.png"),scale="css")
            page.set_viewport_size(dict(width=1080,height=810))
            page.wait_for_function("""()=>{
                const c=document.querySelector('.mc-world canvas');
                return c.clientWidth>c.clientHeight && c.width===c.clientWidth*2;
            }""",timeout=6000)
            painted()
            page.locator('[data-m="newLine"]:visible').first.tap()
            expect(page.locator(".mc-task")).to_contain_text("点选")
            page.locator('[data-m="cancel"]:visible').first.tap()
            print("OK iPad WebKit without roundRect, background",not no_background,flush=True)
        finally:
            context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path)
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--ipad",action="store_true",help="Run only the WebKit iPad fallback checks")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"city.sqlite3"
        token=seed(lan,server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.ipad or args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                if not args.ipad:
                    import json,time
                    import metro_city,metro_network
                    from contextlib import closing
                    state=metro_city.new_city(dict(mode="business",city="广州"),11)
                    state.update(run="wayfinding",day="2026-12-19")
                    metro_network.edit(state,dict(action="line",stops=[0,2,1,3],loop=True,count=2,directions=[1,-1]))
                    import random
                    for i in range(56):
                        assert metro_city.district(state,random.Random(70+i),{0,1,2,3},i,3500)
                    with closing(lan.connect(server.database)) as db,db:
                        db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                                   ("benchmark",1,1,json.dumps(state),time.time(),"",0,0))
                    check_wayfinding(browser,"http://"+host,token,args)
                    rearrange=Path(folder)/"rearrange.sqlite3"
                    token=seed(lan,rearrange)
                    state=metro_city.new_city(dict(mode="sandbox",size=10,terrain="plain"),11)
                    state.update(run="split",day="2026-12-19")
                    for ids in ([0,1,2],[3,2]):
                        metro_network.edit(state,dict(action="line",stops=ids,count=2))
                    # Simulate a legacy save with a shared station still awaiting conversion.
                    state["places"][2].update(hub=False,cap=24)
                    state["places"][2].pop("autoHub")
                    with closing(lan.connect(rearrange)) as db,db:
                        db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
                                   ("benchmark",1,1,json.dumps(state),time.time(),"",0,0))
                    server.database=rearrange
                    check_reshape(browser,"http://"+host,token,args)
                    business=Path(folder)/"business.sqlite3"
                    token=seed(lan,business)
                    server.database=business
                    check_business(browser,"http://"+host,token,args)
                    dispatch=Path(folder)/"dispatch.sqlite3"
                    token=seed(lan,dispatch)
                    server.database=dispatch
                    check_dispatch(browser,"http://"+host,token,args)
                    # The previous tab can still send a final park heartbeat.
                    # Finish seeding each DB before exposing it to the handler.
                    layouts=Path(folder)/"layouts.sqlite3"
                    token=seed(lan,layouts)
                    server.database=layouts
                    for width,height in [(1366,820),(1024,768),(768,1024),(390,844)]:
                        check(browser,"http://"+host,token,args,width,height)
                if args.ipad or args.channel=="webkit":
                    # The full UI run already occupies five of the six save slots.
                    ipad=Path(folder)/"ipad.sqlite3"
                    token=seed(lan,ipad)
                    server.database=ipad
                    check_ipad(browser,p.devices["iPad (gen 7)"],"http://"+host,token,args)
                browser.close()
        finally:
            server.shutdown()
