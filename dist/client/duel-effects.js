/* Coordinates run from the caster (0,0) to the other partner (1,0).
   Each layer measures the actual sprites, including on narrow screens. */
function duelSkillArt(card, name, type) {
  if (card.id==="pokemon-25" || /雷尾|闪电/.test(name)) return "lightning";
  if (card.id==="ninjago-zane") return "ice";
  if (card.id==="db-4" || /扫描|演算|科技|数据|机械推演/.test(name)) return "radar";
  if (/火|焰/.test(name)) return "flame";
  if (/水|潮|激流|漩涡/.test(name)) return "water";
  if (/歌|声波|回声/.test(name)) return "sound";
  if (/藤|花瓣|草叶|叶刃|森林/.test(name)) return "leaf";
  if (/花粉|孢|鳞粉|蝶粉|毒雾|气味/.test(name)) return "spores";
  if (/地袭|地突|岩|大地|遁地/.test(name)) return "stone";
  if (/剑|连斩|连珠箭|刃|尖角|双针/.test(name)) return "slash";
  return {a:"comet",g:"barrier",p:"vision"}[type];
}

function playDuelArt(field, actor, theme, duration, reduced, profile, type) {
  const canvas=document.createElement("canvas");
  canvas.className="duel-art";
  canvas.dataset.theme=theme;
  canvas.dataset.motion=profile.motion;
  canvas.dataset.pattern=profile.pattern;
  canvas.setAttribute("aria-hidden","true");
  const bounds=field.getBoundingClientRect();
  const ratio=Math.min(devicePixelRatio||1,2);
  canvas.width=Math.ceil(bounds.width*ratio);
  canvas.height=Math.ceil(bounds.height*ratio);
  field.append(canvas);
  const ctx=canvas.getContext("2d");
  if(!ctx){canvas.remove();return Promise.resolve();}
  const sprite=actor.querySelector(".sprite").getBoundingClientRect();
  const opponent=[...field.querySelectorAll(".combatant")].find(el=>el!==actor).querySelector(".sprite").getBoundingClientRect();
  const x=sprite.left+sprite.width/2-bounds.left, y=sprite.top+sprite.height*.54-bounds.top;
  const span=opponent.left+opponent.width/2-bounds.left-x;
  const size=Math.min(sprite.width*.51,Math.abs(span)*.4);
  const end=Math.abs(span)/size;
  ctx.setTransform(ratio*Math.sign(span)*size,0,0,ratio*size,x*ratio,y*ratio);
  ctx.lineCap="round";ctx.lineJoin="round";
  return new Promise(resolve=>{
    const start=performance.now();
    const draw=now=>{
      const t=Math.min(1,(now-start)/duration);
      if(!canvas.isConnected || t>=1){canvas.remove();resolve();return;}
      ctx.save();ctx.resetTransform();ctx.clearRect(0,0,canvas.width,canvas.height);ctx.restore();
      drawPartnerSkillFrame(ctx,theme,profile,type,reduced?.69:t,end);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  });
}

// Shared by duel previews and each caster on the expedition field. One unit is half a sprite.
function drawPartnerSkillFrame(ctx,theme,profile,type,t,end){
  const tau=2*Math.PI;
  function path(points,color,width=.04,fill=false){
    ctx.beginPath();points.forEach(([a,b],i)=>i?ctx.lineTo(a,b):ctx.moveTo(a,b));
    if(fill){ctx.closePath();ctx.fillStyle=color;ctx.fill();}
    else{ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();}
  }
  function ring(x,y,r,color,width=.035,start=0,stop=tau){
    ctx.beginPath();ctx.arc(x,y,r,start,stop);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function dot(x,y,r,color){
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=color;ctx.fill();
  }
  function burst(x,y,t,color){
    for(let j=0;j<8;j++){
      const a=tau*j/8,r=.13+.32*t;
      path([[x+r*Math.cos(a),y+r*Math.sin(a)],[x+(r+.13)*Math.cos(a),y+(r+.13)*Math.sin(a)]],color,.047);
    }
  }
  const travel=Math.min(1,Math.max(0,(t-.12)/.59));
  const at=.3+travel*(end-.3);
  ctx.save();
  ctx.globalAlpha=Math.min(1,t*9,(1-t)*6);
  if(theme==="lightning"){
    // Two cheek sparks feed a branching bolt and an impact star.
    burst(.18,-.15,t,"#fff293");burst(-.22,-.1,t,"#ffcc29");
    const coords=[[.24,-.14],[end*.26,-.35],[end*.23,-.04],[end*.53,-.27],[end*.46,.09],[end*.77,-.1],[end*.71,.15],[end,0]];
    ctx.save();ctx.beginPath();ctx.rect(-1,-2,1+at,4);ctx.clip();
    path(coords,"#e39809",.19);path(coords,"#ffe335",.125);path(coords,"#fffde0",.045);
    path([[end*.53,-.27],[end*.61,-.5],[end*.57,-.43],[end*.75,-.71]],"#ffe65c",.045);
    ctx.restore();if(travel===1)burst(end,0,t,"#fff192");
  }else if(theme==="ice"){
    // Three separate crystal plates fan out in front of the caster.
    const grow=Math.min(1,.25+t*2.8);
    ctx.translate(.42,.07);ctx.scale(grow,grow);
    for(const [offset,h,rot] of [[-.29,.77,-.30],[.3,.81,.3],[0,1.06,0]]){
      ctx.save();ctx.translate(offset,.08);ctx.rotate(rot);
      const plate=[[0,-h],[.25,-h*.63],[.23,.42],[0,.73],[-.22,.41],[-.24,-h*.6]];
      path(plate,"#55cfffdd",0,true);path([...plate,plate[0]],"#c8ffff",.045);
      path([[0,-h],[.06,-.17],[0,.73]],"#f0ffff",.035);
      path([[-.24,-h*.6],[.06,-.17],[.25,-h*.63]],"#96efff",.03);ctx.restore();
    }
    for(let j=0;j<3;j++){ctx.save();ctx.translate(.48+j*.19,-.62+j*.39);ctx.rotate(t+j);
      for(let k=0;k<3;k++){path([[-.09,0],[.09,0]],"#ebffff",.026);ctx.rotate(Math.PI/3);}ctx.restore();}
  }else if(theme==="radar"){
    ctx.save();ctx.translate(.20,0);
    dot(0,0,.82,"#062f41bb");
    for(const r of [.27,.54,.81])ring(0,0,r,"#63f6c9",.027);
    path([[-.8,0],[.8,0]],"#56b9aa");path([[0,-.8],[0,.8]],"#56b9aa");
    const angle=-Math.PI*.9+t*tau*1.3;
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,.79,angle-.72,angle);ctx.closePath();ctx.fillStyle="#62ffc863";ctx.fill();
    path([[0,0],[.8*Math.cos(angle),.8*Math.sin(angle)]],"#dafff0",.055);
    dot(.43,-.29,.071,"#ffdc67");ctx.restore();
    if(t>.38){const r=.36+.2*(1-travel);
      for(let k=0;k<4;k++){ctx.save();ctx.translate(end,0);ctx.rotate(k*Math.PI/2);path([[r-.15,-r],[r,-r],[r,-r+.15]],"#9dffda",.042);ctx.restore();}}
  }else if(theme==="flame" || theme==="water"){
    // Draw each emitter along the character's own path: barrel jets, tail arcs, hoofprints, etc.
    const fire=theme==="flame", {pattern,count}=profile;
    const extent=type==="g"?Math.min(end,1.85):end;
    for(let j=0;j<count;j++){
      const phase=Math.min(1,Math.max(0,(t-j*.22/count)/.7));
      if(!phase)continue;
      const length=pattern==="twin"?.88:.28;
      const trail=[];
      for(let k=0;k<=12;k++){
        const q=Math.max(0,phase-length*(1-k/12)), [px,py]=signaturePoint(pattern,q,j,count);
        trail.push([px*extent,py+.045*Math.sin(18*q+j)]);
      }
      path(trail,fire?"#ff5926":"#259cdf",fire?.17:.19);
      path(trail,fire?"#ffd85c":"#a5f8ff",.068);
      const [tx,ty]=trail.at(-1);
      if(fire)path([[tx-.22,ty+.05],[tx-.16,ty-.21],[tx-.07,ty-.12],[tx,ty-.29],[tx+.1,ty-.11],[tx+.08,ty+.03]],"#ffbb36",0,true);
      else ring(tx,ty,.12,"#c9ffff",.035);
    }
  }else if(theme==="sound"){
    for(let j=0;j<3;j++){const q=(t+j/3)%1;ring(q*end,0,.24+q*.47,"#c5abff",.045,-1.22,1.22);}
    ctx.fillStyle="#ffe387";ctx.font="bold .65px sans-serif";ctx.fillText("♪",at,-.38);
  }else if(theme==="leaf" || theme==="spores"){
    for(let j=0;j<10;j++){const q=(t+j/10)%1, px=q*end, py=Math.sin(q*8+j)*.25;
      if(theme==="spores")dot(px,py*2,.045+(j%3)*.035,["#e5bdff","#ffadcd","#fff297"][j%3]);
      else{ctx.save();ctx.translate(px,py);ctx.rotate(q*5);path([[-.2,0],[0,-.11],[.23,0],[0,.10]],"#9bef82",0,true);ctx.restore();}}
  }else if(theme==="stone" || theme==="slash"){
    for(let j=0;j<3;j++){const q=Math.min(1,Math.max(0,(t-j*.13)*3));
      if(theme==="stone"){const px=(j+1)*end/3;
        path([[px-.32,.55],[px-.19,.55-q*.64],[px+.06,.55-q*.98],[px+.28,.55-q*.52],[px+.36,.55]],"#d5ad72",0,true);}
      else path([[end-.57+j*.17,-.55],[end-.57+j*.17+q*.64,-.55+q*.93]],"#fff0ac",.075*q+.01);}
  }else if(theme==="barrier"){
    for(let j=0;j<3;j++)ring(.22,0,.46+.19*j+.065*Math.sin(t*6),"#96f4f4",.045);
  }else if(theme==="vision"){
    path([[-.75,0],[-.35,-.32],[0,-.39],[.36,-.33],[.75,0],[.35,.32],[0,.39],[-.37,.27],[-.75,0]],"#f1bdff",.065);
    dot(.15*Math.sin(t*6),0,.18,"#e8a4ff");ring(end,0,.28+.16*t,"#eecaff");
  }else{
    path([[Math.max(0,at-.82),.16],[at,-.05]],"#ffc66b",.16);dot(at,-.05,.21,"#fff2a6");
    if(travel===1)burst(end,0,t,"#ffe283");
  }
  drawDuelSignature(ctx,profile,t,end,type==="g");
  ctx.restore();
}
// Poses are horizontal travel, lift, rotation and scale. Distances scale with the sprite.
const duelPoses={
  burrow:[[0,.48,8,.65],[.76,.48,-8,.65],[.88,-.16,0,1.12]],
  sway:[[-.09,.02,-13,1],[.12,-.04,15,1],[0,0,-7,1]],
  spin:[[0,-.08,-36,.92],[.22,-.16,180,1],[.35,0,348,1]],
  throw:[[-.2,0,-24,.95],[.18,-.08,19,1.05],[.04,0,8,1]],
  brace:[[-.06,.09,-7,.92],[.02,.05,0,1.12],[.03,.04,0,1.09]],
  focus:[[0,.02,0,.95],[0,-.09,0,1.06],[0,-.12,0,1.04]],
  spring:[[-.09,.12,-9,.78],[.32,-.47,8,1.03],[.47,-.08,12,1]],
  dash:[[-.23,.06,-12,.93],[.81,-.02,16,1.04],[.65,0,4,1]],
  recoil:[[.08,-.04,8,1.05],[-.2,.06,-15,.94],[-.07,0,-5,1]],
  gallop:[[.09,-.14,-10,1],[.4,.05,10,.94],[.72,-.22,-12,1.05]],
  read:[[-.05,.06,-9,.97],[.02,-.08,5,1.03],[.06,0,-3,1]],
  roll:[[0,.11,-65,.84],[.36,.08,138,.84],[.64,.07,300,.89]],
  blink:[[-.14,-.05,-7,.65],[.64,-.26,7,.68],[.43,-.04,1,1.1]],
  whip:[[-.16,0,-28,.96],[.22,-.04,31,1.03],[-.08,.01,-14,1]],
  sail:[[-.1,-.08,-8,1],[.32,-.35,-11,1.03],[.67,-.20,9,1]],
  punch:[[-.18,.05,-9,.92],[.4,-.03,11,1.06],[.1,.03,-8,.96]],
  soar:[[-.09,-.24,-14,.93],[.23,-.49,-4,1.05],[.67,.04,22,1]],
  stir:[[-.09,-.03,-10,.96],[.12,-.08,12,1],[.04,.04,-7,.98]]
};
function signaturePoses(motion,width,dir){
  const poses=duelPoses[motion].map(([x,y,r,s])=>({
    transform:'translate('+x*width*dir+'px,'+y*width+'px) rotate('+r*dir+'deg) scale('+s+')'
  }));
  return [{transform:"none"},...poses,{transform:"none"}];
}

// Normalized paths use the space between partners as their horizontal axis.
function signaturePoint(pattern,t,j,n) {
  const lane=(j+.5)/n-.5, a=2*Math.PI*(t+j/n), arc=Math.sin(Math.PI*t);
  switch(pattern){
    case "twin": return [t,lane<0?-.34:.22];
    case "fan": return [t,lane*1.9*t-.12*arc];
    case "volley": return [t,.17*Math.sin(j*2.4)-.14*arc];
    case "beam": return [t,.07*Math.sin(t*16+j)];
    case "trail": return [t,.38-.13*Math.abs(Math.sin(t*12+j))];
    case "arc": return [t,-(.60+.55*(lane+.5))*arc+.1];
    case "sweep": return [.38+.51*Math.sin(t*Math.PI*.85),-.75*Math.cos(t*Math.PI)+lane*.42];
    case "tunnel": return [(j+.65)/n,.60-.72*arc];
    case "dome": return [.05+.29*Math.cos(lane*2.8),Math.sin(lane*2.8)*arc];
    case "orbit": return [.08+.25*Math.cos(a),.65*Math.sin(a)];
    case "coil": return [.12+.43*t+.13*Math.cos(a*2),.68*Math.sin(a*2)];
    case "spiral": return [.12+.79*t+.09*Math.cos(a*2),(.18+.44*t)*Math.sin(a*2)];
    case "lattice": return [.13+((j%2)*.24)+.07*arc,-.68+(j+.5)*1.3/n];
    case "mist": return [.07+.84*t,lane*.99-.3*t+.15*Math.sin(t*9+j)];
    case "rings": return [.11+.78*t,.48*Math.sin(a)];
    case "lock": return [.83+(.24-.19*t)*Math.cos(a),(.8-.6*t)*Math.sin(a)];
    case "pages": return [.1+.75*t,lane*.72-.42*arc];
  }
}
function drawDuelSignature(ctx,profile,t,end,defensive){
  const {pattern,motif,count}=profile;
  const extent=defensive?Math.min(end,1.85):end;
  ctx.save();
  ctx.textAlign="center";ctx.textBaseline="middle";
  for(let j=0;j<count;j++){
    const delay=["volley","tunnel","trail","arc","beam"].includes(pattern)?j*.30/count:.035*(j%3);
    const phase=Math.min(1,Math.max(0,(t-delay)/(.86-delay)));
    if(!phase)continue;
    const [x,y]=signaturePoint(pattern,phase,j,count);
    // Render in ordinary font pixels so color emoji retain their silhouettes even on small canvases.
    ctx.save();ctx.translate(x*extent,y);ctx.scale(.012,.012);
    ctx.globalAlpha*=Math.min(1,phase*8);
    ctx.font=(count>5?27:36)+'px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
    ctx.fillStyle="#fff";ctx.fillText(motif,0,0);ctx.restore();
  }
  ctx.restore();
}

function playPartnerSkill(field,actor,card,[name,type,profile],dir,duration,reduced){
  duelAudio.signature([{profile,role:dir===1?"self":"enemy"}],duration);
  const art=playDuelArt(field,actor,duelSkillArt(card,name,type),duration,reduced,profile,type);
  if(reduced)return art;
  const sprite=actor.querySelector(".sprite");
  const motion=sprite.animate(signaturePoses(profile.motion,sprite.clientWidth,dir),{duration,easing:"ease-in-out"});
  return Promise.allSettled([art,motion.finished]);
}
