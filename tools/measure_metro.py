"""Measure actual simulation, routing and map rendering separately, without real accounts."""
import json
import statistics
import sys
import tempfile
import threading
import time
import tracemalloc
from pathlib import Path
from http.server import ThreadingHTTPServer

from check_metro import Handler, seed, lan, sync_playwright
import metro_city as city
import metro_network as net
import metro_sim as sim


def fixture(n, lines, fleet, riders):
    s=city.new_city(dict(mode="sandbox",terrain="plain",size=4,events=False),24)
    s.update(places=[],wait=[],generated=riders,rate=0)
    cols=round((n*1.5)**.5)
    rows=(n+cols-1)//cols
    for i in range(n):
        row,col=divmod(i,cols)
        x=cols-1-col if row%2 else col
        s["places"].append(dict(x=48+round(900*x/(cols-1)),y=64+round(510*row/(rows-1)),
                                cap=100,hub=False,built=True,jam=0,kind=i%11,name=str(i),born=0))
    for i in range(lines):
        group=list(range(n*i//lines,n*(i+1)//lines+1))
        ids=[a%n for a in group]
        net.edit(s,dict(action="line",stops=ids,count=fleet//lines,gap=2))
        s["places"][ids[0]]["hub"]=True
    for _ in range(15):
        sim.tick(s)
    assert len(sim.frame(s))==fleet
    for i in range(riders):
        a=i%n
        s["wait"].append([a,(a+1+i//n) % n if (1+i//n)%n else (a+1)%n,1,0,0,0,0,0,0,
                          dict(origin=a,number=i,ride=0,patience=125)])
    return s


def measure(page, spec):
    s=fixture(*spec)
    start=time.perf_counter()
    r=net.Routes(s)
    for g in s["wait"]:
        r.plan(g[0],g[1])
    routing=(time.perf_counter()-start)*1000
    steps=[]
    frames=[]
    r=None
    for _ in range(15):
        start=time.perf_counter()
        r=sim.tick(s,r)
        steps.append((time.perf_counter()-start)*1000)
        frames.append(sim.frame(s))
    sample=sim.view(s)
    tracemalloc.start()
    copy=fixture(*spec)
    sim.tick(copy)
    peak=tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    out=page.evaluate("""async ([s,frames])=>{
      const {createMap}=await import('/metro/map.js');
      const canvas=document.createElement('canvas');
      canvas.style.cssText='position:fixed;inset:0;width:1366px;height:820px;z-index:9999';
      document.body.append(canvas);
      const c=canvas.getContext('2d'),draw=c.drawImage.bind(c);
      let paints=0;
      c.drawImage=(...args)=>{paints++;draw(...args)};
      const ui={s,zoom:1,x:0,y:0,theme:1,layer:0,speed:4};
      const map=createMap(canvas,ui);
      map.animate(frames,4);
      await new Promise(r=>setTimeout(r,500));
      paints=0;
      const start=performance.now();
      for(let i=0;i<3;i++){
        map.animate(frames,4);
        await new Promise(r=>setTimeout(r,1100));
      }
      const fps=paints*1000/(performance.now()-start);
      map.stop();canvas.remove();
      return {fps:fps.toFixed(2),heap:performance.memory?.usedJSHeapSize};
    }""",[sample,frames])
    print(json.dumps(dict(spec=spec,route_ms=round(routing,2),mean_tick_ms=round(statistics.mean(steps),2),
                          max_tick_ms=round(max(steps),2),python_peak_bytes=peak,**out)),flush=True)


if __name__=="__main__":
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        server.database=Path(folder)/"load.sqlite3"
        token=seed(lan,server.database)
        name=f"127.0.0.1:{server.server_port}"
        server.hosts={name}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(channel="chrome",args=["--enable-precise-memory-info"])
                print(sys.version,browser.version,flush=True)
                page=browser.new_page(viewport=dict(width=1366,height=820))
                page.context.add_cookies([dict(url="http://"+name,name=lan.COOKIE+"_student",value=token)])
                page.goto("http://"+name+"/#metro")
                page.wait_for_selector(".mc-home")
                for spec in [(30,5,15,500),(100,15,60,5000),(300,40,200,20000)]:
                    measure(page,spec)
                browser.close()
        finally:
            server.shutdown()
