// Metro City • original score and station sounds. Times are audio seconds,
// independent of the simulation speed. All sources have a bounded lifetime.
const chords=[
  [38,57,61,64,66],[33,56,59,61,64],[35,54,57,61,62],[31,54,57,59,62],
  [38,54,57,61,64],[42,57,61,64,69],[40,55,59,62,66],[33,55,59,62,64]
];
const melody=[
  [69,0,73,0,0,76,74,0],[0,71,0,69,0,0,64,0],
  [66,0,0,69,73,0,71,0],[0,0,67,0,66,0,62,0],
  [64,0,66,69,0,73,0,76],[78,0,76,0,0,73,0,69],
  [71,0,0,74,0,71,69,0],[64,0,0,0,67,0,69,0]
];
const hz=n=>440*2**((n-69)/12);
const between=(a,b)=>a+Math.random()*(b-a);

export function instruments(ctx,buses){
  const noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*3),ctx.sampleRate);
  const data=noise.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  const sources=new Map();
  let reactions;
  function setReactions(buffer){reactions=buffer;}
  function passenger(t,happy){
    if(!reactions)return;
    const src=ctx.createBufferSource(),amp=ctx.createGain();
    src.buffer=reactions;
    amp.gain.value=happy ? .42 : .66;
    src.connect(amp);amp.connect(buses.effects);sources.set(src,"effects");
    src.onended=()=>{src.disconnect();amp.disconnect();sources.delete(src);};
    // The cheer ends in silence. Let “哎呀，车上太挤了！” run to the file end.
    if(happy)src.start(t,0,2);
    else src.start(t,2);
  }
  function play(source,node,bus,at,duration,level,attack,hold=0){
    const amp=ctx.createGain(),end=at+duration;
    amp.gain.setValueAtTime(0,at);
    amp.gain.linearRampToValueAtTime(level,at+attack);
    if(hold)amp.gain.setValueAtTime(level,at+attack+hold);
    amp.gain.exponentialRampToValueAtTime(.00001,end);
    node.connect(amp);amp.connect(buses[bus]);
    sources.set(source,bus);
    source.onended=()=>{source.disconnect();node.disconnect();amp.disconnect();sources.delete(source);};
    source.start(at);source.stop(end+.01);
  }
  function tone(bus,at,freq,length,volume,type="sine",to=freq,attack=.012,hold=0){
    const o=ctx.createOscillator();
    o.type=type;o.frequency.setValueAtTime(freq,at);
    if(freq!==to)o.frequency.exponentialRampToValueAtTime(to,at+length);
    play(o,o,bus,at,length,volume,attack,hold);
  }
  function air(bus,at,center,q,length,volume,attack=.01,hold=0,to=center){
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter();
    src.buffer=noise;src.loop=true;src.playbackRate.value=between(.88,1.12);
    filter.type="bandpass";filter.frequency.setValueAtTime(center,at);
    filter.frequency.exponentialRampToValueAtTime(to,at+length);
    filter.Q.value=q;src.connect(filter);
    play(src,filter,bus,at,length,volume,attack,hold);
  }
  function keys(n,t,length,amp){
    tone("music",t,hz(n),length,amp,"sine",hz(n),.024,.08);
    tone("music",t,hz(n)*2.003,length*.42,amp*.23);
    tone("music",t,hz(n)*3.01,.26,amp*.09);
  }
  function music(step,t,beat){
    const bar=Math.floor(step/8)%chords.length,i=step%8;
    const [bass,...chord]=chords[bar],lead=melody[bar][i];
    if(!i||i===5)keys(bass+(i?7:0),t,beat*6,.085);
    if(!i||i===4)chord.forEach((n,j)=>keys(n,t+.035*j,beat*6,i?.017:.031));
    if(lead)keys(lead,t,beat*4,.064);
    if(i%4===0)tone("music",t,120,.21,.052,"sine",46);
    if(i%2===1)air("music",t,5400,1.1,.09,.019);
    if(i===2||i===6)air("music",t,1700,1.8,.13,.033);
  }

  // A rolling bogie crosses rail joints. Multiple speech-band resonances
  // move independently as more people gather on the platforms.
  function station(t,pressure,moving){
    // Hold the bed through the next 1.52 s tick while the new layer fades in.
    air("ambience",t,between(370,430),1.2,2.8,.035+pressure*.085,.38,1.36,410);
    air("ambience",t,between(870,1010),3,2.7,.016+pressure*.038,.42,1.34,930);
    // Overlapping, wordless crowd murmur. No random cuts into spoken recordings.
    for(let i=0;i<Math.ceil(pressure*6);i++){
      const a=t+between(0,1.25),span=between(.55,1.15),f=between(340,760);
      air("ambience",a,f,5,span,.045,.12,.14,f*between(.75,1.2));
      air("ambience",a,f*2.4,7,span,.023,.14,.08,f*1.8);
    }
    if(!moving)return;
    air("ambience",t,87,.85,2.55,.32,.3,1.14,144);
    for(const offset of [0,.13,.76,.89]){
      air("ambience",t+offset,440,1.4,.16,.08);
      tone("ambience",t+offset,120,.12,.019,"triangle",68);
    }
  }

  function crowd(t,happy){
    air("effects",t,happy?1100:430,1,1.8,.18,.16,.55,happy?1800:290);
    passenger(t,happy);
    // Keep the complaint intelligible. Synthetic voices also cover a failed download.
    const voices=reactions ? (happy ? 3 : 0) : 12;
    for(let j=0;j<voices;j++){
      const a=t+between(0,.42),duration=between(.55,1.16);
      const f=happy?between(245,460):between(145,255);
      const ratio=happy?between(1.45,2.2):between(.55,.80);
      tone("effects",a,f,duration,.022,"triangle",f*ratio,.13,.16);
      tone("effects",a,f*2,duration,.009,"sine",f*ratio*2,.12,.14);
    }
    if(happy){
      for(let i=0;i<28;i++)air("effects",t+between(.09,1.25),between(950,2350),1.1,.095,.185,.002);
      [74,78,81,86].forEach((n,i)=>tone("effects",t+.1*i,hz(n),.66,.066));
    }else{
      [330,247].forEach((f,i)=>tone("effects",t+.29*i,f,.46,.065,"triangle",f*.94));
    }
  }

  function effect(id,t){
    if(id==="cheer"||id==="unhappy")return crowd(t,id==="cheer");
    if(id==="depart"){
      for(const d of [0,.22])tone("effects",t+d,987,.19,.043);
      air("effects",t+.35,490,1.4,.85,.13,.11,.2,1250);
      tone("effects",t+.4,95,1.42,.054,"triangle",305,.16,.23);
    }else if(id==="arrive"){
      air("effects",t,1050,1,.96,.115,.18,.18,370);
      tone("effects",t,1010,.75,.015,"sine",710,.12,.17);
      tone("effects",t+.3,659,.49,.046);
      tone("effects",t+.5,880,.62,.042);
    }else{
      const notes=id==="build"?[62,69,74]:id==="reward"?[69,73,76,81]:[71,78];
      notes.forEach((n,i)=>tone("effects",t+.085*i,hz(n),.48,.067));
    }
  }
  function stop(channel){
    for(const [source,bus] of sources)if(!channel||channel===bus)source.stop();
  }
  return {music,station,effect,stop,setReactions};
}
