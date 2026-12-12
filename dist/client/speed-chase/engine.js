import {Typing, printable, keyInfo} from "./typing.js";
import {goalFor, settingsFor} from "./curriculum.js";

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dt=1/60;
const combos={5:"Good",10:"Great",20:"Excellent",50:"Amazing",100:"Perfect"};
export const obstacleNames={barrier:"路障",puddle:"水坑",log:"倒木",fence:"围栏",rock:"石块",ice:"冰面",crate:"木箱",moving:"移动路障"};
export const itemNames={shoes:"加速鞋",drink:"能量饮料",shield:"护盾",board:"滑板",hourglass:"时间沙漏",magnet:"磁铁",slow:"减速器",hint:"提示卡"};
const items=Object.keys(itemNames);
const hazards=Object.keys(obstacleNames);
const fixedSpeeds=[1.15,2.1,3.3,4.6,6.2,7.8];

function randomStream(seed) {
  let state=seed>>>0;
  return () => {
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return state/4294967296;
  };
}

// AI chooses a pace once. Traffic, score and the remaining gap never change its target.
export function matchPace(config) {
  const {stage,difficulty,history=[]}=config;
  if (fixedSpeeds[difficulty-1]) return fixedSpeeds[difficulty-1];
  const base=1.25+.38*(stage-1);
  const samples=history.filter(h=>h.wpm>0 && h.accuracy>=50 && h.elapsed>=5);
  if (!samples.length) return base;
  const recent=samples.slice(-5);
  const avg=(list,key)=>list.reduce((sum,h)=>sum+Number(h[key]),0)/list.length;
  const wpm=.35*avg(samples,"wpm")+.65*avg(recent,"wpm");
  const pace=1.2+7*(1-Math.exp(-wpm/48));
  const skill=pace*(.55+.45*avg(recent,"accuracy")/100)*(.86+.22*avg(recent,"won"));
  return clamp(.25*base+.75*skill,1,7.8);
}

function runner(role,pos,lane,pace=0,ghost=false) {
  return {role,pos,lane,pace,ghost,speed:0,sprint:false,action:"idle",actionTime:0,hold:0};
}
function pose(r,action,duration=0) {
  if (action!==r.action) r.actionTime=0;
  r.action=action;
  r.hold=duration;
}
function advance(r,target,grip) {
  r.actionTime+=dt;
  r.hold-=dt;
  r.speed=clamp(r.speed+clamp((target-r.speed)*3.6,-5.8,5.2)*grip*dt,0,12);
  if (r.speed<.01 && target===0) r.speed=0;
  r.pos+=r.speed*dt;
  if (r.hold<=0) pose(r,r.speed<.05 ? "idle" : r.sprint ? "sprint" : r.speed<1.7 ? "walk" : "run");
}

// A replay is an absolute track, never a competitor with a catch-up multiplier.
export function ghostAt(ghost,time) {
  const {trace,elapsed}=ghost;
  if (time>=elapsed) return trace.at(-1);
  const i=Math.floor(time);
  const part=(time-i)/Math.min(1,elapsed-i);
  return trace[i]+(trace[i+1]-trace[i])*part;
}

export class Game {
  constructor(options={}) {
    const c=this.config=settingsFor(options);
    this.mode=c.mode;
    this.distance=c.distance;
    this.limit=c.duration;
    this.wordChallenge=c.challenge==="words";
    this.gentle=c.stage===1 || this.wordChallenge;
    this.training=c.mode==="training";
    this.race=c.mode==="race";
    this.solo=["practice","training","test"].includes(c.mode) || ["record","combo"].includes(c.challenge);
    this.fleeing=c.role==="thief";
    this.paused=this.done=this.won=this.shield=false;
    this.elapsed=this.ticks=this.accumulator=this.energy=this.coins=0;
    this.reason="";
    this.warning=null;
    this.events=[];
    this.effects={};
    this.rank=1;
    this.random=randomStream(c.seed);
    this.typing=new Typing(c,randomStream(c.seed^0x6a09e667));
    this.record=c.bestWpm ?? Math.max(0,...(c.history || []).map(h=>h.wpm));
    const lead=this.wordChallenge ? 13 : c.challenge==="extreme" ? 8 : this.fleeing ? 16 : 23;
    const pace=matchPace(c)*(c.challenge==="boss" ? 1.15 : 1);
    this.pace=pace;
    this.player=runner(c.role,0,0);
    this.opponents=this.race ?
      [runner("thief",0,-1,pace),runner("police",0,1,pace*.87),runner("thief",0,-2,pace*1.13)] :
      [this.fleeing ? runner("police",-lead,-.8,pace) : runner("thief",lead,.8,pace)];
    if (this.race && c.ghost?.trace?.length>=2 && c.ghost.elapsed>0)
      this.opponents.push(runner(c.role,0,2,0,true));
    this.trace=this.race ? [0] : [];
    this.phase=this.random()*Math.PI*2;
    this.nextLook=3+this.random()*3;
    this.objects=[];
    this.itemPool=items.filter(kind=>{
      if (kind==="hourglass") return this.limit>0 && c.challenge!=="record";
      if (kind==="shield") return c.obstacles;
      return true;
    });
    this.nextObject=0;
    this.fillRoute();
  }
  get gap() {return Math.abs(this.opponents[0].pos-this.player.pos);}
  get remaining() {return this.limit ? Math.max(0,this.limit-this.elapsed) : null;}
  get quotaProgress() {return this.config.stage<=4 ? this.typing.words : this.typing.completed;}
  get quotaLabel() {
    const {quota,stage}=this.config;
    const unit=stage<=4 ? "单词" : stage===5 ? "短语" : "句子";
    return quota ? " · "+unit+" "+Math.min(this.quotaProgress,quota)+"/"+quota : "";
  }
  pause() {if (!this.done) this.paused=true;}
  resume() {this.paused=false;}
  hint() {if (!this.done) this.typing.hinted=true;}
  drain() {
    if (!this.events.length) return this.events;
    const events=this.events;
    this.events=[];
    return events;
  }
  input(event) {
    const key=printable(event);
    if (key===null || this.done || this.paused) return null;
    const t=this.typing;
    const ok=t.input(key);
    if (!ok) {
      this.effects.error=this.elapsed+(this.gentle ? .32 : .7);
      if (this.warning?.needed) this.warning.needed=this.warning.total;
      if (this.config.challenge==="clean") this.end(false,"有一个错键，再试一次");
      return false;
    }
    if (this.warning && this.warning.needed>0) this.warning.needed--;
    if (combos[t.combo]) {
      this.events.push({type:"combo",label:combos[t.combo],count:t.combo});
      this.effects.combo=this.elapsed+1.2;
    }
    this.charge(5);
    if (this.training && t.correct>=goalFor(this.config.stage) && t.accuracy>=80) this.end(true,"本课达标");
    if (this.config.challenge==="combo" && t.combo>=20) this.end(true,"完成 20 连击");
    return true;
  }
  charge(n) {
    this.energy=Math.min(this.energy+n,100);
    if (this.energy===100 && !(this.effects.sprint>this.elapsed)) {
      this.effects.sprint=this.elapsed+1.8;
      this.energy=0;
      this.events.push({type:"sprint"});
    }
  }
  step(deltaSeconds) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds<=0 || this.paused || this.done) return;
    this.accumulator+=deltaSeconds;
    while (this.accumulator+1e-10>=dt && !this.done) {
      this.accumulator-=dt;
      this.tick();
    }
  }
  tick() {
    this.elapsed=++this.ticks/60;
    this.typing.tick(this.elapsed);
    const {player:p,elapsed:t,config:c,typing:k,effects:e}=this;
    const gentle=this.gentle;
    const grip=c.weather==="snow" ? .62 : c.weather==="rain" ? .78 : 1;
    const friction=(c.weather==="wind" ? .9+.06*Math.sin(t) : 1)*(c.map==="desert" ? .95 : 1);
    const idle=t-(k.hits.at(-1) ?? -10);
    const cadence=k.hits.length/clamp(t+.6,1.25,5);
    const drive=clamp((gentle ? 3.7 : 2.8)-idle,0,1);
    p.sprint=e.sprint>t && drive>0;
    const extra=(p.sprint ? 2.35 : 0)+(e.combo>t ? .65 : 0)+(e.shoes>t ? 1.1 : 0)+(e.board>t ? 1.6 : 0);
    const pace=1.25+7.6*(1-Math.exp(-cadence/4))+.037*Math.min(25,k.combo);
    let target=drive*(pace*(.5+k.accuracy/200)+extra);
    // Gradually taper the easy course's speed bonus so the opening chase
    // lasts long enough to learn a key pattern, even for a quick typist.
    if (!this.solo && !this.race && !this.fleeing && target>this.pace) {
      const advantage=target-this.pace;
      const mix=clamp((4.5-this.pace)/2.8,0,1);
      target+=mix*(2.7*(1-Math.exp(-advantage/3.4))-advantage);
      if (c.stage===1 && this.pace<2) target=Math.min(target,this.pace+cadence);
    }
    if (e.error>t) target*=gentle ? .8 : .45;
    if (e.stumble>t) target*=.22;
    target*=friction;
    if (this.wordChallenge && k.words<c.quota) {
      // Tail the runner until the fifth word is complete. Only the player's
      // target changes, so neither the rival's pace nor either position jumps.
      const rival=this.opponents[0];
      target=Math.min(target,Math.max(0,rival.speed+(rival.pos-p.pos-2)*1.1));
    }
    advance(p,target,grip);
    for (const r of this.opponents) {
      if (r.finished!==undefined) {
        r.actionTime+=dt;
        continue;
      }
      if (r.ghost) {
        const next=ghostAt(c.ghost,t);
        r.speed=(next-r.pos)/dt;
        r.pos=next;
        r.actionTime+=dt;
        pose(r,r.speed>.05 ? "run" : "idle");
      } else {
        const phase=this.phase+.87*t+r.lane;
        const burst=c.challenge==="boss" ? .18 : .08;
        let speed=r.pace*(1+burst*Math.sin(phase)+.05*Math.cos(phase*1.61));
        if (e.slow>t) speed*=.72;
        if (this.solo) speed=clamp(.24*speed+.76*p.speed+.34*(p.pos+(this.fleeing ? -6 : 6)-r.pos),0,12);
        advance(r,speed*friction,grip);
        if (this.race && r.pos>=this.distance) {
          r.pos=this.distance;
        }
      }
      if (this.race && r.pos>=this.distance) {
        r.finished=t;
        r.speed=0;
        pose(r,"celebrate");
      }
    }
    const thief=this.fleeing ? p : this.opponents[0];
    if (!this.race && t>=this.nextLook && thief.speed>.5 && thief.hold<=0) {
      pose(thief,"turnHead",.95);
      this.nextLook=t+4+this.random()*4;
    }
    this.checkRoute();
    this.checkFinish();
  }
  checkFinish() {
    const {player:p,config:c,opponents:r,typing:k}=this;
    if (this.race) {
      if (p.pos>=this.distance) p.pos=this.distance;
      this.rank=1+r.filter(bot=>bot.pos>p.pos || bot.finished<this.elapsed).length;
      if (this.ticks%60===0) this.trace.push(p.pos);
      if (p.pos>=this.distance) {
        if (this.ticks%60) this.trace.push(p.pos);
        this.end(this.rank===1,"到达终点 · 第 "+this.rank+" 名");
      }
    } else if (!this.solo) {
      const gap=this.fleeing ? p.pos-r[0].pos : r[0].pos-p.pos;
      if (gap<=.85 && (!this.wordChallenge || k.words>=c.quota)) {
        const message=this.wordChallenge ? "单词达标，成功抓捕" : this.fleeing ? "被巡逻员追上了" : "成功抓捕";
        this.end(!this.fleeing,message,true);
      }
      else if (this.fleeing && p.pos>=this.distance) this.escape("成功抵达出口");
      else if (!this.fleeing && (r[0].pos>=this.distance || gap>=42)) this.end(false,"背包客已逃脱");
    }
    if (this.done || this.remaining!==0) return;
    if (c.challenge==="record") {
      const beat=k.wpm>this.record && k.wpm<=300 && k.correct>=20 && k.accuracy>=80 && k.active>=5;
      this.end(beat,beat ? "超过个人纪录" : "再试试刷新纪录");
    } else if (c.challenge==="combo") this.end(false,"还差一点就能达到 20 连击");
    else if (this.mode==="test") this.end(k.correct>0,"能力测试结束");
    else if (this.mode==="practice") this.finish();
    else if (this.training) this.end(false,"继续练习，注意准确率");
    else if (this.fleeing && !this.race) this.escape("坚持到最后，成功逃脱");
    else this.end(false,"时间到了");
  }
  escape(reason) {
    if (this.config.quota && this.quotaProgress<this.config.quota) this.end(false,"还没完成传递任务"+this.quotaLabel);
    else this.end(true,reason);
  }
  finish() {
    const practice=this.mode==="practice" && !["combo","record"].includes(this.config.challenge);
    this.end(practice && this.typing.correct>0,practice ? "练习结束" : "提前结束");
  }
  end(won,reason,caught=false) {
    if (this.done) return;
    this.done=true;
    this.won=won;
    if (this.wordChallenge && !won && this.quotaProgress<this.config.quota) {
      reason+="，还差 "+(this.config.quota-this.quotaProgress)+" 个单词";
    }
    this.reason=reason;
    for (const r of [this.player,...this.opponents]) {
      r.sprint=false;
      r.speed=0;
      const success=r===this.player ? won : !won;
      pose(r,caught && r.role==="police" ? "capture" : success ? "celebrate" : "defeat");
    }
  }
  result() {
    const {won,rank,coins,trace,reason}=this;
    return {...this.typing.result(), won,rank,coins,trace,reason,pos:this.player.pos};
  }
  // Optional transport seam. No keyboard data or account information leaves the game.
  raceSnapshot() {
    if (!this.race) return null;
    const {role,pos,speed,action,sprint}=this.player;
    return {tick:this.ticks,distance:this.distance,role,pos,speed,action,sprint};
  }

  // Recycle only objects that are already behind the camera.
  fillRoute() {
    if (!this.config.items && !this.config.obstacles) return;
    while (this.nextObject<this.player.pos+70) {
      this.nextObject+=37+this.random()*12;
      const end=this.nextObject;
      if (this.config.items) {
        this.spawn("coin","coin",end-34);
        this.spawn("coin","coin",end-31,this.random()<.4 ? .65 : 0);
        this.spawn("item",this.itemPool[Math.floor(this.random()*this.itemPool.length)],end-23);
      }
      if (this.config.obstacles) this.spawn("obstacle",hazards[Math.floor(this.random()*hazards.length)],end);
    }
  }
  spawn(type,kind,pos,lane=0) {
    let obj=this.objects.find(o=>o.pos<this.player.pos-14);
    if (!obj) this.objects.push(obj={});
    Object.assign(obj,{type,kind,pos,lane,cleared:false});
  }
  checkRoute() {
    const {player:p,elapsed:t}=this;
    this.fillRoute();
    for (const obj of this.objects) {
      if (obj.cleared) continue;
      const distance=obj.pos-p.pos;
      if (obj.type==="obstacle") {
        if (obj.kind==="moving") obj.lane=.52*Math.sin(3*t+obj.pos);
        if (distance<=Math.max(21,p.speed*3) && !this.warning) {
          const action=["ice","fence","moving"].includes(obj.kind) ? "slide" : "jump";
          const total=1+Math.floor((this.config.stage-1)/3);
          this.warning={kind:obj.kind,total,needed:total,action};
        }
        if (distance<=p.speed*.36 && this.warning) {
          const {action,needed}=this.warning;
          let type="dodge";
          if (!needed) pose(p,action,.8);
          else if (this.shield) {this.shield=false;type="shield";}
          else {
            this.effects.stumble=t+1;
            pose(p,"stumble",.8);
            type="stumble";
          }
          this.events.push({type,kind:obj.kind});
          this.warning=null;
          obj.cleared=true;
        }
      } else if (distance<=(obj.type==="coin" && this.effects.magnet>t ? 12 : .4)) {
        obj.cleared=true;
        if (obj.lane && !(this.effects.magnet>t)) continue;
        if (obj.type==="item") this.pickup(obj.kind);
        else {
          this.coins++;
          this.events.push({type:"coin"});
        }
      }
    }
  }
  pickup(kind) {
    const key=this.typing.expected;
    const hint=kind==="hint" ? " · "+(key===" " ? "空格" : key)+" "+keyInfo(key).finger : "";
    this.events.push({type:"item",kind,label:itemNames[kind]+hint});
    if (kind==="drink") this.charge(40);
    else if (kind==="shield") this.shield=true;
    else if (kind==="hint") this.hint();
    else if (kind==="hourglass") {
      if (this.limit && this.config.challenge!=="record") this.limit+=5;
    } else this.effects[kind]=this.elapsed+(kind==="magnet" ? 8 : 3.5);
  }
}
