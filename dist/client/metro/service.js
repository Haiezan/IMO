import {button,escape} from "./panels.js?v=20261219-hub1";

export function serviceMeter(s){
  if(!s.serviceRisks||s.end)return `<span>服务 <b>${s.happy}%</b></span>`;
  const urgent=s.happy<20, warn=s.happy<55;
  const label=urgent?` · 剩 ${10-s.critical} 秒`:"";
  return button("service",`${warn?"! ":""}服务 <b>${s.happy}%${label}</b>`,"mc-service "+(urgent?"urgent":warn?"warn":""));
}

function reasons(s,loss){
  const rows=[],checks=loss.checks;
  for(const [i,cost] of loss.jams){
    rows.push(`${escape(s.places[i].name)}连续满员 · −${cost}`);
  }
  if(loss.noLines)rows.push("运营超过 75 秒，尚无线路 · −1");
  if(loss.loss)rows.push(`累计离队 ${loss.loss[0]} / ${loss.loss[1]} 人，超过 34% · −1`);
  const issues=[];
  if(checks.wait!=null)issues.push(`站台平均已等 ${checks.wait} 秒，超过 46 秒`);
  if(checks.cover!=null)issues.push(`覆盖率 ${checks.cover}%，低于 40%`);
  if(checks.delivery)issues.push(`送达 ${checks.delivery[0]} / ${checks.delivery[1]} 人（不含候车），低于 40%`);
  if(issues.length)rows.push(issues.join("、")+" · 每 5 秒检查，合计 −2");
  return rows.map(x=>`<li>${x}</li>`).join("");
}

function station(s,i,cost){
  const p=s.places[i],n=s.info.waiting[i],full=n>=p.cap;
  const lines=s.lines.filter(l=>l.stops.includes(i)).map(l=>l.id+" 号线");
  const closed=s.event?.name==="车站关闭"&&s.event.stop===i;
  const advice=closed?"临时封站，先在邻站安排接驳":
    !s.lines.length?"从这里画线，至少连接两个街区":
    s.serviceRisks.unserved?.includes(i)?"接入普通线路或调整快线停靠站":
    !lines.length?"从这里画线接入现有路网":
    full&&p.cap<120?"扩容站台，给途经线路加车":"加派列车或增挂车厢，缩短候车时间";
  const badge=cost?`每秒 −${cost}`:full?"尚未扣分":"查看";
  return button("serviceStop:"+i,`<span><strong>${escape(p.name)}</strong> · ${n}/${p.cap} 人
    <small>${full?"连续满员 "+p.jam+" 秒":"平均已等 "+s.info.delay[i]+" 秒"}${lines.length?" · "+lines.join("、"):""}</small>
    <small>${advice}</small></span><span>${badge} ›</span>`,"row mc-service-stop"+(cost?" penalty":""));
}

export function servicePanel(s,automatic){
  const last=s.serviceLoss,risks=s.serviceRisks,urgent=s.happy<20;
  const costs=new Map(risks.jams),wait=s.info.waiting;
  const full=s.places.map((_,i)=>i).filter(i=>wait[i]>=s.places[i].cap)
    .sort((a,b)=>(costs.get(b)||0)-(costs.get(a)||0)||s.places[b].jam-s.places[a].jam||wait[b]-wait[a]);
  const suggestions=[];
  if(risks.noLines||risks.checks.cover!=null)suggestions.push(`连接未通车街区，把覆盖率从 ${s.info.cover}% 提升至至少 40%。`);
  if(risks.loss)suggestions.push("离队率按全局累计。先疏散久候乘客，减少新增离队，比例回落需要时间。");
  if(risks.checks.delivery)suggestions.push("查看乘客目的地，补齐断开的线路，让线路共用车站即可免费换乘。");
  if(risks.checks.wait!=null&&s.lines.length)suggestions.push("优先给久候站点加车，检查快线是否跳过该站。");
  const targets=new Set(full);
  if(!full.length&&risks.points){
    const longest=wait.map((_,i)=>i).filter(i=>wait[i]).sort((a,b)=>s.info.delay[b]-s.info.delay[a]);
    for(const i of [...(risks.unserved||[]).slice(0,2),...longest.slice(0,2)])targets.add(i);
  }
  const remaining=10-s.critical;
  const status=urgent?`已连续 ${s.critical} 秒低于 20。若未恢复至 20，再过 ${remaining} 个模拟秒将停运。`+
    (s.happy+remaining<20?"按每秒最多恢复 1 点计算，本次已来不及恢复到 20。":
      s.serviceRescue===s.t&&risks.points?"下一秒若再次扣掉同样的分数，就来不及恢复了。请先处理扣分原因。":"请先处理扣分原因，再按 1× 继续。"):
    "服务连续 10 个模拟秒低于 20 会停运。暂停时不计时。";
  const history=last?`<h3>最近扣分 · ${last.t===s.t?"本秒":(s.t-last.t)+" 秒前"} · −${last.points}</h3>
    <ul>${reasons(s,last)}</ul>`:"<p>暂无扣分明细，以下为当前站况。</p>";
  const advice=!risks.points&&!full.length?"当前未发现扣分原因。"+(s.happy<55?"保持畅通，恢复运营后每秒回升 1 点，直到 55。":""):
    full.length?"点站名定位并打开详情。候车人数低于容量后，该站立即停止扣分。":"";
  return `<section class="mc-service-panel${urgent?" urgent":""}">
    <div class="mc-service-summary" role="alert"><strong>${s.happy}<small>/ 100</small></strong>
      <div><b>${automatic?"已自动暂停":"已暂停"} · ${urgent?"停运倒计时已冻结":s.happy<=40?"服务偏低":"服务指数"}</b><div>${status}</div></div>
    </div>
    ${history}
    <h3>当前站况 · ${full.length} 站满员</h3>
    ${advice?"<p>"+advice+"</p>":""}
    ${suggestions.map(x=>"<p>"+x+"</p>").join("")}
    ${[...targets].map(i=>station(s,i,costs.get(i))).join("")}
    <div class="mc-service-actions">${button("dismiss","回地图处理","primary")}
      <small>调整后按 ▶ 继续运营。${urgent?"低于 20 时限速 1×。":""}</small></div>
  </section>`;
}
