"""Check account reload and scoring when the shared practice rules are slow or unavailable."""
import argparse
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
import sys
import tempfile
from threading import Thread
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan
from measure_studio import seed
from playwright.sync_api import expect, sync_playwright


class Handler(lan.Handler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path.partition("?")[0] == "/practice-rewards.js":
            self.server.rule_requests += 1
            time.sleep(.25)
            if self.server.failures_left:
                self.server.failures_left -= 1
                return self.send(503, b"temporary", "text/plain")
        return super().do_GET()


def check(browser, server, url, token):
    with closing(browser.new_context()) as context:
        context.add_cookies([dict(name=lan.COOKIE+"_student", value=token, url=url)])
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        ready = "mounted && !syncing && !pendingRows().length"
        page.wait_for_function(ready)
        scoring = "() => [state.logs.length, stats().available, stats().practiceStars]"
        expected = page.evaluate(scoring)
        assert min(expected) > 0, expected
        assert server.rule_requests == 1
        # A slow response alone uses one request. One lost response is
        # repaired automatically. Two failures leave the retry button usable.
        for failures in (0, 1, 2):
            server.failures_left = failures
            initial = server.rule_requests
            page.reload()
            if failures == 2:
                retry = page.locator("#sync-status")
                expect(retry).to_have_text("练习规则加载失败 · 点击重试")
                assert not page.evaluate("mounted")
                assert server.rule_requests - initial == 2
                retry.click()
            page.wait_for_function(ready)
            assert server.rule_requests - initial == failures + 1
            assert page.evaluate(scoring) == expected
        assert not errors, errors
        print(f"{browser.version}: slow, transient and manual recovery passed; records/points/stars={expected}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="webkit")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.database = Path(folder)/"sync.sqlite3"
        token = seed(lan, server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        server.rule_requests = server.failures_left = 0
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as engine:
                browser = engine.webkit.launch() if args.channel == "webkit" else engine.chromium.launch(channel=args.channel)
                with closing(browser):
                    check(browser, server, "http://"+host, token)
        finally:
            server.shutdown()
            thread.join()
