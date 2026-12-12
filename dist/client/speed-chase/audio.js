// A short, original pentatonic loop. All clocks follow the simulation.
export function soundscape(settings) {
  let audio, beat = -1, foot = -1, alert = -1;
  function unlock() {
    if (!window.AudioContext || settings.mute) return;
    audio ??= new AudioContext();
    if (audio.state==="suspended") audio.resume().catch(()=>{});
  }
  function note(hz, duration, gain, offset=0, type="sine", target=hz, channel="effects") {
    if (!audio || settings.mute || !settings[channel] || audio.state!=="running") return;
    const v=audio.createGain(), src=audio.createOscillator(), at=audio.currentTime+offset;
    src.type=type;
    src.frequency.setValueAtTime(hz,at);
    src.frequency.exponentialRampToValueAtTime(target,at+duration);
    v.gain.setValueAtTime(.0001,at);
    v.gain.linearRampToValueAtTime(gain*settings[channel]/100,at+.008);
    v.gain.exponentialRampToValueAtTime(.0001,at+duration);
    src.connect(v).connect(audio.destination);
    src.onended=()=>{src.disconnect();v.disconnect();};
    src.start(at);
    src.stop(at+duration+.01);
  }
  function play(type){
    if(type==="hit") note(760,.058,.058,0,"sine",970);
    if(type==="miss"||type==="stumble") note(260,.16,.1,0,"triangle",150);
    if(type==="sprint") note(200,.48,.13,0,"triangle",1350);
    const melody=({
      item:[660,990], coin:[1200,1470], shield:[330,540], dodge:[760,990],
      combo:[520,660,780], capture:[392,523,659,784], win:[523,659,784,1047], loss:[440,392,330]
    })[type];
    melody?.forEach((f,i)=>note(f,.25,.11,i*.085,"triangle"));
  }
  function update(g){
    const pace=g.mode==="escape" && g.gap<9;
    const tick=Math.floor(g.elapsed*4);
    if (tick!==beat) {
      beat=tick;
      const pitch=[392,0,494,587,659,0,587,494,440,0,392,330,294,0,330,0][beat%16];
      if(pitch) note(pitch,.22,.055,0,"triangle",pitch,"music");
      if(beat%2===0)note([98,110,131,147][Math.floor(beat/4)%4],.34,.085,0,"sine",98,"music");
    }
    const step=Math.floor(g.player.pos/1.55);
    if (foot!==step) {foot=step;note(step%2?105:119,.066,.105,0,"triangle",46);}
    const siren=Math.floor(g.elapsed/1.9);
    if (pace && siren!==alert) {
      alert=siren;
      note(470,.45,.07,0,"sine",820);
      note(820,.42,.066,.4,"sine",470);
    }
  }
  return {unlock,play,update,pause:()=>audio?.suspend().catch(()=>{}),close:()=>audio?.close().catch(()=>{})};
}
