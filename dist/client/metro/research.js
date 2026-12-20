// Each branch starts at a basic technology. The server supplies its prerequisite edges.
const branches=[["列车",[0,8]],["车站",[2,10,12]],["调度",[4,14]],["工程",[6,16,18]]];

function suggestion(s,available){
  const choices=[
    [3,s.places.some(p=>p.jam),"站台已满，先增加候车空间"],
    [10,s.places.some(p=>p.jam),"站台已满，降低扩容成本"],
    [12,s.info.changing.some(Boolean),"有乘客正在换乘，让他们先上车"],
    [2,s.info.hubs,"已有换乘站，缩短换乘等待"],
    [5,s.expenses>s.income,"运营费高于收入，先节省开支"],
    [0,true,"每节车厢都能多载客"],
    [4,s.lines.some(l=>l.count>1),"多车线路可以加密发车"],
    [8,true,"提升全网列车速度"],
    [1,true,"继续提升列车速度"]
  ];
  return choices.find(([k,when])=>when&&available(k));
}

function impact(s,k){
  const lines=s.lines,has=id=>s.research.includes(id);
  const count=test=>lines.filter(test).length;
  const cars=lines.reduce((n,l)=>n+l.count*l.cars,0);
  switch(k){
    case 0:return cars?`全网 ${cars} 节车厢，共增加 ${cars*3} 个座位`:"普通地铁每节可坐 11 人";
    case 1:case 8:return `两项提速可叠加，常速下合计 +${(has(1)||k===1?30:0)+(has(8)||k===8?15:0)}`;
    case 2:case 12:return s.info.hubs?`全城 ${s.info.hubs} 座换乘站适用`:"让两条线路共用车站即可免费换乘";
    case 3:return `全城现有 ${s.places.length} 个站点，共增加 ${12*s.places.length} 个候车位`;
    case 4:return "与高峰加密不叠加，实际发车还取决于列车数量";
    case 5:return "每 5 秒结算一次，例如运营费 20 降至 15";
    case 6:return "每个新建穿山区间节省 90，缆车除外";
    case 7:return has(17)?"已有海底隧道，仍为 45，不会再降价":"每个新建涉水隧道节省 95";
    case 9:return "投运费 115 降至 80，超库存采购仍需另付 120";
    case 10:return "每次增加 16 个候车位，节省 35";
    case 11:return "已有乘客的等待时限保持不变";
    case 13:return `每 6 秒检查一次，当前有 ${count(l=>s.info.waiting[l.stops[0]]>=6)} 条线路达到条件`;
    case 14:return has(4)?"已启用精准调度，间隔不会再次减半":"早晚高峰间隔减半，未手动开启的线路也生效";
    case 15:return `适用于往返线路，当前共 ${count(l=>!l.loop)} 条`;
    case 16:case 18:return "按区间两端分别计费，新建每层节省 17";
    case 17:return `新建涉水隧道每段只需 45，与水下隧道优惠取低价`;
    case 19:return "每 6 秒检查一次，线路载客率超过 70% 时增席";
  }
}

export function researchPanel(s,library,selected,busy,button,lastResearch){
  const {research:items,researchRules:{cash,tech,requires}}=library;
  const done=k=>s.research.includes(k),locked=k=>k in requires&&!done(requires[k]);
  const available=k=>!done(k)&&!locked(k);
  const free=s.mode==="sandbox",missing=[];
  if(!free&&s.cash<cash)missing.push(`${cash-s.cash} 资金`);
  if(!free&&s.tech<tech)missing.push(`${tech-s.tech} 技术`);
  const recommended=suggestion(s,available);
  const current=selected??recommended?.[0]??Math.max(0,items.findIndex((_,j)=>available(j)));
  const nextOf=id=>items.findIndex((_,j)=>requires[j]===id);
  const group=branches.findIndex(([,roots])=>roots.some(id=>id===current||id===requires[current]));
  const tabs=branches.map(([name,roots],i)=>{
    const ids=roots.flatMap(id=>[id,nextOf(id)]);
    const first=ids.find(available)??ids[0];
    return `<button type="button" data-m="topic:${first}" aria-pressed="${group===i}">${name}<span>${ids.filter(done).length}/${ids.length}</span></button>`;
  }).join("");
  const node=id=>{
    const state=done(id)?"✓ 已生效":locked(id)?"待解锁":missing.length?"待补给":"可研发";
    return `<button type="button" data-m="tech:${id}" aria-pressed="${id===current}" class="${done(id)?"learned":locked(id)?"locked":""}">
      <b>${items[id][0]}</b><span>${state}</span></button>`;
  };
  const rows=branches[group][1].map(id=>`<div class="mc-branch${done(id)?" open":""}">${node(id)}
    <svg viewBox="0 0 36 16" aria-hidden="true"><path d="M0 8h33m-6-6 6 6-6 6"/></svg>${node(nextOf(id))}</div>`).join("");
  const next=nextOf(current),parent=requires[current];
  let hint="",action="";
  if(done(current)){
    hint="✓ 已生效";
    if(s.canUndo&&lastResearch===current)hint+=button("undoResearch:"+current,"撤回本次研发","mc-lab-undo",busy);
    if(next>=0&&!done(next))action=button("tech:"+next,"查看"+items[next][0]+" →");
  }else if(locked(current)){
    hint="先完成前置技术";
    action=button("tech:"+parent,"查看"+items[parent][0]);
  }else{
    hint=free?"沙盒资源不限":missing.length?`还差 ${missing.join("、")}，继续运营 ${60-s.t%60} 秒后补给`:
      `研发后剩 ${s.cash-cash} 资金 · ${s.tech-tech} 技术`;
    action=button("develop:"+current,busy?"正在同步…":free?"免费研发":`研发 · ${cash} 资金 + ${tech} 技术`,"primary",busy||!!missing.length);
  }
  const count=s.research.length;
  const tip=count===items.length?"全城技术已全部研发":recommended?
    button("tech:"+recommended[0],`建议 · ${items[recommended[0]][0]}　${recommended[2]} ›`,"mc-suggestion"):"先选左侧技术，再解锁右侧技术";
  return `<div class="mc-lab">
    <div class="mc-lab-total"><div>已研发 <b>${count} / ${items.length}</b></div>
      <strong>${free?"沙盒 · 资源不限":`资金 ${s.cash}　技术 ${s.tech}`}</strong>
      <progress max="${items.length}" value="${count}" aria-label="研发进度"></progress></div>
    <div class="mc-topics">${tabs}</div>
    <div class="mc-branches">${rows}</div>
    <section aria-live="polite"><h3>${items[current][0]}</h3>
      <div>${items[current][1]}</div><small>${impact(s,current)}</small>
      <div class="mc-lab-action"><strong>${hint}</strong>${action}</div>
    </section><div class="mc-lab-tip">${tip}</div></div>`;
}
