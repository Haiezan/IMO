"""Exercise whole-list Chinese dictation and return after losing the practice page."""
import argparse
from contextlib import closing
import json
from pathlib import Path
import sys
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright

import lan
from test_chinese_units import UnitStudyTests
from tools.check_chinese_dictation_ui import answer_photo
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler
from tools.install_chinese_units import install


def expand_book(fixture):
    index = json.loads(fixture.file.read_text("utf-8"))
    extra = ["山" + chr(0x4e00 + i) for i in range(50)]
    first, second = index["units"][0]["lessons"]
    first["words"].extend(extra)
    second["words"].append("山路")  # shared by two lessons and both content types
    fixture.file.write_text(json.dumps(index), encoding="utf-8")
    install(fixture.database, fixture.incoming)
    for uid in (fixture.uid, fixture.other):
        fixture.action("selectBook", uid=uid, book=fixture.key)
    return ["山路", *extra, "村口"]


def check(context, base, fixture, words):
    errors = []
    context.on("page", lambda p: p.on("pageerror", lambda e: errors.append(str(e))))
    context.route("**/api/chinese/page?*", lambda route: route.fulfill(status=204))
    page = context.new_page()

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def open_home():
        button("听写").wait_for(timeout=120000)
        # Record each cue without scheduling audio callbacks or requiring a host voice.
        page.evaluate("() => {chineseMedia.speak = word => {window.lastCue = word;};}")

    def settings():
        open_home()
        button("听写").click()
        expect(page.locator(".zh-dict-setup")).to_be_visible()

    def reopen():
        page.reload()
        open_home()
        button("继续听写").click()

    def choose(method, count=None, shuffle=False):
        page.get_by_label(method, exact=True).check()
        page.get_by_role("checkbox", name="全部", exact=True).set_checked(count is None)
        number = page.locator(".zh-dict-setup").get_by_role("spinbutton")
        if count:
            number.fill(str(count))
        else:
            expect(number).to_be_disabled()
            expect(page.locator(".zh-dict-setup")).to_contain_text(f"本轮 {len(words)} 题")
        page.get_by_label("乱序", exact=True).set_checked(shuffle)
        button("开始听写").click()

    def cue():
        button("重听").click()
        return page.evaluate("window.lastCue")

    def latest():
        work = fixture.action("workList")["works"][0]
        return fixture.action("workRead", id=work["id"])["versions"][-1]["detail"]

    login(page, base + "/login#chinese", "learner", "testing-password")
    settings()
    number = page.locator(".zh-dict-setup").get_by_role("spinbutton")
    all_words = page.get_by_role("checkbox", name="全部", exact=True)
    number.fill("51")
    expect(button("开始听写")).to_be_disabled()
    number.fill("7")
    all_words.check()
    expect(number).to_have_value(str(len(words)))
    all_words.uncheck()
    expect(number).to_have_value("7")
    all_words.check()
    page.get_by_text("自选词目", exact=True).click()
    button("清空选择").click()
    expect(button("开始听写")).to_be_disabled()
    page.get_by_label("村口", exact=True).check()
    expect(number).to_have_value("1")
    expect(page.locator(".zh-dict-setup")).to_contain_text("本轮 1 题")
    button("全选").click()
    page.get_by_text("自选词目", exact=True).click()
    choose("键盘输入")
    answer = page.get_by_label("写下听到的词语")
    expect(answer).to_be_visible()
    assert cue() == words[0]
    button("给我提示").click()
    answer.fill("错词")
    button("确认答案").click()
    reopen()
    expect(answer).to_have_value("错词")
    expect(answer).not_to_be_editable()
    expect(page.locator(".eng-feedback")).to_contain_text(words[0])
    button("下一题").click()
    page.get_by_label("读完 3 遍等").select_option("30")
    answer.fill("山")
    reopen()
    expect(answer).to_have_value("山")
    expect(page.get_by_label("读完 3 遍等")).to_have_value("30")
    expect(page.get_by_label("当前题号")).to_have_attribute("value", "2")
    assert cue() == words[1]
    assert not fixture.action("workList")["works"]
    answer.fill(words[1])
    button("确认答案").click()
    button("下一题").click()
    for _ in range(48):
        button("跳过这题").click()
    expect(button("继续下一组")).to_be_visible()
    rows = latest()["rows"]
    assert [r["target"] for r in rows] == words[:50]
    assert rows[0]["answer"] == "错词" and rows[1]["correct"] is True
    assert all(r.get("skipped") for r in rows[2:])
    button("继续下一组").click()
    expect(answer).to_be_visible()
    expect(page.locator(".zh-dict-top strong")).to_have_text("51 / 52")
    assert cue() == words[50]
    button("跳过这题").click()
    button("暂停").click()
    button("保存进度并退出").click()
    settings()
    button("继续听写").click()
    expect(answer).to_be_visible()
    expect(page.locator(".zh-dict-top strong")).to_have_text("52 / 52")
    assert cue() == words[51]
    answer.fill(words[51])
    button("确认答案").click()
    button("保存本轮").click()
    expect(page.locator(".zh-dict-results")).to_be_visible()
    assert [r["target"] for r in latest()["rows"]] == words[50:]
    assert len(fixture.action("workList")["works"]) == 2
    button("返回听写").click()
    expect(button("开始听写")).to_be_visible()
    expect(button("继续听写")).not_to_be_visible()
    print("All 52 distinct words, two saved groups, partial input and feedback passed", flush=True)

    choose("田字格手写", 2, shuffle=True)
    original = cue()
    pad = page.get_by_label("汉字手写格").first
    pad.scroll_into_view_if_needed()
    blank = pad.evaluate("el => el.toDataURL()")
    box = pad.bounding_box()
    page.mouse.move(box["x"] + 15, box["y"] + 15)
    page.mouse.down()
    page.mouse.move(box["x"] + 65, box["y"] + 75, steps=5)
    page.mouse.up()
    drawn = pad.evaluate("el => el.toDataURL()")
    assert drawn != blank
    reopen()
    assert cue() == original
    assert pad.evaluate("el => el.toDataURL()") == drawn
    button("撤销一笔").first.click()
    reopen()
    assert pad.evaluate("el => el.toDataURL()") == blank
    page.reload()
    settings()
    page.once("dialog", lambda dialog: dialog.dismiss())
    button("开始听写").click()
    expect(button("继续听写")).to_be_visible()
    page.once("dialog", lambda dialog: dialog.accept())
    button("放弃本轮").click()
    expect(button("继续听写")).not_to_be_visible()
    page.reload()
    settings()
    expect(button("继续听写")).not_to_be_visible()
    assert len(fixture.action("workList")["works"]) == 2
    print("Ink, undo and explicit discard passed", flush=True)

    choose("纸笔拍照")
    button("已经写完，去交卷").click()
    page.locator("[data-photos]").set_input_files(answer_photo())
    expect(page.get_by_alt_text("本轮默写答卷")).to_be_visible()
    page.close()
    page = context.new_page()
    page.goto(base + "/#chinese")
    settings()
    expect(button("继续听写")).to_be_visible()
    # Switch accounts on the same browser profile. The sibling must not see this draft.
    for name in ("sibling", "learner"):
        button("退出").click()
        expect(page.get_by_label("用户名")).to_be_visible()
        login(page, base + "/login#chinese", name, "testing-password")
        settings()
        if name == "sibling":
            expect(button("继续听写")).not_to_be_visible()
            expect(button("放弃本轮")).not_to_be_visible()
    button("继续听写").click()
    expect(button("上传并请 AI 批改")).to_be_disabled()
    expect(page.get_by_alt_text("本轮默写答卷")).not_to_be_visible()
    page.locator("[data-photos]").set_input_files(answer_photo())
    button("上传并请 AI 批改").click()
    expect(button("继续下一组")).to_be_visible()
    assert [r["target"] for r in latest()["rows"]] == words[:20]
    assert not errors, errors
    print("Tab closure, account separation, no stored photo and 20-question paper group passed", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    channel = parser.parse_args().channel
    expect.set_options(timeout=30000)
    fixture = UnitStudyTests()
    try:
        fixture.setUp()
        words = expand_book(fixture)
        with lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.database, server.hosts = fixture.database, {host}
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as pw:
                    engine = pw.webkit if channel == "webkit" else pw.chromium
                    with closing(engine.launch(channel=None if channel == "webkit" else channel, timeout=120000)) as browser:
                        with closing(browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")) as context:
                            context.set_default_navigation_timeout(120000)
                            check(context, "http://" + host, fixture, words)
                            print("Chinese dictation resume passed", channel, browser.version)
            finally:
                server.shutdown()
                thread.join()
    finally:
        fixture.doCleanups()


if __name__ == "__main__":
    main()
