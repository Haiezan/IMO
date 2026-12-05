"""Check routes with the original question bank and capture feature details on a fresh fixture."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from demo_host import create,ROOT,STUDENT
from PIL import Image
import family_planner

S=ROOT/"marketing/assets/screenshots"
with TemporaryDirectory(prefix="imo-detail-") as d,sync_playwright() as pw:
    server,url,password,_=create(d)
    try:
        with pw.chromium.launch(channel="chrome",args=["--no-proxy-server"]) as browser:
            for adult in (False,True):
                ctx=browser.new_context(viewport=dict(width=1280,height=720),device_scale_factor=1.5)
                api="/api/admin/login" if adult else "/api/login"
                assert ctx.request.post(url+api,headers={"Origin":url},data=dict(name="admin" if adult else STUDENT,password=password)).ok
                p=ctx.new_page()
                if not adult:
                    for route,locator in [("library","#math-bank-filters"),("topics","main form")]:
                        p.goto(url+"/#"+route)
                        expect(p.locator(locator).first).to_be_visible()
                        p.locator(locator).first.screenshot(path=S/(route+"-detail.png"))
                    p.goto(url+"/english")
                    en=lambda key:p.locator('[data-en="'+key+'"]')
                    expect(en("daily")).to_be_visible()
                    p.locator('[data-en=config][data-val=text]').click()
                    p.locator('[data-en=mode][data-val=reader]').click()
                    en("begin").click()
                    expect(p.locator("[data-style]")).to_be_visible()
                    p.locator("[data-style]").select_option("shadow")
                    p.locator("[data-style]").locator("xpath=ancestor::label[1]/..").screenshot(path=S/"reader-controls.png")
                else:
                    p.goto(url+"/admin#family")
                    p.get_by_text("批量安排任务",exact=True).click()
                    p.get_by_role("checkbox",name="全选学生").check()
                    p.get_by_label("任务提示词").fill("每天阅读十分钟，整理书桌五分钟")
                    p.get_by_label("生成数量").fill("2")
                    with family_planner._available:
                        p.get_by_role("button",name="生成草稿").click()
                        expect(p.get_by_label("任务名称",exact=True)).to_have_count(2)
                    p.get_by_label("任务名称",exact=True).first.scroll_into_view_if_needed()
                    p.screenshot(path=S/"planner.png")
                ctx.close()
    finally:
        server.shutdown()
        server.server_close()
for key in ("word-feedback","note","order","badges"):
    im=Image.open(S/(key+".png"))
    im.crop((int(im.width*.18),int(im.height*.18),im.width,int(im.height*.98))).save(S/(key+"-detail.png"))
