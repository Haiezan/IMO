"use strict";

// Append entries to preserve the identifiers in saved attempts.
const subjectNames = {math:"数学", en:"英语", zh:"语文", life:"常识"};
const vocabulary = [
  ["apple","苹果"],["book","书本"],["milk","牛奶"],["desk","书桌"],["pencil","铅笔"],
  ["tiger","老虎"],["bird","鸟"],["fish","鱼"],["chair","椅子"],["duck","鸭子"],
  ["water","水"],["bread","面包"],["yellow","黄色"],["green","绿色"],["red","红色"],
  ["nose","鼻子"],["hand","手"],["foot","脚"],["rain","雨"],["sun","太阳"]
];
// Prompt, correct choice, two distractors, explanation.
const chineseChoices = [
 ["量词","一（　）小河","条","张","颗","细长的河流常用量词“条”。"],
 ["量词","一（　）种子","粒","匹","片","细小的颗粒状物体可以用“粒”。"],
 ["量词","一（　）信","封","支","座","书信用“封”计数。"],
 ["量词","一（　）弯月","轮","头","间","月亮常用“轮”来形容。"],
 ["量词","一（　）彩虹","道","件","本","弧形的彩虹可以用“道”。"],
 ["量词","一（　）帆船","艘","幅","朵","船只用“艘”计数。"],
 ["语境辨词","春雨过后，小草从土里（　）出来。","钻","飘","游","“钻”写出了小草破土而出的动作。"],
 ["语境辨词","奶奶把信纸轻轻（　）进信封。","装","捧","挑","信纸被放入信封，可以说“装进”。"],
 ["语境辨词","风停了，湖面恢复了（　）。","平静","安静地","冷静","“平静”可以形容没有风浪的湖面。"],
 ["语境辨词","我们在路口（　）绿灯亮起。","等待","招待","接待","等某件事情发生用“等待”。"],
 ["语境辨词","上课铃响了，同学们（　）走进教室。","陆续","连续剧","延续","“陆续”表示前后相继。"],
 ["语境辨词","清晨，荷叶上（　）着几颗露珠。","滚动","奔跑","挥动","圆圆的露珠可以在叶面滚动。"],
 ["阅读理解","小青先洗米，再把米倒进锅里。她先做什么？","洗米","倒米","盖锅","“先”提示了第一步。"],
 ["阅读理解","雨停后，树叶还在滴水。此时天气怎样？","雨已经停了","正下大雨","正在下雪","首句的“雨停后”交代了天气。"],
 ["阅读理解","弟弟怕小鸟受惊，放轻了脚步。他为什么轻轻走？","怕惊动小鸟","鞋底破了","正在比赛","文中直接说明了放轻脚步的原因。"],
 ["阅读理解","操场上只剩小林，他把最后一把椅子搬回教室。谁最后离开操场？","小林","老师","全班同学一起","“只剩小林”说明其他人已经离开。"],
 ["阅读理解","铃响之前，乐乐已经坐好。哪件事先发生？","乐乐坐好","铃响","两件事同时发生","“之前”和“已经”交代了先后。"],
 ["阅读理解","风把帽子吹到了树下，小敏连忙跑过去。她最可能要做什么？","捡帽子","摘树叶","去买帽子","帽子刚被吹走，跑过去和捡帽子相呼应。"],
 ["阅读理解","花盆里的土干了，小凡提来水壶。他发现了什么？","盆土干了","花盆碎了","水壶空了","第一句直接写出了观察结果。"],
 ["阅读理解","大家都在找钥匙。忽然，爸爸从口袋里摸出了它。“它”指什么？","钥匙","口袋","爸爸","被寻找并被摸出来的物件是钥匙。"]
];
const lifeChoices = [
 ["方向","面向北，向右转四分之一圈后面向哪里？","东","西","南","从北顺时针转四分之一圈是东。"],
 ["方向","地图上标明上北下南，左边是哪方？","西","东","北","上北下南的地图左西右东。"],
 ["方向","小明向东走到学校，沿原路回家要向哪里走？","西","北","南","原路返回的方向与去时相反。"],
 ["方向","图例中蓝线代表河流，蓝线对应什么？","河流","道路","山峰","读图时按图例解释符号。"],
 ["方向","站在学校南门面向北，学校北门在哪个方向？","前方","左方","后方","北门位于南门的北面。"],
 ["自然观察","晴天里把一杯水放进冰箱冷冻室足够久，水通常会怎样？","结冰","变成盐","沸腾","水冷却到冰点以下可以凝固。"],
 ["自然观察","哪一种动物在幼年一般叫蝌蚪？","青蛙","金鱼","蜻蜓","蝌蚪是蛙类的幼体。"],
 ["自然观察","记录一周气温适合用什么工具？","温度计","卷尺","天平","温度计测量温度。"],
 ["自然观察","观察同一棵树的季节变化，哪种记录更有帮助？","在同一地点定期拍照","每天换一棵树","只记树的名字","固定对象和地点更容易比较变化。"],
 ["自然观察","比较两盆同种植物受光多少的影响，应改变哪项？","光照时间","花盆和浇水量一起变","植物种类","只改变要研究的条件，便于比较。"],
 ["自然观察","窗边地面上的影子需要什么条件？","光被物体挡住","物体发出声音","地面是湿的","物体挡住光，在后方形成影子。"],
 ["自然观察","冰块在室温下慢慢变成什么？","液态水","沙子","玻璃","冰融化后成为液态水。"],
 ["自然观察","风向标主要帮助观察什么？","风向","气温","降雨量","风向标能指示风的方向。"],
 ["生活常识","在图书馆借走一本书前应做什么？","办理借阅","撕下书签页","直接带回家","办理借阅才能记录借出和归还。"],
 ["生活常识","洗手后发现水龙头还在流水，应怎样做？","关紧水龙头","打开旁边的水龙头","等水自己停","及时关水可以减少浪费。"],
 ["生活常识","在公交车上捡到别人遗落的书包，可以怎么做？","交给司机或工作人员","带回家使用","扔出车窗","工作人员可协助联系失主。"],
 ["生活常识","查一本书中某章从哪一页开始，先看哪里？","目录","封底价格","出版社地址","目录列出章节及起始页码。"],
 ["生活常识","到陌生展馆想找出口，先找哪种信息？","出口指示牌","商品价格牌","展品编号","出口指示牌标出离开的方向。"],
 ["生活常识","需要知道明天学校活动几点开始，先查看什么？","学校活动通知","去年的照片","同学的猜测","本次活动通知给出时间安排。"],
 ["生活常识","观察种子发芽，怎样记录最方便比较？","每天记日期和变化","只写今天很开心","只记花盆颜色","日期和变化能组成可比较的观察记录。"]
];
function subjectCatalog(grade, subject) {
  if(subject==="math")return expandMath(grade);
  const list = [];
  function add(code, item) {
    list.push({...item, subject, grade, basic:true, difficulty:0, num:list.length+1,
      id:"basic-"+subject+"-"+grade+"-"+code});
  }
  function addWord([word,meaning],i){
    const end=Math.min(3,word.length-1), missing=word.slice(1,end);
    add("gap"+i,{kind:"gap",topic:"单词补全",text:meaning+"　"+word[0]+"＿".repeat(missing.length)+word.slice(end),
      answer:missing,word,hint:"只填写横线处的字母。",explanation:meaning+"写作 "+word+"。"});
    add("spell"+i,{kind:"spell",topic:"看义默写",text:"写出“"+meaning+"”对应的英语单词。",answer:word,word,hint:"回想读音，依次写出字母。"});
    add("listen"+i,{kind:"listen",topic:"听音写词",text:"听单词，写出完整拼写。",meaning,answer:word,word,hint:"可以重播单词。"});
  }
  if(subject==="en" && grade===3)vocabulary.forEach(addWord);
  const choices=grade>=3 && grade<=5 && (subject==="zh"?chineseChoices:subject==="life"?lifeChoices:null);
  function addChoice(prefix,[topic,text,answer,b,c,explanation],i){
    // Mix expanded positions independently of template strides.
    const rotation=prefix==="choice" || prefix==="course" ? (i*7+1)%3 : (Math.imul(i+1,2654435761)>>>16)%3;
    const options=[answer,b,c]; options.push(...options.splice(0,rotation));
    add(prefix+i,{kind:"choice",topic,text,options,answer,diagram:text.startsWith("读下面的街区示意图")?"street":null,explanation,hint:"仔细读题，再比较三个选项。"});
  }
  if(choices)choices.forEach((row,i)=>addChoice("choice",row,i));
  if(subject==="zh" && grade<=2) handwritingCharacters.forEach(([char,clue],i)=>{
    for(const [mode,topic] of [["trace","描红"],["copy","临写"],["write","独写"]])
      add(mode+i,{kind:"ink",mode,topic,text:topic+" · "+clue,answer:char,hint:"观察字的中心、大小和笔画间距。"});
  });
  curriculumRows(grade,subject).forEach((row,i)=>addChoice("course",row,i));
  const expand={en:expandEn,zh:expandZh,life:expandLife}[subject];
  if(expand)expand(grade).forEach((row,i)=>addChoice("more",row,i));
  if(subject==="zh")expandZhSkills(grade).forEach((row,i)=>addChoice("skill",row,i));
  if(subject==="en" && grade===3)extraVocabulary().forEach((word,i)=>addWord(word,vocabulary.length+i));
  return list;
}
const subjectBanks = new Map();
const subjectIds = new Map();
function subjectBank(grade,subject) {
  const key=grade+"-"+subject;
  if(!subjectBanks.has(key)){
    const items=subjectCatalog(grade,subject);
    for(const q of items)subjectIds.set(q.id,q);
    subjectBanks.set(key,items);
  }
  return subjectBanks.get(key);
}
function subjectQuestion(id) {
  const match=/^basic-(math|en|zh|life)-([1-8])-([a-z]+\d+)$/.exec(id);
  if(!match)return null;
  subjectBank(+match[2],match[1]);
  return subjectIds.get(id);
}
