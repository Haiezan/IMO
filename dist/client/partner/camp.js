import * as T from "../speed-chase/three.module.min.js";
import {randomSequence} from "../speed-chase/world-kit.js";
import {ROSTER, FIELDS, MODES, traits, IDS} from "./combat.js";
import {ISLANDS} from "./quests.js";

export const BADGES={first:"擂台初胜",trio:"三波不倒",boss:"首领克星",streak:"三连胜",rescue:"林间救援",crown:"重鸣星钟",secret:"月影来客",wind:"乘风逐帆",crystal:"晶洞回声"};
const hints={grass:"在镜谷救出芽角鹿",ice:"敲响钟楼的三声钟",thunder:"帮迷路的磁羽鸮回家",rock:"击败钟楼守卫",light:"赢得擂台首领挑战",dark:"在月影岛相遇",wind:"救援后去云帆崖",crystal:"开闸后探访晶辉洞窟"};
const hex=id=>"#"+ROSTER[id].color.toString(16).padStart(6,"0");
const name=id=>ROSTER[id].name;
const button=(key,value,label,active=false,disabled=false)=>'<button type="button" data-pi="'+key+'" data-val="'+value+'" aria-pressed="'+active+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
function row(key,items,current){
  return '<div class="pi-row">'+Object.entries(items).map(([id,text])=>button(key,id,text,current===id)).join("")+'</div>';
}
export function preview({scene,kit,actor,look,camera,chosen,reduced,burst}){
  const rand=randomSequence(247), decor=kit.pieces(), land=kit.pieces();
  scene.background=new T.Color(0x81cfee);
  scene.fog=new T.FogExp2(0xc5eeff,.049);
  const sea=new T.Mesh(kit.keep(new T.CircleGeometry(75,80)),kit.keep(new T.MeshBasicMaterial({color:0x43c5d2})));
  sea.rotation.x=-Math.PI/2;sea.position.y=-1.32;scene.add(sea);
  const gold=0xffcb57,ivory=0xfff4d5;
  for(let i=0;i<28;i++){
    const a=i*2.4,d=9+rand()*20,x=Math.cos(a)*d,z=Math.sin(a)*d;
    const y=rand()*3+2;
    decor.hill(i%2?0x80aeaa:0x5bb7a1,x,-2,z,4,y*1.7,5)
      .hill(0xa8da7c,x,y*.73-2,z,3.8,y*.6,4.5);
    for(let j=-1;j<=1;j++)decor.hill(0xffffff,x+j*1.4,2+y-j*j*.43,z,3,1.55,2.6);
  }
  for(let i=0;i<180;i++)decor.box(0xc8ffff,rand()*42-21,-1.3,rand()*42-21,rand()+.1,.025,.1);
  for(let i=0;i<9;i++){
    const a=i*.78,x=Math.cos(a)*4,z=Math.sin(a)*4;
    land.hill(0x957159,x,-1.2,z,3,2,3).hill(0x94cf61,x,-.545,z,2.65,1.02,2.4);
  }
  land.tube(0x9bd76d,0,-.64,0,8.6,1.18,8.6);
  for(const [x,z,s] of [[-3,-1,1.2],[2.9,-2,.8],[3.4,.5,1.1],[-2,3,1]]){
    land.tube(0x9c5b46,x,.53,z,.24,1.4,.24);
    for(let i=0;i<3;i++)land.cone([0x198773,0x25ab78,0x7cd568][i],x,.99+i*.54*s,z,(1.73-i*.34)*s,1.7*s,(1.73-i*.34)*s);
  }
  for(let i=0;i<135;i++){
    const a=rand()*6.28,d=1.7+rand()*2.4,x=Math.cos(a)*d,z=Math.sin(a)*d;
    land.cone(0x5db65a,x,.027,z,.11,.21,.1,.2,a,.33);
    if(i%4===0)land.gem([gold,ivory,0xff9769][i%3],x,.145,z,.15);
  }
  land.tube(0xa2654c,0,.025,0,3.5,.23,3.5).tube(0xf5c781,0,.145,0,3.41,.075,3.41)
    .tube(0xffebbb,0,.19,0,3.26,.033,3.26).tube(0x65c6bc,0,.212,0,2.83,.055,2.83);
  for(let i=0;i<14;i++){
    const a=i*Math.PI/7;
    land.box(0xffdd88,1.5*Math.sin(a),.215,1.5*Math.cos(a),.13,.02,.13,0,a+.78);
  }
  for(let s of [-1,1]){
    land.tube(0x9b5945,s*1.98,1,-1.62,.09,2.1,.09)
      .star(gold,s*1.98,2.08,-1.62,.42,.42,.1)
      .box(s===1?0xff8150:0xffc445,s*1.98,1.55,-1.62,.48,.72,.06)
      .star(ivory,s*1.98,1.59,-1.58,.26,.26,.04);
  }
  land.instances(scene);decor.instances(scene,false,false);
  const hero=actor(chosen),shade=kit.shadow();
  shade.scale.set(1.75,1,1.24);shade.position.y=.25;
  hero.root.position.y=.24;hero.root.scale.setScalar(1.21);
  scene.add(hero.root,shade);
  let age=0;
  return {step(dt){age+=dt;},
    render(){
      const close=camera.aspect<1;
      look(0,1.22,0,close?Math.max(4.1,3.8/camera.aspect):4.55,.21);
      hero.root.rotation.y=.12+(reduced?0:.16*Math.sin(age*1.7));
      hero.animate(age<.83&&!reduced?"win":"idle",age);
    },
    dispose(){hero.dispose();}};
}

function details(state){
  const {chosen:id,team,profile:p}=state, spec=ROSTER[id], hero=p.heroes[id], known=p.roster.includes(id);
  const info=traits(id,hero);
  return '<div class="pi-cards">'+IDS.map(k=>button("choose",k,
    '<i style="--tone:'+hex(k)+'">'+ROSTER[k].element+'</i>'+name(k)+
    '<small>'+(p.roster.includes(k)?(team.includes(k)?(team[0]===k?"首发":"接力"):"Lv."+p.heroes[k].level):"未结识")+'</small>',k===id)).join("")+'</div>'+
    '<h3>'+name(id)+' · '+spec.role+' <small>克制'+ROSTER[spec.strong].element+'系</small></h3>'+
    '<div class="pi-stats">生命 '+info.maxHp+'　攻击 '+info.attack.toFixed(1)+'　防御 '+info.defense+'　速度 '+info.speed.toFixed(1)+'</div>'+
    '<p><b>'+spec.skill+'</b>　'+spec.description+'<br><b>被动</b>　'+spec.passive+'<br><b>'+spec.ultimate+'</b>　'+spec.special+'</p>'+
    (known?'<div class="pi-row">'+button("slot",0,"设为首发",id===team[0])+button("slot",1,"设为接力",id===team[1])+'</div>'+
      '<h3>训练 · Lv.'+hero.level+' <small>亲密度 '+hero.bond+'/15 · 合击 +'+info.link+'</small></h3>'+
      '<div class="pi-row">'+button("train","level",hero.level===5?"已满级":"训练 · "+hero.level+" 星砂",false,hero.level===5||hero.level>p.shards)+
      button("train","skin",hero.skin?"换回原色":"星辉外观",hero.skin,hero.level<3)+'</div>'+
      '<p>3 级进化并解锁星辉外观，5 级再次进化。装备在下次开战时生效。</p>'+
      row("train",{power:"攻击 +7%",guard:"生命 +8",speed:"速度 +0.38"},hero.gear):
      '<p class="pi-note">结识条件 · '+hints[id]+'</p>');
}

function records(p){
  const routes={
    meadow:["","起点"],spire:["rescue","救出芽角鹿"],
    tide:[p.discoveries.includes("forkSun")?"forkSun":"forkMoon","选择航线"],
    clock:["sluice","开启潮闸"],moon:["secret","擂台初胜后接任务"],
    wind:["wind","救援后造访"],crystal:["crystal","开启潮闸后造访"]
  };
  return '<h3>群岛图鉴 · '+p.roster.length+'/'+Object.keys(ROSTER).length+' 位伙伴</h3><p>'+ISLANDS.map(v=>{
    const [key,hint]=routes[v.id];
    return (!key||p.discoveries.includes(key)?"◆ ":"◇ ")+v.name+" · "+hint;
  }).join("<br>")+'</p>'+
    '<h3>首领图鉴</h3><p>'+Object.values(FIELDS).map(f=>f.name+" · "+name(f.boss)+"　"+ROSTER[f.boss].skill).join("<br>")+
    '<br>鸣星钟楼 · 岩背犰　琥珀甲</p><h3>纪念章 · '+p.badges.length+'/'+Object.keys(BADGES).length+'</h3><div class="pi-ribbons">'+
    Object.entries(BADGES).map(([id,title])=>'<span class="'+(p.badges.includes(id)?"got":"")+'">'+title+'</span>').join("")+'</div>'+
    '<h3>近期战报</h3>'+(p.history.map(v=>'<p>'+v.day+'　'+(MODES[v.mode]||"钟楼守卫")+' · '+(v.win?"胜":"惜败")+' '+v.rank+
      '<br>'+name(v.mvp)+'　伤害 '+v.damage+'　治疗 '+v.heal+'　'+v.seconds+' 秒</p>').join("")||'<p>第一次对战后，这里会记录最佳伙伴和比赛结果。</p>');
}
export function campMarkup(state){
  const {slot,profile:p,team,tab,mode,map,level,control,fee,blocked,collection}=state;
  const duel=slot==="duel", run=p.runs[slot], display=run?.team||team;
  const tier=["初见","青叶","潮汐","星冠"][[1,4,10].filter(n=>p.wins>=n).length];
  const modeHints={duel:"击败一位对手，解锁月影岛的秘密通道。",survival:"连续迎战三位不同对手，留意替补的体力。",boss:"守卫会改变招式。赢下挑战，结识曦羽雀。"};
  const play=duel?'<h3>选择对决</h3>'+row("mode",MODES,mode)+'<p>'+modeHints[mode]+'</p>'+
    '<h3>竞技场</h3>'+row("map",Object.fromEntries(Object.entries(FIELDS).map(([k,v])=>[k,v.name])),map)+
    '<p>'+FIELDS[map].hint+'</p>'+row("level",{easy:"入门",hard:"挑战"},level):
    '<h3>寻找消失的钟声</h3><p>镜谷的风铃停了。跟着守桥人的线索，帮芽角鹿脱困，再去唤醒远方的星钟。</p>'+
    '<ol class="pi-route">'+ISLANDS.slice(0,4).map((v,i)=>'<li>'+v.name+'</li>').join("")+'</ol><p>点任务自动带路，救援后可去云帆崖，开闸后可探访晶辉洞窟。对决获胜后，可以去月影岛寻访夜翼蝠。</p>';
  return '<header><div class="pi-row">'+button("exit","","‹ 返回")+'<strong>伙伴群岛</strong></div>'+
    '<div class="pi-row"><span>✦ '+p.shards+' 星砂</span>'+button("options","","设置")+'</div></header>'+
    '<div class="pi-label"><b>'+name(state.chosen)+'</b>　'+ROSTER[state.chosen].element+'系 · '+ROSTER[state.chosen].role+'　Lv.'+p.heroes[state.chosen].level+'</div>'+
    '<section class="pi-panel"><div class="pi-tabs">'+row("tab",{play:"出发",team:"编队与训练",records:"图鉴"},tab)+'</div>'+
    '<div class="pi-page">'+(tab==="team"?details(state)+'<p>收藏映射 · '+collection.length+' 张贴纸提供群岛出场资格和原色变化。胜利增加亲密度，每 3 点提高合击效果。</p>':
      tab==="records"?records(p):
      row("world",{duel:"伙伴对决",expedition:"伙伴远征"},slot)+'<p class="pi-score">'+tier+'段　'+p.wins+' 胜 / '+p.matches+' 场　连胜 '+p.streak+'　最佳 '+p.best+'</p>'+
      (duel?'<button class="pl-invite" data-pi="live"><b>好友实时赛</b><span>双人同阶 · 创建或加入 ›</span></button>':"")+
      (run?'<h3>旅程已保存</h3><p>'+(duel?FIELDS[run.map].name+' · '+MODES[run.mode]:"已探索 "+p.flags.length+" 处线索")+'。继续游戏不会再次扣票。</p>'+button("abandon","","结束这次旅程"):
        play+'<h3>'+(duel?"操作方式":"首领战操作")+'</h3>'+row("control",{manual:"手动",assist:"辅助",auto:"自动"},control)+
        '<p>辅助模式会自动普攻。首次完成不同挑战可获得星砂。</p>')+
      '<div class="pi-formation"><span>首发 <b>'+name(display[0])+'</b>　接力 <b>'+name(display[1])+'</b></span>'+button("tab","team",run?"查看":"调整")+'</div>'+
      (blocked?'<p class="pi-note">'+blocked+'</p>':""))+'</div>'+
    '<footer>'+button(tab==="play"?"start":"tab","play",tab!=="play"?"确定 · 回到出发":run?"继续旅程":(duel?"进入擂台":"前往镜谷")+(fee?" · "+fee+" 积分":" · 免费"),false,tab==="play"&&!!blocked)+'</footer></section>';
}
