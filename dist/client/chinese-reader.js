"use strict";
function chineseReader(box,sections,{autoplay=false,rate=0.85,allowRecord=true,onSection}={}) {
  const lines=[];
  for(const section of sections){
    for(const paragraph of section.paragraphs){
      const sentences=paragraph.match(/[^。！？；!?\n]+[。！？；!?]*[”’」』]*/gu)||[];
      for(const s of sentences)if(s.trim())lines.push({text:s.trim(),title:section.title,section});
    }
  }
  if(!lines.length){box.textContent="这部分还没有可朗读的文字。";return;}
  const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const tools=node("div");tools.className="zh-tools zh-transport";
  const settings=node("div");settings.className="zh-tools";
  const list=node("div");list.className="zh-reader-lines zh-passage";list.setAttribute("aria-label","逐句原文");
  const status=node("p");status.setAttribute("aria-live","polite");
  box.append(tools,settings,status,list);
  function button(parent,name,fn,options){const b=node("button");chineseActions.set(b,name,options);b.type="button";b.className="outline";b.onclick=fn;parent.append(b);return b;}
  function field(parent,name,input){const label=node("label",name+" ");label.append(input);parent.append(label);return input;}
  function select(name,options,value){
    const s=node("select");for(const [key,label] of options)s.add(new Option(label,key));
    s.value=value;return field(settings,name,s);
  }
  let index=0,token=0,playing=false,complete=false,continuousMode=true,lastSection;
  const play=button(tools,"连续播放",()=>start(complete?0:index,true));
  const pause=button(tools,"暂停",()=>stop());
  const prev=button(tools,"上一句",()=>start(index-1,false));
  const next=button(tools,"下一句",()=>start(index+1,false));
  const speed=select("语速",[[0.72,"慢速"],[0.85,"舒缓"],[1,"标准"],[1.1,"稍快"]],rate);
  if(!speed.value)speed.value="0.85";
  const loop=select("循环方式",[["off","关闭"],["one","单句循环"],["range","选段循环"]],"off");
  const range=node("div");range.className="zh-tools";range.hidden=true;settings.after(range);
  function number(name,value){const el=node("input");el.type="number";el.min=1;el.max=lines.length;el.value=value;return field(range,name,el);}
  const first=number("从第几句",1),last=number("到第几句",lines.length);
  const rows=lines.map((line,i)=>{
    const row=node("div");row.className="zh-reader-row";
    button(row,"听第 "+(i+1)+" 句",()=>start(i,false),{compact:true,symbol:"speaker"});
    const text=node("span",line.text);row.append(text);
    if(line.title&&(!i||lines[i-1].title!==line.title))list.append(node("h3",line.title));
    list.append(row);return row;
  });
  const practice=node("details");practice.append(node("summary","跟读并回放"));
  const mic=node("div"),review=node("div");practice.append(mic,review);if(allowRecord)box.append(practice);
  let cancelRecorder;
  function resetMic(){
    cancelRecorder?.();mic.replaceChildren();review.replaceChildren();
    if(practice.open)cancelRecorder=chineseMedia.recorder(mic,url=>{
      const audio=node("audio");audio.controls=true;audio.src=url;review.replaceChildren(audio);
    },msg=>status.textContent=msg);
  }
  practice.ontoggle=()=>{if(practice.open)stop();resetMic();};
  mic.addEventListener("click",()=>{if(playing)stop();},true);
  function position(){
    pause.disabled=!playing;prev.disabled=index===0;next.disabled=index===lines.length-1;
    rows[index].setAttribute("aria-current","true");
    status.textContent="第 "+(index+1)+" / "+lines.length+" 句";
  }
  function stop(){
    token++;playing=false;chineseMedia.stop();rows[index].classList.remove("zh-speaking");
    chineseActions.set(play,"从这句继续");position();
  }
  function start(at,continuous){
    stop();complete=false;continuousMode=continuous;
    review.querySelector("audio")?.pause();
    if(practice.open && mic.querySelector("button")?.textContent==="停止录音")resetMic();
    const a=first.valueAsNumber-1,b=last.valueAsNumber-1,repeat=loop.value;
    if(repeat==="range"&&(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>=lines.length||a>b)){
      status.textContent="请填写有效的起止句号。";return;
    }
    if(repeat==="range"&&(at<a||at>b))at=a;
    if(at<0||at>=lines.length)return;
    const active=token;
    const speak=i=>{
      if(active!==token||!box.isConnected||document.hidden)return;
      if(i!==index){rows[index].removeAttribute("aria-current");rows[index].classList.remove("zh-speaking");resetMic();}
      index=i;playing=true;position();chineseActions.set(play,"重新播放本句");rows[i].classList.add("zh-speaking");
      if(lines[i].section!==lastSection){lastSection=lines[i].section;onSection?.(lastSection);}
      const bounds=list.getBoundingClientRect(),r=rows[i].getBoundingClientRect();
      if(r.top<bounds.top||r.bottom>bounds.bottom)list.scrollTop+=r.top-bounds.top;
      chineseMedia.speak(lines[i].text,Number(speed.value),err=>{
        if(active!==token||!box.isConnected)return;
        if(err){stop();status.textContent="当前读音未能播放，请重新听这一句。";return;}
        if(repeat==="one")return speak(i);
        if(repeat==="range")return speak(i===b?a:i+1);
        if(continuous&&i+1<lines.length)return speak(i+1);
        stop();complete=continuous;chineseActions.set(play,complete?"从头播放":"从这句继续");
      });
    };
    speak(at);
  }
  loop.onchange=()=>{stop();range.hidden=loop.value!=="range";};first.onchange=last.onchange=stop;
  speed.onchange=()=>{if(playing)start(index,continuousMode);};
  const visibility=()=>{if(document.hidden)stop();};
  document.addEventListener("visibilitychange",visibility);
  const observer=new MutationObserver(()=>{if(!box.isConnected){token++;cancelRecorder?.();document.removeEventListener("visibilitychange",visibility);observer.disconnect();}});
  observer.observe(document.body,{childList:true,subtree:true});
  position();if(autoplay)start(0,true);
  return {stop};
}
