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
    return "local:" + voice.name;
  }
  function usesHost(lang) {
    if (!host || hostOnly) return Boolean(host);
    const source = localStorage.getItem(providerKey(lang));
    return source ? source !== "device" : lang === "zh-CN" && !localStorage.getItem(key(lang,false));
  }
  let textbookAccount;
  function preferOnlineEnglish(enabled) {
    const next = enabled ? cacheKey : undefined;
    if (textbookAccount !== next) {
      textbookAccount = next;
      refresh();
    }
  }
  function selectedHostVoice(lang, textbook=false) {
    // A textbook default is temporary. Never send unrelated lessons online
    // or persist an implicit choice as a student preference.
    if (textbook && lang === "en-US" && host && textbookAccount !== undefined &&
        textbookAccount === cacheKey && !localStorage.getItem(key(lang)) &&
        (hostOnly || !localStorage.getItem(providerKey(lang)))) {
      const online = host.voices(lang).filter(v=>v.provider==="home" && englishLabels.has(v.name));
      if (online.length) return online.find(v=>v.name==="Jenny") || online[0];
    }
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
  const id = voice => voice.voiceURI === "" ? "" : voice.voiceURI || voice.name;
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

  const faces = [
    ["xiaoxiao","晓晓","女声"],["huihui","慧慧","女声"],["yaoyao","瑶瑶","女声"],
    ["zira","Zira","女声"],["david","David","男声"],["mark","Mark","男声"],
    ["xiaoyi","晓伊","女声"],["yunjian","云健","男声"],["yunxi","云希","男声"],
    ["yunxia","云夏","男声"],["yunyang","云扬","男声"],["xiaobei","晓北","女声"],
    ["xiaoni","晓妮","女声"],["kangkang","康康","男声"],["hiugaai","曉佳","女声"],
    ["hiumaan","曉曼","女声"],["wanlung","雲龍","男声"],["hsiaochen","曉臻","女声"],
    ["hsiaoyu","曉雨","女声"],null,["yunjhe","雲哲","男声"]
  ];
  function describe(voice,viaHost,lang) {
    const raw = homeName(voice.name);
    const short = raw.replace(/^Microsoft\s+/i,"").replace(/ Online \(Natural\).*$/i,"")
      .replace(/^([a-z]{2}-[A-Z]{2}-)/,"").replace(/Neural$/i,"").replace(/ Desktop$/i,"");
    const identity = short.split(" - ")[0];
    const microsoft = viaHost || /^Microsoft\s/i.test(raw) || /^[a-z]{2}-[A-Z]{2}-.+Neural$/i.test(raw);
    const face = !microsoft ? -1 : faces.findIndex(v=>v && (identity.toLowerCase()===v[0] || identity===v[1]));
    const dialect = / Online \(Natural\)/i.test(raw) && /晓晓|Xiaoxiao/i.test(raw) && !isXiaoxiao(voice);
    const name = dialect ? raw.replace(/^Microsoft\s+/i,"") : faces[face]?.[1] || short;
    const locale = (voice.lang || lang).replace(/_/g,"-");
    const region = {"en-US":"美式英语","en-GB":"英式英语","en-AU":"澳大利亚英语","zh-CN":"中文普通话",
      "zh-TW":"台湾华语","zh-HK":"香港中文"}[locale] || locale;
    const english = microsoft && englishLabels.has(name);
    const traits = [viaHost && english && name==="Sonia" ? "英式英语" : region,
      english ? (name==="Guy"?"男声":"女声") : faces[face]?.[2]].filter(Boolean).join(" · ");
    let source;
    if (!viaHost) source = voice.localService===true ? "本机 · 离线" : voice.localService===false ? "浏览器 · 在线" : "浏览器提供";
    else if (voice.provider==="azure") source = "家庭主机 · 微软 Azure 在线";
    else if (voice.provider==="edge" || isXiaoxiao(voice) || (voice.provider==="home" && english)) source = "家庭主机 · 微软在线";
    else source = voice.provider==="home" ? "家庭电脑 · 系统语音" : "家庭主机 · 离线";
    return {name,traits,source,face:dialect?-1:face};
  }
  function portrait(face) {
    const el = document.createElement("span");
    el.setAttribute("aria-hidden","true");
    if (face<0) {
      el.className = "voice-wave";
      el.textContent = "▂▅▇▃▆";
    } else {
      const second = face>=6, index = second ? face-6 : face, cols = second?4:3;
      el.className = "voice-portrait"+(second?" voice-portrait-zh":"");
      el.style.backgroundPosition = (100*(index%cols)/(cols-1))+"% "+(100*Math.floor(index/cols)/(second?3:1))+"%";
    }
    return el;
  }

  function deviceVoice(lang, available) {
    const saved = localStorage.getItem(key(lang));
    return available.find(v=>id(v)===saved) || available[0];
  }

  // Resolve the same preference used by the site's player. Permission checks
  // belong to the textbook player and must never overwrite this preference.
  function englishVoice(lang="en-US") {
    const server=selectedHostVoice(lang,true);
    const device=!hostOnly && deviceVoice(lang,voices(lang));
    const voice=server || device || host?.voices(lang)[0];
    if (!voice) return;
    const viaHost=voice!==device;
    return {voice,host:viaHost,online:viaHost?Boolean(voice.provider):voice.localService!==true,
      label:isXiaoxiao(voice)?"晓晓":englishLabels.get(voice.name)||voice.name};
  }
  function dialogueVoice(speaker, cast, online) {
    if(!cast || !Object.hasOwn(cast,speaker)) return;
    const lang="en-US", preferred=englishVoice(lang);
    const inventory=[];
    for(const voice of host?.voices(lang)||[]) {
      if(voice.provider && !(online && voice.provider==="home" && englishLabels.has(voice.name))) continue;
      inventory.push({voice,host:true,online:Boolean(voice.provider),label:voice.name});
    }
    if(!hostOnly) for(const voice of voices(lang)) {
      if(voice.localService || online) inventory.push({voice,host:false,online:!voice.localService,label:voice.name});
    }
    if(!inventory.length) return;
    // Keep voice assignment independent of the sentence where the learner starts.
    const usage=new Map();
    const characters=Object.keys(cast).sort((a,b)=>Number(Boolean(cast[b]))-Number(Boolean(cast[a]))||a.localeCompare(b,"en"));
    for(const name of characters) {
      function score(choice) {
        const voiceName=choice.voice.name;
        const group=/\b(Jenny|Sonia|Zira|Susan|Samantha|Aria|Hazel)\b/i.test(voiceName)?"female":
          /\b(Guy|David|Mark|George|Daniel|Alex|Ryan)\b/i.test(voiceName)?"male":"";
        const mismatch=cast[name] && cast[name]!==group?(group?2:1):0;
        return [mismatch,usage.get(choice)||0,choice.voice.name===preferred?.voice.name?0:1];
      }
      const ranked=inventory.map(choice=>({choice,score:score(choice)})).sort((a,b)=>
        a.score[0]-b.score[0]||a.score[1]-b.score[1]||a.score[2]-b.score[2]||
        a.choice.label.localeCompare(b.choice.label,"en"));
      const chosen=ranked[0].choice;
      if(name===speaker) return chosen;
      usage.set(chosen,(usage.get(chosen)||0)+1);
    }
  }
  const loadEnglishVoices=()=>host?.loadVoices(refresh);

  function inventory(lang) {
    const native = voices(lang);
    const hosted = hostOnly ? [] : host?.voices(lang) || [];
    const saved = localStorage.getItem(key(lang));
    const standard = native.find(v=>id(v)===saved && isXiaoxiao(v)) || native.find(isXiaoxiao);
    const items = native.filter(v=>!hosted.some(isXiaoxiao) || !isXiaoxiao(v) || v===standard);
    if (!items.length && !hostOnly && nativeSupported()) items.push({name:"系统默认",voiceURI:"",lang});
    return [...items,...hosted].map(voice=>{
      const viaHost = hostOnly || hosted.includes(voice);
      return {voice,viaHost,token:viaHost&&!hostOnly ? hostChoice(voice) : id(voice),
        ...describe(voice,viaHost,lang)};
    });
  }
  function current(lang,items,textbook) {
    const server = selectedHostVoice(lang,textbook);
    return (server && items.find(c=>c.viaHost && c.voice.name===server.name && c.voice.provider===server.provider)) ||
      items.find(c=>c.viaHost===hostOnly && id(c.voice)===localStorage.getItem(key(lang))) || items[0];
  }
  function chineseVoice(){
    const items=inventory("zh-CN"), selected=current("zh-CN",items,false);
    // A browser may expose speechSynthesis but have no device voices installed.
    if(selected && (selected.viaHost || selected.voice.voiceURI!=="" || localStorage.getItem(providerKey("zh-CN"))==="device" || !host))return selected;
    return items.find(item=>item.viaHost) || selected;
  }
  function refresh() {
    document.querySelectorAll(".voice-settings").forEach(el=>el.refreshVoices?.());
  }
  if (nativeSupported()) synth.addEventListener?.("voiceschanged",refresh);

  function settings(languages) {
    const make = (tag,cls,text) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      if (tag==="button") el.type = "button";
      return el;
    };
    const root = make("div","voice-settings"), trigger = make("button","outline voice-trigger","音色设置");
    const dialog = make("dialog","voice-dialog"), title = make("h2","","音色设置");
    const heading = make("div","voice-heading"), close = make("button","","×");
    close.setAttribute("aria-label","关闭音色设置");
    heading.append(title,close);
    dialog.setAttribute("aria-label","音色设置");
    trigger.setAttribute("aria-haspopup","dialog");
    const list = make("div","voice-list");
    const status = make("small","voice-status"), actions = make("div","voice-actions");
    status.setAttribute("aria-live","polite");
    const cancel = make("button","","取消"), save = make("button","voice-save","保存");
    actions.append(cancel,save);
    dialog.append(heading,list,status,actions);
    root.append(trigger,dialog);
    const draft = new Map(), groups = new Map();
    let dialogAccount, revision = 0;
    const textbook = ()=>Boolean(root.closest?.(".sound-preference") && document.querySelector(".eng"));
    function draw() {
      const summary = ["音色设置"];
      const shownFaces = new Set();
      if (dialog.open && cacheKey!==dialogAccount) { dialog.close(); return; }
      for (const [lang,{group,title}] of groups) {
        const items = inventory(lang), applied = current(lang,items,textbook());
        const pending = draft.get(lang);
        const selected = pending && items.find(c=>c.token===pending.token && c.viaHost===pending.viaHost);
        if (pending && !selected) { draft.delete(lang); status.textContent="待选音色已离线，请重新选择。"; }
        summary.push(title+" "+(applied?.name || "暂无可用音色"));
        if (!dialog.open) continue;
        group.replaceChildren();
        for (const choice of items) {
          const row = make("div","voice-row"), label = make("label"), input = make("input");
          input.type="radio"; input.name=group.id; input.value=id(choice.voice);
          input.checked=choice===(selected || applied);
          const description = [choice.name,choice.traits,choice.source].join(" · ");
          input.setAttribute("aria-label",description);
          input.onchange=()=>draft.set(lang,choice);
          const copy=make("span","voice-copy");
          copy.append(make("strong","",choice.name),make("small","",choice.traits),make("small","voice-source",choice.source));
          const face = shownFaces.has(choice.face) ? -1 : choice.face;
          if (face >= 0) shownFaces.add(face);
          label.append(input,portrait(face),copy);
          const listen=make("button","voice-listen","试听");
          listen.setAttribute("aria-label","试听 "+description);
          listen.onclick=async ()=>{
            const attempt=++revision;
            stop("voice-preview");
            if(choice.viaHost) host.prime?.();
            const online=choice.viaHost ? Boolean(choice.voice.provider) : choice.voice.localService!==true;
            if (online && textbook()) {
              try {
                // The server recognizes this fixed sample for checking textbook consent.
                const r=await fetch("/api/english/speech",{method:"POST",headers:{"Content-Type":"application/json"},
                  body:JSON.stringify({owner,action:"check",online:true,lang:"en-US",text:samples["en-US"]})});
                if (!r.ok && r.status!==403) throw Error();
                const allowed=r.ok && (await r.json()).allowed===true;
                if(attempt!==revision || !dialog.open || cacheKey!==dialogAccount)return;
                if(!allowed || textbookAccount!==cacheKey){status.textContent="家庭设置仅允许离线试听，请选择离线音色。";return;}
              } catch {if(attempt===revision)status.textContent="无法核对教材语音权限，请稍后重试。";return;}
            }
            status.textContent="正在试听 · "+choice.name;
            let fallback=false;
            play("voice-preview",[{lang,text:samples[lang]}],{rate:()=>1,choice,
              onFallback:()=>{
                fallback=true;
                if(attempt===revision)status.textContent=choice.name+" 暂不可用，正在试听离线替代音色。";
              },
              done:()=>{if(attempt===revision)status.textContent=fallback?"本次试听使用了离线音色，恢复后会自动使用所选声音。":"";},
              error:message=>{if(attempt===revision)status.textContent=message;}});
          };
          row.append(label,listen); group.append(row);
        }
        if(!items.length) group.append(make("p","","暂无可用音色。"));
      }
      trigger.textContent=summary.join(" · ");
    }
    for (const lang of languages) {
      const title=lang==="en-US"?"英文":"中文", section=make("section","voice-section");
      const group=make("div","voice-options");
      group.id="voice-group-"+(++groupNumber);
      group.dataset.voiceLang=lang;
      group.setAttribute("role","radiogroup");
      group.setAttribute("aria-label",title+"音色");
      section.append(make("h3","",title+"音色"),group);
      list.append(section);
      groups.set(lang,{group,title});
    }
    if(languages.length>1) dialog.classList.add("voice-bilingual");
    root.refreshVoices=draw;
    trigger.onclick=()=>{
      dialogAccount=cacheKey; draft.clear(); status.textContent="";
      dialog.showModal(); draw();
      if(!supported()) status.textContent="此浏览器暂不支持朗读。";
      host?.loadVoices(refresh);
    };
    close.onclick=cancel.onclick=()=>dialog.close();
    save.onclick=()=>{
      if(cacheKey===dialogAccount) for(const [lang,choice] of draft) {
        if(!hostOnly && host) localStorage.setItem(providerKey(lang),choice.viaHost?choice.token:"device");
        if(hostOnly || !choice.viaHost) {
          if(id(choice.voice)) localStorage.setItem(key(lang),id(choice.voice));
          else localStorage.removeItem(key(lang));
        }
      }
      dialog.close(); refresh();
    };
    dialog.onclose=()=>{revision++;stop("voice-preview");draft.clear();trigger.focus();};
    draw();
    if (hostOnly) host.loadVoices(refresh);
    return root;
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
  function play(owner, chunks, {rate, before, done, error, choice, onFallback}) {
    stop();
    if (!supported()) { done?.(); error(); return; }
    const state = {owner,done,voice:null};
    active = state;
    const queue = chunks.flatMap(chunk => chunk.pauseMs ? [chunk] :
      phrases(chunk.text).map(text => ({...chunk,text})));
    const account = cacheKey;
    const selectedVoices = new Map();
    function playOnHost(remaining, resume) {
      const player = host.play(remaining,{rate,onFallback,preview:Boolean(choice),before:group=>cacheKey===account && (!before || before(group)),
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
      const voice = localFallback.has(chunk.lang) ? available.find(v => v.localService) :
        (choice ? (id(choice.voice) ? choice.voice : undefined) : deviceVoice(chunk.lang,available));
      const utterance = new window.SpeechSynthesisUtterance(chunk.text);
      state.voice = utterance;
      utterance.lang = voice?.lang || chunk.lang;
      if (voice) utterance.voice = voice;
      utterance.rate = rate(chunk.lang);
      utterance.onend = () => { if (state.voice === utterance) next(i+1); };
      utterance.onerror = event => {
        if (active !== state || state.voice !== utterance) return;
        if (choice) { stop(owner); error("该音色暂时无法试听，请重试或换一个声音。"); return; }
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
      for (const lang of Object.keys(samples)) selectedVoices.set(lang,choice ? (choice.viaHost ? choice.voice : undefined) : selectedHostVoice(lang));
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
  return {supported,settings,play,stop,pause,chineseVoice,loadVoices:loadEnglishVoices,englishVoice,dialogueVoice,loadEnglishVoices,preferOnlineEnglish};
})();
