"""Exercise Chinese dictation on a disposable two-lesson book, without a speech or AI service."""
import argparse
from contextlib import closing
from io import BytesIO
from pathlib import Path
import sys
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

import lan
from test_chinese_units import UnitStudyTests
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler


def answer_photo():
    sheet = Image.new("RGB", (400, 180), "white")
    ImageDraw.Draw(sheet).text((15, 20), "1. 123\n2. 456", fill="black")
    data = BytesIO()
    sheet.save(data, format="JPEG")
    return {"name": "answers.jpg", "mimeType": "image/jpeg", "buffer": data.getvalue()}


def check(browser, base, fixture):
    errors = []
    page = browser.new_page(viewport={"width": 390, "height": 844}, service_workers="block")
    page.set_default_timeout(30000)
    page.set_default_navigation_timeout(120000)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.route("**/api/chinese/page?*", lambda route: route.fulfill(status=204))
    login(page, base + "/login#chinese", "learner", "testing-password")

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def fits(stage):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), stage

    def readings():
        return page.evaluate("window.readings.splice(0)")

    def latest(method, targets):
        work = fixture.action("workList")["works"][0]
        record = fixture.action("workRead", id=work["id"])["versions"][-1]
        assert record["detail"]["method"] == method
        assert [r["target"] for r in record["detail"]["rows"]] == targets
        return record

    button("听写").click(timeout=120000)
    setup = page.locator(".zh-dict-setup")
    progress = page.locator(".zh-dict-top strong")
    expect(setup).to_contain_text("本轮 2 题")
    expect(page.get_by_label("键盘输入", exact=True)).to_be_checked()
    count = setup.get_by_role("spinbutton")
    expect(count).to_have_attribute("max", "50")
    count.fill("51")
    expect(button("开始听写")).to_be_disabled()
    count.fill("30")
    page.get_by_text("自选词目", exact=True).click()
    button("清空选择").click()
    expect(button("开始听写")).to_be_disabled()
    button("全选").click()
    page.get_by_label("乱序", exact=True).uncheck()
    fits("setup")
    print("Dictation setup and word selection passed", flush=True)
    page.clock.install()
    # Let even a cancelled utterance report completion to catch stale playback callbacks.
    page.evaluate("""() => {
      window.readings = [];
      chineseMedia.speak = (text, rate = 0.85, done) => {
        window.readings.push([text, rate]);
        setTimeout(() => done?.(), 1);
      };
    }""")
    button("开始听写").click()
    expect(progress).to_have_text("1 / 2")
    expect(page.get_by_label("当前题号")).to_have_attribute("value", "1")
    expect(page.locator(".zh-dict-focus")).not_to_contain_text("山路")
    page.clock.run_for(2500)
    spoken = readings()
    assert [word for word, _ in spoken] == ["山路"] * 3, spoken
    for label, rate in [("重听", spoken[0][1]), ("慢速播放", 0.72)]:
        button(label).click()
        page.clock.run_for(2500)
        assert readings() == [["山路", rate]]
    answer = page.get_by_label("写下听到的词语")
    answer.fill("上路")
    button("暂停").click()
    button("继续听写").click()
    expect(answer).to_have_value("上路")
    answer.dispatch_event("compositionstart")
    answer.press("Enter")
    expect(button("确认答案")).to_be_visible()
    answer.dispatch_event("compositionend")
    button("确认答案").click()
    expect(page.locator(".eng-feedback")).to_contain_text("山路")
    expect(page.locator(".eng-feedback")).to_contain_text("上路")
    button("下一题").click()
    expect(progress).to_have_text("2 / 2")
    expect(page.get_by_label("当前题号")).to_have_attribute("value", "2")
    answer.fill("村口")
    button("确认答案").click()
    expect(page.locator(".eng-feedback")).to_contain_text("写对了")
    button("保存本轮").click()
    expect(page.locator(".zh-study")).to_contain_text("写对 1 / 2")
    record = latest("键盘输入", ["山路", "村口"])
    assert [r["correct"] for r in record["detail"]["rows"]] == [False, True]
    expect(button("听发音")).to_have_count(2)
    readings()
    button("听发音").nth(1).click()
    assert [word for word, _ in readings()] == ["村口"]
    fits("results")
    button("返回听写").click()
    expect(page.locator(".zh-study")).to_contain_text("本册听写记录")
    expect(page.locator(".zh-dict-records")).to_contain_text("键盘输入 · 2 题")
    button("查看结果").click()
    expect(page.locator(".zh-study")).to_contain_text("写对 1 / 2")
    button("返回听写").click()
    print("Keyboard feedback, replay and history passed", flush=True)

    expect(page.get_by_label("乱序", exact=True)).not_to_be_checked()
    expect(count).to_have_value("30")
    page.get_by_label("纸笔拍照", exact=True).check()
    expect(count).to_have_attribute("max", "20")
    expect(count).to_have_value("20")
    readings()
    button("开始听写").click()
    gap = page.get_by_label("读完 3 遍等")
    expect(gap).to_have_value("20")
    gap.select_option("10")
    button("连续听写").click()
    page.clock.run_for(2500)
    assert [word for word, _ in readings()] == ["山路"] * 3
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    expect(button("连续听写")).to_have_attribute("aria-pressed", "false")
    page.clock.fast_forward(11000)
    expect(progress).to_have_text("1 / 2")
    assert not readings()
    button("连续听写").click()
    page.clock.run_for(2500)
    page.clock.fast_forward(11000)
    expect(progress).to_have_text("2 / 2")
    page.clock.run_for(2500)
    assert [word for word, _ in readings()] == ["山路"] * 3 + ["村口"] * 3
    page.clock.fast_forward(31000)
    expect(button("拍照交卷")).to_be_visible()
    print("Continuous dictation, pagehide and final question passed", flush=True)
    button("上一题").click()
    button("已经写完，去交卷").click()
    upload = button("上传并请 AI 批改")
    expect(upload).to_be_disabled()
    button("回去重听").click()
    expect(progress).to_have_text("2 / 2")
    button("拍照交卷").click()
    picker = page.locator("[data-photos]")
    preview = page.get_by_alt_text("本轮默写答卷")
    picker.set_input_files(answer_photo())
    expect(preview).to_be_visible()
    expect(upload).to_be_enabled()
    fits("photo preview")
    button("移除照片").click()
    expect(preview).not_to_be_visible()
    expect(upload).to_be_disabled()
    picker.set_input_files(answer_photo())
    upload.click()
    expect(page.get_by_alt_text("已提交的默写答卷")).to_be_visible()
    assert latest("纸笔拍照", ["山路", "村口"])["mime"] == "image/jpeg"
    button("返回听写").click()
    print("Paper upload passed", flush=True)

    button("学习范围").click()
    mountain = page.get_by_role("checkbox", name="山路")
    expect(mountain).to_be_checked()
    expect(page.get_by_role("checkbox", name="村口")).to_be_checked()
    button("清空选择").click()
    expect(button("设置听写")).to_be_disabled()
    button("选择全册").click()
    mountain.uncheck()
    fits("scope")
    button("设置听写").click()
    expect(setup).to_contain_text("本轮 1 题")
    expect(page.get_by_label("纸笔拍照", exact=True)).to_be_checked()
    page.get_by_label("田字格手写", exact=True).check()
    button("开始听写").click()
    expect(progress).to_have_text("1 / 1")
    pads = page.get_by_label("汉字手写格")
    expect(pads).to_have_count(2)
    fits("handwriting")
    for pad in pads.all():
        pad.scroll_into_view_if_needed()
        box = pad.bounding_box()
        page.mouse.move(box["x"] + 15, box["y"] + 15)
        page.mouse.down()
        page.mouse.move(box["x"] + 65, box["y"] + 75, steps=5)
        page.mouse.up()
    button("保存本轮").click()
    expect(page.get_by_alt_text("已提交的默写答卷")).to_be_visible()
    assert latest("田字格手写", ["村口"])["mime"] == "image/jpeg"
    assert not errors, errors
    page.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    channel = parser.parse_args().channel
    expect.set_options(timeout=15000)
    fixture = UnitStudyTests()
    try:
        fixture.setUp()
        fixture.action("selectBook", book=fixture.key)
        print("Created disposable household", flush=True)
        with lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler) as srv:
            srv.database = fixture.database
            host = "127.0.0.1:" + str(srv.server_port)
            srv.hosts = {host}
            thread = Thread(target=srv.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    engine = pw.webkit if channel == "webkit" else pw.chromium
                    with closing(engine.launch(channel=None if channel == "webkit" else channel, timeout=120000)) as browser:
                        print("Testing Chinese dictation", channel, browser.version, flush=True)
                        check(browser, "http://" + host, fixture)
                        print("Chinese dictation passed", channel, browser.version)
            finally:
                srv.shutdown()
                thread.join()
    finally:
        fixture.doCleanups()


if __name__ == "__main__":
    main()
