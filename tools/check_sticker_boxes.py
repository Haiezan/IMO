"""Check family blind-box controls and ten-card receipts in a real browser and disposable SQLite DB.

Run with the Playwright Python environment used by check_family_ui.py:
    python tools/check_sticker_boxes.py --channel chrome
"""
import argparse
from contextlib import closing
from datetime import date, timedelta
import json
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread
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
        for i in range(33):
            day = (date.today()-timedelta(days=i)).isoformat()
            db.execute("INSERT INTO progress VALUES(?,?,?,?)",(student,f"flightstar:2:{day}:legacy","0","10"))
        card = "pokemon-25"
        legacy = dict(box="middle",cards=[card],card=card,choice=None,extra=10)
        db.execute("INSERT INTO progress VALUES(?,'draw:2:1','0',?)",(student,json.dumps(card)))
        db.execute("INSERT INTO progress VALUES(?,'drawbatch:2:1','0',?)",(student,json.dumps(legacy)))
        db.execute("INSERT INTO progress VALUES(?,'flightrevive:2:legacy','0','1')",(student,))
    return parent,student


def check(browser, base, parent_name, student_id, password):
    from playwright.sync_api import expect
    adult = browser.new_context(reduced_motion="reduce")
    mobile = browser.new_context(reduced_motion="reduce",viewport={"width":390,"height":844})
    parent, child = adult.new_page(), mobile.new_page()
    errors = []
    for page in (parent,child):
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.on("dialog",lambda dialog:dialog.accept())

    def login(page, path, user):
        page.goto(base+path)
        page.get_by_label("用户名").fill(user)
        page.get_by_label("密码",exact=True).fill(password)
        page.get_by_role("button",name="登录",exact=True).click()

    def save(enabled,ten,weekly):
        parent.get_by_label("允许抽取",exact=True).set_checked(enabled)
        parent.get_by_label("允许十连",exact=True).set_checked(ten)
        parent.locator("[name=box-weekly]").fill(str(weekly))
        with parent.expect_response(lambda r:r.url.endswith("/api/admin/boxes") and r.request.method=="POST") as result:
            parent.get_by_role("button",name="保存盲盒设置").click()
        assert result.value.ok, result.value.status

    def verify_faces(page, ids):
        cards = page.locator(".box-results button")
        expect(cards).to_have_count(10)
        expect(cards.first).to_be_enabled()
        assert cards.locator("img").evaluate_all("images => images.map(img => img.getAttribute('src'))")==[
            f"stickers/{item}.webp" for item in ids]

    try:
        login(parent,"/admin#account?"+urlencode(dict(id=student_id,tab="rewards")),parent_name)
        wallet = parent.locator("#wallet")
        expect(wallet).to_contain_text("累计获星 330 颗 · 已用 21 颗 · 可用 309 颗")
        save(False,False,9)
        login(child,"/#rewards","box-child")
        expect(child.locator("[data-confirm-box]")).to_be_disabled()
        expect(child.locator("[data-limit]")).to_contain_text("家长已关闭")
        save(True,True,10)
        child.reload()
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
        changed=parent.request.post(base+"/api/admin/grade",headers={"Origin":base},
                                    data=dict(id=student_id,grade=4,previousGrade=3))
        assert changed.ok, changed.status
        with browser.new_context(reduced_motion="reduce") as other:
            second = other.new_page()
            second.on("pageerror",lambda err:errors.append(str(err)))
            login(second,"/#rewards","box-child")
            expect(second.locator("#available-stars")).to_have_text("9")
            expect(second.locator("#sticker-pokemon-25")).to_contain_text("×")
            second.locator("[data-last-batch]").click()
            verify_faces(second,receipt["cards"])
            replay=second.request.post(base+"/api/draw",headers={"Origin":base},data=payload)
            assert replay.ok and replay.json()==receipt
        parent.reload()
        expect(wallet).to_contain_text("累计获星 330 颗 · 已用 321 颗 · 可用 9 颗")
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
        with FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts,server.database,server.growth_preview = {host},path,True
            thread = Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(channel=args.channel,headless=True)
                    try:
                        check(browser,"http://"+host,parent,student,password)
                    finally:
                        browser.close()
                with closing(lan.connect(path)) as db:
                    assert sticker_boxes.star_balance(db,student,3)==9
                    assert db.execute("SELECT count(*) FROM sticker_box_batches WHERE owner=?",(student,)).fetchone()[0]==1
                    assert db.execute("SELECT count(*) FROM progress WHERE owner=? AND name LIKE 'draw:%'",(student,)).fetchone()[0]==11
                print("家庭盲盒验收通过：二年级余额 309 星，三年级十连后余 9 星，四年级设备复看原卡和重试原收据。")
            finally:
                server.shutdown()
                thread.join()


if __name__=="__main__":
    main()
