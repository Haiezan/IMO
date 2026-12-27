import {trainKey} from "./riders.js?v=20261218-seat1";

// Whole clips in journeys-zh.mp3: text, speaker, offset and length (ms), optional egg.
const speakers=["青年男声","青年女声","长者男声","长者女声"];
export const lines={
  wait:[
    ["这车怎么还不来啊？",0,0,1769],
    ["都等了好一阵了。",1,25433,3159],
    ["再等下去，奶茶都要凉了。",1,47496,3087,1],
    ["这趟车等得有点久啊。",3,53483,2838],
    ["等得我腿都酸了。",2,80125,2125],
  ],
  crowded:[
    ["车里都快转不开身了。",0,1869,2875],
    ["挤得我都快变成书签了！",0,22192,3141,1],
    ["车上人真多，往里挪一挪吧。",1,28692,3066],
    ["这车里可真挤呀！",2,56421,2923],
    ["哎呀，车上太挤了！",3,77030,2995],
    ["哎哟，车里挤得慌。",3,82350,3000],
  ],
  platform:[
    ["站台上人也太多了吧！",0,4844,2641],
    ["站台都快站满了。",1,31858,3073],
    ["站台上排了好长的队啊。",2,59444,2835],
    ["这站台上人可真不少。",3,85450,2918],
    ["这队伍啊，都快排到街上了。",3,103395,2801,1],
  ],
  transfer:[
    ["这两趟车接得真好！",0,7585,3033],
    ["一换线就赶上车了，真顺！",1,35031,3272],
    ["在这儿换车，真省事儿。",2,62379,2755],
    ["嘿，换车比我走路还快！",2,74088,2842,1],
    ["没等一会儿，就换上车了。",3,88468,3068],
  ],
  onTime:[
    ["时间刚刚好，一点没晚。",0,10718,3114],
    ["正好准点，太棒了！",1,38403,2985],
    ["太好了，准时到站！",1,50683,2700],
    ["这趟车来得真准时！",2,65234,2863],
    ["说到就到，真准时啊！",3,91636,2851],
  ],
  arrival:[
    ["这就到了，走吧！",0,13932,1948],
    ["给这位调度员加个鸡腿！",0,19017,3075,1],
    ["到了，谢谢啦！",1,41488,2780],
    ["到站喽，咱们下车吧。",2,68197,2797],
    ["哎，到咱们这站了！",3,94587,2709],
  ],
  space:[
    ["今天这车坐着挺舒服。",0,15980,2937],
    ["今天车上人不多，真好。",1,44368,3028],
    ["车上挺空的，坐着舒坦。",2,71094,2894],
    ["还有空座呢，快坐吧。",3,97396,2683],
    ["这车厢，宽敞得像客厅！",3,100179,3116,1],
  ],
};

export const scenes={
  wait:"久候未到",crowded:"车厢拥挤",platform:"站台拥堵",
  transfer:"换乘顺利",onTime:"准时到站",arrival:"抵达目的地",space:"车厢宽松"
};

function matches(s,scene,index,selection){
  const {waiting=[],delay=[]}=s.info||{};
  if(scene==="wait")return waiting[index]>0&&delay[index]>=36;
  if(scene==="platform"){
    const p=s.places[index];
    return p?.jam>=4&&p.cap>0&&waiting[index]>=p.cap;
  }
  if(selection&&index!==selection)return false;
  const t=s.trains?.find(t=>trainKey(t)===index);
  if(!t)return false;
  if(scene==="crowded")return t.capacity>0&&t.load>=.9*t.capacity;
  if(scene==="space")return t.load>0&&t.load<=.5*t.capacity;
  return true;
}

// Choose only a currently observed condition or a completed trip in this
// clock response. An overall score, a hub icon or an old average cannot speak.
export function passengerScene(old,s,result,selection,ready=()=>true){
  if(s.end||s.t<=old.t)return;
  function active(scene,index,stop){
    const single=["onTime","transfer","arrival"].includes(scene);
    return {scene,index,stop,valid:(city,key)=>!!city&&!city.end&&(!single||city.t===s.t)&&
      matches(city,scene,index,key)};
  }
  const cars=selection?s.trains?.filter(t=>trainKey(t)===selection):s.trains;
  if(ready("crowded")){
    const full=cars?.find(t=>t.capacity>0&&t.load>=.9*t.capacity);
    if(full)return active("crowded",trainKey(full));
  }
  let stressed=false;
  for(const scene of ["wait","platform"]){
    const index=s.places.findIndex((_,i)=>matches(s,scene,i,selection));
    if(index>=0){
      if(ready(scene))return active(scene,index,index);
      stressed=true;
    }
  }
  if(stressed||cars?.some(t=>t.capacity>0&&t.load>=.9*t.capacity)||
     s.lost>old.lost||s.happy<old.happy)return;
  for(const scene of ["transfer","onTime","arrival"]){
    if(!ready(scene))continue;
    for(const [event,line,number,stop] of result.journeys||[]){
      const key=line+"-"+number;
      if(event===scene&&matches(s,scene,key,selection))return active(scene,key,stop);
    }
  }
  if(ready("space")){
    const free=cars?.find(t=>t.load>0&&t.load<=.5*t.capacity&&t.status==="出发"&&
      (old.trains?.find(prev=>trainKey(prev)===trainKey(t))?.load??0)<t.load);
    if(free)return active("space",trainKey(free));
  }
}

// Keep a separate shuffle for each experience. Prefer a different speaker,
// then the other gender after a run. Never choose an unrelated line for variety.
export function passengerPicker(random=Math.random){
  const decks={},previous={},groups={unhappy:["crowded","wait","platform"],cheer:["transfer","onTime","arrival","space"]};
  let last,streak=0;
  const choose=rows=>rows[Math.floor(random()*rows.length)];
  function draw(key,options,rank){
    if(!decks[key]?.length)decks[key]=options.slice();
    const deck=decks[key],scores=deck.map(item=>rank(item)+(previous[key]===item?100:0));
    const best=Math.min(...scores);
    const next=choose(deck.filter((_,i)=>scores[i]===best));
    deck.splice(deck.indexOf(next),1);
    previous[key]=next;
    return next;
  }
  return key=>{
    const scene=groups[key]?draw(key,groups[key],()=>0):key;
    const [text,actor,start,length,rare]=draw(scene,lines[scene],([,id,,,egg])=>
      (id===last?4:0)+(streak>=2&&id%2===last%2?8:0)+(egg&&decks[scene].length===lines[scene].length?20:0));
    streak=actor%2===last%2?streak+1:1;
    last=actor;
    return {scene,text,speaker:speakers[actor],rare:!!rare,offset:start/1000,duration:length/1000};
  };
}
