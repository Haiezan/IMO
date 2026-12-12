"""Exercise the administrator's review queue and account overview on a disposable household."""
from argparse import ArgumentParser
from contextlib import closing
import json
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from playwright.sync_api import expect, sync_playwright
import ink_assessment
import lan
from tools.check_english_ui import login
from tools.check_navigation import QuietHandler


def seed(path, password):
    today = lan.homework.today()
    with closing(lan.connect(path)) as db, db:
        first = lan.insert_student(db, "maple", password, 1)
        second = lan.insert_student(db, "rose", password, 2)
        db.execute("""INSERT INTO family_tasks(id,owner,title,condition,category,difficulty,minutes,
            points,review,startDay,repeat) VALUES(1,?,'阅读','一篇','reading',1,10,3,1,?,'daily')""", (first, today))
        db.execute("INSERT INTO family_checkins(task,day,note,status,version) VALUES(1,?,'读完了','pending',1)", (today,))
        db.execute("INSERT INTO family_rewards(id,owner,title,cost) SELECT 1,owner,'家庭电影',3 FROM administrators")
        db.executemany("INSERT INTO family_redemptions(reward,day,status,buyer) VALUES(1,?,?,?)",
                       [(today, status, second) for status in ("fulfilled", "pending")])
        image = (Path(lan.__file__).parent / "dist/client/atlas-192.png").read_bytes()
        db.executemany("""INSERT INTO homework_checkins(owner,day,grade,slot,fingerprint,photo,score,
            feedback,stars,ai_graded,media_type) VALUES(?,?,2,?,?,?,0,'',0,?,'image/png')""",
                       [(second, today, i, str(i), image, i-1) for i in (1, 2)])
        qid = "basic-zh-1-copy0"
        strokes = ink_assessment.exemplars()[ink_assessment.target_for(qid)]
        record = dict(id=qid, day=today, grade=1, ink=strokes, inkAI=ink_assessment.PENDING, inkPending=True, ok=False)
        db.execute("INSERT INTO progress VALUES(?,'attempt:ink','1',?)", (first, json.dumps(record)))
        return first, second


def check(page, url, password, path):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    login(page, url, "admin", password)
    board = page.locator(".family-week")
    queue = page.locator(".review-list")
    picker = page.get_by_label("周报学生")
    choose = page.get_by_label("筛选待办类型")
    home = page.locator("nav").get_by_role("link", name="工作台")

    def fit():
        for width in (320, 390, 768, 1366):
            page.set_viewport_size({"width": width, "height": 900})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (page.url, width)
            if width <= 790:
                # The shared family stylesheet used to wrap the sticky menu over the workspace.
                assert page.locator(".admin-rail nav").evaluate(
                    "n => new Set(Array.from(n.querySelectorAll('a'), a => a.offsetTop)).size === 1"), width

    def open_review(kind, student, route):
        choose.select_option(kind)
        row = queue.locator("a")
        expect(row).to_have_count(1)
        expect(row).to_contain_text(student)
        row.click()
        expect(page).to_have_url(url + "#" + route)
        expect(page.get_by_role("heading", name=student, exact=True)).to_be_visible()

    expect(board).to_contain_text("添加学生后", timeout=15000)
    expect(queue).to_contain_text("暂无待处理事项")
    first, second = seed(path, password)
    page.get_by_role("button", name="刷新", exact=True).click()
    expect(page.locator(".review-count")).to_have_text("4 项")
    expect(queue.locator("a")).to_have_count(4)
    expect(board.locator(".week-chart button")).to_have_count(7)
    fit()
    board.locator(".week-chart button").first.click()
    expect(board.locator(".week-chart button").first).to_have_attribute("aria-pressed", "true")
    picker.select_option(second)
    expect(board).to_contain_text("本周还没有作答")

    open_review("checkins", "maple", f"family?owner={first}&review=checkins")
    expect(page.get_by_role("button", name="确认完成")).to_be_visible()
    home.click()
    expect(picker).to_have_value(second)
    expect(choose).to_have_value("checkins")
    open_review("redemptions", "rose", f"family?owner={second}&redemptionScope=pending")
    expect(page.get_by_text("家庭电影", exact=True)).to_have_count(1)
    expect(page.get_by_role("button", name="确认已兑现")).to_be_visible()
    home.click()
    open_review("ink", "maple", f"account?id={first}&tab=history&ink=pending")
    expect(page.get_by_label("手写筛选")).to_have_value("pending")
    expect(page.get_by_role("button", name="修正手写评分")).to_be_visible()
    fit()
    home.click()
    open_review("homework", "rose", f"account?id={second}&tab=homework&status=pending")
    expect(page.get_by_label("评分状态")).to_have_value("pending")
    page.get_by_role("button", name="查看与修正").click()
    dialog = page.get_by_role("dialog")
    dialog.get_by_label("作业评分").fill("0")
    dialog.get_by_role("button", name="保存评分").click()
    expect(page.get_by_role("link", name="查看全部作业")).to_be_visible()
    home.click()
    expect(queue).to_contain_text("这类待办已处理完")
    queue.get_by_role("button", name="查看全部类型").click()
    page.get_by_role("button", name="刷新", exact=True).click()
    expect(page.locator(".review-count")).to_have_text("3 项")
    expect(picker).to_have_value(second)

    page.get_by_role("link", name="账号管理", exact=True).click()
    expect(page.get_by_role("columnheader", name="近 7 天正确率")).to_be_visible()
    page.get_by_label("搜索账号或姓名").fill("map")
    page.get_by_role("button", name="应用筛选").click()
    expect(page.locator("tbody tr")).to_have_count(1)
    page.get_by_role("link", name="账号总览").click()
    expect(page.get_by_role("columnheader", name="累计积分")).to_be_visible()
    expect(page.locator("tbody td")).to_have_text(["maple", "练习账号", "1", "1", "0%", "0", "0", "0"])
    fit()
    page.get_by_role("link", name="maple", exact=True).click()
    page.get_by_role("link", name="← 账号列表").click()
    expect(page.get_by_label("搜索账号或姓名")).to_have_value("map")
    expect(page.get_by_role("columnheader", name="累计获星")).to_be_visible()
    page.get_by_role("button", name="清除筛选").click()
    expect(page.locator("tbody tr")).to_have_count(2)
    home.click()
    page.get_by_role("button", name="新增学生", exact=True).click()
    dialog = page.get_by_role("dialog", name="新增学生")
    expect(dialog.get_by_label("用户名")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dialog).not_to_be_visible()
    page.get_by_role("link", name="安排任务", exact=True).click()
    expect(page.locator("main")).to_contain_text("批量安排任务")
    assert not errors, errors


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler) as server:
        path = Path(folder) / "admin.sqlite3"
        password = secrets.token_urlsafe(16)
        lan.provision_admin(path, password)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts, server.database = {host}, path
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw, closing(pw.webkit.launch() if args.channel == "webkit" else
                    pw.chromium.launch(channel=args.channel)) as browser:
                with closing(browser.new_context(service_workers="block")) as context:
                    check(context.new_page(), "http://" + host + "/admin", password, path)
                print("Admin dashboard, review queue and overview passed", browser.version)
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
