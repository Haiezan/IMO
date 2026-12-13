"""Exercise student navigation, appearance, lazy loading and the offline entry with a disposable account."""
import argparse
from contextlib import closing
from pathlib import Path
import secrets
import sys
import tempfile
from threading import Event, Thread

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
from playwright.sync_api import expect, sync_playwright


class QuietHandler(lan.Handler):
    def do_GET(self):
        unavailable = getattr(self.server,"entry_unavailable",None)
        if unavailable and unavailable.is_set() and self.path.startswith("/admin?"):
            self.close_connection = True
            return
        super().do_GET()

    def log_message(self, *_):
        pass


def check(context, base, snapshots, entry_unavailable):
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    page.goto(base)
    expect(page.get_by_role("heading", name="学生登录")).to_be_visible()
    page.evaluate("navigator.serviceWorker.ready")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    for manual in (False, True):
        admin_url = base + ("/admin?retry=manual#family" if manual else "/admin?retry=auto#family")
        entry_unavailable.set()
        page.goto(admin_url)
        expect(page.get_by_role("heading", name="暂时无法连接")).to_be_visible()
        link = page.get_by_role("link", name="重新连接")
        expect(link).to_have_attribute("href", admin_url)
        entry_unavailable.clear()
        if manual:
            link.click()
        # Server recovery alone doesn't dispatch an 'online' event.
        expect(page.get_by_role("heading", name="管理后台登录")).to_be_visible(timeout=12000)
        expect(page).to_have_url(admin_url)
    page.goto(base)
    page.get_by_role("button", name="首次使用？注册账号").click()
    page.get_by_label("用户名").fill("探索同学")
    page.get_by_label("密码", exact=True).fill(secrets.token_urlsafe(20))
    page.get_by_label("所在年级").select_option("3")
    page.get_by_role("button", name="注册并开始练习").click()
    expect(page.get_by_role("heading", name="小小探索者，你好！")).to_be_visible()
    expect(page.locator("#atlas-summary")).to_contain_text("Lv. 1")
    strip = page.locator(".release-strip")
    strip.get_by_role("button",name="暂停滚动").click()
    expect(strip.get_by_role("button",name="继续滚动")).to_be_visible()
    strip.get_by_role("button",name="继续滚动").click()
    opener = strip.get_by_role("button",name="更新与公告")
    opener.press("Enter")
    notices = page.get_by_role("dialog",name="更新与公告")
    expect(notices).to_contain_text("升年级后请继续使用原来的学生账号")
    notices.get_by_role("button",name="关闭更新与公告").click()
    expect(opener).to_be_focused()
    assert not page.evaluate("performance.getEntriesByType('resource').some(e=>/\\/(skyline|games|paper-flight)\\.js$/.test(e.name))")
    if snapshots:
        page.screenshot(path=snapshots/"home-desktop.png")
    page.locator(".sidebarfoot").click()
    for width in (360,768,1280):
        page.set_viewport_size({"width":width,"height":844})
        page.get_by_role("button",name="编辑档案").click()
        page.locator('input[name="nickname"]').fill("星图同学")
        page.get_by_role("button",name="森林小狐").click()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button",name="保存档案").click()
        expect(page.locator("#profile-notice")).to_have_text("档案已保存")
        expect(page.locator("#account-name")).to_have_text("星图同学")
    page.reload()
    expect(page.locator("#profile-card h2")).to_have_text("星图同学")
    expect(page.locator("#profile-card [data-profile-avatar]")).to_have_text("🦊")
    other=context.new_page()
    other.goto(base+"/#profile")
    expect(other.locator("#profile-card h2")).to_have_text("星图同学")
    page.get_by_role("button",name="编辑档案").click()
    page.locator('input[name="nickname"]').fill("草稿")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator("#nav [data-go=overview]").click()
    expect(page.locator('input[name="nickname"]')).to_have_value("草稿")
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button",name="取消",exact=True).click()
    expect(page.locator("#profile-card h2")).to_have_text("星图同学")
    page.get_by_role("button",name="编辑档案").click()
    page.locator('input[name="nickname"]').fill("同行者")
    page.get_by_role("button",name="保存档案").click()
    expect(other.locator("#profile-card h2")).to_have_text("同行者")
    other.close()
    page.get_by_label("网站外观").select_option("dark")
    page.get_by_label("界面动画").select_option("reduce")
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")
    expect(page.get_by_label("界面动画")).to_have_value("reduce")
    page.get_by_label("网站外观").select_option("light")
    page.set_viewport_size({"width":390,"height":844})
    expect(strip.get_by_role("button",name="暂停滚动")).to_be_hidden()
    opener.click()
    expect(notices).to_be_visible()
    page.keyboard.press("Escape")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#mobile-nav [data-go=overview]").click()
    expect(page.locator("#atlas-family-today")).to_contain_text("家务劳动")
    if snapshots:
        page.screenshot(path=snapshots/"home-mobile.png")
    # Every visible route in the student's More menu must open under its own title.
    for key in ["tasks","english","rewards","report","math","basic","profile","games"]:
        page.locator("#atlas-more").click()
        page.locator("#dialog [data-go="+key+"]").click()
        expect(page.locator("main h1, main h2").first).to_be_visible()
        if key == "math":
            for route in ["library", "papers", "mistakes", "topics", "daily", "math-report", "math"]:
                page.locator(".math-nav [data-go="+route+"]").click()
                expect(page.locator("#mobile-nav [data-go=math]")).to_have_attribute("aria-current","page")
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), route
        if key == "rewards":
            for section in ["成长徽章","奖励商店"]:
                page.locator('[data-reward-page="'+section+'"]').click()
                expect(page.locator("#family-reward-section")).to_be_visible()
        if key == "games":
            expect(page.locator("#park")).to_be_visible()
            expect(page.locator("#park")).to_contain_text("翻牌")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), key
        assert not errors, (key, errors)
    page.go_back()
    expect(page.get_by_label("网站外观")).to_be_visible()
    page.evaluate("navigator.serviceWorker.ready")
    page.reload()
    page.wait_for_function("!!navigator.serviceWorker.controller")
    context.set_offline(True)
    page.goto(base)
    expect(page.get_by_role("heading", name="暂时无法连接")).to_be_visible()
    context.set_offline(False)
    expect(page.get_by_role("button", name="退出", exact=True)).to_be_visible(timeout=12000)
    assert not errors, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--snapshots", type=Path)
    args = parser.parse_args()
    if args.snapshots:
        args.snapshots.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        path=Path(folder)/"fixture.sqlite3"
        lan.initialize(path)
        with lan.lan_tls.FamilyServer(("127.0.0.1",0),QuietHandler) as server:
            host=f"127.0.0.1:{server.server_port}"
            server.hosts,server.database={host},path
            server.entry_unavailable = Event()
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                with sync_playwright() as engine:
                    with closing((engine.webkit.launch(headless=True) if args.channel=="webkit" else engine.chromium.launch(channel=args.channel,headless=True))) as browser:
                        with closing(browser.new_context(viewport={"width":1366,"height":900})) as context:
                            check(context,"http://"+host,args.snapshots,server.entry_unavailable)
                        print("Student navigation, appearance and offline checks passed:",browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()

