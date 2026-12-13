import {button,esc,select,check,icon,maps,roles} from "./ui.js";
import {mountTouch} from "./touch.js?v=20261213-live1";
import {printable} from "./typing.js";
import {cast,known} from "./cast.js";

const modes={solo:"中文打字",race:"多人竞速",duel:"双人警匪对战"};
const btn=(key,label,primary=false)=>button("net:"+key,label,primary?"sc-primary":"");
const actions=(...buttons)=>`<div class="sc-actions">${buttons.join("")}</div>`;
const back=btn("back","返回菜单"),history=btn("history","练习记录");
const accuracy=(ok,errors)=>ok+errors?Math.round(100*ok/(ok+errors))+"%":"—";
const rate=(count,seconds)=>seconds>=1?Math.round(count*60/seconds)+" 字符/分":"—";
const list=(items,key,label)=>Object.fromEntries(items.map(row=>[row[key],label(row)]));
const normalize=key=>"，。！？：；（）"[",.!?:;()".indexOf(key)]||key;

export function liveChase({dialog,ui,overlay,host,p,deck,show,hide,live,change,goMenu,audio,loadWorld,draw}){
  const api=(cmd,args={})=>host.request({op:"chaseMatch",cmd,inputMode:p.inputMode,...args});
  let epoch=0,room,line,screen,frame,timer,actors,last,stamp,guide,books,lessons;
  let sending=false,request="",pending=[],batch,wrong=false,retries=0;
  const me=()=>room.players[room.me];
  const solo=()=>room.mode==="solo";
  const chinese=()=>room.course==="zh";
  const valid=id=>id===epoch&&live();
  const get=sel=>ui.querySelector(sel);
  const field=name=>overlay.querySelector(`[name="${name}"]`);
  function dispose(){
    epoch++;clearTimeout(timer);cancelAnimationFrame(frame);
    visualViewport?.removeEventListener("resize",resize);
    dialog.style.removeProperty("--sc-view");
    room=line=actors=guide=batch=null;request=screen="";sending=wrong=false;pending=[];retries=0;
    deck.disconnect();
  }
  function panel(title,body){
    show("online",title,body,false);
  }
  function lobby(){
    panel("好友联机",`<div class="sc-fields sc-online-options">
      ${btn("race",icon("race")+"多人竞速 · 2–4 人",true)}
      ${btn("duel",icon("police")+"双人警匪对战",true)}</div>
      <p>用不同的学生账号进入游戏。房主把六位房间码告诉同伴，等大家到齐后再准备。</p>
      <div class="sc-actions"><input class="sc-code" name="code" aria-label="六位房间码" inputmode="numeric" maxlength="6" placeholder="六位房间码" autocomplete="off">
      ${btn("join","加入房间",true)}</div>`+actions(back,btn("resume","恢复上局"),history));
  }
  async function setup(mode){
    const single=mode==="solo";
    panel(modes[mode],`<p>${single?"从小学语文教材中选择课文。用系统中文输入法选字，确认后才计入成绩。":
      mode==="duel"?"小偷领先 12 米，警察追上即获胜。小偷跑到终点或坚持到倒计时结束就能逃脱。":"比比谁先冲线！时间到按距离排名。所有人使用相同的循环练习内容。"}</p>
      <div class="sc-fields">
      ${single?"":select("course","练习内容",{keys:"基准键位",words:"英语单词",zh:"语文课文"},"keys")}
      ${select("map","赛道",maps,p.map)}
      ${single?"":select("distance","终点",{50:"50 米",100:"100 米",200:"200 米",400:"400 米"},100)}
      ${mode==="duel"?select("role","房主角色",roles,p.role):""}</div>
      <section class="sc-book-choice"></section>`+
      actions(single?back:btn("lobby","返回联机"),single?history:"",single?btn("resume","恢复上局"):"",btn("create",single?"开始练习":"创建房间",true)));
    const form=overlay.firstChild,box=form.querySelector("section"),start=form.querySelector('[data-sc="net:create"]');
    form.dataset.mode=mode;
    let generation=0;
    function parts(){
      const row=lessons.find(l=>l.key===field("lesson").value);
      const labels=["整篇",...Array.from({length:row.parts},(_,i)=>`第 ${i+1} 段`)];
      box.querySelector(".sc-part").innerHTML=select("part","范围",labels,0);
    }
    async function update(name){
      const version=++generation;
      const current=()=>form.isConnected&&version===generation;
      start.disabled=true;
      form.querySelector(".sc-fault").textContent="";
      if(!single&&field("course").value!=="zh"){box.replaceChildren();start.disabled=false;return;}
      try{
        if(name==="course"){
          box.innerHTML="<p>正在读取教材…</p>";
          const result=await api("books");
          if(!current())return;
          books=result.books;
          if(!books.length){box.innerHTML="<p>暂无可用课文，请家长先在语文模块发布教材并开放学习范围。</p>";return;}
          box.innerHTML=`<div class="sc-fields">${select("book","小学语文教材",list(books,"id",b=>b.grade+" 年级 · "+b.term+" · "+b.title),books[0].id)}
            ${check("punct","同时练习标点等原文字符",false)}</div><div class="sc-lessons"></div>`;
        }
        if(name!=="lesson"){
          const area=box.querySelector(".sc-lessons");
          area.innerHTML="<p>正在读取课文…</p>";
          const book=field("book").value;
          const result=await api("lessons",{book,revision:books.find(b=>b.id===book).revision});
          if(!current())return;
          lessons=result.lessons;
          if(!lessons.length){area.innerHTML="<p>这册书暂时没有可练习的课文。</p>";return;}
          area.innerHTML=`<div class="sc-fields">${select("lesson","单元与课文",list(lessons,"key",l=>l.unit+" · "+l.title),lessons[0].key)}<div class="sc-part"></div></div>`;
        }
        parts();start.disabled=false;
      }catch(e){if(current())form.querySelector(".sc-fault").textContent=e.message;}
    }
    form.onchange=e=>{if(["course","book","lesson"].includes(e.target.name))update(e.target.name);};
    if(single)await update("course");
  }
  function options(){
    const form=overlay.firstChild,mode=form.dataset.mode;
    const d={mode,map:field("map").value,role:field("role")?.value,distance:Number(field("distance")?.value||100),course:field("course")?.value||"zh"};
    if(d.course==="zh"){
      d.book=field("book").value;d.revision=books.find(b=>b.id===d.book).revision;
      d.lesson=field("lesson").value;d.part=+field("part").value;d.punct=field("punct").checked;
    }
    return d;
  }
  function roster(wait=false){
    return room.players.map((q,i)=>`<div class="sc-seat ${room.me===i?"sc-self":""}">
      <b>${i+1} · ${esc(q.name)}${room.me===i?"（我）":""}</b>
      <span>${known(q.skin)?cast[q.skin].name+" · ":""}${room.mode==="duel"?roles[q.role]:q.input==="touch"?"触屏":"键盘"}</span>
      <strong>${wait?q.ready?"✓ 已准备":"待准备":q.pos.toFixed(1)+" m"}</strong></div>`).join("");
  }
  function waiting(){
    const paused=room.phase==="paused",state=room.phase+JSON.stringify(room.players.map(q=>[q.name,q.ready]));
    if(state===screen)return;
    screen=state;audio.pause();cancelAnimationFrame(frame);
    pending=[];batch=null;wrong=false;
    panel(paused?"已暂停 · "+modes[room.mode]:modes[room.mode],
      (paused?"<p>请在一分钟内准备好，所有人准备后继续。</p>":
      `<div class="sc-invite">房间码 <strong>${room.code}</strong></div>`)+
      `<p>${esc(room.title)} · ${maps[room.map]}${solo()?"":` · ${room.distance} 米 · ${room.limit} 秒`}</p>
       ${roster(true)}<p>${paused?"":room.me===0?"请等同伴到齐再准备。":"大家准备好后自动开跑。"}${chinese()?"用系统输入法输入汉字"+(room.punct?"和标点":"，忽略标点")+"。":""}</p>`+
       actions(btn("leave","退出本局"),btn("ready",me().ready?"取消准备":paused?"准备继续":"准备",true)));
  }
  function result(){
    cancelAnimationFrame(frame);audio.pause();get(".sc-ime")?.blur();
    const q=me(),win=room.me===room.winner;
    const rank=1+room.players.filter(x=>x.pos>q.pos).length;
    panel((win?"你赢了 · ":"")+room.reason,
      `<p>${esc(room.title)} · ${room.elapsed.toFixed(1)} 秒 · ${rate(q.ok,room.elapsed)}</p>
       ${solo()?"":roster()}<p>正确 ${q.ok}　错误 ${q.errors}　准确率 ${accuracy(q.ok,q.errors)}　最高连击 ${q.best}
       ${room.mode==="race"?"　排名 "+rank:""}</p>`+
       actions(back,history,btn(solo()?"solo":"lobby",solo()?"再选课文":"返回联机",true)));
  }
  function resize(){
    dialog.style.setProperty("--sc-view",(visualViewport?.height||innerHeight)+"px");
  }
  function mount(){
    hide();screen="running";deck.disconnect();
    const touch=p.inputMode==="touch"&&!chinese();
    ui.innerHTML=`<div class="sc-head sc-online-head"><b></b><span></span>${btn("pause",icon("pause")+"暂停")}</div>
      <div class="sc-field"><div class="sc-standing"></div></div>
      <div class="sc-console" style="--letters:${p.size}px">
        <div class="sc-live-tip"></div><div class="sc-prompt"><div></div></div>
        ${chinese()?'<input class="sc-ime" aria-label="中文输入" placeholder="点这里，用中文输入法选字" autocomplete="off" autocorrect="off" spellcheck="false">':""}
        ${solo()?btn("finish","结束练习"):""}${touch?'<div class="sc-pad"></div>':""}</div>`;
    const input=get(".sc-ime");
    if(input){
      let composing=false;
      const commit=()=>{
        if(!input.isConnected||composing||!input.value)return;
        const text=input.value;input.value="";
        if(text.length>128)return;
        const keys=[...text].filter(c=>room.punct?!/\s/.test(c):/[\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]/u.test(c)).map(normalize);
        enter(keys);
      };
      input.onpaste=input.ondrop=e=>e.preventDefault();
      input.onbeforeinput=e=>{if(/Paste|Drop/.test(e.inputType))e.preventDefault();};
      input.addEventListener("compositionstart",()=>{composing=true;});
      input.addEventListener("compositionend",()=>{composing=false;setTimeout(commit,0);});
      input.oninput=e=>{if(!e.isComposing)commit();};
      input.focus({preventScroll:true});
    }
    if(touch)guide=mountTouch(get(".sc-pad"),key=>enter([key]),prompt);
    deck.observe(get(".sc-console"));
    visualViewport?.addEventListener("resize",resize);resize();
    actors=room.players.map((q,i)=>({role:q.role,skin:q.skin,pos:q.pos,speed:q.speed,lane:i===room.me?0:[-1,1,-2][i<room.me?i:i-1]}));
    last=performance.now();animate(last);
  }
  function animate(now){
    if(!room||screen!=="running"||document.hidden||!live())return;
    const dt=Math.max(0,Math.min(.12,(now-last)/1000));last=now;
    actors.forEach((a,i)=>{
      const q=room.players[i],blend=1-Math.exp(-11*dt);
      a.pos+=(q.pos+q.speed*Math.min(.28,(now-stamp)/1000)-a.pos)*blend;
      a.speed+=(q.speed-a.speed)*blend;a.sprint=a.speed>8;
      a.action=a.sprint?"sprint":a.speed>.4?"run":"idle";
    });
    draw({player:actors[room.me],opponents:actors.filter((_,i)=>i!==room.me),skin:p.skin,
      camera:p.camera,solo:solo(),distance:room.distance,elapsed:room.elapsed},dt);
    frame=requestAnimationFrame(animate);
  }
  function predicted(){
    let pos=me().ok;
    for(const key of pending)if(line[pos%line.length]===key)pos++;
    return pos;
  }
  function prompt(){
    const pos=predicted(),q=me(),n=line.length;
    const chars=(start,end)=>Array.from({length:Math.max(0,end-start)},(_,i)=>line[(start+i)%n]).join("").replaceAll(" ","␣");
    const finished=solo()&&pos>=n,current=finished?"":line[pos%n];
    get(".sc-prompt div").innerHTML=`<span>${esc(chars(Math.max(0,pos-4),pos))}</span><mark class="${wrong?"sc-error":""}">${esc(current===" "?"␣":current)}</mark>${finished?"":esc(chars(pos+1,solo()?Math.min(n,pos+27):pos+27))}`;
    guide?.(current);
    get(".sc-live-tip").textContent=retries?"连接恢复中…":room.countdown>0?"准备 · "+Math.ceil(room.countdown):
      wrong?"✗ 再试一次":finished?"正在结算…":`${solo()?pos+" / "+n+" 字":q.combo+" 连击"} · ${accuracy(q.ok,q.errors)} · ${chinese()?room.punct?"含标点":"只输入汉字":current===" "?"按空格":"继续输入"}`;
  }
  function render(){
    if(room.phase==="done")return result();
    if(["wait","paused"].includes(room.phase))return waiting();
    if(screen!=="running")mount();
    const q=me(),rival=room.players[1-room.me];
    get(".sc-online-head b").textContent=solo()?room.title:room.mode==="duel"?roles[q.role]+" · 相距 "+Math.abs(q.pos-rival.pos).toFixed(1)+" m":
      "第 "+(1+room.players.filter(x=>x.pos>q.pos).length)+" 名 / "+room.players.length;
    get(".sc-online-head span").textContent=solo()?rate(q.ok,room.elapsed):room.distance+" m · "+Math.ceil(room.limit-room.elapsed)+" 秒";
    get(".sc-standing").innerHTML=solo()?"":roster();
    prompt();
  }
  function enabled(){return room&&screen==="running"&&room.countdown<=0&&!request&&!document.hidden;}
  function enter(keys){
    if(!enabled()||!keys.length||pending.length+keys.length>128)return;
    let pos=predicted();
    for(const key of keys){
      if(solo()&&pos>=line.length)break;
      wrong=line[pos%line.length]!==key;
      if(!wrong)pos++;
      pending.push(key);
    }
    audio.play(wrong?"miss":"hit");prompt();
    if(room.phase==="ready")poll();
  }
  // Send at most one batch at a time. Lost replies retry the identical sequence.
  async function poll(){
    if(sending||!room||room.phase==="done")return;
    clearTimeout(timer);
    const id=epoch,flush=pending.length&&["pause","finish"].includes(request);
    const cmd=flush?"poll":request||"poll";
    if(!flush)request="";
    sending=true;
    if(cmd==="poll"&&pending.length&&!batch)batch={keys:pending.slice(0,64).join(""),seq:room.seq+1};
    try{
      const next=await api(cmd,{id:room.id,ready:!me().ready,...(cmd==="poll"?batch:null)});
      if(!valid(id))return;
      if(cmd==="leave")return goMenu();
      if(batch&&next.seq>=batch.seq){pending.splice(0,[...batch.keys].length);batch=null;}
      room={...room,...next};stamp=performance.now();retries=0;
      render();
    }catch(e){
      if(!valid(id))return;
      if(cmd==="poll"&&++retries<3){if(screen==="running")prompt();}
      else{
        cancelAnimationFrame(frame);screen="error";audio.pause();
        panel("本局已中断",`<p>${esc(e.message)}</p>`+actions(back,btn("leave","退出本局"),btn("resume","恢复上局",true)));
        return;
      }
    }finally{if(valid(id))sending=false;}
    if(valid(id)&&room.phase!=="done")timer=setTimeout(poll,request?0:room.phase==="play"?210:760);
  }
  function queue(cmd){
    if(!room||room.phase==="done")return;
    request=cmd;poll();
  }
  async function command(cmd){
    if(cmd==="back")return goMenu();
    if(["pause","finish","ready","leave"].includes(cmd)){audio.unlock();return queue(cmd);}
    dispose();change("online");const id=epoch;
    if(cmd==="lobby")return lobby();
    if(modes[cmd])return setup(cmd);
    if(cmd==="history"){
      panel("练习记录","<p>正在读取成绩…</p>"+back);
      const {history:rows}=await api(cmd);
      if(valid(id))panel("联机与中文练习 · 最近 50 局",actions(back,btn("lobby","好友联机"),btn("solo","中文打字"))+
        (rows.map(q=>`<div class="sc-log"><b>${esc(q.title)} · ${modes[q.mode]} ${q.mode==="duel"?roles[q.role]:""}</b>
         <p>${esc(q.day)} · ${q.won?"✓ ":""}${esc(q.reason)} ${q.mode==="race"?"第 "+q.rank+" 名":""} · ${rate(q.correct,q.seconds)} · 正确 ${q.correct} / 错误 ${q.errors} · ${accuracy(q.correct,q.errors)}</p></div>`).join("")||"<p>完成一局后会在这里看到你的成绩。</p>"));
      return;
    }
    const args=cmd==="create"?options():cmd==="join"?{code:field("code").value.trim()}:{};
    audio.unlock();
    panel("准备赛道","<p>正在连接家庭站…</p>");
    try{
      const data=await api(cmd,{...args,skin:p.skin});
      if(!valid(id))return;
      room=data;line=[...room.text];
      loadWorld({...p,map:data.map,weather:"clear",seed:parseInt(data.id.slice(0,6),16)});
      stamp=performance.now();render();timer=setTimeout(poll,500);
    }catch(e){
      if(valid(id))panel("未能进入赛道",`<p>${esc(e.message)}</p>`+actions(back,btn("lobby","好友联机"),btn("solo","中文打字"),btn("resume","恢复上局")));
    }
  }
  function keydown(e){
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==="Escape"){
      e.preventDefault();
      if(enabled())queue(room.phase==="ready"?"leave":"pause");
      else if(!room||room.phase==="done")goMenu();
    }else if(room&&screen==="running"){
      if(e.repeat){e.preventDefault();return;}
      const key=printable(e);
      if(!chinese()&&key!==null){e.preventDefault();if(p.inputMode==="keyboard")enter([key]);}
    }
  }
  function visibility(){
    if(document.hidden&&room?.phase==="play")queue("pause");
    if(!document.hidden&&screen==="running"){cancelAnimationFrame(frame);animate(performance.now());}
  }
  return {keydown,command,visibility,dispose};
}
