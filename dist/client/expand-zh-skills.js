"use strict";

// Indices are permanent. Append future batches after the existing generators.
function expandZhSkills(grade) {
  const rows=[];
  function pairs(items, visit){
    items.forEach((a,i)=>{
      for(let j=i+1;j<items.length;j++)visit(a,items[j],i,j);
    });
  }

  if(grade<=5){
    // Two explicitly unsuitable classifiers per row avoid rejecting valid
    // alternatives when the same noun can take several classifiers.
    const words=[
      "本 棵 匹 书 画册 字典 练习册 百科全书",
      "辆 首 朵 汽车 公交车 货车 洒水车 消防车",
      "棵 首 本 小树 桃树 松树 白杨树 银杏树",
      "座 匹 首 山 大桥 水塔 灯塔 雕像",
      "把 辆 棵 雨伞 剪刀 梳子 折扇 铜锁",
      "张 棵 辆 白纸 照片 地图 明信片 入场券",
      "只 首 本 小狗 老虎 兔子 燕子 松鼠",
      "条 朵 匹 小鱼 毛巾 围巾 小路 山脉",
      "支 辆 棵 笔 铅笔 毛笔 钢笔 长笛",
      "朵 张 辆 花 白云 桃花 荷花 玫瑰",
      "颗 辆 首 糖 星星 珠子 钻石 螺丝钉",
      "首 辆 棵 歌 儿歌 古诗 童谣 民谣",
      "艘 匹 朵 船 小船 木船 游轮 货轮",
      "件 棵 首 衣服 上衣 毛衣 礼物 展品",
      "双 本 辆 鞋 袜子 筷子 手套 雨靴"
    ].map(s=>s.split(" "));
    pairs(words,([p,x,y,...n],[q,u,v,...m])=>{
      const a=n[grade-1], b=m[grade-1];
      const wrongA=x===q?y:x, wrongB=u===p?v:u;
      rows.push([grade<=2?"量词搭配":"量词","一（　）"+a+"，一（　）"+b+"。依次填哪两个量词最合适？",
        p+"、"+q,wrongA+"、"+q,p+"、"+wrongB,"常见的说法是“一"+p+a+"”和“一"+q+b+"”。"]);
    });
  }

  if(grade>=3 && grade<=5){
    // Selected excerpts from a single chronological chain. No ID is a
    // permutation-only version of another question.
    const chains=[
      "小苗的一生|把菜种播入土中|种子长出第一条根|嫩芽钻出土面|小苗长出好几片真叶|长大的植株开了花|花谢后结出果实",
      "寄出一张贺卡|取出一张空白贺卡|在卡上写好祝福|把写好的卡装进信封|封好信封口|把封好的信交给邮局|朋友收到寄来的贺卡",
      "制作书签|在纸上画出轮廓|沿画好的线剪下纸片|在剪下的纸片上写字|在写好字的纸片顶端打孔|把彩绳穿过小孔|系好穿过孔的彩绳",
      "借还一本书|在书架上找到想借的书|拿着选好的书去借书台|办完手续把书借走|在家读完借来的书|把读完的书送回图书馆|工作人员把归还的书放回原位",
      "从预赛到领奖|报名参加预赛|在预赛中获胜|收到晋级决赛的通知|按通知参加决赛|决赛成绩公布后得知自己获奖|上台领取决赛奖牌",
      "制作相册|按下快门拍照|从拍好的照片中选出几张|把选出的照片打印出来|把打印出的照片贴进册子|给贴好的照片写说明|把写完说明的相册送给朋友",
      "放风筝|把线系在风筝上|拉着系好的线跑起来|风筝刚刚离地|风筝升到最高处|收线让风筝慢慢降下|捡起落回地面的风筝",
      "制作陶杯|揉好一团陶泥|把揉好的泥捏成杯形|把捏好的杯坯晾干|把晾干的杯坯放进窑里|烧制完成后等待冷却|从窑里取出冷却的杯子",
      "拍一部短片|写出故事提纲|按提纲写成剧本|按写好的剧本拍摄|剪辑拍好的画面|给剪好的画面配音|放映配好音的短片",
      "调查同学的阅读习惯|确定要调查的问题|根据问题设计问卷|把设计好的问卷发给同学|收回填写完的问卷|统计收回的问卷中的答案|依据统计结果写报告",
      "制作班报|向同学们征稿|从收到的稿件中选文|把选出的文章排成版面|打印排好的样稿|按样稿上的批注修改|印发修改后的班报",
      "修补图书|翻书时发现书页破了|把破页的两边对齐|用胶带粘起对齐的破口|把贴好的胶带压平|合上修好的书|把合上的书放回书架"
    ];
    const tags="①②③④⑤";
    chains.forEach((line,id)=>{
      const [name,...events]=line.split("|");
      let sample=0;
      for(let mask=1;mask<64;mask++){
        const sequence=events.filter((_,i)=>mask&(1<<i));
        if(sequence.length!==grade)continue;
        sample++;
        if(grade<5 && (sample+id)%2===0)continue;
        const order=sequence.slice();
        let seed=mask+id*64;
        for(let i=order.length-1;i>0;i--){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          const j=(seed>>>8)%(i+1);
          [order[i],order[j]]=[order[j],order[i]];
        }
        const answer=sequence.map(e=>tags[order.indexOf(e)]);
        const swap=k=>{
          const wrong=answer.slice();
          [wrong[k],wrong[k+1]]=[wrong[k+1],wrong[k]];
          return wrong.join("");
        };
        rows.push(["句序排列","下面是“"+name+"”的几个片段。按事情发生的先后排序。"+
          order.map((e,i)=>tags[i]+e).join("。")+"。",answer.join(""),swap(mask%(grade-1)),swap((mask+1)%(grade-1)),
          "依次是"+sequence.join("，接着")+"。"]);
      }
    });
  }
  if(grade>=6){
    const repeat="意思重复", order="先后颠倒", match="搭配不当",
      subject="缺少主语", overlap="类别交叉", conflict="前后矛盾";
    // The last column, where present, is grammatical but changes a fact.
    const cases=[
      [repeat,"两个小组互相彼此鼓励。","两个小组互相鼓励。","“互相”和“彼此”只需用一个。"],
      [match,"我们要增高阅读速度。","我们要提高阅读速度。","“速度”可与“提高”搭配。"],
      [order,"我先寄出了这封信，然后才把它写好。","我先写好这封信，再把它寄出。","写好信在先，寄信在后。"],
      [subject,"通过这次比赛，使我结识了新朋友。","通过这次比赛，我结识了新朋友。","删去“使”，让“我”作主语。"],
      [repeat,"他提前预先准备了材料。","他提前准备了材料。","“提前”和“预先”意思相同。"],
      [match,"老师纠正了我的优点。","老师纠正了我的错误。","“纠正”通常与“错误”搭配。"],
      [order,"我先改正了这道题中的错误，才发现这个错误。","我先发现这道题中的错误，再改正它。","先发现错误，才能有针对性地改正。"],
      [overlap,"小店出售苹果、梨和水果。","小店出售苹果、梨等水果。","苹果和梨都属于水果。"],
      [repeat,"我们在门口相互互相问好。","我们在门口互相问好。","“相互”和“互相”意思相同。","我们在门口互相道别。"],
      [subject,"通过练习，使小林掌握了游泳技巧。","通过练习，小林掌握了游泳技巧。","删去“使”，让“小林”作主语。","通过练习，小林掌握了滑冰技巧。"],
      [match,"同学们改进了作文中的错别字。","同学们改正了作文中的错别字。","“错别字”要用“改正”，而“方法”等可以用“改进”。","同学们改进了查字典的方法。"],
      [overlap,"花坛里种着月季、菊花和花卉。","花坛里种着月季、菊花等花卉。","月季和菊花都是花卉，用“等”引出大类。","花坛里只种着月季。"],
      [order,"代表们先通过了草案，才开始首次表决是否通过它。","代表们先表决，再通过了草案。","表决在先，通过草案是表决的结果。","代表们表决后否决了草案。"],
      [repeat,"大约有三百人左右报名。","大约有三百人报名。","“大约”和“左右”都表示估计，保留一个即可。","正好有三百人报名。"],
      [subject,"经过反复讨论，使双方达成了共识。","经过反复讨论，双方达成了共识。","去掉“使”，主语“双方”便明确了。","经过反复讨论，双方仍有分歧。"],
      [match,"志愿者承担了维护秩序的态度。","志愿者承担了维护秩序的任务。","“承担”可以和“任务”搭配。","志愿者承担了编写手册的任务。"],
      [overlap,"展馆陈列着油画、水彩画和绘画作品。","展馆陈列着油画、水彩画等绘画作品。","油画和水彩画都属于绘画作品。","展馆只陈列油画。"],
      [repeat,"工程预计将于明年竣工完成。","工程预计将于明年竣工。","“竣工”已表示工程完成，还要保留“预计”。","工程去年已经竣工。"],
      [conflict,"维修后停机时间由六小时缩短到八小时。","维修后停机时间由六小时延长到八小时。","保留前后数值，从六小时到八小时是延长。","维修后停机时间由八小时缩短到六小时。"],
      [match,"新方案将缩小乘客的候车时间。","新方案将缩短乘客的候车时间。","时间有长短，宜用“缩短”。","新方案将延长乘客的候车时间。"],
      [repeat,"参观人数比上月减少下降了一成。","参观人数比上月减少了一成。","“减少”与“下降”表达重复，要保留变化幅度。","参观人数比上月减少了两成。"],
      [conflict,"产品合格率由百分之九十降低到百分之九十五。","产品合格率由百分之九十提高到百分之九十五。","保留两个百分数，变化方向应为提高。","产品合格率由百分之九十五降低到百分之九十。"]
    ];
    const start=(grade-6)*4;
    pairs(cases.slice(start,start+14),([p,a,b,x,c],[q,d,e,y,f],i,j)=>{
      const topic="病句辨析", why=x+y;
      if(grade===6){
        const k=(i+j)%3, choices=["仅甲句","仅乙句","两句都有"];
        rows.push([topic,"甲句“"+(k===1?b:a)+"”乙句“"+(k===0?e:d)+"”哪句有语病？",
          choices[k],choices[(k+1)%3],choices[(k+2)%3],why]);
      } else if(grade===7 && p!==q){
        const r=[repeat,order,match,subject,overlap].find(kind=>kind!==p && kind!==q);
        rows.push([topic,"甲句“"+a+"”乙句“"+d+"”依次指出两句的主要语病。",
          p+"、"+q,q+"、"+p,(i+j)%2?p+"、"+r:r+"、"+q,why]);
      } else if(grade===8){
        rows.push([topic,"甲句“"+a+"”乙句“"+d+"”哪组修改既通顺，又保留了原文的事实和数字？",
          b+e,c+e,b+f,why]);
      }
    });
  }
  return rows;
}
