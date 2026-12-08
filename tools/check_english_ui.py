"""Browser acceptance on a disposable household database. Never uses production accounts."""
from contextlib import closing
import argparse
import secrets
import shutil
import tempfile
from pathlib import Path
from threading import Thread
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import sync_playwright, expect
import lan
from student_setup import provision_student
from tools.check_navigation import QuietHandler


def login(page, url, name, password):
    page.goto(url)
    page.get_by_label("用户名").fill(name)
    page.get_by_label("密码",exact=True).fill(password)
    page.get_by_role("button",name="登录",exact=True).click()


def check(browser, database, base, password, snapshots):
    context=browser.new_context(viewport={"width":1366,"height":900},service_workers="block")
    errors=[]
    context.on("page",lambda p:p.on("pageerror",lambda e:errors.append(str(e))))
    context.set_default_timeout(8000)
    adult=context.new_page()
    page=context.new_page()
    login(page,base+"/english","english-student",password)
    expect(page.locator("main")).to_contain_text("审核")
    adult.route("**/api/admin/english",lambda route:route.fulfill(status=404,json={}),times=1)
    login(adult,base+"/admin#english","admin",password)
    expect(adult.get_by_role("link",name="英语练习",exact=True)).to_have_attribute("aria-current","page")
    expect(adult.locator("main [role=alert]")).to_contain_text("还没有加载英语练习")
    adult.get_by_role("button",name="重试").click()
    adult.locator('[href="#english?book=gz-1a"]').click()
    adult.locator(".en-admin summary").first.click()
    expect(adult.locator(".en-entry").first).to_contain_text("Hi")
    with closing(lan.connect(database)) as db:
        draft=lan.english_api.catalog.draft(db,"gz-1a")["book"]
    if shutil.which("pdftoppm") and (lan.english_api.SOURCES/draft["source"]).is_file():
        adult.locator(".en-entry button").first.click()
        expect(adult.locator("#drawer img")).to_be_visible(timeout=20000)
        adult.keyboard.press("Escape")
    adult.get_by_label("我已对照原件",exact=False).check()
    adult.get_by_role("button",name="发布此版本").click()
    expect(adult.locator(".en-admin")).to_contain_text("当前版本已发布")
    adult.get_by_text("目标与报告",exact=True).click()
    expect(adult.locator('select[name="book"]')).to_have_value("")
    plan=adult.url
    adult.get_by_role("link",name="调整全家教材奖励规则").click()
    edit_budget=adult.get_by_role("button",name="调整教材每日积分预算")
    edit_budget.click()
    drawer=adult.get_by_role("dialog")
    drawer.get_by_label("积分设置").select_option(label="无上限")
    expect(drawer.get_by_label("积分数值")).not_to_be_visible()
    drawer.get_by_role("button",name="保存设置").click()
    expect(drawer).not_to_be_visible()
    expect(edit_budget.locator("..").locator("dd").first).to_have_text("无上限")
    page.goto(base+"/english")
    page.locator('[data-en="report"]').click()
    page.get_by_text("怎么获得练习分？",exact=True).click()
    expect(page.get_by_text("教材练习积分无每日上限。",exact=False)).to_be_visible()
    edit_budget.click()
    expect(drawer).to_contain_text("当前无上限")
    drawer.get_by_label("积分设置").select_option("fixed")
    drawer.get_by_label("积分数值").fill("3")
    drawer.get_by_role("button",name="保存设置").click()
    expect(drawer).not_to_be_visible()
    adult.goto(plan)
    adult.locator('input[name="minutes"]').fill("6")
    adult.get_by_role("button",name="保存目标").click()
    expect(adult.locator(".en-admin [role=status]")).to_contain_text("已保存")
    expect(adult.locator('select[name="book"]')).to_have_value("")

    def size(p,width,name):
        p.set_viewport_size({"width":width,"height":900})
        p.evaluate("window.scrollTo(0,0)")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth"),(width,name)
        if snapshots:
            p.screenshot(path=snapshots/(name+"-"+str(width)+".png"))
            if name=="learn" and width==1366:
                p.locator("main .eng").screenshot(path=snapshots/"english-home.png")

    def button(name,value=None):
        return page.locator('[data-en="'+name+'"]'+('' if value is None else '[data-val="'+value+'"]'))
    button("home").click()
    expect(button("daily")).to_be_visible()
    for width in [1366,768,390,320]:
        size(page,width,"learn")
        size(adult,width,"admin")
    size(page,390,"learn")
    button("books").click()
    button("range","multi").click()
    button("range","none").click()
    for v in ("u1","u2"):
        page.locator('input[name=unit][value='+v+']').check()
    size(page,390,"map")
    button("select").click()
    button("config","word").click()
    button("mode","zh_en").click()
    page.locator("main summary").first.click()
    page.locator("[name=amount]").fill("2")
    page.locator("[name=shuffle]").uncheck()
    button("begin").click()
    expect(page.locator(".eng-session")).to_be_visible()
    size(page,390,"quiz")
    words={i["zh"]:i["en"] for u in draft["units"] for i in u["items"] if i["kind"]=="word"}
    word=words[page.locator(".eng-big").inner_text()]
    # The server commits once, but its response never reaches the browser.
    def drop(route):
        assert route.fetch().ok
        route.abort()
    page.route("**/api/english",drop,times=1)
    button("answer",word).click()
    expect(page.locator(".eng-note")).to_contain_text("连接中断")
    button("answer",word).click()
    expect(page.locator(".eng-feedback")).to_contain_text("答对")
    page.reload()
    button("resume").click()
    expect(page.locator(".eng-session")).to_contain_text("2 / 2")
    word=words[page.locator(".eng-big").inner_text()]
    for option in page.locator(".eng-choices button").all():
        if option.inner_text()!=word:
            option.click()
            break
    expect(button("retry")).to_be_visible()
    button("next").click()
    expect(page.locator(".eng-results")).to_contain_text("50%")
    expect(page.locator(".eng-results")).to_contain_text("+1")
    button("home").last.click()
    identity=context.request.get(base+"/api/profile").json()
    prefs={k:identity["style"]["personalization"][k] for k in ("subject","quantity","review","rate","reminder")}
    prefs.update(rate="0.72",review="due")
    with closing(lan.connect(database)) as db,db:
        db.execute("UPDATE english_concepts SET state=json_set(state,'$.due',1) WHERE owner=?",(identity["owner"],))
    assert context.request.post(base+"/api/profile/wardrobe",headers={"Origin":base},data=dict(
        owner=identity["owner"],version=identity["version"],action="preferences",preferences=prefs)).ok
    page.reload()
    expect(page.locator(".eng-hero .atlas-start")).to_have_attribute("data-en","due")
    button("config","text").click()
    button("mode","reader").click()
    button("begin").click()
    expect(page.locator("[data-rate]")).to_have_value("0.72")
    page.locator("[data-style]").select_option("full")
    button("reveal").first.click()
    page.locator("[data-style]").select_option("shadow")
    mic=page.evaluate("!!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder)")
    if mic:
        page.evaluate("navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')};void 0")
    button("record").click()
    expect(page.locator(".eng-note")).to_contain_text("权限" if mic else "浏览器支持")
    page.locator("[data-zh]").check()
    size(page,390,"reader")
    button("answer","good").click()
    expect(page.locator(".eng-feedback")).to_contain_text("记录")
    button("home").click()
    button("report").click()
    expect(page.locator("main")).to_contain_text("估计")
    size(page,768,"report")
    page.goto(base+"/oral")
    expect(page.locator("#oral-class")).to_contain_text("教材对话")
    page.locator("main [data-go=english]").click()
    expect(button("report")).to_be_visible()
    adult.get_by_role("link",name="英语日报").click()
    expect(adult.locator("main table").filter(has_text="游戏")).to_contain_text("50%")
    size(adult,390,"activity")
    adult.locator("main tr").filter(has_text="50%").get_by_role("button",name="查看").click()
    expect(adult.locator("#drawer")).to_contain_text("待巩固")
    adult.keyboard.press("Escape")
    with closing(lan.connect(database)) as db:
        assert db.execute("SELECT count(*),sum(points) FROM english_answers").fetchone()==(3,1)
        assert db.execute("SELECT count(*) FROM family_ledger WHERE title LIKE '英语练习%'").fetchone()==(1,)
    assert not errors,errors
    context.close()


def main(callback=check):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--snapshots",type=Path)
    args=parser.parse_args()
    if args.snapshots:
        args.snapshots.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"english.sqlite3"
        password=secrets.token_urlsafe(20)
        lan.provision_admin(path,password)
        provision_student(path,"english-student",password,1)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel)
                    with closing(browser):
                        callback(browser,path,"http://"+host,password,args.snapshots)
                        print("English household acceptance passed",browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
