"use strict";

function createPaperSky(ctx,height){
  function poly(color,points){cut(ctx,color,points)}
  // A repeating strip is painted only when its resolution changes. The shore
  // and the distant mountains scroll independently of the collision layer.
  const period=1120, horizon=266, layers=new Map();
  function cut(pen,fill,points){
    pen.fillStyle=fill;pen.beginPath();pen.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)pen.lineTo(...points[i]);
    pen.closePath();pen.fill();
  }
  function landscape(layer,scale,scene){
    const tile=document.createElement("canvas"), p=tile.getContext("2d");
    tile.width=Math.round(period*scale);tile.height=Math.round((height-horizon)*scale);
    p.scale(tile.width/period,tile.height/(height-horizon));p.translate(0,-horizon);
    if(scene){drawPaperHorizon(p,scene,layer);return tile;}
    const paper=(fill,...points)=>cut(p,fill,points);
    function ridge(color,points){
      cut(p,color,[[0,height],...points,[period,height]]);
    }
    function peak(cx,cy,left,right,lit,shade,snow){
      const L=[cx-left,396], R=[cx+right,396], T=[cx,cy], D=[cx+right*.19,396];
      const A=[cx-left*.31,cy+(396-cy)*.31], B=[cx+right*.31,cy+(396-cy)*.31];
      paper(lit,L,T,D);paper(shade,T,R,[D[0]-1,D[1]]);
      paper("#fff8db39",T,[cx-left*.52,396],[cx-left*.30,396]);
      paper("#346c8e19",T,[cx+right*.46,396],[cx+right*.72,396]);
      if(snow){
        paper("#fff9e9",T,A,[cx-left*.18,A[1]-4],[cx-left*.14,A[1]+4],[cx-1,A[1]-8],[cx+right*.059,B[1]+2]);
        paper("#d1ece9",T,[cx+right*.059,B[1]+2],[cx+right*.14,B[1]-5],[cx+right*.22,B[1]+1],B);
      }
    }
    function pine(x,y,h,lit,shade){
      p.fillStyle=shade;p.fillRect(x-1,y-h*.33,2,h*.36);
      for(let i=0;i<2;i++){
        const w=h*(i?.245:.18), top=y-h*(i?.77:1), bottom=y-h*(i?.10:.42);
        paper(lit,[x-w,bottom],[x,top],[x+1,bottom+2]);
        paper(shade,[x,top],[x+w,bottom-1],[x,bottom+2]);
      }
    }
    if(layer===0){
      ridge("#ffeed3",[[0,380],[period,380]]);
      ridge("#bededc",[[0,328],[60,311],[124,341],[225,304],[325,336],[460,307],[500,326],[575,301],[715,336],[888,302],[951,318],[1024,296],[1120,328]]);
      for(const args of [[43,318,175,155],[164,281,163,168],[343,325,150,144],[504,295,164,185],[587,314,99,155],[769,277,169,181],[917,314,117,165],[1103,321,118,159]]){
        peak(...args,"#aed8db","#86bdcf",args[1]<310);
      }
      ridge("#8dc3be",[[0,342],[71,361],[140,345],[227,368],[307,336],[386,348],[424,323],[555,370],[661,339],[785,367],[920,324],[1017,355],[1120,342]]);
      ridge("#70adac",[[0,363],[125,370],[218,354],[274,373],[386,363],[452,344],[604,374],[687,362],[730,376],[853,344],[921,341],[967,366],[1120,363]]);
      const haze=p.createLinearGradient(0,300,0,390);
      haze.addColorStop(0,"#fff6dc00");haze.addColorStop(1,"#fff6dc86");
      p.fillStyle=haze;p.fillRect(0,300,period,90);
      const water=p.createLinearGradient(0,382,0,464);
      water.addColorStop(0,"#b0e2dc");water.addColorStop(.45,"#78c7cd");water.addColorStop(1,"#4797ae");
      p.fillStyle=water;p.fillRect(0,382,period,98);
      p.fillStyle="#f8f8d7";p.fillRect(0,381,period,1.8);
      for(let i=0;i<112;i++){
        const cx=(i*293+31)%period,cy=386+i*19%63, span=5+(i*13)%36;
        paper(i%3?"#fffddb83":"#3885ad33",[cx,cy],[cx+span,cy],[cx+span*.8,cy+1.3],[cx+1,cy+1.3]);
      }
      function sail(x,y,s){
        paper("#568994",[x-s,y],[x+s,y],[x+s*.6,y+s*.29],[x-s*.65,y+s*.29]);
        paper("#fffdec",[x-s*.8,y-1],[x,y-s*1.65],[x,y-1]);
        paper("#faaf73",[x+1,y-1],[x+1,y-s*1.29],[x+s*.74,y-1]);
      }
      sail(340,404,10);sail(366,396,5);sail(869,398,8);
    }else{
      ridge("#548d86",[[0,417],[66,428],[219,445],[320,437],[426,410],[482,391],[543,403],[693,427],[752,441],[937,423],[1028,402],[1120,417]]);
      ridge("#9cc582",[[0,416],[93,427],[217,446],[339,436],[508,394],[626,437],[787,448],[839,442],[985,407],[1056,401],[1120,416]]);
      paper("#d5da87",[435,412],[508,394],[593,426]);
      paper("#6caa80",[78,429],[222,446],[405,422],[370,456]);
      paper("#d5da87",[913,424],[1056,401],[1084,411]);
      function hut(x,y,s){
        p.save();p.translate(x,y);p.scale(s,s);
        paper("#ffefca",[0,0],[0,-14],[10,-25],[20,-14],[20,0]);
        paper("#bf937f",[20,0],[20,-14],[39,-14],[39,0]);
        paper("#c96646",[9,-26],[30,-26],[42,-13],[19,-13]);
        paper("#ed8754",[-3,-13],[9,-26],[11,-24],[0,-13]);
        p.fillStyle="#447373";p.fillRect(7,-9,5,9);p.fillRect(25,-10,5,5);
        p.restore();
      }
      for(const [x,y,h] of [[23,421,29],[45,424,44],[61,425,20],[397,424,34],[411,420,23],[420,419,32],[551,417,35],[565,420,26],[633,434,39],[907,432,43],[933,423,31],[1015,417,34],[1080,414,45]]){
        pine(x,y,h,"#5da685","#3b837b");
      }
      hut(77,429,.71);hut(436,418,.94);hut(529,419,.58);hut(957,417,.77);
      // A paper windmill on the bluff.
      p.save();p.translate(500,356);
      paper("#fff5d8",[-6,7],[6,7],[13,47],[-13,47]);
      paper("#d8ad87",[5,7],[13,47],[3,47],[0,7]);
      paper("#bc624e",[-11,9],[0,-6],[11,9]);
      p.fillStyle="#55818c";p.fillRect(-4,31,5,16);p.fillRect(-3,17,4,5);
      p.rotate(.54);
      for(let j=0;j<4;j++){
        p.rotate(Math.PI/2);
        paper("#639da2",[-1,0],[-1,-32],[.8,-32],[.8,0]);
        paper("#fffbea",[0,-7],[0,-34],[9,-34],[7,-15]);
        paper("#ed9d6a",[0,-34],[9,-34],[8.6,-30],[0,-30]);
      }
      p.fillStyle="#a75638";p.beginPath();p.arc(0,0,3,0,Math.PI*2);p.fill();p.restore();
      ridge("#589d74",[[0,429],[119,448],[252,457],[379,436],[455,428],[572,413],[696,448],[839,455],[992,431],[1120,429]]);
      ridge("#367f70",[[0,447],[109,442],[253,471],[428,450],[540,464],[711,431],[784,449],[895,461],[1032,433],[1120,447]]);
      paper("#4c9671",[343,460],[455,428],[579,466]);
      paper("#83b675",[439,430],[572,413],[631,430]);
      for(const [x,y,h] of [[12,463,64],[39,458,48],[54,466,35],[108,452,48],[122,450,42],[293,476,37],[319,469,59],[342,472,42],[375,458,32],[570,469,42],[594,464,66],[605,461,37],[667,455,45],[692,452,81],[717,448,47],[761,465,61],[829,472,37],[923,473,60],[943,459,38],[1063,449,60],[1087,447,82],[1106,458,47]]){
        pine(x,y,h,"#367f70","#226465");
      }
      ridge("#20585b",[[0,450],[85,470],[192,456],[332,478],[480,460],[585,482],[679,448],[781,476],[903,467],[1030,475],[1120,450]]);
      for(let i=0;i<22;i++){
        const a=(i*239+42)%period,b=469+((i*17)%12);
        paper("#69a779",[a,b],[a+4,b-6],[a+2,b]);
        paper("#89bb81",[a+3,b],[a+10,b-3],[a+6,b+1]);
      }
    }
    return tile;
  }
  function cloud(cx,cy,k){
    ctx.save();ctx.translate(cx,cy);ctx.scale(k,k);
    poly("#fffdf1",[[-85,0],[-64,-4],[-45,-4],[-36,-13],[-20,-13],[-12,-25],[5,-29],[20,-24],[28,-14],[42,-14],[56,-5],[65,-5],[84,0]]);
    poly("#e4f5ee",[[-55,0],[-35,-12],[-20,-7],[-2,-22],[15,-10],[26,-12],[35,-8],[59,0]]);
    poly("#c4e9e4",[[-60,0],[20,-4],[70,0],[14,3]]);
    ctx.fillStyle="#fffceba6";ctx.fillRect(-76,4,54,1.3);ctx.fillRect(35,-19,38,1.25);
    ctx.restore();
  }
  function drawSun(sx,sy,t,scroll,worldWidth){
    const halo=ctx.createRadialGradient(sx,sy,32,sx,sy,166);
    halo.addColorStop(0,"#ffefab9e");halo.addColorStop(1,"#fff7cc00");
    ctx.fillStyle=halo;ctx.fillRect(sx-167,0,334,280);
    poly("#fffae12b",[[sx+11,sy],[sx-149,0],[sx-233,0]]);
    poly("#fffae11f",[[sx,sy],[sx-357,228],[sx-312,275]]);
    ctx.fillStyle="#ffefae";ctx.beginPath();ctx.arc(sx,sy,34,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#fff8ce";ctx.beginPath();ctx.arc(sx,sy-2,33,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle="#398397a3";ctx.lineWidth=1.6;
    for(const [x,y,k] of [[-89,-21,6],[-75,-12,4],[-59,-28,5]]){
      ctx.beginPath();ctx.moveTo(sx+x-k,sy+y-2);ctx.lineTo(sx+x,sy+y+1);
      ctx.lineTo(sx+x+k,sy+y-3);ctx.stroke();
    }
    // Wrap complete cloud groups. No cloud changes altitude at the seam.
    for(let a=-((scroll*.12+t*3)%840);a<worldWidth+100;a+=840){
      cloud(a+28,119,.86);cloud(a+239,67,1.22);cloud(a+402,145,.57);
      cloud(a+537,94,.9);cloud(a+738,141,1.12);
    }
  }
  // Keep only the current and outgoing pair of strips for a short dissolve.
  const skies=[
    ["#6dc8df","#b0e6e8","#fff1cf","#ffddb1"],
    ["#6bb7d7","#ffd9ba","#fff0c7","#e9b8a3"],
    ["#48b2d8","#adedf6","#fcf4d7","#ace7e2"],
    ["#b4a7e8","#f7d6dd","#fff0cc","#ffd0b0"],
    ["#1a204d","#344679","#8278ad","#e897b4"]
  ];
  function drawScene(scene,worldWidth,t,scroll,scale) {
    const sky=ctx.createLinearGradient(0,0,0,height);
    const colors=skies[scene];
    sky.addColorStop(0,colors[0]);sky.addColorStop(.32,colors[1]);
    sky.addColorStop(.59,colors[2]);sky.addColorStop(1,colors[3]);
    ctx.fillStyle=sky;ctx.fillRect(0,0,worldWidth,height);
    const sx=worldWidth*.774,sy=108;
    if(scene===4){
      for(let i=0;i<worldWidth/9;i++){
        const x=(i*137+worldWidth-scroll*.045%worldWidth)%worldWidth,y=16+i*53%273;
        const r=i%7===0?3:1;
        ctx.fillStyle=i%3?"#ffefbbac":"#c9e5ffbb";
        ctx.fillRect(x-r,y-0.7,r*2,1.4);ctx.fillRect(x-.7,y-r,1.4,r*2);
      }
      ctx.fillStyle="#ffeab6";ctx.beginPath();ctx.arc(sx,sy,27,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#efcc94";
      for(const [x,y,r] of [[-11,-8,6],[4,14,3],[13,1,4]]){
        ctx.beginPath();ctx.arc(sx+x,sy+y,r,0,2*Math.PI);ctx.fill();
      }
    }else{
      drawSun(sx,sy,t,scroll,worldWidth);
    }
    const key=scene+":"+scale;
    if(!layers.has(key)){
      if(layers.size>=2)layers.delete(layers.keys().next().value);
      layers.set(key,[landscape(0,scale,scene),landscape(1,scale,scene)]);
    }
    const tiles=layers.get(key);
    for(let i=0;i<2;i++){
      const speed=i===0 ? .18 : .32;
      for(let a=-(scroll*speed%period);a<worldWidth;a+=period){
        ctx.drawImage(tiles[i],a,horizon,period+.3,height-horizon);
      }
    }
  }
  return function drawSky(worldWidth,t,scroll,scene,previous,blend) {
    const scale=Math.min(2,Math.ceil(ctx.canvas.height/height*2)/2);
    if(previous!==scene && blend<1){
      drawScene(previous,worldWidth,t,scroll,scale);
      ctx.save();ctx.globalAlpha=blend;
      drawScene(scene,worldWidth,t,scroll,scale);ctx.restore();
    }else drawScene(scene,worldWidth,t,scroll,scale);
  };
}

// Prepaint each paper strip once. The horizons repeat at 1120 world units.
function drawPaperHorizon(p,scene,layer){
  p.save();
  const cream="#fffae3";
  function cut(fill,...points){
    p.fillStyle=fill;p.beginPath();p.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)p.lineTo(...points[i]);
    p.closePath();p.fill();
  }
  function block(fill,x,y,w,h){p.fillStyle=fill;p.fillRect(x,y,w,h);}
  function disc(fill,x,y,r){
    p.fillStyle=fill;p.beginPath();p.arc(x,y,r,0,Math.PI*2);p.fill();
  }
  function place(x,y,scale,draw){
    p.save();p.translate(x,y);p.scale(scale,scale);draw();p.restore();
  }
  function ridge(fill,...heights){
    const points=heights.map((y,i)=>[1120*i/heights.length,y]);
    cut(fill,[0,480],...points,[1120,heights[0]],[1120,480]);
  }
  function cottage(x,y,size,roof){
    place(x,y,size,()=>{
      block("#d29475",-13,-22,46,26);
      cut("#fff0c5",[-14,4],[-14,-20],[0,-36],[14,-20],[14,4]);
      cut(roof,[-18,-19],[0,-40],[21,-40],[37,-19],[13,-19],[0,-33],[-12,-19]);
      cut("#79314a4d",[0,-40],[21,-40],[37,-19],[16,-19]);
      block("#685362",-4,-15,8,16);disc(cream,0,-23,3);
      for(const u of [17,25])block("#ffe5a3",u,-14,5,7);
      if(scene===3){
        for(let i=0;i<6;i++)disc(cream,4*i,i<4?-36+4*i:-23,3);
        for(let i=0;i<4;i++)disc(cream,-4*i,-36+4*i,3);
        block(cream,13,-23,23,4);disc("#e75c77",0,-40,5);
      }
    });
  }
  function tower(x,y,size,clock){
    place(x,y,size,()=>{
      block("#ffe6b2",-13,-45,26,48);block("#cc9071",6,-45,7,48);
      cut("#9b5463",[-18,-43],[0,-70],[18,-43]);
      cut("#ea9363",[-18,-43],[0,-70],[2,-43]);
      block("#70516b",-4,-15,8,18);
      if(clock){
        disc("#905062",0,-31,11);disc(cream,0,-31,9);
        block("#605570",-1,-38,2,8);block("#605570",-1,-32,7,2);
        block("#815566",-1,-82,2,14);cut("#e87357",[1,-82],[18,-78],[1,-74]);
      }else{
        p.translate(0,-42);p.rotate(.64);
        for(let i=0;i<4;i++){
          p.rotate(Math.PI/2);block("#9e736d",-1,-36,2,36);
          cut(cream,[0,-35],[10,-35],[8,-15],[0,-8]);
          block("#ed9767",0,-34,9,4);
        }
        disc("#985762",0,0,4);
      }
    });
  }
  if(scene===1){
    if(!layer){
      ridge("#c0cbd2",364,329,357,342,326,359,333,366,342,350,324,366);
      ridge("#99babf",357,373,349,368,364,338,369,363,376,356,371);
      for(let i=0;i<35;i++){
        const x=i*32+3,y=365+(i*17)%30;
        block("#a5989e",x,y,26,50);
        cut("#9a8492",[x-2,y],[x+13,y-12],[x+28,y]);
      }
      for(const [x,y] of [[68,346],[101,331],[132,350],[535,341],[567,354],[832,328],[866,341]]){
        block("#cab1aa",x,y,19,60);
        cut("#937e90",[x-4,y],[x+10,y-27],[x+23,y]);
        block("#ffdeb6",x+7,y+8,5,10);
      }
      ridge("#8cab9c",381,392,399,377,369,383,405,373,390,382);
      ridge("#b7bf84",403,412,389,403,387,391,420,398,409);
    }else{
      tower(175,429,1.06,true);tower(482,422,.9,false);
      tower(745,432,1.15,true);tower(1000,426,.96,false);
      for(const [i,x] of [44,83,111,204,243,324,375,422,553,590,627,704,787,825,878,939,1043].entries()){
        cottage(x,434-i*13%14,.63+i*7%11*.04,["#d56552","#638699","#de9c4f"][i%3]);
      }
      ridge("#73a081",414,430,418,430,411,428,423,415,434,421,413,431);
      ridge("#46847b",444,428,447,450,438,460,428,448);
      for(let i=0;i<21;i++){
        const x=25+i*163%1060, y=441+i*7%19, h=24+i*17%43;
        cut("#2e6f69",[x-10,y],[x,y-h],[x+12,y]);
        cut("#75aa74",[x-10,y],[x,y-h],[x+1,y]);
      }
      ridge("#285f64",451,464,449,460,448,455,445,464,451,459);
    }
  }
  if(scene===2){
    if(!layer){
      block("#66c3ce",0,357,1120,123);block("#d1f4e8",0,357,1120,2);
      for(const [x,y,s] of [[153,375,.8],[552,367,.62],[766,380,1.08],[1012,371,.57]]){
        place(x,y,s,()=>{
          cut("#75ada8",[-101,0],[-30,-28],[4,-24],[18,-40],[92,0]);
          cut("#478f89",[18,-40],[27,-13],[92,0]);
          cut("#ffe0a5",[-112,0],[-40,-9],[42,-10],[105,0]);
          cut("#955e4c",[-49,-6],[-60,-53],[-52,-33],[-43,-6]);
          for(const side of [-1,1]){
            cut("#368976",[-59,-51],[-59+24*side,-58],[-59+33*side,-42]);
            cut("#58a887",[-59,-51],[-59+9*side,-68],[-59+22*side,-71]);
            cut("#277e79",[-59,-51],[-59+13*side,-48],[-59+18*side,-37]);
          }
        });
      }
      for(const [x,y,s] of [[326,389,1],[358,377,.5],[940,392,.8]]){
        place(x,y,s,()=>{
          cut("#407e92",[-20,0],[21,0],[10,7],[-11,7]);
          cut(cream,[-19,-2],[0,-41],[0,-2]);cut("#ff9b70",[2,-3],[2,-32],[16,-3]);
        });
      }
      for(let i=0;i<82;i++)block("#c3f3e1",i*169%1090,363+i*19%63,6+i*11%24,1.4);
      ridge("#419eb8",403,389,406,396,412,394,401,409,389,404);
    }else{
      for(const [x,y,s] of [[101,407,.54],[400,403,.93],[477,410,.6],[883,411,1.08]]){
        place(x,y,s,()=>{
          cut("#346c92",[-52,5],[-32,-23],[-14,-31],[3,-32],[25,-25],[37,-15],[52,-10],[39,-6],[15,-14],[-9,-17],[-29,-10]);
          cut("#326386",[-19,-24],[-30,-45],[-17,-42],[-2,-29]);
          cut("#74b7c4",[-39,-13],[-14,-31],[3,-32],[25,-25],[38,-14],[7,-21]);
          cut("#d5f4e9",[-29,-10],[4,-22],[39,-6],[12,-9]);
          cut("#225b80",[3,-20],[10,0],[24,-16]);
          disc("#1e4865",29,-17,2);
          cut(cream,[-68,5],[-72,-11],[-58,1],[-52,-17],[-47,1],[-32,-6],[-36,6]);
        });
      }
      for(let row=0;row<2;row++){
        const n=row?10:8, w=1120/n;
        for(let i=0;i<n;i++){
          const x=i*w,y=row?453:418,h=10+i*13%14;
          cut(row?"#195c84":"#2684a1",[x,480],[x,y],[x+w*.44,y+6],[x+w*.76,y-h],[x+w,y],[x+w,480]);
          cut(row?"#2c83a1":"#4db8c0",[x,y],[x+w*.44,y+6],[x+w*.76,y-h],[x+w*.61,y+23]);
          cut("#c6f2e8",[x+w*.42,y+6],[x+w*.76,y-h],[x+w*.91,y-h*.4],[x+w*.74,y-h+6]);
        }
      }
    }
  }
  if(scene===3){
    if(!layer){
      ridge("#ecc1ce",362,336,366,320,351,337,377,348,322,366);
      for(let i=0;i<8;i++){
        place(i*140+67,365-i*23%32,1,()=>{
          cut(i%2?"#bd9cca":"#86cdcb",[-67,61],[-20,1],[5,-3],[24,9],[71,61]);
          cut("#72488633",[5,-3],[24,9],[71,61],[20,61]);
          cut(cream,[-39,25],[-20,1],[5,-3],[24,9],[34,21],[16,16],[4,25],[-9,15]);
          disc("#e48892",0,-6,6);
        });
      }
      ridge("#ffd495",394,384,374,391,380,389,371,397,377,386);
      ridge("#cc82a3",406,391,414,388,401,414,394,409,391);
    }else{
      for(const [i,x] of [41,92,236,286,373,457,555,680,720,831,907,1036,1084].entries()){
        const y=361+i*19%42,r=i%2?17:24;
        block("#a45b75",x-4,y,9,93);block(cream,x-3,y,4,93);
        disc("#ae5576",x,y+2,r+1);
        disc(["#e96683","#e8a049","#5ebfaa"][i%3],x,y,r);
        p.beginPath();
        for(let a=0;a<13;a+=.15)p.lineTo(x+Math.cos(a)*r*a/15,y+Math.sin(a)*r*a/15);
        p.strokeStyle=cream;p.lineWidth=r*.2;p.stroke();
      }
      for(const x of [144,182,326,520,590,765,949])cottage(x,432,1.18,"#d24664");
      ridge("#fff5dc",415,402,430,416,401,423,409,421,404,426);
      ridge("#ba687b",421,408,436,422,407,429,415,427,410,432);
      ridge("#734363",454,432,460,434,451,435,455,440,451);
      for(let i=0;i<70;i++)block([cream,"#ffc861","#ff8196","#86ded0"][i%4],i*157%1110,455+i*11%25,6,2.6);
    }
  }
  if(scene===4){
    if(!layer){
      for(let i=0;i<75;i++)disc("#fff3d6bb",i*133%1110+4,309+i*17%90,i%3?1:1.7);
      for(const [x,y,s] of [[149,361,.8],[451,349,.42],[711,358,1],[993,365,.6]]){
        place(x,y,s,()=>{
          disc("#b89ada",0,0,41);
          p.save();p.beginPath();p.arc(0,0,41,0,Math.PI*2);p.clip();
          cut("#a57bc6",[-42,-16],[41,-2],[41,47],[-41,29]);
          cut("#d9afe0",[-40,-29],[43,-9],[43,-16],[-40,-37]);
          cut("#8769b3",[-39,4],[40,25],[40,31],[-39,12]);
          p.restore();p.rotate(-.34);
          p.beginPath();p.ellipse(0,0,67,10,0,-.85,Math.PI+.85);
          p.lineWidth=4;p.strokeStyle="#ffe5a2";p.stroke();
        });
      }
      ridge("#7d74af",384,357,390,366,382,371,358,391,370,390,356,378);
      ridge("#585890",396,381,405,392,368,412,389,396,381,399);
    }else{
      for(const x of [115,414,830]){
        place(x,428,1,()=>{
          disc("#9db1e4",0,0,45);disc("#526399",4,2,41);
          cut("#c2daeb",[-42,-12],[-20,-39],[5,-45],[-10,-12]);
          block("#c2daeb",-53,-14,106,18);
          for(let i=-42;i<50;i+=14)block("#ffe09f",i,-10,8,5);
          block("#cabce5",67,-41,4,44);
          cut("#928dcc",[41,-60],[89,-29],[66,-26],[49,-36]);
          cut("#f3d8eb",[41,-60],[89,-29],[63,-38]);
          cut("#eff1ff",[63,-41],[72,-57],[66,-41]);disc("#ffaf87",72,-57,3);
        });
      }
      ridge("#8276aa",438,424,439,433,422,438,423,436,419,434);
      for(let i=0;i<16;i++){
        const x=22+69*i,y=442+i*13%30;
        cut("#484475",[x-18,y],[x-10,y-12],[x+3,y-17],[x+19,y]);
        cut("#b4a7dd",[x-18,y],[x-10,y-12],[x+3,y-17],[x-3,y-5]);
      }
      ridge("#393c70",452,471,446,454,468,453,464,443,462,466);
    }
  }
  p.restore();
}
