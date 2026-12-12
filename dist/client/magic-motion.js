/* Local cut-paper animation for a decoded original drawing. No model, storage or network. */
"use strict";
(() => {
  const SIDE = 384, FRAMES = 24, TURN = Math.PI * 2;
  const durationMs = {jump:1680, fly:2160, dance:1440, swim:1920};
  function settings(c) {
    return {
      action:Object.hasOwn(durationMs, c.action) ? c.action : "jump",
      scene:["sky","forest","sea","night"].includes(c.scene) ? c.scene : "sky",
      speed:[.75,1,1.5].includes(c.speed) ? c.speed : 1,
      cutout:c.cutout !== false, loop:c.loop !== false
    };
  }
  function duration(config) {
    const c = settings(config);
    return durationMs[c.action] / c.speed;
  }
  function surface(w, h) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }
  function free(canvas) {
    if (canvas) canvas.width = canvas.height = 0;
  }

  // Estimate the paper colour from all four edges. A busy perimeter or an
  // empty mask is ambiguous: show the complete drawing instead of erasing it.
  function isolate(paper) {
    const w = paper.width, h = paper.height, size = w*h;
    const pixels = paper.getContext("2d").getImageData(0, 0, w, h), rgba = pixels.data;
    const edges = [];
    for (let x=0; x<w; x++) edges.push(x, size-w+x);
    for (let y=1; y<h-1; y++) edges.push(y*w, (y+1)*w-1);
    const hist = new Uint32Array(4097);
    let mode = 0;
    for (const index of edges) {
      const i = index*4;
      const bin = rgba[i+3]<20 ? 4096 : (rgba[i]>>4)<<8 | (rgba[i+1]>>4)<<4 | rgba[i+2]>>4;
      if (++hist[bin]>hist[mode]) mode = bin;
    }
    const red = [], green = [], blue = [];
    for (const index of edges) {
      const i = 4*index;
      if (rgba[i+3]>=20) {
        red.push(rgba[i]); green.push(rgba[i+1]); blue.push(rgba[i+2]);
      }
    }
    const median = a => a.sort((x,y)=>x-y)[a.length>>1] ?? 0;
    const r = median(red), g = median(green), b = median(blue);
    const tolerance = Math.min(r,g,b)>224 ? 24 : 13;
    const background = i => rgba[i+3]<20 || (mode!==4096 &&
      Math.abs(rgba[i]-r)<=tolerance && Math.abs(rgba[i+1]-g)<=tolerance &&
      Math.abs(rgba[i+2]-b)<=tolerance);
    if (edges.filter(j=>background(j*4)).length < edges.length*.58) return null;

    const visited = new Uint8Array(size), queue = new Uint32Array(size);
    let tail = 0;
    function visit(j) {
      if (visited[j]) return;
      visited[j] = 1;
      if (background(j*4)) {
        rgba[4*j+3] = 0;
        queue[tail++] = j;
      }
    }
    for (const j of edges) visit(j);
    for (let head=0; head<tail; head++) {
      const j = queue[head], x = j%w;
      if (x) visit(j-1);
      if (x<w-1) visit(j+1);
      if (j>=w) visit(j-w);
      if (j<size-w) visit(j+w);
    }
    let left=w, top=h, right=-1, bottom=-1;
    for (let j=0; j<size; j++) {
      if (rgba[j*4+3]<20) continue;
      const x = j%w, y = (j/w)|0;
      left = Math.min(left,x); right = Math.max(right,x);
      top = Math.min(top,y); bottom = Math.max(bottom,y);
    }
    if (right<left || bottom<top) return null;
    const actor = surface(right-left+1, bottom-top+1);
    actor.getContext("2d").putImageData(pixels, -left, -top);
    return actor;
  }

  // Scene coordinates are always 384 units across. The static paint is
  // cached separately from the character, weather and its moving shadow.
  function oval(g, x, y, rx, ry, color, angle=0) {
    g.fillStyle=color; g.beginPath();
    g.ellipse(x,y,rx,ry,angle,0,TURN); g.fill();
  }
  function line(g, color, width, ...xy) {
    g.lineWidth=width; g.strokeStyle=color; g.beginPath(); g.moveTo(xy[0],xy[1]);
    for(let i=2;i<xy.length;i+=2) g.lineTo(xy[i],xy[i+1]);
    g.stroke();
  }
  function spark(g, x, y, r, color) {
    g.fillStyle=color; g.beginPath(); g.moveTo(x,y-r);
    g.quadraticCurveTo(x,y,x+r*.8,y);
    g.quadraticCurveTo(x,y,x,y+r);
    g.quadraticCurveTo(x,y,x-r*.8,y);
    g.quadraticCurveTo(x,y,x,y-r);
    g.fill();
  }
  function gradient(g, colors) {
    const grad=g.createLinearGradient(0,0,0,SIDE);
    colors.forEach((color,i)=>grad.addColorStop(i/(colors.length-1),color));
    g.fillStyle=grad; g.fillRect(0,0,SIDE,SIDE);
  }
  function hill(g, y, high, low, color) {
    g.beginPath(); g.moveTo(-5,SIDE); g.lineTo(-5,y);
    g.bezierCurveTo(130,high,250,low,390,y+12);
    g.lineTo(390,SIDE); g.fillStyle=color; g.fill();
  }
  function cloud(g, x, y, s, color) {
    g.save(); g.translate(x,y); g.scale(s,s);
    for(const [dx,dy,r] of [[-33,0,17],[-9,-10,27],[18,-5,21],[36,3,14]])
      oval(g,dx,dy,r,r,color);
    oval(g,0,9,44,10,color);
    g.restore();
  }
  function flowers(g, night) {
    for(let i=0;i<18;i++) {
      const x=6+(i*83)%371, y=329+(i*29)%54, s=2+(i%3)*.72;
      oval(g,x,y,s*.6,s*1.8,night?"#78bab6":"#60b88a",-.68);
      oval(g,x+s*1.2,y,s*.6,s*1.6,night?"#429590":"#429b69",.68);
      if(i%3===0) continue;
      for(let k=0;k<5;k++) {
        const a=TURN*k/5;
        oval(g,x+Math.sin(a)*s,y-s*2+Math.cos(a)*s,s*.82,s*.82,
             night?"#c9c1ff":i%2?"#fffaf0":"#ffc38e");
      }
      oval(g,x,y-s*2,s*.7,s*.7,"#ffcc44");
    }
  }
  function background(scene) {
    const canvas=surface(SIDE*2,SIDE*2), g=canvas.getContext("2d");
    g.scale(2,2); g.lineCap="round";
    if(scene==="sea") {
      gradient(g,["#a2f5ef","#48c9d6","#1473ad"]);
      for(let i=0;i<5;i++) {
        const x=50+i*91;
        g.beginPath(); g.moveTo(x,0); g.lineTo(x+16+i*7,0);
        g.lineTo(x-48,268); g.lineTo(x-143,268);
        g.fillStyle="#d9fffa2b"; g.fill();
      }
      for(let i=0;i<10;i++) oval(g,i*45,3+(i%2)*5,35,12,"#defffc7d");
      hill(g,266,184,366,"#278bb0");
      hill(g,280,398,197,"#167399");
      hill(g,296,352,264,"#ffd9a0");
      hill(g,324,288,376,"#ffbf8f");
      for(const x of [5,38,340,373]) {
        const y=305+x%29;
        for(let i=-1;i<2;i++) {
          g.beginPath(); g.moveTo(x,y);
          g.bezierCurveTo(x+16,y-41,x+i*50,y-72,x+i*22,y-92+i*15);
          g.quadraticCurveTo(x-24+i*9,y-61,x,y);
          g.fillStyle=i?"#248d96":"#47baa6"; g.fill();
        }
        oval(g,x,y,20,10,"#8e87bc");
      }
      for(let i=0;i<16;i++) oval(g,10+(i*103)%364,335+(i*29)%47,4+i%4,2+i%3,
                                  i%3?"#ffe4af":"#e69784");
    } else if(scene==="night") {
      gradient(g,["#232958","#5856a0","#ef90a4"]);
      const glow=g.createRadialGradient(70,65,12,70,65,70);
      glow.addColorStop(0,"#ffe4a852"); glow.addColorStop(1,"#ffe4a800");
      oval(g,70,65,70,70,glow);
      g.beginPath(); g.arc(70,65,27,-1.23,1.05,true);
      g.bezierCurveTo(52,79,52,53,79,39);
      g.fillStyle="#ffefb7"; g.fill();
      for(let i=0;i<64;i++) {
        const x=(i*149)%384,y=7+(i*i*17+21)%220;
        if(Math.hypot(x-70,y-65)>36) oval(g,x,y,1+(i%3)*.32,1+(i%3)*.32,"#ffeebcaa");
      }
      hill(g,229,320,189,"#595291");
      hill(g,255,188,334,"#443d78");
      hill(g,291,351,234,"#286074");
      hill(g,309,289,373,"#204e63");
      flowers(g,true);
    } else if(scene==="forest") {
      gradient(g,["#a1e5cf","#f5f6bb","#a7df85"]);
      for(let i=0;i<9;i++) {
        const x=11+i*47;
        line(g,"#7dc6a33b",16+i%3*7,x,0,x+(i%4-2)*9,287);
        line(g,"#7dc6a33b",7,x,155,x+31,105);
      }
      for(const side of [0,1]) {
        g.save(); if(side){g.translate(SIDE,0);g.scale(-1,1);}
        line(g,"#875946",34,7,322,28,167,2,8);
        line(g,"#875946",13,24,161,75,110,94,53);
        line(g,"#af7352",5,13,267,23,193);
        for(let i=0;i<5;i++) {
          const x=13+i*56,y=(side?81:61)-i*23;
          oval(g,x,y,58,54,"#399c72");
          oval(g,x-14,y-20,54,50,i%2?"#75c877":"#58bc80");
        }
        g.restore();
      }
      for(let i=0;i<9;i++) oval(g,i*49,284-(i%4)*9,51,34,"#5aba77");
      hill(g,273,371,228,"#a1db75");
      hill(g,304,275,361,"#80cb77");
      flowers(g,false);
    } else {
      gradient(g,["#80d4ff","#c7effe","#fff1cb"]);
      for(let i=0;i<12;i++){
        const a=TURN*i/12,dx=Math.cos(a),dy=Math.sin(a);
        line(g,"#fff1a6",4,313+dx*37,64+dy*37,313+dx*45,64+dy*45);
      }
      oval(g,313,64,29,29,"#ffd461");
      oval(g,307,58,21,21,"#ffdf7c");
      for(let i=0;i<6;i++) cloud(g,16+i*77,233+(i%3)*7,1.45,"#ffffffa6");
      hill(g,262,187,333,"#85cfca");
      hill(g,284,328,204,"#5dbfb2");
      hill(g,287,349,241,"#a9e181");
      hill(g,318,270,370,"#85d38c");
      flowers(g,false);
    }
    return canvas;
  }

  function weather(g, scene, t) {
    const a=TURN*t;
    if(scene==="sky") {
      cloud(g,42+12*Math.sin(a),85+4*Math.cos(a),.91,"#fffefa");
      cloud(g,351-15*Math.cos(a),137+5*Math.sin(a),.81,"#ffffffcf");
      cloud(g,149+6*Math.cos(a),42,.40,"#ffffffb3");
    }
    for(let i=0;i<12;i++) {
      const k=a+i*4.3, x=(i*67+22)%374+6*Math.sin(k), y=26+((i*47)%231);
      const size=3.2+2.1*Math.cos(k);
      if(scene==="sea") bubble(g,x,286-((i/12+t)%1)*260,3+i%5);
      else if(scene==="forest") {
        oval(g,x,y+12*Math.cos(k),size*.49,size,"#ecf48c",Math.cos(k));
        if(i%2) oval(g,x+3,y+3+12*Math.cos(k),1,1,"#fffbe3");
      } else spark(g,x,y,scene==="night"?size*1.7:size,scene==="night"?"#fff1a8":"#fffdf5");
    }
  }
  function bubble(g,x,y,r) {
    oval(g,x,y,r,r,"#d4ffff42");
    g.beginPath(); g.arc(x,y,r,0,TURN); g.lineWidth=1.5; g.strokeStyle="#f0ffffcc"; g.stroke();
    oval(g,x-r*.26,y-r*.32,r*.23,r*.17,"white",-.5);
  }
  function note(g, x, y, angle, color) {
    g.save(); g.translate(x,y); g.rotate(angle);
    line(g,color,3,0,1,0,-15,9,-12);
    oval(g,-4,2,6,4,color,-.49);
    g.restore();
  }

  function puppet(g, actor, paper, action, t) {
    const a=TURN*t, floor=303;
    const scale=(paper?174:191)/Math.max(actor.width,actor.height);
    const w=actor.width*scale,h=actor.height*scale;
    let x=192, y=floor-h/2, tilt=0, lift=0, pulse=1+.012*Math.sin(a);
    let landing=0;
    if(action==="jump") {
      // One ballistic arc with a short anticipation and a damped landing.
      const u=Math.max(0,Math.min(1,(t-.10)/.62));
      lift=4*u*(1-u)*.91;
      x+=11*Math.sin(a);
      tilt=.12*Math.sin(TURN*u);
      if(t>.72) landing=(t-.72)/.28;
      pulse-=.055*Math.sin(Math.PI*landing)*Math.exp(-2*landing);
      y=floor-h*pulse/2-lift*92;
    } else if(action==="fly") {
      x+=57*Math.sin(a); y=178+25*Math.cos(a*2+.55);
      tilt=.17*Math.sin(a+.45);
      lift=.75-.2*Math.cos(a*2+.55);
    } else if(action==="dance") {
      const sway=Math.sin(a);
      x+=33*sway; tilt=.22*sway;
      lift=.10*(1-Math.cos(a*2));
      y=floor-h*pulse/2-lift*119;
      for (let i=0;i<4;i++) {
        const p=(t+i/4)%1;
        g.globalAlpha=Math.sin(Math.PI*p);
        note(g,i%2?333+7*Math.cos(a):52+9*Math.sin(a),245-145*p,.28*Math.sin(a+i),i%2?"#e74e80":"#7e57cb");
      }
      g.globalAlpha=1;
    } else {
      x+=56*Math.sin(a); y=187+21*Math.sin(a*2);
      tilt=.14*Math.cos(2*a); lift=.65-.18*Math.sin(a*2);
    }
    const shadow=(.69+.31*(1-lift));
    oval(g,192+(x-192)*.78,floor+5,(w*.44+15)*shadow,11*shadow,"#162b5133");
    oval(g,192+(x-192)*.78,floor+5,(w*.34+9)*shadow,6*shadow,"#1222391c");
    if(action==="jump" && landing>0) {
      g.globalAlpha=(1-landing)**2;
      for(const sign of [-1,1]) for(let i=0;i<4;i++) {
        const dx=sign*(w*.30+12+(46+i*8)*landing),dy=landing*(1-landing)*(112+i*39);
        const px=x+dx,py=floor+5-dy;
        if(i%2) spark(g,px,py,10-5*landing,"#fff0a6");
        else oval(g,px,py,4,7,"#fffdf3",sign*.81);
      }
      g.globalAlpha=1;
    } else if(action==="fly" || action==="swim") {
      for(let i=0;i<8;i++) {
        const p=(t+i/8)%1, sign=Math.cos(a-p*1.1);
        const px=x-(w*.4+56*p)*sign,py=y-19-83*p+13*Math.sin(a+i);
        g.globalAlpha=Math.sin(Math.PI*p);
        if(action==="swim") bubble(g,px,py,3+6*p);
        else spark(g,px,py,6+7*p,i%2?"#ffdd6c":"#ffffff");
      }
      g.globalAlpha=1;
    }
    g.save();
    g.translate(x,y); g.rotate(tilt); g.scale(pulse,pulse);
    if(paper) {
      g.fillStyle="#253e5329"; g.fillRect(-w/2-5,-h/2-1,w+10,h+11);
      g.fillStyle="#fffef7"; g.fillRect(-w/2-5,-h/2-5,w+10,h+10);
    }
    g.drawImage(actor,-w/2,-h/2,w,h);
    g.restore();
  }

  const word=n=>[n&255,(n>>8)&255];
  const u24=n=>[...word(n),(n>>16)&255];
  const u32=n=>[...u24(n),(n>>>24)&255];
  const bytes=(...values)=>new Uint8Array(values);

  // One median-cut palette for the entire loop keeps ink and scenery stable.
  // Quantise 5 bits/channel, then match new edge colours on demand.
  function palette(data) {
    const counts=new Uint32Array(32768), bins=[];
    const sums=[new Uint32Array(32768),new Uint32Array(32768),new Uint32Array(32768)];
    for(let i=0;i<data.length;i+=4) {
      const bin=((data[i]>>3)<<10)|((data[i+1]>>3)<<5)|(data[i+2]>>3);
      if(!counts[bin]++) bins.push(bin);
      for(let k=0;k<3;k++) sums[k][bin]+=data[i+k];
    }
    const channel=(bin,shift)=>(bin>>shift)&31;
    function box(items) {
      let extent=-1, axis=0, mass=0;
      for(const bin of items) mass+=Math.sqrt(counts[bin]);
      for(const shift of [10,5,0]) {
        let low=31,high=0;
        for(const bin of items) {
          const c=channel(bin,shift);
          if(c<low) low=c;
          if(c>high) high=c;
        }
        if(high-low>extent) { extent=high-low; axis=shift; }
      }
      return {items,axis,mass,score:extent*Math.sqrt(mass)};
    }
    const boxes=[box(bins)];
    while(boxes.length<256) {
      let best=0;
      for(let k=1;k<boxes.length;k++) if(boxes[k].score>boxes[best].score) best=k;
      const {items,axis,mass}=boxes[best];
      if(items.length<2) break;
      items.sort((a,b)=>channel(a,axis)-channel(b,axis));
      let n=0,sum=0;
      while(n<items.length-1 && sum<mass/2) sum+=Math.sqrt(counts[items[n++]]);
      boxes[best]=box(items.slice(0,n));
      boxes.push(box(items.slice(n)));
    }
    const rgb=new Uint8Array(768), map=new Int16Array(32768).fill(-1);
    boxes.forEach(({items},idx)=>{
      let total=0;
      const result=[0,0,0];
      for(const bin of items) {
        map[bin]=idx;
        total+=counts[bin];
        for(let k=0;k<3;k++) result[k]+=sums[k][bin];
      }
      for(let k=0;k<3;k++) rgb[idx*3+k]=Math.round(result[k]/total);
    });
    function nearest(bin) {
      const r=channel(bin,10)*8+4,g=channel(bin,5)*8+4,b=channel(bin,0)*8+4;
      let best=Infinity, index=0;
      for(let i=0;i<boxes.length;i++){
        const d=2*(r-rgb[3*i])**2+3*(g-rgb[3*i+1])**2+(b-rgb[3*i+2])**2;
        if(d<best) { best=d; index=i; }
      }
      return map[bin]=index;
    }
    return {
      rgb,
      apply(pixels){
        const indexed=new Uint8Array(pixels.length/4);
        for(let i=0,j=0;j<indexed.length;i+=4,j++){
          const bin=((pixels[i]>>3)<<10)|((pixels[i+1]>>3)<<5)|(pixels[i+2]>>3);
          indexed[j]=map[bin]===-1 ? nearest(bin) : map[bin];
        }
        return indexed;
      }
    };
  }

  // GIF89a LZW, clear at 4096 codes. The decoder adds each dictionary
  // entry one emitted code later than the encoder.
  function lzw(pixels) {
    const out=new Uint8Array(pixels.length*2+64), table=new Int32Array(8192);
    let length=0, width=9, next=258, bits=0, buffer=0, block=0;
    function byte(n) {
      if(!block || out[block]===255) { block=length++; }
      out[block]++;
      out[length++]=n&255;
    }
    function emit(code) {
      buffer|=code<<bits; bits+=width;
      while(bits>=8){ byte(buffer); buffer>>>=8; bits-=8; }
      if(next===(1<<width)&&width<12) width++;
    }
    out[length++]=8;
    emit(256);
    let prefix=pixels[0];
    for(let i=1;i<pixels.length;i++) {
      const symbol=pixels[i], key=(prefix<<8)|symbol;
      let slot=((prefix*31)^symbol)&8191;
      while(table[slot] && (table[slot]>>>12)!==key) slot=(slot+1)&8191;
      if(table[slot]) prefix=table[slot]&4095;
      else {
        emit(prefix);
        if(next<4096) table[slot]=(key<<12)|next++;
        else { emit(256); table.fill(0); width=9; next=258; }
        prefix=symbol;
      }
    }
    emit(prefix); emit(257);
    if(bits) byte(buffer);
    out[length++]=0;
    return out.slice(0,length);
  }
  function gifWriter(context,loop) {
    const parts=[];
    let colors;
    return {
      frame(ms) {
        const data=context.getImageData(0,0,SIDE,SIDE).data;
        if(!colors) {
          colors=palette(data);
          parts.push("GIF89a",bytes(...word(SIDE),...word(SIDE),247,0,0),colors.rgb);
          if(loop) parts.push(bytes(33,255,11),"NETSCAPE2.0",bytes(3,1,0,0,0));
        }
        parts.push(bytes(33,249,4,4,...word(ms/10),0,0,
          44,0,0,0,0,...word(SIDE),...word(SIDE),0),lzw(colors.apply(data)));
      },
      finish(){return new Blob([...parts,bytes(59)],{type:"image/gif"});}
    };
  }

  // Use native still WebP encoding, placing each complete opaque frame
  // inside a RIFF ANMF block. No WebP support is assumed from the user agent.
  function supportsWebp() {
    const c=surface(2,2);
    try { return c.toDataURL("image/webp").startsWith("data:image/webp;"); }
    catch { return false; }
    finally { free(c); }
  }
  const invalidWebp=()=>new Error("浏览器不能导出动态 WebP，请改用 GIF。");
  async function compressedFrame(canvas) {
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",.92));
    if(blob?.type!=="image/webp") throw invalidWebp();
    const raw=new Uint8Array(await blob.arrayBuffer());
    const data=new DataView(raw.buffer);
    const tag=pos=>String.fromCharCode(...raw.subarray(pos,pos+4));
    if(tag(0)!=="RIFF" || tag(8)!=="WEBP") throw invalidWebp();
    for(let pos=12;pos+8<=raw.length;) {
      const size=data.getUint32(pos+4,true);
      const end=pos+8+size+(size&1);
      if(end>raw.length) throw invalidWebp();
      if(tag(pos)==="VP8 " || tag(pos)==="VP8L") return raw.subarray(pos,end);
      pos=end;
    }
    throw invalidWebp();
  }
  function webpWriter(canvas,loop) {
    const dims=[...u24(SIDE-1),...u24(SIDE-1)];
    const parts=["WEBP","VP8X",bytes(...u32(10),2,0,0,0,...dims),
      "ANIM",bytes(...u32(6),255,255,255,255,...word(loop?0:1))];
    return {
      async frame(ms) {
        const raw=await compressedFrame(canvas);
        parts.push("ANMF",bytes(...u32(16+raw.length),0,0,0,0,0,0,...dims,...u24(ms),2),raw);
      },
      finish(){
        const body=new Blob(parts);
        return new Blob(["RIFF",bytes(...u32(body.size)),body],{type:"image/webp"});
      }
    };
  }

  // Only offer MP4 after a short, non-user calibration has actually encoded
  // and decoded. Some browsers advertise a container but lack an AVC encoder.
  const videoError=()=>new Error("这次没能录成 MP4，请改用 GIF。");
  function recorderType() {
    try {
      if(!HTMLCanvasElement.prototype.captureStream||!window.MediaRecorder?.isTypeSupported) return "";
      const video=document.createElement("video");
      return ["avc1.42E01E","avc1.42001E","avc1"].map(codec=>"video/mp4;codecs="+codec)
        .find(type=>MediaRecorder.isTypeSupported(type)&&video.canPlayType(type))||"";
    } catch {return "";}
  }
  // Validate the ISO BMFF sample description, not a brand in ftyp, a
  // filename, or the MIME string alone. Only accept one silent AVC track.
  function validAVC(buffer) {
    const data=new DataView(buffer);
    function boxes(start,end) {
      const result=[];
      for(let i=start;i<end;) {
        if(i+8>end) return [];
        const size=data.getUint32(i)||end-i;
        if(size<8||size>end-i) return [];
        const type=String.fromCharCode(...new Uint8Array(buffer,i+4,4));
        result.push({type,start:i+8,end:i+size});
        i+=size;
      }
      return result;
    }
    let list=boxes(0,buffer.byteLength);
    if(list[0]?.type!=="ftyp" || !list.some(b=>b.type==="mdat" && b.end>b.start)) return false;
    for(const type of ["moov","trak","mdia","minf","stbl","stsd"]) {
      const found=list.filter(b=>b.type===type);
      if(found.length!==1) return false;
      const {start,end}=found[0];
      list=boxes(start+(type==="stsd"?8:0),end);
    }
    return list.length===1 && ["avc1","avc3"].includes(list[0].type);
  }
  function recordVideo(type, total, paint, lifetime, signal, calibration=false) {
    return new Promise((resolve,reject)=>{
      const canvas=surface(SIDE,SIDE), parts=[];
      let stream, recorder, frame=0, draws=0, done=false, finished=false, url="", video;
      const timeout=setTimeout(()=>finish(videoError()),total+6000);
      function release() {
        cancelAnimationFrame(frame);
        if(recorder) {
          recorder.onstart=recorder.ondataavailable=recorder.onstop=recorder.onerror=null;
          try { if(recorder.state!=="inactive") recorder.stop(); } catch {}
        }
        stream?.getTracks().forEach(t=>t.stop());
        stream=recorder=null;
        free(canvas);
      }
      function finish(error,blob) {
        if(done) return;
        done=true;
        clearTimeout(timeout);
        lifetime.removeEventListener("abort",abort);
        signal?.removeEventListener("abort",abort);
        window.removeEventListener("pagehide",abort);
        document.removeEventListener("visibilitychange",hidden);
        release();
        if(video) {
          video.onloadeddata=video.onerror=null;
          video.removeAttribute("src"); video.load();
        }
        if(url) URL.revokeObjectURL(url);
        if(error) reject(error);
        else resolve(blob);
      }
      function abort() { finish(new DOMException("已取消录制。","AbortError")); }
      function hidden() { if(document.hidden) abort(); }
      async function validate() {
        release();
        try {
          if(!finished||draws<4||!parts.length) throw videoError();
          const blob=new Blob(parts,{type:"video/mp4"});
          if(!validAVC(await blob.arrayBuffer())) throw videoError();
          if(done) return;
          video=document.createElement("video");
          video.muted=true; video.playsInline=true; video.preload="auto";
          video.onerror=()=>finish(videoError());
          video.onloadeddata=()=>{
            const accurate=Number.isFinite(video.duration) && (calibration ? video.duration>.08 :
              Math.abs(video.duration*1000-total)<=Math.max(150,total*.18));
            if(video.videoWidth===SIDE&&video.videoHeight===SIDE&&accurate) finish(null,blob);
            else finish(videoError());
          };
          url=URL.createObjectURL(blob);
          video.src=url;
        } catch {finish(videoError());}
      }
      if(lifetime.aborted||signal?.aborted||document.hidden) return abort();
      lifetime.addEventListener("abort",abort);
      signal?.addEventListener("abort",abort);
      window.addEventListener("pagehide",abort);
      document.addEventListener("visibilitychange",hidden);
      try {
        paint(canvas,0);
        stream=canvas.captureStream(30);
        const [track]=stream.getVideoTracks();
        if(!track||stream.getTracks().length!==1) throw videoError();
        recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:1800000});
        recorder.onerror=()=>finish(videoError());
        recorder.ondataavailable=e=>{if(e.data?.size) parts.push(e.data);};
        recorder.onstop=validate;
        // A cold H.264 encoder may need several seconds to emit its first
        // frame. Wait only during calibration, never lengthen a real clip.
        const start=performance.now();
        let end=calibration?Infinity:total;
        recorder.onstart=()=>{ if(calibration) end=performance.now()-start+total; };
        recorder.start();
        let last=-100;
        function tick() {
          if(done) return;
          const elapsed=performance.now()-start;
          try {
            if(elapsed>=end) {
              finished=true; recorder.stop(); return;
            }
            if(elapsed-last>=1000/30-2) {
              paint(canvas,(elapsed%total)/total);
              last=elapsed; draws++;
            }
            frame=requestAnimationFrame(tick);
          } catch {finish(videoError());}
        }
        tick();
      } catch {finish(videoError());}
    });
  }

  function create(image) {
    const iw=image.naturalWidth, ih=image.naturalHeight;
    if(!(iw>0 && ih>0)) throw Error("先打开一幅已经保存的画吧。");
    const scale=Math.min(1,960/Math.max(iw,ih));
    const paper=surface(Math.max(1,Math.round(iw*scale)),Math.max(1,Math.round(ih*scale)));
    paper.getContext("2d",{willReadFrequently:true}).drawImage(image,0,0,paper.width,paper.height);
    const actor=isolate(paper);
    const webp=supportsWebp();
    const lifetime=new AbortController(), type=recorderType();
    let mp4=false, probe=null;
    async function probeMP4() {
      if(!type||destroyed) return false;
      if(!probe) {
        probe=recordVideo(type,360,(canvas,phase)=>{
          const g=canvas.getContext("2d");
          g.fillStyle="#247e99"; g.fillRect(0,0,SIDE,SIDE);
          g.fillStyle="#ffcf5a"; g.fillRect(SIDE*phase,0,40,SIDE);
        },lifetime.signal,null,true).then(()=>!destroyed,()=>false);
      }
      mp4=await probe;
      return mp4;
    }
    let scene, backdrop, destroyed=false, exporting=false;
    function draw(canvas, config, phase) {
      if(destroyed || !canvas.width || !canvas.height) return;
      const c=settings(config), t=Number.isFinite(phase)?((phase%1)+1)%1:0;
      if(c.scene!==scene) {
        free(backdrop); backdrop=background(c.scene); scene=c.scene;
      }
      const g=canvas.getContext("2d");
      g.save();
      try {
        g.setTransform(canvas.width/SIDE,0,0,canvas.height/SIDE,0,0);
        g.lineJoin=g.lineCap="round";
        g.imageSmoothingEnabled=true;
        g.imageSmoothingQuality="high";
        g.drawImage(backdrop,0,0,SIDE,SIDE);
        weather(g,c.scene,t);
        const sprite=(c.cutout && actor) || paper;
        puppet(g,sprite,sprite===paper,c.action,t);
      } finally { g.restore(); }
    }
    async function exportLoop(config,format,signal) {
      function check() {
        if(destroyed || signal?.aborted) throw new DOMException("已取消导出。","AbortError");
      }
      check();
      if(exporting) throw new Error("上一个动图还在制作，请稍等。");
      if(format!=="gif" && format!=="mp4" && (format!=="webp" || !webp)) throw invalidWebp();
      const c=settings(config), total=duration(c);
      if(format==="mp4") {
        exporting=true;
        try {
          if(!mp4) throw videoError();
          return await recordVideo(type,total,(canvas,t)=>draw(canvas,c,t),lifetime.signal,signal);
        } finally { exporting=false; }
      }
      const canvas=surface(SIDE,SIDE);
      exporting=true;
      try {
        const context=canvas.getContext("2d",{willReadFrequently:format==="gif"});
        const writer=format==="gif"?gifWriter(context,c.loop):webpWriter(canvas,c.loop);
        // Cumulative rounding keeps the total duration exact in both formats.
        const clock=i=>10*Math.round(i*total/(FRAMES*10));
        for(let i=0;i<FRAMES;i++) {
          await new Promise(resolve=>setTimeout(resolve,0));
          check();
          draw(canvas,c,i/FRAMES);
          await writer.frame(clock(i+1)-clock(i));
        }
        check();
        return writer.finish();
      } finally {free(canvas); exporting=false;}
    }
    function destroy() {
      destroyed=true;
      lifetime.abort();
      free(paper); free(actor); free(backdrop);
    }
    return {draw, duration, export:exportLoop, destroy, webp, probeMP4, get mp4(){return mp4;}};
  }
  window.MagicMotion=Object.freeze({create});
})();
