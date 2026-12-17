import {ink,quote,names,symbols} from "./plan.js?v=20261217-metro1";
export const button=(id,label,cls="",disabled=false)=>`<button type="button" data-m="${id}" class="${cls}" ${disabled?"disabled":""}>${label}</button>`;
export const escape=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
export const star=n=>"★".repeat(n)+"☆".repeat(3-n);
export const modes={tutorial:"新手教学",challenge:"关卡挑战",endless:"无尽运营",sandbox:"自由沙盒",city:"城市挑战"};
const labels=["学会画线与换乘","十座城市，十种难题","应对不断增长的客流","无限资金，自定义地形","重新规划四座名城"];
export function home(data){
  const last=data.saves.find(x=>!x.end),rank=data.titles.filter(t=>data.badges.includes(t)).at(-1)||data.titles[0];
  return `<div class="mc-home"><div class="mc-head"><button data-park="home">‹ 游戏乐园</button><span>${rank}</span>${button("archive","城市存档 "+data.saves.length+"/6")}</div>
    <div class="mc-poster"><div>METRO CITY　/　城市轨道交通</div><h1>地铁之城</h1>
    <p>从第一座车站开始，连接整座城市。</p>
    ${last?button("load:"+last.slot,"继续 · "+last.title+"　→","gold"):button("tutorial","开始新手教学　→","gold")}</div>
    <div class="mc-head"><h2>选择玩法</h2>${button("medals","规划师手册")}${button("board","运营榜单")}</div>
    <div class="mc-modes">${Object.entries(modes).map(([id,title],i)=>button(id,`<i style="background:${ink(i+1)}">0${i+1}</i><strong>${title}</strong><small>${labels[i]}</small>`)).join("")}</div></div>`;
}
export function library(key,d){
  if(key==="challenge")return `<p>每关首次通关 +1 积分、+1 经验，每天最多两关，超额不补发。</p><div class="mc-levels">${d.levels.map(([name,n,,goal,cov,,cash,task],i)=>
    button("level:"+(i+1),`<b>${i+1}　${name}　<em>${star(d.stars[i+1]||0)}</em></b><small>${task} · ${goal} 人次 · 覆盖 ${cov}%</small><small>${n} 街区 · 启动资金 ${cash}</small>`)).join("")}</div>`;
  if(key==="city")return `<p>原创地理示意图 · 跨水通车并完成换乘，送达 160 人，覆盖 84%。</p>${d.cities.map((name,i)=>button("geo:"+i,name+"　"+["珠江两岸","黄浦江畔","维多利亚港","泰晤士河"][i])).join(" ")}`;
  if(key==="sandbox")return `<div class="mc-form">
    <label>城市规模<select name="size"><option>6</option><option selected>12</option><option>24</option><option>40</option><option>60</option></select></label>
    <label>每分钟客流<select name="rate"><option>15</option><option selected>60</option><option>120</option><option>300</option></select></label>
    <label>初始车队<select name="fleet"><option>2</option><option selected>6</option><option>16</option><option>30</option></select></label>
    <label>地形<select name="terrain"><option value="river">河谷</option><option value="lake">湖泊</option><option value="plain">平原</option><option value="coast">海岸</option><option value="harbour">海港</option></select></label>
    <label>随机事件<input type="checkbox" name="events"></label></div>${button("free","创建城市","primary")}`;
  if(key==="archive")return d.saves.map(x=>button("load:"+x.slot,`${x.slot}　${x.title} · ${modes[x.mode]}　${x.delivered} 人次　${x.end||"继续 →"}`,"row")).join("")||"还没有城市，试试新手教学。";
  if(key==="board")return `<h3>无尽模式 · 家庭前十</h3>${d.board.map((x,i)=>`<p>${i+1}　${escape(x.name)}${x.me?"（我）":""}　${x.score} 分 · ${x.delivered} 人 · ${x.elapsed} 秒 · ${x.size} 个街区</p>`).join("")||"收官后自动上榜。"}
    <h3>个人最佳</h3>${Object.entries(d.best).map(([k,v])=>modes[k]+" "+v+" 分").join(" · ")||"暂无"}
    <h3>近 20 局</h3>${d.history.map(x=>`<p>${x.day}　${x.title}　${x.result}　${x.score} 分　${x.stars?star(x.stars):""}</p>`).join("")}`;
  return `<p>从居民区拉线到学校和办公区，确认后按 ▶ 发车。两线共站后点车站，开通换乘。点线路可增车、改道或开快车。</p>
    <p>${names.map((n,i)=>symbols[i]+n).join("　")}</p>
    <h3>称号 · 集齐 0 / 2 / 4 / 6 / 8 / 10 枚章</h3><p>${d.titles.map(t=>(d.badges.includes(t)?"✓ ":"")+t).join(" → ")}</p>
    <h3>地铁成就</h3><div class="mc-levels">${d.catalog.map((t,i)=>`<div><b>${d.badges.includes(t)?"✓":"○"} ${t}</b><small>${["首条线路","连接 10 站","5 座换乘站","跨水域建线","开通环线","疏解拥堵并送达 15 人","累计送达 100 万人","低负载运营 90 秒","连接超过 100 站","完成第 7 至 10 关","送达百人且每百元运送 6 人、覆盖 80%","通过高难关卡且预算非负"][i]}</small></div>`).join("")}</div>`;
}

export function mission(ui){
  const s=ui.s,i=s.info;
  if(s.mode==="tutorial"){
    const step=s.lesson===0&&ui.draft?.stops.length>=2?1:s.lesson;
    return `<b>实习 ${Math.min(step+1,8)}/8</b>　${["选「画线」或「新建线路」，连接 ● 家园和 ▲ 中心","在方案中点「确认通车」建成首线","点 1 号线，把列车调到 2 列并确认","点家园扩容，或发车疏散队伍","新建第二条线，与首线共用一个站","点共用站，升级为换乘站","编辑线路，选至少三站，勾选环线","连接全部街区，按 ▶ 送达 12 人","实习完成"][step]}`;
  }
  if(["sandbox","endless"].includes(s.mode))return s.mode==="sandbox"?"自由沙盒 · 尽情规划，随时收官":"无尽运营 · 满意度归零或负债超过 250 时停运";
  return `${i.met?"✓ ":""}${s.task}　${s.delivered}/${s.goal} 人　覆盖 ${i.cover}/${s.coverage}%`;
}
export function inspector(ui){
  const s=ui.s,i=s.info;
  if(ui.draft){
    const d=ui.draft,q=quote(s,d),id=d.id||s.nextId;
    const range=(k,label,max,min=1)=>`<label>${label}<select data-field="${k}">${Array.from({length:max-min+1},(_,j)=>`<option ${j+min===d[k]?"selected":""}>${j+min}</option>`).join("")}</select></label>`;
    const check=(k,label)=>`<label><input type="checkbox" data-field="${k}" ${d[k]?"checked":""}>${label}</label>`;
    return `<h3 style="color:${ink(id)}">${id} 号线 · ${d.stops.length} 站</h3><p>点选或拖过街区。拖动已有节点可替换，点下方站名移除。</p>
    <div class="mc-stops">${d.stops.length>1?button("reverse","⇄ 反向"):""}${d.stops.map((a,j)=>button("drop:"+j,s.places[a].name+" ×")).join("")}</div>
    <div class="mc-form">${range("count","列车",10)}${range("cars","编组",5)}${range("gap","间隔 / 秒",16,2)}${range("speed","速度",3)}
    ${check("loop","环线") }${check("express","大站快车")}${check("bridge","优先桥梁")}${check("peak","高峰加密")}</div>
    <small>快车隔站停，必停首末站、枢纽、机场和火车站。跨水不用桥时修隧道。</small>
    <p>${q.len} km · ${q.demand} 人候车 · ${q.transfer} 处共站<br>用桥 ${q.bridges}/${s.mode==="sandbox"?"∞":s.bridges} · 车厢 ${Math.max(0,q.cars)}/${s.mode==="sandbox"?"∞":s.cars} · 技术 ${Math.max(0,q.tech)}/${s.mode==="sandbox"?"∞":s.tech}</p>
    <div class="mc-commit">${button("commit","确认通车 · "+q.cost,"primary",d.stops.length<(d.loop?3:2))}${button("cancel","取消")}</div>
    ${d.id?button("remove","拆除线路","danger"):""}`;
  }
  if(ui.stop!==null){
    const a=ui.stop,p=s.places[a],list=s.lines.filter(l=>l.stops.includes(a)),n=i.waiting[a];
    return `<h3>${p.name}</h3><small>${names[p.kind]||"自建站"} · ${p.hub?"换乘站":p.built?"普通站":"待建站"}</small>
      <h2>${n} / ${p.cap} 人</h2><p>${p.jam>28?"交通瘫痪":n>=p.cap?"严重拥堵":n>=p.cap*.75?"拥挤":n>=p.cap*.5?"繁忙":"正常"} · ${list.map(l=>l.id+" 号线").join(" / ")||"暂无线路"}</p>
      ${i.flows.filter(f=>f[0]===a).slice(0,4).map(([,b,n])=>`<p>→ ${s.places[b].name}　${n} 人</p>`).join("")}
      ${button("from","从这里画线","row primary")}
      ${p.built?button("expand","扩容 16 人 · 90","row",p.cap>=120)+(!p.hub?button("hub","设换乘站 · 135","row",list.length<2):"")+button("demolish","拆站","danger",list.length>0):button("build","建设车站 · 60","row")}
      ${button("close","返回")}`;
  }
  return `<h3>运营概览</h3><div class="mc-numbers"><span>候车人数<b>${i.queue}</b></span><span>覆盖率<b>${i.cover}%</b></span><span>平均候车<b>${i.avgWait}s</b></span><span>载客率<b>${i.load}%</b></span></div>
    <h3>主要需求</h3>${i.flows.slice(0,4).map(([a,b,n])=>button("stop:"+a,`${s.places[a].name} → ${s.places[b].name}<b>${n}</b>`,"row flow")).join("")||"<p>暂无排队</p>"}
    <h3>工程资源</h3><p>${s.mode==="sandbox"?"库存不限":"列车 "+s.fleet+"　车厢 "+s.cars+"<br>桥梁 "+s.bridges+"　技术 "+s.tech}</p>
    ${button("report","查看分析 ↗","row") }${button("guide","操作说明","row")}`;
}
export function report(s){
  const i=s.info,hot=i.waiting.map((n,a)=>({n,a,r:n/s.places[a].cap})).sort((a,b)=>b.r-a.r).slice(0,4);
  const curve=s.history.map((v,j)=>[j?Math.max(0,v[0]-s.history[j-1][0]):0,j?Math.max(0,v[1]-s.history[j-1][1]):0]);
  const top=Math.max(1,...curve.flat());
  return `<h2>${s.title} · ${i.score} 分　<em>${s.stars?star(s.stars):s.end}</em></h2>
    <div class="mc-numbers">${[["送达",s.delivered+" 人"],["平均候车",i.avgWait+" 秒"],["平均行程",i.avgTrip+" 秒"],["平均换乘",i.avgChange+" 次"],["覆盖",i.cover+"%"],["拥堵",i.congestion+"%"],["载客率",i.load+"%"],["满意度",s.happy+"%"],["建设",s.spent],["运营净收入",s.income-s.expenses],["百元运量",i.efficiency],["离队",s.lost]].map(([k,v])=>`<span>${k}<b>${v}</b></span>`).join("")}</div>
    <h3>每 8 秒 · <span style="color:#d95139">新增</span> / <span style="color:#008375">送达</span></h3>
    ${curve.length>1?`<svg viewBox="0 0 400 78" width="100%">${[0,1].map(k=>`<polyline points="${curve.map((v,j)=>j*398/(curve.length-1)+","+(74-v[k]*70/top)).join(" ")}" fill="none" stroke="${k?"#008375":"#d95139"}" stroke-width="3"/>`).join("")}</svg>`:"运营 16 秒后显示趋势。"}
    <p>票款 ${s.income}　运营成本 ${s.expenses}　补贴 ${s.subsidy}</p>
    <h3>线路上车人数</h3><p>${[...s.lines].sort((a,b)=>b.board-a.board).map(l=>l.id+" 号线 "+l.board).join("　")||"暂无"}</p>
    <h3>站点负荷</h3><p>${hot.map(h=>s.places[h.a].name+" "+Math.round(h.r*100)+"%").join("　")}</p>
    <h3>调度建议</h3><p>${hot[0].n?"优先检查"+s.places[hot[0].a].name+"，"+(hot[0].r>.7?"扩容并增加车厢。":"按客流方向补齐直达或换乘。"):"候车区畅通，留意下一个通勤高峰。"} ${i.load>75?"客座紧张，试试高峰加密。":i.load<25?"空座较多，可以把车辆调去更忙的线路。":""}</p>
    ${button("export","导出线路图") } ${button("share","分享网络")} ${s.end?button("menu","返回选城","primary"):button("finish","结束本局","danger")}`;
}
