"""Simultaneous family logins in independent browser contexts on an empty test DB."""

import argparse
from contextlib import closing
import hashlib
from pathlib import Path
import secrets
import tempfile
import threading
import time

from check_ski import Handler, lan, seed, expect, sync_playwright


def check(browser, base, tokens, args):
    pages = []
    errors = []
    samples = [[] for _ in tokens]

    def snap(p, name):
        if args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            p.screenshot(path=str(args.output / (name + ".png")))

    def click(p, a):
        p.locator('[data-ski="' + a + '"]').first.click()

    def collect(i, r):
        if r.status >= 400:
            errors.append((i, r.status, r.url))
        if r.url.endswith("/api/game") and r.request.post_data_json.get("cmd") == "sync":
            samples[i].append(r.request.post_data_json.get("frame"))

    try:
        for i, token in enumerate(tokens):
            touch = i == 1
            ctx = browser.new_context(
                viewport=dict(width=1024 if i == 0 else 844, height=690 if i == 0 else 390), has_touch=touch
            )
            ctx.add_cookies([dict(url=base, name=lan.COOKIE + "_student", value=token)])
            p = ctx.new_page()
            pages.append(p)
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.on("response", lambda r, i=i: collect(i, r))
            p.set_default_timeout(15000)
            p.goto(base)
            p.locator('nav [data-go="games"]:visible').first.click()
            p.locator('[data-park="open-extreme-skiing"]').click()
            if touch:
                click(p, "useTouch")
            click(p, "duel")
            if i == 0:
                snap(p, "lobby")
                click(p, "create")
                code = p.locator("[data-room]").inner_text()
                for _ in range(args.bots):
                    click(p, "moreAI")
            else:
                p.locator(".sk-code-entry input").fill(code)
                click(p, "join")
            click(p, "ready")
            expect(p.locator("[data-ski=ready]")).to_have_text("取消准备")
            print("Ready", i + 1, flush=True)
        host = pages[0]
        expect(host.locator("[data-ski=launch]")).to_be_visible()
        expect(host.locator(".sk-seats>div")).to_have_count(len(tokens) + args.bots)
        snap(host, "room")
        click(host, "launch")
        for p in pages:
            expect(p.locator(".sk-hud")).to_be_visible()
            expect(p.locator("#sk-mission")).to_contain_text("/ " + str(len(tokens) + args.bots))
            expect(p.locator(".sk-order>div")).to_have_count(len(tokens) + args.bots)
            expect(p.locator(".sk-order>.mine")).to_have_count(1)
            expect(p.locator(".sk-radar")).to_have_attribute("aria-pressed", "false")
            if len(tokens) == 2 and not args.bots:
                p.evaluate("""() => {
                    const banner=document.querySelector('.sk-flash')
                    window.impacts=[]
                    new MutationObserver(()=>{
                        if(banner.dataset.impact) window.impacts.push(banner.innerText)
                    }).observe(banner,{childList:true,attributes:true})
                }""")
            p.keyboard.down("w")
        snap(host, "start")
        host.wait_for_timeout(5500)
        for i, p in enumerate(pages):
            assert any(f and f[0] > 0 for f in samples[i]), (i, samples[i][-2:])
        print("Simultaneous movement", [(len(s), round(s[-1][0], 1)) for s in samples], flush=True)
        if len(tokens) == 2 and not args.bots:
            for page in pages:
                page.wait_for_function("window.impacts.length > 0", timeout=7000)
                print("Racer impact", page.evaluate("window.impacts[0]"), flush=True)
        snap(host, "race")
        snap(pages[1], "touch")
        pages[1].locator(".sk-radar").tap()
        expect(pages[1].locator(".sk-radar")).to_have_attribute("aria-pressed", "true")
        snap(pages[1], "overview")
        pages[1].set_viewport_size(dict(width=390, height=844))
        pages[1].locator(".sk-radar").tap()
        expect(pages[1].locator(".sk-radar")).to_have_attribute("aria-pressed", "false")
        snap(pages[1], "portrait")
        pages[1].set_viewport_size(dict(width=844, height=390))
        click(pages[1], "pause")
        expect(host.locator(".sk-order")).to_contain_text("暂离")
        last = samples[0][-1][0]
        host.wait_for_timeout(1150)
        assert samples[0][-1][0] > last and pages[1].locator("[data-ski=resume]").count()
        click(pages[1], "resume")
        expect(pages[1].locator(".sk-hud")).to_be_visible()
        pages[1].keyboard.up("w")
        pages[1].keyboard.down("w")
        expect(host.locator(".sk-order")).not_to_contain_text("暂离")
        if args.full:
            host.wait_for_timeout(5500)
            snap(host, "downhill")
            click(host, "radar")
            snap(host, "full")
            click(host, "radar")
            for i, p in enumerate(pages):
                expect(p.locator(".sk-network header")).to_contain_text("比赛结束", timeout=300000)
                expect(p.locator(".sk-rounds>div")).to_have_count(len(tokens) + args.bots)
                rows = p.locator(".sk-rounds").inner_text()
                assert "已退赛" not in rows and "未冲线" not in rows
                if i == 0:
                    table = rows.replace(" · 我", "")
                    print("Results", table, flush=True)
                else:
                    assert table == rows.replace(" · 我", "")
            snap(host, "results")
        else:
            click(pages[1], "pause")
            click(pages[1], "home")
            expect(pages[1].locator(".sk-home")).to_be_visible()
            expect(host.locator(".sk-order")).to_contain_text("退赛")
            host.wait_for_timeout(900)
            expect(host.locator(".sk-hud")).to_be_visible()
        assert not errors, errors[:5]
        print("Passed", len(pages), "players", args.bots, "AI", browser.version, flush=True)
    except Exception:
        print(errors[:5], flush=True)
        for i, p in enumerate(pages):
            print(i, p.locator(".ski-game").inner_text(timeout=2000)[-350:], flush=True)
            snap(p, "error" + str(i))
        raise
    finally:
        for p in pages:
            p.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--channel", choices=("chrome", "webkit"), default="chrome")
    parser.add_argument("--humans", type=int, default=2)
    parser.add_argument("--bots", type=int, default=0)
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    assert 2 <= args.humans <= 8 and 0 <= args.bots <= 8 - args.humans
    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(
        ("127.0.0.1", 0), Handler
    ) as server:
        server.database = Path(folder) / "test.sqlite3"
        tokens = [seed(lan, server.database)]
        with closing(lan.connect(server.database)) as db, db:
            for i in range(1, args.humans):
                uid = "test" + str(i)
                db.execute(
                    "INSERT INTO users(id,name,salt,password,grade) VALUES(?,?,?,?,3)", (uid, uid, b"", b"")
                )
                token = secrets.token_urlsafe(32)
                db.execute(
                    "INSERT INTO sessions VALUES(?,?,?)",
                    (hashlib.sha256(token.encode()).hexdigest(), uid, int(time.time()) + 3600),
                )
                tokens.append(token)
        host = "127.0.0.1:" + str(server.server_port)
        server.hosts = {host}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = (
                    pw.webkit.launch() if args.channel == "webkit" else pw.chromium.launch(channel="chrome")
                )
                check(browser, "http://" + host, tokens, args)
                browser.close()
        finally:
            server.shutdown()
