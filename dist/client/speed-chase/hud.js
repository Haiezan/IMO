import {button,icon,esc,modes,views,maps,number} from "./ui.js";
import {rows,keyInfo} from "./typing.js";
import {obstacleNames} from "./engine.js";
import {goalFor,challenges} from "./curriculum.js";
import {mountTouch} from "./touch.js";

export function mountHud(root,g,p,say,enter){
  const touch=p.inputMode==="touch";
  const c=g.config,t=g.typing, canFinish=c.mode==="practice"&&!["record","combo"].includes(c.challenge);
  const title=c.name||challenges.find(x=>x.id===c.challenge&&x.id)?.name||modes[g.mode];
  const info=c.mode==="story"?`第 ${c.level} 关`:maps[c.map];
  root.innerHTML=`<div class="sc-head">
    <div class="sc-mode">${icon(g.race?"race":c.role)} <span>${title}<small>${info}</small></span></div>
    ${[["wpm","WPM"],["accuracy","准确率"],["combo","连击"],["time",g.remaining==null?"用时":"剩余"]].map(([key,label])=>`<div class="sc-reading"><small>${label}</small><strong data-score="${key}"></strong></div>`).join("")}
    <div class="sc-tools">${button("camera",icon("camera"),"",'aria-label="切换镜头"')+button("keyboard",icon("training"),"",`aria-label="${touch?"切换按键提示":"切换键盘"}"`)+
      (canFinish?button("finish","收尾"):"")+button("pause",icon("pause"),"",'aria-label="暂停"')}</div>
    </div>
    <div class="sc-field">
      <div class="sc-lead"><span data-score="gap"></span><div class="sc-line"><i></i></div><small data-score="task"></small></div>
      <div class="sc-chip">${icon("coin")} <b data-score="coins"></b> <span data-score="shield"></span></div>
      <div class="sc-charge">${icon("bolt")}<meter max="100" value="0" aria-label="冲刺能量"></meter></div>
      <div class="sc-toast" role="status"></div>
      <div class="sc-warning" data-score="warning"></div>
    </div>
    <div class="sc-console" style="--letters:${+p.size}px">
      <div class="sc-lineup"><span class="sc-clue"></span>
      <span class="sc-notice" role="status"></span>
      <span class="sc-hint">${button("say",icon("sound"),"",'aria-label="朗读"')}${t.blind?button("hint","看提示"):""}</span></div>
      <div class="sc-prompt" aria-label="打字内容"><div></div></div>
      ${touch?'<div class="sc-pad" role="group" aria-label="触屏键盘"></div>':
      `<div class="sc-keys" aria-hidden="true">${rows.map(row=>`<div>${[...row].map(k=>`<kbd data-key="${esc(k)}">${k===" "?"空格":esc(k.toUpperCase())}</kbd>`).join("")}</div>`).join("")}</div>`}
    </div>`;
  const find=sel=>root.querySelector(sel), nodes=Object.fromEntries([...root.querySelectorAll("[data-score]")].map(x=>[x.dataset.score,x]));
  const meter=find("meter"), progress=find(".sc-line i"), cue=find(".sc-clue"), notice=find(".sc-notice");
  const prompt=find(".sc-prompt"), text=prompt.firstChild, keyboard=find(".sc-keys"), toast=find(".sc-toast");
  const keycaps=new Map([...root.querySelectorAll(".sc-keys kbd")].map(k=>[k.dataset.key,k]));
  let selected, last=-1, until=0;
  const guide=touch?mountTouch(find(".sc-pad"),enter,()=>type(!t.correct&&!t.errors)):null;
  function status(label){toast.textContent=label;until=g.elapsed+1.2;}
  function set(key,value){
    if(nodes[key].textContent!==String(value))nodes[key].textContent=value;
  }
  function tick(){
    set("wpm",Math.round(t.wpm)); set("accuracy",number(t.accuracy)+"%"); set("combo",t.combo);
    const secs=g.remaining==null?Math.floor(g.elapsed):Math.ceil(g.remaining);
    set("time",Math.floor(secs/60)+":"+String(secs%60).padStart(2,"0"));
    set("coins",g.coins);set("shield",g.shield?"护盾":"");
    if(meter.value!==g.energy)meter.value=g.energy;
    const racePos=Math.max(0,g.fleeing||g.race?g.player.pos:g.opponents[0].pos);
    const ratio=g.training?t.correct/goalFor(c.stage):g.solo?(g.limit?g.elapsed/g.limit:g.energy/100):racePos/g.distance;
    progress.style.transform=`scaleX(${Math.min(1,ratio)})`;
    set("gap",g.race?`第 ${g.rank} / ${g.opponents.length+1} 名`:g.solo?`已正确 ${t.correct} 键`:
      `${g.fleeing?"领先":"相距"} ${g.gap.toFixed(1)} m`);
    set("task",g.training?`目标 ${goalFor(c.stage)} 键 · 准确率 ≥ 80%`:
      g.solo?(c.challenge==="combo"?"目标 20 连击":c.challenge==="record"?`超过 ${g.record} WPM`:`${Math.round(t.cpm)} CPM · ${t.words} 个单词`):
      `${g.race?"距终点":g.fleeing?"距出口":"小偷距出口"} ${Math.max(0,Math.ceil(g.distance-racePos))} m`+(g.quotaLabel||""));
    const w=g.warning;
    set("warning",w?`${obstacleNames[w.kind]} · ${w.needed?"再连对 "+w.needed+" 键":w.action==="jump"?"准备跳跃":"准备滑行"}`:"");
    if(g.elapsed>=until&&toast.textContent)toast.textContent="";
    for(const e of g.drain()){
      const label={combo:e.label+" × "+e.count,sprint:"冲刺！",item:e.label,dodge:"成功躲过",shield:"护盾生效",stumble:"稳住脚步"};
      if(label[e.type])status(label[e.type]);
      p.sound.play(e.type);
    }
  }
  function type(wait=false){
    const q=t.prompt, k=keyInfo(t.expected), blind=t.blind&&!t.hinted;
    if(last!==t.completed){
      last=t.completed;
      const pic=q.image||"";
      const image=/^\/api\/english\/media\/[\w-]+\/[\w.-]+\.(png|webp|jpe?g)$/i.test(pic)?
        `<img src="${esc(pic)}" alt="教材配图">`:esc(pic);
      cue.innerHTML=c.cue==="picture"?image:c.cue==="listen"?"听发音，拼出英文":c.cue==="zh"?esc(q.meaning):
        (image+" "+esc(q.meaning)).trim()||"按顺序输入";
      find("[data-sc=say]").hidden=c.cue==="picture"||c.cue==="zh"||["keys","pinyin"].includes(q.kind);
      if(c.cue==="listen")say();
    }
    const face=s=>esc(s.replaceAll(" ","␣"));
    const mask=s=>blind?"·".repeat(s.length):face(s);
    text.innerHTML=`<span>${face(q.text.slice(0,t.index))}</span><mark class="${t.wrong?"sc-error":""}">${mask(t.expected)}</mark>${mask(q.text.slice(t.index+1))}`;
    const active=text.querySelector("mark");
    prompt.scrollTop=active.offsetTop-(prompt.clientHeight-active.offsetHeight)/2;
    notice.classList.toggle("sc-oops",t.wrong);
    const tip=touch?guide(blind||!p.keyboard?null:t.expected):
      blind?"":p.keyboard?k.finger:t.expected===" "?"按空格":"";
    notice.textContent=(t.wrong?"× 再试一次　":wait?(touch?"点按出发　":"按首键出发　"):"")+tip;
    if(!touch){
      keyboard.hidden=!p.keyboard||blind;
      selected?.classList.remove("sc-on");
      selected=blind?null:keycaps.get(k.key);
      selected?.classList.add("sc-on");
    }
    find("[data-sc=keyboard]").setAttribute("aria-pressed",String(p.keyboard));
    tick();
  }
  return {tick,type,status,keyboard:value=>{p.keyboard=value;},view:()=>status(views[g.camera])};
}
