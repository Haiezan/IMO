// No application state here. A lesson is a template for a seeded prompt stream.
const alphabet = "abcdefghijklmnopqrstuvwxyz";
const left = "qwertasdfgzxcvb";
const right = "yuiophjklnm";
const drill = (name, text, kind = "keys") => ({
  name, prompts: text.split("|").map(text => ({text, kind}))
});
const words = (name, text) => ({
  name, prompts: text.split(" ").map(entry => {
    const [text, meaning, image] = entry.split("/");
    return {text, meaning, image, kind:"word"};
  })
});
const pinyin = (name, pairs) => ({
  name, prompts: pairs.split("|").map(entry => {
    const [meaning, text] = entry.split("/");
    // Mixed drills switch from lowercase pinyin to an English sentence.
    return {text, meaning, kind:"pinyin", englishFrom:text.search(/[A-Z]/)};
  })
});

export const stages = [
  ["认识键盘", [
    {name:"食指定位 · F 和 J", range:"fj"},
    drill("基准行 · 左右手","asdf|jkl|fdsa|lkj|asf|jlk|fjdk|slaj"),
    drill("上排、下排与全键盘","qwer|tyuiop|zxcvb|nm|ytrewq|poiuy|mnbvcxz|asdfg|hjkl|qaz|wsx|edc|rfv|tgb|yhn|ujm|ik|ol|p")
  ]],
  ["字母组合", [
    drill("双键与三键","as|ef|in|ok|op|me|at|it|we|go|for|and|are|was|out|you"),
    drill("同手与交替","red|saw|dew|try|joy|ill|pin|low|fun|kid|run|sky|lap|mix"),
    drill("常见组合","th|sh|ch|wh|ck|ng|ing|tion|est|ter|ea|oo|ee|qu|ou|ai")
  ]],
  ["简单单词", [
    words("短词与动物","cat/猫/🐈 dog/狗/🐕 ant/蚂蚁/🐜 cow/奶牛/🐄 duck/鸭子/🦆 pig/猪/🐖 bee/蜜蜂/🐝 bird/鸟/🐦 fish/鱼/🐟 ox/公牛/🐂"),
    words("水果、颜色和数字","apple/苹果/🍎 pear/梨/🍐 plum/李子 red/红色/🟥 blue/蓝色/🟦 gold/金色/🟨 pink/粉色/🌸 one/一/1️⃣ two/二/2️⃣ three/三/3️⃣ four/四/4️⃣ six/六/6️⃣ ten/十/🔟"),
    words("家人与文具","dad/爸爸/👨 mum/妈妈/👩 baby/婴儿/👶 aunt/阿姨 uncle/叔叔 book/书/📘 pen/钢笔/🖊️ bag/书包/🎒 desk/课桌 ruler/尺子/📏")
  ]],
  ["进阶单词", [
    words("校园生活","school/学校/🏫 pencil/铅笔/✏️ eraser/橡皮 teacher/教师/🧑‍🏫 student/学生/🧑‍🎓 library/图书馆/📚 class/班级 lesson/课 science/科学/🔬"),
    words("动作和描述","climb/攀爬/🧗 dance/跳舞/💃 write/书写/✍️ listen/听/👂 follow/跟随 smile/微笑/🙂 sunny/晴朗的/☀️ happy/开心的/😃 little/小的 strong/强壮的/💪 hungry/饥饿的"),
    words("多音节与易错词","rabbit/兔子/🐇 banana/香蕉/🍌 orange/橙子/🍊 window/窗户/🪟 friend/朋友 people/人们 because/因为 answer/答案 yellow/黄色/🟨 Tuesday/星期二 morning/早晨/🌅")
  ]],
  ["英文短语", [
    drill("打招呼","good morning|good afternoon|good night|thank you|see you soon|nice to meet you","phrase"),
    drill("校园搭配","go to school|open the book|read a story|write your name|listen to music|draw a picture","phrase"),
    drill("生活表达","play football|ride a bike|fly a kite|have some water|wash your hands|on my way home","phrase")
  ]],
  ["句子和对话", [
    drill("大写开头","My bag is blue.|I like apples.|She can swim.|We run in the park.|It is a sunny day.","sentence"),
    drill("问答与标点","How are you?|I'm fine, thanks.|Can you help me?|Yes, I can!|Where is my hat?|It is on your desk.","sentence"),
    drill("日常对话","Hello, Ben! What's in your bag?|It's a map of our city.|Let's meet at the school gate.|Please wait for me, Mia!","sentence")
  ]],
  ["数字和符号", [
    drill("数字键","12345|67890|2026|1379|8642|10001|30506|62017"),
    drill("标点与 Shift","!?|A+B=C|10:30|#1!|20%|A&B|a@b|5*6|$12.50|(yes)|high-five|go_go|Wow!"),
    drill("混合编码","Bus No. 28|Room 4B|Team-A12|Code: G7!|50% + 50% = 100%|Mon, 8:45|Box #16","sentence")
  ]],
  ["中文拼音", [
    drill("声母与韵母","bpmf|dtnl|gkh|jqx|zh|ch|sh|r|zcs|yw|aoe|iuv|ai|ei|ui|ao|ou|iu|ie|ve|er|an|en|in|un|vn|ang|eng|ing|ong","pinyin"),
    drill("整体认读音节","zhi|chi|shi|ri|zi|ci|si|yi|wu|yu|ye|yue|yuan|yin|yun|ying","pinyin"),
    pinyin("汉字与词语","家/jia|树/shu|云/yun|雪/xue|学校/xue xiao|朋友/peng you|小鸟/xiao niao|公园/gong yuan|快乐/kuai le|绿叶/lv ye")
  ]],
  ["综合挑战", [
    drill("长句接力","When the traffic light turns green, we can cross the road together.|My friend has a new red bike, and we ride to the park every Sunday.","sentence"),
    drill("短文与耐力","A blue bag sits on a bench. Who left it here? I open the front pocket and find a name card.|It starts to snow. We share a warm drink and watch the white hills shine in the morning light.","sentence"),
    pinyin("拼音、英语与数字","你好！It is 8:30./ni hao! It is 8:30.|加油！Only 12 m to go!/jia you! Only 12 m to go!|小心！Turn left at Gate 3./xiao xin! Turn left at Gate 3.|早上好，Class 2!/zao shang hao, Class 2!")
  ]]
].map(([name, lessons], i) => ({
  id:i+1, name, lessons:lessons.map((l, j) => ({id:j+1, ...l}))
}));

export const goalFor = stage => 20 + (stage-1)*3;
export const challenges = [
  ["","常规追逐","正确输入加速，错键后在原位重试。"],
  ["words","单词挑战","60 秒内输入至少 5 个单词，追上背包客。"],
  ["clean","无误挑战","全程不能按错一次。"],
  ["timed","限时追捕","30 秒内追上背包客。"],
  ["extreme","极限逃脱","只有 8 米领先，逃到终点或坚持到时间结束。"],
  ["combo","连击挑战","在时限内达成 20 连击。"],
  ["left","左手训练","只练左手负责的字母。"],
  ["right","右手训练","只练右手负责的字母。"],
  ["weak","弱键专练","集中训练最容易按错的键位。"],
  ["review","英语复习","练习从教材中选出的英语词句。"],
  ["boss","追风队长","追上节奏多变的高手。"],
  ["record","超越自我","45 秒内超过历史最佳 WPM，至少按对 20 键，准确率达到 80%。"]
].map(([id,name,description]) => ({id,name,description}));

// Chapter scenes and beats are data, independent of the renderer.
const chapters = [
  ["警察训练营","city","clear","第一封快递","背包客误取了训练营的蓝色邮包。用 F 和 J 追上他！","口令接力","换你保管邮包。沿着训练路线把它送去街口。"],
  ["街头追捕","city","rain","斑马线索","路口发现一张遗落的地图，追上背包客把它还给他。","雨中传信","雨滴落下，在巡逻队赶来前将地图送至公园。"],
  ["公园大追踪","park","clear","谁的脚印","小鸭叼走了线索卡，背包客正往喷泉赶。","草地接力","输入 4 个单词，照着卡片上的地图前往商业街。"],
  ["商业街危机","city","night","橱窗谜题","背包客看懂了霓虹灯的提示，跟紧他的脚步。","末班快递","输入 4 个单词，在森林入口关闭前逃脱。"],
  ["森林追逐","forest","wind","木桥风声","风从林间吹来，追上拿着路标的背包客。","树屋信号","输入 2 条短语，跟随灯光去雪山脚下。"],
  ["雪山行动","snow","snow","雪地印章","盖着雪花印章的便签指向山顶。","滑雪邮路","输入 2 个句子，沿冰面滑行抵达避风站。"],
  ["沙漠追踪","desert","dust","绿洲编号","用数字解开包裹标签上的车站编号。","逆风出发","沙尘遮住了远方，沿路牌前往未来城市。"],
  ["未来城市","future","night","拼音电波","接收拼音信号，追踪带着包裹的背包客。","星灯指路","地址终于清晰了，穿过霓虹街区去找失主。"],
  ["终极追捕","future","clear","最后一公里","送件队集合！带着蓝色邮包跑向终点。","追风队长","追上队长，把邮包送回失主手中，完成失物快递。"]
];

export const levels = chapters.flatMap(([chapter,map,weather,...beats], i) =>
  [0,1].map(j => {
    const level = i*2+j+1;
    return {
      level, chapter, name:beats[j*2], story:beats[j*2+1],
      quota:({6:4,8:4,10:2,12:2})[level] || 0,
      stage:i+1, lesson:j ? 3 : 1, role:(i===8 ? !j : j) ? "thief" : "police",
      map, weather, duration:60+i*3, distance:85+i*20+j*10,
      items:level>2, obstacles:level>4, challenge:level===18 ? "boss" : ""
    };
  })
);
export function settingsFor(options = {}) {
  const config = {
    mode:"chase", role:"police", stage:1, lesson:1, level:1, map:"city", weather:"clear",
    difficulty:"auto", challenge:"", cue:"copy", inputMode:"keyboard", duration:60, distance:120, ...options
  };
  // A previous fast keyboard run should not make the introductory touch lesson harder.
  if (config.challenge==="words") return {
    ...config, mode:"chase", role:"police", cue:"copy", stage:3,
    lesson:[1,2,3].includes(config.lesson) ? config.lesson : 1,
    duration:60, distance:90, quota:5, difficulty:1,
    prompts:null, range:"", book:"", obstacles:false, items:false
  };
  if (config.mode==="story") {
    Object.assign(config, levels[config.level-1], {cue:"copy", prompts:null, range:""});
  } else if (config.mode==="test") {
    Object.assign(config, {duration:30, challenge:"", cue:"copy", prompts:null, range:"", obstacles:false, items:false});
  } else if (config.mode==="race") {
    if (![100,200,400].includes(options.distance)) config.distance=100;
    config.duration=Math.max(config.duration,config.distance*1.5);
  } else if (config.mode==="training") {
    Object.assign(config,{duration:90, challenge:"", cue:"copy", prompts:null, range:"", obstacles:false, items:false});
  } else if (config.mode==="escape" || config.mode==="chase") {
    config.role=config.mode==="escape" ? "thief" : "police";
  }
  if (config.challenge==="timed") Object.assign(config,{duration:30,role:"police",items:false});
  if (config.challenge==="extreme") config.role="thief";
  if (config.challenge==="boss") config.role="police";
  if (config.challenge==="record") config.duration=45;
  if (!config.duration && config.mode!=="practice") config.duration=60;
  config.obstacles ??= config.stage>=3;
  config.items ??= config.mode!=="training";
  return config;
}

const assessment = [
  "fjdk", "ask", "thin", "garden", "go to school", "Are you ready?", "Class 2 starts at 8:30.",
  "ni hao, team!", "Can we get to the city park before the sun goes down?"
].map((text,i)=>({text,kind:i<2 ? "keys" : i===7 ? "pinyin" : "sentence"}));

export function normalizeText(text) {
  return String(text).normalize("NFKC").replace(/[’‘]/g,"'").replace(/[“”]/g,'"')
    .replace(/[—–]/g,"-").replace(/\s+/g," ").trim();
}

// A shuffle bag gives each prompt a turn. Mistakes add one extra copy next lap.
export function promptStream(config, random) {
  const weakKeys=String(config.weak || "");
  const weak = new Set(config.challenge==="words" ? weakKeys.toLowerCase() : weakKeys);
  const lesson = stages[config.stage-1].lessons[config.lesson-1];
  const focused = {left,right,weak:[...weak].join("") || "bvdp"}[config.challenge];
  let range = focused || (config.prompts?.length ? "" : config.range);
  let pool = (config.prompts || []).map(p => ({kind:"word", ...p, text:normalizeText(p.text || "")}))
    .filter(p => /^[ -~]+$/.test(p.text));
  if (!pool.length && !range) {
    range=lesson.range;
    pool=lesson.prompts || [];
  }
  if (config.mode==="test") {
    let i=0;
    return () => assessment[(i++) % assessment.length];
  }
  if (range) {
    const chars = [...range].filter(c => /^[ -~]$/.test(c));
    pool=(chars.length ? chars : [...alphabet]).map(text => ({text,kind:"keys"}));
  }
  let bag=[], previous;
  const due=pool.filter(p=>p.due);
  function draw() {
    if (!bag.length) {
      bag=pool.slice();
      for (const prompt of pool) {
        if (prompt.due || [...prompt.text].some(c=>weak.has(c))) bag.push(prompt);
      }
      for (let i=bag.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1));
        [bag[i],bag[j]]=[bag[j],bag[i]];
      }
      // Keep the early draw advantage of weak-key words but require different words.
      if (config.challenge==="words") bag=[...new Set(bag.reverse())].reverse();
      // Start a short textbook session with something that actually needs review.
      if (!previous && due.length) {
        const j=bag.indexOf(due[Math.floor(random()*due.length)]);
        [bag[j],bag[bag.length-1]]=[bag.at(-1),bag[j]];
      }
    }
    if (!range && previous===bag.at(-1) && bag.length>1) {
      const j=bag.findIndex(p=>p!==previous);
      if (j>=0) [bag[j],bag[bag.length-1]]=[bag[bag.length-1],bag[j]];
    }
    previous=bag.pop();
    return previous;
  }
  return missed => {
    if (missed) weak.add(missed);
    if (!range) return draw();
    return {text:Array.from({length:8},()=>draw().text).join(""),kind:"keys"};
  };
}
