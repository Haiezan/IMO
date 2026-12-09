"use strict";

function chineseMixedDictation({host, title, items, node, btn, screen, notice, back, save, review}) {
  const selected=new Set(items.slice(0,8).map(x=>x.text));
  let method="田字格手写",pack=[],index=0,ink=[],answers=[],photo="",request,round=0;
  function setup(){
    screen("字词默写");
    const panel=node("section");panel.className="card eng-stack";host.append(panel);
    panel.append(node("h2",title));
    const picks=node("fieldset"), words=node("div");words.className="zh-word-picks";
    picks.append(node("legend","默写内容 · 可多选"));
    const toggles=new Map();
    for(const [kind,label] of [["字","生字"],["词","词语"]]){
      if(!items.some(item=>item.kind===kind))continue;
      const wrap=node("label"),input=node("input");input.type="checkbox";input.checked=true;
      wrap.append(input," "+label);picks.append(wrap);toggles.set(kind,input);
      input.onchange=()=>{drawWords();};
    }
    const count=node("p"),chosen=()=>items.filter(x=>toggles.get(x.kind)?.checked&&selected.has(x.text));
    function drawWords(){
      words.replaceChildren();
      for(const item of items.filter(x=>toggles.get(x.kind)?.checked)){
        const label=node("label"),input=node("input");
        input.type="checkbox";input.checked=selected.has(item.text);
        input.onchange=()=>{if(input.checked)selected.add(item.text);else selected.delete(item.text);update();};
        label.append(input," "+item.text);words.append(label);
      }
      update();
    }
    const update=()=>{const n=chosen().length;count.textContent="已选 "+n+" 个字词，每轮最多 8 个。";start.disabled=n===0||n>8;};
    panel.append(picks,words,count);
    btn(panel,"清空选择",()=>{selected.clear();drawWords();},"refresh");
    const modes=node("fieldset");modes.append(node("legend","作答方式"));panel.append(modes);
    for(const name of ["田字格手写","纸笔拍照","键盘输入"]){
      const label=node("label"),input=node("input");input.type="radio";input.name="zh-write-mode";
      input.checked=name===method;input.onchange=()=>{method=name;};label.append(input," "+name);modes.append(label);
    }
    const start=btn(panel,"开始默写",()=>{
      pack=chosen();index=0;photo="";answers=pack.map(()=>"");
      ink=pack.map(x=>Array.from(x.text,()=>[]));
      request=Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      question();
    },"next");
    btn(host,"返回教材",back,"book");drawWords();
  }
  function read(){
    const ticket=++round;
    let left=3;
    function again(){
      if(ticket!==round||!host.isConnected||!host.querySelector("[data-dictating]"))return;
      chineseMedia.speak(pack[index].cue,0.85,err=>{
        if(ticket!==round)return;
        if(err)notice("所选音色暂时无法播放，可点重听或在网站音色设置中更换。");
        else if(--left)setTimeout(again,550);
      });
    }
    again();
  }
  function sheet(){
    const cell=100,width=Math.max(...ink.map(row=>row.length));
    const c=node("canvas");c.width=(width+1)*cell;c.height=ink.length*cell;
    const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle="#222";ctx.font="30px sans-serif";ctx.strokeStyle="#222";ctx.lineWidth=3;ctx.lineCap=ctx.lineJoin="round";
    ink.forEach((row,i)=>{
      ctx.fillText((i+1)+".",12,i*cell+60);
      row.forEach((lines,j)=>lines.forEach(points=>{
        ctx.beginPath();
        points.forEach(([x,y],n)=>{const px=(j+1)*cell+5+x*0.9,py=i*cell+5+y*0.9;
          if(n)ctx.lineTo(px,py);else{ctx.moveTo(px,py);ctx.lineTo(px+0.1,py+0.1);}
        });ctx.stroke();
      }));
    });
    return c.toDataURL("image/jpeg",0.9);
  }
  async function submit(media){
    round++;chineseMedia.stop();
    const data={method,targets:pack.map(x=>x.text),request};
    if(media)Object.assign(data,{media:media.split(",")[1],mime:"image/jpeg"});else data.answers=answers;
    review(await save(data));
  }
  function upload(){
    round++;screen("拍照交卷");
    host.append(node("p","把本轮 "+pack.length+" 题按题号写在一页纸上，再拍下整页答案。"));
    const pick=node("div");pick.innerHTML='<button type="button" class="outline" data-camera>拍照</button> <button type="button" class="outline" data-gallery>从相册选择</button>';
    chineseActions.set(pick.querySelector("[data-camera]"),"拍照",{symbol:"camera"});
    chineseActions.set(pick.querySelector("[data-gallery]"),"从相册选择",{symbol:"photo"});
    host.append(pick);
    const img=node("img");img.className="zh-answer-photo";img.alt="本轮默写答卷";img.hidden=!photo;
    if(photo)img.src=photo;host.append(img);
    const send=btn(host,"上传并请 AI 批改",()=>submit(photo),"check");send.disabled=!photo;
    let ticket=0;
    bindPhotoPickers(pick,async files=>{
      const version=++ticket;send.disabled=true;
      try{
        if(!files[0]||files[0].size>24*1024*1024)throw Error("请选择 24 MB 以内的一张答卷照片。");
        const data=await chineseMedia.photo(files[0]);
        if(!pick.isConnected||version!==ticket)return;
        photo=data;img.src=photo;img.hidden=false;
      }catch(e){if(version===ticket)notice(e.message);}
      finally{if(version===ticket)send.disabled=!photo;}
    });
    btn(host,"回去重听",question,"previous");
  }
  function question(){
    round++;screen("字词默写");
    const area=node("section");area.className="card zh-studio";area.dataset.dictating="";
    area.append(node("h2","第 "+(index+1)+" / "+pack.length+" 题"),node("p",method+" · 每题读三遍"));
    host.append(area);
    btn(area,"重听",read,"speaker");
    if(method==="田字格手写"){
      const grids=node("div");grids.className="zh-dict-grids";area.append(grids);
      ink[index].forEach((lines,j)=>{
        const box=node("div");box.append(node("strong","第 "+(j+1)+" 格"));grids.append(box);
        const pad=chineseInk(box,[],lines);pad.mode.value="默写";pad.mode.hidden=true;pad.mode.onchange();
        ink[index][j]=pad.lines;
      });
    }else if(method==="纸笔拍照"){
      area.append(node("p","请在本子上写下题号 "+(index+1)+" 和听到的字词。"));
    }else{
      const label=node("label","写下听到的字词 "),field=node("input");field.maxLength=32;field.autocomplete="off";
      field.value=answers[index];field.oninput=()=>{answers[index]=field.value;};label.append(field);area.append(label);
    }
    const nav=node("div");nav.className="zh-tools";area.append(nav);
    if(index)btn(nav,"上一个",()=>{index--;question();},"previous");
    const last=index===pack.length-1;
    btn(nav,last?(method==="纸笔拍照"?"拍照交卷":"核对并保存"):"下一个",async()=>{
      if(method==="田字格手写"&&ink[index].some(lines=>!lines.length))throw Error("请在每个田字格写一个字。");
      if(method==="键盘输入"&&!answers[index].trim())throw Error("请先写下答案。");
      if(!last){index++;question();return;}
      if(method==="纸笔拍照")upload();else await submit(method==="田字格手写"?sheet():null);
    },last?"check":"next");
    btn(nav,"重新选题",()=>{if(confirm("结束本轮并重新选题？")){round++;setup();}},"book");
    read();
  }
  setup();
}
