"""Cold lobby resource measurements and a solo expedition through the student UI."""
import json
import statistics
from contextlib import closing


def measure_loading(browser, url, cookie, token):
    samples = []
    for _ in range(3):
        ctx = browser.new_context(viewport={"width":390,"height":844})
        try:
            ctx.add_cookies([dict(name=cookie,value=token,url=url)])
            page = ctx.new_page()
            page.goto(url)
            nav = page.locator('nav [data-go="games"]:visible').first
            nav.evaluate("""el=>el.addEventListener('click',()=>{
              const start=performance.now();
              const observer=new MutationObserver(()=>{
                if(!document.querySelector('.park-entry'))return;
                observer.disconnect();
                requestAnimationFrame(()=>window.parkReadyMs=Math.round(performance.now()-start));
              });
              observer.observe(document.querySelector('main'),{subtree:true,childList:true});
            },{once:true})""")
            nav.click()
            page.wait_for_function("Number.isFinite(window.parkReadyMs)")
            samples.append(page.evaluate("""() => {
              const files=new Set([...parkFiles,...(typeof parkAppFiles==='undefined'?[]:Object.values(parkAppFiles).flat())]);
              const entries=performance.getEntriesByType('resource').filter(e=>files.has(new URL(e.name).pathname.split('/').pop()));
              return {ms:window.parkReadyMs,files:entries.length,
                      bytes:entries.reduce((total,e)=>total+e.encodedBodySize,0)};
            }"""))
            page.wait_for_load_state("networkidle")
        finally:
            ctx.close()
    print(json.dumps(dict(browser=browser.version, cold_lobby=samples,
                          median_ms=statistics.median(s["ms"] for s in samples))))


def run_expedition(browser, url, cookie, token, database):
    import lan
    from playwright.sync_api import expect
    with closing(lan.connect(database)) as db, db:
        db.execute("INSERT INTO progress VALUES(?,?,?,?)",("benchmark","draw:3:1","1",json.dumps("pokemon-25")))
    ctx = browser.new_context(viewport={"width":390,"height":844}, reduced_motion="reduce")
    try:
        ctx.add_cookies([dict(name=cookie,value=token,url=url)])
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        park_nav = page.locator('nav [data-go="games"]:visible').first
        park_nav.click()
        page.locator('[data-park="open-expedition"]').wait_for()
        assert page.evaluate("typeof mountExpeditionField==='undefined' && typeof mountPaperFlight==='undefined'")
        # Simulate one failed static resource. A retry must reuse already executed dependencies.
        page.route("**/expedition-story.js", lambda route: route.abort(), times=1)
        page.locator('[data-park="open-expedition"]').click()
        page.get_by_role("button",name="重新加载").click()
        page.locator('[data-park="solo-expedition"]').click()
        plan = page.get_by_role("button",name="战术暂停",exact=True)
        resume = page.get_by_role("button",name="继续执行")
        plan.click()
        expect(resume).to_be_visible()
        clock = page.locator(".rt-clock")
        frozen = clock.text_content()
        page.locator('.rt-field canvas').press("ArrowRight")
        expect(page.locator(".rt-roster")).to_contain_text("移动")
        page.get_by_role("button",name="留技能").click()
        expect(page.locator(".rt-message")).to_contain_text("已提示 AI")
        page.wait_for_timeout(750)
        expect(clock).to_have_text(frozen)
        page.reload()
        expect(resume).to_be_visible()
        expect(clock).to_have_text(frozen)
        expect(page.locator(".rt-roster")).to_contain_text("移动")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        resume.click()
        expect(plan).to_be_visible()
        expect(clock).not_to_have_text(frozen)
        # Leaving the park holds the solo field. Opening the same saved room loads its own assets.
        page.locator('nav [data-go="overview"]:visible').first.click()
        park_nav.click()
        expect(resume).to_be_visible()
        assert not errors, errors
        print(json.dumps(dict(browser=browser.version,solo_pause=True,refresh=True,route_pause=True,asset_retry=True)))
    finally:
        ctx.close()
