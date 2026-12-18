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

// The simulation sells tickets per train. Spread them across cars in order,
// including any extra capacity for peak service. null is empty, 0 is a stop.
export function seatPlan(train,count){
  const seats=Array.from({length:count},(_,i)=>({
    stops:Array(Math.floor(train.capacity/count)+Number(i<train.capacity%count)).fill(null),
    load:0
  }));
  let cursor=0;
  for(const [stop,n] of train.destinations){
    for(let k=0;k<n;k++){
      const car=seats[cursor++%count];
      car.stops[car.load++]=stop;
    }
  }
  return seats;
}
