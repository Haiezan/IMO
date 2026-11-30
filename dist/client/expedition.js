const expeditionMoves = {attack:"普攻", guard:"守护自己", cover:"护援队友", skill:"专属技能", combo:"双人合击", revive:"扶起队友"};
const expeditionRoutes = {camp:"营地小径", elite:"精英捷径", spire:"回风栈桥", ridge:"雷鸣山脊", lagoon:"月泉浅湾", reef:"沉船暗礁", gallery:"共鸣石廊", quarry:"陨星矿道"};
const expeditionChapters = {
  1:{label:"第一章",name:"镜谷",routes:["camp","elite"],fork:"山谷岔路",stages:["林间哨兵",null,"镜甲兽"]},
  2:{label:"第二章",name:"风雷高塔",routes:["spire","ridge"],fork:"登塔岔路",stages:[null,"塔门守卫","鸣雷翼龙"]},
  3:{label:"第三章",name:"潮汐神殿",routes:["lagoon","reef"],fork:"渡海岔路",stages:[null,"水闸守卫","双印潮灵"]},
  4:{label:"第四章",name:"鸣星钟楼",routes:["gallery","quarry"],fork:"钟楼岔路",stages:[null,"星盘守卫","星钟守望者"]}
};
const expeditionSkillText = {a:"造成 6 点伤害", g:"造成 3 点伤害，替被点名者抵挡 3 点", p:"造成 4 点伤害，被点名或击中弱点时造成 5 点"};

function expeditionBadge(card, portrait, title="首通纪念卡") {
  const chapter=expeditionChapters[card.chapter||1];
  const feats=['破甲 '+card.breaks,'打断落雷 '+card.interrupts,'双印破解 '+card.sealsOpened,'震停星钟 '+card.bellsBroken];
  const feat=feats[(card.chapter||1)-1];
  return '<article class="exp-keepsake"><strong>'+chapter.label+' · '+chapter.name+' · '+title+'</strong><div>'+
    card.team.map(p=>portrait(p.card)+escapeHtml(p.name)).join(" ＋ ")+'</div><small>'+
    expeditionRoutes[card.route]+' · '+(card.realtime?'敌方出招 '+card.rounds+' 次':card.rounds+' 回合')+' · 护援 '+card.covers+' 次 · '+
    feat+' 次 · 合击 '+card.combos+' 次'+(card.dodges?.length?' · 协同闪避 '+card.dodges.map(escapeHtml).join('、'):'')+'</small></article>';
}

function expeditionComboReport(e, name, includeTotal=false) {
  const battles=e.comboReports||[], last=battles.at(-1);
  const missing=e.untrackedComboCasts??(battles.length?0:e.combos||0);
  const partialBattle=last?Boolean(last.partial):missing>0;
  const metrics=[["casts","发动次数","次"],["fractureDamage","破甲追加伤害","点"],
    ["shieldBlocked","护盾抵挡伤害","点"],["healed","恢复生命","点"]];
  const value=(n,unit,partial)=>partial && !n?"未记录":(partial?"至少 ":"")+n+" "+unit;
  const rows=metrics.map(([key,label,unit])=>{
    const n=last?.[key]||0;
    const total=key==="casts"?e.combos||0:battles.reduce((sum,b)=>sum+b[key],0);
    return '<tr><th scope="row">'+label+'</th><td>'+value(n,unit,partialBattle)+'</td>'+
      (includeTotal?'<td>'+value(total,unit,key!=="casts" && missing>0)+'</td>':'')+'</tr>';
  }).join("");
  return '<section class="exp-combo-report"><table><caption><small>合击战报</small><strong>'+escapeHtml(name)+'</strong></caption>'+
    '<thead><tr><th scope="col">统计项</th><th scope="col">'+escapeHtml(last?.enemy||e.enemyName)+' · 本场</th>'+
    (includeTotal?'<th scope="col">远征累计</th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table>'+
    (partialBattle || (includeTotal && missing)?'<small>此远征在战报上线前已发动过合击，部分收益仅从更新后开始记录。</small>':'')+'</section>';
}

function expeditionHistoryMarkup() {
  const options=Object.entries(expeditionChapters).map(([n,c])=>
    '<option value="'+n+'">'+c.label+' · '+c.stages[2]+'</option>').join("");
  return '<details class="exp-history"><summary>首领合击战报</summary><label>回看章节 <select>'+options+
    '</select></label><div class="exp-history-list"></div><p role="status"></p>'+
    '<button type="button" class="outline" hidden>查看更多</button></details>';
}

function mountExpeditionHistory(root, fetchPage) {
  const select=root.querySelector("select"), list=root.querySelector(".exp-history-list");
  const status=root.querySelector('[role="status"]'), more=root.querySelector("button");
  let cursor=null, request=0;
  async function read(reset) {
    const current=++request;
    if(reset){cursor=null;list.replaceChildren();}
    more.hidden=true;
    status.textContent="正在读取战报…";
    try {
      const page=await fetchPage(Number(select.value),cursor);
      if(current!==request || !root.isConnected)return;
      for(const item of page.reports){
        const date=item.ended?new Date(item.ended*1000).toLocaleString("zh-CN",{hour12:false}):"早期远征";
        const heading=escapeHtml(date)+' · '+(item.solo?"单人":"双人")+' · '+escapeHtml(item.outcome)+' · 房间 '+escapeHtml(item.room);
        const dodges=item.dodges?.length?'<p>本章协同闪避 · '+item.dodges.map(escapeHtml).join('、')+'</p>':'';
        list.insertAdjacentHTML("beforeend",'<article><h4>'+heading+'</h4>'+dodges+
          expeditionComboReport({comboReports:[item.battle]},expeditionComboName(item.team))+'</article>');
      }
      cursor=page.nextCursor;
      status.textContent=list.childElementCount?'已显示 '+list.childElementCount+' 场首领战。':'本章暂无首领战报。';
      more.textContent="查看更多";
      more.hidden=cursor===null;
    } catch(error) {
      if(current!==request || !root.isConnected)return;
      status.textContent=error.message;
      more.textContent="重新读取";
      more.hidden=false;
    }
  }
  root.ontoggle=()=>{if(root.open && !request)read(true);};
  select.onchange=()=>read(true);
  more.onclick=()=>read(false);
}

function expeditionBoard(g, data, btn, portrait, cardInfo, skills) {
  const e=g.expedition, me=g.me, mate=1-me;
  const boons=data.expeditionBoons;
  const skillOf=p=>skills[cardInfo.get(p.card)?.name];
  const team='<div class="exp-team">'+g.players.map((p,i)=>{
    const [name,kind]=skillOf(p);
    return '<article>'+portrait(p.card)+'<div><small>'+(i===me?"你":g.solo?"AI 队友":"队友")+' · '+(i===0?"队长":"队员")+'</small><strong>'+
      escapeHtml(p.name)+' · '+escapeHtml(cardInfo.get(p.card).name)+'</strong>'+
      (e?'<span>'+(p.hp?'生命 '+p.hp+'/16 · 能量 '+p.energy+'/3':'倒下 · 等待扶起')+'</span>':
      '<span>'+escapeHtml(name)+' · '+expeditionSkillText[kind]+'</span>')+'</div></article>';
  }).join("")+'</div>';
  if(!e)return team;
  const comboName=expeditionComboName(g.players.map(p=>{
    const [skill,,profile]=skillOf(p);
    return {card:p.card,skill,profile};
  }));
  const chapter=e.chapter||1;
  const route=expeditionRoutes[e.route]||"岔路";
  const current=expeditionChapters[chapter];
  const stages=current.stages.map(name=>name||route);
  const map='<h3>'+current.label+' · '+current.name+'</h3><ol class="exp-map" data-step="'+e.step+'" aria-label="章节进度">'+stages.map((name,i)=>
    '<li class="'+(i<e.cleared?'cleared':i+1===e.stage?'current':'')+'">'+(i<e.cleared?'✓ ':String(i+1)+' · ')+name+'</li>').join("")+'</ol>';
  const report='<p class="exp-report">'+escapeHtml(e.report.replace("双人合击","双人合击 · "+comboName))+'</p>';
  const story=expeditionStoryMarkup(g);
  if(g.phase==="done"){
    const stamps=e.stamps||(e.cleared===3?[{...e,team:g.players}]:[]);
    const cards=stamps.map(stamp=>{
      const first=(data.expeditionCards||[]).some(c=>(c.chapter||1)===(stamp.chapter||1)&&c.room===g.id);
      return expeditionBadge(stamp,portrait,first?"首通纪念卡":"通关纪念卡");
    }).join("");
    return '<div class="exp-settlement">'+map+expeditionComboReport(e,comboName,true)+story+report+'<p>本章已过 '+e.cleared+' / 3 关 · '+(g.combatMode==="realtime"?'敌方共出招 '+e.rounds+' 次':'远征共 '+e.rounds+' 回合')+'</p>'+
      (cards?cards+'<small>各章首通纪念卡已保存在伙伴远征入口。</small>':team)+
      (stamps.length || e.stage===3?'<p>回到伙伴远征入口，展开「首领合击战报」可按章节回看本次战斗。</p>':'')+'</div>';
  }
  if(e.screen==="battle" && e.field) return map+fieldMarkup()+story+
    (e.boons.length?'<p>队伍强化 · '+e.boons.map(k=>boons[k][0]).join("、")+'</p>':'');
  const chosen=e.choices[me];
  const selection=(id,label)=>btn((chosen===id?'✓ ':'')+label,"exp-choose-"+id,e.screen==="battle"&&(e.locked[me]||!g.players[me].hp));
  const chosenText=(id)=>id==="combo"?comboName:expeditionMoves[id]||expeditionRoutes[id]||boons[id]?.[0]||"尚未选择";
  const mateHint='<p>队友'+(e.locked[mate]?'已锁定':'选择')+' · '+chosenText(e.choices[mate])+
    (e.signals[mate]?'　「'+escapeHtml(e.signals[mate])+'」':'')+'</p>';
  let body;
  if(e.screen==="checkpoint"){
    const next=expeditionChapters[chapter+1];
    const briefing=g.solo?'继续即可带着 AI 队友进入'+next.name+'，保留生命、能量、默契和强化。现在收队按 '+chapter+' 章结算。':
      '两人都选择继续，即可携带当前生命、能量、默契和强化进入'+next.name+'，无需再付票价。任一人收队，双方按已通关的 '+chapter+' 章结算。';
    body=team+'<h3>'+current.name+'营地 · '+current.label+'已通关</h3><p>'+briefing+'</p>'+
      (g.solo?'':'<p>'+g.players.map((p,i)=>escapeHtml(p.name)+' · '+(e.choices[i]==="continue"?"已选择继续":"尚未选择")).join("　")+'</p>')+
      btn(chosen==="continue"?"已选择继续":"继续"+next.label,"exp-vote-continue",chosen==="continue")+btn("收队结算","exp-vote-return");
  } else if(e.screen==="battle"){
    const p=g.players[me], [skill,kind]=skillOf(p), intent=e.intent;
    const tideHint=e.enemy==="tide"&&!e.exposed?'<p>双印 '+e.sealSteps+'/2 · 潮核封闭，免疫伤害。'+
      (me===intent.target?'你被点名了，选择「守护自己」，让队友普攻或使用专属技能。':'队友被点名了，请普攻或使用专属技能，让队友守护自己。')+
      '连续两回合交换攻守，潮核才会显露一回合。配合失误会重置潮印。</p>':'';
    const bellHint=e.enemy==="bell"&&!e.exposed?'<p>钟声 '+e.beat+'/3 · '+(e.beat===3?
      '长鸣到了！两人同时锁定「双人合击」可震停星钟、取消这次重击，并让星核显露一回合。':
      '短鸣时钟罩吸收伤害。护援被点名的伙伴可积攒默契，留到第三拍长鸣时一起合击。')+'</p>':'';
    const enemy='<section class="exp-enemy">'+portrait(e.enemyCard)+'<div><small>第 '+e.turn+' 回合 · 敌方意图</small><h3>'+e.enemyName+'　'+e.enemyHp+'/'+e.enemyMax+'</h3>'+
      '<strong>'+intent.label+'</strong> '+(intent.damage?'瞄准'+escapeHtml(g.players[intent.target].name)+' · 预计 '+intent.damage+' 点伤害':
      e.exposed?'本回合无伤害，两人一起攻击弱点！':'两人一起命中，至少一人使用专属技能，或发动双人合击，即可打断蓄能。若未打断，下回合落雷将造成 8 点伤害。')+
      (e.enemy==="boss"&&!e.exposed?'<p>镜甲将团队伤害压至 2 点。护援被点名的队友可击碎镜甲。</p>':'')+tideHint+bellHint+'</div></section>';
    const actions=[
      ["attack","普攻 · "+(e.boons.includes("blade")?4:3)+" 伤害"],["guard","守护自己 · 挡 "+(e.boons.includes("shell")?6:4)],["cover","护援队友 · 挡 "+(e.boons.includes("ward")?7:5)],
      ...(p.energy>=2?[["skill",skill+" · 2 能量"]]:[]),
      ...(e.bond===2 && g.players[mate].hp?[["combo","合击 · "+comboName]]:[]),
      ...(!g.players[mate].hp&&!e.revived?[["revive","扶起队友 · 恢复 6 生命"]]:[])
    ];
    body=enemy+team+mateHint+
      (p.hp?'<div class="exp-actions">'+actions.map(([id,label])=>selection(id,label)).join("")+'</div><p>'+
        escapeHtml(skill)+' · '+expeditionSkillText[kind]+(e.boons.includes("flame")?'，星火石额外 +2 伤害':'')+'。守护和护援回复 1 能量。</p>'+
        btn(e.locked[me]?"已锁定 · 等待队友":"锁定行动","exp-lock-"+chosen,!chosen||e.locked[me]||g.paused):
        '<p>等待救援中，可以给队友发送提示。</p>')+
      '<p>默契 '+e.bond+'/2 · 护援成功或两人命中弱点可积攒默契。满格时两人同选合击，造成 '+(e.boons.includes("mallet")?12:10)+' 点伤害。</p>'+
      '<div class="exp-signals">提示队友 '+["我来挡","一起打","留技能"].map(s=>btn((e.signals[me]===s?"✓ ":"")+s,"exp-signal-"+s)).join("")+'</div>'+report;
  } else {
    const routes=e.screen==="route";
    const opts=routes?current.routes:e.offers;
    const descriptions={camp:g.combatMode==="realtime"?"全队先恢复 5 生命，迎战两波溪谷守卫。胜利选 1 项强化。":"全队先恢复 5 生命，挑战溪谷守卫。胜利选 1 项强化。",
      elite:g.combatMode==="realtime"?"赤岩精英半血后直线冲锋。侧移引它撞壁，胜利可连选 2 项强化。":"挑战赤岩精英，点名伤害更高。胜利可连选 2 项强化。",
      spire:g.combatMode==="realtime"?"借风蓄能，两人各回 1 能量。守住栈桥的两波攻势，胜利选 1 项强化。":"借风蓄能，两人各回 1 能量。击败风桥巡卫后选 1 项强化。",
      ridge:g.combatMode==="realtime"?"雷脊猎手半血后释放雷环。贴近圆心或撤出外圈，胜利可连选 2 项强化。":"迎战雷脊猎手。点名攻击更重，胜利可连选 2 项强化。",
      lagoon:"生命最低的伙伴回复 6 点，可扶起倒下的伙伴。同生命时由队长取泉。击败巡游者后选 1 项强化。",
      reef:"穿过沉船迎战暗礁猎手，点名攻击更重。胜利可连选 2 项强化。",
      gallery:"队伍获得 1 格默契，上限 2 格。击败石廊巡星兽后选 1 项强化。",
      quarry:"陨星矿道由碎星兽把守，点名攻击更重。胜利可连选 2 项强化。"};
    body=team+'<h3>'+(routes?current.fork+" · 选择路线":"战利品 · 选择队伍强化")+'</h3><p>'+
      (routes?(g.solo?'选择并确认你的路线。':'两人都可标记路线，由队长确认。'):'还可选 '+e.picks+' 项，本次远征两人共享。由队长确认。')+'</p><div class="exp-options">'+
      opts.map(id=>'<article>'+selection(id,chosenText(id))+'<p>'+escapeHtml(routes?descriptions[id]:boons[id][1])+'</p></article>').join("")+'</div>'+
      (g.solo?'':mateHint)+(me===0?btn(routes?"确认路线":"领取强化","exp-confirm-"+chosen,!chosen||g.paused):'<small>等待队长确认</small>')+report;
  }
  const battleReport=["reward","checkpoint"].includes(e.screen)?expeditionComboReport(e,comboName):"";
  return map+battleReport+story+(g.paused&&!e.field?.planning?'<p class="park-notice">'+(e.screen==="checkpoint"?"队友暂时离线。你仍可选择收队。":"等待队友重新连接。刷新后可继续当前远征。")+'</p>':'')+body+
    (e.boons.length?'<p>队伍强化 · '+e.boons.map(k=>boons[k][0]).join("、")+'</p>':'');
}
