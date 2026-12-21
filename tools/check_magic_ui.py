"""Disposable family browser test. Only the local model wire uses a deterministic fixture."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import sys
import tempfile
import threading
from unittest.mock import patch
import zipfile

from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
import magic_policy
import magic_tasks
from test_magic_tasks import scripted


class Handler(lan.Handler):
    def log_message(self, *args):
        pass


def seed(path):
    lan.provision_admin(path, "temporary-admin")
    with closing(lan.connect(path)) as db:
        user = lan.insert_student(db, "小画家", "temporary-student", 3)
        actor = db.execute("SELECT owner FROM administrators").fetchone()[0]
        magic_policy.assign(db, "admin", "小画家", magic_policy.SCOPES)
        magic_policy.configure(db, actor, user, dict(revision=0, drawing=True, vision=True,
            beautify=True, rewards=True, points=1, xp=1, daily=1, monthly=2))
        with db:
            db.execute("INSERT INTO park_settings VALUES(1,1)")


def exercise(browser, base, dbpath, images):
    page = browser.new_page(viewport=dict(width=1280, height=920), has_touch=True)
    # Functional readiness includes launching the lazy park and restoring
    # encrypted local layers. Separate performance checks time both paths.
    page.set_default_timeout(45000)
    expect.set_options(timeout=30000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: print("HTTP", r.status, r.url) if r.status >= 400 else None)

    def login(admin=False):
        url = base + ("/api/admin/login" if admin else "/api/login")
        name, password = ("admin", "temporary-admin") if admin else ("小画家", "temporary-student")
        assert page.request.post(url, headers={"Origin": base}, data=dict(name=name, password=password)).ok

    def cmd(k):
        return page.locator(f'[data-mp="{k}"]').first

    def check_viewport(label):
        page.wait_for_timeout(180)
        if images:
            page.screenshot(path=images / (label+".png"), full_page=True)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), label

    def work_once():
        with closing(lan.connect(dbpath)) as db:
            assert magic_tasks.run_one(db)

    try:
        login()
        page.goto(base)
        page.locator('nav [data-go="games"]:visible').first.click()
        paintbrush = page.locator('.park-entry[data-park="open-magic_paintbrush"]')
        expect(paintbrush).to_be_visible()
        paintbrush.click()
        expect(cmd("free")).to_be_visible()
        check_viewport("home")
        cmd("free").click()
        canvas = page.locator(".mb-paper")
        expect(canvas).to_be_visible()
        check_viewport("board")
        page.locator(".mp-title").fill("我的小屋")
        canvas.scroll_into_view_if_needed()
        box = canvas.bounding_box()
        for i,(x,y) in enumerate([(.25,.45),(.5,.2),(.75,.45),(.25,.45),(.25,.76),(.75,.76),(.75,.45)]):
            page.mouse.move(box["x"]+box["width"]*x, box["y"]+box["height"]*y, steps=6)
            if not i:
                page.mouse.down()
        page.mouse.up()
        expect(page.locator(".mp-saving")).to_contain_text("已存本机")
        page.reload(wait_until="domcontentloaded", timeout=45000)
        expect(canvas).to_be_visible(timeout=45000)
        expect(page.locator(".mp-title")).to_have_value("我的小屋")
        # Deliver a real write to the host, then lose the reply and reconnect.
        # WebKit can retry an aborted request at the transport layer. Lose the
        # success response at the consumer boundary on every browser instead.
        page.evaluate("""() => {
            const send = window.fetch.bind(window);
            window.fetch = async (url, opts) => {
                const response = await send(url, opts);
                if (url === '/api/magic/works' && opts?.method === 'POST' && response.ok) {
                    window.fetch = send;
                    window.droppedVersion = (await response.json()).work.version;
                    throw new TypeError('测试模拟回执丢失');
                }
                return response;
            };
        }""")
        cmd("save").click()
        expect(page.locator(".mp-saving")).to_contain_text("还没同步", timeout=15000)
        assert page.evaluate("window.droppedVersion") >= 1
        page.reload(wait_until="domcontentloaded", timeout=45000)
        expect(canvas).to_be_visible(timeout=45000)
        cmd("save").click()
        expect(page.locator(".mp-saving")).to_contain_text("已存作品馆")
        with closing(lan.connect(dbpath)) as db:
            assert db.execute("SELECT count(*) FROM magic_claims").fetchone()[0] == 1
        expect(page.locator("[data-guess]")).not_to_be_checked()
        page.locator("[data-guess]").check()
        cmd("done").click()
        expect(cmd("cancel")).to_be_visible()
        page.reload(wait_until="domcontentloaded", timeout=45000)
        expect(cmd("tasks")).to_be_visible(timeout=45000)
        cmd("tasks").click()
        cmd("task").click()
        expect(cmd("cancel")).to_be_visible()
        work_once()
        expect(page.locator(".mp-subject")).to_have_value("房子", timeout=16000)
        page.locator(".mp-subject").fill("飞行小屋")
        cmd("beautify").click()
        expect(cmd("cancel")).to_be_visible()
        work_once()
        expect(cmd("adopt")).to_be_visible(timeout=16000)
        expect(page.locator(".mp-view")).to_have_count(2)
        check_viewport("comparison")
        cmd("adopt").click()
        expect(page.locator(".mp-grid")).to_contain_text("我的小屋")
        with page.expect_download() as result:
            page.get_by_text("下载作品包", exact=True).click()
        with zipfile.ZipFile(result.value.path()) as package:
            assert {"drawing.json", "image.png", "thumb.png"} <= set(package.namelist())
        cmd("favorite").click()
        expect(cmd("favorite")).to_have_text("取消收藏")
        cmd("shelf").click()
        expect(page.locator(".mp-tile")).to_have_count(2)
        page.set_viewport_size(dict(width=390,height=844))
        check_viewport("gallery")
        page.locator(".mp-tile").last.click()
        cmd("edit").click()
        expect(canvas).to_be_visible()
        check_viewport("phone")
        cmd("exit").click()
        cmd("home").wait_for(state="hidden")
        expect(cmd("free")).to_be_visible()
        check_viewport("phone-home")
        page.set_viewport_size(dict(width=1280,height=920))
        page.goto(base+"/#profile")
        page.get_by_role("button", name="我的魔法作品馆", exact=True).first.click()
        expect(page.locator(".magic-modal .mp-tile")).to_have_count(2)
        page.locator(".magic-modal .mp-tile").last.click()
        page.locator('.magic-modal [data-mp="edit"]').click()
        expect(canvas).to_be_visible()
        with closing(lan.connect(dbpath)) as db:
            assert db.execute("SELECT count(*) FROM magic_claims").fetchone()[0] == 1
            assert db.execute("SELECT count(*) FROM magic_task_usage WHERE kind='beautify' AND status='spent'").fetchone()[0] == 1
            assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert not errors, errors
        print(browser.version, "OK, disposable family, mock model, local draft, drawing, gallery, tasks, adoption, ZIP and rewards")
    except Exception:
        print(errors, page.url, page.locator("body").inner_text()[-620:])
        if images:
            page.screenshot(path=images/"failure.png",full_page=True)
        raise
    finally:
        page.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--images", type=Path)
    args=parser.parse_args()
    if args.images:
        args.images.mkdir(exist_ok=True, parents=True)
    with (tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server,
          patch.dict(os.environ, MATHATLAS_MAGIC="1", MATHATLAS_MAGIC_SD_MODEL=""),
          patch("magic_providers.request", side_effect=scripted)):
        server.database=Path(folder)/"magic.sqlite3"
        seed(server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        thread=threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            with sync_playwright() as p:
                browser=p.webkit.launch() if args.channel=="webkit" else p.chromium.launch(channel=args.channel)
                try:
                    exercise(browser,"http://"+host,server.database,args.images)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
