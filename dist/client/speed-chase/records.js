import {stages,levels} from "./curriculum.js";
import {rows,keyInfo} from "./typing.js";
import {button,icon,number,stars,esc,modes,maps,inputNames} from "./ui.js";
const eventName=r=>r.challenge==="words"?"单词挑战":modes[r.mode];

const oneKey=k=>k.replaceAll(" ","␣");
export const weakKeys=keys=>Object.keys(keys).filter(k=>keys[k].errors)
  .sort((a,b)=>keys[b].errors-keys[a].errors || keys[a].correct-keys[b].correct).slice(0,6);
const stats=items=>`<div class="sc-stats">${items.map(([n,v])=>`<span>${n}<b>${esc(v)}</b></span>`).join("")}</div>`;
const sum=(a,k)=>a.reduce((n,v)=>n+v[k],0);
const ratio=(correct,wrong)=>correct+wrong?number(100*correct/(correct+wrong))+"%":"—";

function chart(history,key,label){
  const recent=history.slice(-32), top=key==="accuracy"?100:Math.max(10,...recent.map(x=>x[key]));
  const x=i=>6+i*288/Math.max(1,recent.length-1);
  const y=v=>68-v/top*61;
  return `<div><b>${label} · 最近 ${recent.length} 局</b><svg role="img" aria-label="${label}趋势" viewBox="0 0 300 79">
    <path stroke="#dae2e8" d="M0 7H300M0 38H300M0 68H300"/>
    <polyline fill="none" stroke="#146897" stroke-width="2.4" points="${recent.map((h,i)=>x(i)+","+y(h[key])).join(" ")}"/>
    ${recent.map((h,i)=>`<circle cx="${x(i)}" cy="${y(h[key])}" r="3.2" fill="#065886"><title>${h.day} · ${h[key]}</title></circle>`).join("")}
  </svg><small>${recent[0].day} — ${recent.at(-1).day}　最新 ${recent.at(-1)[key]}</small></div>`;
}
function heat(keys,touch){
  const hands={left:[],right:[]}, physical={};
  for(const [k,v] of Object.entries(keys)){
    const {key,hand}=keyInfo(k);
    hands[hand]?.push(v);
    const row=physical[key]??={correct:0,errors:0,ms:0};
    for (const field of Object.keys(row)) row[field]+=v[field];
  }
  const score=Object.values(hands).map(h=>ratio(sum(h,"correct"),sum(h,"errors")));
  return `<h3>${touch?"触屏按键准确率":`累计键位 · 左手 ${score[0]}　右手 ${score[1]}`}</h3>
  <div class="sc-heat">${rows.map(row=>`<div>${[...row].map(k=>{
    const v=physical[k];
    const tip=v?`答对 ${v.correct} · 错误 ${v.errors} · 平均 ${Math.round(v.ms/(v.correct+v.errors))} ms`:"未练习";
    return `<kbd title="${tip}" data-heat="${!v?"":v.errors/(v.correct+v.errors)>.1?"weak":"ok"}">${esc(oneKey(k))}</kbd>`;
  }).join("")}</div>`).join("")}</div>
  <p>绿色 ≥ 90%　橙色 &lt; 90%　灰色未练习。${touch?"":"悬停查看击键耗时。"}盲拼单独记错词。</p>`;
}
export function report(s,period="week") {
  const input=s.inputMode||"keyboard";
  // Local reports and the family ledger use the same UTC+8 calendar.
  const start=new Date(Date.now()+8*3600000);
  if(period==="month")start.setUTCDate(1);
  else if(period==="week")start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
  const floor=start.toISOString().slice(0,10);
  const totals=s.periods?.[period];
  const h=s.history.filter(x=>period==="all"||x.day>=(totals?.since||floor));
  const tally=key=>totals?.[key]??sum(h,key);
  const worst=weakKeys(s.keys);
  const ranks=(items)=>items.map(([k,n])=>esc(oneKey(k))+" × "+n).join("、")||"暂无";
  return `<div class="sc-row"><div class="sc-picks">${Object.entries(inputNames).map(([id,n])=>button("scope:"+id+":"+period,n,"",`aria-pressed="${id===input}"`)).join("")}</div>
    <strong>最佳 ${s.bestWpm?number(s.bestWpm)+" WPM":"—"}</strong></div>
  <div class="sc-picks">${[["week","本周"],["month","本月"],["all","最近 200 局"]].map(([id,n])=>button("report:"+id,n,"",`aria-pressed="${id===period}"`)).join("")}</div>
  ${h.length?stats([["局数",totals?.runs??h.length],["有效练习",number(tally("active")/60)+" 分"],["平均 WPM",number(tally("correct")*12/Math.max(1,tally("elapsed")))],["准确率",ratio(tally("correct"),tally("errors"))]])+
   `<div class="sc-charts">${chart(h,"wpm","速度 WPM")}${chart(h,"accuracy","准确率 %")}</div>`:"<p>这段时间还没有记录。完成一局后，来看看你的进步吧。</p>"}
   <p>按北京时间统计，逐局明细保留最近 200 局。每 5 个正确字符算一个标准词。</p>
   ${heat(s.keys,input==="touch")}
   <p>薄弱键　${ranks(worst.map(k=>[k,s.keys[k].errors]))}<br>易错组合　${ranks(weakKeys(s.pairs).map(k=>[k,s.pairs[k].errors]))}<br>
   易错单词　${ranks(Object.entries(s.missed).sort((a,b)=>b[1]-a[1]).slice(0,6))}</p>
   ${worst.length?button("targeted:"+input,inputNames[input]+"专项练习","sc-primary"):""}
   <h3>阶段掌握度</h3><div class="sc-grid">${stages.map(x=>`<span>${x.name}　${x.lessons.filter(l=>s.lessons[x.id+"-"+l.id]).length} / 3</span>`).join("")}</div>
   <h3>逐局记录</h3>${h.slice().reverse().map(x=>`<div class="sc-history">${x.day} · ${eventName(x)} · ${maps[x.map]}　${number(x.wpm)} WPM　${number(x.accuracy)}%　${stars(x.stars)}</div>`).join("")}`;
}
export function medals(s) {
  return `<h3>已解锁 ${s.achievements.filter(a=>a.day).length} / ${s.achievements.length}</h3>
    <div class="sc-badges">${s.achievements.map(a=>`<div>${icon(a.day?"medals":"lock")}<span><b>${esc(a.title)}</b>${esc(a.condition)}<small>${a.day||"未解锁"}</small></span></div>`).join("")}</div>`;
}
export function results(receipt,result,before){
  const {stats:r,unlocked,status,englishDone,englishNote,points,xp}=receipt;
  const weak=weakKeys(result.keys).map(oneKey);
  let next="";
  if(r.mode==="story" && r.won && r.level<levels.length)next="level:"+(r.level+1);
  if(r.mode==="training" && r.won){
    const remaining=stages.slice(0,status.stage).flatMap(x=>x.lessons.map(l=>[x.id,l.id])).find(([a,b])=>!status.lessons[a+"-"+b]);
    if(remaining)next="lesson:"+remaining.join(":");
  }
  return `<div class="sc-outcome">${stars(r.stars)} <h2>${esc(result.reason)}</h2>${r.mode==="race"?"第 "+r.rank+" 名　":""}${eventName(r)} · ${maps[r.map]} · ${inputNames[r.inputMode||"keyboard"]}</div>
   ${stats([["平均 WPM",r.wpm],["峰值 WPM",r.peakWpm],["准确率",r.accuracy+"%"],["最大连击",r.maxCombo],["正确 / 错误",r.correct+" / "+r.errors],["完成单词",r.words],["平均 CPM",r.cpm],["用时",number(r.elapsed)+" 秒"]])}
   <p>${status.bestWpm>before.bestWpm?"个人新纪录！":""} 上次最佳 ${before.bestWpm||"—"} WPM　·　${r.cue==="copy"?"本局薄弱键 "+esc(weak.join(" ")||"无"):"本局易错词 "+esc(Object.keys(result.missed).join("、")||"无")}<br>
   金币 +${r.coins}　·　成长积分 +${points}　·　经验 +${xp}${englishDone?"　·　教材作答 "+englishDone+" 题":""}
   ${englishNote?"<br>"+esc(englishNote):""}</p>
   ${unlocked.length?`<p class="sc-award">新成就　${esc(unlocked.join("、"))}</p>`:""}
   ${status.stage>before.stage?`<p class="sc-award">已开放第 ${status.stage} 阶段</p>`:""}
   <div class="sc-actions">${button("again","重新挑战","sc-primary")}${next?button(next,"下一关"):""}${button(r.cue==="copy"?"challenge:weak":"english","专项练习")}${button("menu","返回菜单")}</div>`;
}
