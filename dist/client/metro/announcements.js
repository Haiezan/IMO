import {placeClips} from "./place-clips.js?v=20261219-places1";
import {pa,city} from "./pa-clips.js?v=20261218-pa1";

export const closureText="本站临时关闭，列车将不停车通过。";
export const reminders=["请站稳扶好，注意安全。","请勿倚靠车门。","下车时，请带好随身物品。","请给有需要的乘客让座。","请先下后上，有序乘车。"];
const digits="零一二三四五六七八九十";

// Mirror metro_network.service and Routes.search: a crossing is not a transfer.
function serves(s,l,i){
  const p=s.places[l.stops[i]];
  return p&&!(s.event?.name==="车站关闭"&&s.event.stop===l.stops[i])&&
    (!l.express||i%2===0||i===l.stops.length-1||p.hub||p.kind===5||p.kind===10);
}
function available(s,l){
  return s.event?.line!==l.id||!(s.event.name==="临时停运"||s.event.name==="列车故障"&&!s.event.relief&&l.count===1);
}
export function announcement(s,t){
  if(!t||s.end)return null;
  const l=s.lines.find(v=>v.id===t.line);
  if(!l||!available(s,l)||s.event?.name==="列车故障"&&!s.event.relief&&s.event.line===l.id&&t.number===1)return null;
  const size=l.stops.length;
  let i=l.stops.indexOf(t.to);
  if(i<0)return null;
  const arrived=t.at===t.to&&serves(s,l,i);
  // The server's "to" is the next track node, possibly a skipped platform.
  let direction=t.direction;
  for(let j=0;j<size&&!serves(s,l,i);j++){
    if(!l.loop&&(i===0||i===size-1))direction=i===0?1:-1;
    i=(i+direction+size)%size;
  }
  if(!serves(s,l,i))return null;
  const stop=l.stops[i],p=s.places[stop];
  const transfers=p.hub?s.lines.filter(other=>other.id!==l.id&&available(s,other)&&
    serves(s,other,other.stops.indexOf(stop))).map(r=>r.id).sort((a,b)=>a-b):[];
  const prefix=arrived?p.name+"，到了":"下一站，"+p.name;
  const text=prefix+(transfers.length?"，可换乘"+transfers.map(n=>n+"号线").join("、"):"");
  return {stop,name:p.name,arrived,transfers,text};
}

function number(n){
  if(n<11)return [digits[n]];
  if(n<100)return [...(n<20?[]:[digits[Math.floor(n/10)]]),"十",...(n%10?[digits[n%10]]:[])];
  if(n<1000){
    const rest=n%100;
    return [digits[Math.floor(n/100)],"百",...(rest===0?[]:rest<10?["零",digits[rest]]:rest<20?["一",...number(rest)]:number(rest))];
  }
  return [...String(n)].map(d=>digits[+d]);
}

// Each group is spoken as a single word. The small gap is between groups only.
export function phrases(call){
  if(typeof call==="string")return [[call]];
  const {name,arrived,transfers}=call;
  const [local,serial]=name.split("·");
  const station=serial&&/^\d+$/.test(serial)?[local,...number(Number(serial))]:
    pa[name]||city[name]||placeClips[name]?[name]:/^新站\d+$/.test(name)?
    ["新站",...number(+name.slice(2))]:[name.slice(0,2),name.slice(2)];
  const groups=arrived?[station,["到了"]]:[["下一站"],station];
  if(transfers.length){
    groups.push(["可换乘"]);
    for(const n of transfers.slice(0,3))groups.push(n<=10?[digits[n]+"号线"]:[...number(n),"号线"]);
    if(transfers.length>3)groups.push(["等线路"]);
  }
  return groups;
}

export function stationAudio(ctx){
  const banks=new Map();
  function load(bank){
    if(!banks.has(bank)){
      const local=bank.startsWith("places-");
      if(local){
        const active=[...banks.keys()].filter(k=>k.startsWith("places-"));
        if(active.length>=2)banks.delete(active[0]);
      }
      const version=local?"20261219-places1":bank==="closure"?"20261219-response1":"20261218-pa1";
      const url=new URL("./"+bank+"-zh.mp3?v="+version,import.meta.url);
      banks.set(bank,fetch(url).then(r=>{
        if(!r.ok)throw Error("voice file");
        return r.arrayBuffer();
      }).then(b=>ctx.decodeAudioData(b)).catch(e=>{banks.delete(bank);throw e;}));
    }
    return banks.get(bank);
  }
  return async call=>{
    if(call.closure)return load("closure");
    const sequence=phrases(call).flatMap(group=>group.map((key,i)=>({key,gap:i?0:120})));
    const rate=ctx.sampleRate;
    const parts=await Promise.all(sequence.map(async({key,gap})=>{
      const entry=placeClips[key];
      const span=entry?entry.slice(1):pa[key]||city[key];
      if(!Array.isArray(span))throw Error("unknown station");
      const buffer=await load(entry?"places-"+entry[0]:pa[key]?"pa":"city");
      const first=Math.round(span[0]*rate/1000);
      const data=buffer.getChannelData(0).subarray(first,first+Math.round(span[1]*rate/1000));
      return {data,space:Math.round(rate*gap/1000)};
    }));
    const length=parts.reduce((n,p)=>n+p.space+p.data.length,0);
    const out=ctx.createBuffer(1,length,rate);
    let cursor=0;
    for(const {data,space} of parts){
      cursor+=space;
      out.getChannelData(0).set(data,cursor);
      cursor+=data.length;
    }
    return out;
  };
}
