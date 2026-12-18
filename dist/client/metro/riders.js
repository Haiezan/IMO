// Counts always describe a final station, even for a multi-leg trip.
const platforms=new WeakMap();
export function waitingFor(s,stop){
  let queues=platforms.get(s);
  if(!queues){
    queues=s.places.map(()=>[]);
    for(const [a,b,n] of s.info.flows)queues[a].push([b,n]);
    platforms.set(s,queues);
  }
  return queues[stop];
}

// Prefer one sign per person. On a busy platform collapse equal tickets, then
// account for every omitted passenger in a single +N counter.
export function ticketRows(destinations,total,limit=5){
  if(!total||!destinations?.length)return [];
  const result=[];
  if(total<=limit){
    const items=destinations.flatMap(([stop,n])=>Array.from({length:n},()=>({stop,n:1,width:18})));
    result.push({items,width:items.length*18+4});
  }
  for(let count=Math.min(limit,destinations.length);count>0;count--){
    const items=destinations.slice(0,count).map(([stop,n])=>({
      stop,n,width:n===1?18:29+8*String(n).length
    }));
    const rest=total-items.reduce((sum,item)=>sum+item.n,0);
    if(rest>0)items.push({n:rest,width:13+8*String(rest).length});
    const width=items.reduce((sum,item)=>sum+item.width,4);
    if(width<=124&&(!result.length||width<result.at(-1).width))result.push({items,width});
  }
  return result;
}

export function trainKey(t){
  return t.line+"-"+t.number;
}

export function trainSpot(px,py,w,h,width,height,occupied,preferred=0){
  // Keep a label on the same side as it moves, until an obstacle forces a switch.
  const offsets=[[0,-32],[0,32],[w+27,0],[-w-27,0],[0,-58],[0,58]];
  const order=[preferred,...offsets.map((_,i)=>i).filter(i=>i!==preferred)];
  for(const side of order){
    const [dx,dy]=offsets[side];
    const x=Math.max(w+2,Math.min(width-w-2,px+dx)),y=py+dy;
    if(Math.abs(x-px-dx)>w||y-h<2||y+h>height-2)continue;
    if(occupied.some(b=>Math.abs(x-b.x)<w+b.w+2&&Math.abs(y-b.y)<h+b.h+2))continue;
    return {x,y,w,h,side};
  }
  return null;
}
