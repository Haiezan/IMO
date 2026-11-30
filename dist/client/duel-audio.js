// Local Web Audio score and action cues; no downloads or network playback.
const duelAudio=(()=>{
  const key="atlas-duel-audio:";
  const savedVolume=Number(localStorage.getItem(key+"volume")??100);
  let volume=Number.isFinite(savedVolume)?Math.min(100,Math.max(0,savedVolume)):100;
  const enabled={music:localStorage.getItem(key+"music")==="on",effects:localStorage.getItem(key+"effects")!=="off"};
  let context, buses={}, timer, step=0, next=0, playing=false, tense=false;
  const lead=[72,0,76,79,0,76,74,0,71,74,0,79,77,0,74,0,69,72,76,0,79,76,0,72,71,0,74,77,0,74,71,0];
  const bass=[48,43,45,43];
  function note(bus,midi,when,length,volume,wave="sine",slide=0){
    if(!context || !enabled[bus] || document.hidden)return;
    const osc=context.createOscillator(), env=context.createGain();
    const hz=440*2**((midi-69)/12);
    osc.type=wave;osc.frequency.setValueAtTime(hz,when);
    if(slide)osc.frequency.exponentialRampToValueAtTime(hz*2**(slide/12),when+length);
    env.gain.setValueAtTime(.0001,when);
    env.gain.exponentialRampToValueAtTime(volume,when+.012);
    env.gain.exponentialRampToValueAtTime(.0001,when+length);
    osc.connect(env);env.connect(buses[bus]);osc.start(when);osc.stop(when+length+.01);
    osc.onended=()=>{osc.disconnect();env.disconnect();};
    return osc;
  }
  function tick(){
    next=Math.max(next,context.currentTime+.012);
    while(next<context.currentTime+.14){
      const n=step%32, root=bass[Math.floor(n/8)], beat=tense?.18:.22;
      if(lead[n])note("music",lead[n],next,beat*1.55,.045,"triangle");
      if(n%4===0)note("music",root+(n%8===4?7:0),next,beat*2.8,.07);
      if(tense && n%2===1)note("music",43,next,.07,.035,"triangle",-9);
      next+=beat;step++;
    }
  }
  function sync(){
    if(!context)return;
    for(const bus of ["music","effects"])
      buses[bus].gain.setTargetAtTime(enabled[bus]&&!document.hidden&&(bus!=="music"||playing)?volume/100:0,context.currentTime,.016);
    if(playing && enabled.music && !document.hidden && context.state==="running"){
      if(!timer){next=context.currentTime+.02;tick();timer=setInterval(tick,65);}
    }else{clearInterval(timer);timer=null;}
  }
  function unlock(){
    if(!enabled.effects&&!enabled.music)return;
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    if(!context){
      context=new Audio();
      for(const bus of ["music","effects"]){buses[bus]=context.createGain();buses[bus].connect(context.destination);}
      context.onstatechange=sync;
    }
    if(context.state==="suspended" || context.state==="interrupted")return context.resume().then(sync).catch(()=>{});
    sync();
  }
  function scene(on,climax=false){if(on&&!playing)step=0;playing=on;tense=climax;sync();}
  function soundButton(bus){
    return '<button type="button" class="outline" data-audio="'+bus+'" aria-pressed="'+enabled[bus]+'">'+
      (bus==="music"?"音乐":"音效")+' · '+(enabled[bus]?'开':'关')+'</button>';
  }
  function controls(effectsOnly=false){
    if(!(window.AudioContext||window.webkitAudioContext))return "";
    if(effectsOnly)return soundButton("effects");
    return '<div class="duel-sound">'+soundButton("effects")+soundButton("music")+'</div>';
  }
  const motifs={
    feint:[68,76,69],bastion:[53,60,65],disrupt:[82,71,55],attack:[56,45],guard:[64,71],pierce:[79,62],focus:[60,67,72],relay:[67,72,79],
    lightning:[89,74,91],ice:[84,91,96],radar:[82,0,82,89],flame:[54,61,68],water:[67,74,71],
    skill:[69,76,81],hit:[45,38],win:[72,76,79,84],loss:[72,69,65],draw:[67,71,74]
  };
  function cue(kind,delay=0){
    if(!context||context.state!=="running"||!enabled.effects||document.hidden)return;
    const notes=motifs[kind]||motifs.skill, start=context.currentTime+.015+delay;
    const ending=["win","loss","draw"].includes(kind);
    notes.forEach((m,i)=>{if(m)note("effects",m,start+i*(ending?.14:.075),ending?.32:.14,.10,
      ["ice","radar","water","guard"].includes(kind)?"sine":"triangle",kind==="attack"||kind==="hit"?-9:0);});
  }
  function toggle(button){
    const bus=button.dataset.audio;
    enabled[bus]=!enabled[bus];localStorage.setItem(key+bus,enabled[bus]?"on":"off");
    unlock();sync();
    document.querySelectorAll('[data-audio="'+bus+'"]').forEach(control=>{
      control.setAttribute("aria-pressed",String(enabled[bus]));
      control.textContent=(bus==="music"?"音乐":"音效")+" · "+(enabled[bus]?"开":"关");
    });
    if(bus==="effects"&&enabled.effects)cue("guard");
  }
  // Each side keeps its own register and timbre for ordinary strikes and named skills.
  const fieldVoices={
    self:["triangle",[79],[76,83,88]], ally:["sine",[65,72],[62,69,74,77]],
    enemy:["sawtooth",[45,39],[48,43,36]], combo:["triangle",[65,72,79,86]],
    opening:["triangle",[60,67,72,79]], heal:["sine",[74,78,83]], warning:["sine",[50,50]]
  };
  function fieldCue(voice,skill=false){
    if(context?.state!=="running" || !enabled.effects || document.hidden)return;
    const [wave,basic,special]=fieldVoices[voice], pitches=skill&&special?special:basic;
    const hostile=voice==="enemy", start=context.currentTime+.008;
    pitches.forEach((pitch,i)=>note("effects",pitch,start+i*(voice==="opening"?.105:.063),
      hostile?.18:skill?.16:.10,hostile?.043:.072,wave,hostile?-5:0));
  }
  // Tonal contour and optional filtered noise model the material of each move.
  const skillSounds={
    earth:{wave:"triangle",steps:[0,-5,-12],slide:-9,noise:210},
    tide:{wave:"sine",steps:[0,7,3],slide:-4,noise:900},
    wind:{wave:"sine",steps:[0,5,12],slide:7,noise:2300},
    blade:{wave:"triangle",steps:[0,12,7],slide:-14,noise:4600},
    mist:{wave:"sine",steps:[0,1,-2],slide:-2,noise:3100},
    energy:{wave:"sawtooth",steps:[0,7,12],slide:5},
    spark:{wave:"square",steps:[0,-12,7],slide:-9,noise:5600},
    mind:{wave:"sine",steps:[0,6,9],slide:3},
    paper:{wave:"triangle",steps:[0,2,7],slide:-2,noise:3700},
    armor:{wave:"square",steps:[0,7,-5],slide:-3,noise:650},
    scan:{wave:"sine",steps:[0,12,0],slide:0},
    vine:{wave:"triangle",steps:[0,-3,7],slide:8,noise:1700},
    fire:{wave:"sawtooth",steps:[0,4,-5],slide:-8,noise:1400},
    fist:{wave:"triangle",steps:[0,-7,-3],slide:-16,noise:360},
    chime:{wave:"sine",steps:[0,7,16],slide:0},
    brew:{wave:"sine",steps:[0,4,9],slide:12,noise:750},
    song:{wave:"sine",steps:[0,4,7,2],slide:0},
    ice:{wave:"triangle",steps:[0,12,19],slide:0,noise:6400}
  };
  let noiseBuffer;
  function texture(when,length,frequency,volume){
    if(!noiseBuffer){
      noiseBuffer=context.createBuffer(1,Math.ceil(context.sampleRate*.4),context.sampleRate);
      const samples=noiseBuffer.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
    }
    const source=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain();
    source.buffer=noiseBuffer;filter.type="bandpass";filter.frequency.value=frequency;filter.Q.value=.8;
    gain.gain.setValueAtTime(.0001,when);gain.gain.exponentialRampToValueAtTime(volume,when+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,when+length);
    source.connect(filter);filter.connect(gain);gain.connect(buses.effects);
    source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
    source.start(when);source.stop(when+length);
    return source;
  }
  function signature(casters,duration=1050){
    if(context?.state!=="running" || !enabled.effects || document.hidden)return;
    const start=context.currentTime+.012, seconds=duration/1000, joint=casters.length===2, sources=[];
    for(const {profile,role} of casters){
      const [family,base]=profile.sound||["energy",65], sound=skillSounds[family];
      const pitch=base+(role==="ally"?-5:0), count=Math.min(7,Math.max(2,profile.count+1));
      const sustained=["dome","beam","orbit","rings","spiral","mist"].includes(profile.pattern);
      const length=Math.min(seconds*.65,sustained?.22:.106);
      const volume=(joint?.045:.069)*(sound.wave==="square"||sound.wave==="sawtooth"?.65:1);
      for(let i=0;i<count;i++){
        const when=start+seconds*(.05+.53*i/(count-1));
        sources.push(note("effects",pitch+sound.steps[i%sound.steps.length],when,length,volume,sound.wave,sound.slide));
        if(sound.noise)sources.push(texture(when,Math.min(length,.15),sound.noise,volume*1.3));
      }
    }
    if(joint){
      for(const pitch of [55,62,74])sources.push(note("effects",pitch,start+seconds*.70,.24,.052,"triangle"));
    }
    return ()=>{for(const source of sources)source?.stop();};
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pagehide",()=>scene(false));
  const feedbackNotes={tap:[76],correct:[72,76,79],incorrect:[64,60]};
  function feedback(kind){
    if(!enabled.effects || document.hidden)return;
    Promise.resolve(unlock()).then(()=>{
      if(context?.state!=="running" || !enabled.effects || document.hidden)return;
      const start=context.currentTime+.006;
      feedbackNotes[kind].forEach((pitch,i)=>note("effects",pitch,start+i*.09,
        kind==="tap"?.045:.18,kind==="tap"?.026:.068));
    });
  }
  const siteSound=document.getElementById("site-sound");
  if(siteSound && (window.AudioContext||window.webkitAudioContext)){
    siteSound.hidden=false;
    siteSound.textContent="音效 · "+(enabled.effects?"开":"关");
    siteSound.setAttribute("aria-pressed",String(enabled.effects));
    siteSound.onclick=()=>toggle(siteSound);
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest?.("button,summary");
    if(!event.isTrusted || !button || button.matches(":disabled,[aria-disabled=true],[data-audio]"))return;
    if(button.closest("#park,.partner-compare") || button.matches("#ink-right,#ink-wrong,#ink-check"))return;
    if(button.form?.id==="answerform" && button.type==="submit")return;
    feedback("tap");
  },true);
  function stickerCue(score,short){
    if(context?.state!=="running" || !enabled.effects || document.hidden) return;
    const start=context.currentTime;
    const sources=score.notes.map((hz,i)=>note("effects",69+12*Math.log2(hz/440),
      start+i*(short?.033:score.interval),short?.10:score.tail,.062,score.wave));
    return ()=>sources.forEach(source=>source?.stop());
  }
  function setVolume(percent){
    if(!Number.isFinite(percent))return;
    volume=Math.round(Math.max(0,Math.min(100,percent)));
    localStorage.setItem(key+"volume",String(volume));sync();
  }
  return {stickerCue,soundButton,unlock,scene,controls,toggle,cue,feedback,fieldCue,signature,setVolume,get volume(){return volume;}};
})();
