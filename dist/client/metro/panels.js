import {areaSummary,riders} from "./life.js?v=20261229-school1";
import {announcement} from "./announcements.js?v=20261219-places1";
import {quote,accessLabel} from "./reshape.js?v=20261219-hub1";
import {ink,colors,colorNames,names} from "./plan.js?v=20261219-geo1";
import {symbol,legend} from "./icons.js?v=20261219-hub1";
import {seatPlan,trainKey,waitingFor} from "./riders.js?v=20261218-seat1";
export const button=(id,label,cls="",disabled=false)=>`<button type="button" data-m="${id}" class="${cls}" ${disabled?"disabled":""}>${label}</button>`;
export const escape=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
export const star=n=>"★".repeat(n)+"☆".repeat(3-n);
export const modes={tutorial:"新手教学",challenge:"关卡挑战",endless:"经典挑战",sandbox:"自由沙盒",city:"名城规划",daily:"每日挑战",extreme:"极限挑战",business:"城市经营"};
const labels=["学会画线与换乘","十二关，逐步解锁技巧","应对不断增长的客流","无限资金，自定义地形","探索 18 座名城","同图限时，挑战家庭榜","限额、停运与急增客流","无尽经营 · 从小镇到国际大都市"];
export function home(data){
  const last=data.saves.find(x=>!x.end),rank=data.titles.filter(t=>data.badges.includes(t)).at(-1)||data.titles[0];
  return `<div class="mc-home"><div class="mc-head"><button data-park="home">‹ 游戏乐园</button><span>${rank}</span>${button("archive","城市存档 "+data.saves.length+"/6")}</div>
    <div class="mc-poster"><div>Metro City　/　城市轨道交通</div><h1>地铁大亨</h1>
    <p>从一条线路开始，连接整座城市</p>
    ${last?button("load:"+last.slot,"继续 · "+escape(last.title)+"　→","gold"):button("tutorial","开始新手教学　→","gold")}</div>
    <div class="mc-head"><h2>选择玩法</h2>${button("medals","规划师手册")}${button("board","运营榜单")}</div>
    <div class="mc-modes">${Object.entries(modes).map(([id,title],i)=>button(id,`<i style="background:${ink(i+1)}">0${i+1}</i><strong>${title}</strong><small>${labels[i]}</small>`)).join("")}</div></div>`;
}
function cityChoices(maps,town=true){
  const names=["珠江两岸","黄浦江畔","维多利亚港","泰晤士河","滨海走廊","湖畔环城","山城穿隧","两江交汇","河湾接驳","跨江通勤","西湖绕行","密集通勤","河湾换乘","群岛联络","海湾枢纽","两岸连接","海港航线","海岸开发"];
  if(!town)maps=maps.map(m=>({...m,...m.city}));
  return `<p>${town?"选一座城市，从 4 个街区的小镇开始。启动资金 3200，配备 3 列车。每 60 秒结算补给，达标后解锁新区。国际大都市仍可继续扩张。":"按真实地名规划线路。跨水通车并完成换乘，送达 160 人，覆盖 84%。"}</p>
    <div class="mc-atlas">${maps.map(({name,water,hills=[],islands=[],core=[],landmarks},i)=>button((town?"town:":"geo:")+i,`<svg viewBox="0 0 1000 660" aria-hidden="true">
      <rect width="1000" height="660" fill="#e3edda"/>
      ${hills.map(([x,y,r])=>`<circle cx="${x}" cy="${y}" r="${r}" fill="#84b788"/>`).join("")}
      ${water.map(poly=>`<polygon fill="#72c7da" points="${poly.map(p=>p.join(",")).join(" ")}"/>`).join("")}
      ${islands.map(poly=>`<polygon fill="#dcebd2" points="${poly.map(p=>p.join(",")).join(" ")}"/>`).join("")}
      ${core.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="29" stroke="white" stroke-width="13" fill="#25475d"/>`).join("")}
      </svg><span>${name}<small>${names[i]}</small><small>${landmarks?.slice(0,2).join(" · ")||""}</small></span>`)).join("")}</div>
    <p>放大地图可看周边地名，也可在「查找」里定位。地图压缩远郊距离，站位按建设空间微调。真实地名用完后会出现原创彩蛋。</p>
    <details><summary>地图资料与许可</summary><p>地名与坐标参考 Wikidata（CC0）。河岸与岛屿根据 © ESA WorldCover project 2021 简化绘制，按 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> 使用。Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium.</p></details>`;
}

export function cityLedger(s){
  const g=s.growth||{},m=s.development,stage=g.stage||0,next=m.stages[stage+1],r=g.receipt;
  const net=s.income-s.expenses;
  const latest=s.places[g.latest];
  return `<div class="mc-growth">${button("life:city","查看街区发展")}
    <div class="mc-phases">${m.stages.map(([name],i)=>`<span class="${i<=stage?"open":""}">${name}</span>`).join("")}</div>
    <p>${next?`晋升${next[0]}需通车 ${m.served}/${next[1]} 个街区、累计送达 ${s.delivered}/${next[2]} 人，结算时服务 ≥ 55 且资金不为负。晋升加发 400 资金、1 列车和 1 节车厢。`:"已成为国际大都市。继续保持服务，向外围拓展新区。"}</p>
    <h3>新区开发 · ${m.supply} 秒后评估</h3>
    <progress value="${Math.min(m.target,m.progress)}" max="${m.target}"></progress>
    <p>本轮送达 ${m.progress}/${m.target} · 覆盖 ${s.info.cover}% · 服务 ${s.happy}<br>${m.needs.join("、")||"条件已满足，保持到下次结算"}</p>
    ${m.upcoming?`<p><b>下一区域 · ${m.upcoming.name}</b>　${m.upcoming.area}<br><small>按现有线路预计，达标后开放。虚线加号为规划位置。</small></p>`:""}
    ${latest?button("district","定位最新街区 · "+latest.name,"row primary"):""}
    ${m.plan?button("access",accessLabel(s)+" · 预览接入方案","row"):""}
    <div class="mc-numbers"><span>常住人口<b>${s.population.toLocaleString()}</b></span><span>街区<b>${s.info.size}</b></span><span>累计经营净利<b>${net}</b></span><span>可用资金<b>${s.cash}</b></span></div>
    <p>票款 ${6*s.delivered} · 租金 ${s.income-6*s.delivered} · 运营费 ${s.expenses}<br>累计补贴 ${s.subsidy} · 工程与采购 ${s.spent}</p>
    ${s.accounts.length>1?balanceChart(s.accounts):""}
    <h3>设备与补给</h3>
    <p>${r?`上次到账 ${r.grant} 资金，${r.stock.fleet} 列车、${r.stock.cars} 节车厢、1 座桥、1 技术。`:"每 60 秒发放资金、1 列车、2 节车厢、1 座桥、1 技术，并增加 1 条线路额度。"}<br>库存 ${s.fleet} 列车 · ${s.cars} 节车厢 · ${s.bridges} 座桥 · ${s.tech} 技术</p>
    <small>每人票款 6。通车的商场和换乘枢纽带来租金。国际大都市服务达到 70 时，通车且人口满 5 万的街区另付商铺租金。服务连续 10 秒低于 20 或负债超过 250 会停运。剩余资源和城市进度随存档保留。</small>
    ${s.timeline.length?`<h3>近期发展</h3>${[...s.timeline,...(g.promotions||[])].sort((a,b)=>b[0]-a[0]).slice(0,6).map(([t,name])=>`<small>第 ${1+Math.floor((390+t*10)/1440)} 天　${name}</small>`).join("")}`:""}
    </div>`;
}

export function library(key,d){
  if(key==="business")return cityChoices(d.businessMaps);
  if(key==="challenge")return `<p>首次过关 +1 积分、+1 经验，每天最多两关，超额不补发。达标获一星，服务 ≥ 80 加一星，平均候车 ≤ 18 秒且无拥堵再加一星。</p><div class="mc-levels">${d.levels.map(([name,n,,goal,cov,,cash,task],i)=>
    button("level:"+(i+1),`<b>${i+1}　${name}　<em>${star(d.stars[i+1]||0)}</em></b><small>${task} · ${goal} 人次 · 覆盖 ${cov}%</small><small>${n} 街区 · 启动资金 ${cash}</small>`)).join("")}</div>`;
  if(key==="city")return cityChoices(d.businessMaps,false);
  if(key==="sandbox")return `<div class="mc-form">
    <label>初始人口<select name="population"><option>50000</option><option selected>100000</option><option>200000</option></select></label><label>城市规模<select name="size"><option>6</option><option selected>12</option><option>24</option><option>40</option><option>60</option></select></label>
    <label>每分钟客流<select name="rate"><option>15</option><option selected>60</option><option>120</option><option>300</option></select></label>
    <label>初始车队<select name="fleet"><option>2</option><option selected>6</option><option>16</option><option>30</option></select></label>
    <label>地形<select name="terrain"><option value="river">河谷</option><option value="lake">湖泊</option><option value="plain">平原</option><option value="coast">海岸</option><option value="harbour">海港</option></select></label>
    <label>随机事件<input type="checkbox" name="events"></label></div>${button("free","创建城市","primary")}`;
  if(key==="archive")return d.saves.map(x=>button("load:"+x.slot,`${x.slot}　${x.title} · ${modes[x.mode]}${x.stage?" · "+x.stage+" · 第 "+(1+Math.floor((390+x.elapsed*10)/1440))+" 天":""}　${x.delivered} 人次　${x.end||"继续 →"}`,"row")+button("rename:"+x.slot,"重命名")+button("delete:"+x.slot,"删除","danger")).join("")||"还没有城市，试试新手教学。";
  if(key==="board")return `<h3>${d.today} · 每日挑战</h3>${d.daily.map((x,i)=>`<p>${i+1}　${escape(x.name)}${x.me?"（我）":""}　${x.score} 分</p>`).join("")||"限时 180 秒，到时或停运后上榜。"}
    <h3>经典挑战 · 家庭前十</h3>${d.board.map((x,i)=>`<p>${i+1}　${escape(x.name)}${x.me?"（我）":""}　${x.score} 分 · ${x.delivered} 人 · ${x.elapsed} 秒 · ${x.size} 个街区</p>`).join("")||"收官后自动上榜。"}
    <h3>个人最佳</h3>${Object.entries(d.best).map(([k,v])=>modes[k]+" "+v+" 分").join(" · ")||"暂无"}
    <h3>近 20 局</h3>${d.history.map(x=>`<p>${x.day}　${x.title}　${x.result}　${x.score} 分　${x.stars?star(x.stars):""}</p>`).join("")}`;
  return `<p>从居民区拉线到学校和办公区，确认后按 ▶ 发车。两线共用一站就能免费换乘。点线路可增车、改道或开快车。</p>
    ${legend()}
    <h3>称号 · 集齐 0 / 2 / 4 / 6 / 8 / 10 枚章</h3><p>${d.titles.map(t=>(d.badges.includes(t)?"✓ ":"")+t).join(" → ")}</p>
    <h3>地铁成就 · 累计送达 ${d.total} 人 · 已获 ${d.catalog.filter(t=>d.badges.includes(t)).length}/${d.catalog.length} 枚</h3><div class="mc-levels">${d.catalog.map((t,i)=>`<div><b>${d.badges.includes(t)?"✓":"○"} ${t}</b><small>${["首条线路","连接 10 站","5 座换乘站","跨水域建线","开通环线","疏解拥堵并送达 15 人","累计送达 100 万人","低负载运营 90 秒","连接超过 100 站","完成第 7 至 12 关","送达百人且每百元运送 6 人、覆盖 80%","通过高难关卡且预算非负","完成实习","累计 100 人","累计 1000 人","累计 1 万人","穿山或修水下隧道","枢纽容量达 72","完成每日挑战并送达乘客","获得三星","完成规划题","首次送达换乘乘客","超过同模式同关历史成绩"][i]}</small></div>`).join("")}</div>`;
}

export function mission(ui){
  const s=ui.s,i=s.info;
  if(s.mode==="tutorial"){
    const step=ui.draft&&!s.lesson?1:s.lesson;
    return `<b>实习 ${Math.min(step+1,10)}/10</b>　${["点青松家园，看有多少人要去星湖中心",`从 ${symbol(0)}家园拖到 ${symbol(1)}中心，松手通车`,"按 ▶ 发车，等第一批乘客到站","从中心的 ＋ 拖到南湾学校","把底部「列车」拖到彩色线路上","从中心拖过商场、公园，在火车站松手","让两条线路共用一站，自动开通换乘","点家园扩容，让队伍不再拥挤","按 ▶ 运营，早高峰送达 6 人","连接六站，送达 12 人，完成评价","实习完成"][step]}`;
  }
  if(s.mode==="daily")return `今日快线 · 还剩 ${180-s.t} 秒 · ${i.score} 分`;
  if(s.mode==="extreme")return "极限挑战 · 不能拆线或删站，列车限购，留意临时停运";
  if(s.mode==="business"){
    const m=s.development;
    return button("ledger",`${m.name} · ${m.supply} 秒后评估 · ${m.needs[0]||"可以扩张"}　›`);
  }
  if(["sandbox","endless"].includes(s.mode))return s.mode==="sandbox"?"自由沙盒 · 尽情规划，随时收官":"经典挑战 · 服务指数连续 10 秒低于 20或负债超过 250 时停运";
  return `${i.met?"✓ ":""}${s.task}　${s.delivered}/${s.goal} 人　覆盖 ${i.cover}/${s.coverage}%`;
}
function breakdown(s,groups){
  return '<div class="mc-destinations">'+groups.map(([b,n])=>
    `<div data-destination="${b}">${symbol(s.places[b].kind)}<span>${escape(s.places[b].name)}</span><b>${n} 人</b></div>`
  ).join("")+"</div>";
}

function queueDetails(s,a){
  const names=i=>escape(s.places[i].name);
  const rows=s.info.queues?.[a];
  if(!rows?.length)return breakdown(s,waitingFor(s,a));
  const blocked={closed:"车站临时关闭",noService:"附近暂无停靠班次",noAccess:"目的地附近没有停靠站",disconnected:"线路未连通或暂无可用班次"};
  return '<div class="mc-waits">'+rows.map(r=>{
    let note,accent="#00776b";
    if(!r.line){
      accent="#b42740";
      note="暂不可达 · "+blocked[r.reason];
    }else{
      accent=ink(s.lines.find(l=>l.id===r.line)?.color||r.line);
      const track=r.line+" 号线 · 往 "+names(r.toward)+" 方向";
      const status=r.reason==="transfer"?"换乘中 · "+r.ready+" 秒后到站台":
        r.reason==="walk"?"准备步行至 "+names(r.at):
        r.reason==="full"?"上一班已满 · 等下一班":"等车";
      const via=r.final?(r.off===r.dest?"":" · 从 "+names(r.off)+" 步行到达"):" · 在 "+names(r.off)+" 换乘";
      note=track+"<br>"+status+(r.reason==="walk"?"":" · 约 "+r.eta+" 秒后发车")+via;
      if(r.smart)note+="<br>正在比较其他可达班次";
    }
    return `<div data-destination="${r.dest}" style="--route:${accent}"><b>${symbol(s.places[r.dest].kind)} ${names(r.dest)} · ${r.count} 人</b>
      <small>${r.count>1?"最长":""}已等 ${r.wait} 秒</small><span>${note}</span></div>`;
  }).join("")+"</div>";
}

function walkingList(s,stop){
  const name=i=>escape(s.places[i].name);
  const walks=s.info.walks?.filter(([a,b])=>stop==null||stop===a||stop===b);
  if(!walks?.length)return "";
  return '<h3>步行接驳 · '+walks.reduce((n,w)=>n+w[5],0)+' 人</h3><div class="mc-waits">'+
    walks.map(([a,b,start,end,dest,n])=>`<div><b>${name(a)} → ${name(b)}</b>
      <span>${n} 人 · 还需 ${end-s.t} 秒 · 目的地 ${name(dest)}</span>
      <progress value="${s.t-start}" max="${end-start}"></progress></div>`).join("")+"</div>";
}

function cabins(s,t){
  const l=s.lines.find(l=>l.id===t.line);
  const rows=seatPlan(t,l.cars).map(({stops,load},j)=>{
    const free=stops.length-load;
    const places=stops.map(stop=>stop===null?'<i></i>':symbol(s.places[stop].kind)).join("");
    return `<div class="mc-cabin"><strong>第 ${j+1} 节</strong><span>${load} 人 · ${free?"空 "+free+" 位":"满座"}</span>
      <div class="mc-seats" aria-hidden="true">${places}</div></div>`;
  });
  return `<div class="mc-cabins" style="--rail:${ink(l.color||l.id)}">${rows.join("")}</div>`;
}

export function passengerBoard(s){
  const onboard=s.trains.reduce((sum,t)=>sum+t.load,0);
  const queues=s.info.waiting.map((n,i)=>({i,n})).filter(q=>q.n).sort((a,b)=>b.n-a.n);
  const stationRows=queues.map(({i,n})=>
    `<section><h3>${symbol(s.places[i].kind)} ${escape(s.places[i].name)} · ${n} 人</h3>${queueDetails(s,i)}</section>`).join("");
  const trainRows=s.trains.filter(t=>t.load).map(t=>
    `<section><h3>${t.line} 号线 · 第 ${t.number} 列 · ${t.load} 人</h3>${breakdown(s,t.destinations)}</section>`).join("");
  return `<p>第 ${s.info.date[0]} 天 ${s.info.date[1]} · 按最终目的站统计</p>${button("life:people","查看乘客画像")}
    ${walkingList(s)}<p>智能改乘累计 ${s.rerouted||0} 人次 · 等满 18 秒或遇满载后比较其他班次</p>
    <div class="mc-manifest"><div><h2>候车 ${s.info.queue} 人</h2>${stationRows||"<p>无人候车</p>"}</div>
    <div><h2>车上 ${onboard} 人</h2>${trainRows||"<p>暂无乘客</p>"}</div></div>`;
}

// Map coordinates grow downwards. The signed area determines the direction
// of the drawn stop order, independent of where the loop starts.
export function clockwise(s,l){
  let area=0;
  for(const [j,a] of l.stops.entries()){
    const p=s.places[a],q=s.places[l.stops[(j+1)%l.stops.length]];
    area+=p.x*q.y-q.x*p.y;
  }
  return Math.sign(area);
}
export function dispatchPlan(l){
  return Array.from({length:l.count},(_,i)=>l.directions?.[i]??l.directions?.[0]??1);
}
function directionLabel(s,l,sign){
  const cw=clockwise(s,l);
  if(!cw)return sign===1?"按站序":"逆站序";
  return sign===cw?"↻ 顺时针":"↺ 逆时针";
}
function dispatchControls(s,d){
  if(d.stops.length<(d.loop?3:2))return "";
  const plan=dispatchPlan(d),first=d.stops[0],last=d.stops.at(-1);
  const name=a=>escape(s.places[a].name);
  const label=sign=>d.loop?directionLabel(s,d,sign):name(sign>0?first:last)+"始发";
  const option=(sign,text,chosen)=>`<option value="${sign}" ${chosen?"selected":""}>${text}</option>`;
  const mixed=plan.some(n=>n!==plan[0]);
  const alternate=mixed&&plan.every((n,i)=>n===(i%2?-1:1));
  return `<h3>${d.loop?"环线方向":"始发方向"}</h3>
    <select class="row" data-dispatch aria-label="发车方向">
      ${[1,-1].map(sign=>option(sign,label(sign),!mixed&&sign===plan[0])).join("")}
      ${option(0,d.loop?"双向交替 · 至少 2 列":"两端交替 · 至少 2 列",alternate)}
      ${mixed&&!alternate?option("custom","逐列设置",true):""}
    </select>
    ${d.loop?`<p>${[1,-1].map(sign=>label(sign)+" · "+name(first)+" → "+name(sign===1?d.stops[1]:last)).join("<br>")}</p>`:"<p>到终点自动折返，始发端用于新发列车。</p>"}
    ${d.count>1?`<small>点下方列车可单独切换方向</small>
      ${plan.map((n,i)=>button("flip:"+i,`第 ${i+1} 列　${label(n)}`,"row")).join("")}`:""}`;
}
function trainControls(s,t){
  const l=s.lines.find(l=>l.id===t.line);
  if(!l.loop){
    const stop=announcement(s,t)?.stop;
    if(stop===l.stops[0]||stop===l.stops.at(-1))return "<small>终点站自动折返</small>";
    return button("turn",t.turn?"取消折返":t.at===t.to?"本站折返":"下一停靠站折返","row");
  }
  const target=dispatchPlan(l)[t.number-1];
  const pending=target!==t.direction;
  return `<p>当前 ${directionLabel(s,l,t.direction)}${pending?" · 到站换向":""}</p>`+
    button("turn",pending?"取消换向":"改为 "+directionLabel(s,l,-target),"row");
}

export function inspector(ui){
  const s=ui.s,i=s.info;
  if(ui.draft){
    const d=ui.draft,q=quote(s,d,ui.library.modes),id=d.id||s.nextId;
    const range=(k,label,max,min=1)=>`<label>${label}<select data-field="${k}">${Array.from({length:max-min+1},(_,j)=>`<option ${j+min===d[k]?"selected":""}>${j+min}</option>`).join("")}</select></label>`;
    const check=(k,label)=>`<label><input type="checkbox" data-field="${k}" ${d[k]?"checked":""}>${label}</label>`;
    return `<h3 style="color:${ink(d.color)}">${id} 号线 · ${d.stops.length} 站</h3><p>${button("details","‹ 回地图加站")}　点击站名移除。</p>
    <div class="mc-stops">${d.stops.length>1?button("reverse","倒排站序"):""}${d.stops.map((a,j)=>button("drop:"+j,s.places[a].name+" ×")).join("")}</div>
    ${d.stops.length>2?button("order","快速调整站序","row"):""}
    ${d.loop?dispatchControls(s,d):""}
    <div class="mc-form">
    <label>名称<input data-field="name" maxlength="12" placeholder="${id} 号线" value="${escape(d.name||"").replaceAll('"',"&quot;")}"></label>
    <label>颜色<select data-field="color" style="color:${ink(d.color)}">${Array.from({length:Math.max(colors.length,d.color)},(_,j)=>{
      const owner=s.lines.find(l=>l.id!==d.id&&l.color===j+1);
      return `<option value="${j+1}" style="color:${ink(j+1)}" ${d.color===j+1?"selected":""} ${owner?"disabled":""}>● ${colorNames[j]||"色号 "+(j+1)}${owner?" · "+owner.id+" 号线":""}</option>`;
    }).join("")}</select></label>
    <label>交通<select data-field="mode">${Object.keys(ui.library.modes).map(k=>`<option ${d.mode===k?"selected":""}>${k}</option>`).join("")}</select></label>
    <label>插站位置<select data-field="insert"><option value="-1">末尾</option>${d.stops.map((a,j)=>`<option value="${j}" ${d.insert===j?"selected":""}>${s.places[a].name}前</option>`).join("")}</select></label>
    ${range("count","列车",10)}${range("cars","编组",5)}${range("gap","间隔 / 秒",16,2)}${range("speed","速度",3)}
    ${check("loop","环线") }${check("express","大站快车")}${check("bridge","优先桥梁")}${check("peak","高峰加密")}</div>
    ${d.loop?"":dispatchControls(s,d)}
    <details><summary>纵断面 · 逐站高度</summary>${d.stops.map((a,j)=>`<label>${s.places[a].name}<select data-height="${j}">${["地下二层","地下一层","地面","高架"].map((v,k)=>`<option value="${k-2}" ${d.heights[j]===k-2?"selected":""}>${v}</option>`).join("")}</select></label>`).join("")}</details>
    <small>快车隔站停，必停首末站、枢纽、机场和火车站。跨水不用桥时修隧道。</small>
    <p>每列 ${q.capacity} 人 · 约 ${q.time} 秒/圈<br>跨水 ${q.waterworks} · 穿山 ${q.hills} · 交叉 ${q.intersections}</p>
    <p>${q.len} km · ${q.demand} 人候车 · ${q.transfer} 处免费换乘<br>用桥 ${q.bridges}/${s.mode==="sandbox"?"∞":s.bridges} · 车厢 ${Math.max(0,q.cars)}/${s.mode==="sandbox"?"∞":s.cars} · 技术 ${Math.max(0,q.tech)}/${s.mode==="sandbox"?"∞":s.tech}</p>
    ${q.error?`<small class="danger">${q.error}</small>`:""}
    <div class="mc-commit">${button("commit","确认通车 · "+q.cost,"primary",!!q.error)}${button("cancel","取消")}</div>
    ${d.id?button("remove","拆除线路","danger"):""}`;
  }
  if(ui.train){
    const t=s.trains.find(t=>trainKey(t)===ui.train);
    const call=announcement(s,t);
    if(t)return `<h3>${t.line} 号线 · 第 ${t.number} 列车</h3>
      <p>${call?escape(call.text)+" · "+t.status:"暂停服务"}</p>
      ${s.event?.name==="列车故障"&&s.event.line===t.line&&t.number===1?button("incident",s.event.relief?"备用车接班中":"查看故障 · 应急调度","row"):""}
      ${call&&ui.broadcast?button("reannounce","重听报站","row"):""}
      ${call?trainControls(s,t):""}
      <h2>车上 ${t.load} / ${t.capacity} 人</h2>
      ${t.rerouted?`<p>其中 ${t.rerouted} 人智能改乘本车</p>`:""}
      ${cabins(s,t)}
      ${riders(t.profiles)}<h3>乘客最终目的站</h3>${t.load?breakdown(s,t.destinations||[]):"<p>当前空车</p>"}
      ${button("close","返回地图","row")}`;
  }
  if(ui.stop!==null){
    const a=ui.stop,p=s.places[a],list=s.lines.filter(l=>l.stops.includes(a)),n=i.waiting[a];
    return `<h3>${symbol(p.kind)} ${p.name}</h3><small>${names[p.kind]||"自建站"} · ${p.hub?"换乘站 · 免费换乘":p.built?"普通站":"待建站"}</small>
      <p>片区人口 ${p.residents??9000} · 平均已等 ${i.delay[a]} 秒 · 换乘中 ${i.changing[a]} 人</p><h2>${n} / ${p.cap} 人</h2><p>${p.jam>28?"交通瘫痪":n>=p.cap?"严重拥堵":n>=p.cap*.75?"拥挤":n>=p.cap*.5?"繁忙":"正常"} · ${list.map(l=>l.id+" 号线").join(" / ")||"暂无线路"}</p>
      ${walkingList(s,a)}
      ${n?"<h3>候车乘客目的站</h3>"+queueDetails(s,a):"<p>当前无人候车</p>"}
      ${areaSummary(p)}${riders(s.people?.waiting[a])}
      ${s.event?.name==="车站关闭"&&s.event.stop===a?button("incident","临时关闭 · 查看应急调度","row danger"):""}
      ${s.development?.plan&&s.growth.latest===a?button("access",accessLabel(s)+" · 预览","row primary"):""}
      ${button("from","从这里画线","row primary")}
      ${s.mode!=="extreme"?list.map(l=>button("organize:"+l.id,l.id+" 号线 · 改线","row")).join(""):""}
      ${p.built?button("expand","扩容 "+s.rates.space+" 人 · "+s.rates.expansion,"row",p.cap>=120)+button("demolish","拆站","danger",list.length>0):button("build","建设车站 · "+s.rates.station,"row")}
      ${button("close","返回")}`;
  }
  return `<h3>运营概览</h3><div class="mc-numbers"><span>候车人数<b>${i.queue}</b></span><span>覆盖率<b>${i.cover}%</b></span><span>平均候车<b>${i.avgWait}s</b></span><span>载客率<b>${i.load}%</b></span></div>
    ${button("passengers","全城乘客去向","row primary")}${button("life:people","乘客与街区","row")}
    <h3>主要需求</h3>${i.flows.slice(0,4).map(([a,b,n])=>button("stop:"+a,`${s.places[a].name} → ${s.places[b].name}<b>${n}</b>`,"row flow")).join("")||"<p>暂无排队</p>"}
    <h3>在途列车 · ${s.trains.length} 列</h3>${s.trains.map(t=>button("train:"+trainKey(t),`${t.line} 线 ${t.number} 车 · ${t.load}/${t.capacity} 人 · 查看去向`,"row")).join("")}
    <h3>交通顾问</h3><p>${advisor(s)}</p>
    <h3>工程资源</h3><p>${s.mode==="sandbox"?"库存不限":"列车 "+s.fleet+"　车厢 "+s.cars+"<br>桥梁 "+s.bridges+"　技术 "+s.tech}</p>
    ${button("report","查看分析 ↗","row") }${button("guide","操作说明","row")}`;
}
export function advisor(s){
  const i=s.info,hot=i.waiting.reduce((h,n,a)=>n/s.places[a].cap>i.waiting[h]/s.places[h].cap?a:h,0);
  const lines=s.lines;
  if(i.waiting[hot]>=s.places[hot].cap*.75)return s.places[hot].name+"已有 "+i.waiting[hot]+" 人等车，试试扩容或增车。";
  const full=lines.find(l=>l.full>=3);
  if(full)return full.id+" 号线连续 "+full.full+" 站满载，可以加车厢吗？";
  const missing=s.places.find((p,a)=>!lines.some(l=>l.stops.includes(a)));
  if(missing)return missing.name+" 还没接入线路，看看客流方向。";
  const long=lines.find(l=>l.stops.length>=8);
  if(long)return long.id+" 号线长达 "+long.stops.length+" 站，考虑开行快线。";
  const empty=lines.find(l=>l.count>1&&l.crowd<.2);
  return empty?empty.id+" 号线载客不足两成，可以调车支援其他线路。":"观察下个高峰的客流方向，再决定是否加车。";
}
function balanceChart(accounts){
  const values=accounts.map(a=>a[5]),min=Math.min(...values),range=Math.max(...values)-min||1;
  const points=values.map((v,j)=>j*392/(values.length-1)+","+(74-(v-min)*70/range)).join(" ");
  return `<svg viewBox="0 0 400 78" width="100%"><polyline points="${points}" fill="none" stroke="#087ccd" stroke-width="3"/></svg>`;
}
export function report(s){
  const i=s.info,hot=i.waiting.map((n,a)=>({n,a,r:n/s.places[a].cap})).sort((a,b)=>b.r-a.r).slice(0,4);
  const curve=s.history.map((v,j)=>[j?Math.max(0,v[0]-s.history[j-1][0]):0,j?Math.max(0,v[1]-s.history[j-1][1]):0]);
  const top=Math.max(1,...curve.flat());
  return `<h2>${s.title} · ${i.score} 分　<em>${s.stars?star(s.stars):s.end}</em></h2>
    <p>${s.reason||""}　个人最佳 ${s.best||0} 分　首通积分 +${s.paid||0}</p>
    <div class="mc-numbers">${[["运营",s.t+" 秒"],["日最高",s.dailyBest+" 人"],["人口",s.population],["站 / 线 / 车",[s.places.filter(p=>p.built).length,s.lines.length,s.lines.reduce((n,l)=>n+l.count,0)].join("/")],["平均乘车",i.ride+" 秒"],["单位成本",s.delivered?(s.expenses/s.delivered).toFixed(2):"—"],["送达",s.delivered+" 人"],["平均候车",i.avgWait+" 秒"],["平均行程",i.avgTrip+" 秒"],["平均换乘",i.avgChange+" 次"],["覆盖",i.cover+"%"],["拥堵",i.congestion+"%"],["载客率",i.load+"%"],["满意度",s.happy+"%"],["建设",s.spent],["运营净收入",s.income-s.expenses],["百元运量",i.efficiency],["离队",s.lost]].map(([k,v])=>`<span>${k}<b>${v}</b></span>`).join("")}</div>
    <h3>每 8 秒 · <span style="color:#d95139">新增</span> / <span style="color:#008375">送达</span></h3>
    ${curve.length>1?`<svg viewBox="0 0 400 78" width="100%">${[0,1].map(k=>`<polyline points="${curve.map((v,j)=>j*398/(curve.length-1)+","+(74-v[k]*70/top)).join(" ")}" fill="none" stroke="${k?"#008375":"#d95139"}" stroke-width="3"/>`).join("")}</svg>`:"运营 16 秒后显示趋势。"}
    <p>票款 ${s.income}　运营成本 ${s.expenses}　补贴 ${s.subsidy}</p>
    <h3>每日收支</h3>${s.accounts.map(([day,income,cost,grant,spent,cash],j)=>{
      const prev=s.accounts[j-1]||[0,0,0,0,0];
      return `<p>第 ${day} 天 · 收 ${income+grant-prev[1]-prev[3]}　支 ${cost+spent-prev[2]-prev[4]}　余额 ${cash}</p>`;
    }).join("")||"首日结算后可看账单。"}
    <h3>城市变化</h3>${s.timeline.map(([t,name])=>t+" 秒 · "+name).join(" → ")||"尚无新区"}
    <h3>余额变化</h3>${s.accounts.length<2?"两天后显示趋势":balanceChart(s.accounts)}
    <h3>线路上车人数与票款</h3><p>${[...s.lines].sort((a,b)=>b.board-a.board).map(l=>l.id+" 号线 "+l.board+" 人 · "+(l.revenue||0)).join("　")||"暂无"}</p>
    <h3>站点负荷</h3><p>${hot.map(h=>s.places[h.a].name+" "+Math.round(h.r*100)+"%").join("　")}</p>
    <h3>调度建议</h3><p>${advisor(s)}</p><p>${hot[0].n?"优先检查"+s.places[hot[0].a].name+"，"+(hot[0].r>.7?"扩容并增加车厢。":"按客流方向补齐直达或换乘。"):"候车区畅通，留意下一个通勤高峰。"} ${i.load>75?"客座紧张，试试高峰加密。":i.load<25?"空座较多，可以把车辆调去更忙的线路。":""}</p>
    ${button("export","导出线路图") } ${button("share","分享网络")} ${s.end?(s.options?button("replay","同图再战"):"")+button("practice","继续自由建设")+button("menu","返回选城","primary"):button("finish","结束本局","danger")}`;
}
