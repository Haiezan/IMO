"""Exercise the interactive street map, city economy and construction in a disposable LAN city."""
import json
from contextlib import closing
from pathlib import Path
from unittest.mock import patch


# Observe the same crane frames a player sees. At a suitable release, send an
# ordinary Space key to the stage; the HTTP payload and host clock are untouched.
RELEASE = """periods => new Promise((resolve,reject) => {
    const original = skyConstruction;
    let lastFrame = "frame pending";
    // If the host suspends the browser for over 1.5 s, the real game pauses.
    // Resume through the same button that is available to a human player.
    const resume = setInterval(()=>{
        const button=document.querySelector('.sky-game [data-sky="pause"]');
        if(button && !button.disabled && /继续/.test(button.textContent))button.click();
    },200);
    const timeout = setTimeout(() => {
        clearInterval(resume); skyConstruction=original; reject(Error("no safe release: "+lastFrame));
    },28000);
    skyConstruction = function(canvas,run,motion,card,tick,release,...rest) {
        original(canvas,run,motion,card,tick,release,...rest);
        if (release || canvas.closest('[aria-busy=true]')) return;
        // Rendering now interpolates subframes. Predict with the integer release
        // tick the game submits and the same full simulation used at contact.
        const releaseTick = Math.floor(tick), step = skyStepper(run,periods[run.site]);
        const load = step(releaseTick), atContact = step(releaseTick+(run.dropTicks??21));
        const offset = skyLandingOffset(run,load,atContact);
        const [lo,hi] = run.balance.safe;
        lastFrame = JSON.stringify({tick,offset,lo,hi,floors:run.floors.length});
        if (!Number.isFinite(offset) || Math.abs(offset)>.049 || offset<lo || offset>hi) return;
        skyConstruction=original;
        clearInterval(resume);
        clearTimeout(timeout);
        queueMicrotask(() => {
            canvas.dispatchEvent(new KeyboardEvent("keydown",{code:"Space",key:" ",bubbles:true}));
            resolve(releaseTick);
        });
    };
})"""


def open_skyline(page, url):
    diagnostics=[]
    def console_message(message):
        if message.type=="error":
            detail=[arg.evaluate("v => v instanceof Error ? v.stack : String(v)") for arg in message.args]
            diagnostics.append(message.text+" "+" ".join(detail))
    def failed(request):
        diagnostics.append(f"{request.method} {request.url}: {request.failure}")
    page.on("console",console_message)
    page.on("requestfailed",failed)
    try:
        page.goto(url)
        page.locator('nav [data-go="games"]:visible').first.click()
    except Exception as error:
        raise AssertionError(f"Game navigation missing at {page.url}: {page.locator('body').inner_text()[:650]}, {diagnostics}") from error
    finally:
        page.remove_listener("console",console_message)
        page.remove_listener("requestfailed",failed)
    page.locator('[data-park="open-skyline"]').click()
    root = page.locator(".sky-game")
    root.locator('[data-sky="mode-tower"]').wait_for()
    return root


def open_city(page, url):
    root=open_skyline(page,url)
    root.locator('[data-sky="mode-district"]').click()
    root.locator("canvas[data-city-map]").wait_for()
    return root


def skyline_receipt(page, op, trigger):
    from playwright.sync_api import expect
    with page.expect_response(lambda r:r.url.endswith("/api/game") and r.request.post_data_json.get("op")==op) as pending:
        trigger()
    receipt=pending.value
    assert receipt.ok,receipt.text()
    expect(page.locator(".sky-game")).not_to_have_attribute("aria-busy","true",timeout=12000)
    return receipt.json()


def place_floor(page, rules):
    from playwright.sync_api import expect
    expect(page.locator('.sky-game [data-sky="drop"]')).to_be_enabled()
    periods=[site["period"] for site in rules["sites"]]+[rules["towerSite"]["period"]]
    result=skyline_receipt(page,"skyDrop",lambda:page.evaluate(RELEASE,periods))
    mark=result["city"]["run"]["log"][-1]["mark"]
    assert mark=="PERFECT",mark
    return result


def observe_painted_map(page):
    # Keep the geometry of the actual last paint. Input below still travels
    # through the real browser canvas, hit tester and game event handlers.
    page.evaluate("""() => {
        const draw = skyDistrictMap;
        skyDistrictMap = function(canvas, options) {
            const spots = draw.call(this, canvas, options);
            window.qaStreet = {canvas, spots, paints:(window.qaStreet?.paints || 0)+1};
            return spots;
        };
    }""")


def click_building(page, command, *, touch=False):
    """Hit the visible roof, walls or ground, outside every native button."""
    target = page.locator(f'button[data-sky="{command}"][data-map-id]')
    target.wait_for()
    canvas = target.locator('xpath=ancestor::*[@data-map-area]').locator("canvas[data-city-map]")
    canvas.scroll_into_view_if_needed()
    identity = target.get_attribute("data-map-id")
    point = canvas.evaluate("""(canvas, id) => {
        const paint = window.qaStreet;
        if(!paint || paint.canvas !== canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const own = paint.spots.find(s => String(s.id) === id);
        if(!own) return null;
        const reach=Math.hypot(rect.width,rect.height);
        for(let radius=3;radius<reach;radius+=4) {
            const spokes=Math.max(8,Math.ceil(2*Math.PI*radius/5));
            for(let i=0;i<spokes;i++) {
                const a=2*Math.PI*i/spokes;
                const x=own.x+radius*Math.cos(a),y=own.y+radius*Math.sin(a);
                const sx=rect.left+x,sy=rect.top+y;
                if(x<2 || y<2 || x>rect.width-2 || y>rect.height-2 || sy<2 || sy>innerHeight-2)continue;
                if(String(skyDistrictHit(paint.spots,x,y))===id && document.elementFromPoint(sx,sy)===canvas)
                    return {x:sx,y:sy};
            }
        }
        return null;
    }""", identity)
    assert point, f"no exposed canvas hit for {command}"
    if touch:
        page.touchscreen.tap(point["x"], point["y"])
    else:
        page.mouse.click(point["x"], point["y"])
    from playwright.sync_api import expect
    expect(target).to_have_attribute("aria-pressed", "true")


def map_targets(page):
    """Check the complete mobile/desktop target surface, including landmarks."""
    canvas = page.locator(".sky-city-map canvas[data-city-map]")
    canvas.scroll_into_view_if_needed()
    return canvas.evaluate("""canvas => {
        const host = canvas.closest('.sky-city-map'), region=canvas.getBoundingClientRect();
        const buttons=[...host.querySelectorAll('button[data-map-id]')].filter(e=>e.offsetWidth);
        const boxes=buttons.map(button => {
            const r=button.getBoundingClientRect();
            return {id:button.dataset.mapId, action:button.dataset.sky, name:button.getAttribute('aria-label')||button.textContent.trim(),
                    x:r.x, y:r.y, w:r.width,h:r.height,
                    within:r.left>=region.left-1&&r.top>=region.top-1&&r.right<=region.right+1&&r.bottom<=region.bottom+1,
                    tab:button.tabIndex, reachable:!button.disabled};
        });
        const collisions=[];
        boxes.forEach((a,i)=>boxes.slice(i+1).forEach(b=>{
            const w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
            const h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
            if(w>1 && h>1)collisions.push([a.action,b.action,w,h]);
        }));
        return {boxes,collisions};
    }""")


def check_map_targets(page, minimum):
    result = map_targets(page)
    boxes = result["boxes"]
    assert len(boxes) >= minimum, result
    assert len({b["id"] for b in boxes}) == len(boxes), boxes
    assert all(b["within"] and b["name"] for b in boxes), boxes
    assert all(b["w"]>=44 and b["h"]>=44 for b in boxes), boxes
    assert not result["collisions"], result["collisions"]
    assert all(b["tab"] >= 0 for b in boxes if b["reachable"]), boxes
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    return len(boxes)


def check_segment(root, number, ids):
    from playwright.sync_api import expect
    expect(root).to_have_attribute("data-sky-view","town")
    map_region=root.locator('.sky-city-map[data-map-area="street"]')
    expect(map_region).to_have_attribute("data-street-segment",str(number))
    expect(map_region.locator("[data-map-id]")).to_have_count(len(ids))
    actual=map_region.locator("[data-map-id]").evaluate_all("els => els.map(e => e.dataset.mapId)")
    assert sorted(actual)==sorted(ids),(number,actual,ids)


def footprint(page, parcel):
    return page.evaluate("""id => {
        const p=qaStreet.spots.find(spot => spot.id === id);
        return p.polygon.map(point=>point.map(x=>Math.round(x*100)/100));
    }""",parcel)


@patch("skyline.secrets.randbelow", return_value=17)
def run_district(browser, url, cookie, token, database, _seed):
    from playwright.sync_api import expect
    import lan
    from test_skyline_district import Builder, simulated_crane
    ctx=browser.new_context(viewport=dict(width=390,height=844),has_touch=True,reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie,value=token,url=url)])
        page=ctx.new_page()
        errors=[]
        purchases=[]
        def watch_purchase(request):
            if request.url.endswith("/api/game") and request.post_data_json.get("op")=="skyBuyLot":
                purchases.append(request.post_data_json)
        page.on("request",watch_purchase)
        page.on("pageerror", lambda error: errors.append(str(error)))
        root=open_city(page,url)
        button=lambda cmd: root.locator(f'button[data-sky="{cmd}"]:visible').first

        def reload_city():
            # School progress has an independent background sync. Finish that
            # exchange before testing a city reload to isolate its lifecycle.
            page.wait_for_function("!syncing && !pendingRows().length")
            failures=[]
            def console_error(message):
                if message.type=="error":
                    failures.append([arg.evaluate("v => v instanceof Error ? String(v) + '\\n' + v.stack : String(v)") for arg in message.args])
            def failed_request(request):
                failures.append(f"{request.method} {request.url}: {request.failure}")
            page.on("console",console_error)
            page.on("requestfailed",failed_request)
            try:
                page.reload()
                expect(root.locator('[data-city-map]')).to_be_visible(timeout=15000)
            except Exception as error:
                raise AssertionError(f"City reload at {page.url}: {page.locator('body').inner_text()[:650]}, {failures}") from error
            finally:
                page.remove_listener("console",console_error)
                page.remove_listener("requestfailed",failed_request)

        def action(command, op):
            return skyline_receipt(page,op,button(command).click)

        def release():
            return place_floor(page,base)

        observe_painted_map(page)
        # A keyboard-only player can reach a parcel and return there after
        # dismissing its actions. The touch route then starts the real contract.
        for _ in range(80):
            page.keyboard.press("Tab")
            if button("plot-0").evaluate("b => b === document.activeElement"):
                break
        expect(button("plot-0")).to_be_focused()
        page.keyboard.press("Enter")
        expect(button("start")).to_be_visible()
        page.keyboard.press("Escape")
        expect(button("plot-0")).to_be_focused()
        check_segment(root,0,["plot-0","plot-1","plot-2","map-buy"])
        assert check_map_targets(page,4)==4
        expect(root.locator('[data-map-id="map-tower"]')).to_have_count(0)
        click_building(page,"map-buy",touch=True)
        expect(root.locator(".sky-map-panel")).to_contain_text("200")
        expect(button("confirm-buy")).to_have_count(0)
        button("close-panel").click()
        assert not purchases
        click_building(page,"plot-0",touch=True)
        base=action("start","skyStart")
        assert base["city"]["coins"]==0
        page.locator(".sky-stage").press("Escape")
        expect(button("drop")).to_be_disabled()
        expect(button("pause")).to_contain_text("继续")
        button("pause").click()
        expect(button("drop")).to_be_enabled()
        for _ in range(10):
            base=release()
        assert base["district"]["population"]==40
        earnings=base["city"]["coins"]
        expect(root.get_by_role("status").filter(has_text="新人口徽章「初灯街巷」")).to_be_visible()
        expect(button("plot-0")).to_have_attribute("aria-pressed","true")
        expect(root).to_contain_text("初灯街巷")
        click_building(page,"map-buy",touch=True)
        first_footprint=footprint(page,"map-buy")
        uses=root.locator("[data-buy-site]")
        page.evaluate("() => { window.qaHomePreview=document.querySelector('[data-city-map]').toDataURL(); }")
        uses.select_option("1")
        expect(root.locator(".sky-lot-forecast")).to_contain_text("640 金币")
        assert page.evaluate("qaHomePreview!==document.querySelector('[data-city-map]').toDataURL()")
        uses.select_option("0")
        expect(root.locator(".sky-lot-forecast")).to_contain_text("400 金币")
        button("buy-lot").click()
        expect(button("confirm-buy")).to_contain_text("200")
        button("cancel-buy").click()
        assert not purchases
        button("buy-lot").click()
        # Simulate a learning-point payment committed by a second session
        # while the first is confirming its separate city-coin purchase.
        page.wait_for_function("!syncing")
        wallet=page.locator("#header-points")
        points=int(wallet.text_content())
        with closing(lan.connect(database)) as db, db:
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",
                       ("benchmark","gamecost:3:sync-test","2099","3"))
        page.evaluate("()=>synchronize()")
        expect(wallet).to_have_text(str(points-3))
        expect(button("confirm-buy")).to_contain_text("200")
        bought=action("confirm-buy","skyBuyLot")
        assert bought["city"]["coins"]==earnings-200
        expect(button("lot-1")).to_have_attribute("aria-pressed","true")
        assert footprint(page,"lot-1")==first_footprint
        if button("close-panel").count():
            button("close-panel").click()
        click_building(page,"lot-1",touch=True)
        started=action("start-lot","skyStart")["city"]["run"]
        assert started["lot"]==1
        for _ in range(3):
            release()
        reload_city()
        recovered=action("resume","skyResume")["city"]["run"]
        assert recovered["id"]==started["id"] and len(recovered["floors"])==3 and recovered["lot"]==1
        for _ in range(3):
            release()
        settled=action("seal","skySeal")
        d=settled["district"]
        assert d["population"]==64 and settled["city"]["run"]["populationGain"]==24
        assert d["title"]=="邻里社区" and d["board"]["mine"]["rank"]==1
        expect(root).to_have_attribute("data-sky-view","result")
        button("lot-1").click()
        expect(button("lot-1")).to_have_attribute("aria-pressed","true")
        expect(root).to_contain_text("邻里社区")
        button("map-rank").click()
        expect(root.locator(".sky-rank")).to_contain_text("64 人")
        button("close-panel").click()
        button("map-buy").press("Space")
        page.locator("[data-buy-site]").select_option("1")
        button("buy-lot").click()
        # Drop only the receipt after the host has successfully committed it.
        # An unrelated heartbeat may arrive first, so match on the operation.
        page.evaluate("""() => {
            const original=window.fetch;
            window.fetch=async function(url,init) {
                const response=await original.call(this,url,init);
                if(url!=="/api/game" || !init?.body)return response;
                const request=JSON.parse(init.body);
                if(request.op!=="skyBuyLot")return response;
                window.fetch=original;
                if(!response.ok)throw Error("fixture purchase rejected");
                const ack=await response.json();
                window.lostDistrictReceipt={token:request.token,coins:ack.city.coins};
                throw new TypeError("fixture dropped the committed receipt");
            };
        }""")
        button("confirm-buy").click()
        expect(button("retry")).to_be_visible()
        lost=page.evaluate("lostDistrictReceipt")
        with page.expect_request(lambda r:r.url.endswith("/api/game") and r.post_data_json.get("op")=="skyBuyLot") as again:
            bought=action("retry","skyBuyLot")
        assert again.value.post_data_json["token"]==lost["token"]
        assert bought["city"]["coins"]==lost["coins"]
        assert [(p["lot"],p["site"]) for p in bought["district"]["lots"]]==[(1,0),(2,1)]
        # Build to either side of the first segment boundary through the UI.
        # Other purchases use normal host commands on the same test account.
        builder=Builder(database, "benchmark")
        with simulated_crane():
            for _ in range(2):
                builder.buy(0)
            if builder.call("skyStatus")["city"]["coins"]<580:
                builder.build(0)
        reload_city()
        originals=["plot-0","plot-1","plot-2"]
        check_segment(root,0,originals+[f"lot-{i}" for i in range(1,5)]+["map-buy"])
        button("map-buy").press("Enter")
        button("buy-lot").click()
        fifth=action("confirm-buy","skyBuyLot")
        assert fifth["district"]["totalLots"]==5 and fifth["district"]["saleSegment"]==1
        check_segment(root,0,originals+[f"lot-{i}" for i in range(1,6)])
        expect(button("lot-5")).to_have_attribute("aria-pressed","true")
        button("find-sale").click()
        check_segment(root,1,["map-buy"])
        expect(button("map-buy")).to_have_attribute("aria-pressed","true")
        root.locator("[data-buy-site]").select_option("0")
        button("buy-lot").click()
        sixth=action("confirm-buy","skyBuyLot")
        assert sixth["city"]["coins"]==fifth["city"]["coins"]-300
        expect(button("lot-6")).to_have_attribute("aria-pressed","true")
        sixth_run=action("start-lot","skyStart")["city"]["run"]
        assert sixth_run["lot"]==6 and sixth_run["site"]==0
        release()
        button("pause").click()
        button("town").click()
        check_segment(root,1,["lot-6","map-buy"])
        expect(button("lot-6")).to_have_attribute("aria-pressed","true")
        assert action("resume","skyResume")["city"]["run"]["id"]==sixth_run["id"]
        for _ in range(5):
            release()
        final=action("seal","skySeal")
        assert final["district"]["segment"]==1 and final["city"]["run"]["lot"]==6
        button("lot-6").click()
        check_segment(root,1,["lot-6","map-buy"])
        expect(button("lot-6")).to_have_attribute("aria-pressed","true")
        with simulated_crane():
            for _ in range(3):
                if builder.call("skyStatus")["city"]["coins"]<builder.district()["nextCost"]:
                    builder.build(0)
                builder.buy(0)
        reload_city()
        second=[f"lot-{i}" for i in range(6,10)]+["map-buy"]
        check_segment(root,1,second)
        button("lots-prev").click()
        check_segment(root,0,originals+[f"lot-{i}" for i in range(1,6)])
        for w,h in [(360,740),(390,844),(768,1024),(1366,900)]:
            page.set_viewport_size(dict(width=w,height=h))
            page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
            assert check_map_targets(page,8)==8
        button("lots-next").click()
        check_segment(root,1,second)
        button("lots-prev").click()
        expect(button("lot-5")).to_be_visible()
        button("lots-next").click()
        check_segment(root,1,second)
        queries=[]
        def track_lookup(request):
            if request.url.endswith("/api/game") and request.post_data_json.get("op")=="skyDistrict":
                queries.append(request.post_data_json)
        page.on("request",track_lookup)
        button("map-find").click()
        lookup=root.locator("input[data-find-lot]")
        lookup.fill("10")
        button("find-lot").click()
        expect(lookup).to_have_attribute("aria-invalid","true")
        expect(root.locator("[data-lot-find-note]")).to_contain_text("9")
        expect(button("lot-9")).to_be_visible()
        assert not queries, queries
        lookup.fill("1")
        lookup.press("Enter")
        expect(root.locator(".sky-map-panel h3")).to_contain_text("1 号")
        expect(button("lot-1")).to_have_attribute("aria-pressed","true")
        assert len(queries)==1, queries
        expect(root.locator(".sky-map-panel")).to_contain_text("6 层")
        with simulated_crane():
            for _ in range(5):
                if builder.call("skyStatus")["city"]["coins"]<builder.district()["nextCost"]:
                    builder.build(0)
                builder.buy(0)
        reload_city()
        button("lots-next").click()
        check_segment(root,1,[f"lot-{i}" for i in range(6,14)])
        button("map-find").click()
        lookup.fill("14")
        lookup.press("Enter")
        check_segment(root,2,["lot-14","map-buy"])
        expect(button("lot-14")).to_have_attribute("aria-pressed","true")
        button("lots-prev").click()
        check_segment(root,1,[f"lot-{i}" for i in range(6,14)])
        button("modes").click()
        action("mode-tower","skyStatus")
        expect(root).to_have_attribute("data-sky-view","tower")
        button("modes").click()
        action("mode-district","skyStatus")
        check_segment(root,1,[f"lot-{i}" for i in range(6,14)])
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version,earned=earnings,prices=[200,220],
                              residents=d["population"],rank=d["board"]["mine"]["rank"],lots=2,
                              resume_verified=True,receipt_retry=True,paged_lots=[9,14],
                              direct_lookup=True,invalid_lookup_requests=0,quote_survived_sync=True,
                              touched_map="plot-0,map-buy,lot-1",keyboard=True,pause=True,
                              stable_foundation=True,restored_segment=1,segment_boundaries=[[5,6],[13,14]],sixth_parcel_sealed=True,
                              mixed_map_widths=[360,390,768,1366],page_errors=len(errors))))
    finally:
        ctx.close()


def capture_streets(browser, url, cookie, token, database, output):
    """Capture genuine fresh and established streets, using the same city at each display size."""
    from playwright.sync_api import expect
    from test_skyline_district import Builder, simulated_crane
    output = Path(output)
    output.mkdir(parents=True,exist_ok=True)
    captures = {}
    errors = []

    def capture(mature, mobile):
        width,height = (390,844) if mobile else (1366,900)
        device = "mobile" if mobile else "desktop"
        ctx = browser.new_context(viewport=dict(width=width,height=height),has_touch=mobile,
                                  device_scale_factor=2 if mobile else 1,reduced_motion="reduce")
        try:
            ctx.add_cookies([dict(name=cookie,value=token,url=url)])
            page=ctx.new_page()
            page.on("pageerror",lambda error:errors.append(str(error)))
            root=open_city(page,url)
            if mature:observe_painted_map(page)
            for segment in ((0,1) if mature else (0,)):
                if segment:
                    root.locator('[data-sky="lots-next"]').click()
                ids=([f"lot-{i}" for i in range(6,9)]+["map-buy"] if segment else
                     ["plot-0","plot-1","plot-2"]+([f"lot-{i}" for i in range(1,6)] if mature else ["map-buy"]))
                check_segment(root,segment,ids)
                canvas=root.locator('[data-map-area="street"] canvas[data-city-map]')
                expect(canvas).to_be_visible()
                page.evaluate("() => document.fonts.ready")
                page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                count=check_map_targets(page,len(ids))
                assert count==len(ids)
                for selector in ("[data-buy-site]",".sky-rank","[data-find-lot]"):
                    assert not root.locator(selector+":visible").count(), f"{selector} obscures segment {segment}"
                # Keep the image names used by the existing screenshots command.
                area="expansion" if segment else "original"
                stem=f"{'mature' if mature else 'new'}-{area}-{device}"
                if not mature:
                    page.evaluate("scrollTo(0,0)")
                    page.screenshot(path=output/"new-city-first-screen.png",animations="disabled")
                root.screenshot(path=output/(stem+".png"),animations="disabled")
                captures[stem]={"targets":count,"width":width,"visible_characters":len(root.inner_text())}
                print(f"Saved {output/(stem+'.png')}",flush=True)
                if mature:
                    # A real UI redraw gives the observer the same scene a
                    # player sees. Visit every plot using just its art.
                    root.locator('[data-sky="map-rank"]').click()
                    root.locator('[data-sky="close-panel"]').click()
                    page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                    first=page.evaluate("qaStreet.paints")
                    page.wait_for_timeout(550)
                    idle=page.evaluate("qaStreet.paints")-first
                    assert idle<=1, f"static district repainted {idle} times in 550 ms"
                    captures[stem]["idle_paints_550ms"]=idle
                    for command in ids:
                        click_building(page,command,touch=mobile)
                        expect(root.locator(".sky-map-panel h3")).to_be_visible()
                        root.locator('[data-sky="close-panel"]').click()
                    captures[stem]["physical_hits"]=len(ids)
        finally:
            ctx.close()

    # First open the untouched game's city so the first-session screenshot
    # contains exactly the choices a new resident encounters.
    capture(False,False)
    builder=Builder(database,"benchmark")
    with simulated_crane():
        for site,color in enumerate(("amber","aqua","rose")):
            builder.build(site)
            builder.call("skyLight",site=site,color=color)
        for lot,(site,height) in enumerate(((0,6),(1,10),(2,18),(0,10),(1,16),(2,24),(0,8),(1,0)),1):
            builder.buy(site)
            if height:
                builder.build(site,lot=lot,seal_at=height)
    district=builder.district()
    assert district["totalLots"]==8 and district["population"]>0
    capture(True,False)
    capture(True,True)
    assert not errors,errors
    print(json.dumps(dict(browser=browser.version,population=district["population"],
                          parcels=district["totalLots"],images=captures,page_errors=len(errors))))


@patch("skyline.secrets.randbelow", return_value=17)
def run_modes(browser, url, cookie, token, output, _seed):
    """Play both save slots on a new account and verify their scores, UI and returns."""
    from playwright.sync_api import expect
    ctx=browser.new_context(viewport=dict(width=1366,height=900),reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie,value=token,url=url)])
        page=ctx.new_page()
        calls,errors=[],[]
        def observe(request):
            if request.url.endswith("/api/game"):
                data=request.post_data_json or {}
                if data.get("op","").startswith("sky"): calls.append((data["op"],data.get("mode")))
        page.on("request",observe)
        page.on("pageerror",lambda error:errors.append(str(error)))
        root=open_skyline(page,url)
        button=lambda key:root.locator(f'button[data-sky="{key}"]:visible').first
        def action(key, op):
            return skyline_receipt(page,op,button(key).click)
        def view(name):
            expect(root).to_have_attribute("data-sky-view",name)
        def snapshot(name):
            for width,height in ((360,740),(390,844),(768,1024),(1366,900)):
                page.set_viewport_size(dict(width=width,height=height))
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(name,width)
            if output:
                output.mkdir(parents=True,exist_ok=True)
                page.evaluate("() => document.fonts.ready")
                page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                root.screenshot(path=output/(name+".png"),animations="disabled")
        def street_is_hidden():
            for key in ("district","map-buy","map-rank","map-find","mode-district","plot-0"):
                expect(button(key)).to_have_count(0)
            expect(root.locator("[data-city-map]")).to_have_count(0)
        def park_run(home):
            button("pause").click()
            expect(button("drop")).to_be_disabled()
            button("town").click()
            view(home)
            expect(button("resume")).to_be_enabled()
        def refresh(home):
            page.wait_for_function("!syncing && !pendingRows().length")
            page.reload()
            view(home)
            expect(button("resume")).to_be_enabled()
        def switch(mode):
            button("modes").click()
            view("modes")
            return action("mode-"+mode,"skyStatus")

        view("modes")
        expect(button("mode-district")).to_be_visible()
        expect(button("mode-tower")).to_be_visible()
        snapshot("01-mode-selection")
        button("mode-tower").focus()
        rules=skyline_receipt(page,"skyStatus",lambda:page.keyboard.press("Enter"))
        view("tower")
        street_is_hidden()
        snapshot("03-tower-home")
        tower=action("tower-start","skyStart")["city"]["run"]
        assert tower["site"]==3 and not tower["tutorial"]
        place_floor(page,rules)
        park_run("tower")
        assert ("skyStatus","district") not in calls

        district=switch("district")
        view("town")
        assert district["city"]["run"] is None and district["city"]["coins"]==district["district"]["population"]==0
        check_segment(root,0,["plot-0","plot-1","plot-2","map-buy"])
        expect(button("tower-start")).to_have_count(0)
        snapshot("02-original-three-plots")
        button("plot-0").click()
        first=action("start","skyStart")["city"]["run"]
        place_floor(page,rules)
        park_run("town")
        refresh("town")
        resumed=action("resume","skyResume")["city"]["run"]
        assert resumed["id"]==first["id"]!=tower["id"] and len(resumed["floors"])==1
        for _ in range(5):
            place_floor(page,rules)
        settled=action("seal","skySeal")
        view("town")
        wallet,pop=settled["city"]["coins"],settled["district"]["population"]
        assert wallet>0 and pop==24
        button("plot-0").click()
        street=action("start","skyStart")["city"]["run"]
        place_floor(page,rules)
        park_run("town")

        saved=switch("tower")["city"]["run"]
        assert saved["id"]==tower["id"] and len(saved["floors"])==1
        refresh("tower")
        street_is_hidden()
        resumed=action("resume","skyResume")["city"]["run"]
        assert resumed["id"]==tower["id"] and len(resumed["floors"])==1
        place_floor(page,rules)
        button("pause").click()
        page.once("dialog",lambda dialog:dialog.accept())
        ended=action("leave","skyLeave")["city"]
        view("result")
        street_is_hidden()
        result=ended["run"]
        assert result["phase"]=="done" and len(result["floors"])==2
        assert result["residents"]==16
        assert ended["towerRecords"]["residents"]==ended["towerRecords"]["floors"]=={"floors":2,"residents":16}
        expect(root.locator(".sky-tower-score")).to_contain_text(str(result["residents"])+" 人")
        button("town").click()
        view("tower")
        street_is_hidden()
        button("album").click()
        view("album")
        expect(root.get_by_role("heading",name="大楼成就图鉴")).to_be_visible()
        expect(button("filter-人口")).to_have_count(0)
        button("town").click()
        button("receipt").click()
        view("result")
        rematch=action("tower-start","skyStart")["city"]["run"]
        assert rematch["id"]!=tower["id"] and rematch["site"]==3 and rematch["windSpeed"]==result["windSpeed"]
        button("pause").click()
        cancelled=action("leave","skyLeave")["city"]
        assert cancelled["run"]["reason"]=="cancel" and cancelled["towerRecords"]==ended["towerRecords"]
        button("town").click()
        view("tower")
        final=switch("district")
        view("town")
        saved=final["city"]["run"]
        assert saved["id"]==street["id"] and len(saved["floors"])==1 and saved["phase"]=="play"
        assert (final["city"]["coins"],final["district"]["population"])==(wallet,pop)
        for op in ("skyStatus","skyStart","skyResume","skyDrop","skySeal","skyLeave"):
            modes=[mode for action_name,mode in calls if op==action_name]
            assert modes and all(m in ("district","tower") for m in modes),(op,modes)
        assert not errors,errors
        print(json.dumps(dict(browser=browser.version,new_account_opens_tower=True,independent_saves=True,
            refreshes=["district","tower"],street_parcels=3,street_population=pop,street_coins=wallet,
            tower_floors=2,tower_residents=result["residents"],rematch=True,page_errors=len(errors))))
    finally:
        ctx.close()
