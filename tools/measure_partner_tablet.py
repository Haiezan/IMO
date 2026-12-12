"""Replay two static starting positions with real WebGL. No accounts, network services or game tickets."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import argparse
import json
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "dist/client"
SCENE = """async ({quality,kind,ms})=>{
  localStorage.setItem("imo-isles-quality",quality);
  const [{createEngine},{mountAdventure},{mountArena}] = await Promise.all(
    ["engine","adventure","arena"].map(n=>import("/partner/"+n+".js")));
  const root=document.body;
  root.innerHTML='<canvas class="pi-canvas" style="width:100vw;height:100vh"></canvas><div class="pi-hud"></div><div class="pi-stick"><i></i></div>';
  const engine=createEngine(root,{});
  const empty=()=>{};
  const args={team:["fire","water"],profile:{roster:["fire","water"],flags:[],heroes:{},wins:0},mode:kind==="arena"?"boss":"explore",boss:"grass",seed:17,map:"forest",
    level:"easy",control:"manual",toast:empty,cue:empty,report:empty,finish:empty,event:empty};
  let renderer;
  engine.mount(ctx=>{
    renderer=ctx.renderer;
    const view=(kind==="arena"?mountArena:mountAdventure)(ctx);
    // Freeze gameplay to isolate geometry cost and visibility. Keep pose rendering and camera active.
    return {...view,step:empty};
  },args);
  await new Promise(r=>setTimeout(r,900));
  let frames=0,calls=0,tris=0;
  const render=renderer.render.bind(renderer);
  renderer.render=(...a)=>{
    render(...a);
    frames++;calls+=renderer.info.render.calls;tris+=renderer.info.render.triangles;
  };
  const t=performance.now();
  await new Promise(r=>setTimeout(r,ms));
  const elapsed=(performance.now()-t)/1000;
  const out={kind,quality,draws:Math.round(calls/frames),triangles:Math.round(tris/frames),
    fps:+(frames/elapsed).toFixed(1),pixels:renderer.domElement.width*renderer.domElement.height};
  engine.dispose();
  return out;
}"""


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--assets",type=Path,default=ROOT)
    parser.add_argument("--ms",type=int,default=3000)
    args=parser.parse_args()
    class Handler(SimpleHTTPRequestHandler):
        extensions_map={**SimpleHTTPRequestHandler.extensions_map,".js":"text/javascript"}
        def __init__(self,*a,**kw):
            super().__init__(*a,directory=str(args.assets),**kw)

        def do_GET(self):
            if self.path == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
            else:
                super().do_GET()

        def log_message(self,*args):
            pass

    with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server, sync_playwright() as p:
        thread=Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            with p.chromium.launch(channel="chrome") as browser:
                page=browser.new_page(viewport=dict(width=1024,height=768),has_touch=True,
                                      device_scale_factor=2,is_mobile=True)
                page.on("console",lambda e:print(e.text,flush=True) if e.type=="error" else None)
                page.goto(f"http://127.0.0.1:{server.server_port}/partner/")
                page.set_content('<meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0;overflow:hidden"></body>')
                for kind in ("explore","arena"):
                    for quality in ("medium","low"):
                        data=page.evaluate(SCENE,dict(quality=quality,kind=kind,ms=args.ms))
                        assert data["triangles"]>0 and data["draws"]>0
                        print(json.dumps(data),flush=True)
        finally:
            server.shutdown()
            thread.join()


if __name__=="__main__":
    main()
