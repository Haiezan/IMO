import {ROSTER, traits} from "./combat.js";
import {ISLANDS, BRIDGES, RAYS, approach, available, has, insideIsland, locations, nextSideTask,
  nextTask, passable, pathTo, restoreTrip, spectrum} from "./quests.js";
import {createIslands} from "./islands.js";

const tau=2*Math.PI;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const shortcut=(label,key)=>label+'<kbd>'+key+'</kbd>';
const names={guide:"守桥人",seed:"星籽",dew:"晨露",rescue:"芽角鹿",beacon:"风向仪",
  fork:"航线",sluice:"潮闸",chime:"三声钟",crown:"钟楼守卫",chest:"弹跳宝箱",owl:"磁羽鸮",secret:"夜翼蝠",
  wind:"云帆鼯",crystal:"棱冠犀"};
const guestsAt={guide:["light",.88],rescue:["grass",.8],fork:["ice"],
  owl:["thunder",.74],crown:["rock",1.27],secret:["dark"],wind:["wind",.88],crystal:["crystal",1.09]};
const sideNames={wind:"云帆崖",crystal:"晶辉洞窟"};

// A second thumb isn't the primary pointer and need not generate a click.
// Use a single action on contact while keeping keyboard and screen-reader clicks.
function bindPress(button,action){
  button.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();
    action();
  };
  button.oncontextmenu=e=>e.preventDefault();
  button.onclick=e=>{if(!e.detail)action();};
}

function makeHud(hud){
  const box=document.createElement("div");
  box.className="pq-hud";
  box.innerHTML='<button class="pq-go" type="button"><small></small><strong></strong><span></span></button>'+
    '<button class="pq-map" type="button" aria-label="打开群岛地图和远征手记"><canvas width="264" height="138"></canvas><span>远征手记</span></button>'+
    '<div class="pq-actions"><button class="pq-swap" type="button"></button><button class="pq-run" type="button" aria-pressed="false">奔跑</button>'+
    '<button class="pq-jump" type="button">'+shortcut("跳跃","空格")+'</button><button class="pq-use" type="button"></button></div>'+
    '<div class="pq-cover" hidden><section class="pq-dialog" role="dialog" aria-modal="true" aria-label="远征对话"></section></div>';
  hud.append(box);
  const ui={box};
  for(const key of ["go","map","swap","run","jump","use","cover","dialog"])ui[key]=box.querySelector(".pq-"+key);
  ui.minimap=ui.map.querySelector("canvas");
  return ui;
}

function drawMap(canvas,trip,yaw,flags,wins,points,goal){
  const pen=canvas.getContext("2d"), scale=canvas.width/88;
  const sidePins=["chest","secret","owl",nextSideTask("wind",trip),nextSideTask("crystal",trip)]
    .filter(id=>available(flags,wins,id,trip) && !(id==="owl" && trip.escort));
  pen.setTransform(scale,0,0,scale,canvas.width/2,canvas.height/2);
  pen.fillStyle="#246689";
  pen.fillRect(-44,-23,88,46);
  for(const bridge of BRIDGES){
    if(!has(flags,bridge.needs,wins))continue;
    pen.save();
    pen.translate(bridge.x,bridge.z);
    pen.rotate(-bridge.angle);
    pen.fillStyle="#f7d99d";
    pen.fillRect(-.87,-4,1.74,8);
    pen.restore();
  }
  for(const island of ISLANDS){
    pen.fillStyle=has(flags,island.needs,wins)?"#"+island.top.toString(16).padStart(6,"0"):"#447591";
    pen.beginPath();
    if(island.id==="moon")pen.arc(0,0,3.15,0,tau);
    else pen.roundRect(island.x-8.25,island.z-8.25,16.5,16.5,4);
    pen.fill();
    if(canvas.width>300 && island.id!=="moon"){
      pen.font="bold 3px sans-serif";
      pen.textAlign="center";
      pen.fillStyle=has(flags,island.needs,wins)?"#183957":"#e7f4ff";
      const busy=[goal,trip,...sidePins.map(id=>points[id])].some(p=>p && Math.abs(p.x-island.x)<8 && Math.abs(p.z-island.z+4.5)<3);
      pen.fillText(island.name,island.x,island.z+(busy?6.3:-3.6));
    }
  }
  function dot(x,z,r,color){
    pen.fillStyle=color;
    pen.beginPath();pen.arc(x,z,r,0,tau);pen.fill();
  }
  for(const id of sidePins){
    dot(points[id].x,points[id].z,1.25,"#6e3581");
  }
  if(goal){
    dot(goal.x,goal.z,1.88,"#cc6613");
    dot(goal.x,goal.z,1.23,"#fff3a6");
  }
  pen.save();
  pen.translate(trip.x,trip.z);
  pen.rotate(-yaw);
  pen.fillStyle="#14365389";
  pen.beginPath();pen.moveTo(0,0);pen.lineTo(-3,-6);pen.lineTo(3,-6);pen.fill();
  dot(0,0,1.8,"#fff");
  dot(0,0,1.15,"#164a8a");
  pen.restore();
}

export function mountAdventure(ctx){
  const {hud,team,scene,input,saved}=ctx;
  const flags=()=>ctx.profile.flags, wins=()=>ctx.profile.wins;
  const trip=restoreTrip(saved,flags(),wins(),Math.floor(Math.random()*6));
  const points=locations(trip.variation);
  const ui=makeHud(hud), land=createIslands(ctx,points);
  const actors=[];
  function character(id,scale=1){
    const actor=ctx.actor(id);
    actor.root.scale.setScalar(scale);
    scene.add(actor.root);
    actors.push(actor);
    return actor;
  }
  const heroes=team.map(id=>character(id));
  const speeds=team.map(id=>traits(id,ctx.profile.heroes[id]).speed);
  const guests={};
  const shadow=ctx.kit.shadow();
  shadow.scale.setScalar(1.98);
  scene.add(shadow);
  const keys=Object.keys(points),guestIds=Object.keys(guestsAt);
  const chart={x:Infinity,z:Infinity,angle:Infinity};
  const companion={x:trip.x+.98,z:trip.z+.51};
  let travel=[],selected=null,run=false,walking=false,fast=false;
  let pending=false,disposed=false,air=0,velocity=0,casting=0,cheering=0,flight=0;
  let choices=[],hudAge=1,lastUse="",lastSwap="",lastTask="",region=ISLANDS[0];
  const dialogueOpen=()=>!ui.cover.hidden;
  const active=()=>team[trip.active];
  const owns=key=>has(flags(),key,wins());
  const can=key=>available(flags(),wins(),key,trip);
  function target(){
    if(trip.escort)return "beacon";
    if(selected && can(selected))return selected;
    const side=nextSideTask(trip.side,trip);
    if(side && can(side))return side;
    return nextTask(flags(),trip,wins());
  }
  const goal=()=>points[target()];
  const weather=()=>trip.clock%75>53 && (owns("forkMoon") || !owns("fork") || region.id==="spire");
  const special=()=>owns("crown");
  const trackable=id=>can(id) && !(trip.escort && (id==="owl"||points[id].side));
  const activeObject=id=>trackable(id) || (id==="beacon" && trip.escort);
  const label=id=>id==="beacon" && trip.escort?"送回磁羽鸮":points[id].label;
  function closest(){
    let best=1.8,id=null;
    for(const key of keys){
      if(!activeObject(key))continue;
      const d=distance(trip,points[key]);
      if(d<best){best=d;id=key;}
    }
    return id;
  }
  function close(){
    ui.cover.hidden=true;
    ui.dialog.replaceChildren();
    choices=[];
    hudAge=1;
  }
  function dialog(title,body,options){
    travel=[];
    walking=false;
    ui.cover.hidden=false;
    ui.dialog.innerHTML='<button class="pq-close" type="button" aria-label="关闭对话">×</button>'+
      '<small>伙伴远征　·　'+region.name+'</small><h2>'+title+'</h2><p>'+body+'</p><div class="pq-options"></div>';
    ui.dialog.firstElementChild.onclick=close;
    const buttons=ui.dialog.lastElementChild;
    choices=options;
    options.forEach(([text],i)=>{
      const button=document.createElement("button");
      button.type="button";
      button.textContent=text;
      button.onclick=()=>choose(i);
      buttons.append(button);
    });
    buttons.firstElementChild?.focus({preventScroll:true});
  }
  function choose(index){
    const choice=choices[index];
    if(pending || !choice)return;
    close();
    choice[1]();
  }
  function onFoot(){
    return !pending && !dialogueOpen() && !disposed && !flight;
  }
  function navigate(id=target()){
    if(!onFoot())return;
    if(!id)return journal();
    if(trip.escort && id!=="beacon"){
      ctx.toast("请先把磁羽鸮送回风向仪。");
      return;
    }
    selected=id;
    trip.side=points[id].side;
    const pad=id==="chest" || id==="launch";
    if(distance(trip,points[id])<(pad?1.3:1.69)){
      travel=[];
      interact(id);
      return;
    }
    travel=pad?pathTo(trip,points[id],flags(),wins()):approach(trip,points[id],input.yaw,flags(),wins());
    if(!travel.length)ctx.toast("这里还没有通路，请查看手记里的任务。");
    hudAge=1;
  }
  function journal(){
    if(!onFoot())return;
    const options=[], id=nextTask(flags(),trip,wins());
    const add=(key,title)=>options.push([title,()=>navigate(key)]);
    if(trip.escort)add("beacon","护送磁羽鸮回塔");
    else {
      if(id)add(id,"前往 · "+points[id].label);
      for(const key of ["dew","chest","owl","secret"])if(key!==id && trackable(key))add(key,points[key].task);
      for(const side of Object.keys(sideNames)){
        const key=nextSideTask(side,trip);
        if(trackable(key))add(key,sideNames[side]+" · "+points[key].label);
      }
    }
    if(special())options.push(["完成远征，返回营地",()=>ctx.finish()]);
    if(!options.length)options.push(["继续散步",close]);
    const areas=ISLANDS.map(place=>(owns(place.needs)?"✓ ":"◇ ")+place.name).join("　");
    const items=Object.keys(names).filter(owns).map(key=>key==="fork"?(owns("forkSun")?"日航线":"月航线"):names[key]);
    dialog("群岛手记",areas+"<br>金点是目标，紫点是支线，蓝点是你。<br>"+
      (items.length?"已发现　"+items.join(" · "):"先到镜谷草甸向守桥人打听钟声。")+
      (!owns("secretWay")?"<br>接下守桥人的委托，赢得一场 3D 对决，就会出现通往月影岛的星桥。":"")+
      (!owns("wind")?"<br>救鹿后向西，去云帆崖试飞风筝。":"")+
      (!owns("crystal")?"<br>开闸后向东，让晶辉洞窟重现彩光。":"")+
      (special()?"<br>钟声恢复了！岩背犰已经加入对决阵容。":"")+
      "<br>摇杆或 WASD 移动，拖动画面转向，双指缩放。随时点左上角自动寻路。",options);
    const big=document.createElement("canvas");
    big.width=792;big.height=414;
    big.className="pq-chart";
    drawMap(big,trip,input.yaw,flags(),wins(),points,goal());
    const details=ui.dialog.querySelector("p");
    ui.dialog.querySelector(".pq-options").before(big);
    ui.dialog.append(details);
  }

  async function record(flag,success,cue="skill"){
    if(pending || disposed)return;
    pending=true;
    travel=[];
    try{
      const response=await ctx.event(flag);
      if(disposed)return;
      selected=null;
      if(flag==="owl")trip.escort=false;
      if(flag==="sluice")trip.puzzle=0;
      if(flag===trip.side)delete trip.side;
      ctx.cue(cue);
      ctx.burst(trip.x,.5,trip.z,ROSTER[active()].color,22);
      casting=.48;
      if(["owl","rescue","chime","secret","wind","crystal"].includes(flag))cheering=1.45;
      ctx.toast(success+(response?.earned?"　星砂 +"+response.earned:""));
    }catch{
      // The host displays the transport or stale-save error. Keep the same
      // interaction available so the player can retry without losing a clue.
    }finally{
      pending=false;
      hudAge=1;
    }
  }
  function swap(){
    if(!onFoot())return;
    trip.active=1-trip.active;
    ctx.burst(trip.x,.5,trip.z,ROSTER[active()].color);
    ctx.cue("tap");
    hudAge=1;
  }
  function jump(){
    if(!onFoot() || air>0 || velocity>0)return;
    if(!trip.escort && can("launch") && distance(trip,points.launch)<1.36){
      travel=[];selected=null;
      trip.side="wind";
      flight={time:0,x:trip.x,z:trip.z};
      ctx.cue("skill");
      return;
    }
    velocity=6.45;
    ctx.cue("dodge");
  }
  function repairKite(){
    function repair(){
      trip.sail=1;
      selected=null;
      ctx.cue("heal");
      ctx.burst(trip.x,.7,trip.z,0x8fffd8);
      ctx.toast("两翼平衡了！去风台上跳起来，跟紧风筝。");
    }
    const options=[];
    if(team.includes("grass"))options.push(["让芽角鹿织藤线",()=>{
      if(active()!=="grass")swap();
      repair();
    }]);
    const length=3+trip.variation%3;
    for(const n of [3,4,5])options.push([n+" 米",()=>n===length?repair():ctx.toast("风筝歪了，两翼的线要一样长。")]);
    dialog("云帆鼯的断线风筝","「风把我的手信吹到了崖顶！修好风筝，我们一起飞过去吧。」<br>"+
      "把 "+(2*length)+" 米的线平均分给两翼，每翼该用几米？",options);
  }
  function glide(dt){
    // The two rings are on the same arc as the kite. Keep simulation and
    // camera continuous and never save an airborne position as dry land.
    const from=flight.time/1.8, f=Math.min(1,(flight.time+=dt)/1.8);
    trip.x=flight.x+(-37.15-flight.x)*f;
    trip.z=flight.z+(points.wind.z-flight.z)*f;
    trip.yaw=-Math.PI/2;
    air=Math.sin(Math.PI*f)*2.45;
    for(let ring=1;ring<=2;ring++){
      if(from<ring/3 && f>=ring/3){
        ctx.cue(ring===1?"tap":"heal");
        ctx.burst(trip.x,air+.8,trip.z,0xffd875,12);
      }
    }
    if(f===1){
      air=flight=0;
      trip.sail=2;
      hudAge=1;
      ctx.toast("穿过双环！问问云帆鼯，手信写了什么。");
    }
  }
  function openLens(){
    const mix=spectrum(trip);
    const options=Object.keys(RAYS).map(key=>[points[key].label,()=>{
      if(!(mix.mask & RAYS[key].bit)){
        ctx.toast("这束光会冲淡目标颜色。看看石板上的配方。");
        return;
      }
      trip.rays=8;
      selected=null;
      ctx.cue("guard");
      navigate(key);
    }]);
    dialog("会发光的石板","「洞窟里的光熄了。我需要两束光，混出"+mix.name+"色才能醒来。」<br>"+
      "赤光和绿光合成黄，绿光和蓝光合成青，赤光和蓝光合成品红。<br>先去点亮哪一根光柱？",options);
  }
  function lightRay(id){
    const ray=RAYS[id],mix=spectrum(trip);
    if(!(mix.mask & ray.bit)){
      selected=null;
      ctx.toast("这里的光不合适，去找"+points[nextSideTask("crystal",trip)].label+"。");
      return;
    }
    function illuminate(){
      trip.rays|=ray.bit;
      selected=null;
      ctx.cue("skill");
      ctx.burst(points[id].x,1.7,points[id].z,ray.paint);
      const next=nextSideTask("crystal",trip);
      ctx.toast(next==="crystal"?"两束光合成了"+mix.name+"色！去见棱冠犀。":"光柱亮了！接下来找"+points[next].label+"。");
    }
    if(active()===ray.hero || active()==="light")return illuminate();
    const helper=team.find(hero=>hero===ray.hero || hero==="light");
    const options=helper?[["换"+ROSTER[helper].name+"引光",()=>{swap();illuminate();}]]:[];
    options.push(["对准洞心的晶簇",illuminate],["对准洞口的石板",()=>ctx.toast("洞口变亮了，光却没照进洞里。")]);
    dialog(points[id].label,"光从哪里汇合才能唤醒洞心的棱冠犀？",options);
  }
  function solveWind(){
    if(active()==="thunder")return record("beacon","雷电点亮风向仪！向东找守风人。");
    const compass=["北","东","南","西"], begin=trip.variation%4;
    const turn=trip.variation%2?1:3;
    const answer=(begin+turn)%4;
    dialog("风向仪","塔顶的风标正指向"+compass[begin]+"方。风车带它向"+
      (turn===1?"右":"左")+"转了四分之一圈，现在指向哪边？<br>顺时针顺序是北、东、南、西。",
      compass.map((name,i)=>[name,()=>{
        if(i===answer)record("beacon","风车转起来了！找到守风人，还可以在附近寻找迷路的小鸮。");
        else ctx.toast("齿轮没有扣上。再试试，向右是顺时针。");
      }]));
  }
  function solveSeal(id){
    const first=owns("forkSun")?"north":"south";
    if(!trip.puzzle){
      if(id!==first){
        ctx.toast("这一扇还没动。先转动"+points[first].label+"。");
        selected=null;
        return;
      }
      trip.puzzle=1;
      selected=null;
      ctx.cue("guard");
      ctx.burst(trip.x,1,trip.z,0xfee5a0);
      ctx.toast("第一道潮闸已开！去另一边接住潮水。");
    }else if(id===first)ctx.toast("这道闸已经打开，去另一边转动轮盘。");
    else record("sluice",owns("forkSun")?"太阳照亮水底的栈桥，去钟楼寻找短钟声。":"月光托起浮桥，前方的钟楼少了一拍。");
  }
  function ringBells(){
    const beats=owns("forkSun")?["短","短","长"]:["长","短","短"];
    const struck=[];
    function show(){
      dialog("找回钟楼的节拍", (owns("forkSun")?"晨钟先敲两下短音，最后一声要长。":"晚钟用长音开头，接着是两声短音。")+
        "<br>刚才敲了　"+(struck.join(" · ")||"等待第一声"), ["短","长"].map(note=>[note+"音",()=>{
          if(note!==beats[struck.length]){
            ctx.toast("节拍错开了。再听听提示，从第一声开始。");
            return;
          }
          ctx.cue(note==="短"?"tap":"heal");
          struck.push(note);
          if(struck.length===beats.length)record("chime","钟声唤醒了雪绒兔！去钟楼背面找守卫。","win");
          else show();
        }]));
    }
    show();
  }
  function interact(id=closest()){
    if(!onFoot())return;
    if(!id){
      if(travel.length){travel=[];hudAge=1;return;}
      navigate();
      return;
    }
    if(!activeObject(id) || distance(trip,points[id])>1.8)return;
    travel=[];
    trip.side=points[id].side;
    selected=null;
    trip.yaw=Math.atan2(points[id].x-trip.x,points[id].z-trip.z);
    switch(id){
      case "guide":
        dialog("守桥人的请求","昨夜钟楼漏了一拍，桥都断了。芽角鹿还困在冰晶里，你能去救它吗？<br>西边花田有星籽，东边泉眼有晨露。找到两样，就能唤醒沉睡的藤蔓。",
          [["交给我们",()=>record("guide","点击左上角的目标自动寻路，再点互动。")]]);
        break;
      case "seed":
        record("seed",owns("dew")?"星籽和晨露齐了，去救芽角鹿！":"收好星籽，泉眼在东边。","heal");
        break;
      case "dew":
        if(active()==="water")record("dew","潮沫獭潜入泉中取回晨露。","heal");
        else dialog("泉眼深处","晨露藏在水面下。让水系伙伴潜水，或者借荷叶把它托上来。",
          [...(team.includes("water")?[["换潮沫獭潜水",()=>{swap();record("dew","潮沫獭带回了晨露。","heal");}]]:[]),
            ["找一片荷叶",()=>dialog("荷叶上的水珠","哪片叶子能接住水珠？",[
              ["向上卷成小碗",()=>record("dew","晨露稳稳落在叶心。","heal")],
              ["向下倒扣",()=>ctx.toast("水珠滚回了泉眼。再试试吧。")]])]]);
        break;
      case "rescue":
        if(active()==="fire")record("rescue","融冰成功！北去高塔，或在手记选云帆崖。","win");
        else dialog("芽角鹿","「把星籽放在冰缝里，再滴上晨露。藤蔓就能撑开冰晶。」",
          [...(team.includes("fire")?[["换焰尾狐融冰",()=>{swap();record("rescue","芽角鹿加入队伍！手记已开放云帆崖。","win");}]]:[]),
            ["种下星籽",()=>record("rescue","青藤冲开冰晶！手记已开放云帆崖。","win")]]);
        break;
      case "kite":repairKite();break;
      case "launch":
        if(distance(trip,points.launch)<1.36)jump();
        else navigate("launch");
        break;
      case "wind":
        dialog("写给风的手信","「信上写着，下次要和朋友一起飞。风帮我实现愿望了！」",
          [["邀请云帆鼯同行",()=>record("wind","云帆鼯答应同行！回到营地就能编队。","win")]]);
        break;
      case "lens":openLens();break;
      case "red":case "green":case "blue":lightRay(id);break;
      case "crystal":
        dialog("棱冠犀的彩光","「原来两种光也能照出新的颜色。带我出去，看看天空的彩虹吧！」",
          [["邀请棱冠犀同行",()=>record("crystal","晶辉洞窟重现彩光，棱冠犀加入队伍！","win")]]);
        break;
      case "chest":
        if(active()==="rock")record("chest","岩背犰压下了踏板，宝箱打开了。");
        else if(distance(trip,points.chest)<=1.36)jump();
        else navigate("chest");
        break;
      case "beacon":
        if(trip.escort)record("owl","磁羽鸮找到了风向仪，愿意加入你的队伍！","win");
        else solveWind();
        break;
      case "owl":
        dialog("风里传来一声咕咕","「刚才一阵大风把我卷下了塔。能带我回到风向仪吗？」",
          [["带它回塔",()=>{trip.escort=true;selected=null;ctx.cue("heal");ctx.toast("小鸮跟上来了，带它回风向仪。");}]]);
        break;
      case "fork":
        dialog("守风人的两张海图","「神殿有两扇潮闸。日航线先转日轮，晚钟会变成晨钟。月航线先转月轮，要冒雨听晚钟。」",
          [["走日航线",()=>record("forkSun","日航线 · 先日后月，穿过栈桥去神殿。")],
            ["走月航线",()=>record("forkMoon","月航线 · 先月后日，沿浮桥去神殿。")]]);
        break;
      case "north": case "south":solveSeal(id);break;
      case "chime":ringBells();break;
      case "crown":
        dialog("钟楼守卫 · 岩背犰","「钟摆卡在镜谷的倒影里。到风铃森林和我过招，用合击打破它！」<br>岩背犰擅长反击。留意攻击预警，避开蓄力一击。",
          [["进入倒影，挑战守卫",()=>ctx.battle({boss:"rock",map:"forest"})]]);
        break;
      case "secret":
        dialog("星光洞里的夜翼蝠","「听，那是你在擂台上赢来的回声！我们一起去收集更多声音吧。」",
          [["邀请夜翼蝠同行",()=>record("secret","夜翼蝠成为了新伙伴！","win")]]);
        break;
    }
    hudAge=1;
  }

  function move(dt){
    let x=input.x,z=input.z;
    if(Math.hypot(x,z)>.07)travel=[];
    const goal=travel[0];
    fast=!!(goal||run||input.run);
    const step=speeds[trip.active]*(fast?1.4:.78)*dt;
    if(goal){
      const d=distance(trip,goal);
      const stop=travel.length===1 && (target()==="chest" || target()==="launch")?.42:0;
      if(d<=stop+step){
        if(!stop){trip.x=goal.x;trip.z=goal.z;}
        travel.shift();
        if(!travel.length){
          const p=points[target()];
          if(p)trip.yaw=Math.atan2(p.x-trip.x,p.z-trip.z);
          ctx.cue("tap");hudAge=1;
        }
        walking=false;
        return;
      }
      x=(goal.x-trip.x)/d;
      z=(goal.z-trip.z)/d;
    }
    walking=Math.hypot(x,z)>.07;
    if(!walking)return;
    trip.yaw=Math.atan2(x,z);
    const xx=trip.x+x*step,zz=trip.z+z*step;
    if(passable(xx,zz,flags(),wins())){trip.x=xx;trip.z=zz;}
    else if(goal){
      travel=[];
      ctx.toast("前面有障碍，挪动一下再试。");
    }else if(passable(xx,trip.z,flags(),wins()))trip.x=xx;
    else if(passable(trip.x,zz,flags(),wins()))trip.z=zz;
    else walking=false;
  }

  function step(dt){
    if(pending || dialogueOpen() || disposed){walking=false;return;}
    trip.clock=(trip.clock+dt)%240;
    casting=Math.max(0,casting-dt);
    cheering=Math.max(0,cheering-dt);
    if(flight){walking=false;glide(dt);}
    else move(dt);
    if(!flight && (velocity || air)){
      velocity-=16*dt;
      air+=velocity*dt;
      if(air<=0){
        air=velocity=0;
        if(can("chest") && distance(points.chest,trip)<1.36)record("chest","踏板弹开了宝箱！","heal");
      }
    }
    const d=distance(companion,trip);
    if(!walking){
      // Settle beside the leader. Otherwise a follower arriving from the north
      // may end up standing inside an NPC or a puzzle on the far side.
      const dx=Math.cos(input.yaw), dz=-Math.sin(input.yaw);
      for(let side=1;side>=-1;side-=2){
        const x=trip.x+dx*1.06*side-dz*.43, z=trip.z+dz*1.06*side+dx*.43;
        if(!passable(x,z,flags(),wins()))continue;
        companion.x+=(x-companion.x)*dt*6;
        companion.z+=(z-companion.z)*dt*6;
        break;
      }
    }else if(d>1.34){
      const fraction=Math.min(1,(d-1.34)*dt*7/d);
      companion.x+=(trip.x-companion.x)*fraction;
      companion.z+=(trip.z-companion.z)*fraction;
    }
    hudAge+=dt;
  }

  function syncHud(){
    const id=target(), p=points[id], nearest=closest();
    region=ISLANDS.find(island=>insideIsland(island,trip.x,trip.z))||region;
    const time=trip.clock>60&&trip.clock<180?"夜":"昼";
    const place=region.name+" · "+time+(weather()?"雨":"晴");
    const task=flight?"乘风穿过双环":trip.escort?"护送磁羽鸮回风向仪":p?.task||"完成远征，返回营地";
    const tip=flight?"跟着风筝自动滑翔":p?Math.round(distance(trip,p))+" 米 · "+(travel.length?"点此停止":distance(trip,p)<1.69?"点此互动":"点此寻路"):"打开手记";
    const heading=place+task+tip;
    if(heading!==lastTask){
      lastTask=heading;
      const [small,strong,span]=ui.go.children;
      small.textContent=place;strong.textContent=task;span.textContent=tip;
    }
    const use=flight?"滑翔中":nearest?label(nearest):travel.length?"停止":p?"寻路":"手记";
    if(use!==lastUse){
      lastUse=use;
      ui.use.innerHTML=shortcut(use,"E");
    }
    if(ui.use.dataset.ready!==String(!!nearest))ui.use.dataset.ready=String(!!nearest);
    const swapText=ROSTER[active()].name;
    if(swapText!==lastSwap){
      lastSwap=swapText;
      ui.swap.innerHTML=shortcut("切换 · "+ROSTER[team[1-trip.active]].name,"Q");
      ui.swap.title="当前伙伴 · "+swapText;
    }
    if(Math.abs(trip.x-chart.x)>.1 || Math.abs(trip.z-chart.z)>.1 || Math.abs(input.yaw-chart.angle)>.025 ||
       chart.goal!==p || chart.flags!==flags().length || chart.escort!==trip.escort || chart.wins!==wins()){
      drawMap(ui.minimap,trip,input.yaw,flags(),wins(),points,p);
      chart.x=trip.x;chart.z=trip.z;chart.angle=input.yaw;
      chart.goal=p;chart.flags=flags().length;chart.escort=trip.escort;chart.wins=wins();
    }
    hudAge=0;
  }

  function render(){
    if(hudAge>.1)syncHud();
    const t=trip.clock;
    const act=air?"jump":casting?"cast":walking?(fast?"run":"walk"):cheering?"win":"idle";
    for(let i=0;i<heroes.length;i++){
      const actor=heroes[i], player=i===trip.active;
      const {root}=actor;
      root.position.set(player?trip.x:companion.x,player?air:0,player?trip.z:companion.z);
      root.rotation.y=player?trip.yaw:Math.atan2(trip.x-companion.x,trip.z-companion.z);
      root.scale.setScalar(player?1:.71);
      actor.animate(player?act:walking?"run":"idle",player&&act==="cast"?.48-casting:t);
    }
    shadow.position.set(trip.x,.04,trip.z);
    const low=(ctx.getQuality?.()??ctx.quality)==="low";
    for(const id of guestIds){
      const p=points[id], escort=id==="owl"&&trip.escort;
      const d2=(trip.x-p.x)**2+(trip.z-p.z)**2;
      if(!escort && (owns(id) || d2>(low?121:225) || (id==="owl"&&!owns("beacon")) || (p.side&&!can(id)))){
        if(guests[id])guests[id].root.visible=false;
        continue;
      }
      const guest=guests[id]??=character(...guestsAt[id]);
      const tick=Math.floor(t*15);
      if(guest.root.visible && low && d2>36 && !escort && guest.tick===tick)continue;
      guest.root.visible=true;
      guest.tick=tick;
      guest.root.position.set(escort?companion.x:p.x,escort?1.46:0,escort?companion.z:p.z);
      guest.root.rotation.y=Math.atan2(trip.x-guest.root.position.x,trip.z-guest.root.position.z);
      guest.animate(escort?"run":"idle",t);
    }
    land.update(trip,flags(),wins(),goal(),weather(),flight?air:0);
    const narrow=ctx.camera.aspect<.9;
    ctx.look(trip.x,.76+air*.15,trip.z,narrow?10.85:8.9,.66);
  }

  ui.go.onclick=()=>{if(!onFoot())return;if(travel.length){travel=[];hudAge=1;}else navigate();};
  ui.map.onclick=journal;
  bindPress(ui.jump,jump);
  bindPress(ui.use,()=>interact());
  bindPress(ui.swap,swap);
  bindPress(ui.run,()=>{
    if(!onFoot())return;
    run=!run;
    ui.run.setAttribute("aria-pressed",String(run));
    ui.run.textContent=run?"走路":"奔跑";
  });
  ctx.bind({KeyE:()=>interact(),Space:jump,KeyQ:swap,KeyM:()=>dialogueOpen()?close():journal(),
    Digit1:()=>choose(0),Digit2:()=>choose(1),Digit3:()=>choose(2),Digit4:()=>choose(3)});
  if(special())dialog("钟楼的最后一拍","钟摆重新摇了起来，岛上的桥都亮了。岩背犰加入了队伍，可以在营地编入阵容。",
    [["继续探索支线",close],["完成远征，返回营地",()=>ctx.finish()]]);
  return {
    step,render,snapshot:()=>flight?{...trip,x:flight.x,z:flight.z}:{...trip},
    dispose(){
      disposed=true;
      actors.forEach(actor=>actor.dispose());
      shadow.removeFromParent();
      land.dispose();
      ui.box.remove();
    }
  };
}
