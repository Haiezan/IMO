"""Check family blind-box controls and ten-card receipts in a real browser and disposable SQLite DB.

Run with the Playwright Python environment used by check_family_ui.py:
    python tools/check_sticker_boxes.py --channel chrome
"""
import argparse
from contextlib import closing
from datetime import date, datetime, timedelta
import json
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread
from unittest.mock import patch
from urllib.parse import urlencode

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from check_family_ui import QuietHandler
import lan
from lan_tls import FamilyServer
import sticker_boxes


def seed(path, password):
    parent = lan.provision_admin(path,password)
    with closing(lan.connect(path)) as db, db:
        student = lan.insert_student(db,"box-child",password,3)
        sticker_boxes.initialize(db)
        for i in range(34):
            day = (date.today()-timedelta(days=i)).isoformat()
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",(student,f"flightstar:2:{day}:legacy","0","10"))
        card = "pokemon-25"
        legacy = dict(box="middle",cards=[card],card=card,choice=None,extra=10)
        db.execute("INSERT INTO progress VALUES(?,'draw:2:1','0',?)",(student,json.dumps(card)))
        db.execute("INSERT INTO progress VALUES(?,'drawbatch:2:1','0',?)",(student,json.dumps(legacy)))
        db.execute("INSERT INTO progress VALUES(?,'flightrevive:2:legacy','0','1')",(student,))
    return parent,student


def check(browser, base, parent_name, student_id, password, clock):
    from playwright.sync_api import expect
    adult = browser.new_context(reduced_motion="reduce")
    mobile = browser.new_context(reduced_motion="reduce",viewport={"width":390,"height":844})
    parent, child = adult.new_page(), mobile.new_page()
    child.clock.install(time=clock.instant)
    errors = []
    for page in (parent,child):
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.on("dialog",lambda dialog:dialog.accept())

    def login(page, path, user):
        page.goto(base+path)
        page.get_by_label("用户名").fill(user)
        page.get_by_label("密码",exact=True).fill(password)
        page.get_by_role("button",name="登录",exact=True).click()

    def save(enabled,ten,daily):
        parent.get_by_label("允许抽取",exact=True).set_checked(enabled)
        parent.get_by_label("允许十连",exact=True).set_checked(ten)
        parent.locator("[name=box-daily]").fill(str(daily))
        with parent.expect_response(lambda r:r.url.endswith("/api/admin/boxes") and r.request.method=="POST") as result:
            parent.get_by_role("button",name="保存盲盒设置").click()
        assert result.value.ok, result.value.status

    def verify_faces(page, ids):
        cards = page.locator(".box-results button")
        expect(cards).to_have_count(len(ids))
        expect(cards.first).to_be_enabled()
        assert cards.locator("img").evaluate_all("images => images.map(img => img.getAttribute('src'))")==[
            f"stickers/{item}.webp" for item in ids]

    try:
        login(parent,"/admin#account?"+urlencode(dict(id=student_id,tab="rewards")),parent_name)
        wallet = parent.locator("#wallet")
        expect(wallet).to_contain_text("累计获星 340 颗 · 已用 21 颗 · 可用 319 颗")
        assert parent.request.get(base+"/api/admin/growth/trial?owner="+student_id).status==404
        expect(parent.get_by_label("允许抽取",exact=True)).to_be_checked()
        limit=parent.locator("[name=box-daily]")
        expect(limit).to_have_value("10")
        limit.fill("11")
        assert limit.evaluate("(input) => input.checkValidity()")
        save(False,False,9)
        login(child,"/#rewards","box-child")
        expect(child.locator("[data-confirm-box]")).to_be_disabled()
        expect(child.locator("[data-limit]")).to_contain_text("家长已关闭")
        child.locator("[data-last-batch]").click()
        verify_faces(child,["pokemon-25"])
        child.locator("[data-cabinet]").click()
        parent.get_by_label("每日不限张数").check()
        parent.get_by_label("允许抽取",exact=True).check()
        parent.get_by_role("button",name="保存盲盒设置").click()
        expect(parent.get_by_role("status").filter(has_text="今日额度设置已保存")).to_be_visible()
        child.get_by_role("button",name="刷新今日额度").click()
        expect(child.locator("[data-limit]")).to_contain_text("每日不限")
        parent.get_by_label("每日不限张数").uncheck()
        save(True,False,10)
        child.get_by_role("button",name="刷新今日额度").click()
        expect(child.locator("[data-limit]")).to_contain_text("今日已用 0 / 10")
        expect(child.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",True)
        save(True,True,9)
        child.get_by_role("button",name="刷新今日额度").click()
        expect(child.locator("[data-limit]")).to_contain_text("今日已用 0 / 9")
        expect(child.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",True)
        save(True,True,10)
        child.get_by_role("button",name="刷新今日额度").click()
        expect(child.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",False)
        def verify_odds(kind,weights):
            child.locator("[data-box-kind]").select_option(kind)
            description=child.locator("[data-weights]")
            expect(description).to_contain_text(" · ".join(f"{tier} {p}%" for tier,p in zip(sticker_boxes.TIERS,weights)))
            at_least_one=lambda p: f"{100*(1-(1-p/100)**10):.2f}%"
            expect(description).to_contain_text("十连至少一张 SSR 或 UR "+at_least_one(sum(weights[3:])))
            expect(description).to_contain_text("至少一张 UR "+at_least_one(weights[4]))
        verify_odds("basic",(45,34,15,5,1))
        verify_odds("middle",(15,34,32,15,4))
        verify_odds("advanced",(1,28,46,19,6))
        child.locator("[data-box-kind]").select_option("advanced")
        child.locator("[data-box-count]").select_option("10")
        expect(child.locator("[data-price]")).to_contain_text("本批 300 星")
        with child.expect_response(lambda r:r.url.endswith("/api/draw") and r.request.method=="POST") as result:
            child.locator("[data-confirm-box]").click()
        receipt = result.value.json()
        payload = result.value.request.post_data_json
        assert result.value.ok and len(receipt["cards"])==10 and receipt["cost"]==300, result.value.status
        verify_faces(child,receipt["cards"])
        child.locator("[data-cabinet]").click()
        child.reload()
        child.locator("[data-last-batch]").click()
        verify_faces(child,receipt["cards"])
        child.locator("[data-cabinet]").click()
        expect(child.locator("[data-limit]")).to_contain_text("今日已用 10 / 10 张，剩余 0 张")
        expect(child.locator("[data-confirm-box]")).to_be_disabled()
        expect(child.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",True)
        # Advance this disposable host and the already-open tab over Beijing midnight.
        clock.instant+=timedelta(minutes=31)
        child.clock.fast_forward(31*60*1000)
        expect(child.locator("[data-limit]")).to_contain_text("今日已用 0 / 10 张，剩余 10 张")
        expect(child.locator("[data-confirm-box]")).to_be_enabled()
        expect(child.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",False)
        parent.get_by_role("button",name="刷新今日额度").click()
        expect(parent.get_by_text("今日已获得 0 张，剩余 10 张",exact=False)).to_contain_text(clock.instant.date().isoformat())
        changed=parent.request.post(base+"/api/admin/grade",headers={"Origin":base},
                                    data=dict(id=student_id,grade=4,previousGrade=3))
        assert changed.ok, changed.status
        with browser.new_context(reduced_motion="reduce") as other:
            second = other.new_page()
            second.clock.install(time=clock.instant)
            second.on("pageerror",lambda err:errors.append(str(err)))
            second.on("dialog",lambda dialog:dialog.accept())
            login(second,"/#rewards","box-child")
            expect(second.locator("#available-stars")).to_have_text("19")
            expect(second.locator("#sticker-pokemon-25")).to_contain_text("×")
            second.locator("[data-last-batch]").click()
            verify_faces(second,receipt["cards"])
            replay=second.request.post(base+"/api/draw",headers={"Origin":base},data=payload)
            assert replay.ok and replay.json()==receipt
            second.locator("[data-cabinet]").click()
            second.get_by_role("button",name="刷新今日额度").click()
            expect(second.locator("[data-limit]")).to_contain_text("今日已用 0 / 10")
            second.locator("[data-box-kind]").select_option("basic")
            with second.expect_response(lambda r:r.url.endswith("/api/draw") and r.request.method=="POST") as next_draw:
                second.locator("[data-confirm-box]").click()
            assert next_draw.value.ok, next_draw.value.text()
            verify_faces(second,next_draw.value.json()["cards"])
            second.locator("[data-cabinet]").click()
            expect(second.locator("[data-limit]")).to_contain_text("今日已用 1 / 10 张，剩余 9 张")
            expect(second.locator('[data-box-count] option[value="10"]')).to_have_js_property("disabled",True)
        parent.reload()
        expect(wallet).to_contain_text("累计获星 340 颗 · 已用 331 颗 · 可用 9 颗")
        assert not errors, errors
    finally:
        mobile.close()
        adult.close()


def main():
    from playwright.sync_api import sync_playwright
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel",default="chrome")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="imo-sticker-box-") as directory:
        path = Path(directory)/"fixture.sqlite3"
        password = secrets.token_urlsafe(18)
        parent,student = seed(path,password)
        class BeijingClock(datetime):
            instant=datetime.now(sticker_boxes.ZONE).replace(hour=23,minute=30,second=0,microsecond=0)
            @classmethod
            def now(cls,tz=None):
                return cls.instant.astimezone(tz) if tz else cls.instant.replace(tzinfo=None)
        with FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts,server.database,server.family_boxes = {host},path,True
            thread = Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with patch.object(sticker_boxes,"datetime",BeijingClock), sync_playwright() as pw:
                    browser = pw.chromium.launch(channel=args.channel,headless=True)
                    try:
                        check(browser,"http://"+host,parent,student,password,BeijingClock)
                    finally:
                        browser.close()
                with closing(lan.connect(path)) as db:
                    assert sticker_boxes.star_balance(db,student,3)==9
                    assert db.execute("SELECT count(*) FROM sticker_box_batches WHERE owner=?",(student,)).fetchone()[0]==2
                    assert db.execute("SELECT count(*) FROM progress WHERE owner=? AND name LIKE 'draw:%'",(student,)).fetchone()[0]==12
                print("家庭盲盒 Chrome 验收通过。已核对三档概率、每日限额、北京时间零点自动恢复、旧收据回看与跨设备重试。")
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
