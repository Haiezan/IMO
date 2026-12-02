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
      "支 辆 棵 笔 铅笔 毛笔 口琴 长笛",
      "朵 张 辆 花 白云 桃花 荷花 雪花",
      "颗 辆 首 糖 星星 珠子 钻石 螺丝钉",
      "首 辆 棵 歌 儿歌 古诗 童谣 民谣",
      "艘 匹 朵 船 小船 木船 游轮 货轮",
      "件 棵 首 衣服 上衣 毛衣 礼物 展品",
      "双 本 辆 鞋 袜子 筷子 手套 雨靴"
    ].map(s=>s.split(" "));
    pairs(words,([p,x,y,...n],[q,u,v,...m],i,j)=>{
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
        if(grade<5 && (sample++ +id)%2)continue;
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
  return rows;
}
