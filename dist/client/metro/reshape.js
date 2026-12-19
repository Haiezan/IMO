import {freeColor,ink,quote as trackQuote} from "./plan.js?v=20261219-geo1";
import {proposal} from "./direct.js?v=20261219-geo1";

const ends=l=>[l.stops[0],l.stops.at(-1)];
const chip=l=>`<b class="mc-chip" style="background:${ink(l.color)}">${l.id}</b>`;
const station=(s,i)=>s.places[i].name;
const hubFee=s=>s.research.includes(12)?85:135;
export function quote(s,d,modes){
  const q=trackQuote(s,d,modes);
  if(d.hubAt!=null){
    q.cost+=hubFee(s);
    if(s.mode!=="sandbox"&&q.cost>s.cash)q.error="预算不足";
    if(!d.stops.includes(d.hubAt))q.error="请保留换乘站或取消换乘改造";
  }
  return q;
}

export function accessDraft(s){
  const plan=s.development?.plan;
  if(!plan)return null;
  const old=s.lines.find(l=>l.id===plan.id);
  const d=proposal(s,old);
  if(old){
    d.stops.splice(plan.insert,0,plan.stop);
    d.heights.splice(plan.insert,0,0);
  }else{
    d.stops=plan.stops.slice();d.heights=d.stops.map(()=>0);d.hubAt=plan.hubAt;
  }
  return d;
}
export function accessLabel(s){
  const p=s.development?.plan;
  if(!p)return "";
  if(!p.id)return "规划跨区线 · 3 站";
  const l=s.lines.find(l=>l.id===p.id);
  return p.insert===0||p.insert===l.stops.length?"延长 "+p.id+" 号线":"插入 "+p.id+" 号线";
}

function straight(s,a,b,c){
  const [u,v,w]=[a,b,c].map(i=>s.places[i]);
  const x=v.x-u.x,y=v.y-u.y,dx=w.x-v.x,dy=w.y-v.y;
  return (x*dx+y*dy)/(Math.hypot(x,y)*Math.hypot(dx,dy)||1);
}
export function join(s,a,b){
  if(a===b||a.loop||b.loop||a.mode!==b.mode||a.express!==b.express)return;
  const common=a.stops.filter(i=>b.stops.includes(i));
  if(!common.length||common.some(i=>!ends(a).includes(i)||!ends(b).includes(i)||
    a.heights[a.stops.indexOf(i)]!==b.heights[b.stops.indexOf(i)]))return;
  const ring=common.length===2;
  const append=common.includes(a.stops.at(-1));
  const tail=[...b.stops];
  if(append?tail[0]!==a.stops.at(-1):tail.at(-1)!==a.stops[0])tail.reverse();
  const stops=append?[...a.stops,...tail.slice(1,ring?-1:undefined)]:[...tail.slice(0,-1),...a.stops];
  if(stops.length>40||ring&&stops.length<3)return;
  const turn=Math.min(...common.map(i=>{
    const j=stops.indexOf(i),n=stops.length;
    return straight(s,stops[(j+n-1)%n],i,stops[(j+1)%n]);
  }));
  return {a,b,stops,ring,turn,common};
}

// Index endpoints once. A large city usually has very few candidates per terminus.
export function joins(s,line){
  const seen=new Map(),out=[];
  for(const l of s.lines){
    if(l.loop)continue;
    for(const id of ends(l)){
      const group=seen.get(id)||[];
      for(const prev of group){
        if(line&&line!==prev&&line!==l)continue;
        if(!line&&Math.min(l.stops.length,prev.stops.length)>2)continue;
        const [a,b]=line===l||!line&&l.stops.length>prev.stops.length?[l,prev]:[prev,l];
        const pair=join(s,a,b);
        if(pair&&id===pair.common[0])out.push(pair);
      }
      group.push(l);seen.set(id,group);
    }
  }
  return out.sort((a,b)=>b.turn-a.turn);
}
function strip(s,ids,color,focus=[]){
  return `<div class="mc-strip" style="--rail:${ink(color)}">${ids.map(i=>
    `<span class="${focus.includes(i)?"joint":""}">${station(s,i)}</span>`).join("")}</div>`;
}
export function organize(s,line,button){
  const matches=joins(s,line);
  let html="";
  if(line){
    const ids=line.stops;
    html=`<p>${chip(line)} ${line.name||line.mode} · ${ids.length} 站 · ${line.count} 列</p>`+
      strip(s,ids,line.color)+button("order:"+line.id,"快速调整站序","row");
    if(ids.length>2){
      const options=ids.map((a,j)=>`<option value="${a}">${j+1} · ${station(s,a)}</option>`);
      const select=(tag,list,idx)=>`<select aria-label="${tag}" data-cut="${idx}">${list.join("")}</select>`;
      const cut=Math.floor(ids.length/2);
      html+=`<h3>拆分${line.loop?"环线":"线路"}</h3><div class="mc-cuts">`+
        (line.loop?select("起点",options,0):"从")+
        select("分界站",[options[cut],...options.filter((_,j)=>j!==cut&&(line.loop||j>0&&j<ids.length-1))],1)+
        button("divide:"+line.id,"预览拆分")+'</div><small class="danger" role="status"></small>';
    }
    html+="<h3>可合并线路</h3>";
  }else{
    html+=`<p>全城 ${s.lines.length} 条线 · ${s.lines.filter(l=>l.stops.length===2).length} 条两站线</p>`;
  }
  if(!matches.length)html+="<p>暂无适合合并的"+(line?"线路":"两站线")+"。两条往返线需要共用端站、站台高度相同，交通方式和快慢车类型一致。</p>";
  else html+='<small>优先列出走向顺直的方案，保留左侧线号。点按预览。</small>'+
    matches.map(({a,b,common,stops,ring,turn})=>button("join:"+a.id+"-"+b.id,
      `${chip(a)}＋${chip(b)} <strong>${common.map(i=>station(s,i)).join("、")}</strong><small>${ring?"闭环":turn<0?"急弯":"贯通"} · ${stops.length} 站 ›</small>`,"row mc-join")).join("");
  if(!line)html+="<h3>按线路调整</h3>"+s.lines.map(l=>button("organize:"+l.id,`${chip(l)} ${l.name||l.mode} · ${l.stops.length} 站`)).join("");
  return html;
}
const caution="<p>涉及线路将重新发车，车上乘客回到上一站候车。暂停期间可撤回。</p>";
export function mergePreview(s,{a,b,stops,ring,common}){
  const total=a.count+b.count,n=Math.min(10,total),cars=(a.cars-1)*a.count+(b.cars-1)*b.count;
  const extra=Math.min(4,Math.floor(cars/n));
  return `<p>${chip(a)} ＋ ${chip(b)}　→　${chip(a)} ${ring?"环线":"往返线"} · ${stops.length} 站</p>`+
    strip(s,stops,a.color,common)+`<p>保留 ${a.id} 号线及其发车间隔，使用较高速度。${n} 列车，每列 ${1+extra} 节，${ring?"环线双向运行":"双端交替发车"}。</p>
    <p>沿用原有轨道 · 不收建设费${s.mode==="sandbox"?"":`<br>回库 ${total-n} 列车、${cars-n*extra} 节车厢、${Math.min(a.speed,b.speed)-1} 技术`}</p>`+caution;
}
export function splitPreview(s,l,a,b){
  let left,right,seams=[a],ids=l.stops;
  if(l.loop){
    if(a===b)return {error:"环线须选择两个不同的车站"};
    const [i,j]=[ids.indexOf(a),ids.indexOf(b)].sort((x,y)=>x-y);
    left=ids.slice(i,j+1);right=ids.slice(j).concat(ids.slice(0,i+1));seams.push(b);
  }else{
    const i=ids.indexOf(a);
    left=ids.slice(0,i+1);right=ids.slice(i);
  }
  const extra=+(l.count===1),total=l.count+extra;
  const n=Math.max(1,Math.min(total-1,Math.floor(total*(left.length-1)/(left.length+right.length-2)+.5)));
  const hubs=seams.filter(i=>!s.places[i].hub).length;
  const cost=hubs*hubFee(s)+100*l.express+extra*((s.research.includes(9)?80:115)+120*(s.fleet===0)+35*(l.cars-1));
  if(s.lines.length>=(s.mode==="sandbox"?40:s.maxLines))return {error:"线路额度已满，请先合并或等待补给"};
  if(l.mode==="机场快线"&&[left,right].some(ids=>!ids.some(i=>s.places[i].kind===10)))return {error:"每段机场快线都需要机场"};
  if(s.mode!=="sandbox"&&(s.cash<cost||s.cars<extra*(l.cars-1)))return {error:`需要 ${cost} 资金、${extra*(l.cars-1)} 节备用车厢`};
  return {left,right,n,cost,html:[left,right].map((ids,i)=>{
    const route=i?{id:s.nextId,color:freeColor(s)}:l;
    return `<p>${chip(route)} ${ids.length} 站 · ${i?total-n:n} 列 · ${i?"普通速度":"原速度"}</p>`+strip(s,ids,route.color,seams);
  }).join("")+`<p>共用站可换乘 · 改造 ${hubs} 站${extra?" · 增投 1 列车":""} · ${s.mode==="sandbox"?"免费":"合计 "+cost+" 资金"}</p>`+caution};
}

export function reorder(s,d,button){
  return `<p>上下移动站点，站台高度随车站保留。回地图查看走向，再点通车。</p>`+
    d.stops.map((i,j)=>`<div class="mc-move"><span>${j+1}　${station(s,i)}</span>`+
      button("up:"+j,"上移","",!j)+button("down:"+j,"下移","",j===d.stops.length-1)+"</div>").join("")+
    button("ordered","回地图预览","row primary");
}
