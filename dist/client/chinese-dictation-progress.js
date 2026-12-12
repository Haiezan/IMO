"use strict";

// Only the current group's answers and strokes are retained. A photo stays in the picker.
function chineseDictationGroupSize(method,review){
  return method==="键盘输入"&&!review?50:20;
}

function chineseDictationDraft(account,book){
  const key="atlas-account:"+account+":zh-dictation-v1:"+book.id+":"+book.revision;
  let raw;
  const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=100);
  const validStroke=line=>Array.isArray(line)&&line.length<=256&&line.every(validPoint);
  const validGrid=lines=>Array.isArray(lines)&&lines.length<=64&&lines.every(validStroke);
  function validInk(d,count){
    return Array.isArray(d.ink)&&d.ink.length===count&&d.ink.every((row,i)=>
      Array.isArray(row)&&row.length===Array.from(d.order[d.offset+i]).length&&row.every(validGrid));
  }
  function read(){
    try{
      raw=localStorage.getItem(key);
      if(!raw)return null;
      const d=JSON.parse(raw);
      if(!d?.source||!Array.isArray(d.order)||!d.order.length||
         !["键盘输入","纸笔拍照","田字格手写"].includes(d.method))return null;
      const groupSize=chineseDictationGroupSize(d.method,d.source.review);
      const count=Math.min(d.order.length-d.offset,groupSize);
      const validIndex=i=>Number.isInteger(i)&&i>=0&&i<count;
      if(!d.order.every(t=>typeof t==="string"&&t.length>0)||
          new Set(d.order).size!==d.order.length||!Number.isInteger(d.offset)||d.offset<0||d.offset%groupSize||
          !validIndex(d.index)||![10,20,30].includes(d.gap)||
          typeof d.request!=="string"||!/^[0-9-]{1,64}$/.test(d.request)||
          !Array.isArray(d.answers)||d.answers.length!==count||
          !d.answers.every(s=>typeof s==="string"&&s.length<=32)||
          ![d.checked,d.hinted,d.skipped].every(a=>Array.isArray(a)&&a.every(validIndex))||
          (d.checked.length&&d.method!=="键盘输入")||(d.upload&&d.method!=="纸笔拍照"))return null;
      if(d.method==="田字格手写"&&!validInk(d,count))return null;
      return d;
    }catch{return null;}
  }
  // A stale tab must never replace or clear progress saved in another tab.
  function write(value){
    try{
      if(localStorage.getItem(key)!==raw)return "其他页面已更新听写进度。请从语文首页重新进入。";
      const next=value?JSON.stringify(value):null;
      if(next===null)localStorage.removeItem(key);
      else localStorage.setItem(key,next);
      raw=next;
      return "";
    }catch{return "浏览器无法保存听写进度，请在离开前交卷。";}
  }
  return {read,write};
}

function chineseDictationPending(ui){
  const {draft,host,btn,node,resume}=ui,saved=draft.read();
  if(!saved)return;
  const bar=node("div"),label=node("div");
  bar.className="zh-dict-pending eng-session atlas-line";
  label.append(node("strong","上次听写 · "+saved.method),node("small",
    saved.upload?"待拍照交卷，需重新选择照片":"第 "+(saved.offset+saved.index+1)+" 题，共 "+saved.order.length+" 题"));
  bar.append(label);
  btn(bar,"继续听写",resume,"play").className="primary";
  btn(bar,"放弃本轮",()=>{
    if(!confirm("放弃本轮未交卷的听写进度？已保存的记录会保留。"))return;
    const error=draft.write(null);
    if(error)throw Error(error);
    bar.remove();
  },"trash").className="textbtn";
  host.append(bar);
}
