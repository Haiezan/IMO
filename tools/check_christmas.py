"""Check the seasonal shell and Beijing cutoff on a disposable family site."""
import argparse
from contextlib import closing
from pathlib import Path
import re
import secrets
import tempfile
from threading import Thread

from check_navigation import QuietHandler, lan
from playwright.sync_api import expect, sync_playwright


def check(browser, base, password, snapshots):
    with closing(browser.new_context(timezone_id="America/Los_Angeles")) as context:
        page = context.new_page()
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        page.on("response", lambda r: errors.append(r.url) if "/christmas" in r.url and r.status >= 400 else None)
        theme = page.locator('link[href*="christmas.css"]')
        track = page.locator("audio.christmas-track")
        music = page.locator("button.christmas-music")
        page.clock.set_fixed_time("2026-12-24T09:00:00Z")

        def playing(name, seconds):
            expect(track).to_have_count(1)
            expect(track).to_have_attribute("src", re.compile(f"^/christmas-{name}[.]mp3[?]"))
            expect(music).to_have_attribute("aria-pressed", "true")
            page.wait_for_function("document.querySelector('.christmas-track').currentTime > 0")
            assert track.evaluate("(a, s) => a.loop && !a.paused && Math.abs(a.duration - s) < 0.2", seconds)

        def inspect(label):
            expect(theme).to_have_count(1)
            for width in (1320, 820, 375):
                page.set_viewport_size({"width": width, "height": 850})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (label, width)
                if width == 1320:
                    lights = {"login": ".login-form", "admin": ".admin-rail .brand", "home": ".stage > header"}
                    expect(page.locator(lights[label])).to_have_css("background-image", re.compile("christmas-lights"))
                if snapshots:
                    page.screenshot(path=snapshots / f"{label}-{width}.png")

        page.goto(base)
        expect(page.locator(".login-art")).to_have_css("position", "relative")
        inspect("login")
        page.locator('[name="name"]').click()
        playing("box", 40)
        music.click()
        expect(track).to_have_js_property("paused", True)
        page.reload()
        expect(music).to_have_attribute("aria-pressed", "false")
        assert not track.evaluate("a => a.src")
        music.click()
        playing("box", 40)
        page.locator("#switch").click()
        page.locator('[name="name"]').fill("snow")
        page.locator('[name="password"]').fill(password)
        page.locator('[name="grade"]').select_option("3")
        page.locator("#submit").click()
        expect(page.locator(".atlas-start").first).to_be_visible()
        inspect("home")
        hero = page.locator(".atlas-hero")
        assert "christmas-village" in hero.evaluate("e => getComputedStyle(e, '::before').backgroundImage")
        page.emulate_media(reduced_motion="no-preference")
        assert hero.evaluate("e => getComputedStyle(e, '::after').animationName") == "atlas-snowfall"
        page.emulate_media(reduced_motion="reduce")
        assert hero.evaluate("e => getComputedStyle(e, '::after').animationName") == "none"
        page.emulate_media(reduced_motion="no-preference")
        page.evaluate("document.documentElement.dataset.motion = 'reduce'")
        assert hero.evaluate("e => getComputedStyle(e, '::after').animationName") == "none"
        page.emulate_media(media="print")
        expect(hero).to_have_css("background-image", re.compile("atlas-ridge"))
        page.emulate_media(media="screen")

        # Exercise the same decoration on each route, including lazy-loaded modules.
        page.set_viewport_size({"width": 1320, "height": 850})
        page.emulate_media(color_scheme="dark")
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        routes = page.locator("#nav [data-go]").evaluate_all("items => items.map(el => el.dataset.go)")
        assert {"math", "basic", "chinese", "english", "tasks", "games"} <= set(routes)
        for key in routes:
            button = page.locator(f'#nav [data-go="{key}"]')
            button.click()
            expect(button).to_have_attribute("aria-current", "page")
            expect(button).to_have_css("background-image", re.compile("christmas-bells"))
            expect(page.locator("main h1, main h2").first).to_be_visible()
            if key in ("english", "chinese"):
                expect(track).to_have_js_property("paused", True)
            if key == "games":
                expect(page.locator('[data-park="open-flight"]')).to_be_visible()
                playing("park", 30)
                hat = page.locator(".park-cover").first.evaluate("e => getComputedStyle(e,'::after').backgroundImage")
                assert "christmas-hat" in hat

        home = page.locator('#nav [data-go="overview"]')
        games = page.locator('#nav [data-go="games"]')
        home.click()
        playing("box", 40)
        games.click()
        playing("park", 30)
        page.locator('[data-park="open-pairs"]').click()
        expect(page.locator('[data-park="start-pairs"]')).to_be_visible()
        playing("park", 30)
        music.click()
        home.click()
        expect(track).to_have_js_property("paused", True)
        music.click()
        playing("box", 40)

        page.goto(base + "/admin")
        page.locator('[name="name"]').fill("admin")
        page.locator('[name="password"]').fill(password)
        page.locator("#submit").click()
        expect(page.locator(".admin-rail nav")).to_be_visible()
        inspect("admin")
        page.locator(".admin-rail .brand").click()
        playing("box", 40)
        page.evaluate("window.testTrack = document.querySelector('.christmas-track')")
        page.clock.set_fixed_time("2026-12-31T16:00:00Z")
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        expect(theme).to_have_count(0)
        expect(music).to_have_count(0)
        assert page.evaluate("testTrack.paused && !testTrack.src && !testTrack.isConnected")
        page.reload()
        expect(theme).to_have_count(0)
        expect(track).to_have_count(0)
        assert not errors, errors

    with closing(browser.new_context(timezone_id="Asia/Tokyo")) as context:
        page = context.new_page()
        page.clock.install(time="2026-12-31T15:59:40Z")
        page.clock.pause_at("2026-12-31T15:59:59Z")
        page.goto(base)
        theme = page.locator('link[href*="christmas.css"]')
        page.clock.fast_forward(999)
        expect(theme).to_have_count(1)
        page.clock.fast_forward(1)
        expect(theme).to_have_count(0)
        page.reload()
        expect(theme).to_have_count(0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshots", type=Path)
    parser.add_argument("--channel", default="chrome")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder:
        db = Path(folder) / "family.sqlite3"
        password = secrets.token_urlsafe(16)
        lan.provision_admin(db, password)
        with lan.lan_tls.FamilyServer(("127.0.0.1", 0), QuietHandler) as server:
            host = f"127.0.0.1:{server.server_port}"
            server.hosts, server.database = {host}, db
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as playwright:
                    browser = (playwright.webkit.launch() if args.channel == "webkit"
                               else playwright.chromium.launch(channel=args.channel))
                    with closing(browser):
                        check(browser, "http://" + host, password, args.snapshots)
                        print("Christmas shell, motion, print and Beijing cutoff passed", browser.version)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    main()
