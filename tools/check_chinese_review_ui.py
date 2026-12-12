"""Check the daily card and wordbook on an isolated synthetic three-page book."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sys
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright

import chinese_catalog as catalog
import chinese_learning
import lan
from test_chinese_units import UnitStudyTests
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler


def check(browser, base, fixture):
    errors = []
    p = browser.new_page(viewport={"width": 390, "height": 844}, service_workers="block")
    p.set_default_timeout(12000)
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    # The dummy PDF contains no image, and voice synthesis isn't required for this flow.
    p.route("**/api/chinese/page?*", lambda route: route.fulfill(status=204))
    p.route("**/api/chinese/narrate", lambda route: route.fulfill(status=503))
    login(p, base+"/login#chinese", "learner", "testing-password")
    btn = lambda text: p.get_by_role("button", name=text, exact=True)
    expect(p.locator(".zh-footprint")).to_contain_text("0 / 4")
    btn("开始今日学习").click()
    for i in range(4):
        p.locator(".zh-choices input").first.check()
        expect(p.locator(".zh-status")).to_contain_text("选项已保存")
        btn("提交答案").click()
        btn("下一题" if i < 3 else "查看本次完成情况").click()
    btn("返回书架").click()
    expect(p.locator(".zh-footprint")).to_contain_text("4 / 4 题 · 今日学习已完成")
    expect(btn("开始今日学习")).to_have_count(0)
    expect(btn("加练一组")).to_be_visible()
    p.locator("[data-book]").select_option(fixture.key)
    btn("按单元学习").click()
    btn("字词默写").first.click()
    p.get_by_label("乱序", exact=True).uncheck()
    p.get_by_label("键盘输入", exact=True).check()
    btn("开始听写").click()
    for word, label in [("上路", "下一题"), ("村口", "保存本轮")]:
        p.get_by_label("写下听到的词语").fill(word)
        btn("确认答案").click()
        btn(label).click()
    expect(p.locator("[data-guided]")).to_contain_text("写对 1 / 2")
    btn("只练错词").click()
    expect(p.locator(".zh-dict-setup")).to_contain_text("本轮 1 题")
    p.get_by_label("键盘输入", exact=True).check()
    btn("开始听写").click()
    p.get_by_label("写下听到的词语").fill("山路")
    p.reload()
    btn("继续听写").click()
    expect(p.get_by_label("写下听到的词语")).to_have_value("山路")
    btn("确认答案").click()
    btn("保存本轮").click()
    expect(p.locator("[data-guided]")).to_contain_text("写对 1 / 1")
    btn("查看生字词本").click()
    p.locator("[data-word-search]").fill("山路")
    expect(p.locator(".zh-term")).to_contain_text("写对 1 / 2 次")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    btn("返回书架").click()
    expect(p.locator(".zh-footprint")).to_contain_text("听写 2 个字词")
    btn("查看语文报告").click()
    expect(p.locator(".zh-study")).to_contain_text("已练 2 个 · 待订正 0 个")
    with fixture.db:
        fixture.db.execute("UPDATE chinese_work_versions SET day='2000-01-01'")
        fixture.db.execute("UPDATE chinese_mastery SET due='2000-01-01'")
    p.evaluate("go('chinese-review')")
    expect(btn("听写到期字词 · 2 个")).to_be_visible()
    expect(p.locator('[data-zh="dueSkills"]')).to_be_visible()
    btn("听写到期字词 · 2 个").click()
    expect(p.locator(".zh-dict-setup")).to_contain_text("本轮 2 题")
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert not errors, errors
    p.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    channel=parser.parse_args().channel
    fixture=UnitStudyTests()
    try:
        fixture.setUp()
        db=fixture.db
        parent=db.execute("SELECT owner FROM administrators").fetchone()[0]
        sample=json.loads(catalog.SAMPLE.read_text("utf8"))
        with db:
            stamp=catalog.admin_action(db,parent,dict(action="import",bookId=sample["id"],book=sample,version=0,original=True))
            catalog.admin_action(db,parent,dict(action="publish",bookId=sample["id"],**stamp))
            chinese_learning.configure(db,fixture.uid,dict(book="",units=[],count=8,minutes=2,goal="综合"))
        fixture.action("selectBook", book=sample["id"])
        with lan.lan_tls.FamilyServer(("127.0.0.1",0), QuietHandler) as srv:
            srv.database=fixture.database
            host="127.0.0.1:"+str(srv.server_port)
            srv.hosts={host}
            thread=Thread(target=srv.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw, closing(pw.webkit.launch() if channel=="webkit" else pw.chromium.launch(channel=channel)) as browser:
                    check(browser,"http://"+host,fixture)
                    print("Chinese review passed",channel,browser.version)
            finally:
                srv.shutdown()
                thread.join()
    finally:
        fixture.doCleanups()


if __name__=="__main__":
    main()
