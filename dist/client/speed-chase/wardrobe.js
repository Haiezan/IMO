import * as T from "./three.module.min.js";
import {createKit} from "./world-kit.js";
import {createRunner} from "./world-actors.js?v=20261213-cast1";
import {cast,unlocked} from "./cast.js";

// Render the thumbnails with the same rig and lights as the full-size preview.
// One temporary WebGL surface serves every card, including locked outfits.
export function fittingRoom(form,status,prefs,apply){
  const find=selector=>form.querySelector(selector);
  const canvas=find(".sc-model");
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  const scene=new T.Scene(), camera=new T.OrthographicCamera(-1,1,1,-1,.01,32);
  const sun=new T.DirectionalLight(0xfff5de,2.05);
  sun.position.set(3,5,-4);
  const rim=new T.DirectionalLight(0xafdfff,2.3);
  rim.position.set(-3,3,2);
  scene.add(new T.HemisphereLight(0xfffaff,0xffe3e3,1.83),sun,rim);
  const cards=Array.from(form.querySelectorAll("[data-look]"));
  let selected=prefs.skin,role=prefs.role,angle=-.19,drag,kit,actor,last=0,time=0;
  function build(id,quality){
    if(actor){scene.remove(actor.root);kit.dispose();}
    kit=createKit(quality);
    actor=createRunner(kit,role,id);
    scene.add(actor.root);
    actor.animate({action:"idle"},0,0);
  }
  function lens(w,h,half,y){
    camera.top=half;camera.bottom=-half;camera.right=half*w/h;camera.left=-camera.right;
    camera.position.set(0,y+.48,-7);camera.lookAt(0,y,0);
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
  }
  function portraits(){
    lens(172,156,.831,2.063);
    for(const card of cards){
      build(card.dataset.look,"low");
      actor.root.rotation.y=-.045;
      renderer.render(scene,camera);
      const thumbnail=card.querySelector("canvas").getContext("2d");
      thumbnail.clearRect(0,0,172,156);
      thumbnail.drawImage(canvas,0,0);
    }
  }
  function draw(dt=0){
    const ratio=Math.min(2,devicePixelRatio||1);
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio)),h=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(w!==canvas.width||h!==canvas.height)lens(w,h,Math.max(1.65,1.1*h/w),1.382);
    actor.root.rotation.y=angle;
    time+=dt;
    actor.animate({action:"idle"},dt,time,false,prefs.reduced);
    renderer.render(scene,camera);
  }
  function select(id){
    selected=id;
    const item=cast[id],ok=unlocked(id,status.coins);
    for(const card of cards)card.setAttribute("aria-pressed",String(card.dataset.look===id));
    for(const tab of form.querySelectorAll("[data-uniform]"))tab.setAttribute("aria-pressed",String(tab.dataset.uniform===role));
    find(".sc-runner-name").textContent=item.name;
    const confirm=find("[data-wear]");
    confirm.textContent=!ok?`还差 ${item.coins-status.coins} 枚金币`:id===prefs.skin?"已穿戴 · 返回":"换上这个形象";
    confirm.disabled=!ok;
    find(".sc-studio").style.setProperty("--tone",item.tone);
    build(id,"medium");
    draw();
  }
  form.addEventListener("click",event=>{
    const el=event.target.closest("button");
    if(!el)return;
    if(el.dataset.look)select(el.dataset.look);
    if(el.dataset.uniform&&el.dataset.uniform!==role){
      role=el.dataset.uniform;portraits();select(selected);
    }
    if(el.hasAttribute("data-spin")){angle+=Math.PI/2;draw();}
    if(el.hasAttribute("data-wear")&&unlocked(selected,status.coins))apply(selected);
  });
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,angle};
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    angle=drag.angle-(e.clientX-drag.x)*6/canvas.clientWidth;draw();
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  portraits();select(selected);
  const observer=new ResizeObserver(()=>draw());
  observer.observe(canvas);
  return {
    tick(now){
      if(!prefs.reduced&&now-last>46){
        draw(Math.min(.08,(now-last)/1000));last=now;
      }
    },
    dispose(){
      observer.disconnect();scene.clear();kit.dispose();
      renderer.dispose();renderer.forceContextLoss();
    }
  };
}
