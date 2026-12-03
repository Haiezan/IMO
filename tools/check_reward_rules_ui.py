"""Exercise parent reward rules in Chrome against a disposable family database.

Run using the same Python Playwright environment as check_family_ui.py:
    python tools/check_reward_rules_ui.py --channel chrome
"""
import argparse
import base64
from contextlib import closing
from io import BytesIO
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread
from unittest.mock import patch
from urllib.parse import urlencode

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from check_family_ui import QuietHandler
import family_growth
import homework
import lan
from lan_tls import FamilyServer


def login(page, url, user, password):
    page.goto(url)
    page.get_by_label("用户名").fill(user)
    page.get_by_label("密码",exact=True).fill(password)
    page.get_by_role("button",name="登录",exact=True).click()


def fixed(drawer,title,amount):
    drawer.get_by_label(title+"设置").select_option("fixed")
    drawer.get_by_label(title+"数值").fill(str(amount))


def pending_homework(db,child):
    from PIL import Image
    photo=BytesIO()
    Image.new("RGB",(4,4),"white").save(photo,format="JPEG")
    data={"photo":"data:image/jpeg;base64,"+base64.b64encode(photo.getvalue()).decode()}
    terms={"pass":dict(points=3,xp=5,stars=9),"excellent":dict(points=7,xp=8,stars=12)}
    with patch.object(homework,"rates",return_value=terms),patch.object(homework,"assess",return_value=(False,0,"待评分",[])):
        code,result=homework.submit(db,child,3,data)
        assert code==200,result


def check(browser,base,parent_name,password,child,sibling):
    from playwright.sync_api import expect
    with browser.new_context(viewport={"width":1366,"height":900}) as parent:
        page=parent.new_page()
        errors=[]
        page.on("pageerror",lambda err:errors.append(str(err)))
        url=base+"/admin#account?"+urlencode(dict(id=child,tab="rewards"))
        login(page,url,parent_name,password)
        page.get_by_role("link",name="管理奖励规则").click()
        view=page.locator(".reward-rule-editor")
        expect(view.get_by_role("heading",name="奖励规则")).to_be_visible()
        drawer=page.get_by_role("dialog")
        def saved(owner):
            response=parent.request.get(base+"/api/admin/reward-rules?"+urlencode(dict(id=owner)))
            assert response.ok,response.status
            return response.json()
        def values(owner):
            return {row["key"]:row["overrides"] for row in saved(owner)["items"]}
        def wallet(owner):
            w=parent.request.get(base+"/api/admin/rewards?"+urlencode(dict(id=owner))).json()["wallet"]
            return tuple(w[k] for k in ("points","xp","stars"))
        initial_wallet=wallet(child)
        initial_sibling=values(sibling)
        def choose(label):
            view.get_by_label("规则分类").select_option(label=label)
        def save(active):
            with active.expect_response(lambda r:r.url.endswith("/api/admin/reward-rules") and r.request.method=="POST") as result:
                active.get_by_role("dialog").get_by_role("button",name="保存设置").click()
            return result.value

        choose("作业打卡")
        view.get_by_role("checkbox",name="全选当前列表").check()
        expect(view.get_by_text("已选 2 项",exact=True)).to_be_visible()
        choose("日常打卡")
        view.get_by_role("checkbox",name="选择每日登录签到").check()
        expect(view.get_by_text("已选 3 项，含其他分类 2 项",exact=True)).to_be_visible()
        view.get_by_role("button",name="批量调整").click()
        expect(drawer.get_by_role("button",name="保存设置")).to_be_disabled()
        fixed(drawer,"经验",0)
        result=save(page)
        assert result.ok and result.request.post_data_json["changes"]=={"xp":0}
        expect(view.get_by_role("status")).to_contain_text("已保存 3 项")
        changed=values(child)
        expected={"homework.pass","homework.excellent","checkin.daily"}
        assert all(row==dict(points=None,xp=0 if key in expected else None,stars=None) for key,row in changed.items())

        other=parent.new_page()
        other.on("pageerror",lambda err:errors.append(str(err)))
        other.goto(page.url)
        other.get_by_label("规则分类").select_option(label="日常打卡")
        other.get_by_role("button",name="调整每日登录签到").click()
        fixed(other.get_by_role("dialog"),"经验",7)
        view.get_by_role("button",name="调整每日登录签到").click()
        fixed(drawer,"积分",4)
        fixed(drawer,"星星",1)
        assert save(page).ok
        assert values(child)["checkin.daily"]==dict(points=4,xp=0,stars=1)
        assert save(other).status==409
        expect(other.get_by_role("alert")).to_contain_text("其他设备")
        other.get_by_role("button",name="查看最新规则").click()
        expect(other.get_by_role("dialog")).not_to_be_visible()
        other.close()
        view.get_by_role("button",name="调整每日登录签到").click()
        drawer.get_by_label("积分设置").select_option("default")
        assert save(page).ok
        assert values(child)["checkin.daily"]==dict(points=None,xp=0,stars=1)

        updated=parent.request.post(base+"/api/admin/grade",headers={"Origin":base},
                                    data={"id":child,"previousGrade":3,"grade":4})
        assert updated.ok
        assert values(child)["checkin.daily"]==dict(points=None,xp=0,stars=1)
        assert wallet(child)==initial_wallet and values(sibling)==values(child)
        view.get_by_role("button",name="恢复所选原规则").click()
        result=save(page)
        assert result.ok and result.request.post_data_json["reset"] is True
        assert all(all(v is None for v in row.values()) for row in values(child).values())
        choose("全部分类")
        for width,height in ((1366,900),(768,1024),(390,844),(320,568)):
            page.set_viewport_size({"width":width,"height":height})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),width
            view.get_by_role("button",name="调整奥数原题",exact=True).click()
            expect(drawer).to_contain_text("原题难度星数")
            assert drawer.evaluate("el=>el.scrollWidth<=el.clientWidth"),width
            page.keyboard.press("Escape")
        page.set_viewport_size({"width":1024,"height":768})
        page.goto(url)
        page.get_by_role("link",name="作业打卡").click()
        page.get_by_role("button",name="查看与修正").click()
        drawer.get_by_label("作业评分").fill("70")
        expect(drawer.get_by_role("status")).to_contain_text("3 积分 · 5 经验 · 9 颗星")
        drawer.get_by_label("作业评分").fill("90")
        expect(drawer.get_by_role("status")).to_contain_text("7 积分 · 8 经验 · 12 颗星")
        drawer.get_by_role("button",name="保存评分").click()
        expect(page.get_by_role("cell",name="7 积分 · 8 经验 · 12 颗星")).to_be_visible()
        page.get_by_role("button",name="查看与修正").click()
        drawer.get_by_label("本次星数").fill("999")
        drawer.get_by_role("button",name="保存星数").click()
        expect(page.get_by_role("cell",name="7 积分 · 8 经验 · 999 颗星")).to_be_visible()
        assert not errors,errors


def check_trial_estimates(browser,base,parent_name,password,child):
    from playwright.sync_api import expect
    with browser.new_context() as parent:
        page=parent.new_page()
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        login(page,base+"/admin#account?"+urlencode(dict(id=child,tab="rewards")),parent_name,password)
        def inspect(limited):
            page.get_by_text("学习和家庭计奖试点",exact=True).click()
            panel=page.locator("details").filter(has=page.get_by_text("学习和家庭计奖试点",exact=True))
            forecast=page.get_by_role("button",name="规则预演")
            forecast.click()
            page.get_by_role("button",name="读取四周记录").click()
            section=page.locator("section.gj-panel").filter(has=page.get_by_role("heading",name="四周收益预演"))
            if limited:
                for target in (panel,section):
                    expect(target).to_contain_text("当前自定义规则无法用历史完整推算")
                    expect(target).not_to_contain_text("0–")
                expect(panel.get_by_role("columnheader",name="B 档可估积分区间")).to_have_count(0)
                expect(section).to_contain_text("A 档实得")
            else:
                expect(panel).to_contain_text("5 积分 · 5 经验")
                expect(panel.get_by_role("columnheader",name="B 档可估积分区间")).to_be_visible()
                expect(section).to_contain_text("B 档可估部分")
        inspect(False)
        url=base+"/api/admin/reward-rules"
        version=parent.request.get(url+"?"+urlencode(dict(id=child))).json()["version"]
        response=parent.request.post(url,headers={"Origin":base},
            data=dict(scope="household",version=version,keys=["checkin.daily"],changes=dict(points=4)))
        assert response.ok,response.text()
        page.reload()
        inspect(True)
        assert not errors,errors


def main():
    from playwright.sync_api import sync_playwright
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="imo-reward-rules-") as folder:
        path=Path(folder)/"fixture.sqlite3"
        password=secrets.token_urlsafe(18)
        parent=lan.provision_admin(path,password)
        with closing(lan.connect(path)) as db:
            with db:
                child=lan.insert_student(db,"规则体验",password,3)
                sibling=lan.insert_student(db,"另一账号",password,4)
                family_growth.ledger(db,child,child,homework.today(),"既有任务","已完成",7,3,3)
            pending_homework(db,child)
        with FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database,server.growth_preview={host},path,False
            thread=Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                with sync_playwright() as pw:
                    browser=pw.chromium.launch(channel=args.channel,headless=True)
                    try:
                        check(browser,"http://"+host,parent,password,child,sibling)
                        with closing(lan.connect(path)) as db:
                            lan.sticker_boxes.initialize(db)
                            lan.growth_accounting.enable(db,path)
                        server.growth_preview=True
                        check_trial_estimates(browser,"http://"+host,parent,password,child)
                        print("家长奖励规则验收通过。跨分类批改、升年级继承、作业原约及两处 B 档试算均已验证。")
                    finally:
                        browser.close()
            finally:
                server.shutdown();thread.join()


if __name__=="__main__":
    main()
