"use strict";
function chineseCharts(box,report) {
  const {learning,works}=report;
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const make=(title,description)=>{const sec=el("section");sec.className="card";sec.append(el("h3",title),el("p",description));box.append(sec);return sec;};
  function plot(sec,label,width,height){
    const c=el("canvas");c.width=width*2;c.height=height*2;c.style.width=width+"px";c.style.maxWidth="100%";c.setAttribute("role","img");c.setAttribute("aria-label",label);sec.append(c);
    const g=c.getContext("2d");g.scale(2,2);g.font="12px sans-serif";g.fillStyle="#293c35";g.strokeStyle="#427762";g.lineWidth=2;return g;
  }
  const dims=["识字","拼音","词语","句子","阅读","古诗词"],data=dims.map(k=>{const s=learning.mastery.filter(x=>x.kind===k);
    const correct=s.reduce((a,x)=>a+x.correct,0),attempts=s.reduce((a,x)=>a+x.attempts,0);
    return s.length>=3&&learning.progress.skillDays[k]>=2?Math.round(correct/attempts*100):null;});
  const radar=make("语文能力雷达图","每项至少有三项知识点、两天作答后显示正确率。");
  const g=plot(radar,dims.map((k,i)=>k+" "+(data[i]===null?"样本不足":data[i]+"%")).join("，"),330,230);
  function point(i,r){const a=Math.PI*(i/3-0.5);return [165+Math.cos(a)*r,115+Math.sin(a)*r];}
  const path=(points,close)=>{g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));if(close)g.closePath();g.stroke();};
  g.strokeStyle="#d6ded8";for(const r of [25,50,75])path(dims.map((_,i)=>point(i,r)),true);
  dims.forEach((k,i)=>{path([[165,115],point(i,75)],false);g.textAlign="center";g.fillText(k, ...point(i,94));});
  g.strokeStyle="#287351";g.fillStyle="#287351";data.forEach((v,i)=>{if(v===null)return;const [x,y]=point(i,v*.75);g.beginPath();g.arc(x,y,4,0,Math.PI*2);g.fill();
    const j=(i+1)%data.length;if(data[j]!==null)path([[x,y],point(j,data[j]*.75)],false);});
  const trend=make("近七天练习趋势","每根柱表示当天提交的练习数。");
  if(!report.days.length)trend.append(el("p","尚无作答。"));
  else{const max=Math.max(1,...report.days.map(d=>d.done)),g=plot(trend,report.days.map(d=>d.day+" "+d.done+" 题").join("，"),420,130);
    report.days.forEach((d,i)=>{const x=10+i*(400/report.days.length),h=d.done*85/max;g.fillStyle="#6d907a";g.fillRect(x,102-h,24,h);g.fillStyle="#293c35";g.fillText(d.done,x,95-h);g.fillText(d.day.slice(5),x,122);});}
  const heat=make("知识点掌握热力图","颜色由浅到深表示复习阶段，可点开查看记录。");
  for(const s of learning.mastery){const d=el("details"),t=el("summary",s.skill);d.className="zh-heat";d.style.borderLeftColor=["#d3c9a8","#c8cdad","#afc2a5","#88ad91","#5a9376","#357753"][s.stage];
    d.append(t,el("p",s.correct+" / "+s.attempts+" 次答对 · 下次复习 "+s.due));heat.append(d);}
  if(!learning.mastery.length)heat.append(el("p","完成练习后生成。"));
  const vocab=make("汉字积累成长曲线","以多日独立达标的不同汉字计数。");
  let n=0;const entries=learning.progress.vocabulary.filter(v=>v.kind==="汉字").map(v=>[v.day,n+=v.n]);
  if(entries.length){const g=plot(vocab,entries.map(([d,n])=>d+" "+n+" 字").join("，"),390,110);g.beginPath();entries.forEach(([d,y],i)=>{const x=15+i*350/Math.max(entries.length-1,1),h=95-75*y/n;i?g.lineTo(x,h):g.moveTo(x,h);g.fillText(y,x,h-4);});g.stroke();}
  vocab.append(el("p","已达标 "+n+" 个汉字。"));
  const timeline=make("阅读与写作时间轴","按最近保存的作品排列。");
  for(const w of works)timeline.append(el("p",w.day+"　"+w.title+" · "+w.stage+" · 第 "+w.version+" 版"));
  if(!works.length)timeline.append(el("p","尚无作品。"));
}
