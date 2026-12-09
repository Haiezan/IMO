"use strict";
function chineseInk(box,reference,initial=[]) {
  const canvas=document.createElement("canvas"),controls=document.createElement("div"),ctx=canvas.getContext("2d");
  canvas.width=canvas.height=500;canvas.className="zh-pad";canvas.setAttribute("aria-label","汉字手写格");
  const mode=document.createElement("select"),grid=document.createElement("select");
  for(const label of ["描红","临写","默写"])mode.add(new Option(label,label));
  for(const label of ["田字格","米字格"])grid.add(new Option(label,label));
  mode.setAttribute("aria-label","书写方式");grid.setAttribute("aria-label","格纸");
  controls.append(mode,grid);box.append(controls,canvas);
  const lines=initial.slice();let active=null,id=null,示范=0,frame=0;
  function stroke(points,color,width){
    if(!points.length)return;
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap="round";ctx.lineJoin="round";ctx.beginPath();
    points.forEach(([x,y],i)=>i?ctx.lineTo(x*5,y*5):ctx.moveTo(x*5,y*5));ctx.stroke();
  }
  function paint(){
    ctx.clearRect(0,0,500,500);ctx.setLineDash([6,6]);
    stroke([[50,0],[50,100]],"#c99e96",1);stroke([[0,50],[100,50]],"#c99e96",1);
    if(grid.value==="米字格"){stroke([[0,0],[100,100]],"#c99e96",1);stroke([[0,100],[100,0]],"#c99e96",1);}
    ctx.setLineDash([]);
    if(mode.value==="描红")reference.forEach((s,i)=>stroke(s,i===lines.length?"#d58c7b":"#e2d4c9",12));
    reference.slice(0,Math.floor(示范)).forEach(s=>stroke(s,"#839c87",12));
    const current=reference[Math.floor(示范)],portion=示范%1;
    if(current&&portion)stroke(current.slice(0,Math.max(2,Math.ceil(current.length*portion))),"#839c87",12);
    lines.forEach(s=>stroke(s,"#254239",10));if(active)stroke(active,"#254239",10);
  }
  function pt(e){const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top].map((n,i)=>Math.min(100,Math.max(0,Math.round(n/(i?r.height:r.width)*100))));}
  canvas.onpointerdown=e=>{if(id!==null || lines.length>=64)return;id=e.pointerId;canvas.setPointerCapture(id);active=[pt(e)];paint();};
  canvas.onpointermove=e=>{if(id!==e.pointerId)return;const p=pt(e);if(String(p)!==String(active.at(-1))){if(active.length===256)active=active.filter((_,i)=>i%2===0);active.push(p);paint();}};
  canvas.onpointerup=e=>{if(id!==e.pointerId)return;lines.push(active);active=null;id=null;paint();};
  canvas.onpointercancel=()=>{active=null;id=null;paint();};
  function button(name,fn){const b=document.createElement("button");b.type="button";chineseActions.set(b,name);b.onclick=fn;controls.append(b);}
  if(reference.length)button("笔顺演示",()=>{clearInterval(frame);示范=0;paint();frame=setInterval(()=>{if(!canvas.isConnected||示范>=reference.length){clearInterval(frame);示范=0;}else 示范+=0.125;paint();},65);});
  function clear(){lines.length=0;paint();}
  button("撤销一笔",()=>{lines.pop();paint();});button("重新书写",clear);
  mode.onchange=grid.onchange=paint;paint();
  return {lines,mode,clear,dispose:()=>clearInterval(frame)};
}
