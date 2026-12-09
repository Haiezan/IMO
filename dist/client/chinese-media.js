"use strict";
const chineseMedia = (() => {
  function dataURL(blob) {
    return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});
  }
  async function photo(file) {
    const image=await createImageBitmap(file);
    try {
      const f=Math.min(1,1400/Math.max(image.width,image.height)), c=document.createElement("canvas");
      c.width=Math.round(image.width*f);c.height=Math.round(image.height*f);
      c.getContext("2d").drawImage(image,0,0,c.width,c.height);
      return c.toDataURL("image/jpeg",0.78);
    } finally {image.close();}
  }
  async function wav(blob) {
    const bytes=await blob.arrayBuffer();
    if(bytes.byteLength>=44){
      const v=new DataView(bytes),tag=(off)=>String.fromCharCode(...new Uint8Array(bytes,off,4));
      if(tag(0)==="RIFF"&&tag(8)==="WAVE"&&tag(12)==="fmt "&&v.getUint16(20,true)===1&&
         v.getUint16(22,true)===1&&v.getUint32(24,true)===16000&&v.getUint16(34,true)===16&&tag(36)==="data"){
        const size=v.getUint32(40,true);
        if(size>=1600&&size<=1920000&&size+44<=bytes.byteLength)return dataURL(new Blob([bytes.slice(0,size+44)],{type:"audio/wav"}));
      }
    }
    const NativeAudio=window.AudioContext||window.webkitAudioContext,NativeOffline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    if(!NativeAudio||!NativeOffline)throw Error("此浏览器支持直接导入 16 kHz 单声道 WAV。其他录音可在支持音频转换的设备上打开。");
    const context=new NativeAudio();
    let a;
    try {a=await context.decodeAudioData(bytes);} finally {await context.close();}
    if(a.duration>60.1 || a.duration<0.05)throw Error("请选择 60 秒以内的录音。");
    const n=Math.min(960000,Math.round(a.duration*16000)), offline=new NativeOffline(1,n,16000);
    const src=offline.createBufferSource();src.buffer=a;src.connect(offline.destination);src.start();
    const pcm=(await offline.startRendering()).getChannelData(0), data=new ArrayBuffer(44+n*2), v=new DataView(data);
    function tag(offset,s){for(let j=0;j<s.length;j++)v.setUint8(offset+j,s.charCodeAt(j));}
    tag(0,"RIFF");v.setUint32(4,36+n*2,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);
    v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,n*2,true);
    for(let i=0;i<n;i++)v.setInt16(44+2*i,Math.round(Math.max(-1,Math.min(1,pcm[i]))*32767),true);
    return dataURL(new Blob([data],{type:"audio/wav"}));
  }
  function recorder(box,receive,notice) {
    let recorder,stream,timer,disposed=false;
    const btn=document.createElement("button"), file=document.createElement("input"),label=document.createElement("label");
    btn.type="button";chineseActions.set(btn,"开始录音");file.type="file";file.accept="audio/*";label.append("选取录音 ",file);
    const end=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());};
    btn.onclick=async()=>{
      try {
        if(recorder?.state==="recording"){recorder.stop();return;}
        if(!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)throw Error("当前浏览器可选取录音文件，直接录音需要本机或可信 HTTPS。");
        box.dispatchEvent(new Event("zh-before-record",{bubbles:true}));
        btn.disabled=true;
        stream=await navigator.mediaDevices.getUserMedia({audio:true});
        if(disposed){end();return;}
        recorder=new MediaRecorder(stream);const parts=[];
        recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
        recorder.onstop=async()=>{
          end();if(disposed)return;
          chineseActions.set(btn,"开始录音");btn.disabled=true;
          try {const data=await wav(new Blob(parts,{type:recorder.mimeType}));if(!disposed)receive(data);}
          catch(e){notice(e.message);}finally{btn.disabled=false;}
        };
        recorder.start();chineseActions.set(btn,"停止录音");timer=setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},58000);
      }catch(e){end();notice(e.message);}finally{btn.disabled=false;}
    };
    file.onchange=async()=>{try{if(file.files[0]){const v=await wav(file.files[0]);if(!disposed)receive(v);}}catch(e){notice(e.message);}};
    box.append(btn,label);
    return ()=>{disposed=true;if(recorder?.state==="recording")recorder.stop();end();};
  }
  let playing,controller,url,player;
  function stop(){
    controller?.abort();controller=null;
    if(playing){playing.onended=playing.onerror=null;playing.pause();playing=null;}
    if(url)URL.revokeObjectURL(url);url=null;window.speechSynthesis?.cancel();
  }
  function speak(text,rate=0.85,onend) {
    const parts=String(text).match(/[\s\S]{1,180}/gu)||[];
    if(!parts.length)return;
    let i=0;
    const next=err=>{
      if(err||i===parts.length){onend?.(err);return;}
      return speakPart(parts[i++],rate,next);
    };
    return parts.length===1?speakPart(parts[0],rate,onend):next();
  }
  async function speakPart(text,rate,onend) {
    stop();const ctl=controller=new AbortController();
    if(!player&&window.hostNarration?.silentClip&&navigator.userActivation?.isActive!==false){
      player=new Audio(window.hostNarration.silentClip);player.play().catch(()=>{});
    }
    try{
      await narration.loadVoices();
      if(ctl.signal.aborted)return;
      const selected=narration.chineseVoice();
      if(selected && !selected.viaHost){
        const u=new SpeechSynthesisUtterance(text);
        if(selected.voice.voiceURI!=="")u.voice=selected.voice;u.lang=selected.voice.lang;u.rate=rate;
        u.onend=()=>{if(!ctl.signal.aborted)onend?.();};
        u.onerror=()=>{if(!ctl.signal.aborted)onend?.(Error("所选音色暂时无法播放。"));};
        speechSynthesis.speak(u);return;
      }
      const r=await fetch("/api/chinese/narrate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text,voice:selected?.voice.name,rate:Math.max(0.72,rate)}),signal:ctl.signal});
      if(!r.ok)throw Error("主机暂时无法朗读。");
      const blob=await r.blob();if(ctl.signal.aborted)return;
      url=URL.createObjectURL(blob);playing=player||(player=new Audio());playing.src=url;playing.onended=()=>{if(!ctl.signal.aborted)onend?.();};
      playing.onerror=()=>{if(!ctl.signal.aborted)onend?.(Error("未能播放朗读音频。"));};await playing.play();
    }catch(err){if(ctl.signal.aborted)return;
      if(onend)onend(err);else throw err;
    }
  }
  return {photo,recorder,speak,stop};
})();
