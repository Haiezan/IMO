"""Check Paper Flight themes, responsive layout and checkpoint recovery on an isolated family server."""
import argparse
from pathlib import Path
import sys
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright

from measure_studio import seed

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lan


def check_course(page):
    """Exercise all gate images, including the variants after a precision pass."""
    result = page.evaluate("""() => {
      const look=paperCourse.normalize(), draw=paperCourse.createBrush();
      const canvas=document.createElement("canvas");
      canvas.width=50; canvas.height=160;
      const p=canvas.getContext("2d",{willReadFrequently:true});
      const names=Object.keys(paperCourse.names);
      const track=Array.from({length:68},(_,i)=>paperCourse.gateAt(look,i));
      const scenes=Array.from({length:51},(_,i)=>paperCourse.scenes[paperCourse.sceneAt(look,i)].id);
      for(const name of names)for(const top of [true,false])for(const happy of [true,false]){
        p.clearRect(0,0,50,160);
        draw(p,2,80,top,80,name,0,happy,1.5);
        const alpha=p.getImageData(0,79,50,2).data;
        for(let i=0;i<100;i++){
          const solid=(i<50)===top && i%50>=2 && i%50<48;
          if(alpha[i*4+3]!== (solid?255:0))throw Error(name+" misaligned at "+i);
        }
      }
      return {names,track,scenes};
    }""")
    assert result["track"][:3] == ["trees", "houses", "willow"]
    assert result["scenes"][::10] == ["valley", "town", "ocean", "candy", "space", "valley"]
    assert set(result["track"][:50]) == set(result["names"]) - {"paper"}
    assert set(result["track"][50:]) == set(result["names"])


def exercise(page, url, width, images):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "/#games")
    page.locator('[data-park="open-flight"]').click()
    stage = page.locator(".flight-stage")
    scene = page.locator(".flight-dock select.flight-scenery")
    obstacle = page.locator(".flight-dock select.flight-obstacle")
    pause = stage.locator(".flight-pause")
    action = stage.locator(".flight-primary")

    def check_theme(background, gate):
        expect(stage).to_have_attribute("data-scene", background)
        expect(stage).to_have_attribute("data-obstacle", gate)

    def capture(phase):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, phase)
        if images:
            stage.screenshot(path=images / f"flight-{width}-{phase}.png", scale="css")

    expect(scene).to_have_value("auto")
    expect(obstacle).to_have_value("auto")
    check_theme("valley", "trees")
    if width == 1366:
        check_course(page)
    capture("ready")
    obstacle.select_option("mix")
    expect(obstacle).to_have_value("mix")
    for background, gate in (("candy", "forest"), ("space", "rail"), ("ocean", "lantern"),
                             ("town", "houses"), ("valley", "trees"), ("town", "willow")):
        scene.select_option(background)
        obstacle.select_option(gate)
        check_theme(background, gate)

    # A fixed selection must survive a fresh page, takeoff and checkpoint recovery.
    page.reload()
    expect(scene).to_have_value("town")
    expect(obstacle).to_have_value("willow")
    check_theme("town", "willow")
    canvas = stage.locator("canvas")
    # At takeoff the far edge of the first gate is 250 + 46 units ahead.
    free_space = canvas.evaluate("""c => {
        const w = 480 * c.clientWidth / c.clientHeight;
        return w - Math.min(185, .28 * w) - 296;
    }""")
    assert free_space >= 0, (width, free_space)
    action.click()
    expect(pause).to_be_visible()
    check_theme("town", "willow")
    pause.click()
    expect(action).to_have_text("继续飞行")
    capture("paused")
    page.reload()
    expect(action).to_have_text("恢复上次飞行")

    def settlement(response):
        return (response.url.endswith("/api/game") and
                response.request.post_data_json["op"] == "flightSettle")

    with page.expect_response(settlement, timeout=10000) as settled:
        action.click()
        expect(pause).to_be_visible()
        check_theme("town", "willow")
        capture("resumed")
    response = settled.value
    assert response.ok, response.status
    expect(action).to_have_text("再飞一次")
    expect(stage.locator(".flight-panel p")).to_contain_text("落到地面")
    expect(scene).to_have_value("town")
    expect(obstacle).to_have_value("willow")
    assert not page.evaluate("Object.keys(sessionStorage).some(k => k.endsWith(':checkpoint'))")
    capture("settled")
    assert not errors, errors
    print(f"{width}px: themes, pause, restore, settlement OK; first gate margin {free_space:.1f}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", default="chrome", help="Installed Chromium channel or webkit")
    parser.add_argument("--images", type=Path, help="Save stage screenshots in this directory")
    args = parser.parse_args()
    if args.images:
        args.images.mkdir(parents=True, exist_ok=True)

    class Handler(lan.Handler):
        def log_message(self, *args):
            pass

    with tempfile.TemporaryDirectory() as folder, lan.lan_tls.FamilyServer(("127.0.0.1", 0), Handler) as server:
        server.daemon_threads = False
        server.database = Path(folder) / "flight.sqlite3"
        token = seed(lan, server.database)
        host = f"127.0.0.1:{server.server_port}"
        server.hosts = {host}
        url = "http://" + host
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw:
                browser = pw.webkit.launch() if args.channel == "webkit" else pw.chromium.launch(channel=args.channel)
                try:
                    for width, height in ((1366, 900), (390, 844), (320, 640)):
                        context = browser.new_context(viewport=dict(width=width, height=height),
                                                      reduced_motion="reduce" if width == 320 else "no-preference")
                        try:
                            context.add_cookies([dict(name=lan.COOKIE + "_student", value=token, url=url)])
                            exercise(context.new_page(), url, width, args.images)
                        finally:
                            context.close()
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
