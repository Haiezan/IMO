"use strict";

// Version 1. Row positions are permanent question IDs. Keep the tables, offsets and
// loop order fixed; add future batches after these rows (never inside these loops).
// Original practice based on the themes in the 2022 MOE English curriculum.
function expandEn(grade) {
  const rows = [];
  const add = (...row) => rows.push(row);
  const table = data => data.trim().split("\n").map(line => line.trim().split("|"));
  const at = (list, index) => list[index % list.length];
  const capital = word => word[0].toUpperCase() + word.slice(1);

  if (grade <= 2) {
    // Only count nouns with an unambiguous icon. Specify irregular plurals.
    const pictures = table(grade === 1 ? `
🐱|cat|猫
🐶|dog|狗
🐰|rabbit|兔子
🐼|panda|熊猫
🐮|cow|奶牛
🐷|pig|猪
🐴|horse|马
🐸|frog|青蛙
🐦|bird|鸟
🐟|fish|鱼
🐝|bee|蜜蜂
🐭|mouse|老鼠
🐒|monkey|猴子
🦁|lion|狮子
🍎|apple|苹果
🍌|banana|香蕉
🍐|pear|梨
🍑|peach|桃子
🍋|lemon|柠檬
🥚|egg|鸡蛋
🎂|cake|蛋糕
🥕|carrot|胡萝卜
🌳|tree|树
🌷|flower|花
⭐|star|星星
🌙|moon|月亮
☀️|sun|太阳
❤️|heart|爱心
👂|ear|耳朵
👁️|eye|眼睛
👃|nose|鼻子
👄|mouth|嘴巴
🦶|foot|脚
👒|hat|帽子
👟|shoe|鞋
🎒|bag|书包
📘|book|书
🖊️|pen|笔
📏|ruler|尺子
⚽|ball|球
🪁|kite|风筝
🚗|car|汽车
🚌|bus|公交车
🏠|house|房子` : `
🐯|tiger|老虎
🐘|elephant|大象
🦒|giraffe|长颈鹿
🦓|zebra|斑马
🐻|bear|熊
🦊|fox|狐狸|foxes
🐑|sheep|绵羊|sheep
🐐|goat|山羊
🦆|duck|鸭子
🐔|chicken|鸡
🐍|snake|蛇
🐢|turtle|乌龟
🐜|ant|蚂蚁
🦋|butterfly|蝴蝶|butterflies
🐧|penguin|企鹅
🐬|dolphin|海豚
🐳|whale|鲸
🍊|orange|橙子
🍓|strawberry|草莓|strawberries
🍉|watermelon|西瓜
🍅|tomato|番茄|tomatoes
🥔|potato|土豆|potatoes
🍪|cookie|饼干
🥪|sandwich|三明治|sandwiches
🍔|burger|汉堡
🥄|spoon|勺子
🍴|fork|餐叉
☁️|cloud|云
🌈|rainbow|彩虹
🍂|leaf|树叶|leaves
🖐️|hand|手
🦷|tooth|牙齿|teeth
👗|dress|连衣裙|dresses
👕|shirt|衬衫
🧥|coat|外套
✏️|pencil|铅笔
🪑|chair|椅子
🛏️|bed|床
🚪|door|门
🔑|key|钥匙
🕒|clock|钟
🚲|bike|自行车
🚆|train|火车
✈️|plane|飞机`);
    const colours = [["red","红色"], ["blue","蓝色"], ["green","绿色"], ["yellow","黄色"],
      ["white","白色"], ["black","黑色"], ["pink","粉色"], ["brown","棕色"]];
    const numbers = ["two","three","four","five","six","seven","eight","nine","ten"];

    pictures.forEach(([icon, word, meaning, plural = word+"s"], i) => {
      const [, other, otherMeaning, otherPlural = other+"s"] = at(pictures, i+13);
      const [, third, thirdMeaning] = at(pictures, i+27);
      const note = word+" 是“"+meaning+"”。";
      const pairNote = note+other+" 是“"+otherMeaning+"”。";
      const caps = word.toUpperCase();
      const pos = grade === 1 ? 0 : word.length-1;
      const label = grade === 1 ? "开头" : "结尾";
      const letter = word[pos];
      const abc = "abcdefghijklmnopqrstuvwxyz";
      const next = offset => at(abc, abc.indexOf(letter)+offset);
      add("字母辨认", word+"（"+meaning+"）"+label+"的字母写成大写是什么？",
        letter.toUpperCase(), next(1).toUpperCase(), next(25).toUpperCase(), letter+" 的大写是 "+letter.toUpperCase()+"。");
      add("字母辨认", "哪张小写卡和 "+caps+" 配成一对？", word, other, third, caps+" 的小写是 "+word+"。"+note);
      const middle = 1+i%(word.length-2);
      const missing = word[middle];
      add("字母辨认", "照着 "+caps+" 补上小写字母。\n\n"+word.slice(0,middle)+"□"+word.slice(middle+1),
        missing, at(abc,abc.indexOf(missing)+3), at(abc,abc.indexOf(missing)+19),
        caps[middle]+" 对应 "+missing+"，补全后是 "+word+"。");

      // The reader voices a generic prompt for this topic. Read the icons left to right.
      for (const offset of [1, 7, 19]) {
        const [nextIcon, nextWord, nextMeaning] = at(pictures, i+offset);
        add("看图选词", icon+" "+nextIcon+"　按从左到右的顺序选词。",
          word+", "+nextWord, nextWord+", "+word, (i%2 ? word+", "+third : third+", "+nextWord),
          note+nextWord+" 是“"+nextMeaning+"”。");
      }

      const [colour, paint] = at(colours,i);
      const [another, paint2] = at(colours,i+3);
      add("词组理解", "给贴纸涂色。Colour the "+word+" "+colour+".", "把"+meaning+"涂成"+paint,
        "把"+meaning+"涂成"+paint2, "把"+otherMeaning+"涂成"+paint, note+colour+" 表示"+paint+"。");
      add("词组理解", "要找画着"+paint2+meaning+"的卡片，选哪个词组？",
        another+" "+word, colour+" "+word, another+" "+other, "颜色放在事物前面。"+another+" 是"+paint2+"。"+note);
      if (grade === 1) {
        const [size, size2, cn, cn2] = i%2 ? ["big","small","大","小"] : ["small","big","小","大"];
        add("词组理解", "哪张图画的是 a "+size+" "+word+"？",
          cn+meaning, cn2+meaning, cn+otherMeaning, size+" 表示“"+cn+"”。"+note);
        add("词组理解", "画一对贴纸，先画"+cn2+meaning+"，再画"+cn+otherMeaning+"。选哪组？",
          size2+" "+word+", "+size+" "+other, size+" "+word+", "+size2+" "+other,
          size2+" "+word+", "+size+" "+third, "big 表示大，small 表示小。"+pairNote);
      } else {
        const count = i%numbers.length, more = (count+2)%numbers.length;
        add("词组理解", "哪张卡上画了 "+numbers[count]+" "+plural+"？",
          meaning+" × "+(count+2), meaning+" × "+(more+2), otherMeaning+" × "+(count+2),
          numbers[count]+" 表示 "+(count+2)+"，"+plural+" 是 "+word+" 的复数形式。");
        add("词组理解", "贴纸清单上写着“"+meaning+" × "+(more+2)+"”，英语怎么写？",
          numbers[more]+" "+plural, numbers[count]+" "+plural, numbers[more]+" "+otherPlural,
          (more+2)+" 用 "+numbers[more]+"，"+word+" 的复数形式是 "+plural+"。");
      }

      const first = i%2 === 0;
      const actions = grade === 1 ? ["Touch","Find"] : ["Circle","Draw"];
      const verb = at(actions, Math.floor(i/2));
      add("听读指令", "玩图卡。"+verb+" the "+word+". Then "+verb.toLowerCase()+" the "+other+".\n\n"
        +(first ? "第一步" : "第二步")+"用哪张图？", first ? meaning : otherMeaning,
        first ? otherMeaning : meaning, thirdMeaning, "Then 是“然后”。"+pairNote);
      const selected = at([word,other,third],i);
      const positions = ["左边","中间","右边"];
      add("听读指令", "从左到右摆图卡。"+meaning+" → "+otherMeaning+" → "+thirdMeaning+"。\n\nPoint to the "+selected+". 指哪张？",
        at(positions,i), at(positions,i+1), at(positions,i+2),
        "Point to 表示“指向”。"+selected+" 是"+at([meaning,otherMeaning,thirdMeaning],i)+"。");
      if (grade === 1) {
        add("听读指令", "画图。Draw a "+colour+" "+word+" and a "+another+" "+third+".\n\n"+paint2+"用来画什么？",
          thirdMeaning, meaning, otherMeaning, another+" "+third+" 表示"+paint2+"的"+thirdMeaning+"。");
      } else {
        const direction = first ? "above" : "below";
        add("听读指令", "摆贴纸。Put the "+word+" "+direction+" the "+third+".\n\n哪张贴纸在上面？",
          first ? meaning : thirdMeaning, first ? thirdMeaning : meaning, otherMeaning,
          "above 是“在上方”，below 是“在下方”。"+note+third+" 是“"+thirdMeaning+"”。");
      }
    });

    const phrases = table(grade === 1 ? `
Hello!|你好！
Good morning!|早上好！
Good afternoon!|下午好！
Good evening!|晚上好！
Good night!|晚安！
Goodbye!|再见！
Thank you.|谢谢你。
You're welcome.|不客气。
I'm sorry.|对不起。
That's OK.|没关系。
How are you?|你好吗？
I'm fine.|我很好。
What's your name?|你叫什么名字？
This is my mum.|这是我妈妈。
This is my dad.|这是我爸爸。
Happy birthday!|生日快乐！
Happy New Year!|新年快乐！
Welcome!|欢迎！
Come in, please.|请进。
Sit down, please.|请坐下。
Stand up, please.|请站起来。
Look at me.|看着我。
Let's play!|我们一起玩吧！
Well done!|做得好！` : `
Nice to meet you.|很高兴认识你。
See you tomorrow.|明天见。
How old are you?|你几岁了？
Where are you from?|你来自哪里？
Who is she?|她是谁？
This is my friend.|这是我的朋友。
Are you ready?|你准备好了吗？
I am thirsty.|我渴了。
I am hungry.|我饿了。
I feel happy.|我感到很高兴。
It's my turn.|轮到我了。
Can I try?|我能试试吗？
May I come in?|我可以进来吗？
Can you help me?|你能帮我吗？
Here you are.|给你。
No, thank you.|不用了，谢谢。
Wait for me, please.|请等我。
Be careful!|小心！
Come with me.|跟我来。
Let's go home.|我们回家吧。
Please line up.|请排好队。
Open your book.|打开你的书。
Close your eyes.|闭上你的眼睛。
Have a nice day!|祝你今天愉快！`);
    phrases.forEach(([en, zh], i) => {
      const [en2, zh2] = at(phrases, i+5);
      const [en3, zh3] = at(phrases, i+9);
      const explanation = en+" 意思是“"+zh+"”";
      add("日常问候", "想说“"+zh+"”用哪一句？", en, en2, en3, explanation);
      add("日常问候", en+" 这句话是什么意思？", zh, zh2, zh3, explanation);
    });
    return rows;
  }
  // Phrases contain no person-dependent pronouns. Store the four verb
  // forms explicitly so spelling changes and irregular verbs survive reuse.
  function activities(data) {
    return table(data).map(([forms, tail, zh]) => {
      const [base, singular, progressive, past] = forms.split(" ");
      return {base, singular, progressive, past, tail, zh, phrase:base+" "+tail};
    });
  }
  const everyday = activities(`
read reads reading read|a story|读故事
write writes writing wrote|a letter|写信
tell tells telling told|a joke|讲笑话
draw draws drawing drew|a face|画一张脸
play plays playing played|chess|下国际象棋
sing sings singing sang|a song|唱歌
make makes making made|a kite|做风筝
fly flies flying flew|a kite|放风筝
ride rides riding rode|a bike|骑自行车
play plays playing played|the piano|弹钢琴
kick kicks kicking kicked|a ball|踢球
throw throws throwing threw|a ball|扔球
catch catches catching caught|a ball|接球
play plays playing played|tennis|打网球
skip skips skipping skipped|rope|跳绳
swim swims swimming swam|in the pool|在泳池里游泳
feed feeds feeding fed|the cat|喂猫
walk walks walking walked|the dog|遛狗
wash washes washing washed|the car|洗车
clean cleans cleaning cleaned|the kitchen|打扫厨房
sweep sweeps sweeping swept|the floor|扫地
wipe wipes wiping wiped|the table|擦桌子
water waters watering watered|the flowers|给花浇水
plant plants planting planted|a tree|种树
cook cooks cooking cooked|rice|煮米饭
bake bakes baking baked|bread|烤面包
peel peels peeling peeled|an apple|削苹果皮
make makes making made|soup|做汤
mix mixes mixing mixed|the colours|调色
pack packs packing packed|a bag|收拾背包
fold folds folding folded|the clothes|叠衣服
open opens opening opened|the window|开窗
build builds building built|a snowman|堆雪人
climb climbs climbing climbed|a hill|爬小山
take takes taking took|photos|拍照
pick picks picking picked|strawberries|摘草莓
count counts counting counted|the stars|数星星
draw draws drawing drew|a map|画地图
carry carries carrying carried|a box|搬箱子
paint paints painting painted|a wall|刷墙
show shows showing showed|a visitor around|带客人参观
buy buys buying bought|a ticket|买票
take takes taking took|the bus|坐公交车
use uses using used|a computer|使用电脑
answer answers answering answered|a question|回答问题
say says saying said|hello in English|用英语打招呼
spell spells spelling spelled|a word|拼写一个单词
write writes writing wrote|a poem|写诗`);

  if (grade <= 5) {
    const match = "词句搭配", talk = "情景对话", read = "短句理解";
    const days = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    everyday.forEach((a, i) => {
      const b = at(everyday,i+grade+1), c = at(everyday,i+grade+11);
      const note = a.phrase+" 是“"+a.zh+"”。";
      const positive = i%2 === 0;
      const day = at(days, i), day2 = at(days, i+grade);
      const [prefix, cn, grammar, correct, wrong, rule] = {
        3:["I can ", "我会", "Can you ", a.base, a.progressive, "can 后面用动词原形。"],
        4:["I want to ", "我想", "Look! My sister is ", a.progressive, a.base, "is 加动词的 -ing 形式表示正在做的事。"],
        5:["I am going to ", "我打算", "Yesterday my brother ", a.past, a.progressive, "Yesterday 表示昨天，叙述做过的事用过去式。"]
      }[grade];
      add(match, "“"+cn+a.zh+"。”\n\n"+prefix+"___.", a.phrase, b.phrase, c.phrase, note);
      add(match, "要表达“"+a.zh+"”，如何填空？\n\n"+grammar+"___ "+a.tail+(grade===3?"?":"."),
        correct, a.singular, wrong, rule+note+"此处用 "+correct+"。");

      if (grade === 3) {
        add(talk, "Can you "+a.phrase+"?\n\n你"+(positive?"会":"不会")+"，怎么回答？",
          positive?"Yes, I can.":"No, I can't.", positive?"No, I can't.":"Yes, I can.", "Yes, he can.",
          "问的是你会不会"+a.zh+"。回答自己会用 I can，不会用 I can't。");
        add(talk, "想邀请朋友一起"+a.zh+"，应该怎么说？",
          "Let's "+a.phrase+".", "Let's "+b.phrase+".", "Don't "+a.phrase+".",
          "Let's 加动词原形，可以邀请别人一起做一件事。"+note);
        const one = positive ? "can" : "can't", two = positive ? "can't" : "can";
        add(read, "I "+one+" "+a.phrase+". I "+two+" "+b.phrase+".\n\n我会做哪件事？",
          positive?a.zh:b.zh, positive?b.zh:a.zh, c.zh,
          "can 是会，can't 是不会。"+note+b.phrase+" 是“"+b.zh+"”。");
        add(read, "First "+a.phrase+". Then "+c.phrase+".\n\n"+(positive?"先":"后")+"做什么？",
          positive?a.zh:c.zh, positive?c.zh:a.zh, b.zh, "First 指第一步，Then 指下一步。先"+a.zh+"，再"+c.zh+"。");
      } else if (grade === 4) {
        add(talk, "What are you doing?\n\n你正在"+a.zh+"，怎么回答？",
          "I'm "+a.progressive+" "+a.tail+".", "I want to "+a.phrase+".", "I'm "+b.progressive+" "+b.tail+".",
          "I'm 加动词的 -ing 形式说明正在做的事。"+note);
        add(talk, "Do you like to "+a.phrase+"?\n\n先回答"+(positive?"喜欢":"不喜欢")+"，再说你喜欢"+b.zh+"。",
          (positive?"Yes, I do.":"No, I don't.")+" I like to "+b.phrase+".",
          (positive?"No, I don't.":"Yes, I do.")+" I like to "+b.phrase+".",
          (positive?"Yes, I do.":"No, I don't.")+" I like to "+c.phrase+".",
          "Do you like 开头时，用 I do 或 I don't 回答。"+b.phrase+" 是“"+b.zh+"”。");
        add(read, "Dad wants to "+a.phrase+". Mum wants to "+c.phrase+". I want to "+b.phrase+".\n\n"
          +"谁想"+at([a,b,c],i).zh+"？",
          at(["爸爸","我","妈妈"],i), at(["爸爸","我","妈妈"],i+1), at(["爸爸","我","妈妈"],i+2),
          "want to 表示想做。爸爸想"+a.zh+"，妈妈想"+c.zh+"，我想"+b.zh+"。");
        add(read, day+" — "+a.phrase+"\n"+day2+" — "+b.phrase+"\n\n活动表中，星期"
          +at("一二三四五六日",days.indexOf(positive?day:day2))+"的活动是什么？",
          positive?a.zh:b.zh, positive?b.zh:a.zh, c.zh,
          "查找 "+(positive?day:day2)+" 那一行，活动是 "+(positive?a.phrase:b.phrase)+"。");
      } else {
        const past = a.past+" "+a.tail;
        add(talk, "Did you "+a.phrase+" yesterday?\n\n实际情况是昨天"+(positive?"做了":"没做")+"，怎么回答？",
          positive?"Yes, I did.":"No, I didn't.", positive?"No, I didn't.":"Yes, I did.", "No, she didn't.",
          "Did you 问过去做过没有。回答自己的情况用 I did 或 I didn't。"+note);
        add(talk, "What are you going to do on "+day+"?\n\n你的计划是"+a.zh+"，怎么回答？",
          "I'm going to "+a.phrase+".", "I "+past+" last week.", "I'm going to "+b.phrase+".",
          "be going to 后接动词原形，表示打算做什么。"+note);
        add(read, "We "+past+" yesterday. We're going to "+b.phrase+" tomorrow.\n\n哪一项是"
          +(positive?"已经完成的事":"计划中的事")+"？", positive?a.zh:b.zh, positive?b.zh:a.zh, c.zh,
          "yesterday 对应昨天完成的事，tomorrow 对应明天的计划。"+note+b.phrase+" 是“"+b.zh+"”。");
        add(read, "This week I plan to "+a.phrase+" on "+day+" and "+c.phrase+" on "+day2+".\n\n从周一算起，哪项计划在前？",
          days.indexOf(day)<days.indexOf(day2)?a.zh:c.zh, days.indexOf(day)<days.indexOf(day2)?c.zh:a.zh, b.zh,
          day+" 是星期"+at("一二三四五六日",days.indexOf(day))+"，"+day2+" 是星期"+at("一二三四五六日",days.indexOf(day2))+"。");
      }
    });

    // In the lost-and-found tasks several objects share a feature. Learners
    // must check both the item and its colour, owner or position.
    const objects = table(`
book|书
notebook|笔记本
pen|钢笔
pencil|铅笔
ruler|尺子
eraser|橡皮
crayon|蜡笔
marker|记号笔
pencil case|铅笔盒
schoolbag|书包
key|钥匙
toy car|玩具汽车
ball|球
robot|机器人
doll|玩偶
kite|风筝
toy train|玩具火车
box|盒子|boxes
cup|杯子
bottle|瓶子
plate|盘子
bowl|碗
spoon|勺子
towel|毛巾
hat|帽子
shopping bag|购物袋
umbrella|雨伞
watch|手表|watches
sock|袜子
glove|手套
shoe|鞋
coat|外套`);
    const places = {
      3:[["on the desk","在桌上"],["under the desk","在桌子下面"],["in the big box","在大箱子里"],["on the chair","在椅子上"]],
      4:[["behind the door","在门后面"],["next to the chair","在椅子旁边"],["under the bed","在床下面"],["by the window","在窗边"]],
      5:[["on the top shelf","在最上层架子上"],["in front of the sofa","在沙发前面"],["between the beds","在两张床之间"],["beside the lamp","在台灯旁边"]]
    }[grade];
    const colours = [["red","红"],["white","白"],["black","黑"],["blue","蓝"],["yellow","黄"],["green","绿"]];
    const relatives = [["big sister","姐姐"],["big brother","哥哥"],["mum","妈妈"],["dad","爸爸"]];
    objects.forEach(([word, meaning, plural = word+"s"], i) => {
      const [other, otherMeaning] = at(objects, i+grade);
      const [place, where] = at(places,i);
      const [place2, where2] = at(places,i+1);
      const [place3, where3] = at(places,i+2);
      const [colour, shade] = at(colours,i+grade);
      const [colour2, shade2] = at(colours,i+grade+2);
      const [owner, family] = at(relatives,i+grade);
      const [owner2, family2] = at(relatives,i+grade+1);
      const item = colour+" "+word, myItem = "my "+owner+"'s "+item;
      const note = item+" 是"+shade+"色的"+meaning+"。";
      const placeNote = place+" 表示“"+where+"”。";
      add(match, "“"+shade+"色的"+meaning+where+"。”\n\nThe "+item+" is ___.",
        place, place2, place3, placeNote);
      add(match, "物品标签写着“我"+family+"的"+shade+"色"+meaning+"”，英语怎么写？",
        myItem, "my "+owner2+"'s "+item, "my "+owner+"'s "+colour2+" "+word, owner+"'s 表示属于"+family+"。"+note);
      add(talk, "Where is the "+item+"?\n\n你看见它"+where2+"，怎么回答？",
        "It's "+place2+".", "It's "+place+".", "It's "+place3+".", "Where 问位置。"+place2+" 是“"+where2+"”。");
      add(talk, "Whose "+item+" is this?\n\n它属于你"+family+"，怎么回答？",
        "It's my "+owner+"'s.", "It's my "+owner2+"'s.", "It's mine.", "Whose 问属于谁。my "+owner+"'s 表示我"+family+"的。");
      const first = i%2 === 0;
      add(read, "The "+word+" is "+place+". The "+other+" is "+place2+".\n\nWhere is the "+(first?word:other)+"?",
        capital(first?place:place2)+".", capital(first?place2:place)+".", capital(place3)+".",
        meaning+where+"，"+otherMeaning+where2+"。");
      add(read, "I have a "+item+" and a "+colour2+" "+other+".\n\n哪张标签写对了？",
        first?shade+"色"+meaning:shade2+"色"+otherMeaning, shade+"色"+otherMeaning, shade2+"色"+meaning,
        note+colour2+" "+other+" 是"+shade2+"色的"+otherMeaning+"。");
      add(read, "My "+owner+" has a "+item+". My "+owner2+" has a "+colour2+" "+word+".\n\n"
        +(first?shade:shade2)+"色的"+meaning+"是谁的？",
        first?family:family2, first?family2:family, "我的", family+"有"+shade+"色的，"+family2+"有"+shade2+"色的。");

      if (grade === 3) {
        add(talk, "What colour is your "+word+"?\n\n你的"+meaning+"是"+shade+"色的，怎么回答？",
          "It's "+colour+".", "It's "+colour2+".", "It's "+place+".", "What colour 问颜色。"+note);
        add(match, "按顺序选词，表示“"+meaning+"和"+otherMeaning+"”。",
          word+" and "+other, other+" and "+word, word+" and "+at(objects,i+10)[0], "and 连接两件物品。"+word+" 是"+meaning+"，"+other+" 是"+otherMeaning+"。");
        add(read, "Point to the "+colour2+" "+word+" "+place3+".\n\n指向哪件物品？",
          where3+"的"+shade2+"色"+meaning, where+"的"+shade2+"色"+meaning, where3+"的"+shade2+"色"+otherMeaning,
          colour2+" "+word+" 指"+shade2+"色的"+meaning+"，"+place3+" 指"+where3+"。");
      } else if (grade === 4) {
        add(match, "Look! There ___ two "+colour+" "+plural+" "+place+".", "are", "is", "am",
          "two "+plural+" 是复数，表示有这些物品用 there are。");
        add(talk, "Are these your "+plural+"?\n\n它们属于你"+family+"，怎样回答？",
          "No, they're my "+owner+"'s.", "Yes, they're mine.", "No, they're my "+owner2+"'s.",
          "用 they 指代多件物品。my "+owner+"'s 表示属于我"+family+"。");
        add(read, "Put the "+word+" "+place2+". Leave the "+other+" "+place+".\n\n哪件物品要留在原处？",
          otherMeaning, meaning, "两件都要移动", "Leave 在这里指让物品留在原处。留在原处的是 "+other+"。");
      } else {
        add(match, "I found two "+plural+" "+place+" yesterday. One was "+colour+". ___ was "+colour2+".",
          "The other", "Both", "Others", "一共两个。one 指其中一个，the other 指另一个。");
        add(talk, "Where did you find my "+word+"?\n\n你昨天"+where3+"找到了它。怎样回答？",
          "I found it "+place3+".", "I found it "+place+".", "I'll look "+place3+".",
          "did you find 问过去在哪里找到。回答用 found，"+place3+" 表示“"+where3+"”。");
        add(read, "My "+word+" was "+place+". I put it "+place2+" and later left it "+place3+".\n\n"
          +(first?"最初":"最后")+"放在哪里？", first?where:where3, first?where3:where, where2,
          "先"+where+"，再"+where2+"，最后"+where3+"。later 提示后来的动作。");
      }
    });
    return rows;
  }
  const choose = "语境选词", link = "句子衔接", infer = "短文推断";
  everyday.forEach((a,i) => {
    const b = at(everyday,i+grade*2);
    const note = a.phrase+" 表示“"+a.zh+"”。";
    const past = a.past+" "+a.tail, ongoing = a.progressive+" "+a.tail;
    const first = i%2 === 0;
    if (grade === 6) {
      add(choose, "Yesterday I didn't ___ "+a.tail+". 用 "+a.base+" 的正确形式填空。",
        a.base, a.singular, a.progressive, "didn't 后接动词原形。"+note);
      add(choose, "“下周她打算"+a.zh+"。”\n\nNext week she ___.",
        "is going to "+a.phrase, past, "are going to "+a.phrase, "主语 she 对应 is going to。"+note);
    } else if (grade === 7) {
      add(choose, "I'm interested in ___ "+a.tail+". 用 "+a.base+" 的正确形式填空。",
        a.progressive, a.singular, a.base, "be interested in 表示对某事感兴趣，介词 in 后的动词用 -ing 形式。"+note);
      add(choose, "用一般过去时表达“我们"+a.zh+"了”。\n\nLast Sunday we ___.",
        past, "will "+a.phrase, ongoing, "Last Sunday 指上周日。"+a.base+" 的过去式是 "+a.past+"。"+note);
    } else {
      add(choose, "When you called, I ___ "+a.tail+". 用 "+a.base+" 表示当时正在做的事。",
        "was "+a.progressive, "am "+a.progressive, "will "+a.base, "过去某个时刻正在做的事用过去进行时。I 对应 was。"+note);
      add(choose, "将 Can she "+a.phrase+"? 改为间接问句。\n\nI wonder whether ___.",
        "she can "+a.phrase, "can she "+a.phrase, "she can "+ongoing,
        "whether 引出的宾语从句用陈述句语序，情态动词 can 后用动词原形。"+note);
    }

    const time = first?"before":"after";
    const timeCue = {
      6:"First I will "+(first?a:b).phrase+". Then I will "+(first?b:a).phrase+".",
      7:"I "+(first?a:b).past+" "+(first?a:b).tail+". Only then did I "+(first?b:a).phrase+".",
      8:"I didn't start to "+(first?b:a).phrase+" until I finished "+(first?a:b).progressive+" "+(first?a:b).tail+"."
    }[grade];
    add(link, timeCue+"\n\n保持先后顺序。I "+(grade===6?"will "+a.phrase:past)+" ___ I "
      +(grade===6?b.phrase:b.past+" "+b.tail)+".",
      time, first?"after":"before", "at the same time as",
      "先"+(first?a:b).zh+"，后"+(first?b:a).zh+"。before 表示在……之前，after 表示在……之后。");
    const previous = {
      6:"I didn't "+a.phrase+" yesterday.",
      7:"My sister knows how to "+a.phrase+".",
      8:"The twins have agreed to "+a.phrase+"."
    }[grade];
    const continuation = {
      6:["说明我昨天也没有"+b.zh+"。", "I didn't "+b.phrase+" either.", "I "+b.past+" "+b.tail+" instead.", "I will "+b.phrase+" tomorrow.", "在否定句末用 either 表示“也”。"],
      7:["补充说明我也会做同样的事。", "So do I.", "Neither do I.", "So am I.", "上句用实义动词 knows，下句用 So do I 表示我也会。"],
      8:["接下来说明他们两人都不愿意"+b.zh+"。", "Neither of them wants to "+b.phrase+".", "Both of them want to "+b.phrase+".", "Only one of them wants to "+b.phrase+".", "neither of them 指两人中没有一人。"]
    }[grade];
    add(link, previous+"\n\n"+continuation[0], ...continuation.slice(1,4), continuation[4]+note);
  });

  // Each workshop pairs a concrete task with its intended outcome. The
  // inference tasks ask learners to combine purpose, schedule and access rules.
  const workshops = table(`
Bird Watch|use pictures to name birds|tell different birds apart|看图辨鸟
Tree Walk|compare leaf shapes|identify trees by their leaves|根据叶形认树
Weather Watch|measure daily rainfall|find out how much rain falls|测量降雨量
Night Sky|use a star map|find stars in the night sky|对照星图找星星
Garden Lab|grow beans from seeds|learn how plants start to grow|观察种子萌发
River Watch|test water samples|check the quality of river water|检测河流水质
Soil Lab|turn fallen leaves into compost|use garden waste to improve soil|用落叶做堆肥
Nature Sound|record the sounds of insects|collect sounds made by small animals|录制昆虫的声音
Map Makers|mark safe routes on a map|help children find a way to school|标出安全上学路线
Book Repair|fix torn pages|keep damaged books in use|修补破书
Reading Buddies|read aloud to younger children|help little children enjoy stories|给年幼的孩子读故事
Local Voices|interview older neighbours|collect memories of life in the town|采访邻居收集往事
Toy Swap|exchange old toys|give used toys new owners|交换旧玩具
Park Care|pick up litter beside the paths|keep the park tidy|清理公园垃圾
Welcome Team|show new students around|help newcomers get to know the school|带新生熟悉校园
Lost Property|match lost bags to their owners|return missing bags to students|把丢失的包还给失主
Sign Design|make picture signs for the museum|guide visitors who cannot read the signs in words|用图示给参观者指路
Energy Check|record which rooms have lights left on|spot places where electricity is wasted|找出浪费电的地方
Stage Skills|act out a short play|practise playing a role on stage|练习舞台表演
Voice Studio|read the news on school radio|learn to speak to a radio audience|在校园广播中播报新闻
Story Lab|write different endings for a tale|explore how a story might finish|改写故事结局
Comic Art|draw a story in six pictures|tell a story through drawings|画连环画讲故事
Poetry Hour|write lines that rhyme|try making a poem with matching sounds|写押韵的诗
Photo Walk|take pictures of buildings|learn to photograph houses and towers|练习拍摄建筑物
Film Lab|cut and join video clips|turn short recordings into a film|剪辑短片
Song Circle|sing together in different parts|learn to sing in a group|分声部合唱
Drum Beats|play rhythms on drums|keep a steady beat with an instrument|用鼓练习节奏
Dance Steps|move to music in pairs|learn a dance with a partner|练习双人舞
Paper Art|fold paper into birds|make animal shapes from paper|用纸折出动物
Clay Art|shape bowls out of clay|make dishes by hand|用黏土捏碗
Bike Care|fix a flat tyre|get a bike ready to ride again|修理自行车轮胎
Sewing Skills|sew buttons back on shirts|repair clothes with a needle and thread|给衬衫缝纽扣
Bread Lab|mix dough and bake rolls|learn how to make bread|揉面烤面包
Money Matters|plan a trip on a small budget|learn to control travel costs|规划旅行开销
Bridge Lab|test how much a model bridge can hold|compare the strength of different bridges|比较模型桥的承重能力
Robot Lab|write instructions for a robot|make a machine follow commands|给机器人编写指令
Chess Moves|solve chess puzzles|plan better moves in a board game|练习国际象棋策略
Pool Skills|practise breathing while swimming|learn to breathe more easily in the water|游泳时练习换气
Relay Practice|pass a baton while running|improve teamwork in a relay race|练习接力交棒
Ball Skills|aim at the basket from different spots|improve shooting in basketball|练习篮球投篮
Table Tennis|practise serving across a small net|start a game of table tennis with a good serve|练习乒乓球发球
Long Jump|practise the run before a jump|improve the approach in the long jump|练习跳远助跑`).map(([name, task, goal, zh]) => ({name,task,goal,zh}));
  const days = ["Monday","Tuesday","Wednesday","Thursday","Friday"];
  workshops.forEach((a, i) => {
    // Offset by topic group, so that the alternate tasks support different goals.
    const b = at(workshops,i+grade+6), c = at(workshops,i+grade+19);
    const day = at(days,i+grade), day2 = at(days,i+grade+2);
    const note = a.task+" 对应“"+a.zh+"”。";
    const offer = {
      6:"We want to "+a.goal+". Let's ___.",
      7:"To "+a.goal+", our group has decided to ___.",
      8:"If our main aim is to "+a.goal+", the most useful activity would be to ___."
    }[grade];
    add(choose, offer, a.task, b.task, c.task, note+"这项活动直接服务于句中的目标。");
    const intent = {
      6:"We are going to "+a.task+". This can help us ___.",
      7:"Our teacher showed us how to "+a.task+" so that we could ___.",
      8:"Students are learning how to "+a.task+" as part of a project designed to ___."
    }[grade];
    add(choose, intent, a.goal, b.goal, c.goal, note+"结合这项活动，最合适的目的是 "+a.goal+"。");

    const first = i%2 === 0;
    const person = first?b:a;
    const alt = first?a:b;
    const both = {
      6:"I want to "+a.task+". My sister wants to "+b.task+".",
      7:"My sister would rather "+b.task+", but I'd like to "+a.task+".",
      8:"Although I'm keen to "+a.task+", my sister would prefer to "+b.task+"."
    }[grade];
    add(link, both+"\n\n"+(first?"She wants":"I want")+" to ___.",
      person.goal, alt.goal, c.goal, "对照主语和意愿。I 对应“"+a.zh+"”，my sister 对应“"+b.zh+"”。");
    const changed = {
      6:"I planned to "+a.task+", but the plan changed.",
      7:"I signed up to "+a.task+", but that workshop was cancelled.",
      8:"The workshop where I had hoped to "+a.task+" was cancelled at short notice."
    }[grade];
    add(link, changed+"\n\n接一句话，说明我改为"+b.zh+"。",
      "I'll "+b.task+" instead.", "I'll "+c.task+" instead.", "I won't "+b.task+" either.",
      "instead 表示改做另一件事。"+b.task+" 对应“"+b.zh+"”。");

    const card = (w,d) => w.name+" — "+d+" — "+capital(w.task)+".";
    const board = [card(a,day),card(b,day2),card(c,day)];
    const picked = at([a,b,c],i);
    const goal = {
      6:"Which workshop can help you "+picked.goal+"?",
      7:"A friend is looking for a way to "+picked.goal+". Which workshop should you suggest?",
      8:"Which workshop would suit someone whose main reason for joining is to "+picked.goal+"?"
    }[grade];
    add(infer, board.join("\n")+"\n\n"+goal, picked.name, at([b,c,a],i).name, at([c,a,b],i).name,
      picked.name+" 的活动是 "+picked.task+"，可以帮助学员"+picked.zh+"。");

    const available = {
      6:"I can come on "+day+" only. I want to "+b.goal+" or "+c.goal+".",
      7:"I want to "+c.goal+" or "+b.goal+", but I'm busy all day on "+day2+".",
      8:"My first choice was to "+b.goal+". Since I'm busy all day on "+day2+", I'd like to "+c.goal+" if possible."
    }[grade];
    add(infer, [at(board,i+1),at(board,i+2),at(board,i)].join("\n")+"\n\n"+available+" Which workshop fits my plans?",
      c.name, b.name, a.name, day2+" 无法参加。"+c.name+" 在 "+day+" 举办，内容是"+c.zh+"，符合兴趣。");

    const notice = {
      6:a.name+" was on "+day+". Now it is on "+day2+". "+b.name+" is still on "+day+".",
      7:a.name+" has moved from "+day+" to "+day2+". The time for "+b.name+" on "+day+" hasn't changed.",
      8:"While "+b.name+" will go ahead on "+day+" as planned, "+a.name+" has been rescheduled for "+day2+"."
    }[grade];
    add(infer, notice+"\n\nWhich workshop can I attend if I'm free only on "+(first?day:day2)+"?",
      person.name, alt.name, "Both workshops.", "按最新安排，"+a.name+" 在 "+day2+"，"+b.name+" 在 "+day+"。");

    const requirements = {
      6:"You need a ticket for "+a.name+". You can join "+b.name+" without a ticket.",
      7:"Booking is required for "+a.name+". You can go straight to "+b.name+" without booking.",
      8:"Unless you have booked in advance, you cannot attend "+a.name+". No advance booking is required for "+b.name+"."
    }[grade];
    const missing = grade===6?"has no ticket":"hasn't booked";
    add(infer, requirements+"\n\nA student "+missing+". Which workshop "+(first?"can":"can't")+" she join right now?",
      person.name, alt.name, "Both workshops.", a.name+" 需要"+(grade===6?"票":"预约")+"，"+b.name+" 可以直接参加。注意问句中的 "+(first?"can":"can't")+"。");

    const order = {
      6:"First we will "+a.task+". Next we will "+b.task+". Last we will "+c.task+".",
      7:"We will "+b.task+" after we "+a.task+". We will wait until both activities are over to "+c.task+".",
      8:"Before we "+c.task+", we need to "+b.task+". However, we can't start that second task until we "+a.task+"."
    }[grade];
    const step = i%3;
    add(infer, "Project week\n"+order+"\n\nWhich goal goes with the "+["first","second","last"][step]+" activity?",
      capital(picked.goal)+".", capital(at([b,c,a],i).goal)+".", capital(at([c,a,b],i).goal)+".",
      "项目周的活动依次是"+a.zh+"、"+b.zh+"、"+c.zh+"。第 "+(step+1)+" 项对应 "+picked.goal+"。");

    const meeting = {
      6:"We can "+a.task+" in the morning and "+b.task+" after lunch.",
      7:"Only the afternoon group will "+b.task+". Those who come before lunch will "+a.task+".",
      8:"Originally both groups planned to "+b.task+". After a change of plans, only the afternoon group will do so. The morning group will "+a.task+" instead."
    }[grade];
    add(infer, meeting+"\n\nI want to "+person.goal+". When should I come?",
      first?"In the afternoon.":"In the morning.", first?"In the morning.":"In the afternoon.", "In the evening.",
      "上午安排"+a.zh+"，下午安排"+b.zh+"。"+person.goal+" 与"+person.zh+"相符。");
  });
  return rows;
}

// Shared by gap, spelling and dictation. Append only: each position is
// referenced by all three kinds of saved attempts.
function extraVocabulary() {
  return [
    ["cat","猫"], ["dog","狗"], ["rabbit","兔子（r 开头）"], ["panda","熊猫"], ["lion","狮子"],
    ["elephant","大象"], ["zebra","斑马"], ["giraffe","长颈鹿"], ["monkey","猴子"], ["fox","狐狸"],
    ["pig","猪（p 开头）"], ["cow","母牛"], ["sheep","绵羊"], ["goat","山羊"], ["chicken","鸡肉"],
    ["frog","青蛙"], ["snake","蛇"], ["shark","鲨鱼"], ["dolphin","海豚"], ["kangaroo","袋鼠"],
    ["spider","蜘蛛"], ["butterfly","蝴蝶"], ["snail","蜗牛"], ["crab","螃蟹"], ["penguin","企鹅"],

    ["banana","香蕉"], ["grape","葡萄（单数）"], ["lemon","柠檬"], ["peach","桃子"], ["mango","芒果"],
    ["cherry","樱桃"], ["orange","橙子"], ["pineapple","菠萝"], ["watermelon","西瓜"], ["strawberry","草莓"],
    ["tomato","西红柿"], ["potato","土豆"], ["carrot","胡萝卜"], ["onion","洋葱"], ["cabbage","卷心菜"],
    ["rice","米饭"], ["soup","汤"], ["cheese","奶酪"], ["egg","鸡蛋"], ["honey","蜂蜜"],

    ["head","头"], ["mouth","嘴巴"], ["neck","脖子"], ["face","脸"], ["ear","耳朵"],
    ["arm","手臂"], ["leg","腿"], ["finger","手指"], ["tooth","牙齿（单数）"], ["tongue","舌头"],
    ["sky","天空"], ["star","星星"], ["moon","月亮"], ["cloud","云"], ["snow","雪"],
    ["pink","粉色"], ["purple","紫色（p 开头）"], ["black","黑色"], ["white","白色"], ["brown","棕色"],
    ["spring","春天"], ["summer","夏天"], ["winter","冬天"], ["rainbow","彩虹"], ["mountain","高山"],

    ["pen","钢笔（3 个字母）"], ["ruler","尺子"], ["crayon","蜡笔"], ["eraser","橡皮擦（e 开头）"], ["paper","纸"],
    ["notebook","笔记本"], ["school","学校"], ["teacher","教师"], ["student","学生（s 开头）"], ["classroom","教室"],
    ["homework","家庭作业"], ["library","图书馆"], ["breakfast","早餐"], ["lunch","午餐"], ["dinner","晚餐（d 开头）"],
    ["window","窗户"], ["kitchen","厨房"], ["wall","墙"], ["clock","时钟"], ["cup","杯子（c 开头）"],
    ["spoon","勺子"], ["kettle","烧水壶"], ["table","桌子（t 开头）"], ["bed","床"], ["sofa","沙发（s 开头）"],
    ["lamp","灯（4 个字母）"], ["toy","玩具"], ["kite","风筝"], ["robot","机器人"], ["doll","玩偶（d 开头）"],

    ["happy","高兴的（h 开头）"], ["sad","难过的（3 个字母）"], ["hungry","饥饿的"], ["thirsty","口渴的"], ["sleepy","困倦的（s 开头）"],
    ["hot","热的（3 个字母）"], ["cold","寒冷的（4 个字母）"], ["tall","个子高的"], ["short","短的（s 开头）"], ["long","长的"],
    ["jump","跳跃（j 开头）"], ["swim","游泳"], ["sing","唱歌"], ["dance","跳舞"], ["sleep","睡觉"],
    ["bus","公共汽车"], ["train","火车"], ["taxi","出租车（t 开头）"], ["boat","小船（b 开头）"], ["bike","自行车（4 个字母）"]
  ];
}
