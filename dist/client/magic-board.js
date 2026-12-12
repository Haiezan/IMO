/* Private, layered paint surface. Nothing in this file sends a network request. */
"use strict";
(() => {
  const MAX_LAYERS = 6, MAX_HISTORY_BYTES = 48 * 1024 * 1024;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const brushes = {
    crayon:["蜡笔", 23, 94], pencil:["铅笔", 8, 85], pen:["钢笔", 13, 100],
    ink:["毛笔", 33, 100], water:["水彩", 68, 34], marker:["荧光笔", 55, 50],
    eraser:["橡皮", 52, 100], bucket:["填色", 0, 100], shape:["图形", 12, 100],
    stamp:["图章", 180, 100], drop:["吸色"], hand:["移动"]
  };
  const icons = {
    crayon:"M4 16 14 6l5 5L9 21H4ZM12 8l5 5M7 13l5 5M14 6l5-3 3 3-3 5",
    eraser:"M3 13 13 3a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21H8l-5-5q-1-1 0-3ZM8 8l8 8M11 21h10",
    shape:"M3 11 9 2l6 9ZM3 14h8v8H3ZM14 17a4 4 0 1 0 8 0 4 4 0 0 0-8 0",
    stamp:"M4 17v-3c0-4 6-1 6-5L9 5a3 3 0 0 1 6 0l-1 4c0 4 6 1 6 5v3ZM5 21h14",
    bucket:"M4 3l8 8M10 4l9 9-8 8a2 2 0 0 1-3 0l-6-6a2 2 0 0 1 0-3ZM2 13h16M20 16q-4 5 0 5t0-5Z",
    drop:"M6 14 16 4q2-2 4 0t0 4L10 18l-7 3ZM11 5l8 8M5 15l4 4",
    hand:"M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3",
    undo:"M4 12h10q7 0 7 8M9 6l-6 6 6 6", redo:"M20 12H10q-7 0-7 8M15 6l6 6-6 6",
    layers:"M2 8l10-5 10 5-10 5ZM3 13l9 4 9-4M3 17l9 4 9-4",
    fullscreen:"M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"
  };
  const palette = [
    ["墨黑","#253a39"],["海蓝","#3283d1"],["青绿","#20a075"],["嫩绿","#8abd46"],
    ["太阳黄","#f9ce3a"],["橘子","#f48b39"],["朱红","#e44945"],["桃粉","#ec72a0"],
    ["葡萄紫","#8654c4"],["栗棕","#905635"],["天空蓝","#65c7e4"],["雪白","#ffffff"]
  ];
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  function btn(text, action, cls, icon) {
    const button = el("button", cls);
    button.type = "button";
    button.onclick = action;
    if (icon) {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns,"svg"), path = document.createElementNS(ns,"path");
      svg.setAttribute("viewBox","0 0 24 24"); svg.setAttribute("aria-hidden","true");
      path.setAttribute("d",icons[icon]); svg.append(path); button.append(svg);
    }
    button.append(el("span","",text));
    return button;
  }
  function slider(label, value, min, max, unit, onInput) {
    const row = el("label","mb-range"), control = el("input"), display = el("span");
    control.type = "range"; control.min = min; control.max = max; control.value = value;
    control.setAttribute("aria-label",label);
    const sync = () => display.textContent = control.value + unit;
    sync();
    control.oninput = () => { sync(); onInput(Number(control.value)); };
    row.append(el("span","",label),control,display);
    return row;
  }
  function checkbox(text, initial, change) {
    const label = el("label","mb-check"), input = el("input");
    input.type = "checkbox"; input.checked = initial;
    input.onchange = () => change(input.checked);
    label.append(input,document.createTextNode(text));
    return label;
  }
  function surface(width,height,read=false) {
    const canvas = el("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", {willReadFrequently:read});
    if(!ctx) throw Error("这台设备的绘画空间不足，请关闭其他页面后重试。");
    return ctx;
  }
  function blobOf(canvas) {
    return new Promise((resolve,reject)=>canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(Error("无法导出图片，请先保存草稿。"));
    }, "image/png"));
  }
  async function pngUrl(canvas) {
    const blob = await blobOf(canvas);
    return new Promise((resolve,reject)=>{
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error("这层画没有读完，请再试一次。"));
      reader.readAsDataURL(blob);
    });
  }
  function loadImage(src) {
    return new Promise((resolve,reject)=>{
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(Error("无法打开图片，请换一张 PNG、JPEG 或 WebP。"));
      im.src = src;
    });
  }
  // Limit memory *before* handing compressed input to the browser decoder.
  function checkImage(buffer) {
    const bytes = new DataView(buffer);
    const str = i => String.fromCharCode(...new Uint8Array(buffer,i,4));
    let w, h;
    const invalid = "图片格式不支持，请选择静态 PNG、JPEG 或 WebP。";
    try {
      if (bytes.getUint32(0)===0x89504e47 && str(12)==="IHDR") {
        w = bytes.getUint32(16); h = bytes.getUint32(20);
        for (let i=8; i+12<=buffer.byteLength; i+=12+bytes.getUint32(i)) {
          if (str(i+4)==="acTL") throw Error();
          if (str(i+4)==="IDAT") break;
        }
      } else if (bytes.getUint16(0)===0xffd8) {
        let i=2;
        while(i+4<buffer.byteLength && bytes.getUint8(i++)===255) {
          while(bytes.getUint8(i)===255) i++;
          const marker=bytes.getUint8(i++), len=bytes.getUint16(i);
          if (len<2 || marker===218) break;
          if ([192,193,194].includes(marker)) {
            h=bytes.getUint16(i+3); w=bytes.getUint16(i+5); break;
          }
          i+=len;
        }
      } else if (str(0)==="RIFF" && str(8)==="WEBP") {
        const header=str(12);
        if (header==="VP8X" && !(bytes.getUint8(20)&2)) {
          w=1+(bytes.getUint32(24,true)&0xffffff); h=1+(bytes.getUint32(27,true)&0xffffff);
        } else if(header==="VP8 ") {
          w=bytes.getUint16(26,true)&16383; h=bytes.getUint16(28,true)&16383;
        } else if(header==="VP8L") {
          const size=bytes.getUint32(21,true);
          w=1+(size&16383); h=1+((size>>14)&16383);
        }
      }
    } catch { throw Error(invalid); }
    if (!w || !h) throw Error(invalid);
    if (w*h>16e6 || Math.max(w,h)>8192) throw Error("图片太大了，请先裁剪到画纸范围，或选择较小的图片。");
  }
  // Map the unit square to four corners. Reject crossed or degenerate selections.
  function project(corners) {
    const [a,b,c,d] = corners;
    const diff = (p,q) => [p.x-q.x,p.y-q.y];
    const cross = (p,q) => p[0]*q[1]-p[1]*q[0];
    const edges = corners.map((p,i)=>diff(corners[(i+1)%4],p));
    if(edges.some((v,i)=>cross(v,edges[(i+1)%4])<8)) return null;
    const s = [a.x-b.x+c.x-d.x, a.y-b.y+c.y-d.y];
    const m=diff(b,c), n=diff(d,c), den=cross(m,n);
    const g=cross(s,n)/den, h=cross(m,s)/den;
    return [b.x-a.x+g*b.x,d.x-a.x+h*d.x,a.x,b.y-a.y+g*b.y,d.y-a.y+h*d.y,a.y,g,h];
  }
  function straighten(source, corners, limit, exposure, contrast, flatten) {
    const map = project(corners);
    if(!map) throw Error("请按顺序拖动四个角，把画纸围起来。");
    const [a,b,c,d,e,f,g,h] = map, [tl,tr,br,bl] = corners;
    const dist = (p,q) => Math.hypot(p.x-q.x,p.y-q.y);
    const naturalW = (dist(tl,tr)+dist(bl,br))/2;
    const naturalH = (dist(tl,bl)+dist(tr,br))/2;
    const scale = Math.min(1,limit/Math.max(naturalW,naturalH));
    const w=Math.max(1,Math.round(naturalW*scale)), hgt=Math.max(1,Math.round(naturalH*scale));
    const dest = surface(w,hgt,true), output=dest.createImageData(w,hgt);
    const iw=source.width, ih=source.height, pixels=source.data;
    for(let j=0,t=0;j<hgt;j++) {
      const v=(j+.5)/hgt;
      for(let i=0;i<w;i++,t+=4) {
        const u=(i+.5)/w, den=g*u+h*v+1;
        const x=clamp((a*u+b*v+c)/den-.5,0,iw-1), y=clamp((d*u+e*v+f)/den-.5,0,ih-1);
        const ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
        const p=(iy*iw+ix)*4, q=p+(ix+1<iw?4:0), dy=iy+1<ih?iw*4:0;
        for(let k=0;k<4;k++) {
          const top=pixels[p+k]*(1-fx)+pixels[q+k]*fx;
          const bottom=pixels[p+dy+k]*(1-fx)+pixels[q+dy+k]*fx;
          output.data[t+k]=top*(1-fy)+bottom*fy;
        }
      }
    }
    dest.putImageData(output,0,0);
    let lighting;
    if(flatten) {
      // Estimate illumination from a blurred thumbnail. Keep dark strokes dark.
      const small=surface(24,24);
      small.drawImage(dest.canvas,0,0,24,24);
      dest.drawImage(small.canvas,0,0,w,hgt);
      lighting=dest.getImageData(0,0,w,hgt).data;
    }
    if(exposure || contrast || flatten) {
      const px=output.data;
      for(let i=0;i<px.length;i+=4) {
        const adjust=lighting ? 248/Math.max(170,lighting[i],lighting[i+1],lighting[i+2]) : 1;
        for(let k=0;k<3;k++) px[i+k]=(px[i+k]*adjust-160)*(1+contrast/100)+160+exposure;
      }
      dest.putImageData(output,0,0);
    }
    return dest.canvas;
  }

  // A single brush writes an opaque mask. Opacity is applied once per gesture.
  function brushStyle(tool, color) {
    if (!["pencil","crayon","water"].includes(tool)) return color;
    const tile=surface(80,80);
    tile.fillStyle=color; tile.fillRect(0,0,80,80);
    const sample=tile.getImageData(0,0,80,80);
    let seed=913;
    for (let i=3;i<sample.data.length;i+=4) {
      seed=(seed*16807)%2147483647;
      const r=seed/2147483647;
      sample.data[i]=tool==="water"?218+37*r:tool==="pencil"?100+152*r:r<.15?25:150+105*r;
    }
    tile.putImageData(sample,0,0);
    return tile.createPattern(tile.canvas,"repeat");
  }
  function outline(ctx, shape, x,y,w,h) {
    ctx.beginPath();
    if(shape==="直线") {ctx.moveTo(x,y);ctx.lineTo(x+w,y+h);}
    if(shape==="矩形") ctx.rect(x,y,w,h);
    if(shape==="圆形") ctx.ellipse(x+w/2,y+h/2,Math.abs(w/2),Math.abs(h/2),0,0,Math.PI*2);
    if(shape==="三角形") {ctx.moveTo(x+w/2,y);ctx.lineTo(x+w,y+h);ctx.lineTo(x,y+h);ctx.closePath();}
    if(shape==="星形") {
      for(let i=0;i<10;i++){
        const a=i*Math.PI/5, r=i%2?.21:.5;
        ctx.lineTo(x+w*(.5+Math.sin(a)*r),y+h*(.5-Math.cos(a)*r));
      }
      ctx.closePath();
    }
  }
  function motif(ctx,name,color) {
    const paint=(path,tint)=>{
      ctx.fillStyle=tint;
      ctx.fill(new Path2D(path));
    };
    ctx.lineCap="round"; ctx.lineJoin="round";
    if(name==="爱心") paint("M0 44C-84-11 -34-67 0-27C34-67 84-11 0 44",color);
    if(name==="彩虹") {
      ["#e5775a","#ffd46f","#64bb9d","#7299d8"].forEach((tint,i)=>{
        ctx.beginPath(); ctx.arc(0,16,41-i*9,Math.PI,Math.PI*2);
        ctx.lineWidth=9; ctx.strokeStyle=tint; ctx.stroke();
      });
    }
    if(name==="花朵") {
      for(let i=0;i<6;i++) {
        ctx.rotate(Math.PI/3);
        paint("M0 0C-47-46 47-67 0 0",color);
      }
      ctx.beginPath();ctx.arc(0,0,13,0,Math.PI*2);ctx.fillStyle="#ffda6a";ctx.fill();
    }
    if(name==="云朵") paint("M-36 20C-60 15-49-16-28-12C-18-47 23-41 27-15C54-18 59 18 35 20Z",color);
    if(name==="猫咪") {
      paint("M-40-5L-39-42L-12-25Q5-29 16-24L39-35L41-2Q53 40 0 39Q-55 39-40-5","#ffbf5e");
      ctx.strokeStyle="#513b30";ctx.lineWidth=4;
      ctx.stroke(new Path2D("M-25 4Q-18-6-12 4M12 4Q18-6 25 4M-13 12Q-6 22 0 12Q6 22 13 12"));
      paint("M-5 7L0 15L5 7Z","#a05a3f");
    }
    if(name==="叶子") {
      paint("M-33 36Q-52-25 40-40Q54 48-33 36",color);
      ctx.lineWidth=4;ctx.strokeStyle="#ffffffcc";
      ctx.stroke(new Path2D("M-36 40L23-24M-14 16L-12-8M-14 16L11 14"));
    }
  }
  function template(ctx, kind, step=3) {
    ctx.save(); ctx.scale(ctx.canvas.width/800,ctx.canvas.height/600);
    ctx.strokeStyle=kind==="guide"?"#779a90":"#243b38";
    ctx.lineWidth=kind==="guide"?4:8;
    ctx.lineCap="round"; ctx.lineJoin="round";
    if(kind==="guide") ctx.setLineDash([10,9]);
    if(kind==="color" || kind==="guide") {
      ctx.beginPath();ctx.ellipse(400,252,168,132,0,0,2*Math.PI);ctx.stroke();
      if(step>0)ctx.stroke(new Path2D("M242 210L244 62L337 130M478 136L543 82L554 202M298 228Q323 196 348 228M452 228Q477 196 502 228M378 244L400 265L422 244ZM400 265Q377 303 353 276M400 265Q423 303 447 276"));
      if(step>1)ctx.stroke(new Path2D("M316 368C239 565 571 570 485 367M310 390Q398 461 492 390M307 429C135 496 107 355 80 268Q197 247 264 329M495 414C669 483 694 304 727 240Q625 239 540 324"));
      if(kind==="color"){
        outline(ctx,"星形",94,58,96,96);ctx.stroke();
        outline(ctx,"星形",628,426,84,84);ctx.stroke();
      }
    }
    if(kind==="complete")ctx.stroke(new Path2D("M230 300A170 170 0 0 1 570 300"));
    if(kind==="story")ctx.stroke(new Path2D("M266 0V600M534 0V600"));
    ctx.restore();
  }

  // A fresh sheet has null bounds. Unknown sources (including loaded PNGs,
  // templates and merged layers) must always be composited.
  function mayHavePixels(bounds,rect) {
    if(bounds===undefined)return true;
    if(bounds===null)return false;
    return bounds[0]<rect[0]+rect[2] && rect[0]<bounds[0]+bounds[2] &&
           bounds[1]<rect[1]+rect[3] && rect[1]<bounds[1]+bounds[3];
  }

  async function mount(container,options={}) {
    const doc=options.document, mode=options.mode || "free";
    const width=doc?.width ?? 1536, height=doc?.height ?? 1152;
    const isColor=c=>/^#[a-f\d]{6}$/i.test(c);
    if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=2048) ||
        (doc && (!isColor(doc.background) || !Array.isArray(doc.layers) ||
          doc.layers.length<1 || doc.layers.length>MAX_LAYERS))) throw Error("这份画稿的尺寸或图层有问题。");
    const root=el("div","mb-board"), bar=el("div","mb-actions"), workspace=el("div","mb-workspace");
    const rail=el("div","mb-tools"), viewport=el("div","mb-viewport"), paletteRow=el("div","mb-palette");
    const hint=el("div","mb-hint"), prompt=el("div","mb-prompt"), settings=el("div","mb-settings");
    const note=el("span","mb-status");
    const screen=surface(width,height), mask=surface(width,height), scratch=surface(width,height);
    const canvas=screen.canvas;
    canvas.className="mb-paper";
    canvas.setAttribute("aria-label","绘画纸，单指或笔绘画，双指缩放和平移");
    const all=[0,0,width,height], areaBytes=width*height*4;
    let dead=false, dialog=null, gesture=null, pinch=null, zoom=1, dx=0, dy=0, frame=0;
    let tool=mode==="color"?"bucket":"crayon", color=mode==="color"?"#f48b39":"#253a39", pen="crayon";
    let shape="圆形", solid=false, stamp="猫咪", angle=0, reference=mode==="color";
    let background=doc?.background || "#ffffff", active=0, layers=[], ink=[], step=0, pressure=true, penOnly=false;
    let recent=[], maskStyle="";
    const coverage=new WeakMap();
    const savedInk=new WeakSet(), snapshots=new WeakMap(), pointers=new Map(), undo=[],redo=[];
    const prefs=Object.fromEntries(Object.entries(brushes).map(([k,[,size,alpha]])=>[k,{size,alpha}]));
    const report=msg=>{if(!dead){note.textContent=msg; options.onError?.(msg);}};
    function makeLayer(name,kind="paint",locked=false) {
      return {name,kind,locked,opacity:1,visible:true,ctx:surface(width,height,true)};
    }
    function blankLayer(name) {
      const layer=makeLayer(name);
      coverage.set(layer.ctx,null);
      return layer;
    }
    if(doc) {
      for (const item of doc.layers) {
        if (!/^data:image\/png;base64,/.test(item.image) || item.image.length>24*1024*1024) throw Error("这层画没有可用的图片。");
        const im=await loadImage(item.image);
        if(im.naturalWidth!==width||im.naturalHeight!==height) throw Error("这层图片与画纸的尺寸不同。");
        const layer=makeLayer(String(item.name||"图层").slice(0,24),item.kind||"paint",Boolean(item.locked));
        layer.visible=item.visible!==false;
        layer.opacity=Number.isFinite(item.opacity)?clamp(item.opacity,0,1):1;
        layer.ctx.drawImage(im,0,0);
        layer.url=item.image;
        layers.push(layer);
        if(layer.visible&&!layer.locked)active=layers.length-1;
      }
      if(Array.isArray(doc.ink))ink=doc.ink.slice(-64).map(({points})=>({points,ctx:layers[active].ctx}));
    } else {
      layers=[blankLayer(mode==="family"?"我画的":mode==="color"?"我的颜色":"画纸")];
      if (mode==="family")layers.push(blankLayer("一起画的"));
      if (["color","complete","story"].includes(mode)) {
        const ref=makeLayer({color:"小猫线稿",complete:"半个圆",story:"故事分格"}[mode],"template",true);
        template(ref.ctx,mode); layers.push(ref);
      }
    }
    const current=()=>layers[active];
    const copyState=()=>({layers:layers.map(l=>({...l})),active,background,ink:ink.slice()});
    function updateHistoryButtons() {
      undoButton.disabled=!undo.length; redoButton.disabled=!redo.length;
    }
    function emit(reason,pixelsOnly=false) {
      // Finishing a stroke changes history, not the tool settings or palette.
      if(pixelsOnly)updateHistoryButtons();
      else refresh();
      options.onChange?.(reason);
    }
    function addHistory(swap,bytes=0) {
      undo.push({swap,bytes});
      redo.length=0;
      let used=undo.reduce((n,item)=>n+item.bytes,0);
      while(undo.length>1 && (used>MAX_HISTORY_BYTES || undo.length>80)) used-=undo.shift().bytes;
    }
    function structural(action,bytes=0) {
      if (dead || gesture) return;
      let state=copyState();
      action();
      addHistory(()=>{
        const now=copyState();
        ({layers,active,background,ink}=state); state=now;
      },bytes);
      draw(); emit("layers");
    }
    function history(from,to) {
      if(!from.length || dead || gesture)return;
      const item=from.pop(); item.swap(); to.push(item);
      draw(); emit(from===undo?"undo":"redo");
    }
    // Swap only the changed rectangle on undo/redo, not the whole document.
    function edit(rect,modify,reason) {
      const ctx=current().ctx;
      let pixels=ctx.getImageData(...rect), evidence=ink.slice(), index=active;
      addHistory(()=>{
        const next=ctx.getImageData(...rect);
        ctx.putImageData(pixels,rect[0],rect[1]); pixels=next;
        [ink,evidence]=[evidence,ink]; active=index;
        current().url=null;
      },pixels.data.byteLength);
      // Coverage only grows for the lifetime of the layer canvas. Undo, redo
      // and erasing can therefore never hide pixels restored from history.
      if(coverage.has(ctx))coverage.set(ctx,union(coverage.get(ctx),rect));
      modify(ctx);
      current().url=null;
      draw(rect); emit(reason,true);
    }
    function canEdit() {
      if(current().visible && !current().locked && current().opacity>0) return true;
      note.textContent="这一层隐藏或锁住了，点「图层」换一层画吧。";
      return false;
    }
    function composite(ctx,rect,preview) {
      const [x,y,w,h]=rect;
      ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
      ctx.fillStyle=background;ctx.fillRect(x,y,w,h);
      layers.forEach((layer,i)=>{
        if(!layer.visible || !layer.opacity)return;
        const painting=preview && active===i;
        const hasSource=mayHavePixels(coverage.get(layer.ctx),rect);
        if(!hasSource && !painting)return;
        ctx.globalAlpha=layer.opacity;
        let src=layer.ctx.canvas;
        if (painting) {
          scratch.clearRect(x,y,w,h);
          if(hasSource)scratch.drawImage(src,...rect,...rect);
          applyMask(scratch,rect);
          src=scratch.canvas;
        }
        ctx.drawImage(src,...rect,...rect);
      });
      ctx.restore();
    }
    function draw(rect=all,preview=false) {
      if(dead)return;
      composite(screen,rect,preview);
      if(mode==="guide" && step<3){
        screen.save();screen.beginPath();screen.rect(...rect);screen.clip();
        template(screen,mode,step);
        screen.restore();
      }
    }
    function applyMask(ctx,rect){
      ctx.save();
      ctx.globalAlpha=prefs[tool].alpha/100;
      if(tool==="eraser")ctx.globalCompositeOperation="destination-out";
      ctx.drawImage(mask.canvas,...rect,...rect);
      ctx.restore();
    }
    function fill(p) {
      if(!canEdit())return;
      const ctx=current().ctx;
      if(reference)composite(scratch,all,false);
      const source=(reference?scratch:ctx).getImageData(...all);
      const pixels=source.data, n=width*height, seed=p.y*width+p.x;
      const output=mask.createImageData(width,height), data=output.data;
      const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
      const target=pixels.slice(seed*4,seed*4+4);
      const queue=new Int32Array(n);
      let left=p.x,top=p.y,right=p.x,bottom=p.y,count=0;
      function visit(i){
        const v=i*4;
        if(data[v+3] || Math.abs(pixels[v+3]-target[3])>20)return;
        if(target[3]>8 && (Math.abs(pixels[v]-target[0])>24 ||
          Math.abs(pixels[v+1]-target[1])>24 || Math.abs(pixels[v+2]-target[2])>24))return;
        data[v]=rgb[0];data[v+1]=rgb[1];data[v+2]=rgb[2];data[v+3]=255;
        queue[count++]=i;
      }
      visit(seed);
      for(let j=0;j<count;j++){
        const i=queue[j],x=i%width,y=(i-x)/width;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        if(x>0)visit(i-1);if(x+1<width)visit(i+1);if(y>0)visit(i-width);if(y+1<height)visit(i+width);
      }
      const rect=[left,top,right-left+1,bottom-top+1];
      mask.putImageData(output,0,0,...rect);
      edit(rect,layer=>applyMask(layer,rect),"bucket");
      mask.clearRect(...rect);
    }
    function pick(p) {
      const rect=[p.x,p.y,1,1];
      composite(scratch,rect,false);
      color="#"+Array.from(scratch.getImageData(...rect).data.slice(0,3),c=>c.toString(16).padStart(2,"0")).join("");
      choose(pen);
    }
    const bound=(p,q,r)=>{
      const x=clamp(Math.floor(Math.min(p.x,q.x)-r),0,width-1), y=clamp(Math.floor(Math.min(p.y,q.y)-r),0,height-1);
      return [x,y,clamp(Math.ceil(Math.max(p.x,q.x)+r),x+1,width)-x,clamp(Math.ceil(Math.max(p.y,q.y)+r),y+1,height)-y];
    };
    function union(a,b){
      if(!a)return b;
      const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]);
      return [x,y,Math.max(a[0]+a[2],b[0]+b[2])-x,Math.max(a[1]+a[3],b[1]+b[3])-y];
    }
    function point(e,rect) {
      return {x:clamp(Math.floor((e.clientX-rect.left)*width/rect.width),0,width-1),
              y:clamp(Math.floor((e.clientY-rect.top)*height/rect.height),0,height-1),
              push:(pressure && e.pointerType==="pen" && e.pressure>0) ? .25+e.pressure*1.15 : 1,
              t:e.timeStamp};
    }
    function updateStroke(p) {
      const g=gesture, {size}=prefs[tool];
      const prev=g.last||p;
      let changed;
      if (tool==="shape" || tool==="stamp") {
        const prior=g.rect;
        if(prior)mask.clearRect(...prior);
        if(tool==="shape"){
          let w=p.x-g.start.x,h=p.y-g.start.y;
          if(!w&&!h){w=h=Math.min(140,Math.max(48,size*4));}
          outline(mask,shape,g.start.x,g.start.y,w,h);
          mask.lineWidth=size;
          if (solid && shape!=="直线")mask.fill();
          else mask.stroke();
          g.rect=bound(g.start,{x:g.start.x+w,y:g.start.y+h},size+3);
        } else {
          mask.save();mask.translate(p.x,p.y);mask.rotate(angle*Math.PI/180);mask.scale(size/100,size/100);
          motif(mask,stamp,color);
          mask.restore();
          g.rect=bound(p,p,size*.8+5);
        }
        changed=union(prior,g.rect);
      } else {
        const distance=Math.hypot(prev.x-p.x,prev.y-p.y);
        if (g.last && distance===0)return;
        const speed=distance/Math.max(1,p.t-prev.t);
        const want=size*p.push*(tool==="ink"?clamp(1.35-speed*.18,.25,1.35):1);
        const lw=Math.max(1,g.lw?g.lw*.55+want*.45:want);
        mask.beginPath(); mask.lineWidth=lw;
        if (!g.last) {mask.arc(p.x,p.y,lw/2,0,2*Math.PI);mask.fill();}
        else {mask.moveTo(prev.x,prev.y);mask.lineTo(p.x,p.y);mask.stroke();}
        changed=bound(prev,p,Math.max(lw,g.lw||0)+3);
        g.lw=lw;g.rect=union(g.rect,changed);
        if(g.points.length>=128)g.points=g.points.filter((_,i)=>i%2===0);
        g.points.push([p.x,p.y]);
      }
      g.last=p;
      g.dirty=union(g.dirty,changed);
      if(!frame)frame=requestAnimationFrame(()=>{
        frame=0;
        if(gesture===g && g.dirty){draw(g.dirty,true);g.dirty=null;}
      });
    }
    function endGesture(commit) {
      const g=gesture;gesture=null;
      if(frame){cancelAnimationFrame(frame);frame=0;}
      if(!g||dead)return;
      if(g.kind==="bucket" && commit)fill(g.start);
      if(g.kind==="drop" && commit)pick(g.start);
      if(!g.rect)return;
      if(commit) {
        // On a fast drag, the last preview may extend past the release bounds.
        if(g.dirty && (tool==="shape" || tool==="stamp"))draw(g.dirty);
        edit(g.rect,ctx=>{
          applyMask(ctx,g.rect);
          if(g.points.length && tool!=="eraser"){
            const points=g.points.length<=64?g.points:Array.from({length:64},(_,i)=>g.points[Math.round((g.points.length-1)*i/63)]);
            ink=[...ink.slice(-63),{points,ctx}];
          }
        },tool);
        if(tool!=="eraser" && recent[0]!==color && !palette.some(c=>c[1]===color)){
          recent=[color,...recent.filter(c=>c!==color)].slice(0,4);
          showColors();
        }
      } else draw(union(g.rect,g.dirty||g.rect));
      mask.clearRect(...g.rect);
    }
    function transform() {
      zoom=clamp(zoom,1,6);
      const w=canvas.offsetWidth,h=canvas.offsetHeight;
      dx=clamp(dx,-w*(zoom-1)/2,w*(zoom-1)/2);
      dy=clamp(dy,-h*(zoom-1)/2,h*(zoom-1)/2);
      canvas.style.transform="translate("+dx+"px,"+dy+"px) scale("+zoom+")";
      fit.textContent=Math.round(zoom*100)+"%";
    }
    function pair(){
      const [a,b]=pointers.values(),rect=viewport.getBoundingClientRect();
      return {x:(a.clientX+b.clientX)/2-rect.left-rect.width/2,
              y:(a.clientY+b.clientY)/2-rect.top-rect.height/2,
              distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))};
    }
    function down(e) {
      if (dead || e.button!==0 || dialog || pointers.size>=2 && e.pointerType!=="pen")return;
      if (e.pointerType==="pen") {endGesture(false);pointers.clear();pinch=null;}
      else if([...pointers.values()].some(p=>p.pointerType==="pen"))return;
      e.preventDefault();
      if(e.isTrusted)viewport.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,e);
      if(pointers.size===2){
        endGesture(false);
        pinch={...pair(),dx,dy,zoom};
        return;
      }
      const rect=canvas.getBoundingClientRect(),p=point(e,rect);
      if(tool==="hand" || (penOnly && e.pointerType==="touch")){
        gesture={kind:"hand",x:e.clientX,y:e.clientY,dx,dy};
      }else if (e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom && (tool==="drop"||canEdit())) {
        gesture={kind:tool,start:p,points:[]};
        if(tool!=="bucket"&&tool!=="drop"){
          // Reuse the current deterministic texture. Stamp drawing saves and
          // restores the mask's styles, and pressure only changes line width.
          if(maskStyle!==tool+color){
            mask.strokeStyle=mask.fillStyle=brushStyle(tool,color);
            maskStyle=tool+color;
          }
          mask.lineCap=mask.lineJoin="round";
          updateStroke(p);
        }
      }
    }
    function move(e) {
      if(!pointers.has(e.pointerId))return;
      pointers.set(e.pointerId,e);
      if(pinch && pointers.size===2) {
        const now=pair();
        zoom=clamp(pinch.zoom*now.distance/pinch.distance,1,6);
        dx=now.x+(pinch.dx-pinch.x)*zoom/pinch.zoom;
        dy=now.y+(pinch.dy-pinch.y)*zoom/pinch.zoom;
        transform();return;
      }
      if(!gesture)return;
      if(gesture.kind==="hand"){
        dx=gesture.dx+e.clientX-gesture.x;
        dy=gesture.dy+e.clientY-gesture.y;transform();return;
      }
      if(!gesture.rect)return;
      const rect=canvas.getBoundingClientRect();
      const samples=e.getCoalescedEvents?.();
      if(samples?.length)for(const s of samples)updateStroke(point(s,rect));
      else updateStroke(point(e,rect));
    }
    function up(e) {
      if(!pointers.has(e.pointerId))return;
      if(e.type==="pointerup" && gesture?.rect)move(e);
      pointers.delete(e.pointerId);
      endGesture(e.type==="pointerup");
      if(pointers.size<2)pinch=null;
    }
    function stop() {
      endGesture(false);
      for(const id of pointers.keys())if(viewport.hasPointerCapture(id))viewport.releasePointerCapture(id);
      pointers.clear();pinch=null;
    }
    viewport.onpointerdown=down;viewport.onpointermove=move;
    viewport.onpointerup=viewport.onpointercancel=viewport.onlostpointercapture=up;
    viewport.oncontextmenu=e=>e.preventDefault();
    viewport.onwheel=e=>{
      if(!e.ctrlKey)return;
      e.preventDefault();
      const rect=viewport.getBoundingClientRect();
      const x=e.clientX-rect.x-rect.width/2, y=e.clientY-rect.y-rect.height/2;
      const old=zoom;zoom=clamp(zoom*Math.exp(-e.deltaY/450),1,6);
      dx=x+(dx-x)*zoom/old;dy=y+(dy-y)*zoom/old;transform();
    };

    function pop(title,afterClose) {
      stop();
      if (dialog)dialog.close();
      const modal=el("dialog","mb-modal"), header=el("div","mb-row"), body=el("div","mb-form");
      dialog=modal;
      const close=()=>modal.close();
      header.append(el("h3","",title),btn("关闭",close));
      modal.setAttribute("aria-label",title);
      modal.append(header,body); root.append(modal);
      modal.addEventListener("close",()=>{
        if(dialog===modal)dialog=null;
        modal.remove();afterClose?.();
      },{once:true});
      modal.showModal();
      return {body,close,modal};
    }
    function clearMenu(){
      const {body,close}=pop("清空画纸");
      const one=btn("只清空当前层",()=>{
        close();
        if(canEdit())edit(all,ctx=>{ctx.clearRect(...all);ink=ink.filter(item=>item.ctx!==ctx);},"clear");
      });
      one.disabled=current().locked || !current().visible;
      const whole=btn("清空所有图层",()=>{
        body.replaceChildren(el("p","","也会清空锁定图层、背景和线稿。确定清空吗？"),btn("保留这幅画",close),
          btn("确认清空",()=>{
            close();
            structural(()=>{layers=[blankLayer("画纸")]; active=0;ink=[];background="#ffffff";},layers.length*areaBytes);
          },"mb-danger"));
      },"mb-danger");
      body.append(el("p","","清空以后可以撤销。"),one,whole);
    }
    function layerMenu(){
      const {body,close}=pop("图层和背景");
      const repaint=()=>{
        const layer=current(), list=el("div","mb-stack"), row=el("div","mb-row"), title=el("input");
        const action=(fn,cost)=>{structural(fn,cost);repaint();};
        title.type="text";title.maxLength=24;title.value=layer.name;
        title.setAttribute("aria-label","图层名称");
        const rename=btn("改名",()=>{
          const text=title.value.trim();
          if(text && text!==layer.name)action(()=>layer.name=text);
        });
        title.onkeydown=e=>{if(e.key==="Enter")rename.click();};
        row.append(title,rename);
        const add=btn("＋ 新建图层",()=>action(()=>{
          layers.splice(active+1,0,blankLayer("图层 "+(layers.length+1)));active++;
        },areaBytes));
        add.disabled=layers.length>=MAX_LAYERS;
        for(let i=layers.length-1;i>=0;i--){
          const l=layers[i], entry=el("div","mb-row");
          const select=btn(l.name,()=>{active=i;refresh();repaint();},"mb-layer");
          select.setAttribute("aria-pressed",String(i===active));
          const mini=surface(48,36);mini.drawImage(l.ctx.canvas,0,0,48,36);
          select.prepend(mini.canvas);
          const toggle=btn(l.visible?"隐藏":"显示",()=>action(()=>l.visible=!l.visible));
          const lock=btn(l.locked?"解锁":"锁定",()=>action(()=>l.locked=!l.locked));
          toggle.setAttribute("aria-label",(l.visible?"隐藏":"显示")+l.name);
          lock.setAttribute("aria-label",(l.locked?"解锁":"锁定")+l.name);
          entry.append(select,toggle,lock);list.append(entry);
        }
        const opacity=slider("图层不透明度",Math.round(layer.opacity*100),0,100,"%",()=>{});
        const opacityInput=opacity.querySelector("input");
        opacityInput.onchange=()=>structural(()=>layer.opacity=Number(opacityInput.value)/100);
        const controls=el("div","mb-row");
        function swap(index){action(()=>{[layers[active],layers[index]]=[layers[index],layer];active=index;});}
        const up=btn("上移",()=>swap(active+1)), down=btn("下移",()=>swap(active-1));
        up.disabled=active===layers.length-1;down.disabled=active===0;
        const below=layers[active-1];
        const merge=btn("向下合并",()=>action(()=>{
          const combined=makeLayer(layer.name,layer.kind!=="paint"?layer.kind:below.kind);
          for (const l of [below,layer]){
            combined.ctx.globalAlpha=l.opacity;
            combined.ctx.drawImage(l.ctx.canvas,0,0);
          }
          combined.ctx.globalAlpha=1;
          ink=ink.map(item=>[layer.ctx,below.ctx].includes(item.ctx)?{points:item.points,ctx:combined.ctx}:item);
          layers.splice(--active,2,combined);
        },areaBytes*2));
        merge.disabled=!below||below.locked||layer.locked||!below.visible||!layer.visible;
        const remove=btn("删除本层",()=>{
          body.replaceChildren(el("p","","要删除「"+layer.name+"」吗？"),btn("取消",repaint),
            btn("确认删除",()=>action(()=>{
              layers.splice(active,1); active=Math.min(active,layers.length-1);
              ink=ink.filter(i=>i.ctx!==layer.ctx);
            },areaBytes),"mb-danger"));
        });
        remove.disabled=layers.length===1||layer.locked;
        controls.append(up,down,merge,remove);
        const bg=el("label","mb-row","画纸底色"), input=el("input");
        input.type="color";input.value=background;
        input.onchange=()=>{
          if(isColor(input.value))structural(()=>background=input.value);
          else {input.value=background;report("请用 # 和 6 位数字或字母 A 到 F 选颜色。");}
        };
        bg.append(input);
        body.replaceChildren(list,add,row,opacity,controls,bg,btn("回去画画",close,"mb-primary"));
      };
      repaint();
    }
    function choose(name) {
      stop(); tool=name;
      if(["pencil","crayon","ink","water","pen","marker"].includes(tool))pen=tool;
      refresh();
    }
    function brushMenu() {
      const {body,close}=pop("我的笔盒");
      const grid=el("div","mb-grid");
      for(const name of ["crayon","pencil","pen","ink","water","marker"]){
        const pick=btn(brushes[name][0],()=>{close();choose(name);});
        const demo=surface(96,48);
        demo.lineCap="round";demo.lineJoin="round";
        demo.lineWidth=Math.min(25,brushes[name][1]);
        demo.globalAlpha=brushes[name][2]/100;
        demo.strokeStyle=demo.fillStyle=brushStyle(name,color);
        if(name==="ink")demo.fill(new Path2D("M7 39Q20-9 52 20Q75 37 93 5Q86 55 43 29Q24 14 7 39"));
        else demo.stroke(new Path2D("M14 31Q28 9 48 24T82 15"));
        pick.setAttribute("aria-pressed",String(tool===name)); pick.prepend(demo.canvas);grid.append(pick);
      }
      body.append(grid,checkbox("笔尖压感",pressure,value=>pressure=value),
        checkbox("只用笔画，手指移动",penOnly,value=>penOnly=value),
        checkbox("把工具栏放在右边",root.classList.contains("mb-right"),value=>root.classList.toggle("mb-right",value)));
    }
    function shapeMenu() {
      const {body,close}=pop("画个形状"),grid=el("div","mb-grid");
      for(const item of ["直线","圆形","矩形","三角形","星形"]){
        const pick=btn(item,()=>{shape=item;choose("shape");close();});
        const demo=surface(76,58);demo.strokeStyle=color;demo.lineWidth=4;demo.lineJoin="round";
        outline(demo,item,15,6,46,46);demo.stroke();
        pick.prepend(demo.canvas);grid.append(pick);
      }
      body.append(checkbox("实心形状",solid,v=>solid=v),grid,el("p","","从一个角拖到另一个角，松手放下图形。"));
    }
    function stampMenu(){
      const {body,close}=pop("盖上图章"),grid=el("div","mb-grid");
      for(const item of ["猫咪","彩虹","爱心","花朵","云朵","叶子"]){
        const pick=btn(item,()=>{stamp=item;choose("stamp");close();});
        const demo=surface(80,72);
        demo.translate(40,36);demo.scale(.7,.7);motif(demo,item,color);
        pick.prepend(demo.canvas);grid.append(pick);
      }
      body.append(slider("旋转角度",angle,-180,180,"°",v=>angle=v),grid,el("p","","选好后调整大小，拖到想放的地方再松手。"));
    }
    function showColors(){
      const custom=el("input");
      custom.setAttribute("aria-label","自定义画笔颜色");custom.type="color";custom.value=color;
      const activate=c=>{
        color=c; if(["eraser","hand","drop"].includes(tool))choose(pen);
        else refresh();
      };
      custom.onchange=()=>{
        if(isColor(custom.value))activate(custom.value);
        else {custom.value=color;report("请用 # 和 6 位数字或字母 A 到 F 选颜色。");}
      };
      const swatches=[...palette,...recent.map((c,i)=>["最近颜色 "+(i+1),c])].map(([title,value])=>{
        const swatch=btn("",()=>activate(value),"mb-color");
        swatch.style.setProperty("--swatch",value);
        swatch.setAttribute("aria-pressed",String(value===color));
        swatch.title=title;swatch.setAttribute("aria-label",title);
        return swatch;
      });
      paletteRow.replaceChildren(custom,...swatches);
    }
    function refresh() {
      if(dead)return;
      updateHistoryButtons();
      layerButton.lastChild.textContent="图层 "+(active+1)+"/"+layers.length;
      const label={shape,stamp}[tool]||brushes[tool][0];
      for (const button of rail.children){
        const key=button.dataset.mbTool;
        button.setAttribute("aria-pressed",String(key==="pen"?tool===pen:key===tool));
        if(key==="pen")button.lastChild.textContent=brushes[pen][0];
      }
      const {size,alpha}=prefs[tool];
      const fields=[];
      if(size)fields.push(slider(tool==="stamp"?"大小":"粗细",size,tool==="stamp"?32:1,tool==="stamp"?550:120," px",n=>prefs[tool].size=n));
      if(alpha)fields.push(slider("不透明度",alpha,1,100,"%",n=>prefs[tool].alpha=n));
      if(tool==="bucket")fields.push(checkbox("参考线稿",reference,v=>reference=v));
      const descriptions={hand:"放大后拖动画纸",drop:"点一下想要的颜色",stamp:"拖动选位置，松手盖章",shape:"在画纸上拖一拖",bucket:"点一下封闭区域"};
      note.textContent=label+" · "+(descriptions[tool]||"双指缩放、移动画纸");
      viewport.classList.toggle("mb-hand",tool==="hand");
      settings.replaceChildren(...fields);
      showColors();
      if(mode==="family")prompt.firstChild.textContent="轮到「"+current().name+"」";
    }
    function switchFull(){
      if(document.fullscreenElement===root)document.exitFullscreen().catch(()=>{});
      else if(root.classList.contains("mb-focus")){root.classList.remove("mb-focus");syncFull();}
      else if(root.requestFullscreen)root.requestFullscreen().catch(()=>{if(!dead){root.classList.add("mb-focus");syncFull();}});
      else {root.classList.add("mb-focus");syncFull();}
    }
    function syncFull(){
      fullButton.lastChild.textContent=document.fullscreenElement===root||root.classList.contains("mb-focus")?"退出全屏":"全屏";
    }
    function keyboard(e) {
      if(dead || dialog || !root.isConnected || root.closest("[inert],[hidden]") ||
          document.querySelector("dialog[open]") || /input|select|textarea/i.test(e.target.tagName) || e.target.isContentEditable)return;
      if(e.key==="Escape" && root.classList.contains("mb-focus"))switchFull();
      if((e.ctrlKey||e.metaKey) && ["z","y"].includes(e.key.toLowerCase())){
        e.preventDefault();
        if(e.shiftKey||e.key.toLowerCase()==="y")history(redo,undo);
        else history(undo,redo);
      }
    }
    root.addEventListener("pointerdown",event=>{
      if(event.pointerType==="touch" && [...pointers.values()].some(p=>p.pointerType==="pen")){
        event.preventDefault();event.stopPropagation();
      }
    },true);
    window.addEventListener("keydown",keyboard);
    window.addEventListener("blur",stop);
    document.addEventListener("fullscreenchange",syncFull);
    const undoButton=btn("撤销",()=>history(undo,redo),"","undo"),redoButton=btn("重做",()=>history(redo,undo),"","redo");
    const fit=btn("100%",()=>{zoom=1;dx=dy=0;transform();});
    fit.title="适合纸张";fit.setAttribute("aria-label","适合纸张");
    const plus=btn("＋",()=>{zoom*=1.3;transform();}),minus=btn("−",()=>{zoom/=1.3;transform();});
    plus.setAttribute("aria-label","放大画纸");minus.setAttribute("aria-label","缩小画纸");
    const layerButton=btn("图层",layerMenu,"","layers"),fullButton=btn("全屏",switchFull,"","fullscreen");
    bar.append(undoButton,redoButton,layerButton,btn("清空",clearMenu),fullButton);
    for(const key of ["pen","eraser","bucket","drop","shape","stamp","hand"]){
      const action=key==="pen"?brushMenu:key==="shape"?shapeMenu:key==="stamp"?stampMenu:()=>choose(key);
      const toolButton=btn(brushes[key][0],action,"",key==="pen"?"crayon":key);
      if(key==="pen")toolButton.title="选择画笔";
      toolButton.dataset.mbTool=key;rail.append(toolButton);
    }
    note.setAttribute("role","status");
    const zoomRow=el("div","mb-row");zoomRow.append(minus,fit,plus);
    hint.append(note,zoomRow);
    viewport.append(canvas);workspace.append(rail,viewport);
    if(mode==="guide"){
      function guide(){
        const steps=["先画一个大椭圆。","给小猫添上耳朵和表情。","再画身体和两只翅膀。","自己添上喜欢的花纹吧！"];
        const prev=btn("上一步",()=>{step--;guide();}),next=btn("下一步",()=>{step++;guide();});
        prev.disabled=!step;next.disabled=step===3;
        prompt.replaceChildren(el("span","",(step+1)+"/4　"+steps[step]),prev,next);
        draw();
      }
      guide();
    }
    if(mode==="family")prompt.append(el("span"),btn("交给下一位",()=>{
      active=(active+1)%layers.length;refresh();
    }));
    if(mode==="complete") {
      const rotate=btn("旋转起笔",()=>{
        const index=layers.findIndex(l=>l.kind==="template");
        if(index<0)return;
        structural(()=>{
          const layer=layers[index],ctx=surface(width,height,true);
          ctx.translate(width/2,height/2);ctx.rotate(Math.PI/2);ctx.drawImage(layer.ctx.canvas,-width/2,-height/2);
          ctx.resetTransform();layers[index]={...layer,ctx,url:null};
        },areaBytes);
      });
      prompt.append(el("span","","半个圆还能变成什么？"),rotate);
    }
    if(mode==="story")prompt.append(el("span","","① 谁来了？　② 去哪里？　③ 遇见了谁？"));
    if(mode==="color")prompt.append(el("span","","试试给小猫上色吧，颜料会留在线稿下面。"));
    root.append(prompt,bar,workspace,paletteRow,settings,hint);
    container.replaceChildren(root);
    const observe=new ResizeObserver(()=>{
      if(dead)return;
      stop();
      const w=viewport.clientWidth,h=viewport.clientHeight;
      const ratio=Math.min(Math.max(1,w-16)/width,Math.max(1,h-16)/height);
      canvas.style.width=(ratio*width)+"px";canvas.style.height=(ratio*height)+"px";
      transform();
    });
    observe.observe(viewport);
    // A native modal escapes its ancestors' inert state. Close it and leave
    // focused drawing when the game-time controller pauses this editor.
    const pause=new MutationObserver(()=>{
      if(dead || !container.inert)return;
      stop();
      if(dialog?.open)dialog.close();
      if(document.fullscreenElement===root)document.exitFullscreen().catch(()=>{});
      root.classList.remove("mb-focus");syncFull();
    });
    pause.observe(container,{attributes:true,attributeFilter:["inert"]});
    refresh();draw();

    async function importFile(file) {
      if(dead || container.inert || !file)return false;
      if (layers.length>=MAX_LAYERS)throw Error("最多放 6 层，请先合并或删除一层。");
      if(!file.size || file.size>12*1024*1024)throw Error("请选择 12 MiB 以内的图片。");
      checkImage(await file.arrayBuffer());
      const url=URL.createObjectURL(file);
      let im;
      try {im=await loadImage(url);} finally {URL.revokeObjectURL(url);}
      // The time limit can pause the studio while the browser decodes a photo.
      if(dead || container.inert)return false;
      const scale=Math.min(1,2048/Math.max(im.naturalWidth,im.naturalHeight));
      const source=surface(Math.max(1,Math.round(im.naturalWidth*scale)),Math.max(1,Math.round(im.naturalHeight*scale)),true);
      const w=source.canvas.width,h=source.canvas.height;
      if(Math.min(w,h)<10)throw Error("图片太小了，请换一张更大的。");
      source.drawImage(im,0,0,w,h);im=null;
      const original=source.getImageData(0,0,w,h);
      const thumbScale=Math.min(1,700/Math.max(w,h));
      const crop=surface(Math.max(1,Math.round(w*thumbScale)),Math.max(1,Math.round(h*thumbScale)));
      const previewScale=Math.min(1,640/Math.max(width,height));
      const view=surface(Math.max(1,Math.round(width*previewScale)),Math.max(1,Math.round(height*previewScale)));
      let corners,drag=-1,turn=0,locked=true,flatten=false,light=0,contrast=0,magnify=1,offsetX=0,offsetY=0;
      let draft,applied=false,queued=0;
      return new Promise(resolve=>{
        const {body,modal,close}=pop("把画放到纸上",()=>{
          if(queued)cancelAnimationFrame(queued);
          resolve(applied);
        });
        modal.classList.add("mb-import");
        const message=el("p","mb-error");message.setAttribute("role","alert");
        const buttons=el("div","mb-row"),images=el("div","mb-pair");
        const before=el("div","mb-image","① 拖动四角，裁剪并矫正纸面");
        const after=el("div","mb-image","② 看看导入效果");
        crop.canvas.className="mb-crop";crop.canvas.setAttribute("aria-label","拖动裁剪框四角");
        view.canvas.setAttribute("aria-label","导入效果预览");
        before.append(crop.canvas);after.append(view.canvas);images.append(before,after);
        function reset(){
          corners=[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];paintCrop();
        }
        function paintCrop(){
          const sx=crop.canvas.width/w,sy=crop.canvas.height/h;
          crop.clearRect(0,0,crop.canvas.width,crop.canvas.height);
          crop.drawImage(source.canvas,0,0,crop.canvas.width,crop.canvas.height);
          crop.save();
          crop.beginPath();crop.rect(0,0,crop.canvas.width,crop.canvas.height);
          corners.forEach((pt,i)=>i?crop.lineTo(pt.x*sx,pt.y*sy):crop.moveTo(pt.x*sx,pt.y*sy));
          crop.closePath();crop.fillStyle="#11281b88";crop.fill("evenodd");
          crop.lineWidth=3;crop.strokeStyle="#ffcf70";crop.stroke();
          for(const p of corners){
            crop.beginPath();crop.arc(p.x*sx,p.y*sy,Math.max(5,Math.min(crop.canvas.width,crop.canvas.height)/28),0,2*Math.PI);
            crop.fillStyle="#1c6751";crop.fill();crop.strokeStyle="#fff";crop.stroke();
          }
          crop.restore();
        }
        function put(ctx,result) {
          const cw=ctx.canvas.width,ch=ctx.canvas.height;
          const factor=magnify*Math.min(cw/(turn%2?result.height:result.width),ch/(turn%2?result.width:result.height));
          const rw=result.width*factor,rh=result.height*factor;
          ctx.save();ctx.translate(cw*(.5+offsetX/100),ch*(.5+offsetY/100));
          ctx.rotate(turn*Math.PI/2);ctx.drawImage(result,-rw/2,-rh/2,rw,rh);ctx.restore();
        }
        function update(){
          view.fillStyle=background;view.fillRect(0,0,view.canvas.width,view.canvas.height);
          if(draft)put(view,draft);
        }
        function recrop(){
          if(queued)cancelAnimationFrame(queued);
          queued=requestAnimationFrame(()=>{
            queued=0;if(dead||!modal.open)return;
            try {draft=straighten(original,corners,680,light,contrast,flatten);message.textContent="";apply.disabled=false;}
            catch(err){message.textContent=err.message;draft=null;apply.disabled=true;}
            update();
          });
        }
        function pos(e){
          const rect=crop.canvas.getBoundingClientRect();
          return {x:clamp((e.clientX-rect.left)*w/rect.width,0,w),y:clamp((e.clientY-rect.top)*h/rect.height,0,h)};
        }
        crop.canvas.onpointerdown=e=>{
          const p=pos(e),dist=corners.map(q=>Math.hypot(p.x-q.x,p.y-q.y));
          drag=dist.indexOf(Math.min(...dist));crop.canvas.setPointerCapture(e.pointerId);
        };
        crop.canvas.onpointermove=e=>{
          if(drag<0)return;
          corners[drag]=pos(e);paintCrop();
        };
        crop.canvas.onpointerup=crop.canvas.onpointercancel=crop.canvas.onlostpointercapture=()=>{
          if(drag<0)return;
          drag=-1;recrop();
        };
        const apply=btn("放到画纸上",()=>{
          if(dead||!modal.open || layers.length>=MAX_LAYERS)return;
          if(container.inert){message.textContent="请在恢复画板后重新导入。";return;}
          try {
            const result=straighten(original,corners,2048,light,contrast,flatten);
            const layer=makeLayer(locked?"描摹底图":"导入的图片","import",locked);
            put(layer.ctx,result);
            structural(()=>{
              if(locked){
                layers.unshift(layer);active++;
                if((current().locked||!current().visible)&&layers.length<MAX_LAYERS){
                  layers.push(blankLayer("描摹层"));active=layers.length-1;
                }
              }else { layers.splice(active+1,0,layer);active++; }
            },areaBytes);
            applied=true;close();
          }catch(err){message.textContent=err.message;}
        },"mb-primary");
        buttons.append(btn("还原裁剪",()=>{reset();recrop();}),btn("旋转 90°",()=>{turn=(turn+1)%4;update();}),apply);
        const sliders=el("div","mb-pair");
        sliders.append(slider("大小",100,10,250,"%",v=>{magnify=v/100;update();}),
          slider("左右",0,-50,50,"%",v=>{offsetX=v;update();}),
          slider("上下",0,-50,50,"%",v=>{offsetY=v;update();}),
          slider("亮度",0,-75,75,"",v=>{light=v;recrop();}),
          slider("线条增强",0,0,120,"%",v=>{contrast=v;recrop();}),
          checkbox("减淡纸面阴影",false,v=>{flatten=v;recrop();}));
        body.append(el("p","","只留下画纸，裁掉姓名、脸和其他个人信息。"),images,message,sliders,
          checkbox("锁定为底图，另起一层描画",true,v=>locked=v),buttons);
        reset();recrop();
      });
    }
    async function snapshot() {
      if(dead)throw Error("画室已关闭。");
      const visible=new Set(layers.filter(l=>l.visible && l.opacity>0).map(l=>l.ctx));
      const evidence=ink.filter(i=>visible.has(i.ctx)&&!savedInk.has(i.points));
      const result={width,height,background,ink:evidence.map(({points})=>({points}))};
      const data=layers.map(l=>{
        const {name,kind,visible,opacity,locked}=l;
        const image=l.url || (l.url=pngUrl(l.ctx.canvas).catch(error=>{l.url=null;throw error;}));
        return Promise.resolve(image).then(image=>({name,kind,visible,opacity,locked,image}));
      });
      result.layers=await Promise.all(data);
      snapshots.set(result,evidence);
      return result;
    }
    function markSaved(data) {
      const saved=snapshots.get(data);
      if(saved)for(const item of saved)savedInk.add(item.points);
    }
    function png() {
      if(dead)return Promise.reject(Error("画室已关闭。"));
      const out=surface(width,height);
      composite(out,all,false);
      return blobOf(out.canvas);
    }
    function destroy() {
      if(dead)return;
      stop();dead=true;
      if(dialog)dialog.close();
      if(document.fullscreenElement===root)document.exitFullscreen().catch(()=>{});
      observe.disconnect();pause.disconnect();
      window.removeEventListener("keydown",keyboard);
      window.removeEventListener("blur",stop);
      document.removeEventListener("fullscreenchange",syncFull);
      for(const ctx of [screen,scratch,mask,...layers.map(l=>l.ctx)])ctx.canvas.width=0;
      undo.length=redo.length=layers.length=ink.length=0;
      root.remove();
    }
    return {snapshot,markSaved,png,importFile,destroy};
  }
  if(typeof window!=="undefined")window.MagicBoard=Object.freeze({mount});
  else if(typeof module!=="undefined")module.exports={checkImage,project,mayHavePixels};
})();
