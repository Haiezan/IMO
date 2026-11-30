// The journal is reconstructed from the room snapshot, so both partners read the same journey.
const expeditionChronicle = {
  1: {
    opening: "守桥人把一盏熄灭的引路灯交给你们。昨夜钟楼少响了一拍，此后镜谷的每条路都把旅人送回原地。你们约好，一人看路，一人记下倒影。",
    fork: "溪边的帐篷还冒着炊烟，往上却有一串新鲜爪印。走小径可以先在营地歇脚，攀上赤岩则能追到爪印的主人。",
    camp: "镜片映出风雷高塔的轮廓。守桥人留了一条回营的小船，登塔的绳索也已经放下。", order: ["scout", null, "boss"]
  },
  2: {
    opening: "你们把镜片举向塔顶。闪电落下后，塔里的铜线竟还在往海边送电。同行的伙伴把手贴上塔壁，听见了困在里面的翅膀声。",
    fork: "从回风栈桥走，可以借上升气流恢复能量。山脊更近，路标却被雷劈成了两半，只有猎手的脚印通向塔门。",
    camp: "海面的闪光熄了，通往神殿的旧渡口露出水面。船上搁着两支桨，你们也可以在这里点起返航灯。", order: [null, "gate", "thunder"]
  },
  3: {
    opening: "摆渡船停在神殿门前，石阶上一半是湿的，一半落着盐。船夫说，以前总有两名守闸人轮流报潮，昨夜只剩同一个声音。",
    fork: "月泉从浅湾石缝里渗出来，伤重的伙伴能在这儿喝上一口。另一条路从沉船底穿过，舱板上钉着通往内闸的旧图。",
    camp: "潮水慢慢落下，远处第一次露出钟楼的基座。你们把两枚潮印拓在手记上，渡船仍系在身后的石桩上。", order: [null, "sluice", "tide"]
  },
  4: {
    opening: "借着退潮，你们走进鸣星钟楼。墙上刻着守钟人的值夜规矩：短鸣时互相照应，长鸣时两人一起收槌。最后一页值夜簿上只有一个名字。",
    fork: "共鸣石廊会把两人的脚步合在一拍，陨星矿道则直抵钟房下方。旧矿车还在动，有什么正沿着铁轨往回走。",
    camp: "钟声越过海口。风雷高塔的铜线暗下来，镜谷桥头那盏灯终于稳稳亮起。你们在值夜簿的最后一行，并排签下了名字。", order: [null, "orrery", "bell"]
  }
};
const expeditionScenes = {
  scout: ["倒走的脚印", "同一棵树上出现了第三道记号。你们停住脚步，林间哨兵从倒影里跃出，胸前挂着守桥人失落的路牌。", "哨兵松开路牌。擦去泥水，背面刻着两条线，一条沿溪，一条爬上赤岩。"],
  camp: ["溪水里的镜屑", "营地的药汤还温着。溪谷守卫却死守浅滩，水下有一小片银光，始终逆着水流移动。", "你们拾起溪底镜屑，转动它，瀑布后便显出一扇石门。"],
  elite: ["赤岩上的刻痕", "爪印在陡壁前消失。赤岩精英从头顶掀落碎石，露出岩层里一排被磨亮的银鳞。", "碎石滚落谷底，银鳞映出瀑布后的石门。你们沿着精英留下的山脊小道下到门前。"],
  boss: ["替我看住倒影", "镜甲兽从水幕后走出来，甲面只映着它要冲向的那个人。另一个伙伴的倒影在哪里？你们从侧面看见了甲片的接缝。", "镜甲兽倒下，甲片里的岔路一条条消失。留在掌心的最后一片镜子，却仍映着一座闪电缠绕的塔。"],
  spire: ["风桥上的线轴", "桥板在风中依次翻起。风桥巡卫攥着铜线轴，线头一直绷到塔门的门闩上。", "巡卫松开线轴，你们顺着铜线收紧吊桥，赶在下一阵风前踏上塔门平台。"],
  ridge: ["追着焦痕登塔", "山脊上的焦痕全朝着塔顶。雷脊猎手伏在最后一根避雷柱旁，身后就是守塔人的检修梯。", "猎手倒在避雷柱下。你们攀上检修梯，从烧焦的门框下面钻进塔门平台。"],
  gate: ["锁住天空的门", "门闩每震一下，云里就传来一声痛鸣。塔门守卫按住绞盘，任铜线一圈圈缠紧。", "绞盘松开半圈，厚重的塔门终于升起。两道扇痕从台阶一直拖到露天塔顶。"],
  thunder: ["雷声之间", "鸣雷翼龙被塔顶的电弧困住，每次振翅都让雷核亮起。你们分立两侧，等电弧接通的一瞬同时出手。", "翼龙落回塔顶，雷声逐渐散去。海上的神殿仍在发光，那里有两盏灯在争着报同一次潮。"],
  lagoon: ["月泉的第二盏灯", "浅湾巡游者绕着泉眼盘旋。你们掬起淡水时，看见泉底有两盏灯影，其中一盏亮得越来越慢。", "巡游者沉下水面，月泉的波纹指向内闸。你们跟着较慢的灯影走过了浅滩。"],
  reef: ["沉船上的交班簿", "暗礁猎手守着搁浅的渡船。破窗里有本湿透的交班簿，两种笔迹轮流写着开闸的时辰。", "猎手退去。你们描下最后两行字，从船底钻出，沿图找到了通向水闸的阶梯。"],
  sluice: ["轮流报潮的人", "水闸守卫堵在两只手轮之间。每逢涨潮，两只手轮就一齐转动，闸门被两股力死死卡住。", "守卫倒下，你们一前一后转动手轮。门缝张开，里面传来两声几乎叠在一起的呼吸。"],
  tide: ["一人一枚潮印", "双印潮灵从门后升起，一枚印记先落到伙伴身上。墙上的两幅守闸图里，总是一人托住浪头，另一人伸手去够潮核。", "潮灵沉入清水，两枚印记重新轮流明灭。闸底磨损的齿轮上，刻着鸣星钟楼的徽记。"],
  gallery: ["石廊记得脚步", "廊壁让两个人的脚步听起来像一声。石廊巡星兽循声逼近，你们借着回声找到了彼此的位置。", "巡星兽伏下去，回声穿过墙壁，叩响星盘室的空铜管。沿着管道便能找到上楼的阶梯。"],
  quarry: ["铁轨尽头的星石", "沉重的矿车正倒着滑下坡。矿道碎星兽踩在车顶，车厢里装着一块形如钟槌的陨铁。", "矿车终于停稳。你们拨开陨铁，从车尾的维修井爬进星盘室。"],
  orrery: ["缺掉的一拍", "星盘守卫身后，齿轮走两格就顿住。你们在盘上认出镜谷、风塔和潮闸，三处故障竟都落在同一个刻度。", "守卫倒下，铜盘转过缺口。楼上响起两下短钟，第三下却一直拖着，直到脚下的石阶也开始发颤。"],
  bell: ["最后一次交班", "星钟守望者独自扛着两柄钟槌。每到长鸣，它就再也抬不起另一只手。你们迎着短鸣站定，等第三拍一同截住重击。", "守望者缓缓倒下，两柄钟槌停在同一刻度。你们合力扶正钟摆，这一次，两短一长的钟声准时落下。"]
};
const expeditionRevelations = {
  boss: ["breaks", "镜甲裂开一道口子。原来另一人的身影一直藏在甲片背面。"],
  thunder: ["interrupts", "电弧被你们从两端截断，翼龙终于收住翅膀，露出了雷核。"],
  tide: ["sealsOpened", "两枚潮印先后亮起。你们听清了门后的两个声音，潮核就在它们之间。"],
  bell: ["bellsBroken", "两人的合击接住长鸣。钟罩静下来，守望者第一次松开了握紧的槌柄。"]
};

function expeditionEnding(g) {
  if (g.players.every(p=>p.hp===0)) return ["远征受挫", "两位伙伴先后倒下，引路灯也暗了下去。手记停在这场交锋，已经盖下的章节印记仍在。"];
  if (g.expedition.chapter===4 && g.expedition.cleared===3) return ["四章通关", expeditionChronicle[4].camp];
  return ["收队归营", "你们合上手记，把引路灯挂回营门。走过的岔路和已经取得的章节印记，都记在这一次远征里。"];
}

function expeditionJournal(g) {
  const e=g.expedition, chapter=e.chapter||1, entries=[];
  function record(n, progress, current) {
    const story=expeditionChronicle[n], route=progress.route, cleared=current?e.cleared:3;
    const add=(title,body)=>entries.push([n,title,body]);
    add(expeditionChapters[n].name,story.opening);
    story.order.forEach((fixed,i)=>{
      const isFork=!fixed, id=fixed||route, scene=expeditionScenes[id];
      if(isFork && (route || (current && e.screen==="route"))) add(expeditionChapters[n].fork,story.fork);
      if(!scene || (cleared<=i && !(current && e.screen==="battle" && e.stage===i+1)))return;
      add(isFork?expeditionRoutes[id]+" · "+scene[0]:scene[0],scene[1]);
      const clue=expeditionRevelations[id];
      if(clue && progress[clue[0]]>0)add("配合破局",clue[1]);
      if(cleared>i)add("战后",scene[2]);
    });
    if(cleared===3 && n<4)add("营地灯火",story.camp);
  }
  for(const stamp of e.stamps||[])if((stamp.chapter||1)<chapter)record(stamp.chapter||1,stamp,false);
  record(chapter,e,true);
  if(g.phase==="done")entries.push([chapter,...expeditionEnding(g)]);
  return entries;
}

function expeditionStoryMarkup(g) {
  const entries=expeditionJournal(g), [chapter,title,body]=entries.at(-1);
  const chapters=Object.keys(expeditionChronicle).map(Number).filter(n=>entries.some(item=>item[0]===n));
  const e=g.expedition, entering=g.phase==="play" && !e.cleared && (e.screen==="route" || (chapter===1 && e.screen==="battle"));
  return '<section class="exp-story"><small>'+expeditionChapters[chapter].label+' · 行程手记</small><h3>'+title+'</h3>'+
    (entering?'<p>'+expeditionChronicle[chapter].opening+'</p>':'')+'<p>'+body+'</p>'+
    '<details><summary>回看本次远征剧情</summary>'+chapters.map(n=>'<h4>'+expeditionChapters[n].label+' · '+expeditionChapters[n].name+'</h4><ol>'+
      entries.filter(item=>item[0]===n).map(([,heading,line])=>'<li><strong>'+heading+'</strong><p>'+line+'</p></li>').join("")+'</ol>').join("")+'</details></section>';
}
