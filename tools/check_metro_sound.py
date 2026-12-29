"""Exercise sound on an isolated real account and render cues with Web Audio."""
import argparse
import base64
from contextlib import closing
import json
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
import tempfile
import threading
import wave

from check_metro import Handler, seed, lan, sync_playwright, expect
import metro_city
import metro_network


# Observe actual playback without replacing the browser's decoder or scheduler.
OBSERVE = """()=>{
  window.guides=[];window.calls=[];window.passengers=[];
  if(!window.AudioBufferSourceNode)return;
  const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args){
    const result=start.apply(this,args);
    if(this.context instanceof AudioContext && (this.buffer?.duration>100 || Math.abs(this.buffer?.duration-36.3)<.08)){
      const item={bank:this.buffer.duration,offset:args[1],length:args[2],start:this.context.currentTime};
      this.addEventListener("ended",()=>item.elapsed=this.context.currentTime-item.start);
      passengers.push(item);
    }
    if(args.length===3&&args[2]===this.buffer?.duration&&this.context instanceof AudioContext)calls.push(this);
    if(this.buffer?.duration>50&&this.buffer.duration<100){
      guides.push({offset:args[1],duration:args[2]});
      window.lastGuide=this;
    }
    return result;
  };
}"""

RENDER = """async exportSample=>{
  const {instruments}=await import('/metro/score.js?v=20261226-passengers1');
  const {lessons}=await import('/metro/audio.js?v=20261229-school1');
  const sr=24000;
  const ctx=new OfflineAudioContext(1,18*sr,sr);
  const band=instruments(ctx,{music:ctx.destination,ambience:ctx.destination,effects:ctx.destination});
  const {lines}=await import('/metro/passengers.js?v=20261229-school1');
  const reactions=await ctx.decodeAudioData(await (await fetch('/metro/journeys-zh.mp3?v=20261226-journeys1')).arrayBuffer());
  const clipsPCM=reactions.getChannelData(0);
  let count=0,last=0;
  for(const [text,actor,start,duration] of Object.values(lines).flat().sort((a,b)=>a[2]-b[2])){
    const a=start*24,b=a+duration*24;
    if(a<last||b>clipsPCM.length||peak(clipsPCM.subarray(a,b))<.1||
       peak(clipsPCM.subarray(a,a+480))>.01||peak(clipsPCM.subarray(b-480,b))>.01)
      throw Error("Missing or clipped voice: "+text);
    last=b;count++;
  }
  if(count!==36)throw Error("Incomplete passenger bank");
  const {roleLines}=await import('/metro/passengers.js?v=20261229-school1');
  const roles=await ctx.decodeAudioData(await (await fetch('/metro/roles-zh.mp3?v=20261228-roles1')).arrayBuffer());
  const rolePCM=roles.getChannelData(0);
  let end=0;
  for(const [text,,start,duration] of Object.values(roleLines).flat().sort((a,b)=>a[2]-b[2])){
    const a=start*24,b=a+duration*24;
    if(a!==end||b>rolePCM.length||peak(rolePCM.subarray(a,b))<.1||
       peak(rolePCM.subarray(a,a+480))>.01||peak(rolePCM.subarray(b-480,b))>.01)
      throw Error("Missing or clipped role: "+text);
    end=b;
  }
  if(Math.abs(roles.duration-end/sr)>.08)throw Error("Unindexed speech");
  const {schoolLines}=await import('/metro/students.js?v=20261229-school1');
  const school=await ctx.decodeAudioData(await (await fetch('/metro/school-zh.mp3?v=20261229-school1')).arrayBuffer());
  let edge=0;
  const schoolPcm=school.getChannelData(0);
  for(const [text,,start,duration] of Object.values(schoolLines).flat().sort((a,b)=>a[2]-b[2])){
    const a=start*24,b=a+duration*24;
    if(a!==edge||b>schoolPcm.length||peak(schoolPcm.subarray(a,b))<.1||
        peak(schoolPcm.subarray(a,a+480))>.01||peak(schoolPcm.subarray(b-480,b))>.01)
      throw Error("Missing school speech: "+text);
    edge=b;
  }
  if(Math.abs(school.duration-edge/sr)>.08)throw Error("Unindexed school speech");
  // The station bed must not start any speech recording.
  const create=ctx.createBufferSource.bind(ctx),uses=[];
  ctx.createBufferSource=()=>{
    const source=create(),start=source.start.bind(source);
    source.start=(...args)=>{
      if(!source.loop)uses.push(args);
      start(...args);
    };
    return source;
  };
  for(let i=0;i<16;i++)band.music(i,i*.32,.32);
  for(let i=0;i<3;i++)band.station(3+i*1.52,(i+1)/3,true);
  if(uses.length)throw Error("spoken reaction leaked into station ambience");
  for(const [i,id] of ['depart','arrive','unhappy','cheer','build'].entries())band.effect(id,8+i*2+(i>2 ? .4 : 0));
  const clip=await ctx.decodeAudioData(await (await fetch('/metro/guide-zh.mp3?v=20261218-sound1')).arrayBuffer());
  const pcm=clip.getChannelData(0);
  function peak(samples){
    let p=0;
    for(const n of samples)p=Math.max(p,Math.abs(n));
    return p;
  }
  const voices=lessons.map(([a,d])=>peak(pcm.subarray(Math.floor(a*sr),Math.floor((a+d)*sr))));
  const {stationAudio,reminders}=await import('/metro/announcements.js?v=20261219-places1');
  const build=stationAudio(ctx);
  const clips=await Promise.all([
    {name:"星湖中心",arrived:false,transfers:[2]},
    {name:"珠江新城",arrived:true,transfers:[3,5]},
    ...reminders,{closure:true},{name:"新站23",transfers:[12]},{name:"青松医院",transfers:[]}
  ].map(build));
  const calls=clips.map(clip=>peak(clip.getChannelData(0)));
  const out=(await ctx.startRendering()).getChannelData(0);
  const effects=[0,5.5,8,10,12,14.4,16.4].map(t=>peak(out.subarray(t*sr,(t+1.65)*sr)));
  function encode(out){
    let bytes='';
    if(!exportSample)return "";
    const data=new Uint8Array(Int16Array.from(out,n=>Math.round(n*32767)).buffer);
    for(let i=0;i<data.length;i+=4096)bytes+=String.fromCharCode(...data.subarray(i,i+4096));
    return btoa(bytes);
  }
  const demo=Float32Array.from(clips.slice(0,3).flatMap(c=>[...c.getChannelData(0),...new Array(sr/2).fill(0)]));
  return {voices,effects,calls,peak:peak(out),pcm:encode(out),demo:encode(demo)};
}"""


# Keep the browser's real decoder and sources. Advance only the game's audio clock.
DISPATCH = """async ()=>{
  const {soundscape}=await import('/metro/audio.js?v=20261229-school1');
  const Real=window.AudioContext,interval=window.setInterval;
  const prefs={level:80,voice:true,broadcast:true,reminders:true};
  const s={places:[{name:'青松家园'},{name:'星湖中心',hub:true},{name:'珠江新城'}],
    lines:[{id:1,stops:[0,1]},{id:2,stops:[1,2]}],info:{queue:0},
    trains:[{line:1,number:1,at:0,to:1,direction:1},{line:2,number:1,at:1,to:2,direction:1}]};
  const sound=soundscape({volume:()=>100},prefs,()=>{});
  let tick,now=0;
  const advance=seconds=>{for(let i=0;i<seconds*4;i++){now+=.25;tick();}};
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  try{
    window.AudioContext=class extends Real{
      get currentTime(){return now;}
      createBufferSource(){
        // The synthetic service clock must not schedule playback minutes into the future.
        const src=super.createBufferSource(),start=src.start.bind(src);
        src.start=(_,offset,duration)=>start(0,offset,duration);
        return src;
      }
    };
    window.setInterval=(fn,ms)=>{if(ms===90)tick=fn;else return interval(fn,ms);};
    calls.length=0;
    sound.unlock();
    await Promise.all([sound.follow(s,"1-1",true),sound.follow(s,"2-1",true)]);
    check(calls.length===1 && calls[0].buffer.duration<2,"stale voice after rapid selection");
    const first=calls[0];
    const stopped=new Promise(resolve=>first.addEventListener("ended",resolve));
    await sound.follow(s,"1-1",true);
    await Promise.race([stopped,new Promise((_,fail)=>setTimeout(()=>fail(Error("old source playing")),800))]);
    check(calls.length===2 && calls[1].buffer.duration>3,"missing transfer speech");
    sound.unfollow();
    sound.run(s,8);
    await calls[0].context.resume();
    advance(54);
    await new Promise(resolve=>setTimeout(resolve,20));
    check(calls.length===2,"early reminder");
    advance(2);
    await new Promise(resolve=>setTimeout(resolve,50));
    check(calls.length===3,"missing reminder");
    const tip=calls[2],began=performance.now();
    const complete=new Promise(resolve=>tip.addEventListener("ended",resolve));
    sound.run(s,0);
    await sound.follow(s,"1-1",true);
    await sound.follow(s,"2-1",true);
    await complete;
    check(performance.now()-began>tip.buffer.duration*1000-250,"safety sentence cut short");
    await new Promise(resolve=>setTimeout(resolve,60));
    check(calls.length===4 && calls[3].buffer.duration<2,"only the latest train should follow a reminder");
    sound.unfollow();
    advance(200);
    sound.run(s,1);
    advance(95);
    await new Promise(resolve=>setTimeout(resolve,20));
    check(calls.length===4,"pause counted as service");
    advance(6);
    await new Promise(resolve=>setTimeout(resolve,50));
    check(calls.length===5 && calls[2].buffer.duration!==calls[4].buffer.duration,"reminders did not rotate");
  }finally{
    sound.dispose();window.AudioContext=Real;window.setInterval=interval;
  }
}"""


def check(browser, base, token, args):
    context = browser.new_context(viewport=dict(width=390, height=844), has_touch=True)
    context.add_cookies([dict(url=base, name=lan.COOKIE+"_student", value=token)])
    page = context.new_page()
    page.set_default_timeout(16000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("("+OBSERVE+")()")

    def tap(name):
        page.locator(f'[data-m="{name}"]:visible').first.tap()

    try:
        page.goto(base+"/#metro",wait_until="domcontentloaded",timeout=45000)
        tap("tutorial")
        if not page.evaluate("!!(window.AudioContext||window.webkitAudioContext)"):
            expect(page.locator(".mc-task")).to_contain_text("青松家园")
            tap("listen")
            tap("more")
            tap("mixer")
            tap("toggle:voice")
            tap("dismiss")
            expect(page.locator('[data-m="listen"]')).to_have_count(0)
            expect(page.locator(".mc-world canvas")).to_be_visible()
            assert not errors, errors
            print(args.channel, "Web Audio unavailable, text and controls OK, audio playback untested")
            return
        page.wait_for_function("guides.length===1 && lastGuide.context.state==='running'")
        assert page.evaluate("guides[0].offset") == 0
        tap("listen")
        page.wait_for_function("guides.length===2")
        tap("more")
        tap("mixer")
        dialog=page.locator(".mc-dialog[open]")
        assert dialog.evaluate("el=>el.scrollWidth<=el.clientWidth")
        if args.output:
            args.output.mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(args.output/"mixer.png"))
        for key in ("music","ambience","depart","unhappy","cheer","arrive","voice"):
            tap("sample:"+key)
            if key in ("unhappy","cheer"):
                index=0 if key=="unhappy" else 1
                page.wait_for_function("i=>passengers[i]?.elapsed>0",arg=index)
                clip=page.evaluate("i=>passengers[i]",index)
                assert clip["length"]>1 and clip["elapsed"]>=clip["length"]-.08,clip
                print("Whole",key,clip)
        page.wait_for_function("guides.length===3")
        captions=page.locator("[data-passenger]")
        scene=page.locator("[data-scene]")
        for key in ("wait","platform","crowded","transfer","onTime","arrival","space"):
            scene.select_option(key)
            title=scene.locator("option:checked").inner_text()
            heard=set()
            for _ in range(4):
                tap("sample:scene")
                text=captions.inner_text()
                assert title in text and ("男声" in text or "女声" in text),text
                if "彩蛋" in text and args.output:
                    page.screenshot(path=str(args.output/(key+"-egg.png")))
                heard.add(text.split()[-1])
            assert len(heard)==4,heard
        assert page.evaluate("passengers.length") == 30
        roles=page.locator("[data-role-scene]")
        expect(roles.locator("option")).to_have_count(36)
        for key in ("rush","class","tour","game","flight","clinic","market"):
            roles.select_option(key)
            tap("sample:identity")
            expect(captions).to_contain_text(roles.locator("option:checked").inner_text())
        page.wait_for_function("passengers.length===37")
        for key in ("primaryBack","secondaryNight"):
            roles.select_option(key)
            tap("sample:identity")
            expect(captions).to_contain_text("文字气泡")
            assert page.evaluate("passengers.length")==37
        roles.select_option("uniNight")
        tap("sample:identity")
        page.wait_for_function("passengers.length===38")
        expect(captions).to_contain_text("大学生")
        expect(page.locator(".mc-speech")).to_be_hidden()
        assert dialog.evaluate("el=>el.scrollWidth<=el.clientWidth")
        tap("sample:broadcast")
        page.wait_for_function("calls.length===1")
        page.evaluate("()=>calls[0].addEventListener('ended',()=>window.ended=true)")
        tap("sample:reminders")
        page.wait_for_function("calls.length===2 && window.ended",timeout=1500)
        for key in ("effects","voice","ambience","music","broadcast","reminders"):
            tap("toggle:"+key)
        expect(dialog.locator("button[disabled]")).to_have_count(11)
        expect(roles).to_be_disabled()
        tap("dismiss")
        expect(page.locator('[data-m="listen"]')).to_have_count(0)
        tap("menu")
        page.reload()
        tap("tutorial")
        expect(page.locator(".mc-task")).to_be_visible()
        expect(page.locator('[data-m="listen"]')).to_have_count(0)
        assert page.evaluate("guides.length") == 0
        tap("more")
        tap("mixer")
        for key in ("effects","voice","ambience","music","broadcast","reminders"):
            tap("toggle:"+key)
        tap("dismiss")
        tap("listen")
        page.wait_for_function("guides.length===1")
        tap("more")
        tap("mixer")
        page.evaluate(DISPATCH)
        result=page.evaluate(RENDER,bool(args.output))
        pcm=result.pop("pcm")
        demo=result.pop("demo")
        assert min(result["calls"])>.05 and len(result["calls"])==10, result
        if args.output:
            with wave.open(str(args.output/"announcements.wav"),"wb") as w:
                w.setparams((1,2,24000,0,"NONE","NONE"))
                w.writeframes(base64.b64decode(demo))
            with wave.open(str(args.output/"metro.wav"),"wb") as w:
                w.setparams((1,2,24000,0,"NONE","NONE"))
                w.writeframes(base64.b64decode(pcm))
        assert len(result["voices"])==11 and min(result["voices"])>.05, result
        assert min(result["effects"])>.01 and result["peak"]<1, result
        assert not errors, errors
        print(args.channel, "11 lessons, 10 announcements, 11 cue samples, switch persistence and replay OK",result["effects"])
    finally:
        context.close()


def check_service(browser,base,token,database,output):
    # Run the actual clock on isolated saves, without using mixer previews.
    cases=("crowded","wait","transfer","space","platform","onTime")
    expected={}
    with closing(lan.connect(database)) as db, db:
        for slot,scene in enumerate(cases,1):
            s=metro_city.new_city(dict(mode="city",city="广州"),42)
            s.update(t=41,rate=0,run="voice-"+scene)
            for stops in ([[0,1],[1,3]] if scene=="transfer" else [[0,1]]):
                metro_network.edit(s,dict(action="line",stops=stops))
            groups={"crowded":[0,1,8,40,40,0,0,0,41],"wait":[2,3,3,0,0,0,0,0,1],
                    "transfer":[1,3,2,28,38,1,0,1,41],"space":[0,1,1,40,40,0,0,0,41],
                    "platform":[2,3,s["places"][2]["cap"],38,38,0,0,0,41]}
            s["wait"]=[groups["space" if scene=="onTime" else scene]]
            s["generated"]=s["wait"][0][2]
            if scene=="onTime":
                routes=metro_network.Routes(s)
                metro_network.move(s,routes)
                while s["lines"][0]["trains"][0]["left"]>1:
                    s["t"]+=1
                    metro_network.move(s,routes)
            if scene=="platform":
                s["places"][2]["jam"]=3
            source={"wait":2,"platform":2,"transfer":1,"onTime":1}.get(scene)
            expected[scene]=s["places"][source]["name"] if source is not None else "1 号线 1 号车"
            db.execute("INSERT OR REPLACE INTO metro_cities VALUES('benchmark',?,1,?,?,'',0,0)",
                       (slot,json.dumps(s),time.time()))
    context=browser.new_context(viewport=dict(width=1050,height=720))
    context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
    try:
        page=context.new_page()
        page.set_default_timeout(15000)
        page.add_init_script("("+OBSERVE+")()")
        for slot,scene in enumerate(cases,1):
            phone=scene in ("wait","space")
            page.set_viewport_size(dict(width=390,height=844) if phone else dict(width=1050,height=720))
            page.goto(base+"/#metro",wait_until="domcontentloaded",timeout=45000)
            page.locator('[data-m="archive"]').click()
            page.locator(f'dialog [data-m="load:{slot}"]').click()
            if scene in ("transfer","space"):
                page.locator('[data-m="scene"]').first.click()
                expect(page.locator(".mc-scene canvas")).to_be_visible()
            # At 1x the launch animation can hold the train in its berth
            # until after the clip ends. Exercise tracking out on the line.
            speed=4 if scene=="crowded" else 1
            page.locator(f'[data-m="speed:{speed}"]').click()
            page.wait_for_function("passengers.length>0",timeout=8500)
            actual,text=page.evaluate("""async()=>{
              const {lines}=await import('/metro/passengers.js?v=20261229-school1');
              const match=row=>row[2]/1000===passengers[0].offset;
              const scene=Object.keys(lines).find(k=>lines[k].some(match));
              return [scene,lines[scene].find(match)[0]];
            }""")
            assert actual==scene,(scene,actual)
            bubble=page.locator(".mc-speech")
            expect(bubble).to_be_visible(timeout=1800)
            expect(bubble.locator("span")).to_contain_text(expected[scene])
            expect(bubble.locator("strong")).to_have_text(text)
            assert bubble.evaluate("""node=>{
              const b=node.getBoundingClientRect(),map=node.parentElement.getBoundingClientRect();
              return b.left>=map.left && b.right<=map.right && b.top>=map.top && b.bottom<=map.bottom &&
                getComputedStyle(node).pointerEvents==='none';
            }""")
            if output:
                page.screenshot(path=str(output/f"bubble-{scene}.png"))
            if scene in ("wait","crowded"):
                before=bubble.bounding_box()
                if scene=="wait":
                    page.locator('[data-m="in"]').click()
                page.wait_for_function("""([x,y])=>{
                  const b=document.querySelector('.mc-speech').getBoundingClientRect();
                  return b.width>0 && Math.hypot(b.x-x,b.y-y)>3;
                }""",arg=[before["x"],before["y"]],timeout=2200)
            expect(bubble).to_be_hidden(timeout=5000)
            assert page.evaluate("passengers[0].elapsed>0")
            print("Live service",scene,"and bubble OK")
            page.goto("about:blank")
    finally:
        context.close()



def check_identity(browser,base,token,database,output):
    cases=[("rush","上班族","commuter",1,8),("class","大学生","student",2,7),
           ("tour","游客","visitor",9,33),("game","球迷","fan",8,44),
           ("flight","商务旅客","business",10,22),("clinic","长者","elder",6,25),
           ("market","居民","local",3,32),("campus","大学生","student",2,2),
           ("office","上班族","commuter",1,6),("park","长者","elder",4,22),
           ("clinicEnd","长者","elder",6,22),("matchEnd","球迷","fan",0,44),
           ("home","居民","local",0,63),("takeSeat","长者","elder",0,22),
           ("ease","长者","elder",6,22)]
    for prefix,label,start,end in [("primary","小学生",7,56),("secondary","中学生",6,65)]:
        for key,t in (("Morning",1),("Wait",start),("Ride",2),("Door",1),
                      ("Back",end),("Return",end),("Home",end)):
            cases.append((prefix+key,label,"student",0 if t==end else 2,t))
    cases.extend([("secondaryNight","中学生","student",0,86),("uniMorning","大学生","student",2,3),
                  ("uniWait","大学生","student",2,10),("uniRide","大学生","student",2,4),
                  ("uniDoor","大学生","student",2,6),("uniBack","大学生","student",0,62),
                  ("uniNight","大学生","student",0,86)])
    with closing(lan.connect(database)) as db, db:
        for slot,(scene,label,role,b,t) in enumerate(cases):
            s=metro_city.new_city(dict(mode="sandbox",terrain="plain",size=12),15)
            s.update(t=t,generated=1,rate=0,run="role-"+scene)
            if role=="student":
                s["places"][2]["name"]="南湾"+label[:-1]
            riding=scene.endswith(("Ride","Return")) or scene in ("office","home","takeSeat","park","matchEnd")
            arriving=scene.endswith(("Door","Home")) or scene in ("campus","clinicEnd")
            start=8 if scene=="matchEnd" else 3 if scene=="home" else 6 if scene=="takeSeat" else 1 if scene=="ease" else 0
            if role=="student" and b==0:
                start=2
            if role=="fan":
                s["event"]=dict(name="体育赛事",line=1,stop=8,until=t+(8 if riding else 22),kind=None)
            if scene=="ease":
                metro_network.edit(s,dict(action="line",stops=[0,1]))
            if riding or arriving or scene=="ease":
                metro_network.edit(s,dict(action="line",stops=[start,b]))
            born=max(0,t-7)
            if scene.endswith("Morning") or role=="student" and b==0 or scene=="matchEnd":
                born=t-1
            s["wait"]=[[start,b,1,born,t-3 if scene=="ease" else born,0,0,int(scene=="ease"),t,
                        dict(origin=0 if scene=="ease" else start,ride=0,number=1,role=role,patience=135)]]
            if arriving:
                routes=metro_network.Routes(s)
                metro_network.move(s,routes)
                while s["lines"][0]["trains"][0]["left"]>1:
                    s["t"]+=1
                    metro_network.move(s,routes)
            location="1 号线 1 号车" if riding else s["places"][b if arriving else start]["name"]
            db.execute("INSERT OR REPLACE INTO metro_cities VALUES('benchmark',?,1,?,?,'',0,0)",
                       (slot%6+1,json.dumps(s),time.time()))
            db.commit()
            context=browser.new_context(viewport=dict(width=390 if slot%2 else 1050,height=760))
            context.add_cookies([dict(url=base,name=lan.COOKIE+"_student",value=token)])
            try:
                page=context.new_page()
                page.set_default_timeout(12000)
                page.add_init_script("("+OBSERVE+")()")
                page.goto(base+"/#metro",wait_until="domcontentloaded",timeout=45000)
                page.locator('[data-m="archive"]').click()
                page.locator(f'dialog [data-m="load:{slot%6+1}"]').click()
                page.locator('[data-m="speed:1"]').click()
                bubble=page.locator(".mc-speech")
                expect(bubble).to_be_visible(timeout=8500)
                text=page.evaluate("""async key=>{
                  const {roleLines}=await import('/metro/passengers.js?v=20261229-school1');
                  const {schoolText,schoolLines}=await import('/metro/students.js?v=20261229-school1');
                  if(schoolText[key]){
                    if(passengers.length)throw Error("Unexpected adult voice");
                    const shown=document.querySelector(".mc-speech strong").textContent;
                    return schoolText[key].find(t=>t===shown);
                  }
                  const {bank,offset,length}=passengers[0];
                  if(Math.abs(bank-(schoolLines[key]?36.3:102.3))>.1)throw Error("wrong recording");
                  return (schoolLines[key]||roleLines[key]).find(r=>r[2]/1000===offset&&r[3]/1000===length)?.[0];
                }""",scene)
                assert text,scene
                expect(bubble.locator("span")).to_have_text(label+" · "+location)
                expect(bubble.locator("strong")).to_have_text(text)
                if output:
                    page.screenshot(path=str(output/f"role-{scene}.png"))
                if scene=="primaryWait":
                    expect(bubble).to_be_hidden(timeout=5200)
                print("Role, journey and caption OK",scene,flush=True)
            finally:
                context.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--channel",default="chrome")
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
        # Finish pending page-close requests before Windows removes the database.
        server.daemon_threads=False
        server.database=Path(folder)/"audio.sqlite3"
        token=seed(lan,server.database)
        name=f"127.0.0.1:{server.server_port}"
        server.hosts={name}
        threading.Thread(target=server.serve_forever,daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser=pw.webkit.launch() if args.channel=="webkit" else pw.chromium.launch(channel=args.channel)
                check(browser,"http://"+name,token,args)
                if args.channel!="webkit":
                    check_service(browser,"http://"+name,token,server.database,args.output)
                    check_identity(browser,"http://"+name,token,server.database,args.output)
                browser.close()
        finally:
            server.shutdown()
