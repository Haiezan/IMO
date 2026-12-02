"""Exercise the parent/child household workflow in a temporary LAN instance."""
import argparse
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lan
from lan_tls import FamilyServer


class QuietHandler(lan.Handler):
    def log_message(self, *_):
        pass


def check(browser, base, password):
    from playwright.sync_api import expect
    parent = browser.new_context(viewport={"width":1366,"height":900})
    student = browser.new_context(viewport={"width":390,"height":844},has_touch=True)
    adult, child = parent.new_page(), student.new_page()
    errors = []
    failed_requests = []
    for page in (adult,child):
        page.on("pageerror",lambda error: errors.append(str(error)))
        page.on("requestfailed",lambda request: failed_requests.append((request.url.split("?")[0],request.failure)))
        page.on("dialog",lambda dialog: dialog.accept())
        page.set_default_timeout(10000)
    try:
        adult.goto(base+"/admin")
        adult.get_by_label("用户名").fill("admin")
        adult.get_by_label("密码").fill(password)
        adult.get_by_role("button",name="登录",exact=True).click()
        adult.get_by_role("link",name="账号管理",exact=True).click()
        adult.get_by_role("button",name="新增学生").click()
        drawer = adult.get_by_role("dialog")
        student_password = secrets.token_urlsafe(18)
        drawer.get_by_label("用户名").fill("家庭测试学生")
        drawer.get_by_label("所在年级").select_option("3")
        drawer.get_by_label("密码（8 至 128 位）").fill(student_password)
        drawer.get_by_label("确认密码").fill(student_password+"x")
        drawer.get_by_role("button",name="创建账号").click()
        expect(drawer.get_by_role("alert")).to_contain_text("密码不一致")
        drawer.get_by_label("确认密码").fill(student_password)
        drawer.get_by_role("button",name="创建账号").click()
        expect(adult.get_by_role("status")).to_contain_text("学生账号已创建")
        expect(adult.get_by_role("heading",name="家庭测试学生",exact=True)).to_be_visible()
        response = student.request.post(base+"/api/login",headers={"Origin":base},
                                        data={"name":"家庭测试学生","password":student_password})
        assert response.ok, response.status
        adult.get_by_role("link",name="家庭任务",exact=True).click()
        adult.get_by_role("link",name="家庭测试学生 · 3 年级").click()
        adult.get_by_label("任务名称",exact=True).fill("复习手边的书")
        adult.get_by_label("怎样算完成").fill("读一页，说出最喜欢的一句。")
        adult.get_by_role("button",name="分配给这个孩子").click()
        expect(adult.get_by_text("复习手边的书",exact=True)).to_be_visible()
        adult.get_by_label("奖励名称").fill("选择周末家庭活动")
        adult.get_by_label("所需积分").fill("3")
        adult.get_by_role("button",name="添加奖励").click()
        expect(adult.get_by_text("选择周末家庭活动",exact=True)).to_be_visible()

        # Newly assigned tasks adopt new rates. Existing assignments keep their agreed value.
        adult.get_by_text("调整任务积分规则",exact=True).click()
        adult.get_by_label("单步",exact=True).fill("4")
        adult.get_by_role("button",name="保存积分规则").click()
        expect(adult.get_by_label("难度与积分")).to_contain_text("单步 · 4 分")
        # A temporary read failure must leave a working retry action in the normal student UI.
        child.route("**/api/family?**",lambda route:route.abort(),times=1)
        child.goto(base+"/#tasks")
        expect(child.get_by_text("暂时无法读取家庭记录",exact=False)).to_be_visible()
        child.get_by_role("button",name="重试",exact=True).click()
        child.get_by_role("button",name="写记录").click()
        child.get_by_label("做了什么").fill("我喜欢末尾的句子 <书>。")
        child.get_by_role("button",name="保存并打卡").click()
        expect(child.locator("[data-status=pending]")).to_be_visible()
        adult.reload()
        expect(adult.get_by_text("我喜欢末尾的句子 <书>。",exact=True)).to_be_visible()
        adult.get_by_role("button",name="确认完成",exact=True).click()
        expect(adult.get_by_text("当前没有待审核的打卡。")).to_be_visible()

        child.goto(base+"/#shop")
        child.reload()
        child.get_by_role("button",name="申请兑换",exact=True).click()
        expect(child.get_by_role("button",name="取消申请")).to_be_visible()
        adult.reload()
        adult.get_by_role("button",name="确认已兑现").click()
        expect(adult.get_by_text("已兑现",exact=False)).to_be_visible()
        child.reload()
        expect(child.get_by_text("已兑现",exact=False)).to_be_visible()
        child.get_by_role("button",name="成长徽章",exact=True).click()
        expect(child.get_by_role("heading",name="迈出第一步")).to_be_visible()
        child.get_by_role("button",name="里程碑",exact=True).click()
        expect(child.get_by_role("heading",name="里程碑",exact=True)).to_be_visible()
        snapshot = student.request.get(base+"/api/family").json()
        assert (snapshot["summary"]["points"],snapshot["summary"]["xp"]) == (0,3)
        assert snapshot["ledgerTotal"] == 2 and snapshot["achievements"][0]["unlockedOn"]
        for width,height in ((1366,900),(768,1024),(390,844),(320,568)):
            for page in (adult,child):
                page.set_viewport_size({"width":width,"height":height})
                overflow = page.evaluate("Math.max(0,document.documentElement.scrollWidth-innerWidth)")
                assert overflow == 0, (page.url,width,overflow)
        adult.get_by_role("link",name="系统设置").click()
        adult.get_by_label("网站外观").select_option("dark")
        expect(adult.locator("html")).to_have_attribute("data-theme","dark")
        assert not errors, errors
    except Exception:
        print("Browser errors:", errors, "Failed requests:", failed_requests)
        for page in (adult,child):
            print(page.url, page.locator("main").inner_text()[:500])
        raise
    finally:
        student.close()
        parent.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)/"fixture.sqlite3"
        password = secrets.token_urlsafe(18)
        lan.provision_admin(path,password)
        with FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts, server.database = {host}, path
            thread = Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as engine:
                    browser = (engine.webkit.launch(headless=True) if args.channel=="webkit" else engine.chromium.launch(channel=args.channel,headless=True))
                    try:
                        check(browser,"http://"+host,password)
                        print("家庭端到端流程通过。",browser.browser_type.name,browser.version)
                    finally:
                        browser.close()
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
