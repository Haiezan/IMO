// Uniform colours: police coat and trim, then runner stripes and trim.
export const cast={
  classic:{name:"城市巡逻",tone:"#bde6ff",suit:[0x1170ed,0x192f72,0xeaf4ff,0x222843]},
  fox:{name:"赤焰狐",tone:"#ffd6a9",fur:0xff7326,suit:[0x1261bb,0x202c56,0xffedbc,0x612857]},
  panda:{name:"竹林熊猫",tone:"#b6efcf",fur:0xfffaf0,suit:[0x148e9b,0x12334b,0xefffdb,0x14564e]},
  bunny:{name:"云朵兔",tone:"#ffd3e0",fur:0xfff5f0,suit:[0x7071ee,0x42266e,0xffe2ed,0xa52965]},
  tiger:{name:"闪电虎",tone:"#ffe692",fur:0xffad22,suit:[0x165de3,0x182255,0xffde63,0x372342]},
  dragon:{name:"薄荷龙",tone:"#a6eeee",fur:0x25d9ac,suit:[0x1663ae,0x183560,0xb1ffff,0x204267]},
  detective:{name:"星眸侦探",tone:"#e6d1ff",suit:[0x5444cb,0x332051,0xffceaf,0x6c2a63]},
  sport:{name:"竞速套装",tone:"#bcf1f7",coins:10,suit:[0x15bebb,0x254092,0xffd235,0x832956]},
  robot:{name:"机甲搭档",tone:"#c5d5ff",coins:30,suit:[0x52ceff,0x35416b,0x93edea,0x453d88]}
};

export const known=id=>Object.hasOwn(cast,id);
export const unlocked=(id,coins)=>known(id)&&coins>=(cast[id].coins||0);
const racers=["fox","bunny","dragon","tiger","panda","detective","sport","classic","robot"];

export function runnerLook(game,actor,index){
  if(known(actor.skin))return actor.skin;
  const player=known(game.skin)?game.skin:"classic";
  if(!index)return player;
  if(actor.ghost||game.preview)return "classic";
  const other=racers.filter(id=>id!==player);
  return other[(Math.abs(game.config?.seed||0)+index-1)%other.length]||"classic";
}
