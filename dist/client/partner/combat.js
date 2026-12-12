/** Fixed-step partner arena. Coordinates are metres on the shared XZ plane.
 * No Three, DOM or wall clock here. All fight state (including wind-ups) is serializable. */
export const ROSTER={
  fire:{name:"焰尾狐",element:"火",role:"突击",color:0xff7342,hp:86,attack:13,defense:4,speed:4.4,range:2.5,strong:"grass",
    skill:"星火爪",description:"点燃对手，持续 4 秒",effect:"burn",power:1.25,passive:"攻击燃烧目标伤害提高 20%",
    ultimate:"焰尾流星",special:"引爆余烬并再次点燃",burst:2.4},
  water:{name:"潮沫獭",element:"水",role:"治疗",color:0x32bdec,hp:94,attack:10,defense:6,speed:4,range:3.7,strong:"fire",
    skill:"潮汐泡泡",description:"攻击并恢复 13 点生命",effect:"heal",power:1.2,passive:"治疗泉额外恢复 10 点生命",
    ultimate:"满月潮歌",special:"全队各恢复 24 点生命",burst:2.05},
  grass:{name:"芽角鹿",element:"草",role:"辅助",color:0x6fce55,hp:93,attack:11,defense:5,speed:4.3,range:3.3,strong:"water",
    skill:"绽叶",description:"缠绕减速，每秒恢复 3 点生命",effect:"grow",power:1.3,passive:"在场时队友的回能速度翻倍",
    ultimate:"森之序曲",special:"持续回复并缠住对手",burst:2.45},
  thunder:{name:"磁羽鸮",element:"雷",role:"速攻",color:0xffc928,hp:80,attack:12,defense:3,speed:4.6,range:3.4,strong:"ice",
    skill:"鸣雷",description:"击晕并打断蓄力",effect:"stun",power:1.34,passive:"每次成功闪避额外获得 15 能量",
    ultimate:"极光磁暴",special:"延长眩晕，打断大招",burst:2.5},
  ice:{name:"雪绒兔",element:"冰",role:"控制",color:0x7edfea,hp:88,attack:11,defense:5,speed:4.4,range:3.7,strong:"crystal",
    skill:"冰晶弹",description:"减速 4 秒，减缓蓄力",effect:"freeze",power:1.38,passive:"不受冰面和减速影响",
    ultimate:"霜雪舞会",special:"冻结对手，打断蓄力",burst:2.5},
  rock:{name:"岩背犰",element:"岩",role:"防御",color:0xd49757,hp:109,attack:10,defense:10,speed:3.7,range:2.6,strong:"thunder",
    skill:"琥珀甲",description:"获得 16 点护盾",effect:"shield",power:1.16,passive:"守护反击额外造成 6 点伤害",
    ultimate:"山脊回响",special:"护盾加倍并震晕对手",burst:2.3},
  light:{name:"曦羽雀",element:"光",role:"增益",color:0xffdf73,hp:87,attack:11,defense:4,speed:4.6,range:3.6,strong:"dark",
    skill:"晨曦",description:"全队伤害提高 35%，持续 5 秒",effect:"boost",power:1.2,passive:"入场时额外获得 15 能量",
    ultimate:"虹光之歌",special:"全队增伤并获得护盾",burst:2.25},
  dark:{name:"夜翼蝠",element:"暗",role:"游击",color:0xba88ed,hp:84,attack:13,defense:4,speed:4.5,range:2.8,strong:"light",
    skill:"月影回旋",description:"回复本次伤害的一半",effect:"drain",power:1.35,passive:"生命不足一半时免伤 25%",
    ultimate:"夜之幕",special:"吸收伤害并暂时获得护盾",burst:2.55},
  wind:{name:"云帆鼯",element:"风",role:"牵制",color:0x3ad7c2,hp:82,attack:11,defense:4,speed:4.8,range:3.8,strong:"rock",
    skill:"掠风翻",description:"推开未守护的对手，重置闪避",effect:"gust",power:1.26,passive:"闪避时清除减速",
    ultimate:"风眼回旋",special:"强风击退并打断蓄力，重置全队闪避",burst:2.32},
  crystal:{name:"棱冠犀",element:"晶",role:"护卫",color:0xe47ebe,hp:102,attack:10,defense:8,speed:3.9,range:2.9,strong:"wind",
    skill:"棱光壁",description:"获得 12 点护盾，每次成功守护额外加 2 点，最多 20 点",effect:"prism",power:1.18,passive:"主动接力时转交剩余护盾，合计上限 28 点",
    ultimate:"双星结界",special:"全队各得 18 点护盾，重置接力",burst:2.2}
};
export const IDS=Object.keys(ROSTER);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const RADIUS=6.85;
export const COST={skill:25,ultimate:75};
export const COOLDOWN={attack:1.1,skill:4,ultimate:9,guard:2.9,dodge:2.3,swap:3.8};
export const MODES={duel:"自由对决",survival:"三波连战",boss:"首领挑战"};
export const FIELDS={
  forest:{name:"风铃森林",boss:"grass",hint:"走近绿心疗伤，金星充能",posts:[[-3.4,2.4],[3.4,-2.4]]},
  ice:{name:"极光冰湾",boss:"ice",hint:"当心蓝色冻圈，踩中会减速",posts:[[-3,-2.6],[3,2.6]]},
  lava:{name:"熔光遗迹",boss:"fire",hint:"橙圈即将喷发，离开圈内",posts:[[0,-3.8],[0,3.8]]}
};

export function traits(id,hero={}){
  const spec=ROSTER[id], lv=clamp((hero.level||1)-1,0,4);
  return {
    maxHp:spec.hp+lv*3+(hero.gear==="guard"?8:0),
    attack:spec.attack*(1+lv*.025+(hero.gear==="power"?.07:0)),
    defense:spec.defense,speed:spec.speed+(hero.gear==="speed"?.38:0),
    link:Math.min(5,Math.floor((hero.bond||0)/3))
  };
}
function fighter(id,hero,x){
  const stats=traits(id,hero);
  return {id,...stats,x,z:0,hp:stats.maxHp,energy:id==="light"?51:36,facing:Math.sign(-x)*Math.PI/2,
    pose:"idle",motion:0,t:0,hold:0,shield:0,slow:0,stun:0,boost:0,burn:0,grow:0,ward:0,guard:0,dodge:0,
    dx:0,dz:0,lock:0,cd:{attack:0,skill:0,guard:0,dodge:0,ultimate:0},dealt:0,healed:0};
}
function pose(p,key,hold=0){
  if(p.pose!==key||hold>0)p.t=0;
  p.pose=key;p.hold=hold;
}
function addEnergy(p,n){p.energy=Math.min(100,p.energy+n);}
function move(p,dx,dz,speed,dt,map){
  const length=Math.hypot(dx,dz);
  if(length>.02){
    const step=speed*dt/Math.max(1,length);
    p.x+=dx*step;p.z+=dz*step;
    p.facing=Math.atan2(dx,dz);
    for(const [x,z] of FIELDS[map].posts){
      const ux=p.x-x,uz=p.z-z,d=Math.hypot(ux,uz);
      if(d<1.06){
        p.x=x+1.06*(d===0?1:ux/d);
        p.z=z+1.06*(d===0?0:uz/d);
      }
    }
    const radius=Math.hypot(p.x,p.z);
    if(radius>RADIUS){p.x*=RADIUS/radius;p.z*=RADIUS/radius;}
  }
  if(p.hold<=0)pose(p,length<.02?"idle":speed*Math.min(length,1)<2.25?"walk":"run");
}
// Several short pushes use the walking collision rules even at a pillar.
function repel(source,target,length,map){
  if(target.guard||target.dodge||!target.hp)return;
  const d=distance(source,target)||1;
  const x=(target.x-source.x)/d,z=(target.z-source.z)/d,angle=target.facing;
  const steps=Math.ceil(length/.25);
  for(let i=0;i<steps;i++)move(target,x,z,length/steps,1,map);
  target.facing=angle;
  if(!target.hold)pose(target,"hit",.19);
}
// Nudge paths around a post in the direction of the less obstructed tangent.
function approach(p,q,speed,dt,map){
  let dx=q.x-p.x,dz=q.z-p.z;
  for(const [x,z] of FIELDS[map].posts){
    const ux=x-p.x,uz=z-p.z,d=Math.hypot(ux,uz);
    if(d>=1.85||ux*dx+uz*dz<=0)continue;
    const cross=ux*dz-uz*dx;
    if(Math.abs(cross)<1.1*Math.hypot(dx,dz)){
      const side=cross<0?-1:1;
      dx=-uz*side;dz=ux*side;
      break;
    }
  }
  move(p,dx,dz,speed,dt,map);
}
function advance(p,dt){
  p.t+=dt;
  p.hold=Math.max(0,p.hold-dt);
  for(const key of TIMERS)p[key]=Math.max(0,p[key]-dt);
  for(const key in p.cd)p.cd[key]=Math.max(0,p.cd[key]-dt);
  if(!p.ward)p.shield=0;
}
const TIMERS=["lock","slow","stun","boost","ward","guard","dodge"];
const STYLES={
  fire:"rush",water:"ranged",grass:"ranged",thunder:"skirmish",
  ice:"ranged",rock:"guard",light:"guard",dark:"skirmish",wind:"skirmish",crystal:"guard"
};
export const STANCE={rush:"突进",ranged:"远攻",skirmish:"游击",guard:"格挡"};
export function commandRange(p,action){
  return action==="attack"?ROSTER[p.id].range:action==="skill"?5.3:6.5;
}
// Both HUDs explain local input in the same terms. A live match is always
// adjudicated by its host, including distance, cooldown and energy checks.
export function commandReason(s,action){
  const p=s.team[s.active];
  if(s.delay>0||s.result)return "等待登场";
  if(p.stun>0)return "眩晕中";
  if(action==="swap")return !s.team[1-s.active]?.hp?"伙伴休息中":s.swap>0?"接力冷却中":p.dodge>0?"正在闪避":"";
  if(p.cd[action]>0)return "正在冷却";
  if(p.dodge>0)return "正在闪避";
  if(action==="dodge"||action==="guard")return "";
  if(p.guard>0||p.lock>0)return "稍等一下";
  if(p.energy<COST[action])return "需要 "+COST[action]+" 能量";
  if(distance(p,s.enemy)>commandRange(p,action))return "走近对手再出招";
  return "";
}
const noop=()=>{};
export class Combat {
  constructor({team=["fire","water"],profile={},level="easy",mode="duel",map="forest",control="assist",boss,saved,seed}={},emit=noop){
    this.emit=emit;
    this.map=map;this.level=level;this.mode=mode;
    this.total=mode==="survival"?3:1;
    if(saved?.v===1 && Array.isArray(saved.team) && saved.team.length===team.length && team.every((id,i)=>id===saved.team[i]?.id) &&
      saved.enemy && IDS.includes(saved.enemy.id) && saved.map===map && saved.mode===mode){
      this.s=JSON.parse(JSON.stringify(saved));
      this.s.opponents??=[saved.enemy.id];
      return;
    }
    this.s={
      v:1,mode,map,control,seed:seed??Math.floor(Math.random()*4294967296),
      team:team.map(id=>fighter(id,profile.heroes?.[id],-2.6)),active:0,swap:0,
      waves:0,opponents:[],time:0,clock:0,delay:0,link:0,chain:0,chainTime:0,phase:1,enemy:null,
      guard:0,dodges:0,skills:0,swaps:0,links:0,record:0,highlight:"",
      orbs:[{kind:"heal",x:-.45,z:-2.15,cd:0},{kind:"energy",x:.45,z:2.15,cd:0}],
      trap:null,warning:null,arenaTimer:5,result:null
    };
    this.spawn(boss);
  }
  random(){
    const s=this.s;
    s.seed=(Math.imul(s.seed,1664525)+1013904223)>>>0;
    return s.seed/4294967296;
  }
  get player(){return this.s.team[this.s.active];}
  get enemy(){return this.s.enemy;}
  snapshot(){return JSON.parse(JSON.stringify(this.s));}
  get boss(){return this.mode==="boss";}
  get hard(){return this.level==="hard"||this.s.waves===2;}
  spawn(boss){
    const s=this.s;
    const options=IDS.filter(id=>!s.opponents.includes(id)&&id!==this.player.id);
    const id=this.boss?(boss||FIELDS[this.map].boss):options[Math.floor(this.random()*options.length)];
    s.opponents.push(id);
    const e=s.enemy=fighter(id,{},2.6);
    e.style=STYLES[e.id];
    e.maxHp=e.hp=Math.round(e.maxHp*(this.boss?3.95:this.total===1?2.03:1.28+s.waves*.24));
    s.warning=s.trap=null;s.phase=1;s.arenaTimer=5;
    s.next=1.2;s.turns=0;s.side=this.random()>.5?1:-1;
    this.player.x=-2.6;this.player.z=0;
    this.player.facing=Math.PI/2;
  }
  heal(p,n){
    if(p.hp<=0)return;
    const value=Math.min(p.maxHp-p.hp,n);
    if(value<=0)return;
    p.hp+=value;p.healed+=value;
    this.emit("heal",p,value);
  }
  shield(p,n){p.ward=5;p.shield=Math.max(p.shield,n);}
  hurt(p,amount,source,kind){
    if(p.hp<=0)return 0;
    const s=this.s;
    if(p.dodge>0){
      if(p!==this.enemy){
        s.dodges++;addEnergy(p,p.id==="thunder"?25:10);
        this.emit("evade",p);
      }
      return 0;
    }
    let damage=amount*(1-p.defense*.025);
    if(p.id==="dark"&&p.hp*2<p.maxHp)damage*=.75;
    if(p.guard>0){
      const perfect=p.guard>.72 && p!==this.enemy;
      damage*=perfect?0:.2;
      if(p!==this.enemy){
        s.guard++;addEnergy(p,perfect?24:12);
        if(perfect&&source===this.enemy)this.hurt(source,p.id==="rock"?16:10,p,"counter");
      }
      if(this.hard&&p===this.enemy&&source===this.player&&kind!=="counter"&&kind!=="burn"){
        // Challenging opponents punish into-guard spam. A player can wait
        // for the guard to fall, then spend energy after the brief window.
        s.chain=0;
        this.hurt(source,7,null,"counter");
      }
      this.emit(perfect?"counter":"block",p);
    }
    const absorbed=Math.min(p.shield,Math.round(damage));
    p.shield-=absorbed;
    const dealt=Math.min(p.hp,Math.round(damage)-absorbed);
    if(dealt>0){
      p.hp-=dealt;
      if(source)source.dealt+=dealt;
      if(p===this.enemy && dealt>s.record){
        s.record=dealt;s.highlight=kind;
      }
      if(!p.guard && !p.dodge && !p.hold)pose(p,"hit",.19);
      this.emit("hurt",p,dealt,kind);
    }else if(absorbed)this.emit("block",p);
    return dealt;
  }
  swap(forced){
    const s=this.s,p=this.player,q=s.team[1-s.active];
    if(!q?.hp||(!forced&&(s.swap>0||p.stun>0||p.dodge>0)))return false;
    s.active=1-s.active;
    q.x=p.x;q.z=p.z;q.facing=p.facing;
    q.guard=q.dodge=q.stun=q.lock=0;
    if(!forced){
      s.swaps++;
      s.link=s.chain>=2?3:0;
      if(q.id==="light")addEnergy(q,15);
      if(p.id==="crystal"&&p.shield){
        const amount=Math.min(p.shield,Math.max(0,28-q.shield));
        if(amount){
          this.shield(q,q.shield+amount);
          p.shield-=amount;
          this.emit("relayShield",q,amount);
        }
      }
    }else s.link=0;
    s.swap=COOLDOWN.swap;
    s.chain=s.chainTime=0;
    pose(q,"jump",.35);
    this.emit("swap",q,s.link);
    return true;
  }
  range(action){return commandRange(this.player,action);}
  reason(action){return commandReason(this.s,action);}
  action(key,input){
    if(!Object.hasOwn(COOLDOWN,key)||this.reason(key))return false;
    if(key==="swap")return this.swap(false);
    const s=this.s,p=this.player,e=this.enemy,spec=ROSTER[p.id];
    p.cd[key]=COOLDOWN[key];
    if(key==="guard"){
      p.guard=.98;pose(p,"guard",.98);this.emit("guard",p);
    }else if(key==="dodge"){
      let dx=input?.x||0,dz=input?.z||0;
      if(Math.hypot(dx,dz)<.05){dx=p.z-e.z;dz=e.x-p.x;}
      const dist=Math.hypot(dx,dz)||1;
      p.dx=dx/dist;p.dz=dz/dist;p.guard=0;p.dodge=.36;
      if(p.id==="wind")p.slow=0;
      if(s.warning && distance(p,s.warning)<=s.warning.r)s.warning.dodged=s.active;
      pose(p,"dodge",.36);this.emit("dodge",p);
    }else{
      const ultimate=key==="ultimate",basic=key==="attack";
      p.facing=Math.atan2(e.x-p.x,e.z-p.z);
      p.lock=ultimate?.7:basic?.3:.46;
      pose(p,ultimate?"ultimate":basic?"attack":"cast",p.lock);
      let damage=p.attack*(p.boost?1.35:1)*(spec.strong===e.id?1.23:ROSTER[e.id].strong===p.id?.91:1);
      if(p.id==="fire"&&e.burn>0)damage*=1.2;
      if(basic){
        s.chain=s.chain%3+1;s.chainTime=2.05;
        addEnergy(p,10);
        if(s.chain===3)damage*=1.35;
      }else{
        s.skills++;p.energy-=COST[key];damage*=ultimate?spec.burst:spec.power;
      }
      const link=!basic&&s.link>0;
      if(link){
        damage+=13+p.link;
        s.link=0;s.links++;
      }
      if(ultimate&&e.burn&&spec.effect==="burn")damage+=10;
      this.emit(link?"link":key,p,e);
      const dealt=this.hurt(e,damage,p,link?"link":key);
      if(!basic)this.effect(spec.effect,ultimate,dealt);
    }
    this.check();
    return true;
  }
  effect(effect,ultimate,dealt){
    const s=this.s,p=this.player,e=this.enemy;
    let stun=0;
    switch(effect){
      case "burn":e.burn=4;s.burner=s.active;break;
      case "heal":
        if(ultimate)for(const q of s.team)this.heal(q,24);
        else this.heal(p,13);
        break;
      case "grow":e.slow=4;p.grow=4;if(ultimate)stun=1.7;break;
      case "stun":stun=ultimate?2.2:.8;break;
      case "freeze":e.slow=4;if(ultimate)stun=1.6;break;
      case "shield":this.shield(p,ultimate?32:16);if(ultimate)stun=.9;break;
      case "boost":
        for(const q of s.team){q.boost=5;if(ultimate)this.shield(q,14);}
        break;
      case "drain":this.heal(p,Math.round(dealt*.5));if(ultimate)this.shield(p,12);break;
      case "gust":
        repel(p,e,ultimate?2.4:1.15,this.map);
        p.cd.dodge=0;
        if(ultimate){
          for(const q of s.team)q.cd.dodge=0;
          stun=.85;
        }
        break;
      case "prism":
        if(ultimate){
          for(const q of s.team)if(q.hp)this.shield(q,18);
          s.swap=0;
        }else this.shield(p,Math.min(20,12+2*s.guard));
        break;
    }
    if(stun&&e.hp){
      e.stun=stun*(this.boss?.6:1);e.guard=0;
      pose(e,"hit",e.stun);s.warning=null;s.next=.45;
      this.emit("stun",e);
    }
  }
  // Even on hard the AI locks its target before the cast. Sprint out of the
  // circle, use the invulnerable part of a dodge, or block at the last moment.
  telegraph(){
    const s=this.s,e=this.enemy,p=this.player;
    s.turns++;
    const pulse=this.boss && s.phase>1 && s.turns%3===0;
    const leap=!pulse && (e.style==="rush"||this.boss) && distance(p,e)>1.8;
    const strong=pulse || s.turns%3===0;
    const duration=(this.hard?.82:1.18)+(strong?.22:0)-(s.phase-1)*.055;
    let x=pulse?e.x:p.x,z=pulse?e.z:p.z;
    if(this.hard&&!pulse){
      // Predict only the last observed velocity, never the player's next input.
      x+=clamp(p.vx||0,-3,3)*.22;z+=clamp(p.vz||0,-3,3)*.22;
    }
    s.warning={x,z,r:pulse?3.55:strong?2.2:1.5,duration,left:duration,strong,pulse,leap};
    e.facing=Math.atan2(x-e.x,z-e.z);
    pose(e,"cast",duration);
    this.emit("warn",e,s.warning);
  }
  strike(w){
    const s=this.s,e=this.enemy,p=this.player;
    if(w.leap)approach(e,w,Math.max(0,distance(e,w)-1.25),1,this.map);
    if(distance(p,w)<=w.r){
      const bonus=ROSTER[e.id].strong===p.id?1.23:1;
      const damage=e.attack*(w.strong?2.2:1.4)*bonus;
      if(this.hurt(p,damage,e,"foe") && w.strong && !p.guard){
        if(e.id==="wind")repel(e,p,1.65,this.map);
        else if(p.id!=="ice")p.slow=2;
      }
    }
    if(distance(p,w)>w.r && w.dodged===s.active){
      s.dodges++;addEnergy(p,p.id==="thunder"?25:10);
      this.emit("evade",p);
    }
    this.emit("strike",e,w);
    s.warning=null;
    s.next=(this.hard?.57:1.2)-.12*(s.phase-1)+this.random()*.32;
    pose(e,w.strong?"ultimate":"attack",.34);
    s.side=-s.side;
    if((s.phase===3 || this.hard) && w.strong)s.next=.31;
  }
  opponent(dt){
    const e=this.enemy,s=this.s,p=this.player;
    if(e.stun>0)return;
    if(s.warning){
      s.warning.left-=dt*(e.slow>.01?.67:1);
      if(s.warning.left<=0)this.strike(s.warning);
      return;
    }
    const d=distance(e,p),slow=e.slow>.01?.54:1,speed=slow*(this.hard?3.6:2.7);
    s.next-=dt*slow;
    const melee=e.style==="guard"||e.style==="rush";
    const reach=melee?2.9:5.9;
    if(s.next<=0 && (d<=reach || s.next<-.85)){
      this.telegraph();
      return;
    }
    if(e.hold>0)return;
    if(d>reach-.45){
      approach(e,p,speed,dt,this.map);
    }else if(((e.style==="guard"&&s.next>.3)||(this.hard&&s.chain>=1&&d<=4)) && e.cd.guard===0){
      e.guard=this.hard?.95:.68;e.cd.guard=this.hard?2.95:3.5;
      if(e.id==="crystal")this.shield(e,6);
      pose(e,"guard",e.guard);
      this.emit("guard",e);
    }else if(e.style==="skirmish"||(this.hard&&s.side>0)){
      move(e,(p.z-e.z)*s.side,(e.x-p.x)*s.side,speed*.85,dt,this.map);
    }else if(e.style==="ranged"&&d<3.1){
      move(e,e.x-p.x,e.z-p.z,speed*.6,dt,this.map);
    }else{
      pose(e,"idle");
      e.facing=Math.atan2(p.x-e.x,p.z-e.z);
    }
  }
  field(dt){
    const s=this.s,p=this.player;
    for(const orb of s.orbs){
      if(orb.cd>0){orb.cd=Math.max(0,orb.cd-dt);continue;}
      if(distance(orb,p)>1.03)continue;
      if(orb.kind==="heal"){
        if(p.hp===p.maxHp)continue;
        this.heal(p,p.id==="water"?30:20);
      }else{
        if(p.energy>=100)continue;
        addEnergy(p,32);this.emit("energy",p);
      }
      orb.cd=this.map==="forest"?10:14;
    }
    if(this.map==="forest")return;
    if(s.trap){
      const t=s.trap;
      t.left-=dt;
      if(t.left<=0){
        for(const q of [p,this.enemy])if(distance(t,q)<=t.r){
          if(this.map==="lava")this.hurt(q,16,q===this.enemy?p:null,"lava");
          else if(q.id!=="ice"&&!q.dodge)q.slow=3;
        }
        this.emit("trap",t);
        s.trap=null;
      }
    }else if((s.arenaTimer-=dt)<=0){
      s.trap={x:p.x,z:p.z,r:2.05,duration:1.85,left:1.85};
      s.arenaTimer=this.hard?4.5:6;
    }
  }
  pilot(dt,input){
    const s=this.s,e=this.enemy,p=this.player;
    if(p.stun)return;
    if(p.dodge>0){move(p,p.dx,p.dz,8.7,dt,this.map);return;}
    const speed=p.speed*(p.slow>0?.55:1)*(p.guard>0||p.lock>0?.48:1);
    const manual=s.control==="manual",auto=s.control==="auto";
    const moving=Math.hypot(input.x,input.z)>.01;
    const d=distance(e,p),spec=ROSTER[p.id],w=s.warning;
    const evading=w && distance(w,p)<w.r+.2;
    if(auto){
      const q=s.team[1-s.active];
      // Leave some choices to the human — the pilot has no guarantee of
      // countering every strike and doesn't see through elemental traps.
      if(evading&&w.left<.28&&!p.guard && !s.trap){
        if(s.turns%5===0 && p.cd.dodge<=0)this.action("dodge");
        else if(s.turns%5===1 && p.cd.guard<=0)this.action("guard");
      }
      if(p.dodge)return;
      if(q?.hp && (p.hp<.25*p.maxHp&&q.hp>.52*q.maxHp ||
           s.chain>=2 && q.energy>=25 && spec.strong!==e.id) && this.action("swap"))return;
    }
    if(moving)move(p,input.x,input.z,speed,dt,this.map);
    else if(!manual && d>spec.range*.91)approach(p,e,speed,dt,this.map);
    else{
      if(!p.hold)pose(p,"idle");
      p.facing=Math.atan2(e.x-p.x,e.z-p.z);
    }
    if(manual || p.guard || p.lock)return;
    if(auto){
      if(this.action("ultimate"))return;
      if((s.link||p.energy<64 || p.cd.ultimate>2) && this.action("skill"))return;
    }
    this.action("attack");
  }
  check(){
    const s=this.s,p=this.player,e=this.enemy;
    if(s.result||s.delay>0)return;
    if(p.hp<=0&&!this.swap(true))return this.finish(false);
    if(!e.hp){
      s.waves++;
      s.warning=s.trap=null;
      if(s.waves===this.total)return this.finish(true);
      s.delay=1.7;
      pose(e,"lose");
      pose(this.player,"win");
      this.emit("wave",this.player,s.waves+1);
      return;
    }
    if(this.boss){
      const phase=e.hp<=.3*e.maxHp?3:e.hp<=.65*e.maxHp?2:1;
      if(phase!==s.phase){
        s.phase=phase;s.next=.55;s.warning=null;s.turns=2;
        e.style=phase===2?"guard":"rush";
        this.shield(e,phase===2?13:8);
        this.emit("phase",e,phase);
      }
    }
    if(s.time>=120)this.finish(false);
  }
  finish(win){
    const s=this.s;
    s.warning=s.trap=null;
    pose(this.enemy,win?"lose":"win");
    pose(this.player,win?"win":"lose");
    let damage=0,heal=0,mvp=s.team[0];
    for(const p of s.team){
      damage+=p.dealt;heal+=p.healed;
      if(p.dealt+p.healed>mvp.dealt+mvp.healed)mvp=p;
    }
    const score=s.guard+s.dodges+s.links;
    s.result={win,waves:s.waves,damage,heal,mvp:mvp.id,guard:s.guard,dodges:s.dodges,
      skills:s.skills,swaps:s.swaps,links:s.links,seconds:Math.min(120,Math.ceil(s.time)),
      rank:!win?"C":score>2?"S":score?"A":"B"};
    this.emit("finish",this.player,s.result);
  }
  step(dt,input=NEUTRAL){
    const s=this.s;
    if(s.result)return;
    s.clock+=dt;
    if(s.delay>0){
      s.delay=Math.max(0,s.delay-dt);
      this.enemy.t+=dt;this.player.t+=dt;
      if(!s.delay){
        for(const p of s.team){
          this.heal(p,18);
          addEnergy(p,18);
        }
        this.spawn();
      }
      return;
    }
    s.time+=dt;
    s.swap=Math.max(0,s.swap-dt);s.link=Math.max(0,s.link-dt);
    s.chainTime=Math.max(0,s.chainTime-dt);
    if(!s.chainTime)s.chain=0;
    const e=this.enemy;
    for(const q of s.team){
      if(!q.hp)continue;
      advance(q,dt);
      addEnergy(q,dt*(q===this.player?2.8:this.player.id==="grass"?4:2));
      if(q.grow>0){
        const last=Math.ceil(q.grow);
        q.grow=Math.max(0,q.grow-dt);
        if(Math.ceil(q.grow)<last)this.heal(q,3);
      }
    }
    advance(e,dt);
    if(e.burn>0){
      const last=Math.ceil(e.burn);
      e.burn=Math.max(0,e.burn-dt);
      if(Math.ceil(e.burn)<last)this.hurt(e,4,s.team[s.burner],"burn");
    }
    this.field(dt);
    this.check();
    if(s.result||s.delay)return;
    const p=this.player,x=p.x,z=p.z;
    this.pilot(dt,input);
    if(s.result||s.delay)return;
    p.vx=(p.x-x)/dt;p.vz=(p.z-z)/dt;
    this.opponent(dt);
    const q=this.player,d=distance(q,e);
    if(d<1.48 && !q.dodge){
      const push=(1.48-d)/2,dx=d!==0?(q.x-e.x)/d:1,dz=d!==0?(q.z-e.z)/d:0;
      move(q,dx,dz,push,1,this.map);
      move(e,-dx,-dz,push,1,this.map);
      q.facing=Math.atan2(-dx,-dz);
      e.facing=Math.atan2(dx,dz);
    }
    this.check();
  }
}
const NEUTRAL={x:0,z:0};
