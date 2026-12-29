import {schoolScenes,schoolLines,captionsFor} from "./students.js?v=20261229-school1";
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

// Complete takes in roles-zh.mp3, same format as the general reactions.
export const roleLines={
  rush:[["哎，赶着上班呢，车怎么还没来？",1,0,3300],["车快来吧，上班打卡要迟了。",1,29700,3300]],
  class:[["再等下去，上课要迟到了！",1,3300,3300],["哎呀，快上课了，我可不想迟到。",1,26400,3300]],
  game:[["快点儿，咱们还得去看球呢！",0,6600,3300],["去球场看比赛，好期待呀！",1,36300,3300]],
  tour:[["到了景区，咱们先拍张合影吧。",0,9900,3300],["相机带好了，去景区拍照喽！",1,33000,3300],["头一回来，想去景区转转。",2,66000,3300],["去景区看看，拍几张照片。",3,92400,3300]],
  flight:[["我还得赶飞机呢，真着急。",0,13200,3300]],
  office:[["赶上这趟车，上班就踏实了。",0,16500,3300],["赶上车了，上班不用慌了。",1,42900,3300]],
  campus:[["到学校啦，咱们去上课吧。",0,19800,3300],["到学校啦，快去教室吧！",1,39600,3300]],
  matchEnd:[["看完球了，坐地铁回家喽！",0,23100,3300],["比赛看完了，咱们坐车回家吧。",1,46200,3300]],
  clinic:[["今天去医院复查，慢慢来。",2,49500,3300],["我去趟医院，挂个号。",3,75900,3300]],
  park:[["坐地铁去公园，遛个弯儿。",2,52800,3300],["去公园走走，活动活动。",3,79200,3300]],
  ease:[["换车没等多久，真省心。",2,56100,3300],["这么快就换上车啦，真方便。",3,82500,3300]],
  market:[["去商场逛逛，给家里添点东西。",2,59400,3300],["坐车去商场，买点儿东西。",3,85800,3300]],
  home:[["坐上车喽，回家做饭去。",2,62700,3300],["这就回家啦，赶得上做晚饭。",3,89100,3300]],
  clinicEnd:[["医院到了，咱们慢点儿下车。",2,69300,3300],["到医院啦，慢点儿啊。",3,95700,3300]],
  takeSeat:[["车里挺空的，坐着歇会儿。",2,72600,3300],["车上人少，坐着真舒服。",3,99000,3300]],
};
export const identities={commuter:"上班族",primary:"小学生",secondary:"中学生",student:"大学生",elder:"长者",visitor:"游客",business:"商务旅客",fan:"球迷",local:"居民"};
export const roleScenes={
  rush:["commuter","赶着上班"],office:["commuter","赶上车了"],
  ...schoolScenes,
  class:["student","担心迟到"],campus:["student","到校上课"],
  tour:["visitor","出发去景区"],game:["fan","前往球场"],matchEnd:["fan","赛后回家"],
  flight:["business","赶飞机"],clinic:["elder","去医院"],clinicEnd:["elder","医院下车"],
  park:["elder","公园散步"],ease:["elder","换乘省心"],takeSeat:["elder","坐下歇歇"],
  market:["local","商场购物"],home:["local","回家做饭"]
};
export const roleTitle=key=>identities[roleScenes[key][0]]+" · "+roleScenes[key][1];

// Current tickets are grouped by cue, role and source. Finished trips are
// separate, transient observations scoped to one clock response.
const urgent=["rush","class","flight","primaryWait","secondaryWait","uniWait"];
function sourceRole(s,scene,index){
  if(scene==="wait")return s.people?.voices?.find(([cue,,i])=>cue==="wait"&&i===index)?.[1];
  const counts=scene==="platform"?s.people?.waiting[index]:
    s.trains?.find(t=>trainKey(t)===index)?.profiles;
  return Object.keys(counts||{}).sort((a,b)=>counts[b]-counts[a])[0];
}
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

export function passengerScene(old,s,result,selection,ready=()=>true){
  if(s.end||s.t<=old.t)return;
  function active(scene,index,stop,role,single=false){
    return {scene,index,stop,role,valid:(city,key)=>!!city&&!city.end&&
      (single?city.t===s.t:!role||sourceRole(city,scene,index)===role)&&
      matches(city,scene,index,key)};
  }
  const schoolCue=scene=>Object.hasOwn(schoolScenes,scene)||scene==="class"||scene==="campus";
  function trip(priority,schoolOnly=false){
    for(const [scene,role,a,b] of s.people?.voices||[]){
      if(schoolOnly&&!schoolCue(scene))continue;
      if(roleScenes[scene]?.[0]!==role||urgent.includes(scene)!==priority||!ready(scene))continue;
      const car=b!==undefined,index=car?a+"-"+b:a;
      // Don't let a newly downloaded sentence describe a trip that has ended.
      const valid=(city,key)=>!!city&&!city.end&&(!car||!key||key===index)&&
        city.people?.voices?.some(([c,r,i,j])=>c===scene&&r===role&&i===a&&j===b);
      if(valid(s,selection))return {scene,index,role,stop:car?undefined:a,valid};
    }
  }
  const cars=selection?s.trains?.filter(t=>trainKey(t)===selection):s.trains;
  const full=cars?.find(t=>t.capacity>0&&t.load>=.9*t.capacity);
  if(full&&ready("crowded")){
    const key=trainKey(full);
    return active("crowded",key,undefined,sourceRole(s,"crowded",key));
  }
  const hurry=trip(true);
  if(hurry)return hurry;
  let stressed=false;
  for(const scene of ["wait","platform"]){
    const index=s.places.findIndex((_,i)=>matches(s,scene,i,selection));
    if(index>=0){
      if(ready(scene))return active(scene,index,index,sourceRole(s,scene,index));
      stressed=true;
    }
  }
  if(stressed||full)return;
  // A service dip elsewhere suppresses praise, but does not erase an observed
  // school run or a pupil getting off at their actual destination.
  const declined=s.lost>old.lost||s.happy<old.happy;
  for(const [cue,role,line,number,stop] of result.speakers||[]){
    const scene=cue==="transfer"&&role==="elder"?"ease":cue,key=line+"-"+number;
    if(declined&&!schoolCue(scene))continue;
    if(roleScenes[scene]?.[0]===role&&ready(scene)&&matches(s,scene,key,selection))
      return active(scene,key,stop,role,true);
  }
  const outing=trip(false,declined);
  if(outing||declined)return outing;
  for(const scene of ["transfer","onTime","arrival"]){
    if(!ready(scene))continue;
    for(const [event,line,number,stop] of result.journeys||[]){
      const key=line+"-"+number;
      if(event!==scene||!matches(s,scene,key,selection))continue;
      const role=result.speakers?.find(([c,,l,n,i])=>c===scene&&l===line&&n===number&&i===stop)?.[1];
      return active(scene,key,stop,role,true);
    }
  }
  if(ready("space")){
    const free=cars?.find(t=>t.load>0&&t.load<=.5*t.capacity&&t.status==="出发"&&
      (old.trains?.find(prev=>trainKey(prev)===trainKey(t))?.load??0)<t.load);
    if(free){
      const key=trainKey(free),role=sourceRole(s,"space",key);
      const chosen=active("space",key,undefined,role);
      if(role==="elder"&&ready("takeSeat"))chosen.scene="takeSeat";
      return chosen;
    }
  }
}
// Keep a separate shuffle for each experience. Prefer a different speaker,
// then the other gender after a run. Never choose an unrelated line for variety.
export function passengerPicker(random=Math.random){
  const decks={},previous={},groups={unhappy:["crowded","wait","platform"],cheer:["transfer","onTime","arrival","space"]};
  let last,lastText,streak=0;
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
  return (key,role)=>{
    const scene=groups[key]?draw(key,groups[key],()=>0):key;
    const specific=schoolLines[scene]||roleLines[scene];
    const captionOptions=captionsFor(scene,role);
    if(captionOptions){
      const text=draw(scene+"-"+role,captionOptions,t=>t===lastText?50:0);
      lastText=text;
      return {text,scene,role:roleScenes[scene]?.[0]||role,speaker:"文字气泡",silent:true,specific:!!roleScenes[scene]};
    }
    const age=role==="elder"?"older":["student","business","commuter"].includes(role)?"younger":"any";
    const options=specific||lines[scene].filter(([,id])=>age==="any"||(age==="older")===(id>=2));
    const deck=specific?scene:scene+"-"+age;
    const [text,actor,start,length,rare]=draw(deck,options,([phrase,id,,,egg])=>
      (phrase===lastText?50:0)+
      (id===last?4:0)+(streak>=2&&id%2===last%2?8:0)+(egg&&decks[deck].length===options.length?20:0));
    streak=actor%2===last%2?streak+1:1;
    last=actor;lastText=text;
    return {scene,text,speaker:speakers[actor],role:roleScenes[scene]?.[0]||role,
      school:!!schoolLines[scene],specific:!!specific,rare:!!rare,offset:start/1000,duration:length/1000};
  };
}
