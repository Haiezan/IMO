/* Solid, coloured keepsake from an original drawing. All coordinates are local. */
"use strict";
(() => {
  const vertex = `
    attribute vec3 position,normal,color;
    uniform vec2 yaw,pitch,aspect,offset;
    varying vec3 N,C;
    vec3 turn(vec3 p) {
      vec2 xz=mat2(yaw.x,-yaw.y,yaw.y,yaw.x)*p.xz;
      vec2 yz=mat2(pitch.x,pitch.y,-pitch.y,pitch.x)*vec2(p.y,xz.y);
      return vec3(xz.x,yz);
    }
    void main(){
      vec3 p=turn(position);
      gl_Position=vec4(p.xy*aspect+offset,-p.z*.45,1.);
      N=turn(normal); C=color;
    }`;
  const fragment = `
    precision mediump float;
    varying vec3 N,C;
    uniform vec3 light;
    uniform float wire;
    void main(){
      vec3 n=normalize(N);
      float d=max(dot(n,light),0.);
      float spec=pow(max(dot(n,normalize(light+vec3(0.,0.,1.))),0.),32.);
      vec3 base=C*(.47+.65*d)+vec3(.12*spec);
      vec3 rgb=pow(clamp(base,0.,1.),vec3(1./2.2));
      gl_FragColor=vec4(mix(rgb,vec3(.23,.78,.68),wire),1.);
    }`;
  function renderer(canvas,m) {
    const gl=canvas.getContext("webgl",{alpha:true,antialias:true,powerPreference:"low-power"});
    if(!gl)return null;
    const program=gl.createProgram(),buffers=[];
    for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
      const shader=gl.createShader(type);
      gl.shaderSource(shader,src);gl.compileShader(shader);
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      gl.deleteProgram(program);return null;
    }
    gl.useProgram(program);
    const upload=(type,data)=>{
      const buffer=gl.createBuffer();buffers.push(buffer);
      gl.bindBuffer(type,buffer);gl.bufferData(type,data,gl.STATIC_DRAW);
      return buffer;
    };
    for(const attr of ["position","normal","color"]){
      upload(gl.ARRAY_BUFFER,m[attr+"s"]);
      const slot=gl.getAttribLocation(program,attr);
      gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,3,gl.FLOAT,false,0,0);
    }
    const idx=m.indices,tri=upload(gl.ELEMENT_ARRAY_BUFFER,idx);
    let edges=null;
    const loc=name=>gl.getUniformLocation(program,name);
    const yaw=loc("yaw"),pitch=loc("pitch"),aspect=loc("aspect"),offset=loc("offset"),light=loc("light"),wire=loc("wire");
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
    return {
      paint(s) {
        const w=canvas.width,h=canvas.height,k=Math.min(w,h)*s.zoom;
        gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform2f(yaw,Math.cos(s.yaw),Math.sin(s.yaw));
        gl.uniform2f(pitch,Math.cos(s.pitch),Math.sin(s.pitch));
        gl.uniform2f(aspect,k/w,k/h);gl.uniform2f(offset,s.x,s.y);
        gl.uniform3f(light,s.side ? .83:-.44,.32,s.side ? .45:.84);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,tri);gl.uniform1f(wire,0);
        gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0);
        if(s.wire){
          if(!edges){
            const lines=new Uint16Array(idx.length*2);
            for(let i=0;i<idx.length;i++){
              lines[i*2]=idx[i];lines[i*2+1]=idx[i%3===2?i-2:i+1];
            }
            edges=upload(gl.ELEMENT_ARRAY_BUFFER,lines);
          }
          gl.uniform1f(wire,.82);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,edges);
          gl.drawElements(gl.LINES,idx.length*2,gl.UNSIGNED_SHORT,0);
        }
      },
      destroy(){
        for(const b of buffers)gl.deleteBuffer(b);
        gl.deleteProgram(program);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }

  window.mountMagicRelief=(container,image,version)=>{
    const size=128,src=document.createElement("canvas");
    src.width=src.height=size;
    const pen=src.getContext("2d");
    pen.fillStyle="#fff";pen.fillRect(0,0,size,size);
    const scale=(size-15)/Math.max(image.naturalWidth,image.naturalHeight);
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
    pen.imageSmoothingQuality="high";
    pen.drawImage(image,(size-w)/2,(size-h)/2,w,h);
    const mesh=MagicRelief.build(pen.getImageData(0,0,size,size).data,size);
    src.width=src.height=0;
    const button=(id,label,toggle=false)=>'<button type="button" class="mp-btn" data-relief="'+id+'"'+
      (toggle?' aria-pressed="false"':'')+'>'+label+'</button>';
    container.innerHTML='<section class="mr-art"><div class="mr-view">'+
      '<canvas aria-label="立体浮雕，拖动旋转，双指缩放和平移" tabindex="0"></canvas>'+
      '<div class="mr-corner">'+button("full","全屏")+'</div></div>'+
      '<div class="mr-controls mp-panel"><small>原画第 '+version+' 版 · '+(mesh.indices.length/3).toLocaleString()+' 个三角面</small>'+
      '<h2>我的立体浮雕</h2><p>画里的线条和颜色变成了有厚度的纪念章。转到侧面，看看哪些地方凸起来了。</p>'+
      '<div class="mr-tools"><div class="mp-row">'+button("front","正面")+button("side","侧面")+button("back","背面")+button("reset","复位")+'</div>'+
      '<div class="mp-row">'+button("spin","自动旋转",true)+button("wire","线框",true)+button("lighting","侧光",true)+button("bg","换背景")+'</div>'+
      '<div class="mp-row">'+button("out","缩小")+button("in","放大")+button("pan","移动",true)+'</div>'+
      '<small>拖动旋转，双指缩放或移动。也可以用方向键。</small></div>'+
      '<p class="mr-status" role="status"></p><div class="mp-row">'+button("glb","下载彩色 GLB")+button("stl","下载单色 STL")+'</div>'+
      '<small>本机按原画生成浮雕网格，不消耗能量。背面是章底，未用 AI 推测角色背面。</small></div></section>';
    const shell=container.firstElementChild,canvas=shell.querySelector("canvas"),note=shell.querySelector(".mr-status");
    const get=id=>shell.querySelector('[data-relief="'+id+'"]');
    const events=new AbortController(),links=new Set(),fingers=new Map();
    const listen=(el,type,fn,extra={})=>el.addEventListener(type,fn,{...extra,signal:events.signal});
    const initial={yaw:-.35,pitch:.23,zoom:.79,x:0,y:0};
    const s={...initial,wire:false,pan:false,spin:false,side:false};
    let gpu=renderer(canvas,mesh),frame,last=0,destroyed=false;
    function available(){
      shell.classList.toggle("mr-no-webgl",!gpu);
      note.textContent=gpu?"":"这台设备暂时无法预览三维画面，仍可下载模型。";
    }
    function draw(now){
      frame=null;
      if(!gpu||destroyed||document.hidden||container.inert){last=0;return;}
      if(s.spin){
        if(last)s.yaw+=Math.min(64,now-last)*.00078;
        last=now;invalidate();
      }
      gpu.paint(s);
    }
    function invalidate(){if(!frame&&!destroyed)frame=requestAnimationFrame(draw);}
    function resize(){
      const ratio=Math.min(devicePixelRatio||1,navigator.deviceMemory<=4?1:1.6,1280/Math.max(1,canvas.clientWidth,canvas.clientHeight));
      canvas.width=Math.max(1,Math.round(canvas.clientWidth*ratio));
      canvas.height=Math.max(1,Math.round(canvas.clientHeight*ratio));invalidate();
    }
    const sizeObserver=new ResizeObserver(resize),pauseObserver=new MutationObserver(()=>{
      if(container.inert){full(false);fingers.clear();}
      invalidate();
    });
    sizeObserver.observe(canvas);pauseObserver.observe(container,{attributes:true,attributeFilter:["inert"]});
    listen(document,"visibilitychange",invalidate);
    listen(canvas,"webglcontextlost",e=>{e.preventDefault();gpu=null;available();});
    listen(canvas,"webglcontextrestored",()=>{gpu=renderer(canvas,mesh);available();invalidate();});
    function toggle(key,value,id=key){
      s[key]=value;get(id).setAttribute("aria-pressed",String(value));invalidate();
    }
    function move(dx,dy,pan){
      toggle("spin",false);
      if(pan){
        s.x=Math.max(-1,Math.min(1,s.x+2*dx/canvas.clientWidth));
        s.y=Math.max(-1,Math.min(1,s.y-2*dy/canvas.clientHeight));
      }else{
        s.yaw+=dx*.012;s.pitch+=dy*.012;
      }
    }
    function zoom(f){s.zoom=Math.max(.23,Math.min(3,s.zoom*f));invalidate();}
    function full(value){
      shell.classList.toggle("mr-full",value);get("full").textContent=value?"退出全屏":"全屏";
    }
    listen(document,"keydown",e=>{if(e.key==="Escape")full(false);});
    listen(canvas,"keydown",e=>{
      if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();move(e.key==="ArrowLeft"?-15:e.key==="ArrowRight"?15:0,
        e.key==="ArrowUp"?-15:e.key==="ArrowDown"?15:0,s.pan);
    });
    listen(canvas,"wheel",e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.001));},{passive:false});
    listen(canvas,"pointerdown",e=>{
      if(fingers.size>=2)return;
      canvas.setPointerCapture(e.pointerId);fingers.set(e.pointerId,[e.clientX,e.clientY]);
    });
    listen(canvas,"pointermove",e=>{
      const prev=fingers.get(e.pointerId);if(!prev)return;
      const x=e.clientX,y=e.clientY,dx=x-prev[0],dy=y-prev[1];
      if(fingers.size===2){
        const [u,v]=[...fingers.values()].find(p=>p!==prev);
        const old=Math.hypot(u-prev[0],v-prev[1]);
        if(old>4)zoom(Math.hypot(u-x,v-y)/old);
        move(dx/2,dy/2,true);
      }else move(dx,dy,s.pan||e.shiftKey);
      fingers.set(e.pointerId,[x,y]);
    });
    for(const type of ["pointercancel","lostpointercapture","pointerup"])listen(canvas,type,e=>fingers.delete(e.pointerId));
    listen(shell,"click",e=>{
      const id=e.target.closest("[data-relief]")?.dataset.relief;if(!id)return;
      if(["glb","stl"].includes(id)){
        const a=document.createElement("a"),url=URL.createObjectURL(MagicRelief.encode(mesh,id));
        links.add(url);a.href=url;a.download="我的浮雕-原画第"+version+"版."+id;
        shell.append(a);a.click();a.remove();
        setTimeout(()=>{URL.revokeObjectURL(url);links.delete(url);},30000);
      }else if(id==="full")full(!shell.classList.contains("mr-full"));
      else if(id==="spin"){last=0;toggle("spin",!s.spin);}
      else if(id==="lighting")toggle("side",!s.side,id);
      else if(id==="pan"||id==="wire")toggle(id,!s[id]);
      else if(id==="in"||id==="out")zoom(id==="in"?1.22:1/1.22);
      else if(id==="bg")shell.classList.toggle("mr-day");
      else{
        toggle("spin",false);Object.assign(s,initial);
        if(id!=="reset"){s.pitch=0;s.yaw=id==="side"?Math.PI/2:id==="back"?Math.PI:0;}
      }
    });
    available();resize();
    return ()=>{
      destroyed=true;events.abort();cancelAnimationFrame(frame);sizeObserver.disconnect();pauseObserver.disconnect();
      gpu?.destroy();gpu=null;canvas.width=canvas.height=0;
      for(const url of links)URL.revokeObjectURL(url);
      shell.remove();
    };
  };
})();
