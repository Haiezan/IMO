"use strict";
// Stroke exemplars in a 100 × 100 writing square. Compare all supported
// characters before considering the prompted character.

function inkBounds(strokes) {
  const pts=strokes.flat(), xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
function inkFeatures(strokes) {
  const [l,t,r,b]=inkBounds(strokes),scale=Math.max(r-l,b-t,1);
  return strokes.map(stroke=>{
    const lengths=[0];
    for(let i=1;i<stroke.length;i++) lengths.push(lengths[i-1]+Math.hypot(stroke[i][0]-stroke[i-1][0],stroke[i][1]-stroke[i-1][1]));
    return Array.from({length:9},(_,i)=>{
      const distance=lengths.at(-1)*i/8;
      let j=lengths.findIndex(n=>n>=distance),k=Math.max(0,j-1);
      const f=(distance-lengths[k])/(lengths[j]-lengths[k]||1);
      return [0,1].map(axis=>(stroke[k][axis]+f*(stroke[j][axis]-stroke[k][axis])-(axis?(t+b)/2:(l+r)/2))/scale);
    });
  }).flat();
}
function inspectInk(strokes) {
  const actual=inkFeatures(strokes);
  const ranked=handwritingCharacters.filter(row=>row[2].length===strokes.length).map(([char,,sample])=>{
    const expected=inkFeatures(sample);
    const error=Math.sqrt(actual.reduce((sum,p,i)=>sum+(p[0]-expected[i][0])**2+(p[1]-expected[i][1])**2,0)/actual.length);
    return {char,error};
  }).sort((a,b)=>a.error-b.error);
  const [l,t,r,b]=inkBounds(strokes);
  const candidate=Math.max(r-l,b-t)>18 && ranked[0]?.error<0.15 && (!ranked[1] || ranked[1].error-ranked[0].error>0.035) ? ranked[0].char : "";
  const advice=Math.abs((l+r)/2-50)>10?"下次试着把字移近竖中线。":Math.abs((t+b)/2-50)>10?"下次试着把字移近横中线。":Math.max(r-l,b-t)<48?"可以把字写大一些。":Math.max(r-l,b-t)>91?"可以给四周多留一点空白。":"字的位置居中，四周留有空白。";
  return {candidate,advice};
}
const strokeNames={"一":["横"],"二":["横","横"],"三":["横","横","横"],"十":["横","竖"],
  "人":["撇","捺"],"大":["横","撇","捺"],"木":["横","竖","撇","捺"],"本":["横","竖","撇","捺","横"]};
function strokeOrder(strokes,char){
  const sample=handwritingCharacters.find(row=>row[0]===char)[2];
  if(strokes.length!==sample.length)return "记录到 "+strokes.length+" 笔，范字有 "+sample.length+" 笔。请核对是否有漏笔、多笔或断笔。";
  const actual=inkFeatures(strokes),expected=inkFeatures(sample);
  for(let i=0;i<sample.length;i++){
    const a=actual.slice(i*9,i*9+9),b=expected.slice(i*9,i*9+9);
    const error=Math.sqrt(a.reduce((sum,p,j)=>sum+(p[0]-b[j][0])**2+(p[1]-b[j][1])**2,0)/9);
    if(error>.20)return "第 "+(i+1)+" 笔与范字轨迹差异较大，请核对落笔位置、顺序和方向。范字笔顺："+strokeNames[char].join("、")+"。";
  }
  return "笔数、落笔顺序和方向与范字基本一致。";
}
function shapeFeedback(local,remote,target){
  const parts=[];
  if(remote.model)parts.push("视觉模型："+(remote.visualCharacter || "未看清"));
  if(remote.character)parts.push("系统识别："+remote.character);
  if(!parts.length)parts.push("笔画匹配："+(local || "未看清"));
  const conflict=remote.model && remote.visualCharacter && remote.character && remote.visualCharacter!==remote.character;
  return parts.join("；")+"。"+(conflict?"两种识别结果不同，请家长重点核对。":"")+"目标字是“"+target+"”。";
}
function inkCanvas(canvas,strokes,guide="") {
  const ctx=canvas.getContext("2d");
  ctx.setTransform(canvas.width/100,0,0,canvas.height/100,0,0);
  ctx.clearRect(0,0,100,100);
  ctx.strokeStyle="#b87772";ctx.lineWidth=.45;ctx.setLineDash([2,2]);
  ctx.beginPath();ctx.moveTo(0,50);ctx.lineTo(100,50);ctx.moveTo(50,0);ctx.lineTo(50,100);ctx.stroke();
  ctx.setLineDash([]);
  if(guide){ctx.fillStyle="#c9c6be";ctx.font="76px KaiTi, STKaiti, serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(guide,50,53);}
  ctx.strokeStyle="#223d39";ctx.lineWidth=2.4;ctx.lineCap="round";ctx.lineJoin="round";
  for(const stroke of strokes){ctx.beginPath();ctx.moveTo(...stroke[0]);for(const p of stroke)ctx.lineTo(...p);ctx.stroke();}
}
function inkGradeText(grade) {
  if(!grade)return "暂无评分";
  const outcome = grade.score == null ? "待家长复核" : (grade.score>=60?"达标":"未达标")+" · "+grade.score+" 分";
  return outcome+(grade.feedback?" · "+grade.feedback:"");
}
function inkRecordText(row) {
  return [row.inkAI?"AI 评分 · "+inkGradeText(row.inkAI):"",row.inkParent?"家长修正 · "+inkGradeText(row.inkParent):""].filter(Boolean).join("　");
}
function inkControls(q) {
  return '<section class="ink-work">'+(q.mode==="copy"?'<span class="ink-model">'+q.answer+'</span>':'')+
    '<canvas id="ink-pad" width="360" height="360" aria-label="田字格写字区"></canvas></section>'+
    '<div id="ink-previous"></div><div class="ink-actions"><button type="button" id="ink-undo" data-action-icon title="撤销一笔" aria-label="撤销一笔"><svg class="action-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg#undo"/></svg></button><button type="button" id="ink-clear">重写</button></div>'+
    '<p role="status" id="ink-note"></p><button type="button" class="primary" id="ink-check">检查书写</button>'+
    (lan?'<p class="meta">家庭 AI 会对照范字和落笔轨迹评分，60 分达标。提交后家长可复核。</p><div id="ink-confirm" hidden><button type="button" id="ink-submit">提交书写</button></div>'
    :'<div id="ink-confirm" hidden><button type="button" id="ink-right">家长确认正确</button> <button type="button" id="ink-wrong">家长确认需再练</button></div>');
}
function mountInk(q,tryNo) {
  const pad=$("ink-pad"),strokes=[];
  let pointer=null,result,firstDraft,revision=0;
  const draw=()=>inkCanvas(pad,strokes,q.mode==="trace"?q.answer:"");
  function reset(){revision++;result=null;$("ink-check").disabled=false;$("ink-confirm").hidden=true;$("ink-note").textContent="";draw();}
  function point(e){const r=pad.getBoundingClientRect();return [Math.round((e.clientX-r.left)*100/r.width),Math.round((e.clientY-r.top)*100/r.height)].map(n=>Math.max(0,Math.min(100,n)));}
  pad.onpointerdown=e=>{
    if(pointer!==null || strokes.length>=16)return;
    pad.dataset.started="1";pointer=e.pointerId;pad.setPointerCapture(pointer);strokes.push([point(e)]);reset();
  };
  pad.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    const p=point(e),line=strokes.at(-1);
    if(line.length<96 && Math.hypot(p[0]-line.at(-1)[0],p[1]-line.at(-1)[1])>=1){line.push(p);draw();}
  };
  pad.onpointerup=pad.onpointercancel=e=>{if(e.pointerId===pointer)pointer=null;};
  $("ink-undo").onclick=()=>{strokes.pop();reset();};
  $("ink-clear").onclick=()=>{
    if(result && !firstDraft){
      firstDraft=strokes.map(line=>line.slice());
      const label=document.createElement("span"),preview=document.createElement("canvas");
      label.textContent="第一次书写　";preview.width=preview.height=180;preview.className="ink-history";
      $("ink-previous").append(label,preview);inkCanvas(preview,firstDraft);
    }
    strokes.length=0;reset();
  };
  $("ink-check").onclick=async ()=>{
    if(!strokes.some(line=>line.length>1)){$("ink-note").textContent="先在田字格里写一个字。";return;}
    if(pointer!==null)return;
    const current=++revision;
    result=null;
    $("ink-check").disabled=true;
    const assessment=inspectInk(strokes);
    let remote={};
    assessment.order=strokeOrder(strokes,q.answer);
    if(lan || localServer){
      $("ink-note").textContent="正在检查字形、笔顺和结构…";$("ink-confirm").hidden=true;
      try{
        const response=await fetch("/api/handwriting",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(lan?{owner,strokes,question:q.id}:{strokes,target:q.answer})});
        if(response.ok)remote=await response.json();
      }catch{/* Template matching remains available offline. */}
    }
    if(current!==revision || !pad.isConnected)return;
    $("ink-check").disabled=false;
    assessment.shape=shapeFeedback(assessment.candidate,remote,q.answer);
    const disagree=remote.visualCharacter && remote.character && remote.visualCharacter!==remote.character;
    assessment.candidate=disagree?"":remote.visualCharacter || remote.character || assessment.candidate;
    if(remote.structureTip)assessment.advice+=" "+remote.structureTip;
    else if(remote.structureAspect==="基本协调")assessment.advice+=" 模型对照范字后认为结构基本协调。";
    else if(remote.structureAspect==="难以判断")assessment.advice+=" 模型对结构没有把握，请家长对照范字。";
    result=assessment;
    if(lan){
      result.inkAI=remote.inkAI || {score:null,feedback:"暂时无法评分。可再检查一次，或提交给家长复核。"};
      result.inkProof=remote.inkProof;
      $("ink-note").textContent="AI 评分 · "+inkGradeText(result.inkAI)+"\n笔顺提示 · "+result.order;
    }else $("ink-note").textContent="字形　"+result.shape+"\n笔顺　"+result.order+"\n工整度　"+result.advice+"\n请家长核对后提交，也可以重写。";
    $("ink-confirm").hidden=false;
  };
  function commit(ok){
    if(!result)return;
    const ai=result.inkAI;
    const input=ai?"书写 · "+(ai.score==null?"待家长复核":ai.score+" 分"):"书写核对："+(ok?"正确":"需要再练");
    submit(q,input,tryNo,{ink:strokes.map(line=>line.slice()),firstDraft,recognized:result.candidate,inkAdvice:result.advice,
      inkShape:result.shape,inkOrder:result.order,confirmed:ok,...(ai?{inkAI:ai,inkProof:result.inkProof,inkPending:ai.score==null}:{})});
  };
  if(lan) $("ink-submit").onclick=()=>commit(result?.inkAI.score>=60);
  else for(const [id,ok] of [["ink-right",true],["ink-wrong",false]]) $(id).onclick=()=>commit(ok);
  draw();
}
