import {COOLDOWN,commandReason} from "./combat.js";

// A read-only view of two host teams. The only values advanced locally are
// the animation clock and the displayed positions between network samples.
function view(team){
  return team.map(p=>({...p,cd:{...p.cd}}));
}
function updateTeam(team,side,snap){
  const p=team[side.active];
  for(let i=0;i<team.length;i++){
    const dst=team[i],src=side.team[i],cd=dst.cd;
    Object.assign(cd,src.cd);
    Object.assign(dst,src,{cd});
  }
  if(snap||Math.hypot(p.x-side.x,p.z-side.z)>3){
    p.x=side.x;p.z=side.z;
  }
  p.goalX=side.x;p.goalZ=side.z;
  p.facing=side.facing;p.pose=side.pose;p.t=side.t??0;
  return p;
}
function animate(p,dt,blend){
  p.x+=(p.goalX-p.x)*blend;
  p.z+=(p.goalZ-p.z)*blend;
  p.t+=dt;
}
export class LiveCombat {
  constructor({live},emit){
    this.transport=live;
    this.emit=emit;
    const {players}=live.state();
    this.side=live.side;
    this.lastEvent=-1;
    this.pending={};
    this.s={
      mode:"live",map:"forest",control:"manual",clock:0,time:-1,
      team:view(players[this.side].team),rivalTeam:view(players[1-this.side].team)
    };
    this.read(live.state(),true);
  }
  get player(){return this.s.team[this.s.active];}
  get enemy(){return this.s.enemy;}
  snapshot(){return null;}
  read(state,initial=false){
    const s=this.s;
    if(s.result||state.time<s.time||state.time===s.time&&!state.result)return;
    const a=state.players[this.side],b=state.players[1-this.side];
    const jump=initial||state.time-s.time>1;
    const p=updateTeam(s.team,a,jump||s.active!==a.active||state.result);
    const e=updateTeam(s.rivalTeam,b,jump||s.rivalActive!==b.active||state.result);
    if(s.active!==a.active)this.pending={};
    Object.assign(s,{time:state.time,limit:state.limit,active:a.active,rivalActive:b.active,
      enemy:e,swap:a.swap,chain:a.chain,link:a.link,orbs:state.orbs});
    // Responses carry a sliding event history. Do not replay that history
    // after reconnecting or show a burst of stale damage labels.
    for(const event of state.events||[]){
      if(event.id<=this.lastEvent)continue;
      this.lastEvent=event.id;
      if(jump)continue;
      const own=event.side===this.side;
      const cast=["attack","skill","ultimate","link"].includes(event.kind);
      this.emit(event.kind,own?p:e,cast?(own?e:p):event.value);
    }
    if(state.result){
      const {winner,reason}=state.result;
      const win=winner===this.side,draw=winner!==0&&winner!==1;
      s.result={win,draw,reason,seconds:Math.min(s.limit,Math.ceil(s.time))};
      p.pose=draw?"idle":win?"win":"lose";
      e.pose=draw?"idle":win?"lose":"win";
      p.t=e.t=0;
      this.transport.move(0,0);
      if(!initial)this.emit("finish",p,s.result);
    }
  }
  reason(key){
    if(this.pending[key]>this.s.clock)return "稍等一下";
    return commandReason(this.s,key);
  }
  action(key,input){
    if(!Object.hasOwn(COOLDOWN,key)||this.reason(key))return false;
    this.transport.move(input.x,input.z);
    this.transport.action(key);
    // A held thumb can span more than one local frame between acknowledgments.
    this.pending[key]=this.s.clock+.22;
    return true;
  }
  step(dt,input){
    if(this.s.result)return;
    this.read(this.transport.state());
    if(this.s.result)return;
    this.transport.move(input.x,input.z);
    this.s.clock+=dt;
    const blend=1-Math.exp(-23*dt);
    animate(this.player,dt,blend);
    animate(this.enemy,dt,blend);
  }
  dispose(){this.transport.move(0,0);}
}
