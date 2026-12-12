/* A character card refers to the original artwork. Only preset lines may be spoken. */
"use strict";
(() => {
  const actions={jump:"跳跃",fly:"飞翔",dance:"跳舞",swim:"游泳"};
  const places={sky:"晴空",forest:"森林",sea:"海底",night:"星夜"};
  const traits={brave:"勇敢",gentle:"温柔",curious:"好奇"};
  const speeds={"0.75":"慢一点","1":"正常","1.5":"快一点"};
  const questions=[["你好呀！","Hello!"],["给我加加油！","Cheer me on!"],["我们去哪里？","Where shall we go?"]];
  const lines={
    brave:[["你好！一起出发吧！","Hi! Let's go!"],["勇敢试一试，你可以的！","Be brave. You can do it!"],["去山顶，看看云朵！","To the mountain top to see the clouds!"]],
    gentle:[["你好，送你一朵小花。","Hello! Here's a flower for you."],["不着急，一小步也很棒。","Take your time. Small steps count."],["去小河边，听听水声。","Let's listen to the river."]],
    curious:[["你好！你见过蓝色的星星吗？","Hello! Have you seen a blue star?"],["再试一种办法，会发生什么呢？","What if we try another way?"],["去森林里找找小脚印吧。","Let's look for footprints in the forest."]]
  };
  const paths={
    jump:"M6 24h20M16 20V5m-7 7 7-7 7 7M4 15v4m24-4v4",
    fly:"M4 23C6 8 16 12 27 4c1 8-3 13-10 15l5 1c-4 5-10 4-14 3M4 27l12-12",
    dance:"M11 22V8l15-3v14M11 13l15-3M11 22c0 5-8 6-8 2s8-5 8-2Zm15-3c0 5-8 6-8 2s8-5 8-2Z",
    swim:"M3 16q9-13 19 0-10 13-19 0ZM22 16l7-6v12ZM10 15h.4M7 27q5-3 9 0t9 0"
  };
  const scenes={
    sky:'<rect width="84" height="38" fill="#95dcff"/><circle cx="60" cy="13" r="8" fill="#ffdd71"/><path d="M0 26q5-8 12-5c2-13 22-12 22 1q10-1 12 7H0zm48 12q2-10 14-8c3-10 18-10 22-5v13" fill="#fff"/>',
    forest:'<rect width="84" height="38" fill="#ace5cf"/><circle cx="31" cy="12" r="7" fill="#fff0b0"/><path fill="#42a678" d="M0 30 13 6l13 24 9-13 8 10 9-17 14 19 8-12 10 12v9H0Z"/><path fill="#18715f" d="M0 38 6 24l6 8 9-15 10 15 8-9 8 10 15-27 12 25 10-13v20Z"/>',
    sea:'<rect width="84" height="38" fill="#87e6ec"/><path fill="#2caecf" d="M0 13q11-8 21 0t21 0 21 0 21 0v25H0Z"/><path fill="#126c9c" d="M0 25q11-8 21 0t21 0 21 0 21 0v13H0Z"/><g fill="#ffe892"><path d="M36 22q8-9 17 0-9 9-17 0l-6-5v10Z"/><circle cx="57" cy="17" r="1.8"/><circle cx="61" cy="10" r="2.3"/></g>',
    night:'<rect width="84" height="38" fill="#313e77"/><path fill="#fff2a0" d="M58 4a11 11 0 1 0 12 15A12 12 0 0 1 58 4M19 9l2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM33 6l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/><path fill="#7479b3" d="M0 38q14-20 42-8 20-10 42-4v12Z"/>'
  };
  function button(key,label,cls="",extra=""){
    return '<button type="button" class="'+cls+'" data-life="'+key+'" '+extra+'>'+label+'</button>';
  }
  function choices(key,label,map) {
    const options=Object.entries(map);
    if(key==="speed")options.sort(([a],[b])=>Number(a)-Number(b));
    const items=options.map(([id,title])=>{
      let icon="";
      if(key==="action")icon='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
      if(key==="scene")icon='<svg viewBox="0 0 84 38" aria-hidden="true">'+scenes[id]+'</svg>';
      return button(key,icon+title,"",'data-value="'+id+'"');
    }).join("");
    return '<div class="ml-picks ml-'+key+'" role="group" aria-label="'+label+'">'+items+'</div>';
  }
  function select(key,label){
    return '<select data-life="'+key+'" aria-label="'+label+'"></select>';
  }

  window.mountMagicLife=function(container,{image,card,save,remove,back}){
    const motion=window.MagicMotion.create(image);
    const root=document.createElement("section");
    root.className="magic-life";
    root.setAttribute("aria-label","生命魔法");
    // Markup contains only built-in labels and illustrations. Card and device
    // values are assigned to input.value or textContent below.
    root.innerHTML='<div class="ml-row ml-top">'+button("back","返回")+
      '<div><h2>生命魔法</h2><small>纸片小剧场 · 不耗能量</small></div></div>'+
      '<div class="ml-grid"><div class="ml-panel ml-stage">'+
        '<canvas width="384" height="384" aria-label="纸片角色预览"></canvas>'+
        '<div class="ml-row ml-player">'+button("play","暂停","ml-primary")+button("replay","重播")+button("loop","循环","ml-switch")+'</div>'+
        choices("speed","播放速度",speeds)+
        '<div class="ml-row ml-files">'+button("gif","下载 GIF")+button("webp","下载 WebP")+
          button("mp4","下载 MP4","","hidden disabled")+'</div>'+
        '<small data-life="formats"></small><a data-life="file" hidden></a>'+
      '</div><div class="ml-controls">'+
        '<div class="ml-panel"><h3>选个动作</h3>'+choices("action","动作",actions)+
          '<h3>换个地方</h3>'+choices("scene","背景",places)+
          button("cutout","去掉纸面","ml-switch")+
          '<small>从边缘去掉相近的底色。画面缺了一块？关掉就能保留整张纸。</small></div>'+
        '<div class="ml-panel"><h3>我的角色卡</h3>'+
          '<label>角色昵称<input type="text" data-life="name" maxlength="16" placeholder="比如 小云朵" autocomplete="off" spellcheck="false"></label>'+
          '<small>起个昵称，最多 16 个字。别填真名、学校或联系方式。</small>'+
          choices("personality","角色性格",traits)+
          '<div class="ml-row">'+button("save","保存角色","ml-primary")+button("remove","删除角色","ml-danger")+'</div></div>'+
        '<div class="ml-panel"><h3>和角色说两句</h3><div class="ml-row">'+
          '<select data-life="language" aria-label="对白语言"><option value="zh">中文</option><option value="en">English</option></select>'+
          select("phrase","我想说")+'</div><p class="ml-line" data-life="line"></p>'+
          '<div class="ml-row">'+select("voice","本机声音")+button("speak","听一听")+'</div>'+
          '<small data-life="speech"></small></div>'+
      '</div></div><div class="ml-notice"><span role="status" data-life="tip"></span>'+button("cancel","取消制作")+
      '<div class="ml-row" data-life="confirm" hidden><span></span>'+button("stay","取消")+button("confirm-remove","确定删除","ml-danger")+
      button("discard","放弃修改并返回","ml-danger")+'</div></div>';
    container.replaceChildren(root);
    const find=k=>root.querySelector('[data-life="'+k+'"]'), canvas=root.querySelector("canvas");
    const input=find("name"), tip=find("tip"), file=find("file");
    const value=(map,key,fallback)=>Object.hasOwn(map,key)?key:fallback;
    const config={action:value(actions,card?.actionName,"jump"),scene:value(places,card?.scene,"sky"),
      speed:[.75,1,1.5].includes(card?.speed)?card.speed:1,loop:card?.loop??true,cutout:card?.cutout??true};
    let personality=value(traits,card?.personality,"curious"),revision=card?.revision||0;
    let dead=false,busy="",dirty=false,frame=0,phase=0,last=0,playing=false,job=null,link="";
    const available=()=>!dead && root.isConnected && !container.inert && !document.hidden;
    input.value=card?.name||"";
    const formats="这台设备用原画和动作模板制作无声动画。"+
      (motion.webp?"":"此浏览器暂不能制作动态 WebP。");
    find("formats").textContent=formats;
    if(motion.probeMP4)motion.probeMP4().then(ok=>{
      if(dead)return;
      find("mp4").hidden=!ok;
      find("mp4").disabled=!!busy||!ok;
      find("formats").textContent=formats+(ok?"MP4 只录制一轮。":"当前浏览器无法录制 MP4。");
    });
    function status(text="",error=false){
      tip.textContent=text;tip.classList.toggle("ml-danger",error);
    }
    function releaseFile(){
      if(link)URL.revokeObjectURL(link);
      link="";file.removeAttribute("href");file.hidden=true;
    }
    function changed(){
      dirty=true;status("角色卡还有修改没保存。");releaseFile();
    }
    function refresh(){
      for(const b of root.querySelectorAll("[data-value]")){
        const k=b.dataset.life;
        b.setAttribute("aria-pressed",String(k==="personality"?personality:config[k])===b.dataset.value?"true":"false");
      }
      for(const k of ["loop","cutout"])find(k).setAttribute("aria-pressed",String(config[k]));
      find("remove").hidden=!revision;
      find("play").textContent=playing?"暂停":"播放";
      canvas.setAttribute("aria-label",places[config.scene]+" · "+actions[config.action]+"预览");
    }

    function draw(){motion.draw(canvas,config,phase);}
    function pause(){
      cancelAnimationFrame(frame);frame=last=0;playing=false;
      find("play").textContent="播放";
    }
    function tick(now){
      if(!playing||!available()){pause();return;}
      if(!last)last=now;
      if(now-last>=1000/30-1){
        phase+=(now-last)/motion.duration(config);last=now;
        if(phase>=1&&!config.loop){phase=1;pause();draw();return;}
        phase%=1;draw();
      }
      frame=requestAnimationFrame(tick);
    }
    function play(restart=false){
      if(!available())return;
      if(restart||phase===1){phase=0;last=0;draw();}
      if(!playing){playing=true;frame=requestAnimationFrame(tick);}
      find("play").textContent="暂停";
    }

    let synth=null,utterance=null;
    try{if(window.SpeechSynthesisUtterance)synth=window.speechSynthesis;}catch{}
    const language=find("language"), phrase=find("phrase"), voice=find("voice"), speak=find("speak");
    const english=()=>language.value==="en";
    const response=()=>lines[personality][phrase.selectedIndex][english()?1:0];
    function stopVoice(){
      if(!utterance)return;
      utterance.onend=utterance.onerror=null;utterance=null;
      synth.cancel();speak.textContent="听一听";
    }
    function updateLine(){
      stopVoice();
      find("line").textContent=response();
      find("line").lang=english()?"en":"zh-CN";
    }
    function installed(){
      try{return synth.getVoices().filter(v=>v.localService===true && v.lang.toLowerCase().split(/[-_]/)[0]===language.value);}
      catch{return [];}
    }
    function voices(){
      const list=installed(), previous=voice.value;
      voice.replaceChildren(...list.map(v=>new Option(v.name,v.voiceURI)));
      if(list.some(v=>v.voiceURI===previous))voice.value=previous;
      if(!list.length)voice.add(new Option("没有可用的本机声音",""));
      voice.disabled=speak.disabled=!!busy||!list.length;
      find("speech").textContent=list.length?"只读预设台词，使用本机声音。":"这台设备没有可用的本机语音。可以换种语言或看文字。";
    }
    function dialogue(){
      const selected=Math.max(0,phrase.selectedIndex);
      phrase.replaceChildren(...questions.map(pair=>new Option(pair[english()?1:0])));
      phrase.selectedIndex=selected;updateLine();voices();
    }
    function speakLine(){
      if(utterance){stopVoice();return;}
      const selected=installed().find(v=>v.voiceURI===voice.value);
      if(!selected){voices();return;}
      if(synth.speaking||synth.pending){status("等上一句读完再试吧。");return;}
      // Never pass a nickname, DOM text, or a remote/default voice to TTS.
      const u=new SpeechSynthesisUtterance(response());
      u.voice=selected;u.lang=selected.lang;
      if(u.voice?.localService!==true){status("本机声音暂时不可用。",true);return;}
      u.onend=u.onerror=event=>{
        if(utterance!==u)return;
        utterance=null;speak.textContent="听一听";
        if(event.type==="error")status("这句没读出来，换个本机声音试试。",true);
      };
      utterance=u;speak.textContent="停止朗读";
      try{synth.speak(u);}
      catch{utterance=null;speak.textContent="听一听";status("这个本机声音暂时无法播放。",true);}
    }
    function lock(action){
      if(action)stopVoice();
      busy=action;
      for(const el of root.querySelectorAll("button,input,select"))el.disabled=!!busy;
      find("cancel").disabled=false;find("cancel").hidden=action!=="export";
      find("webp").disabled=!!busy||!motion.webp;
      find("mp4").disabled=!!busy||!motion.mp4;
      find("confirm").hidden=true;voices();
    }
    function ask(deleting){
      status();const box=find("confirm");box.hidden=false;
      box.firstChild.textContent=deleting?"删除这张角色卡？原画会保留。":"角色卡还没保存，要返回吗？";
      find("confirm-remove").hidden=!deleting;find("discard").hidden=deleting;
      find("stay").focus();
    }
    async function download(format){
      if((format==="webp"&&!motion.webp)||(format==="mp4"&&!motion.mp4))return;
      const resume=playing;
      pause();releaseFile();job=new AbortController();
      lock("export");status(format==="mp4"?"正在录一轮无声 MP4，请保持页面打开…":"正在制作 "+format.toUpperCase()+" 动图…");
      try{
        const blob=await motion.export({...config},format,job.signal);
        if(job.signal.aborted||!available())return;
        if(!blob?.size)throw Error("未能制作动图，请重试。");
        link=URL.createObjectURL(blob);
        file.href=link;file.download="神笔马良-"+places[config.scene]+"-"+actions[config.action]+"."+format;
        file.textContent="再次保存 "+format.toUpperCase();file.hidden=false;
        status(format==="mp4"?"一轮无声视频录好了。":"动图做好了。");file.click();
      }finally{
        if(!dead&&job.signal.aborted)status("已取消制作。");
        job=null;
        if(resume&&available())play();
      }
    }
    async function run(k,b){
      if(k==="cancel"){job?.abort();return;}
      if(!available()||busy)return;
      find("confirm").hidden=true;
      const v=b.dataset.value;
      if(k==="back"||k==="discard"){
        if(k==="back"&&dirty)return ask(false);
        return back();
      }
      if(k==="remove")return ask(true);
      if(k==="play")return playing?pause():play();
      if(k==="replay")return play(true);
      if(k==="speak")return speakLine();
      if(k==="gif"||k==="webp"||k==="mp4")return download(k);
      if(k==="save"){
        const name=input.value.trim();
        if(!name||[...name].length>16||!/^[\p{Script=Han}A-Za-z]+(?:[ ·-][\p{Script=Han}A-Za-z]+)*$/u.test(name)){
          status("用 1 到 16 个汉字或英文字母起昵称吧。",true);input.focus();return;
        }
        lock("save");status("正在保存角色卡…");
        const {action,scene,speed,loop,cutout}=config;
        const result=await save({name,personality,actionName:action,scene,speed,loop,cutout,revision});
        if(dead)return;
        revision=result.revision;input.value=result.name;dirty=false;refresh();status("角色卡已保存。");return;
      }
      if(k==="confirm-remove"&&revision){
        lock("remove");status("正在删除角色卡…");await remove(revision);
        if(dead)return;
        revision=0;dirty=false;input.value="";refresh();status("已删除角色卡，原画还在。");return;
      }
      if(k==="personality"){personality=v;updateLine();}
      else if(k==="loop"||k==="cutout")config[k]=!config[k];
      else if(k==="speed")config.speed=Number(v);
      else if(k==="action"||k==="scene"){config[k]=v;phase=last=0;}
      else return;
      changed();refresh();draw();
    }
    root.onclick=async event=>{
      const b=event.target.closest("button[data-life]");
      if(!b||b.disabled)return;
      const k=b.dataset.life;
      try{await run(k,b);}
      catch(e){if(!dead&&e.name!=="AbortError")status(e.message||"这次没成功，请再试一次。",true);}
      finally{if(!dead&&busy&&k!=="cancel")lock("");}
    };
    input.oninput=changed;language.onchange=dialogue;phrase.onchange=updateLine;voice.onchange=stopVoice;
    function suspend(){
      if(!available()){pause();stopVoice();job?.abort();}
    }
    const observer=new MutationObserver(suspend);
    observer.observe(container,{attributes:true,attributeFilter:["inert"]});
    document.addEventListener("visibilitychange",suspend);
    synth?.addEventListener?.("voiceschanged",voices);
    refresh();dialogue();lock("");draw();
    if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches)play();
    function destroy(){
      if(dead)return;
      dead=true;observer.disconnect();document.removeEventListener("visibilitychange",suspend);
      synth?.removeEventListener?.("voiceschanged",voices);
      suspend();releaseFile();motion.destroy();canvas.width=0;root.remove();
    }
    destroy.canLeave=()=>{
      if(busy==="save"||busy==="remove"){status("请等角色卡操作完成。");return false;}
      if(job&&!confirm("制作还没完成，要取消这次制作吗？"))return false;
      return !dirty||confirm("角色卡还有修改没保存，确定放弃这些修改吗？");
    };
    return destroy;
  };
})();
