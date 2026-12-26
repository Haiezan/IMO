"""Check city selection, wayfinding and decoded Mandarin place names on a temporary DB."""
import argparse
from http.server import ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading

from check_metro import Handler, seed, lan, sync_playwright, expect


def check(browser, base, token, args):
    context=browser.new_context(viewport=dict(width=1024,height=768),has_touch=True)
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    page=context.new_page()
    page.set_default_timeout(15000)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    def snap(name):
        page.wait_for_timeout(320)
        if args.output:
            args.output.mkdir(parents=True,exist_ok=True)
            page.screenshot(path=str(args.output/(name+".png")))

    try:
        page.goto(base+"/#metro")
        tap("city")
        expect(page.locator(".mc-atlas button")).to_have_count(18)
        expect(page.locator(".mc-atlas")).to_contain_text("广州塔")
        snap("atlas")
        for i,city,water,place in [(0,"广州","珠江","广州塔"),(1,"上海","黄浦江","浦东机场"),(11,"东京","东京湾","浅草寺")]:
            with page.expect_response(lambda r:r.url.endswith("/api/game") and
                                      r.request.post_data_json.get("action")=="new") as response:
                tap("geo:"+str(i))
            state=response.value.json()["city"]
            assert (state["title"],state["waterName"])==(city,water)
            expect(page.locator(".mc-stage")).to_be_visible()
            snap("city"+str(i))
            tap("locate")
            page.locator(".mc-query").fill(place)
            expect(page.locator(".mc-results")).to_contain_text(place)
            page.locator(".mc-results [data-m^='jump:']").first.tap()
            expect(page.locator(".mc-toast")).to_contain_text(place)
            snap("focus"+str(i))
            assert state["geography"]==2 and len(state["nearby"])>=20
            poi="五山" if i==0 else state["nearby"][0][0]
            tap("locate")
            page.locator(".mc-query").fill(poi)
            tap("poi:"+poi)
            expect(page.locator(".mc-toast")).to_contain_text(poi+" · 周边地名")
            snap("poi"+str(i))
            tap("menu")
            if i!=11:
                page.set_viewport_size(dict(width=390,height=844) if i==0 else dict(width=768,height=1024))
                tap("city")
        if args.channel=="chrome":
            result=page.evaluate("""async () => {
              const {placeClips}=await import('/metro/place-clips.js?v=20261219-places1');
              const {stationAudio}=await import('/metro/announcements.js?v=20261219-places1');
              const ctx=new OfflineAudioContext(1,24000,24000);
              const speak=stationAudio(ctx),banks=new Set();
              let count=0;
              for(const [name,[bank,offset,length]] of Object.entries(placeClips)){
                const clip=await speak(name);
                // stationAudio prepends a 120 ms gap before each spoken group.
                const samples=clip.getChannelData(0).subarray(2880);
                if(Math.abs(samples.length/24-length)>2 || !samples.some(v=>Math.abs(v)>.01))
                  throw Error("Invalid clip "+name+" "+offset);
                banks.add(bank);
                count++;
              }
              const call=await speak({name:"广州塔·2",arrived:true,transfers:[3]});
              return [banks.size,count,call.duration];
            }""")
            assert result[0]==18 and result[1]>=700 and result[2]>2,result
            print("Decoded",result)
        assert not errors,errors
        print(args.channel,"OK maps, real names, wayfinding and selection")
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--output", type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"places.sqlite3"
        token=seed(lan,server.database)
        host=f"127.0.0.1:{server.server_port}"
        server.hosts={host}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel)
                check(browser,"http://"+host,token,args)
                browser.close()
        finally:
            server.shutdown()
