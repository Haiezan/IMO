"use strict";
const chineseAssessment=(()=>{
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  function summary(value){
    if(value.state==="done")return value.result+" · "+value.comment+"\n下一步："+value.suggestion+"\n评价依据："+value.basis+(value.transcript?"\n识别到的回答："+value.transcript:"");
    return value.state==="failed"?"本机 AI 暂未完成评价，可以重试。":"作答已保存，等待本机 AI 评阅。";
  }
  function mount(host,call,value,onUpdate){
    if(!value)return;
    const box=node("section");box.className="zh-assessment";host.append(box);
    const result=node("p");result.setAttribute("aria-live","polite");
    box.append(node("strong","AI 作答评价"),result);
    let timer;
    async function refresh(retry=false){
      if(!box.isConnected)return;
      try{show(await call(retry?"assessmentRetry":"assessmentStatus",{id:value.id}));}
      catch(e){if(box.isConnected){result.textContent=e.message;again.hidden=false;}}
    }
    const again=node("button");chineseActions.set(again,"重新获取评价",{symbol:"refresh"});again.type="button";again.className="outline";
    again.onclick=()=>{again.hidden=true;refresh(value.state==="failed");};box.append(again);
    function show(updated){
      clearTimeout(timer);value=updated;result.textContent=summary(value);onUpdate?.(value);
      again.hidden=value.state!=="failed";
      if(["queued","running"].includes(value.state))timer=setTimeout(refresh,1800);
    }
    show(value);
  }
  function mediaAnswer(host,call,session,apply){
    const details=node("details"),panel=node("div"),msg=node("p");msg.setAttribute("aria-live","polite");
    details.append(node("summary","拍照或语音作答"),panel,msg);host.append(details);
    const file=node("input"),label=node("label","作答照片 ");file.type="file";file.accept="image/*";label.append(file);panel.append(label);
    let sequence=0;
    async function read(url,version){
      if(!details.isConnected||version!==sequence)return;
      msg.textContent="正在本机识读作答…";panel.inert=true;
      try{
      const mime=url.startsWith("data:audio")?"audio/wav":"image/jpeg";
      const r=await call("readAnswer",{session:session.id,slot:session.cursor,mime,media:url.split(",")[1]});
      if(!details.isConnected||version!==sequence)return;
      if(!r.text){msg.textContent="没有读到清晰答案，可再拍一次、重录或手动填写。";return;}
      const applied=await apply(r.text,r.inputToken);
      msg.textContent="识读内容：「"+r.text+"」。"+(applied?"请核对后点「提交答案」。":"请在本题中选出或排好对应答案，再提交。");
      }finally{panel.inert=false;}
    }
    file.onchange=async()=>{const version=++sequence;try{if(file.files[0])await read(await chineseMedia.photo(file.files[0]),version);}catch(e){msg.textContent=e.message;}finally{file.value="";}};
    const cleanup=chineseMedia.recorder(panel,url=>{read(url,++sequence).catch(e=>msg.textContent=e.message);},s=>msg.textContent=s);
    const observer=new MutationObserver(()=>{if(!details.isConnected){cleanup();observer.disconnect();}});
    observer.observe(document.body,{childList:true,subtree:true});
  }
  return {summary,mount,mediaAnswer};
})();
