"use strict";

const narration = (() => {
  const synth = window.speechSynthesis;
  const nativeSupported = () => typeof synth?.speak === "function" && typeof synth.cancel === "function" &&
    typeof window.SpeechSynthesisUtterance === "function";
  const host = window.hostNarration;
  const hostOnly = Boolean(host) && !nativeSupported();
  const supported = () => Boolean(host) || nativeSupported();
  const samples = {"zh-CN":"我们一起看看这道题。先找一找，题目告诉了我们什么？", "en-US":"Let's read together. What do you notice about this picture?"};
  const key = (lang, useHost=hostOnly, account=cacheKey) => account + (useHost ? ":host-voice:" : ":voice:") + lang;
  const providerKey = lang => key(lang,true) + ":provider";
  const englishLabels = new Map([["Jenny","Jenny（美式女声）"],["Guy","Guy（美式男声）"],["Sonia","Sonia（英式女声）"]]);
  // Older host inventories included the source in these display names and stored IDs.
  const homeName = value => value?.replace(/(慧慧|瑶瑶|晓晓)（家庭电脑）$/,"$1");
  function isXiaoxiao(voice) {
    if (!/^(?:zh|cmn)(?:[-_]Hans)?(?:[-_]CN)?$/i.test(voice.lang)) return false;
    const name = homeName(voice.name).replace(/^Microsoft\s+/i,"");
    return /^(?:晓晓|Xiaoxiao|(?:zh-CN-)?XiaoxiaoNeural)$/i.test(name) ||
      /^(?:晓晓|Xiaoxiao) Online \(Natural\) - Chinese \((?:Mainland|Mandarin, Simplified)\)$/i.test(name);
  }
  function hostChoice(voice) {
    if (voice.provider === "azure") return isXiaoxiao(voice) ? "azure" : "azure:" + voice.name;
    if (voice.provider === "home") return "home:" + homeName(voice.name);
    if (isXiaoxiao(voice)) return "edge";
    if (voice.provider === "edge") return "edge:" + voice.name;
    return "";
  }
  function usesHost(lang) {
    if (!host || hostOnly) return Boolean(host);
    const source = localStorage.getItem(providerKey(lang));
    return source ? source !== "device" : lang === "zh-CN" && !localStorage.getItem(key(lang,false));
  }
  function selectedHostVoice(lang) {
    if (!usesHost(lang)) return;
    const available = host.voices(lang);
    if (hostOnly) {
      const saved = homeName(localStorage.getItem(key(lang,true)));
      const explicit = saved && available.find(v=>homeName(v.name) === saved);
      if (explicit) return explicit;
    } else {
      const source = homeName(localStorage.getItem(providerKey(lang)));
      if (source) return available.find(v=>hostChoice(v) === source);
    }
    return lang === "zh-CN" ? available.find(isXiaoxiao) : undefined;
  }
  const id = voice => voice.voiceURI || voice.name;
  let active = null;
  let groupNumber = 0;

  function voices(lang) {
    if (hostOnly) return host.voices(lang);
    const english = lang === "en-US";
    const matches = english ? /^en(?:-|$)/i : /^(?:zh|cmn)(?:-|$)/i;
    const preferred = english ? /^en-us(?:-|$)/i : /^(?:cmn|zh-(?:cn|hans))(?:-|$)/i;
    function score(voice) {
      const locale = voice.lang.replace(/_/g,"-");
      const xiaoxiao = !english && isXiaoxiao(voice);
      return (xiaoxiao ? 32 : 0) + (preferred.test(locale) ? 8 : 0) +
        (/natural|neural|enhanced|premium|自然|神经|增强|優質|高品質/i.test(voice.name) ? 4 : 0) +
        (voice.default ? 1 : 0);
    }
    let inventory;
    try { inventory = synth?.getVoices?.() || []; } catch { inventory = []; }
    return Array.from(inventory).filter(v => matches.test(v.lang.replace(/_/g,"-")))
      .sort((a,b) => score(b) - score(a));
  }

  const portraits = ["xiaoxiao","huihui","yaoyao","zira","david","mark"];
  const chinesePortraits = ["xiaoyi","yunjian","yunxi","yunxia","yunyang","xiaobei","xiaoni","kangkang",
    "hiugaai","hiumaan","wanlung","hsiaochen","hsiaoyu",null,"yunjhe"];

  function portrait(name,lang) {
    const token = name.toLowerCase().replace("zh-cn-","").replace("neural","");
    const matches = n => token.split(/[^a-z]+/).includes(n);
    let index = portraits.findIndex(matches), columns = 3, rows = 2;
    if (index < 0) {
      index = chinesePortraits.findIndex(matches);
      if (index >= 0) { columns = rows = 4; }
      else {
        // Give other device-provided voices a stable thumbnail across page refreshes.
        const hash = Array.from(name).reduce((n,c)=>(31*n+c.charCodeAt(0))>>>0,0);
        index = (lang === "en-US" ? 3 : 0) + hash % 3;
      }
    }
    const image = document.createElement("span");
    image.className = "voice-portrait" + (columns===4 ? " voice-portrait-zh" : "");
    image.style.backgroundPosition = (100*(index%columns)/(columns-1))+"% "+(100*Math.floor(index/columns)/(rows-1))+"%";
    image.setAttribute("aria-hidden","true");
    return image;
  }

  function fill(group) {
    const lang = group.dataset.voiceLang;
    const available = voices(lang);
    const hostChoices = !hostOnly && host ? host.voices(lang).filter(hostChoice) : [];
    const hostStandards = (hostOnly ? available : hostChoices).filter(isXiaoxiao);
    const saved = localStorage.getItem(key(lang));
    let displayed = available;
    if (!hostOnly && hostStandards.length) {
      const preferred = available.find(v=>id(v) === saved && isXiaoxiao(v)) || available.find(isXiaoxiao);
      displayed = available.filter(v=>v === preferred || !isXiaoxiao(v));
    }
    const items = displayed.length ? [...displayed] : [{name:hostOnly ? "主机推荐" : "系统默认",voiceURI:""}];
    items.push(...hostChoices);
    const names = items.map(v=>{
      if (isXiaoxiao(v)) {
        if (v.provider === "azure") return "晓晓（微软 Azure）";
        if (!hostOnly && available.includes(v) && hostStandards.length) return "晓晓（设备）";
        if (hostStandards.length > 1 && hostChoice(v) === "edge") return "晓晓（微软在线）";
        return "晓晓";
      }
      if (v.provider === "home") return lang === "en-US" ? englishLabels.get(v.name) || v.name : homeName(v.name);
      if (/晓晓|Xiaoxiao/i.test(v.name)) return v.name.replace(/^Microsoft\s+/i,"");
      const nickname = homeName(v.name).replace(/^Microsoft\s+/i,"").replace(/\s+Online \(Natural\).*/i,"")
        .replace(/\s+-\s+.*/,"").replace(/^zh-CN-XiaoxiaoNeural$/i,"Xiaoxiao");
      if (lang === "en-US" && hostChoices.some(other=>other.name === nickname)) return nickname + "（设备）";
      return nickname;
    });
    const signature = JSON.stringify(items.map(v=>[id(v),v.name,v.provider]));
    if (group.dataset.inventory !== signature) {
      group.dataset.inventory = signature;
      group.replaceChildren();
      items.forEach((voice,i)=>{
        const label = document.createElement("label"), input = document.createElement("input");
        const card = document.createElement("span"), caption = document.createElement("span");
        input.type = "radio";
        input.name = group.id;
        if (hostChoices.includes(voice)) input.dataset.hostChoice = hostChoice(voice);
        input.value = available.length || input.dataset.hostChoice ? id(voice) : "";
        const labelText = voice.provider || isXiaoxiao(voice) ? names[i] : homeName(voice.name);
        input.setAttribute("aria-label",labelText);
        card.className = "voice-card";
        label.title = labelText;
        caption.textContent = names.indexOf(names[i])===names.lastIndexOf(names[i]) ? names[i] : homeName(voice.name);
        card.append(portrait(voice.name,lang),caption);
        label.append(input,card);
        group.append(label);
      });
    }
    const hostVoice = selectedHostVoice(lang);
    const selected = hostOnly && hostVoice ? id(hostVoice) :
      available.some(v => id(v) === saved) ? saved : available.length ? id(available[0]) : "";
    const useHost = !hostOnly && hostVoice && hostChoice(hostVoice);
    for (const input of group.querySelectorAll("input")) {
      input.checked = useHost ? input.dataset.hostChoice === useHost : !input.dataset.hostChoice && input.value === selected;
    }
  }
  function refresh() {
    document.querySelectorAll(".voice-grid[data-voice-lang]").forEach(fill);
  }
  if (nativeSupported()) {
    synth.addEventListener?.("voiceschanged", refresh);
  }

  function settings(languages, preview) {
    const details = document.createElement("details");
    details.className = "voice-settings";
    const summary = document.createElement("summary");
    summary.textContent = "音色";
    details.append(summary);
    if (!supported()) {
      const message = document.createElement("p");
      message.textContent = "当前浏览器未提供网页朗读功能。请用支持朗读的浏览器打开同一练习网址。";
      details.append(message);
      return details;
    }
    if (hostOnly) {
      const source = document.createElement("small");
      source.textContent = "由家庭主机朗读";
      details.append(source);
      host.loadVoices(refresh);
    }
    const status = document.createElement("small");
    status.setAttribute("role","status");
    const listen = preview || (chunks => {
      status.textContent = "";
      play("voice-preview",chunks,{rate:()=>1,error:message=>{
        status.textContent = message || "试听未能播放，请检查设备的文字转语音设置。";
      }});
    });
    for (const lang of languages) {
      const row = document.createElement("section"), heading = document.createElement("div");
      const group = document.createElement("div"), button = document.createElement("button");
      const name = lang === "en-US" ? "英文音色" : "中文音色";
      heading.className = "voice-language";
      group.className = "voice-grid";
      group.dataset.voiceLang = lang;
      group.id = "voice-group-" + (++groupNumber);
      group.setAttribute("role","radiogroup");
      group.setAttribute("aria-label",name);
      fill(group);
      group.onchange = event => {
        const input = event.target;
        if (input.dataset.hostChoice) localStorage.setItem(providerKey(lang),input.dataset.hostChoice);
        else {
          if (!hostOnly && host) localStorage.setItem(providerKey(lang),"device");
          if (input.value) localStorage.setItem(key(lang),input.value);
          else localStorage.removeItem(key(lang));
        }
        refresh();
      };
      button.type = "button";
      button.textContent = "试听";
      button.setAttribute("aria-label","试听" + name);
      button.onclick = () => listen([{lang,text:samples[lang]}]);
      heading.append(name,button);
      row.append(heading,group);
      details.append(row);
    }
    if (!preview) details.append(status);
    details.ontoggle = () => {
      if (details.open) {
        if (host) host.loadVoices(refresh);
        details.querySelectorAll(".voice-grid").forEach(fill);
      }
      else if (!preview) stop("voice-preview");
    };
    return details;
  }

  // Keep ordinary clauses together so the voice can intonate the whole sentence.
  // Only very long sentences need a second cut for device utterance limits.
  function phrases(text) {
    const pieces = [];
    for (let sentence of text.replace(/([。！？!?])|(\.)\s+/gu, "$1$2\n").split(/[\r\n]+/u)) {
      sentence = sentence.trim();
      while (sentence.length > 160) {
        const head = sentence.slice(0,160);
        const boundary = Math.max(head.lastIndexOf("，"),head.lastIndexOf("；"),head.lastIndexOf(","),head.lastIndexOf(" "));
        const end = boundary >= 0 ? boundary + 1 : head.length;
        pieces.push(sentence.slice(0,end).trim());
        sentence = sentence.slice(end).trim();
      }
      if (sentence) pieces.push(sentence);
    }
    return pieces;
  }

  function stop(owner) {
    if (!active || (owner && active.owner !== owner)) return;
    const previous = active;
    active = null;
    clearTimeout(previous.pauseTimer);
    if (previous.player) previous.player.stop();
    else if (nativeSupported()) {
      synth.cancel();
      if (synth.paused) synth.resume();
    }
    previous.done?.();
  }
  function play(owner, chunks, {rate, before, done, error}) {
    stop();
    if (!supported()) { done?.(); error(); return; }
    const state = {owner,done,voice:null};
    active = state;
    const queue = chunks.flatMap(chunk => chunk.pauseMs ? [chunk] :
      phrases(chunk.text).map(text => ({...chunk,text})));
    const account = cacheKey;
    const selectedVoices = new Map();
    function playOnHost(remaining, resume) {
      const player = host.play(remaining,{rate,before:group=>cacheKey===account && (!before || before(group)),
        voiceFor:lang=>selectedVoices.get(lang)?.name || localStorage.getItem(key(lang,true,account)) || "",
        done:()=>{
          if (active !== state || state.player !== player) return;
          if (!resume) { stop(owner); return; }
          state.player = null;
          player.stop();
          resume();
        },
        error:message=>{if (active === state && state.player === player) {stop(owner); error(message);}}
      });
      state.player = player;
      if (state.paused) player.pause(true);
    }
    host?.prime?.();
    const localFallback = new Set();
    function next(i) {
      if (active !== state) return;
      if (cacheKey !== account) { stop(owner); return; }
      state.voice = null;
      if (i === queue.length) { active = null; done?.(); return; }
      const chunk = queue[i];
      if (selectedVoices.get(chunk.lang)) {
        let end = i+1;
        while (end < queue.length && (selectedVoices.get(queue[end].lang) || queue[end].pauseMs)) end++;
        playOnHost(queue.slice(i,end),()=>next(end));
        return;
      }
      if (before && !before(chunk)) { stop(owner); return; }
      if (chunk.pauseMs) {
        state.pauseTimer = setTimeout(() => next(i+1), chunk.pauseMs);
        return;
      }
      const available = voices(chunk.lang);
      const saved = localStorage.getItem(key(chunk.lang));
      const voice = localFallback.has(chunk.lang) ? available.find(v => v.localService) :
        available.find(v => id(v) === saved) || available[0];
      const utterance = new window.SpeechSynthesisUtterance(chunk.text);
      state.voice = utterance;
      utterance.lang = voice?.lang || chunk.lang;
      if (voice) utterance.voice = voice;
      utterance.rate = rate(chunk.lang);
      utterance.onend = () => { if (state.voice === utterance) next(i+1); };
      utterance.onerror = event => {
        if (active !== state || state.voice !== utterance) return;
        if (voice && !voice.localService && !localFallback.has(chunk.lang) &&
            ["network","voice-unavailable","synthesis-failed"].includes(event?.error)) {
          localFallback.add(chunk.lang);
          next(i);
        } else if (host) {
          state.voice = null;
          synth.cancel();
          if (synth.paused) synth.resume();
          playOnHost(queue.slice(i));
        } else {
          stop(owner);
          error("设备朗读失败。请在「音色」里换一个声音后重听，或检查系统的文字转语音设置。");
        }
      };
      try { synth.speak(utterance); } catch { utterance.onerror(); }
    }
    function start() {
      if (active !== state) return;
      if (cacheKey !== account) { stop(owner); return; }
      for (const lang of Object.keys(samples)) selectedVoices.set(lang,selectedHostVoice(lang));
      if (hostOnly) playOnHost(queue);
      else next(0);
    }
    if (queue.some(({lang})=>lang && usesHost(lang) && !host.voices(lang).length)) {
      // The first tap can precede the inventory used to choose the default or resolve an old name.
      const loading = host.loadVoices(refresh);
      if (loading) { loading.then(start); return; }
    }
    start();
  }
  function pause(owner, value) {
    if (!active || active.owner !== owner) return;
    active.paused = value;
    if (active.player) active.player.pause(value);
    else if (value) synth?.pause?.();
    else synth?.resume?.();
  }
  return {supported,settings,play,stop,pause};
})();
