"""Exercise a stale admin router using the browser HTTP cache and a temporary LAN site."""
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch
import os
import re

from check_english_ui import QuietHandler, expect, lan, login, main


def check_cache(browser, database, base, password, snapshots):
    # Only the isolated server's fixture files have their timestamps changed.
    fixture = Path(database).parent
    html, core = fixture/"admin.html", fixture/"admin-core.js"
    current_html = lan.ADMIN_PAGE.read_text(encoding="utf-8")
    root_html = re.sub(r'(/admin-[\w-]+\.(?:js|css))\?[^"]+', r'\1', current_html)
    html.write_text(root_html.replace('<a href="#english">英语练习</a>', ""), encoding="utf-8")
    current_core = (lan.ROOT/"admin-core.js").read_bytes()
    old_core = current_core.replace(b"english:englishView,", b"")
    assert old_core != current_core, "Update the stale fixture to omit the English route."
    core.write_bytes(old_core)
    stamp = core.stat()

    responses = []
    translate = QuietHandler.translate_path
    respond = QuietHandler.send_response

    def translate_core(handler, path):
        return str(core) if path=="/admin-core.js" else translate(handler,path)

    def record_response(handler, code, message=None):
        if handler.path.startswith("/admin-"):
            responses.append((handler.path,code))
        return respond(handler,code,message)

    # Playwright route interception disables the HTTP cache. Use the real static
    # file handler so the regression depends on an actual conditional request.
    context = browser.new_context(service_workers="block")
    page = context.new_page()
    errors = []
    page.on("pageerror",lambda e:errors.append(str(e)))
    workspace = page.locator("main")
    menu = page.locator("nav").get_by_role("link",name="英语练习",exact=True)
    with patch.object(QuietHandler,"translate_path",translate_core), patch.object(QuietHandler,"send_response",record_response):
        with patch.object(lan,"ADMIN_PAGE",html):
            login(page,base+"/admin","admin",password)
            expect(workspace.locator("h1")).to_have_text("工作台")
            expect(menu).to_have_count(0)
            assert ("/admin-core.js",200) in responses
            responses.clear()

            # Deploy over the old root URL while preserving its Last-Modified.
            core.write_bytes(current_core)
            os.utime(core,ns=(stamp.st_atime_ns,stamp.st_mtime_ns))
            html.write_text(root_html,encoding="utf-8")
            page.goto(base+"/admin?case=collision")
            menu.click()
            expect(menu).to_have_attribute("aria-current","page")
            expect(workspace.locator("h1")).to_have_text("工作台")
            assert ("/admin-core.js",304) in responses, "Browser did not reuse the stale script."
            print("Reproduced stale /admin-core.js via HTTP 304 and dashboard fallback.")
            if snapshots:
                page.screenshot(path=snapshots/"cached-dashboard.png")

        # Same account and browser cache. Only the current HTML changes.
        responses.clear()
        page.goto(base+"/admin")
        menu.click()
        expect(menu).to_have_attribute("aria-current","page")
        expect(workspace.locator("h1")).to_have_text("英语练习")
        expect(workspace.get_by_role("heading",name="教材审核",exact=True)).to_be_visible()
        for path in ("/admin-core.js","/admin-english.js","/admin-console.js","/admin-console.css"):
            assert any(urlsplit(url).path==path and parse_qs(urlsplit(url).query).get("v") and code==200
                       for url,code in responses), f"{path} did not load at a fresh versioned URL."
        workspace.locator('[href="#english?book=gz-1a"]').click()
        workspace.locator(".en-admin summary").first.click()
        expect(workspace.locator(".en-entry").first).to_contain_text("Hi")
        if snapshots:
            page.screenshot(path=snapshots/"current-review.png")
        print("Reached the textbook draft without clearing the HTTP cache.")
    assert not errors, errors
    context.close()


if __name__=="__main__":
    main(check_cache)
