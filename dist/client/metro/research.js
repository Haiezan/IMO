function suggestion(s,rank,available){
  const jam=s.places.some(p=>p.jam);
  const choices=[
    [24,s.event?.name==="列车故障"&&!s.event.expedited,"降低加急维修费用"],
    [25,["暴雨限速","线路维修"].includes(s.event?.name),"减少本次限速影响"],
    [3,jam,"站台已满，增加候车空间"],
    [10,jam,"站台已满，降低扩容成本"],
    [12,s.info.changing.some(Boolean),rank(12)?"增加换乘站候车空间":"让换乘乘客优先上车"],
    [2,s.info.hubs,"改善换乘体验"],
    [5,s.expenses>s.income,"运营费高于收入，先节省开支"],
    [0,true,"每节车厢都能多载客"],
    [4,s.lines.some(l=>l.count>1),"多车线路可以加密发车"],
    [21,s.lines.some(l=>l.express),"提升快车运力"],
    [22,!s.lines.length,"降低开局建站成本"],
    [8,true,"提升全网列车速度"],
    [1,true,"继续提升列车速度"],
    [26,true,"节省新线路造价"]
  ];
  const valid=choices.filter(([k,when])=>when&&available(k));
  return valid.find(([k])=>!rank(k))??valid[0];
}

function impact(s,k,rank,items){
  const lines=s.lines,count=test=>lines.filter(test).length;
  const level=rank(k),values=items[k][3],max=values.length-1;
  const delta=level===max?values[level]-values[0]:values[level+1]-values[level];
  const when=level===max?"累计":level?"本次升级":"研发后";
  switch(k){
    case 0:case 21:{
      const cars=lines.reduce((n,l)=>n+(k===0||l.express?l.count*l.cars:0),0);
      return cars?`${when}，${cars} 节车厢共增加 ${cars*delta} 个座位`:k===0?"新旧列车均可增座":"适用于大站快车和机场快线";
    }
    case 1:case 8:{
      const other=k===1?8:1;
      const bonus=items[other][3][rank(other)]+values[Math.min(level+1,max)];
      return `两项提速可叠加，${when}常速合计 +${bonus}`;
    }
    case 2:case 12:return s.info.hubs?`全城 ${s.info.hubs} 座换乘站适用`:"两条线路共站即可免费换乘";
    case 3:return `${when}，全城 ${s.places.length} 个站点共增加 ${delta*s.places.length} 个候车位，后建站也生效`;
    case 4:return "最短 2 秒，与高峰加密取较短间隔";
    case 5:return "每 5 秒结算一次，折后取整";
    case 6:return "按新建穿山区间计费，缆车除外";
    case 7:case 17:return rank(17)||k===17?"水下隧道升到 2、3 级后，海底隧道每段再减 5、10":"已建隧道不返还费用";
    case 9:return "超库存采购仍需每列另付 120";
    case 10:case 23:return `当前每次扩容 ${s.rates.space} 人，花费 ${s.rates.expansion}`;
    case 11:return "已出发乘客的耐心保持不变";
    case 13:{
      const threshold=values[Math.min(level+1,max)];
      return `每 6 秒检查一次，现有 ${count(l=>s.info.waiting[l.stops[0]]>=threshold)} 条线满足 ${threshold} 人条件，间隔缩至 2 秒`;
    }
    case 14:return "早晚高峰自动加密，提速可与列车技术叠加";
    case 15:return `适用于往返线路，当前共 ${count(l=>!l.loop)} 条`;
    case 16:case 18:return "按新建区间两端的层数分别计费";
    case 19:return "每 6 秒检查一次，线路载客率超过 70% 时增席";
    case 20:return "加挂车厢和拆线补车均可享受优惠";
    case 22:return "适用于独立设站和建线时自动设站";
    case 24:return "故障加急可将剩余维修时间缩短至约三分之一";
    case 25:return "从列车进入下一个限速区间起生效";
    case 26:return "其他交通方式按基础造价乘施工系数，分段向上取整";
    case 27:return "可在距离更短的两站之间修建高架或地下线";
  }
}

export function researchPanel(s,library,selected,busy,button,lastResearch){
  const {research:items,researchRules:{costs,requires,branches}}=library;
  const max=costs.length,free=s.mode==="sandbox";
  const rank=k=>s.researchLevels?.[k]??Number(s.research.includes(k));
  const locked=k=>k in requires&&!rank(requires[k]);
  const available=k=>rank(k)<max&&!locked(k);
  const affordable=k=>free||s.cash>=costs[rank(k)][0]&&s.tech>=costs[rank(k)][1];
  const recommended=suggestion(s,rank,k=>available(k)&&affordable(k))??suggestion(s,rank,available);
  const first=ids=>ids.find(k=>available(k)&&!rank(k))??ids.find(available)??ids[0];
  const current=selected??recommended?.[0]??first(items.map((_,k)=>k));
  const level=rank(current),full=level===max,parent=requires[current];
  const group=branches.findIndex(([,roots])=>roots.includes(parent??current));
  const total=ids=>ids.reduce((sum,id)=>sum+rank(id),0);
  const tabs=branches.map(([name,roots],i)=>{
    const ids=roots.flatMap(id=>[id,id+1]);
    return `<button type="button" data-m="topic:${first(ids)}" aria-pressed="${group===i}">${name}<span>${total(ids)}/${ids.length*max}</span></button>`;
  }).join("");
  const node=id=>{
    const n=rank(id);
    const state=n===max?"✓ 满级":locked(id)?"待解锁":n?n+" 级":affordable(id)?"可研发":"待补给";
    return `<button type="button" data-m="tech:${id}" aria-pressed="${id===current}" class="${n?"learned":locked(id)?"locked":""}">
      <b>${items[id][0]}</b><span>${state}</span></button>`;
  };
  const rows=branches[group][1].map(id=>`<div class="mc-branch${rank(id)?" open":""}">${node(id)}
    <svg viewBox="0 0 36 16" aria-hidden="true"><path d="M0 8h33m-6-6 6 6-6 6"/></svg>${node(id+1)}</div>`).join("");
  const [title,measure,unit,values]=items[current];
  const combined=current===7&&rank(17)>0||current===17&&rank(7)>1;
  const tiers=costs.map((_,i)=>{
    const n=i+1,state=n<=level?"earned":n===level+1&&!locked(current)?"next":"";
    let effect=values[n]===0?"开启":values[n]+unit;
    if(combined)effect=current===7?items[17][3][rank(17)]-5*i:values[n]-5*(rank(7)-1);
    return `<div class="${state}"><span>${n<=level?"✓ ":""}${n} 级</span><b>${effect}</b></div>`;
  }).join("");
  let hint="",action="";
  if(full){
    hint="已达最高等级";
    if(parent==null&&rank(current+1)<max)action=button("tech:"+(current+1),"查看"+items[current+1][0]+" →");
  }else if(locked(current)){
    hint="前置技术达到 1 级即可解锁";
    action=button("tech:"+parent,"查看"+items[parent][0]);
  }else{
    const [cash,tech]=costs[level],missing=[];
    if(s.cash<cash)missing.push(`${cash-s.cash} 资金`);
    if(s.tech<tech)missing.push(`${tech-s.tech} 技术`);
    const verb=level?"升至 "+(level+1)+" 级":"研发";
    hint=free?"沙盒资源不限":missing.length?`还差 ${missing.join("、")}，${60-s.t%60} 秒后补给`:
      `${level?"升级":"研发"}后剩 ${s.cash-cash} 资金 · ${s.tech-tech} 技术`;
    const label=busy?"正在同步…":free?"免费"+verb:`${verb} · ${cash} 资金 + ${tech} 技术`;
    action=`<button type="button" data-m="develop:${current}" data-level="${level+1}" class="primary" ${busy||!free&&missing.length?"disabled":""}>${label}</button>`;
  }
  const undo=s.canUndo&&lastResearch===current?button("undoResearch:"+current,level>1?"撤回本次升级":"撤回本次研发","mc-lab-undo",busy):"";
  const count=total(s.research),limit=items.length*max;
  const tip=count===limit?"全城技术已全部满级":recommended?
    button("tech:"+recommended[0],`建议 · ${items[recommended[0]][0]}　${recommended[2]} ›`,"mc-suggestion"):"左侧技术达到 1 级即可解锁右侧技术";
  return `<div class="mc-lab">
    <div class="mc-lab-total"><div>已研发 <b>${s.research.length} / ${items.length}</b></div>
      <strong>${free?"沙盒 · 资源不限":`资金 ${s.cash}　技术 ${s.tech}`}</strong>
      <div class="mc-lab-progress"><progress max="${limit}" value="${count}" aria-label="研发进度"></progress>总等级 ${count} / ${limit}</div></div>
    <div class="mc-topics">${tabs}</div>
    <div class="mc-branches">${rows}</div>
    <section aria-live="polite"><div class="mc-lab-title"><h3>${title}</h3><strong>${level?level+" 级已生效":locked(current)?"待解锁":"未研发"}</strong>${undo}</div>
      <div>${combined?"叠加两项技术后，每段涉水隧道费用":measure}</div><div class="mc-tiers">${tiers}</div><small>${impact(s,current,rank,items)}</small>
      <div class="mc-lab-action"><strong>${hint}</strong>${action}</div>
    </section><div class="mc-lab-tip">${tip}</div></div>`;
}
