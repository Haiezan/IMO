"use strict";

// This file is loaded by the authenticated LAN student page only.
window.hostNarration = (() => {
  let inventory = [], loading, loaded = false;
  const media = new Audio();
  // Start the same media element inside the original tap, before waiting for the host.
  const silentClip = "data:audio/wav;base64,UklGRkwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSgAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

  let primed = false, priming = false;
  function prime() {
    if (primed || priming) return;
    priming = true;
    media.src = silentClip;
    media.play().then(()=>{primed=true;}).catch(()=>{}).finally(()=>{priming=false;});
  }

  async function request(data, signal) {
    const response = await fetch("/api/narration", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data), signal
    });
    if (!response.ok) {
      const result = await response.json().catch(()=>null);
      throw Error(result?.error || "朗读服务暂时不可用，请稍后重听。");
    }
    return response;
  }
  function loadVoices(refresh) {
    if (loading || loaded) return loading;
    loading = request({action:"voices"}).then(r=>r.json()).then(data=>{
      inventory = data.voices;
      loaded = true;
      refresh();
    }).catch(()=>{}).finally(()=>{loading=null;});
    return loading;
  }

  // A question and its blanks normally fit in one WAV. Lesson blocks stay separate
  // so the existing step highlight and pause controls follow the audio.
  function batches(queue) {
    const groups = [];
    let last, characters = 0;
    for (const chunk of queue) {
      const length = chunk.text?.length || 0;
      if (!last || last.block !== chunk.block || last.chunks.length >= 60 || characters+length > 1600) {
        last = {block:chunk.block, chunks:[]};
        groups.push(last);
        characters = 0;
      }
      last.chunks.push(chunk);
      characters += length;
    }
    return groups;
  }

  function play(queue, {rate, voiceFor, before, done, error, preview, onFallback}) {
    const groups = batches(queue);
    const controller = new AbortController();
    let paused = false, objectURL = "", stopped = false;
    function release() {
      media.onended = media.onerror = null;
      media.pause();
      media.removeAttribute("src");
      media.load();
      if (objectURL) URL.revokeObjectURL(objectURL);
      objectURL = "";
    }
    function fail(message) { if (!stopped) error(message); }
    function startAudio() {
      media.play().catch(e=>{
        if (e.name === "AbortError" || stopped) return;
        if (e.name === "NotAllowedError") {
          primed = false;
          fail("浏览器拦截了声音，请再点一次「朗读题目」或「重听」。");
        } else fail("设备未能播放主机音频，请用系统浏览器打开后重听。");
      });
    }
    async function next(index) {
      if (stopped) return;
      if (index === groups.length) { done(); return; }
      const group = groups[index];
      try {
        const chunks = group.chunks.map(c=>c.pauseMs ? {pauseMs:c.pauseMs} :
          {lang:c.lang, text:c.text, voice:voiceFor(c.lang), rate:rate(c.lang)});
        const response = await request({action:"speak",chunks,...(preview?{preview:true}:{})},controller.signal);
        const audio = await response.blob();
        if (stopped) return;
        if (response.headers?.get("X-Speech-Fallback")==="offline") onFallback?.();
        if (before && !before(group)) { done(); return; }
        release();
        objectURL = URL.createObjectURL(audio);
        media.src = objectURL;
        media.onended = ()=>next(index+1);
        media.onerror = ()=>fail("设备未能播放主机音频，请用系统浏览器打开后重听。");
        if (!paused) startAudio();
      } catch (err) {
        fail(err instanceof TypeError ? "无法连接朗读服务，请检查网络后重听。" : err.message);
      }
    }
    prime();
    Promise.resolve().then(()=>next(0));
    return {
      pause(value) {
        paused = value;
        if (paused) media.pause();
        else if (objectURL) startAudio();
      },
      stop() {
        stopped = true;
        controller.abort();
        release();
      }
    };
  }
  return {voices:lang=>inventory.filter(v=>v.lang===lang),loadVoices,prime,play,silentClip};
})();
