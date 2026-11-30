"use strict";

// Rows in each section are append-only: their index is part of the saved question ID.
function curriculumRows(grade, subject) {
  const rows=[];
  function section(topic, data, passage=""){
    for(const line of data.trim().split("\n")){
      const [prompt,answer,b,c,explanation]=line.trim().split("|");
      rows.push([topic,(passage?passage+"\n\n":"")+prompt,answer,b,c,explanation]);
    }
  }
  if(subject==="en" && grade<=2){
    const letters=grade===1?"ABDEHM":"FGJLNQ";
    const distractors=grade===1?"cf":"hk";
    for(const ch of letters)rows.push(["字母辨认","哪个是 "+ch+" 的小写字母？",ch.toLowerCase(),...distractors,"大写 "+ch+" 对应小写 "+ch.toLowerCase()+"。"]);
    const pictures=grade===1?
      [["🍎","apple","苹果"],["🐱","cat","猫"],["🐶","dog","狗"],["🐟","fish","鱼"],["☀️","sun","太阳"],["📘","book","书"],["🐦","bird","鸟"],["🌳","tree","树"]]:
      [["🥛","milk","牛奶"],["🍞","bread","面包"],["🐯","tiger","老虎"],["🦆","duck","鸭"],["🪑","chair","椅子"],["✏️","pencil","铅笔"],["🌧️","rain","雨"],["🖐️","hand","手"]];
    pictures.forEach(([pic,word,meaning],i)=>rows.push(["看图选词",pic+"　选择图中事物的英文。",word,pictures[(i+1)%8][1],pictures[(i+3)%8][1],word+" 表示“"+meaning+"”。"]));
    section("日常问候",`早晨见到老师，可以怎样问好？|Good morning!|Good night!|Goodbye!|morning 指早晨。
别人说 Thank you. 该如何回应？|You're welcome.|Good night.|I'm six.|You're welcome. 是回应感谢的常用语。
放学告别，可以说什么？|See you!|Good morning!|Welcome!|See you! 表示再见。
朋友问 What's your name? 应怎样回答？|I'm Lily.|I'm fine.|It's red.|name 问名字。
别人说 Happy birthday! 应怎样回应？|Thank you!|Good night!|Come in!|收到生日祝福时可以表示感谢。
睡觉前道晚安，可以说什么？|Good night!|Good afternoon!|Good morning!|Good night! 表示晚安。`);
  }
  if(subject==="en" && grade>=3 && grade<=5){
    section("情景对话",`Where is my pencil?|It's on the desk.|It's yellow.|It's mine.|Where 问地点，on the desk 表示在桌上。
May I borrow your ruler?|Sure. Here you are.|It's Monday.|I'm ten.|对方想借尺子，可以答应并递给对方。
Whose coat is this?|It's Ben's.|It's warm.|It's blue.|Whose 问物品属于谁。
How many eggs do we need?|Six.|On the plate.|At six o'clock.|How many 问数量。
What time does school start?|At eight.|Eight books.|Eight years old.|What time 问时刻。
Would you like some water?|Yes, please.|It's Sunday.|In the garden.|用 Yes, please. 礼貌接受饮水邀请。
How do you get to school?|By bus.|At noon.|With a pen.|By bus 说明乘坐的交通工具。`);
    section("词句搭配",`I read a ___ after dinner.|book|shoe|door|read 表示阅读，可以和 book 搭配。
Please ___ the window. It is cold.|close|read|drink|关窗用 close the window。
We play ___ on the grass.|football|milk|rice|play football 表示踢足球。
I am thirsty. May I have some ___?|water|paper|sand|thirsty 表示口渴，需要水。
She draws a picture with a ___.|pencil|plate|sock|铅笔是画画的工具。
Tom wears a ___ on his head.|hat|belt|shoe|hat 是戴在头上的帽子。
It's raining. Take your ___.|umbrella|pillow|spoon|下雨时雨伞可以挡雨。`);
    section("短句理解",`Mia puts her bag under the chair. Where is the bag?|Under the chair.|On the chair.|On the desk.|under 指在下方。
Ben has a red bike and a blue cap. What is blue?|The cap.|The bike.|Both things.|blue 修饰 cap。
It is Sunday. We have no classes today. When are there no classes in this sentence?|On Sunday.|On Friday.|Every day.|today 指前句说的 Sunday。
I feed my cat before breakfast. Which happens first?|I feed my cat.|I have breakfast.|I finish breakfast.|before 表示在某事之前。
Anna walks to school with her brother. Who goes with Anna?|Her brother.|Her teacher.|Her mother.|with her brother 表示和哥哥或弟弟一起。
The shop opens at nine. Leo arrives at eight. Is the shop open when he arrives?|No, he is early.|Yes, he is late.|Yes, it opens at eight.|八点早于开门的九点。`);
  }
  if(subject==="en" && grade>=6){
    section("语境选词",`The path was wet, so we walked ___.|carefully|loudly|hungrily|湿滑的路需要小心行走。
The library is quiet. Please ___ your voice.|lower|draw|wash|lower your voice 表示压低声音。
Although the box was heavy, Mei ___ to lift it.|managed|invited|taught|manage to do 表示设法完成。
We missed the first bus. ___, another one came soon.|Luckily|Never|Yesterday|下一班很快到来是幸运的转折。
Our two plans are different. Let's ___ them before choosing.|compare|borrow|count down|选择前要比较不同方案。
Sam returned the book one day ___ it was due, so it was not late.|before|after|until|在到期前归还符合后面的结果。
The two roads meet here and then ___ in different directions.|continue|listen|belong|continue in different directions 表示沿不同方向延伸。`);
    section("句子衔接",`The first seed grew well. ___, the second did not grow at all.|In contrast|For example|As usual|两粒种子的结果相反，适合用对比连接语。
The bridge was closed. ___, we took another road.|Therefore|Nevertheless|For instance|改道是桥关闭造成的结果。
First wash the fruit. ___ cut it into pieces.|Then|However|Previously|Then 承接下一步动作。
Staying active can be simple. ___, you can walk to school.|For example|On the contrary|As a result of walking|步行是保持活跃的一个例子。
I enjoy swimming. My sister, ___, prefers running.|however|therefore|for example|两个人的偏好形成对照。
It was getting dark. ___, we decided to return home before sunset.|For this reason|In contrast|For example|天色变暗是决定回家的原因。
The park offers two activities. One is cycling. ___ is skating.|The other|Neither|Each time|one 与 the other 对应两个项目。`);
    section("短文推断",`Why did Jo check the forecast?|To plan the outdoor reading time.|To find a lost book.|To learn the price of a desk.|读书角在露天，天气会影响安排。
What did the group change?|The meeting place.|The book title.|The number of readers.|原定树下，后来改为门廊。
What can readers infer about the porch?|It offered shelter.|It had no roof.|It was inside the library.|下雨时转到有顶的门廊仍能阅读。`,"Jo planned to read with friends under a tree. The forecast said rain was likely. They met on a covered porch instead and finished the same book.");
    section("短文推断",`What was Lin trying to find out?|Whether labels helped sorting.|Which bin was heavier.|Who made the paper.|她在更换标签后检查分类结果。
Which result did Lin actually observe?|Fewer bottles in the paper bin.|No bottles anywhere.|More paper was made.|文中记录的是纸箱里瓶子变少。
Why count again next week?|To see if the change lasts.|To change the labels every day.|To close the recycling station.|再次计数可以检验变化是否持续。`,"Lin put picture labels on the recycling bins. The next day she found fewer bottles in the paper bin. She decided to count again next week.");
  }
  if(subject==="zh" && grade<=2){
    const words=grade===1?
      [["山","shān","sān"],["水","shuǐ","suǐ"],["木","mù","mǔ"],["火","huǒ","huò"],["日","rì","lì"],["田","tián","tiān"],["鸟","niǎo","liǎo"]]:
      [["船","chuán","cuán"],["桥","qiáo","jiāo"],["春","chūn","cūn"],["窗","chuāng","cuāng"],["雪","xuě","xiě"],["竹","zhú","zú"],["灯","dēng","dēn"]];
    for(const [ch,pinyin,other] of words)rows.push(["拼音辨认","“"+ch+"”怎么读？",pinyin,other,"má","“"+ch+"”读 "+pinyin+"。"]);
    section("字词辨认",`哪一个字表示太阳？|日|目|月|“日”可以表示太阳。
“小河”的“河”和什么有关？|水|火|树|“河”有三点水，指水流。
哪个词表示听声音的身体部位？|耳朵|眼睛|手指|耳朵可以听声音。
哪个字能和“花”组成表示学校里种花地方的词？|园|圆|元|花园是种花的地方。
“天亮了”中“亮”的意思是什么？|光线充足|声音响|重量轻|这句话说的是天色。
哪一个词表示动作？|跑步|白云|石头|跑步是身体做出的动作。`);
    section("量词搭配",`一（　）树|棵|张|只|树木常用“棵”计数。
一（　）小猫|只|座|条|猫常用“只”计数。
一（　）纸|张|棵|头|薄而平的纸用“张”计数。
一（　）黄牛|头|片|把|牛常用“头”计数。
一（　）椅子|把|朵|颗|椅子常用“把”计数。
一（　）白云|朵|匹|支|云团常用“朵”来形容。
一（　）大山|座|条|串|山用“座”计数。`);
  }
  if(subject==="zh" && grade>=3 && grade<=5){
    section("句序排列",`给种豆的步骤排序。①盖土 ②挖小坑 ③放入豆子|②③①|①②③|③①②|先挖坑才能放豆，最后盖土。
按时间排序。①傍晚散步 ②午间读书 ③清晨跑步|③②①|①②③|②③①|一天中清晨早于午间，傍晚在后。
给寄信的步骤排序。①寄出信封 ②写好信 ③将信装入信封|②③①|③①②|①③②|先有写好的信，才能装好并寄出。
给观察记录排序。①写下观察结果 ②选定一株幼苗 ③量出幼苗高度|②③①|①③②|③①②|先确定对象，再测量，最后记录。
还原因果顺序。①地上积起水洼 ②小雨点落下 ③孩子绕过水洼|②①③|③②①|①③②|雨先落下，再形成水洼，最后才需要绕行。`);
  }
  if(subject==="zh" && grade>=6){
    section("病句辨析",`“我们要养成认真检查作业。”缺少什么？|“的习惯”|“已经”|“同学们”|“养成”需要和“习惯”等宾语搭配。
哪句话去掉了重复的意思？|我再次读了这封信。|我又再次读了这封信。|我再一次又重读了一遍这封信。|“再次”已经表达又读一次。
“晚会演出了歌舞和节目。”怎样改更准确？|晚会演出了歌舞等节目。|晚会和歌舞演出了节目。|晚会节目和演出歌舞。|歌舞属于节目，不宜把二者并列。
“能否坚持训练，是取得进步的必要条件。”怎样改使前后一致？|坚持训练，是取得进步的必要条件。|不能否坚持训练，是进步。|能否坚持训练，是取得了进步。|删去“能否”，前后都只谈肯定情形。
“读完小说，使我想到童年。”怎样修改最简洁通顺？|读完小说，我想到童年。|读完，使小说我想到童年。|小说读完了想到我童年。|去掉“使”，后半句有明确主语“我”。
哪句中动词与宾语搭配恰当？|我们提高了效率。|我们增高了效率。|我们扩大了效率。|效率高低的变化可以用“提高”表达。
“他改正并发现了错误。”应怎样调整？|他发现并改正了错误。|他发现并发生了错误。|他改正并改好了发现。|发现问题在先，改正在后。`);
    section("段意概括",`哪项最适合做标题？|从借阅记录到调整开放时间|新书的封面设计|人人都要早起|两句话分别交代调整的依据和做法。
“于是”连接的是哪种关系？|原因和结果|两个无关细节|两种相反意见|借阅集中的时段促使馆员调整。
概括时最应保留哪一对信息？|午后读者多、增开午后时段|书架颜色、灯光亮度|馆员姓名、书价|这两项体现问题和应对措施。`,"馆员整理了一个月的借阅记录，发现午后借书的人最多。于是，图书室增开了午后的服务时段。");
    section("段意概括",`哪一句最能概括全段？|分工和复核让地图更易用。|大家只画了操场。|打印地图的费用很高。|全段重点是制作和检查地图的过程。
试走的目的是什么？|检验路线说明是否清楚|测量同学跑步速度|选择最美的校门|根据新同学的反馈可以找出描述含糊处。
哪个细节最能说明地图得到改进？|把“往那边走”改成具体方向|用纸绘制|同学分组|修改使路线说明更明确。`,"同学们分组绘制校园地图，又请新同学照图试走。看到有人在岔路口停下，他们把“往那边走”改成了具体方向。");
    section("原文与观点",`作者支持哪种做法？|试行后收集意见再决定|立即永久封路|取消步行活动|最后一句给出作者的主张。
哪项是文中记录的事实？|周五试行了一次|所有居民都满意|车流一定会消失|试行时间明确，其他两项缺少依据。
“有同学”能否理解成全体同学？|不能，只指其中一部分|能，表示所有人|能，表示没有例外|“有”限定了意见的范围。
作者为何建议继续记录？|一次试行提供的信息有限|之前完全没试过|已经知道最终结论|时间和样本有限，继续记录可补充依据。`,"学校周五试行了步行入校。有同学说门口更安静，也有家长关心雨天接送。作者建议再记录几次，听取不同意见后再决定。");
    section("原文与观点",`哪项结论有原文依据？|本次观察中有鸟来访|每种鸟都爱这个水盘|水盘能让所有鸟留下|记录只说明观察期间的现象。
“可能”一词表示什么？|保留其他解释|结论已经确定|作者没有观察|它说明遮阴只是一个待检验的解释。
要检验遮阴的影响，下一步应怎样做？|比较其他条件相近、遮阴不同的水盘|只改变水盘和食物和位置|只写下最喜欢的解释|合理对照能帮助判断这一条件的影响。`,"观察小组在树下放了水盘，一周内见到几只鸟来饮水。他们写道，树荫可能让鸟愿意靠近，但还需要比较。");
  }
  if(subject==="life" && grade<=2){
    section("天气观察",`怎样知道此刻窗外在下雨？|看到雨滴正落下|看到一把收好的伞|看到地上有旧水印|正在落下的雨滴是直接观察到的证据。
地面上的落叶被吹动，最可能观察到了什么？|风|月光|回声|空气流动形成风，可以吹动落叶。
记录今天的天气，哪句话来自观察？|天空布满灰云|明年天天下雨|所有地方都晴朗|灰云是当时可以直接看到的。
晴天里把玩具放在阳光下，地上常出现什么？|影子|彩纸|泡泡|玩具挡住了阳光，会形成影子。
同一根旗杆的影子变了方向，可以怎样记录？|画出时间和影子朝向|只写旗杆颜色|只量书桌宽度|时间和影子的方向正是要比较的信息。
看到树枝摇动，想比较两天风的情况，宜观察什么？|同一地点树枝摆动程度|树下石子的颜色|铅笔的长度|在同一地点观察摆动有助于比较风的表现。`);
    section("认识动植物",`哪一样通常从种子里先长出来，帮助吸水？|根|花瓣|果皮|萌发时幼根向外生长，随后从周围吸水。
鸟的身体表面长着什么？|羽毛|鱼鳞|树皮|羽毛是鸟的典型特征。
哪种小动物有六条腿？|蚂蚁|蜘蛛|蜗牛|蚂蚁属于昆虫，成虫有三对足。
观察花盆里的幼苗，可以怎样做？|用眼看、画下变化|每天拔出来比一比|折断茎再接上|画图记录可以观察变化并保护幼苗。
哪一样是植物的果实？|苹果|柳叶|草根|苹果树开花后能结出苹果。
小鱼在水中用什么呼吸？|鳃|翅膀|爪子|鱼鳃可以帮助鱼从水中获取氧。
蚕宝宝通常吃什么？|桑叶|鹅卵石|棉线|常见的家蚕以桑叶为食。`);
    section("校园与家庭",`想知道下节是什么课，应该看哪里？|课程表|午餐碗|尺子|课程表按时段列出课程。
图书角的书看完后，应放在哪里？|原来的分类位置|水池里|操场上|归位便于下一位同学寻找。
在走廊拐角处怎样走更合适？|放慢脚步看前方|闭眼快跑|推着同学转弯|转弯时视线受限，减速有助于避让。
捡到同学的水杯却不知道失主，可以怎么做？|交给老师或失物招领处|写上自己的名字|藏进柜子|交到招领处便于失主找回。
给家里的袜子配对，最直接的依据是什么？|大小和花纹相同|摆放方向一样|都是今天洗的|同一双袜子的尺寸和样式通常相同。
洗完手后应怎样做？|关好水龙头|让水一直流|把纸巾塞进水口|关好水龙头可以避免浪费。
去学校前想检查书包，怎样比较可靠？|按当天课程表核对|随手拿一本书|只看书包颜色|对照课程逐项检查可以减少遗漏。`);
  }
  if(subject==="life" && grade>=3 && grade<=5){
    section("公共标识",`门上写着“推”，从这一侧怎样开门？|向前推门|向自己拉门|向上提门|“推”提示施力的方向。
展品旁画着一只手并加上禁止符号，表示什么？|请勿触摸|可以拿走|出口在此|禁止符号对应的动作是触摸。
走廊标有“出口 →”，出口往哪里走？|向右|向左|原路后退|箭头指向右方。
图书馆某区标有“请保持安静”，该怎样做？|放轻声音|打开扬声器|大声招呼同伴|标识提醒读者照顾其他人的阅读环境。
楼梯口写着“小心台阶”，主要提醒什么？|留意脚下高度变化|不要阅读楼层号|把门关上|台阶存在高低差，行走时要留心。`);
  }
  if(subject==="life" && grade>=6){
    section("科学观察",`要研究哪一个条件？|光照时长|花盆价格|种子数量和水量同时改变|两组设置的区别是光照时间。
为什么要使用同种幼苗？|减少品种差异的影响|保证结果一定相同|省去所有观察|相近的初始条件有利于比较。
怎样记录高度最便于比较？|每天同一时刻从土面量到苗顶|每天换一种单位又不标记|只记录最高的一次|一致的时间、起点和终点便于比较。
若其中一盆被碰倒，该怎样处理记录？|标明意外和影响|偷偷换成更高的苗|删去所有矮苗|意外会干扰比较，记录时需要说明。
只有两株苗时，哪种表述合适？|先报告这两株的结果|已经证明所有植物都这样|完全不用再观察|少量样本支持的结论范围有限。
如何提高结果的可靠性？|每种条件增加多株并重复观察|只挑符合预期的苗|每天改变全部条件|重复观察能减少个别植株差异的影响。
表中某天没测，应填什么？|缺测|零厘米|凭印象填平均值|未测量和测得零是不同情况。`,"同学用同种、初始高度相近的幼苗做对照，土壤和水量相同。甲组每天见光六小时，乙组每天见光三小时。");
    section("地理读图",`从车站到书店往哪个方向走？|向北|向南|向东|书店在车站的正北。
从书店到公园往哪个方向走？|向东|向北|向西|公园在书店正东。
公园位于车站的哪一侧？|东北|西北|西南|从车站先向北再向东，终点在东北。
车站到书店的图上距离为两厘米，实地直线距离多少？|400 米|100 米|2000 米|每厘米代表 200 米，两厘米代表 400 米。
两段路线的图上长度合计五厘米，对应实地长度多少？|1 千米|5 千米|100 米|五厘米对应 1000 米，也就是 1 千米。
如果把图纸转动，判断方向应参照什么？|图上的指北箭头|读者左手方向|纸上字体大小|指北箭头和地图会一起转动，仍指示图中的北方。
想知道地图上的虚线表示什么，应查哪里？|图例|纸张厚度|标题字数|图例解释地图符号。`,"读下面的街区示意图，图例和比例尺见图下方。");
    section("生活信息判断",`应依据哪项安排集合？|周四更新的学校通知|同学去年的笔记|校门口的旧海报|本次活动最新的正式通知直接说明安排。
两份材料的主要差异是什么？|集合地点|日期|活动名称|旧海报写东门，新通知写南门。
想确认活动是否取消，材料能说明什么？|新通知仍安排集合|一定已取消|改到下个月|变更地点不等于取消。
怎样帮助同伴核对消息？|转发完整的新通知及日期|只说“听说改了”|删掉发布单位|完整来源和日期方便核验。
朋友问返校时间，现有信息足够吗？|不足，需要查完整行程|足够，必定中午|足够，必定次日|两份材料都没有给出返校时间。
哪项属于推测？|改门可能是为了分流|新通知写着南门|海报上写着东门|原因没有在通知中说明。`,"周一的旧海报写着周五八点在东门集合。学校周四发布更新通知：同一活动改在南门集合，时间不变。");
  }

  // One focus question per grade makes the progression explicit within a band.
  const focus={
    en:[
      ["字母辨认","英文名字 Amy 的首字母是哪个？","A","M","Y","名字开头的大写字母是 A。"],
      ["日常问候","朋友问 How are you today? 怎么回答？","I'm fine, thanks.","It's mine.","It's a kite.","How are you 问候对方近况。"],
      ["短句理解","I have two pens. One is green. How many pens do I have?","Two.","One.","Three.","two pens 明确了总数。"],
      ["短句理解","Kit was reading when the bell rang. What was Kit doing at that moment?","Reading.","Running.","Eating.","was reading 表示铃响时正在读书。"],
      ["短句理解","Nora will visit the farm unless it rains. What could change her plan?","Rain.","A sunny day.","A free afternoon.","unless it rains 表示除非下雨。"],
      ["短文推断","Kai took an empty bag to the book sale and returned with a full one. What is most likely?","He brought books home.","He lost his bag.","The sale was cancelled.","书市和装满的袋子共同支持买书带回的推测。"],
      ["句子衔接","The survey included only volunteers. ___, its results may not represent everyone.","Therefore","For example","Similarly","样本有限是结论可能不具代表性的原因。"],
      ["短文推断","A poster says everyone loved the show. A survey found that eight of ten respondents liked it. Which claim fits the survey?","Most respondents liked it.","Every viewer liked it.","Only ten people saw it.","问卷只支持对这十位答卷者的描述。"]
    ],
    zh:[
      ["字词辨认","“开门”的“开”与哪个字意思相反？","关","看","走","开门和关门是方向相反的动作。"],
      ["语境辨词","一阵风吹过，柳条轻轻（　）起来。","摆动","游动","奔跑","柳条随风来回摇摆。"],
      ["短文信息","“小池把借来的书放回第二层书架。”书放在哪里？","第二层书架","书桌抽屉","第一层书架","句子直接交代了归还的位置。"],
      ["短文信息","“起先大家只用口头通知。后来，为免遗漏，班长贴出了清单。”做法改变的原因是什么？","避免遗漏","节省纸张","取消活动","“为免遗漏”直接说明目的。"],
      ["段意概括","“雨停了，队员先检查绳结，又清点工具，才继续上山。”这句话主要写什么？","出发前做检查","山路的景色","雨水的来源","检查绳结和清点工具都属于继续行进前的准备。"],
      ["病句辨析","“经过讨论，大家统一了一致的意见。”删去哪处能消除重复？","一致的","经过","大家","“统一了意见”已表达形成一致看法。"],
      ["原文与观点","“有人担心改用电子目录会增加学习成本。”文中明确陈述了什么？","有人提出担忧","成本必然增加","所有人都反对","“有人担心”介绍看法，没有证实后果。"],
      ["原文与观点","“调查只覆盖一个班，因此暂时不能推广结论。”后半句在论证中起什么作用？","限定结论适用范围","否定调查发生过","证明全校一致","调查范围限制了结论的推广。"]
    ],
    life:[
      ["校园与家庭","想知道失物招领箱在哪里，适合问谁？","值班老师","路边陌生游客","未到校的朋友","值班老师熟悉学校的安排。"],
      ["天气观察","早晨有雾、午间放晴，怎样记录更准确？","分别写下两个时段的天气","全天只写晴","全天只写雾","按时段记录可以保留天气变化。"],
      ["方向","操场图上北下南，食堂在教室左边。食堂在教室哪边？","西边","东边","南边","图上左方对应西方。"],
      ["自然观察","要比较布和纸的吸水情况，哪项应相同？","样品面积和加水量","材料种类","观察结果","保持其他条件相近才能比较材料的差异。"],
      ["地理读图","地图每格代表 50 米，从校门到车站沿路走 6 格，共多远？","300 米","56 米","30 米","6 个 50 米合计 300 米。"],
      ["科学观察","测同一桌长三次，其中一次结果差异很大，应先做什么？","检查读数和测法，再复测","只选最大的数","把三个数改成相同","检查操作并复测有助于识别异常原因。"],
      ["地理读图","同地两张地图，甲图每厘米代表 100 米，乙图每厘米代表 500 米。同一段路在哪张图上更长？","甲图","乙图","一定一样长","每厘米代表的实地距离越短，同一路段画得越长。"],
      ["生活信息判断","帖子说“雨天销量高，因此雨一定让每个人多买”。现有信息最多支持什么？","这些记录中两者同时变化","每个人都多买了","降雨是唯一原因","总体关联无法直接说明个人行为或唯一原因。"]
    ]
  };
  if(focus[subject])rows.push(focus[subject][grade-1]);
  return rows;
}

function streetMap(){
  return '<figure class="street-map" aria-label="街区图，北向上。书店在车站正北两格，公园在书店正东三格。">'+
    '<div class="map-grid" aria-hidden="true"><span class="map-north">↑ 北</span><span class="map-shop">书店</span><span class="map-park">公园</span><span class="map-stop">车站</span></div>'+
    '<figcaption>每格图上长度 1 厘米，代表实地 200 米。绿色圆点表示地点。</figcaption></figure>';
}
