"""Capture the original paper-flight canvas without showing collectible character artwork."""
from pathlib import Path
import tempfile
from playwright.sync_api import sync_playwright,expect
from demo_host import ROOT,STUDENT,create
M=ROOT/"marketing"
with tempfile.TemporaryDirectory(prefix="imo-flight-") as d,sync_playwright() as pw:
    server,url,password,owner=create(d)
    try:
        with pw.chromium.launch(channel="chrome",args=["--no-proxy-server"]) as b:
            ctx=b.new_context(viewport={"width":1280,"height":720},device_scale_factor=1.5,
                record_video_dir=d,record_video_size={"width":1280,"height":720})
            assert ctx.request.post(url+"/api/login",headers={"Origin":url},data={"name":STUDENT,"password":password}).ok
            p=ctx.new_page()
            p.goto(url+"/#games")
            entry=p.locator('[data-park="open-flight"]')
            entry.scroll_into_view_if_needed()
            p.wait_for_timeout(900)
            entry.click()
            expect(p.locator(".flight-stage canvas")).to_be_visible()
            p.wait_for_timeout(900)
            p.locator(".flight-primary").click()
            for _ in range(9):
                p.keyboard.press("Space")
                p.wait_for_timeout(280)
            p.screenshot(path=M/"assets/screenshots/flight.png")
            p.wait_for_timeout(1200)
            video=p.video
            p.close()
            video.save_as(M/"assets/recordings/flight.webm")
            ctx.close()
    finally:
        server.shutdown()
        server.server_close()
