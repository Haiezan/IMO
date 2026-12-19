"""Check colour restoration and upcoming districts with a temporary family account."""
import json
import time
import argparse
from http.server import ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading

from check_metro import Handler, seed, lan, sync_playwright, expect


import metro_city
import metro_network


def legacy_map(dbfile):
    token=seed(lan,dbfile)
    options=dict(mode="sandbox",terrain="plain",size=14)
    s=metro_city.new_city(options,11)
    s.update(run="colour-check",day="2026-12-19",options=options)
    for i,p in enumerate(s["places"]):
        if i<2:
            p.update(x=120+760*i,y=180)
        else:
            p.update(x=125+(i-2)%6*150,y=350+(i-2)//6*175)
    for i in range(12):
        stops=[0,1] if i==0 else [i+1,i+2]
        metro_network.edit(s,dict(action="line",stops=stops,count=2))
    for line in s["lines"]:
        line["color"]=(line["id"]-1)%9+1
    db=lan.connect(dbfile)
    db.execute("INSERT INTO metro_cities VALUES(?,?,?,?,?,?,?,?)",
               ("benchmark",1,1,json.dumps(s),time.time(),"",0,0))
    db.commit()
    db.close()
    return token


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
        tap("load:1")
        tap("mini")
        routes=page.locator(".mc-mini path[stroke]")
        expect(routes).to_have_count(12)
        assert len(set(routes.evaluate_all("paths=>paths.map(p=>p.getAttribute('stroke'))")))==12
        snap("colours")
        # Count columns with exact route ink on both sides of the horizontal centreline.
        red=page.locator(".mc-world canvas").first.evaluate("""canvas=>{
          const w=canvas.width,h=canvas.height,k=Math.min(w/1000,h/660);
          const y=Math.round(h/2-150*k);
          const {data}=canvas.getContext("2d").getImageData(0,y-12,w,25);
          let pairs=0;
          for(let x=Math.floor(w/2-260*k);x<w/2-50*k;x++){
            let above=false,below=false;
            for(let j=0;j<25;j++){
              const i=(j*w+x)*4;
              if(data[i]===233&&data[i+1]===82&&data[i+2]===57){
                if(j<11)above=true;
                if(j>13)below=true;
              }
            }
            if(above&&below)pairs++;
          }
          return pairs;
        }""")
        assert red>30,red
        tap("tools")
        tap("edit:1")
        expect(page.locator('[data-field="color"] option')).to_have_count(40)
        expect(page.locator('[data-field="color"] option:disabled')).to_have_count(11)
        snap("picker")
        tap("cancel")
        tap("menu")
        tap("business")
        tap("town:0")
        tap("ledger")
        expect(page.locator(".mc-growth")).to_contain_text("下一区域 · 天河公园")
        snap("forecast")
        assert not errors,errors
        print(args.channel,"OK legacy colours, matching rails, picker, district forecast",red)
    finally:
        context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--output", type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0), Handler) as server:
        server.database=Path(folder)/"geography.sqlite3"
        token=legacy_map(server.database)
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
