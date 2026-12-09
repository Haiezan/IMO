"use strict";

function chineseQuestionReader(panel, session, account) {
  const q=session.question, key="zh-auto-read:"+account;
  const note=document.createElement("small");
  note.setAttribute("role","status");
  let stopButton, active, sequence=0;

  function add(label,symbol,action){
    const b=document.createElement("button");
    b.type="button";b.className="outline";
    chineseActions.set(b,label,{symbol});
    b.onclick=action;panel.append(b);
    return b;
  }
  function reset(){
    sequence++;
    active?.removeAttribute("aria-pressed");active=null;
    stopButton.disabled=true;note.textContent="";
  }
  function stop(){
    chineseMedia.stop();reset();
  }
  function read(b,text){
    stop();
    const id=sequence;
    active=b;b.setAttribute("aria-pressed","true");stopButton.disabled=false;
    note.textContent="正在"+b.textContent+"…";
    chineseMedia.speak(text,0.85,err=>{
      if(id!==sequence||!panel.isConnected)return;
      reset();
      if(err)note.textContent="这次没能播放，请点喇叭再试一次。";
    });
  }
  function control(label,symbol,text){
    const b=add(label,symbol,()=>read(b,text));
    return b;
  }
  let prompt=q.prompt.replace(/_{2,}|＿+|□+|[（(]\s*[)）]/gu,"空格");
  // Reading the marked character would answer a select-the-pronunciation question.
  if(q.kind==="拼音"&&/[“「][\u3400-\u9fff]+[”」]/u.test(prompt)&&/读音|读什么|怎么读|声调|正确的拼音/u.test(prompt)){
    prompt=/声调/u.test(prompt)?"看看题目中的字词，想一想它的声调。":"看看题目中的字词，想一想它的读音。";
  }
  const stem=control("朗读题目","speaker",prompt);
  if(q.audio)control("听材料","headphones",q.audio);
  if(session.passage?.length)control("读原文","book",session.passage.join("\n"));
  let autoText=prompt;
  if(q.options?.length){
    const words=(list,label)=>list.map((v,i)=>label+(i+1)+"，"+v+"。").join("");
    const left=q.pairs?.length?words(q.pairs,"待配对项"):"";
    const options=left+words(q.options,q.format==="order"?"词块":"选项");
    control("读选项","speaker",options);
    autoText+="\n"+options;
  }
  stopButton=add("停止朗读","stop",stop);stopButton.disabled=true;
  const label=document.createElement("label"),toggle=document.createElement("input");
  toggle.type="checkbox";toggle.checked=localStorage.getItem(key)==="on";
  toggle.onchange=()=>{
    localStorage.setItem(key,toggle.checked?"on":"off");
    if(toggle.checked)read(stem,autoText);else stop();
  };
  label.append(toggle,"自动读题");panel.append(label,note);
  panel.closest("section").addEventListener("zh-before-record",stop);
  if(toggle.checked)read(stem,autoText);
}
