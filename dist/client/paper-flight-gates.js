"use strict";

// Only visual choices live here. Gate numbers stay absolute across exits,
// restored runs and revives so the same obstacle never changes in flight.
const paperCourse = (() => {
  const scenes = [
    {id:"valley", name:"森林山谷", gates:["trees","houses","willow","forest","trees","willow","forest","houses","trees","forest"]},
    {id:"town", name:"童话小镇", gates:["houses","mill","castle","rail","lantern"]},
    {id:"ocean", name:"海洋世界", gates:["whale","coral","jelly"]},
    {id:"candy", name:"糖果乐园", gates:["candy","wafer","ice"]},
    {id:"space", name:"星空旅行", gates:["rocket","robot","station"]}
  ];
  const names = {
    trees:"树木", houses:"楼房", willow:"柳条", forest:"森林伙伴", lantern:"节庆花灯", rail:"云端列车",
    castle:"城堡", mill:"风车", whale:"鲸鱼", jelly:"水母", coral:"珊瑚",
    candy:"棒棒糖", wafer:"巧克力", ice:"冰淇淋", rocket:"火箭", robot:"机器人", station:"空间站", paper:"经典纸门"
  };
  const assorted=Object.keys(names);
  function normalize(value) {
    return {
      scenery:scenes.some(s=>s.id===value?.scenery) ? value.scenery : "auto",
      obstacle:value?.obstacle==="mix" || assorted.includes(value?.obstacle) ? value.obstacle : "auto"
    };
  }
  function sceneAt(look,gate) {
    return look.scenery==="auto" ? Math.floor(gate/10)%scenes.length : scenes.findIndex(s=>s.id===look.scenery);
  }
  function gateAt(look,gate) {
    if(look.obstacle==="mix")return assorted[gate%assorted.length];
    if(look.obstacle!=="auto")return look.obstacle;
    if(look.scenery==="auto" && gate>=50)return assorted[(gate-50)%assorted.length];
    const group=scenes[sceneAt(look,gate)].gates;
    return group[(look.scenery==="auto"?gate%10:gate)%group.length];
  }

  // Each post starts at the solid lip of the opening. Only the required
  // length is blitted, so no decoration changes the 46-unit collision width.
  function createBrush() {
    const cache=new Map();
    function sprite(kind,top,happy,phase) {
      const key=kind+":"+top+":"+happy+":"+phase;
      if(cache.has(key))return cache.get(key);
      const tile=document.createElement("canvas");
      tile.width=92;tile.height=700;
      const pen=tile.getContext("2d");
      pen.scale(2,2);
      pen.lineJoin=pen.lineCap="round";
      if(["trees","houses","willow"].includes(kind)){
        drawValleyObstacle(pen,kind,350,top,happy,phase*Math.PI/6.4);
      }else if(["whale","jelly","coral","rocket","robot","station"].includes(kind)){
        drawOceanSpaceGate(pen,kind,350,top,happy);
      }else{
        drawBlock(pen,kind,350,top,happy);
      }
      if(cache.size>=32)cache.delete(cache.keys().next().value);
      cache.set(key,tile);
      return tile;
    }
    return function drawPost(ctx,left,edge,top,length,kind,mist,happy,time) {
      // Eight discrete samples of the 1.6 rad/s leaf motion. The lip never moves.
      const phase=kind==="willow"?Math.floor(time*6.4/Math.PI)%8:0;
      const tile=sprite(kind,top,happy,phase);
      ctx.save();
      ctx.translate(left,edge);
      if(top)ctx.scale(1,-1);
      ctx.drawImage(tile,0,0,92,length*2,0,0,46,length);
      if(mist){
        ctx.fillStyle="rgba(255,239,202,"+mist*.76+")";
        ctx.fillRect(0,0,46,length);
      }
      ctx.restore();
    };
  }

  function drawBlock(ctx,kind,L,top,happy){
    function p(color,...points){
      ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);
      for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
      ctx.closePath();ctx.fill();
    }
    const r=(c,x,y,w,h)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h)};
    function round(c,x,y,w,h,d){
      ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,w,h,d);ctx.fill();
    }
    function oval(c,x,y,w,h=w){
      ctx.fillStyle=c;ctx.beginPath();ctx.ellipse(x,y,w,h,0,0,Math.PI*2);ctx.fill();
    }
    function line(c,width,...a){
      ctx.beginPath();ctx.strokeStyle=c;ctx.lineWidth=width;
      ctx.moveTo(...a[0]);for(let i=1;i<a.length;i++)ctx.lineTo(...a[i]);ctx.stroke();
    }
    const ink="#263d4a",snow="#fff6db",gold="#ffc45e";
    if(kind==="forest"){
      // The ears and paws are inset into an upright or inverted woodblock.
      const bark="#af5c3d";
      r("#7b4735",0,0,46,L);r("#d98d4c",1,0,43,L);r("#ffbb69",1,0,4,L);
      r(bark,35,0,8,L);
      for(let a=42;a<L;a+=63){
        p("#f2a656",[7,a],[24,a+16],[16,a+49],[7,a+35]);
        p("#854338",[40,a],[34,a+10],[40,a+22]);
        line("#b86a3d",1.3,[29,a+6],[23,a+28],[30,a+53]);
        line("#a95b35",1,[11,a+43],[12,a+53]);
        p("#a35333",[16,a+17],[21,a+26],[17,a+36],[12,a+26]);
        p("#ffc47d",[16,a+21],[19,a+26],[17,a+32],[15,a+26]);
        r("#884634",0,a+55,46,6);r("#673a33",0,a+60,46,2);r("#ffcc6e",2,a+55,42,2);
        p("#42785a",[0,a+62],[1,a+40],[15,a+49],[21,a+65]);
        p("#94c55a",[1,a+40],[4,a+53],[21,a+65]);
        p("#287061",[45,a+56],[45,a+36],[36,a+41],[28,a+54]);
        p("#81b653",[45,a+36],[41,a+48],[28,a+54]);
      }
      r("#634032",0,0,46,47);r("#2f7962",1,0,44,41);
      p("#88b755",[0,0],[14,3],[19,13],[5,18]);
      p("#44874a",[46,0],[36,0],[23,17],[39,23]);
      r("#513f32",0,0,46,3);r("#fbd37e",1,1,44,2);
      if(top){
        // Panda peeking down from the upper beam.
        oval(ink,9,10,7.8);oval(ink,37,10,7.8);
        oval("#8e7262",9,10,3.7);oval("#8e7262",37,10,3.7);
        round("#e8dbbd",2,6,42,34,15);
        round("#fff9e8",2,6,41,32,15);
        p("#ecdfc8",[3,21],[13,34],[24,38],[8,35]);
        for(const q of [-1,1]){
          ctx.save();ctx.translate(23+q*9.5,21.5);ctx.rotate(-q*.65);
          oval(ink,0,0,5.2,7);ctx.restore();
        }
      }else{
        // Folded fox with a milk-white bib.
        p("#d75a2f",[1,4],[16,10],[23,9],[30,10],[45,4],[44,28],[35,36],[23,42],[11,37],[2,28]);
        p("#ff933e",[1,4],[16,11],[29,11],[44,4],[41,25],[23,36],[6,27]);
        p("#ffb152",[16,11],[23,10],[29,11],[23,28]);
        for(const q of [-1,1]){
          ctx.save();ctx.translate(23,0);ctx.scale(q,1);
          p("#783f39",[19,7],[11,12],[18,18]);
          p("#ffb187",[18,10],[13,13],[18,15]);
          p("#fff4d9",[0,28],[7,25],[20,21],[22,28],[13,36],[-.2,40]);
          p("#ecdfbd",[9,36],[20,26],[20,30],[11,37],[0,40]);
          ctx.restore();
        }
      }
      for(const x of [14,32]){
        if(happy){
          line(top?snow:ink,1.9,[x-2,22],[x,20],[x+2,22]);
        }else{
          oval(top?"#182d39":"#382d30",x,21,2.1,2.7);
          oval("#ffffff",x-.75,20,.88);
        }
        oval("#ff9e7a",x===14?9:37,27,3,1.6);
      }
      round(ink,19.8,25,6.4,3.5,1.6);line(ink,1.3,[23,27],[23,30]);
      line(ink,1.1,[19.8,29.5],[21.2,31],[23,30],[25,31],[26.5,29.5]);
      r("#663b33",0,37,46,8);r("#ffb851",1,38,44,4);r("#ffe7a5",2,38,42,1);
      for(const x of [4,31]){
        round(top?ink:"#c25330",x,33,11,10,4);
        round(top?"#39505a":"#ff8736",x+1,33,9,7,3);
        line(top?ink:"#bb5328",.9,[x+4,38],[x+4,41]);
        line(top?ink:"#bb5328",.9,[x+7,38],[x+7,41]);
      }
    }else if(kind==="lantern"){
      // Repeated folded silk lamps with bamboo frames.
      r("#703437",0,0,46,L);
      for(let y=0,n=0;y<L;y+=63,n++){
        ctx.save();ctx.translate(0,y);
        r("#a03431",1,2,44,58);
        r("#d44732",4,3,38,57);
        p("#f45c30",[6,5],[40,5],[43,16],[43,47],[37,59],[8,59],[3,47],[3,16]);
        p("#ff963b",[11,6],[33,6],[37,15],[37,47],[32,57],[10,57],[7,47],[7,15]);
        p("#ffb340",[18,6],[25,6],[28,17],[28,46],[26,58],[16,58],[13,46],[13,16]);
        for(let j=12;j<56;j+=7)r("#ad342638",3,j,40,1.2);
        for(const q of [-1,1]){
          ctx.save();ctx.translate(23,0);ctx.scale(q,1);
          p("#ffd17d",[9,6],[12,7],[16,16],[16,46],[12,56],[9,58],[14,46],[14,16]);
          p("#fe7040",[15,8],[18,10],[21,17],[21,46],[18,54],[14,57],[19,45],[19,17]);
          ctx.restore();
        }
        ctx.save();ctx.translate(23,31.5);
        p("#ffd381",[0,-17],[15,0],[0,17],[-15,0]);
        p("#bb292c",[0,-14],[12.5,0],[0,14],[-12.5,0]);
        for(let i=0;i<5;i++){
          ctx.rotate(2*Math.PI/5);
          oval(happy?"#ffffff":"#fff2be",0,-5.1,2.8,3.7);
        }
        oval("#ed852f",0,0,2.6);oval("#8d3031",0,0,1.3);ctx.restore();
        for(const y of [0,56]){
          r("#6d3132",0,y,46,7);r("#fdb44f",1,y+1.8,44,3.6);
          r("#fff0a8",2,y+2,26,1);
          for(const x of [4,38])r("#9c402e",x,y+1,3.2,5);
        }
        ctx.restore();
      }
    }else if(kind==="rail"){
      const main=top?"#25789f":"#d54532",lit=top?"#50b2cc":"#ff7050",dark=top?"#143e5c":"#8a2f2c";
      r(dark,0,0,46,L);
      for(let y=53;y<L;y+=57){
        round(main,1,y,44,55,4);r(snow,2,y+8,42,22);
        r(lit,3,y+32,39,19);r(main,24,y+32,18,19);
        for(let x=4;x<42;x+=10){
          round(ink,x,y+11,8,14,1.6);r("#69bed0",x+1,y+12,6,8);
          p("#d0faf4",[x+1,y+12],[x+7,y+12],[x+1,y+18]);
        }
        r("#273d46",0,y+52,46,5);r("#587080",7,y+53,32,3);
        for(let x of [4,38])r(snow,x,y+34,2,13);
        for(let x=11;x<35;x+=5)r(dark,x,y+36,2,10);
      }
      round(ink,0,0,46,56,4);round(main,1,2,44,49,5);
      r(lit,2,6,42,37);r(snow,2,20,42,25);
      round(ink,4,22,38,19,4);
      for(let x of [6,24]){
        round("#276286",x,24,16,14,2);r("#63b5c9",x,30,16,7);
        p("#bbeef1",[x+2,37],[x+8,37],[x+15,26],[x+14,24],[x+10,24]);
      }
      p(main,[2,8],[44,8],[44,18],[32,15],[23,11],[13,15],[2,18]);
      p(snow,[2,18],[23,11],[44,18],[44,21],[23,15],[2,21]);
      for(let x of [8,38]){
        oval(dark,x,9.7,4.6);oval("#ffbe4d",x,9.7,3.5);oval(happy?"#ffffff":"#fffcd2",x,9.7,happy?3.6:2.4);
      }
      r(ink,0,0,46,4);r("#aac4bf",1,1,44,1.4);
      round(ink,14,0,18,6.2,1);r("#566978",16,2,14,2);
      round(dark,12,42,22,7.5,2);round("#ffd475",14,43.6,18,4.5,1);
      for(let x of [17,21,25])r(ink,x,44,2,3);
      p("#ffcf4d",[23,7],[27,11],[23,15],[19,11]);
    }else if(kind==="mill"||kind==="castle"){
      const castle=kind==="castle", trim=castle?"#584969":"#974b36";
      const roof=castle?"#776898":"#df663b", wall=castle?"#d5acc2":"#ffc17e";
      r(trim,0,0,46,L);r(wall,2,0,42,L);r(snow,3,4,30,L);
      for(let y=48;y<L;y+=33){
        for(let x of [8,22,36]){
          round(trim,x-1,y,8,16,4);round(happy?gold:"#67b3bb",x,y+2,6,12,3);
          r(trim,x,y+8,6,1.4);
        }
        r(roof,1,y+21,44,5);r(trim,0,y+25,46,2);
      }
      if(castle){
        r(roof,0,0,46,12);
        for(let i=1;i<46;i+=11)r("#c4b7da",i,2,8,6);
        r(trim,0,10,46,3);
        p("#b54356",[9,13],[37,13],[37,31],[23,42],[9,31]);
        p("#dd5261",[9,13],[23,13],[23,42],[9,31]);
        p(happy?snow:gold,[13,20],[19,25],[23,18],[27,25],[33,20],[30,31],[16,31]);
      }else{
        oval(roof,23,23,21);oval(trim,23,23,17);
        ctx.save();ctx.translate(23,23);ctx.rotate(happy ? .86 : .41);
        for(let i=0;i<4;i++){
          ctx.rotate(Math.PI/2);r(gold,-1,-20,2,20);
          p(snow,[0,-18],[7,-18],[6,-7],[0,-3]);
          r("#e47d49",0,-16,7,2);
        }
        ctx.restore();oval(gold,23,23,4);
      }
      r(trim,0,0,46,2);
    }else if(kind==="ice"||kind==="candy"||kind==="wafer"){
      const cream=happy?"#ffffff":"#fff0bd",jam="#cb4664",choc="#683c42";
      r(choc,0,0,46,L);r(cream,2,0,42,L);
      if(kind==="wafer"){
        for(let y=2;y<L;y+=22)for(let x of [2,24]){
          r("#aa5942",x,y,20,20);
          p("#e7955a",[x,y],[x+20,y],[x+16,y+4],[x+4,y+4],[x+4,y+16],[x,y+20]);
          p("#814336",[x,y+20],[x+4,y+16],[x+16,y+16],[x+20,y],[x+20,y+20]);
        }
        r(jam,0,34,46,27);r(cream,0,36,46,2);r(cream,0,57,46,2);
        p(gold,[23,39],[33,47],[23,56],[13,47]);
      }else if(kind==="ice"){
        r("#e19a51",2,23,42,L);
        for(let y=26;y<L;y+=19){
          line("#b86d41",2,[2,y],[44,y+28]);line("#ffda89",2,[44,y],[2,y+28]);
        }
        for(const [x,h,c] of [[2,37,"#ee9aaf"],[12,44,"#fff0bd"],[23,36,"#ed9bb9"],[33,41,"#8fd9c5"]])round(c,x,1,11,h,5);
        r("#ffced8",2,2,42,23);
        for(let i=0;i<9;i++){
          const x=6+(i*17)%32,y=6+i*13%18;
          line([jam,"#569f99",choc][i%3],2,[x,y],[x+3,y+1.5]);
        }
      }else{
        for(let y=27;y<L;y+=27)p(jam,[2,y],[44,y+23],[44,y+36],[2,y+13]);
        oval(choc,23,23,23);oval(cream,23,23,21);
        ctx.save();ctx.translate(23,23);
        for(let i=0;i<7;i++){
          ctx.rotate(Math.PI*2/7);
          ctx.fillStyle=i%2?"#fa7854":jam;ctx.beginPath();ctx.moveTo(0,0);
          ctx.quadraticCurveTo(3,-14,12,-17);ctx.arc(0,0,20.9,-.945,-.54);
          ctx.quadraticCurveTo(10,-14,0,0);ctx.fill();
        }
        ctx.restore();oval(cream,21,22,3);
      }
      r(choc,0,0,46,2);
    }else{
      r("#f07044",0,0,46,L);r("#bc4536",33,0,13,L);r("#ffbb68",0,0,2,L);
      for(let y=18;y<L;y+=58)p("#ff9656",[2,y],[33,y+20],[33,y+40]);
      p("#ffd18b",[0,0],[46,0],[34,14],[0,14]);
      p("#ffac69",[0,0],[34,0],[34,14]);r("#9b3d32",0,0,46,2);
      p("#ffefc6",[9,34],[18,29],[27,34],[18,24]);
    }
  }

  // Local coordinates run from the aperture (y = 0) away to the screen edge.
  // All three designs have a continuous 46-unit lip aligned with the hit test.
  function drawValleyObstacle(ctx, kind, L, top, happy, t) {
    function rect(c,x,y,w,h) {
      ctx.fillStyle=c;ctx.fillRect(x,y,w,h);
    }
    function fold(c,x,y,...xy) {
      ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(x,y);
      for(let i=0;i<xy.length;i+=2)ctx.lineTo(xy[i],xy[i+1]);
      ctx.closePath();ctx.fill();
    }
    function dot(c,x,y,r) {
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
    }
    const cream="#fff2cc", ink="#274b53", gold=happy?"#fffbd4":"#ffca57";
    if(kind==="houses"){
      // The upper shop hangs above the plane, but its windows stay upright.
      const shade=top?"#437389":"#ac6043", trim=top?"#295872":"#813c38";
      rect(trim,0,0,46,L);rect(top?"#ffe2a0":"#ffcf83",1,0,43,L);
      rect(cream,2,0,3,L);rect(top?"#d39c67":"#db8c55",34,0,10,L);
      for(let base=top?21:30,n=0;base<L;base+=29,n++){
        for(const x of [7,22,36]){
          const w=x===36?6:10;
          rect(shade,x-1,base+2,w+2,16);
          rect(ink,x,base+3,w,14);
          rect(happy||((x+n)%4===0)?"#ffed8e":"#7ecbd5",x+1,base+4,w-2,11);
          const light=base+(top?15:4);
          fold(cream,x+1,light,x+w-1,light,x+1,light+(top?-7:7));
          rect(ink,x,base+9,w,1.2);
        }
        const sill=base+(top?0:17);
        rect(trim,0,sill,46,3);rect(cream,1,sill+(top?2:0),43,1.5);
        if(n%2===0){
          const rail=base+(top?3:11);
          for(let x=5;x<34;x+=5)rect(shade,x,rail,1.5,6);
          rect(shade,3,rail+(top?5:0),32,1.6);
          rect("#427855",19,rail+2,12,4);
          dot("#e44538",22,rail+2,2.2);dot(gold,28,rail+2,2.3);
        }
      }
      if(top){
        rect(ink,0,0,46,19);rect("#38628a",0,3,46,14);
        for(let j=0;j<7;j++){
          const a=2+6*j, b=5.5+5*j;
          fold(j%2?cream:"#55b0bc",a,5,a+6,5,b+5,16,b,16);
          dot(j%2?"#d2dcc7":"#389298",a+3,5,3);
        }
        rect(ink,0,16,46,4);rect(gold,1,17,44,1.6);
      }else{
        // A mansard roof keeps the clock tower's whole top edge solid.
        rect("#cb4f39",1,2,44,23);
        fold("#fb7a46",1,22,1,3,13,3,7,22);
        fold("#923c36",31,3,44,3,45,22,39,22);
        for(let y=7;y<=17;y+=5)rect("#ac4737",3,y,39,1.3);
        fold(cream,7,23,23,5,39,23);
        fold(trim,5,23,23,3,41,23,37,23,23,8,9,23);
        rect(trim,0,22,46,6);rect("#ff9959",1,23,44,2);
        dot(trim,23,18,9);dot(gold,23,18,7.5);dot(cream,23,18,6);
        rect(ink,22,13,1.7,6);rect(ink,22,17,5,1.8);
      }
      rect(trim,0,0,46,2);rect(gold,1,1.6,44,1.4);
      return;
    }

    const willow=kind==="willow", autumn=top&&!willow;
    const dark=autumn?"#964230":"#18594d", green=autumn?"#e6622c":"#418f48";
    const bright=autumn?"#ffb53a":"#9fc943", mid=autumn?"#f98d31":"#6cb946";
    function crown(x,y,s) {
      fold(green,x-s,y,x-s*.7,y-s*.7,x,y-s,x+s*.65,y-s*.74,x+s,y,x+s*.55,y+s*.72,x-s*.5,y+s*.8);
      fold(mid,x-s,y,x-s*.7,y-s*.7,x,y-s,x+s*.65,y-s*.74,x,y+s*.2);
      fold(bright,x-s,y,x-s*.7,y-s*.7,x,y-s,x-s*.32,y-s*.13);
      fold(dark,x-s*.5,y+s*.8,x+s*.1,y+s*.44,x+s,y,x+s*.55,y+s*.72);
    }
    rect(dark,0,0,46,L);
    if(!willow){
      // Faceted foliage around a forked trunk with alternating side branches.
      rect("#743f31",8,23,29,L);rect("#ac5e35",12,27,18,L);
      for(let y=43,n=0;y<L+12;y+=36,n++){
        const x=n%2?38:7;
        fold("#dc8b46",14,y,20,y+14,15,y+37);
        fold("#84432c",25,y,21,y+17,30,y+33);
        fold("#693f31",x,y-8,24,y+9,23,y+20,x,y+4);
        crown(x,y+1,13);crown(46-x,y+21,8);
      }
      fold("#603929",23,49,4,25,23,38,39,22,28,45);
      crown(10,28,15);crown(36,27,15);crown(23,14,18);
      crown(5,9,11);crown(40,9,12);
      for(const [x,y] of [[8,21],[27,13],[34,29]]){
        fold(dark,x,y-2,x+1,y-6,x+5,y-7,x+4,y-4);
        dot(happy?cream:autumn?"#fbe373":"#e5402b",x,y,3.6);
        dot("#fff5c8",x-1,y-1,1.2);
      }
      rect(dark,0,0,46,2);rect(happy?cream:bright,1,2,44,1.5);
      return;
    }

    // A curtain of cut-paper willow leaves above a stone embankment.
    const bank=top?0:46;
    if(!top){
      rect("#42535b",0,bank,46,L);
      for(let y=bank,n=0;y<L;y+=14,n++){
        for(let x=n%2?-12:0;x<46;x+=24){
          fold("#798a88",x+1,y+3,x+4,y+1,x+21,y+1,x+23,y+4,x+23,y+12,x+2,y+13);
          fold("#b8bab0",x+1,y+3,x+4,y+1,x+21,y+1,x+15,y+5,x+2,y+8);
        }
        if(n%3===1)crown(n%2?44:2,y+4,8);
      }
      crown(6,47,10);crown(34,45,13);
      fold("#704439",13,48,19,34,16,22,7,13,25,24,38,10,28,29,29,40,36,48);
      fold("#bc784c",15,48,20,35,17,21,23,26,23,39,25,48);
      crown(23,6,24);
    }else{
      for(let y=64;y<L+10;y+=27){
        crown(4,y,16);crown(34,y+10,19);
        fold("#745041",2,y+11,23,y+5,46,y-7,42,y+1,27,y+11,4,y+16);
      }
    }
    for(const [x,tip,root] of [[4,8,57],[13,15,77],[23,5,68],[33,13,79],[42,4,64]]){
      const start=top?root:6, end=top?tip:(x===23?22:48-tip*.75);
      const sway=2.3*Math.sin(t*1.6+x);
      let a=x,y=start;
      const steps=Math.round(Math.abs(end-start)/6);
      for(let i=1;i<=steps;i++){
        const k=i%2?1:-1, f=i/steps;
        const b=x+2*Math.sin(i*.65+x)+sway*f, z=start+(end-start)*f;
        fold("#81a944",a-.6,y,a+.6,y,b+.6,z,b-.6,z);
        fold(k>0?"#b1d954":"#87c14b",a,y,a+k*4.3,y+(z-y)*.8,a+k*3,z+(top?-5:5),a+k*.8,z);
        a=b;y=z;
      }
    }
    for(const [x,y] of [[11,15],[35,23]]){
      for(const [dx,dy] of [[-2,0],[2,0],[0,-2],[0,2]])dot("#fd886e",x+dx,y+dy,2);
      dot(gold,x,y,1.7);
    }
    rect(dark,0,0,46,2.5);rect(happy?cream:"#bce06b",1,2.5,44,1.5);
  }

  // Draw inside the gate's pre-clipped strip. The lip is always the real aperture.
  function drawOceanSpaceGate(ctx,kind,L,top,happy){
    function rect(c,x,y,w,h){ctx.fillStyle=c;ctx.fillRect(x,y,w,h);}
    function fold(c,x,y,...xy){
      ctx.fillStyle=c;ctx.beginPath();ctx.moveTo(x,y);
      for(let i=0;i<xy.length;i+=2)ctx.lineTo(xy[i],xy[i+1]);
      ctx.closePath();ctx.fill();
    }
    function dot(c,x,y,r){
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    }
    const ink="#273758",snow="#fffbdd",lamp=happy?snow:"#ffbe51";
    const aqua=happy?snow:"#81f6ee",sea=kind==="whale"||kind==="jelly"||kind==="coral";
    function eyes(y,robot=false){
      for(const x of [14,32]){
        const c=robot?aqua:ink;
        if(happy)fold(c,x-4,y+1,x,y-3,x+4,y+1,x+4,y+4,x,y,x-4,y+4);
        else if(robot)rect(c,x-2.5,y-4,5,8);
        else{dot(ink,x,y,2.8);dot(snow,x-1,y-1,1);}
      }
    }
    rect(ink,0,0,46,L);
    if(sea){
      rect(top?"#1a7192":"#235182",1,1,44,L);
      for(let y=9;y<L;y+=44){
        fold("#359eac",1,y,10,y+6,31,y-3,45,y,45,y+6,24,y+4,7,y+16,1,y+9);
        fold("#67d1c2",1,y,10,y+6,22,y+2,7,y+10,1,y+6);
        for(const x of [6,38]){
          const h=y+(x===6?23:34);
          dot("#66cddd",x,h,3);dot("#2a7e9f",x+.5,h+.5,1.7);dot("#c0f4ee",x+4,h-5,1.3);
        }
      }
      if(kind==="whale"){
        for(let y=44;y<L;y+=48){
          fold("#3995d5",3,y+1,17,y+6,23,y+14,31,y+6,43,y+1,37,y+14,23,y+18,9,y+15);
          fold("#83d8ef",3,y+1,17,y+6,23,y+14,31,y+6,43,y+1,23,y+18);
          fold("#b3e6fa",13,y+29,24,y+24,34,y+29,24,y+34);
          fold("#74bada",13,y+29,7,y+24,7,y+34);
        }
        fold("#79dfee",1,9,12,10,17,16,23,8,31,16,35,10,45,8,40,24,6,24);
        fold("#297bc3",1,24,4,13,12,9,34,9,42,14,45,27,38,41,23,46,7,40);
        fold("#5dbbee",1,24,4,13,13,9,32,9,39,14,33,19,28,15,11,17);
        fold("#f5f5de",4,28,18,31,30,31,42,28,36,38,23,43,10,38);
        fold("#225f9f",2,26,13,31,0,40);fold("#225f9f",44,26,33,31,46,40);
        for(let x=14;x<=32;x+=6)rect("#96bfce",x,33,1.4,5);
        dot(snow,8,7,2.3);dot(snow,37,8,1.7);dot("#ffa3a0",8,26,2);dot("#ffa3a0",38,26,2);
        eyes(22);
      }else if(kind==="jelly"){
        for(const x of [6,14,23,32,40]){
          for(let y=29,i=0;y<L;y+=15,i++){
            const d=(i%2?1:-1)*(x%2?4:-4);
            fold(x%2?"#ff92bc":"#ddb4fb",x-d-2,y,x-d+2,y,x+d+2,y+15,x+d-2,y+15);
          }
        }
        fold("#be66ac",1,26,5,12,15,5,29,5,41,12,45,27,45,32,1,32);
        fold("#f493c5",2,25,5,12,15,5,29,5,41,13,38,26);
        fold("#ffcfde",6,16,15,6,25,6,14,11);
        for(let x=6;x<46;x+=11)dot("#ef8ebf",x,29,5.8);
        dot(snow,10,12,1.6);dot(snow,31,11,2);
        eyes(21);fold(ink,19,24,23,26,27,24,23,29);
      }else{
        for(let y=5,i=0;y<L;y+=48,i++){
          for(const x of [7,22,37]){
            const h=y+(x===22?0:10), coral=i%2?"#ff8960":"#ef585a";
            fold(coral,x-3,h+51,x-4,h+27,x-9,h+20,x-10,h+8,x-5,h+8,x-4,h+16,x-2,h+18,x-2,h,x+3,h,x+3,h+27,x+7,h+23,x+7,h+17,x+11,h+17,x+11,h+27,x+3,h+34,x+4,h+51);
            rect("#ffc589",x-2,h,2.4,26);dot(lamp,x,h+2,3.1);
          }
          fold("#ec8b37",9,y+26,22,y+18,35,y+26,22,y+34);
          fold(lamp,9,y+26,2,y+20,2,y+32);
          fold(snow,16,y+22,20,y+20,20,y+32,16,y+30);
          dot(ink,28,y+25,2);
        }
      }
    }else{
      // Extension modules repeat behind the nose, face or docking port.
      for(let y=39;y<L;y+=43){
        rect("#587498",4,y,38,40);rect("#8eb9c8",7,y,6,40);
        rect("#bfd3d5",13,y,21,40);rect(ink,16,y+4,14,32);
        for(let z=7;z<34;z+=6)rect("#517996",18,y+z,10,3);
        for(const x of [1,32]){
          if(kind==="station"){
            rect("#3e60a4",x,y,13,40);
            for(let j=0;j<4;j++)rect("#78b7ef",x+1,y+j*10+1,11,8);
            rect("#416097",x+6,y,1,40);
          }else{
            rect(kind==="rocket"?"#d95651":"#db8346",x,y+7,13,23);
            rect(lamp,x+1,y+9,10,4);rect(ink,x+1,y+19,11,5);
          }
        }
      }
      if(kind==="rocket"){
        const red=top?"#ed6253":"#e74a40";
        fold(red,3,46,4,33,23,17,42,33,43,46,23,37);
        fold("#a9bdd1",10,36,10,17,23,3,36,17,36,36,30,42,16,42);
        fold(snow,11,36,11,17,23,4,29,17,29,36);
        fold(red,10,17,23,3,36,17);fold("#ffab79",10,17,23,3,19,17);
        dot(ink,23,26,8);dot(happy?snow:"#49bbdc",23,26,6);
        fold("#d9fcfa",18,26,21,21,26,21,19,29);
        rect(red,12,36,22,4);fold(lamp,17,42,29,42,23,54);
      }else if(kind==="robot"){
        const shell=top?"#63d3bb":"#feb44b";
        rect(shell,2,6,42,32);rect("#ba703d",5,38,36,5);
        rect(snow,3,7,34,2);rect(ink,6,12,34,18);
        eyes(21,true);rect(ink,16,32,14,2);
        for(const x of [0,41])rect("#de643e",x,16,5,12);
        rect(shell,12,46,22,12);dot(ink,23,51,5);dot(aqua,23,51,3);
      }else{
        rect("#aac6df",16,4,14,44);
        for(const x of [1,31]){
          rect("#d6e3df",x,7,14,30);
          for(let j=0;j<3;j++)rect("#537dc6",x+2,9+j*9,10,7);
        }
        dot(ink,23,22,16);dot(snow,23,22,13.5);dot("#6884a9",23,22,11);
        dot(ink,23,22,8);dot(aqua,23,22,5);
        for(const x of [10,36])dot(lamp,x,22,2.4);
      }
    }
    rect(ink,0,0,46,2.3);rect(sea?aqua:lamp,1,2,44,1.8);
  }

  return {scenes,names,normalize,sceneAt,gateAt,createBrush};
})();
