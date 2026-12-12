"""Exercise guardian controls with a disposable family and the local model fixture."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import tempfile
import threading
from unittest.mock import patch
import zipfile

from playwright.sync_api import expect, sync_playwright

from check_magic_ui import Handler, seed
import lan
import magic_policy
import magic_tasks
import magic_works
from test_magic_tasks import house, scripted


def exercise(browser, base, path):
    with closing(lan.connect(path)) as db:
        owner = db.execute("SELECT id FROM users WHERE name='小画家'").fetchone()[0]
        student = (owner, "小画家", 0, 3)
        work = magic_works.write(db, student, dict(action="save", request="admin-seed",
            document=house(), title="天空小屋", mode="free"))["work"]
        magic_tasks.write(db, student, dict(action="submit", request="admin-review",
            work=work["id"], version=1, kind="beautify", engine="img2img",
            style="book", strength="creative", subject="天空小屋"))
        assert magic_tasks.run_one(db) and magic_tasks.pending(db, owner)

    page = browser.new_page(viewport=dict(width=1280, height=900))
    page.set_default_timeout(45000)
    expect.set_options(timeout=30000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: print("HTTP", r.status, r.url) if r.status >= 400 else None)
    page.on("dialog", lambda dialog: dialog.accept())
    nav = page.locator('nav a[href="#magic"]')
    settings = page.locator('.magic-admin input[name="drawing"]')
    review = page.get_by_role("link", name="新图审核")
    gallery = page.get_by_role("link", name="作品浏览")
    save = page.get_by_role("button", name="保存设置")
    try:
        assert page.request.post(base + "/api/admin/login", headers={"Origin": base},
            data={"name":"admin","password":"temporary-admin"}).ok
        with patch.dict(os.environ, MATHATLAS_MAGIC=""):
            page.goto(base + "/admin")
            expect(nav).to_have_count(0)
        page.reload()
        nav.click()
        expect(settings).to_be_checked()
        review.click()
        page.get_by_role("button", name="查看新图").click()
        page.get_by_role("button", name="通过并展示给孩子").click()
        expect(page.locator("main")).to_contain_text("当前没有待审核的新图")
        with closing(lan.connect(path)) as db:
            assert not magic_tasks.pending(db, owner)
            assert magic_tasks.read(db, owner, {"action":"list"})["usage"]["usedToday"] == 1

        page.get_by_role("link", name="画室设置与用量").click()
        settings.uncheck()
        expect(page.locator('input[name="vision"]')).to_be_disabled()
        expect(page.locator('input[name="beautify"]')).not_to_be_checked()
        save.click()
        expect(page.locator(".magic-notice")).to_contain_text("已保存")
        with closing(lan.connect(path)) as db:
            assert not magic_policy.settings(db, owner)["drawing"]
        settings.check()
        page.locator('input[name="vision"]').check()
        page.locator('input[name="beautify"]').check()
        page.locator('input[name="daily"]').fill("3")
        save.click()
        assert page.locator('input[name="daily"]').evaluate("input => !input.validity.valid")
        page.locator('input[name="monthly"]').fill("4")
        save.click()
        expect(page.locator(".magic-notice")).to_contain_text("已保存")
        with closing(lan.connect(path)) as db:
            policy = magic_policy.settings(db, owner)
            assert policy["drawing"] and policy["vision"] and policy["beautify"]
            assert policy["daily"] == 3 and policy["monthly"] == 4

        gallery.click()
        expect(page.locator(".magic-gallery")).to_contain_text("天空小屋")
        page.wait_for_function("document.querySelector('.magic-gallery img')?.naturalWidth > 0")
        with page.expect_download() as download:
            page.get_by_role("button", name="下载 PNG").click()
        assert Path(download.value.path()).read_bytes().startswith(b"\x89PNG")
        with page.expect_download() as bundle:
            page.get_by_role("button", name="作品包 ZIP").click()
        with zipfile.ZipFile(bundle.value.path()) as package:
            assert {"drawing.json", "image.png", "thumb.png"} <= set(package.namelist())

        with patch.dict(os.environ, MATHATLAS_MAGIC="archive"):
            page.goto(base + "/admin?archive=1#magic")
            expect(page.locator("html")).to_have_attribute("data-magic", "archive")
            expect(settings).to_be_disabled()
            expect(save).to_have_count(0)

        with closing(lan.connect(path)) as db:
            magic_policy.assign(db, "admin", "小画家", ["view"])
        page.reload()
        expect(page.locator(".magic-gallery")).to_contain_text("天空小屋")
        expect(settings).to_have_count(0)
        expect(review).to_have_count(0)
        expect(page.locator(".magic-gallery button")).to_have_count(0)
        denied = page.request.get(base + "/api/admin/magic/asset",
                                  params={"owner":owner, "id":work["id"], "kind":"image"})
        assert denied.status == 403

        with closing(lan.connect(path)) as db:
            magic_policy.assign(db, "admin", "小画家", [])
        page.reload()
        expect(page.locator("main")).to_contain_text("没有画室监护权限")
        expect(page.locator("main input,main select,.magic-gallery,.magic-admin .tabs")).to_have_count(0)
        assert not errors, errors
        print(browser.version, "OK, disposable guardian, policy, mock model review, downloads, archive and revocation")
    except Exception:
        print(errors, page.url, page.locator("body").inner_text()[-640:])
        raise
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with (tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server,
          patch.dict(os.environ, MATHATLAS_MAGIC="1", MATHATLAS_MAGIC_SD_MODEL="abcdef1234"),
          patch("magic_providers.request", side_effect=scripted)):
        server.database = Path(folder) / "admin.sqlite3"
        seed(server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as p:
                browser = p.webkit.launch() if args.channel == "webkit" else p.chromium.launch(channel=args.channel)
                try:
                    exercise(browser, "http://" + host, server.database)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
