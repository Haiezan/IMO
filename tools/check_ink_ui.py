"""Draw a practice glyph, submit the AI score and sync a parent's correction."""
import argparse
from contextlib import closing
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ink_assessment
import lan
from lan_tls import FamilyServer
from student_setup import provision_student
from tools.check_family_ui import QuietHandler


def draw(page):
    char = page.locator(".ink-model").inner_text()
    pad = page.get_by_label("田字格写字区")
    pad.scroll_into_view_if_needed()
    rect = pad.bounding_box()
    for stroke in ink_assessment.exemplars()[char]:
        for i, (x, y) in enumerate(stroke):
            page.mouse.move(rect["x"] + x * rect["width"] / 100, rect["y"] + y * rect["height"] / 100)
            if i == 0:
                page.mouse.down()
        page.mouse.up()
    return char


def check(browser, base, password, grader):
    from playwright.sync_api import expect
    with closing(browser.new_context(viewport={"width":390, "height":844}, has_touch=True)) as student, \
         closing(browser.new_context(viewport={"width":1366, "height":900})) as parent:
        child, adult = student.new_page(), parent.new_page()
        errors = []
        for page in (child, adult):
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(10000)
        response = student.request.post(base+"/api/login", headers={"Origin":base},
                                        data={"name":"书写同学", "password":password})
        assert response.ok, response.status
        child.goto(base+"/#basic")
        child.get_by_role("button", name="语文").click()
        child.get_by_label("练习内容").select_option("临写")
        child.locator("#start-basic").click()
        char = draw(child)
        child.get_by_role("button", name="检查书写").click()
        expect(child.locator("#ink-note")).to_contain_text("未达标 · 55 分")
        grader.assert_called_once()
        lines, target = grader.call_args.args
        assert target == char and ink_assessment.valid_ink(lines)
        with child.expect_response(lambda r: r.url.endswith("/api/progress") and r.request.method=="POST"
                                   and "attempt:" in r.request.post_data) as saved:
            child.get_by_role("button", name="提交书写").click()
        assert saved.value.ok, saved.value.status
        expect(child.locator("#sync-status")).to_contain_text("已同步")

        adult.goto(base+"/admin")
        adult.get_by_label("用户名").fill("admin")
        adult.get_by_label("密码").fill(password)
        adult.get_by_role("button", name="登录", exact=True).click()
        adult.get_by_role("link", name="账号管理").click()
        adult.get_by_role("link", name="书写同学").click()
        adult.get_by_role("link", name="作答记录").click()
        summary = adult.locator(".attempt summary")
        expect(summary).to_contain_text("AI 55 分")
        summary.click()
        adult.get_by_role("button", name="修正手写评分").click()
        form = adult.get_by_role("dialog")
        expect(form.locator("canvas")).to_be_visible()
        expect(form.get_by_label("手写分数")).to_have_value("55")
        adult.set_viewport_size({"width":320, "height":568})
        assert form.evaluate("el=>el.scrollWidth<=el.clientWidth")
        form.get_by_label("手写分数").fill("93")
        form.get_by_label("手写评语").fill("核对了笔迹，字形正确。")
        form.get_by_role("button", name="保存手写评分").click()
        expect(summary).to_contain_text("家长修正 93 分")

        child.reload()
        expect(child.locator("#sync-status")).to_contain_text("已同步")
        expect(child.locator("#practice-draft")).to_contain_text("AI 评分 · 未达标 · 55 分")
        expect(child.locator("#practice-draft")).to_contain_text("家长修正 · 达标 · 93 分")
        expect(child.locator("#practice-draft")).to_contain_text("核对了笔迹，字形正确。")
        expect(child.locator(".feedback")).to_contain_text("+1 积分")
        assert child.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)/"fixture.sqlite3"
        password = secrets.token_urlsafe(18)
        lan.provision_admin(path, password)
        provision_student(path, "书写同学", password, 1)
        with FamilyServer(("127.0.0.1", 0), QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts, server.database = {host}, path
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                grade = {"score":55, "feedback":"请再核对落笔位置。"}
                with patch.object(ink_assessment, "grade_ink", return_value=grade) as grader, sync_playwright() as engine:
                    browser = (engine.webkit.launch() if args.channel=="webkit"
                               else engine.chromium.launch(channel=args.channel))
                    with closing(browser):
                        check(browser, "http://"+host, password, grader)
                        print("手写评分与家长修正流程通过。", browser.browser_type.name, browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
