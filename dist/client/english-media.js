"use strict";
const englishMedia = (() => {
  const url = src => typeof src==="string" && /^\/api\/english\/media\/[\w-]+\/[\w.-]+\.(mp3|m4a|wav|ogg|webm|webp|png|jpe?g)$/i.test(src);
  function compare(expected,heard) {
    const words = s => s.toLowerCase().replaceAll("’","'").match(/[a-z0-9]+(?:'[a-z]+)*/g)||[];
    const a=words(expected), b=words(heard);
    if(!a.length||!b.length||a.length*b.length>250000) return "请听回放，对照原文。";
    // Preserve word order and multiplicity. Never infer pronunciation from recognition.
    const lcs=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
    for(let i=a.length-1;i>=0;i--) for(let j=b.length-1;j>=0;j--)
      lcs[i][j]=a[i]===b[j]?lcs[i+1][j+1]+1:Math.max(lcs[i+1][j],lcs[i][j+1]);
    const missing=[],extra=[];
    let i=0,j=0;
    while(i<a.length&&j<b.length) {
      if(a[i]===b[j]){ i++;j++; }
      else if(lcs[i+1][j]>=lcs[i][j+1]) missing.push(a[i++]);
      else extra.push(b[j++]);
    }
    missing.push(...a.slice(i));
    extra.push(...b.slice(j));
    return [missing.length?"没有听到 "+missing.join(" "):"",extra.length?"还听到 "+extra.join(" "):""].filter(Boolean).join("。") ||
      "识别出的单词和原文一致。";
  }

  function create(account, volume = () => 1) {
    const events=new AbortController(), cache=new Map(), synth=window.speechSynthesis;
    let current, capture, recording, permission, transfer, replay;
    let online=false, player;
    const voices=typeof narration==="undefined"?null:narration;
    voices?.loadEnglishVoices();
    function allowOnline(value) {
      if(online!==(value===true))stop();
      online=value===true;
      voices?.preferOnlineEnglish(online);
    }
    const footer=document.querySelector?.(".sound-preference");
    footer?.addEventListener("change",stop,{signal:events.signal});
    footer?.addEventListener("click",event=>{
      if(event.target.closest(".voice-settings button"))stop();
    },{capture:true,signal:events.signal});
    synth?.getVoices();
    function stop() {
      current?.abort();
      current=null;
      replay?.pause();
    }
    async function host(path,data,signal) {
      const query=new AbortController(), abort=()=>query.abort();
      const timer=setTimeout(abort,path==="speech"?15000:45000);
      signal.addEventListener("abort",abort);
      try {
        if(signal.aborted) throw Error("已停止");
        const res=await fetch("/api/english/"+path,{method:"POST",headers:{"Content-Type":"application/json"},
          signal:query.signal,body:JSON.stringify({owner:account,...data})});
        if(!res.ok) throw Error((await res.json()).error||"家庭语音服务暂时不可用。");
        if(path==="speech"&&data.action!=="check"){
          return {blob:await res.blob(),offline:res.headers?.get("X-Speech-Fallback")==="offline"};
        }
        return await res.json();
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort",abort);
      }
    }
    function speak(value,rate,signal) {
      return new Promise((resolve,reject)=>{
        const file=typeof value==="string";
        const sound=file?player||new Audio(value):value;
        sound.volume=Math.max(0,Math.min(1,volume()));
        if(file&&player)player.src=value;
        let done=false;
        function finish(error) {
          if(done) return;
          done=true;
          clearTimeout(timer);
          signal.removeEventListener("abort",end);
          if(file) {
            sound.pause();
            sound.onended=sound.onerror=sound.onplaying=null;
          }
          else if(error||signal.aborted) synth.cancel();
          error?reject(error):resolve(!signal.aborted);
        }
        const end=()=>finish(null), fail=()=>finish(Error("播放失败，请重试。"));
        const timer=setTimeout(fail,20000);
        signal.addEventListener("abort",end);
        sound.onerror=fail;
        if(file){
          sound.onplaying=()=>clearTimeout(timer);
          sound.playbackRate=rate;
          sound.onended=end;
          sound.play().catch(fail);
        } else {
          sound.onstart=()=>clearTimeout(timer);
          sound.rate=rate; sound.onend=end;
          synth.speak(sound);
        }
      });
    }
    function unlock() {
      // Unlock this player during the tap, before waiting for the speech server.
      if(!player&&window.hostNarration?.silentClip&&navigator.userActivation?.isActive!==false) {
        player=new Audio(window.hostNarration.silentClip);
        player.play().catch(()=>{});
      }
    }
    async function play(item,rate=0.9,label=()=>{},lang="en-US") {
      stop();
      voices?.stop("voice-preview");
      if(capture) throw Error("请先停止录音。");
      const job=current=new AbortController(), signal=job.signal;
      unlock();
      const zh=lang==="zh-CN", text=zh?item.zh:item.spoken||item.en;
      if(!text)throw Error(zh?"这题没有中文释义，请换一题。":"这题没有可朗读的英文。");
      if(!zh&&url(item.audio)) {
        label("教材音频");
        try { return await speak(item.audio,rate,signal); } catch {}
      }
      if(signal.aborted) return false;
      const loading=voices?.loadEnglishVoices();
      if(loading)await Promise.race([loading,new Promise(resolve=>setTimeout(resolve,1800))]);
      if(signal.aborted)return false;
      const selected=(!zh && item.speaker && voices?.dialogueVoice?.(item.speaker,item.cast,online)) || voices?.englishVoice(lang);
      const requestText=!zh && item.spoken && item.spoken!==item.en?{text:item.en,dialogue:true}:{text};
      const blocked=selected?.online&&!online;
      const locale=zh?/^(zh|cmn)\b/i:/^en\b/i;
      const device=synth?.getVoices().find(v=>v.localService===true && locale.test(v.lang.replace("_","-")));
      const attempts=selected&&!blocked?[selected]:[];
      if(device&&selected?.voice!==device)attempts.push({voice:device});
      attempts.push({host:true});
      let fallback=blocked?"当前仅允许离线朗读，暂用":"";
      for(const choice of attempts)try {
        const {voice}=choice;
        const source=(choice.host?"家庭主机":"设备")+(choice.online?"在线":"离线")+"合成";
        const description=(item.speaker?item.speaker+" · ":"")+fallback+source+(choice.label?" · "+choice.label:"");
        label(description);
        if(!choice.host) {
          if(choice.online){
            const rule=await host("speech",{action:"check",online:true,...requestText,lang},signal);
            if(!rule.allowed)throw Error();
          }
          if(signal.aborted)return false;
          const speech=new SpeechSynthesisUtterance(text);
          speech.lang=voice.lang;
          speech.voice=voice;
          return await speak(speech,rate,signal);
        }
        const request=zh?{text,lang}:requestText;
        if(voice)request.voice=voice.name;
        if(choice.online)request.online=true;
        const id=JSON.stringify(request);
        if(!cache.has(id)){
          if(choice.online)label("正在准备声音 · "+choice.label);
          const {blob,offline}=await host("speech",request,signal);
          if(signal.aborted) return false;
          if(offline){
            label("所选音色暂不可用，本次使用离线音色");
            const url=URL.createObjectURL(blob);
            try{return await speak(url,rate,signal);}
            finally{URL.revokeObjectURL(url);}
          }
          if(choice.online)label(description);
          if(cache.size>=24) {
            const key=cache.keys().next().value;
            URL.revokeObjectURL(cache.get(key));
            cache.delete(key);
          }
          cache.set(id,URL.createObjectURL(blob));
        }
        return await speak(cache.get(id),rate,signal);
      } catch {
        if(signal.aborted) return false;
        if(choice===selected)fallback="所选音色暂不可用，改用";
      }
      throw Error("暂时无法播放。可以重试、安装设备离线"+(zh?"中文":"英语")+"音色，或换一道题。");
    }
    function waitForNext(job,ms) {
      return new Promise(resolve=>{
        const finish=()=>{
          clearTimeout(timer);
          job.signal.removeEventListener("abort",finish);
          resolve();
        };
        const timer=setTimeout(finish,ms);
        job.signal.addEventListener("abort",finish,{once:true});
      });
    }
    async function playDictation(item,lang,rate=.94,label=()=>{},automatic=false) {
      const languages=lang==="both"?["en-US","zh-CN"]:[lang==="zh"?"zh-CN":"en-US"];
      const rounds=automatic?3:1;
      let job;
      for(let round=1;round<=rounds;round++) {
        const report=source=>label(automatic?"第 "+round+" / "+rounds+" 遍 · "+source:source);
        for(const locale of languages) {
          if(job) {
            await waitForNext(job,locale===languages[0]?1000:350);
            if(current!==job||job.signal.aborted)return false;
          }
          const pending=play(item,rate,report,locale);
          job=current;
          if(!await pending||current!==job||job.signal.aborted)return false;
        }
      }
      return true;
    }
    function release() {
      permission=null;
      transfer?.abort();
      if(capture) {
        clearTimeout(capture.timer);
        if(capture.recorder.state!=="inactive") capture.recorder.stop();
        capture.stream.getTracks().forEach(t=>t.stop());
        capture=null;
      }
      if(recording) URL.revokeObjectURL(recording.url);
      recording=null;
      replay?.pause();
      replay=null;
    }
    async function record(output,button,text) {
      if(capture){ if(capture.recorder.state==="recording") capture.recorder.stop(); return; }
      if(permission) return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)
        throw Error("录音需要安全连接和浏览器支持。也可以直接朗读，再自己评价。");
      stop();
      const token=permission={};
      let stream;
      try { stream=await navigator.mediaDevices.getUserMedia({audio:true}); }
      catch {
        if(token!==permission) return;
        permission=null;
        throw Error("没能打开麦克风。请检查权限，或直接朗读后自己评价。");
      }
      if(token!==permission) { stream.getTracks().forEach(t=>t.stop());return; }
      stop();
      release();
      try {
        const recorder=new MediaRecorder(stream), parts=[];
        const ctx=capture={recorder,stream};
        recorder.ondataavailable=e=>parts.push(e.data);
        recorder.onstop=()=>{
          if(ctx!==capture) return;
          release();
          button.textContent="重新录音";
          const blob=new Blob(parts,{type:recorder.mimeType});
          if(!blob.size){output.textContent="没录到声音，请重试。";return;}
          recording={blob,url:URL.createObjectURL(blob),text};
          output.innerHTML='<audio controls aria-label="录音回放"></audio><details><summary>核对漏读（可选）</summary>'+
            '<p>确认后会发送本次录音给家庭主机转写。只比较文字，识别可能有误，不能评估发音。</p>'+
            '<button type="button" class="outline">确认发送给家庭主机</button><p role="status"></p></details>';
          replay=output.querySelector("audio");
          replay.src=recording.url;
          replay.onplay=()=>current?.abort();
          output.querySelector("button").onclick=e=>hear(e.currentTarget,output.querySelector("[role=status]"));
        };
        recorder.start();
        ctx.timer=setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},29000);
        button.textContent="停止录音";
        output.textContent="正在录音，最多 29 秒。";
      } catch {
        stream.getTracks().forEach(t=>t.stop());
        release();
        throw Error("录音失败，请重试，或自己朗读。");
      }
    }
    async function hear(button,out) {
      const clip=recording;
      if(!clip||clip.blob.size>2100000){out.textContent="请先录一小段。";return;}
      const job=transfer=new AbortController();
      button.disabled=true;
      out.textContent="正在核对…";
      try {
        const audio=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result.split(",")[1]);
          reader.onerror=reject;
          reader.readAsDataURL(clip.blob);
        });
        const {heard}=await host("hear",{audio},job.signal);
        out.textContent=heard?"识别到 “"+heard+"”。"+compare(clip.text,heard):"没听清，请重试。";
      } catch { out.textContent="没能核对录音。你可以自己对照原文听一听。"; }
      finally { button.disabled=false; }
    }
    function reset(){stop();release();}
    function close() {
      reset();
      voices?.preferOnlineEnglish(false);
      if(player){player.pause();player.removeAttribute("src");player.load();player=null;}
      events.abort();
      cache.forEach(src=>URL.revokeObjectURL(src));
      cache.clear();
    }
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden) return;
      permission=null;
      stop();
      if(capture?.recorder.state==="recording") capture.recorder.stop();
    },{signal:events.signal});
    window.addEventListener("pagehide",reset,{signal:events.signal});
    return {unlock,play,playDictation,record,stop,reset,close,allowOnline};
  }
  return {url,compare,create};
})();
