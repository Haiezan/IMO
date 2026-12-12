// Direction is camera-relative. All pointers have independent lifetimes so a
// thumb on the joystick never consumes an attack or a second camera finger.
export function direction(x,z,yaw,out) {
  const k=1/Math.max(1,Math.hypot(x,z)), c=Math.cos(yaw),s=Math.sin(yaw);
  out.x=(x*c+z*s)*k;
  out.z=(z*c-x*s)*k;
}
export function controls(canvas,stick,menu) {
  const state={x:0,z:0,yaw:0,zoom:1,tilt:0,run:false};
  const held=new Set(),touches=new Map(),knob=stick.firstElementChild;
  const abort=new AbortController(),options={signal:abort.signal};
  let actions={},pointer=null,pad,joyX=0,joyZ=0;
  const keys=["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowRight","ArrowLeft","ShiftLeft","ShiftRight"];
  function clear(){
    held.clear();touches.clear();pointer=null;joyX=joyZ=0;
    state.x=state.z=0;state.run=false;
    knob.style.transform="";
  }
  window.addEventListener("blur",clear,options);
  window.addEventListener("orientationchange",clear,options);
  document.addEventListener("visibilitychange",clear,options);
  for(const el of [stick,canvas])el.addEventListener("contextmenu",e=>e.preventDefault(),options);
  window.addEventListener("keydown",e=>{
    if(e.metaKey||e.ctrlKey||e.altKey||menu())return;
    if(!keys.includes(e.code)&&!Object.hasOwn(actions,e.code))return;
    e.preventDefault();held.add(e.code);
    if(!e.repeat)actions[e.code]?.(e);
  },options);
  window.addEventListener("keyup",e=>held.delete(e.code),options);
  function move(e){
    if(e.pointerId!==pointer)return;
    const r=pad, radius=r.width*.31;
    const x=e.clientX-r.left-r.width*.5,z=e.clientY-r.top-r.height*.5;
    const d=Math.hypot(x,z), dead=radius*.105;
    const factor=d<=dead?0:Math.min(1,(d-dead)/(radius-dead))/d;
    joyX=x*factor;joyZ=z*factor;
    knob.style.transform="translate("+(joyX*radius)+"px,"+(joyZ*radius)+"px)";
  }
  stick.addEventListener("pointerdown",e=>{
    if(pointer!==null)return;
    pad=stick.getBoundingClientRect();pointer=e.pointerId;stick.setPointerCapture(pointer);move(e);
  },options);
  stick.addEventListener("pointermove",move,options);
  for(const type of ["pointerup","pointercancel","lostpointercapture"])stick.addEventListener(type,e=>{
    if(pointer===e.pointerId){pointer=null;joyX=joyZ=0;knob.style.transform="";}
  },options);
  const clampZoom=v=>state.zoom=Math.max(.7,Math.min(1.55,v));
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();clampZoom(state.zoom*Math.exp(e.deltaY*.001));
  },{...options,passive:false});
  canvas.addEventListener("pointerdown",e=>{
    canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,e);
  },options);
  for(const type of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(type,e=>touches.delete(e.pointerId),options);
  canvas.addEventListener("pointermove",e=>{
    const from=touches.get(e.pointerId);
    if(!from)return;
    touches.set(e.pointerId,e);
    if(touches.size>1){
      const other=[...touches.values()].find(t=>t!==e);
      const d=p=>Math.max(4,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
      clampZoom(state.zoom*d(from)/d(e));
    }else {
      state.yaw-=(e.clientX-from.clientX)*.006;
      state.tilt=Math.max(-.25,Math.min(.48,state.tilt+(e.clientY-from.clientY)*.004));
    }
  },options);
  const down=(a,b)=>+(held.has(a)||held.has(b));
  return {state,clear,bind(bindings){actions=bindings;},
    reset(){clear();actions={};state.yaw=state.tilt=0;state.zoom=1;},
    update(){
      direction(joyX+down("KeyD","ArrowRight")-down("KeyA","ArrowLeft"),
        joyZ+down("KeyS","ArrowDown")-down("KeyW","ArrowUp"),state.yaw,state);
      state.run=!!down("ShiftLeft","ShiftRight");
    },
    dispose(){abort.abort();clear();}};
}
