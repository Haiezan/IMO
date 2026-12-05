"""Record genuine UI actions on a fresh disposable host, with an original sample math problem."""
from pathlib import Path
from contextlib import contextmanager
import json
import tempfile
import shutil
import base64
from playwright.sync_api import sync_playwright, expect
from demo_host import ROOT, STUDENT, create

OUT = ROOT/"marketing"
SHOTS = OUT/"assets/screenshots"
CLIPS = OUT/"assets/recordings"
for folder in (SHOTS, CLIPS, OUT/"assets/logos"):
    folder.mkdir(parents=True, exist_ok=True)
shutil.copyfile(ROOT/"dist/client/atlas-512.png", OUT/"assets/logos/atlas.png")

def sample_bank(route):
    svg = '<svg xmlns="http://www.w3.org/2000/svg" width="840" height="148"><rect width="100%" height="100%" fill="#fffefa"/><g font-family="Microsoft YaHei" fill="#203930"><text x="26" y="40" font-size="18">原创演示题　/　规律探索</text><text x="26" y="89" font-size="27">按相同的规律摆数卡：1，3，5，7，下一张是几？</text></g></svg>'
    image = "data:image/svg+xml;base64,"+base64.b64encode(svg.encode()).decode()
    q = dict(id="2025-ihc-1-1", grade=1, source="原创演示题", page=1, num=1,
             topic="规律探索", images=[image], answer="9", text="下一张数卡是几？", paper="演示练习", difficulty=1)
    route.fulfill(content_type="application/javascript", body="window.BANK="+json.dumps([q])+";")

def record(browser, scratch, url, password, owner):
    traces=[]
    contexts=[]
    for name in (STUDENT, "admin"):
        ctx=browser.new_context(viewport=dict(width=1280,height=720),device_scale_factor=1.5,
            record_video_dir=scratch,record_video_size=dict(width=1280,height=720),service_workers="block")
        endpoint = "/api/admin/login" if name=="admin" else "/api/login"
        response = ctx.request.post(url+endpoint,headers={"Origin":url},data=dict(name=name,password=password))
        assert response.ok,(response.status,response.text()[:200])
        ctx.route("**/bank.js*",sample_bank)
        ctx.add_init_script("""addEventListener('pointerdown',e=>{const v=document.createElement('i');v.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;border:3px solid #dc972d;border-radius:50%;width:34px;height:34px;left:'+(e.clientX-17)+'px;top:'+(e.clientY-17)+'px';document.body.append(v);v.animate([{opacity:1,transform:'scale(.5)'},{opacity:0,transform:'scale(1.7)'}],550);setTimeout(()=>v.remove(),540)},true)""")
        contexts.append(ctx)

    @contextmanager
    def scene(name, route, adult=False):
        p=contexts[int(adult)].new_page()
        p.set_default_timeout(8500)
        p.on("dialog", lambda d: d.accept())
        p.goto(url+route)
        p.wait_for_timeout(850)
        print(name, flush=True)
        try:
            yield p
        except Exception:
            print(p.locator("body").inner_text()[-1800:],flush=True)
            raise
        else:
            p.wait_for_timeout(950)
            traces.append(name)
        finally:
            video=p.video
            p.close()
            video.save_as(CLIPS/(name+".webm"))
    def snap(p, name):
        p.wait_for_timeout(380)
        p.screenshot(path=SHOTS/(name+".png"),animations="disabled")
    def scroll(p, amount=450):
        p.evaluate("(y)=>scrollBy({top:y,behavior:'smooth'})",amount)
        p.wait_for_timeout(850)
    def click(p, loc):
        l=loc.first
        l.scroll_into_view_if_needed()
        l.hover()
        p.wait_for_timeout(420)
        l.click()
        p.wait_for_timeout(650)
    def btn(p, label):
        return p.get_by_role("button",name=label,exact=True)
    with scene("login","/#overview") as p:
        click(p,btn(p,"退出"))
        p.get_by_label("用户名").fill(STUDENT)
        p.get_by_label("密码",exact=True).fill(password)
        click(p,btn(p,"登录"))
        expect(p.locator("main")).to_contain_text("今天的安排")
    with scene("overview","/#overview") as p:
        p.wait_for_timeout(2200)
        snap(p,"overview")
        scroll(p)
        scroll(p,-550)
    with scene("mobile-tour","/#overview") as p:
        for key in ("overview","tasks","english","shop"):
            p.set_viewport_size(dict(width=420,height=748))
            p.goto(url+"/#"+key)
            p.wait_for_timeout(850)
            snap(p,"mobile-"+key)
    with scene("math","/#math") as p:
        snap(p,"math")
        click(p,p.locator('main [data-go=daily]'))
        snap(p,"question")
        a=p.locator("#answer")
        a.fill("8")
        click(p,p.locator("#answerform button.primary"))
        p.wait_for_timeout(800)
        if not a.is_visible():
            retry=p.get_by_role("button",name="再试一次")
            if retry.count():click(p,retry)
        if a.is_visible():
            a.fill("9")
            click(p,p.locator("#answerform button.primary"))
        snap(p,"feedback")
    with scene("mistakes","/#mistakes") as p:
        snap(p,"mistakes")
        scroll(p,480)
        if p.locator("main details summary").count():
            click(p,p.locator("main details summary"))
    with scene("english","/english") as p:
        en=lambda name: p.locator('[data-en="'+name+'"]')
        expect(en("daily")).to_be_visible()
        snap(p,"english")
        click(p,en("books"))
        click(p,p.locator('[data-en=range][data-val=multi]'))
        click(p,p.locator('[data-en=range][data-val=none]'))
        for unit in ("u1","u2"):
            p.locator("input[name=unit][value="+unit+"]").check()
        click(p,en("select"))
        click(p,p.locator('[data-en=config][data-val=word]'))
        click(p,p.locator('[data-en=mode][data-val=zh_en]'))
        click(p,en("begin"))
        snap(p,"word")
        book=json.loads((ROOT/"english_data/gz-1a.json").read_text("utf-8"))
        words={i["zh"]:i["en"] for u in book["units"] for i in u["items"] if i["kind"]=="word"}
        value=words[p.locator(".eng-big").inner_text()]
        click(p,en("answer").filter(has_text=value) if not p.locator('[data-en=answer][data-val="'+value+'"]').count() else p.locator('[data-en=answer][data-val="'+value+'"]'))
        expect(p.locator(".eng-feedback")).to_contain_text("答对")
        snap(p,"word-feedback")
    with scene("oral","/oral") as p:
        snap(p,"oral")
        scroll(p)
    with scene("tasks","/#tasks") as p:
        task=p.locator("article[data-task]").filter(has_text="整理书桌")
        task.scroll_into_view_if_needed()
        snap(p,"tasks")
        click(p,task.get_by_role("button",name="打卡",exact=True))
        p.get_by_label("做了什么").press_sequentially("书已放回书架，画笔也收进了笔筒。",delay=120)
        snap(p,"note")
        click(p,btn(p,"保存并打卡"))
        expect(task.locator("[data-status=pending]")).to_be_visible(timeout=60000)
        snap(p,"pending")
    with scene("parent","/admin#family?owner="+owner,True) as p:
        approve=btn(p,"确认完成")
        approve.first.scroll_into_view_if_needed()
        snap(p,"parent")
        click(p,approve)
        p.wait_for_timeout(750)
    with scene("shop","/#shop") as p:
        btn(p,"设为心愿").first.scroll_into_view_if_needed()
        snap(p,"shop")
        click(p,btn(p,"设为心愿"))
        click(p,btn(p,"申请兑换"))
        expect(btn(p,"取消申请")).to_be_visible()
        snap(p,"order")
        p.set_viewport_size(dict(width=420,height=748))
        p.locator(".atlas-balance").first.scroll_into_view_if_needed()
        snap(p,"mobile-shop")
    with scene("fulfilled","/admin#family?owner="+owner,True) as p:
        deliver=btn(p,"确认已兑现")
        if not deliver.count():
            consent=p.get_by_text("先同意，稍后兑现",exact=True)
            if consent.count():
                click(p,consent)
                click(p,btn(p,"同意申请"))
        click(p,deliver)
        snap(p,"fulfilled")
    with scene("badges","/#rewards") as p:
        click(p,btn(p,"成长徽章"))
        snap(p,"badges")
        scroll(p)
        click(p,btn(p,"里程碑"))
    # Original game canvas and park navigation are recorded separately by flight.py.
    for key,route in [("profile","profile"),("report","math-report")]:
        with scene(key,"/#"+route) as p:
            snap(p,key)
            scroll(p)
            scroll(p,380)
    for ctx in contexts:ctx.close()
    (OUT/"assets/capture-log.json").write_text(json.dumps(traces,indent=2),"utf-8")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="imo-record-") as d,sync_playwright() as pw:
        server,url,password,owner=create(d)
        try:
            with pw.chromium.launch(channel="chrome",args=["--no-proxy-server"]) as browser:
                record(browser,d,url,password,owner)
        finally:
            server.shutdown()
            server.server_close()
