import {stages, levels, challenges, goalFor} from "./curriculum.js";
import {cast,unlocked} from "./cast.js";

export const maps={city:"城市街道",park:"城市公园",forest:"森林小道",snow:"冰雪世界",desert:"沙漠公路",future:"未来城市"};
export const modes={chase:"警察追捕",escape:"小偷逃跑",practice:"自由练习",race:"竞速挑战",training:"打字训练",story:"剧情闯关",test:"能力测试"};
export const weather={clear:"晴天",rain:"雨天",snow:"飘雪",dust:"沙尘",wind:"大风",night:"夜间"};
export const views={classic:"经典追逐",follow:"跟随视角",high:"斜上方"};
export const roles={police:"警察",thief:"小偷"};
export const inputNames={touch:"触屏键盘",keyboard:"实体键盘"};
const padSizes={auto:"自动 · 平板大键盘",large:"大号 · 双手练习",compact:"紧凑 · 更多赛道"};
const rivals={auto:"智能匹配",1:"新手",2:"简单",3:"普通",4:"困难",5:"专家",6:"大师"};
const paths={
  touch:"M9 13V5a2 2 0 0 1 4 0v6-2a2 2 0 0 1 3 0v1a2 2 0 0 1 3 1v5q0 3-3 5H9L4 14a2 2 0 0 1 3-2l2 2M4 7a5 5 0 0 1 2-5",
  back:"M20 12H4m7 7-7-7 7-7",next:"M4 12h16m-7-7 7 7-7 7",
  play:"M6 4l14 8-14 8z",pause:"M8 5v14M16 5v14",
  story:"M4 6h6l2 2h8v12l-8-2-8 2zM12 8v10M7 3l5 1 5-1",
  training:"M2 5h20v14H2zM6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8",
  practice:"M12 12C5 1 0 10 3 15c2 4 6 2 9-3 7-11 12-2 9 3-2 4-6 2-9-3Z",
  race:"M5 22V3m0 2q4-3 8-1t8 0v10q-4 2-8 0t-8 1m5-11v9m6-8v9M5 10q4-3 8-1t8 0",
  settings:"M4 7h7m4 0h5M4 17h3m4 0h9M11 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0M7 17a2 2 0 1 1 4 0 2 2 0 1 1-4 0",
  sky:"M3 18l6-10 4 6 3-4 6 8zM16 5a2 2 0 1 1 4 0 2 2 0 1 1-4 0",
  skin:"M8 3l-6 4 3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 0 1-8 0Z",
  medals:"M6 3h12v5c0 12-12 12-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 17v4m-4 0h8",
  report:"M3 20h18M6 16v-5m6 5V5m6 11V8",
  english:"M12 7C9 4 5 4 2 5v14c3-1 7-1 10 2 3-3 7-3 10-2V5c-3-1-7-1-10 2v14",
  camera:"M2 6h13v12H2zM15 10l7-4v12l-7-4",
  coin:"M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20m0 5v10",
  bolt:"M14 2 4 14h7l-1 8 10-12h-7z",lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",
  sound:"M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q7 7 0 14",
  police:"M12 2 4 5v6q0 6 8 11 8-5 8-11V5zM8 11l3 3 5-6",
  thief:"M3 8l5-2 4 2 4-2 5 2v6l-5 4-4-3-4 3-5-4zM7 11l2 1m8-1-2 1",
  close:"M6 6l12 12M18 6 6 18",time:"M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 7v5l4 2",
};
export const icon=k=>`<svg class="sc-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
export const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const button=(act,label,cls="",extra="")=>`<button type="button" class="${cls}" data-sc="${act}" ${extra}>${label}</button>`;
export const home=`<button type="button" data-park="home" class="sc-back">${icon("back")} 游戏乐园</button>`;
export const stars=n=>`<span class="sc-stars" aria-label="${n} 星">${"★".repeat(n)}<span>${"★".repeat(3-n)}</span></span>`;
export const number=n=>Number(n||0).toFixed(1).replace(/\.0$/,"");
export function select(key,label,items,val){
  return `<label>${label}<select name="${key}">${Object.entries(items).map(([k,v])=>`<option value="${esc(k)}" ${String(val)===k?"selected":""}>${esc(v)}</option>`).join("")}</select></label>`;
}
export const check=(key,label,on)=>`<label class="sc-check"><input type="checkbox" name="${key}" ${on?"checked":""}> ${label}</label>`;
const start=(mode,name)=>button("start:"+mode,icon("play")+name,"sc-primary");

export function menu(s,p) {
  const stage=stages[p.stage-1], touch=p.inputMode==="touch";
  const tabs=[["story","剧情闯关","九章追踪"],["training","打字训练","分级课程"],["practice","自由练习","自定内容"],["race","竞速挑战","挑战纪录"],["english","英语复习","同步教材"]];
  return `<div class="sc-nav">${home}<div class="sc-spacer"></div><span class="sc-cash" title="游戏金币">${icon("coin")} ${s.coins}</span>
    ${[["skin","装扮"],["medals","成就"],["report","报告"],["settings","设置"]].map(([k,n])=>button(k,icon(k)+`<span>${n}</span>`,"",`aria-label="${n}"`)).join("")}</div>
    <div class="sc-start">
      <div class="sc-brand"><i></i> IMO &nbsp; / &nbsp; SPEED CHASE</div>
      <h1>生死<span>时速</span></h1>
      <div class="sc-picks">${Object.keys(roles).map(r=>button("role:"+r,icon(r)+modes[r==="police"?"chase":"escape"],"",`aria-pressed="${r===p.role}"`)).join("")}</div>
      <p>${p.role==="police"?"按顺序输入，在终点前追上小偷。":"连续按对，赶在警察之前抵达出口。"}</p>
      ${button("course",`${icon("training")} 第 ${p.stage} 阶段 · ${stage.lessons[p.lesson-1].name} ${icon("next")}`,"sc-course")}
      ${button("quick","开始游戏"+icon("next"),"sc-primary sc-go")}
      <div class="sc-extra">
        ${button("controls",icon(touch?"touch":"training")+inputNames[p.inputMode]+icon("next"),"sc-control")}
        ${button("wordpick",icon("english")+"单词挑战","sc-words")}
      </div>
      <div class="sc-extra sc-live-buttons">${button("net:lobby",icon("race")+"好友联机")}${button("net:solo",icon("story")+"中文打字")}</div>
      <div class="sc-best">${s.bestWpm?`${touch?"触屏":"实体键盘"}最佳　<strong>${number(s.bestWpm)} WPM</strong>`:
         touch?"直接点按屏幕键盘 · 横竖屏均可玩":"请切换至英文输入法"}</div>
    </div>
    ${button("map",icon("sky")+maps[p.map]+"　"+icon("next"),"sc-location")}
    <div class="sc-dock">${tabs.map(([k,n,d])=>button(k,icon(k)+`<span>${n}<small>${d}</small></span>`)).join("")}</div>`;
}

export function controls(p){
  return `<div class="sc-picks">${Object.entries(inputNames).map(([key,label])=>
    button("input:"+key,icon(key==="touch"?"touch":"training")+label,"",`aria-pressed="${key===p.inputMode}"`)).join("")}</div>
    <p>用手指点屏幕练习，或连接实体键盘。开局后只接受选定的输入方式。</p>
    ${select("padSize","触屏按键大小",padSizes,p.padSize)}
    <p>两种方式各自保存速度、课程、剧情和幽灵纪录，共用金币和成就。</p>
    ${button("save","完成","sc-primary")}`;
}
export function wordPicker(){
  return `<p>扮演警察，在 60 秒内拼完至少 5 个单词并追上小偷。先选一组单词，点击后进入赛道。</p>
    <div class="sc-list">${stages[2].lessons.map(l=>button("words:"+l.id,
    `<b>${l.name}</b><span>${l.prompts.slice(0,3).map(q=>esc(q.text)).join(" · ")}</span>${icon("next")}`)).join("")}</div>`;
}

const lessonOptions=()=>Object.fromEntries(stages.flatMap(s=>s.lessons.map(l=>[s.id+"-"+l.id,s.name+" · "+l.name])));
export function coursePanel(s,p,stage,quick){
  const lessons=stages[stage-1].lessons;
  return `<div class="sc-row"><span>已开放 ${s.stage} / 9 阶段</span>${start("test","30 秒能力测试")}</div>
  <div class="sc-grid sc-stages">${stages.map(x=>button((quick?"course":"training")+":"+x.id,`<small>0${x.id}</small>${x.name}${x.id>s.stage?icon("lock"):""}`,"",`aria-pressed="${stage===x.id}" ${x.id>s.stage?"disabled":""}`)).join("")}</div>
  <h3>${stages[stage-1].name}</h3>
  <p>${quick?"选择本次追逐的练习内容。":"每课正确输入 "+goalFor(stage)+" 个字符，准确率至少 80%。三课都达标后，至少一课需要 "+(3+stage)+" 连击、两个键答对多于按错"+(stage>1?"，速度达到 "+(2*(stage-1))+" WPM":"")+"。"}</p>
  <div class="sc-list">${lessons.map(l=>button((quick?"choose":"lesson")+":"+stage+":"+l.id,`<b>${l.id}　${l.name}</b>${stars(s.lessons[stage+"-"+l.id]||0)} ${icon("next")}`)).join("")}</div>`;
}
export function storyPanel(s){
  const next=levels.find(x=>!s.levels[x.level]);
  const cleared=levels.filter(x=>s.levels[x.level]).length;
  const earned=Object.values(s.levels).reduce((sum,n)=>sum+n,0);
  const trail=levels.filter(x=>x.level%2).map((x,i)=>{
    const done=s.levels[x.level+1], open=i===0||s.levels[x.level-1];
    const state=done?"passed":open?"current":"locked";
    return button("chapter:"+x.level,open?String(i+1):icon("lock"),state,
      `aria-label="${x.chapter}，${done?"已完成":open?"进行中":"未解锁"}" ${open?"":"disabled"}`);
  });
  return `<div class="sc-row"><b>已完成 ${cleared} / ${levels.length} 关 · ${earned} 颗星</b>
    ${next?button("level:"+next.level,icon("play")+"进入第 "+next.level+" 关","sc-primary"):"全部通关"}</div>
    <nav class="sc-trail" aria-label="九章路线图">${trail.join("")}</nav>
    <div class="sc-story">${levels.map(x=>{
    const open=x.level===1||s.levels[x.level-1];
    return (x.level%2?`<h3 data-chapter="${x.level}">第 ${(x.level+1)/2} 章　${x.chapter}</h3>`:"")+button("level:"+x.level,`<b>${x.level}. ${x.name}</b>
       <span>${maps[x.map]} · ${roles[x.role]}<small>${x.story}</small></span>${open?stars(s.levels[x.level]||0):icon("lock")}`,"",open?"":"disabled");
  }).join("")}</div>`;
}
export function setup(mode,s,p) {
  const race=mode==="race";
  return `<div class="sc-fields">
    ${select("role","角色",roles,p.role)} ${select("map","赛道",maps,p.map)}
    ${select("course","练习内容",lessonOptions(),p.stage+"-"+p.lesson)}
    ${select("difficulty","对手难度",rivals,p.difficulty)}
    ${select("weather","天气",weather,p.weather)}
    ${race?select("distance","赛程",{100:"短程 100 米",200:"中程 200 米",400:"长程 400 米"},p.distance):select("duration","时长",{0:"不限时",30:"30 秒",60:"1 分钟",120:"2 分钟",300:"5 分钟",600:"10 分钟"},p.duration)}
    ${race?check("ghost","与同程最佳幽灵同跑",p.ghost):`<label>自选键位<input name="range" maxlength="50" placeholder="如 asdfjk，留空使用课程"></label>
    <label>自定义单词或句子<textarea name="custom" rows="2" maxlength="4000" placeholder="每行一条，优先使用此列表"></textarea></label>`}
    ${check("obstacles","道路障碍",p.obstacles)}${check("items","收集道具",p.items)}${check("keyboard",p.inputMode==="touch"?"高亮按键提示":"键盘与指法",p.keyboard)}
    </div><p>${race?"先到终点获胜。首次完赛后保存该赛程的最佳幽灵。":"练习没有失败惩罚。不限时模式可点击「收尾」保存成绩。"}</p>${start(mode,"开始"+modes[mode])}`;
}
export function settings(p){
  return `<div class="sc-fields">
    ${select("inputMode","输入方式",inputNames,p.inputMode)}
    ${select("padSize","触屏按键大小",padSizes,p.padSize)}
    ${select("quality","画质",{auto:"自动 · 根据设备调整",low:"低 · 省电",medium:"中 · 均衡",high:"高 · 细节"},p.quality)}
    ${select("camera","默认镜头",views,p.camera)}
    ${select("size","打字字号",{23:"标准",30:"大号",38:"特大"},p.size)}
    ${select("difficulty","对手难度",rivals,p.difficulty)}
    ${check("keyboard","键盘提示",p.keyboard)}${check("reduced","减少动效",p.reduced)}
    ${check("obstacles","道路障碍",p.obstacles)}${check("items","收集道具",p.items)}
    ${check("mute","全部静音",p.mute)}
    ${[["music","背景音乐"],["effects","游戏音效"],["voice","英语语音"]].map(([k,n])=>`<label>${n} <input type="range" min="0" max="100" name="${k}" value="${p[k]}"></label>`).join("")}
  </div><p>智能匹配在开局时参考近期成绩。固定六档只按预设节奏变速。剧情关卡自带天气和障碍规则。</p>${button("save","保存设置","sc-primary")}`;
}
export function mapPanel(p){
  return `<div class="sc-grid sc-maps">${Object.entries(maps).map(([k,n])=>button("map:"+k,icon("sky")+n,"sc-map-"+k,`aria-pressed="${k===p.map}"`)).join("")}</div>
  ${select("weather","天气",weather,p.weather)}<p>选好地图后可在主菜单预览街景。</p>${button("save","确认选择","sc-primary")}`;
}
export function skins(s,p){
  return `<div class="sc-wardrobe">
    <section class="sc-studio">
      <div class="sc-picks">${Object.entries(roles).map(([k,n])=>`<button type="button" data-uniform="${k}">${icon(k)}${n}</button>`).join("")}</div>
      <canvas class="sc-model" aria-label="拖动旋转三维形象"></canvas>
      <div class="sc-spin"><strong class="sc-runner-name" aria-live="polite"></strong>
        <button type="button" data-spin aria-label="旋转形象">↻ 旋转</button></div>
    </section>
    <div class="sc-closet">
      <div class="sc-collection"><strong>我的伙伴</strong><span>${icon("coin")} ${s.coins} 枚金币</span></div>
      <div class="sc-portraits">${Object.entries(cast).map(([k,item])=>
        `<button type="button" data-look="${k}" style="--tone:${item.tone}">
          <canvas width="172" height="156" aria-hidden="true"></canvas>
          <span>${item.name}</span>${p.skin===k?"<small>已穿戴</small>":unlocked(k,s.coins)?"":`<small>${icon("lock")}${item.coins}</small>`}
        </button>`).join("")}</div>
      <p>警察和小偷共用选中的形象，联机时同伴也能看见。</p>
      <button type="button" class="sc-primary" data-wear>换上这个形象</button>
    </div>
  </div>`;
}
export function specials(p){
  return `<p>选择特别任务。当前课程为${stages[p.stage-1].name}，选择英语复习可另选教材。</p><div class="sc-list">${challenges.filter(c=>c.id).map(c=>button("challenge:"+c.id,`<b>${c.name}</b><span>${esc(c.description)}</span>${icon("next")}`)).join("")}</div>`;
}
