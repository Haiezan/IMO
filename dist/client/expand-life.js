"use strict";

// Original exercises about observing, reading maps and using evidence.
// https://www.moe.gov.cn/srcsite/A26/s8001/202204/t20220420_619921.html
// Each index is a saved ID. Freeze the inputs, iteration order and filters;
// add future batches AFTER the existing batches.
function expandLife(grade) {
  const rows = [];
  const add = (...row) => rows.push(row);
  function pairs(items, visit) {
    items.forEach((a, i) => {
      for (let j = i + 1; j < items.length; j++) visit(a, items[j], i, j);
    });
  }
  function match(topic, text, a, b, c, why) {
    const distractors=[a+"、"+c,c+"、"+b,b+"、"+c,c+"、"+a];
    add(topic,text,a+"、"+b,b+"、"+a,distractors[rows.length%4],why);
  }

  function early() {
    const nature = "认识动植物", home = "校园与家庭", sky = "天气观察";
    const animals = [
      ["羽毛","麻雀 喜鹊 鸭子 鸽子 燕子 公鸡"],
      ["六条腿","蜜蜂 蜻蜓 苍蝇 蝴蝶 蚂蚁 瓢虫"],
      ["鱼鳍","金鱼 鲤鱼 鲫鱼 草鱼 鲈鱼 带鱼"],
      ["四只脚","猫 狗 兔子 奶牛 绵羊 松鼠"]
    ];
    pairs(animals, ([p,x],[q,y],i,j) => {
      const xs=x.split(" "), ys=y.split(" ");
      const [r,z]=animals.find((_,k)=>k!==i && k!==j);
      xs.forEach((a,u)=>ys.forEach((b,v)=>{
        if ((u+v)%2!==grade-1) return;
        const why = a+"有"+p+"，"+b+"有"+q+"。";
        if (grade===1) {
          match(nature, "看长大后的"+a+"和"+b+"。它们各有什么？按顺序选。",p,q,r,why);
        } else {
          const c=z.split(" ")[(u+v)%6];
          const set=[a,b,c];
          set.push(...set.splice(0,(u+v)%3));
          match(nature, "动物卡上画着长大后的"+set.join("、")+"。先选有"+q+"的，再选有"+p+"的。",b,a,c,why);
        }
      }));
    });
    const parts = [
      ["根","胡萝卜 白萝卜 红薯"],
      ["种子","花生仁 黄豆 绿豆 蚕豆粒 红小豆"],
      ["果实","黄瓜 西红柿 茄子 丝瓜 桃子 葡萄"],
      ["叶","生菜叶 白菜叶 菠菜叶 薄荷叶"],
      ["茎","甘蔗 藕 土豆 生姜"]
    ];
    pairs(parts,([p,x],[q,y],i,j)=>{
      if (grade===1 && j===4) return;
      const [r]=parts.find((_,k)=>k!==i && k!==j);
      x.split(" ").forEach((a,u)=>y.split(" ").forEach((b,v)=>{
        if (grade===2 && j!==4 && (u+v)%2) return;
        const why = "平时吃的"+a+"是植物的"+p+"，"+b+"是植物的"+q+"。"
          + (q==="茎" && b!=="甘蔗" ? b+"长在地下，也是茎。" : "");
        if (grade===1) {
          match(nature,"吃"+a+"和"+b+"，主要吃的是植物的哪两个部分？按顺序选。",p,q,r,why);
        } else {
          const c=parts.find(row=>row[0]===r)[1].split(" ")[0];
          match(nature,"把"+[a,b,c].sort().join("、")+"按常吃的部分分组。哪两样依次放在“"+p+"”组和“"+q+"”组？",a,b,c,why);
        }
      }));
    });

    const tools = [
      ["画圆","圆规"],["量课本的长","直尺"],["擦掉铅笔字","橡皮"],["给纸片上色","彩笔"],
      ["粘贴纸花","胶棒"],["看清小虫的细纹","放大镜"],["量气温","温度计"],["称水果","秤"],
      ["给足球打气","打气筒"],["扫地上的灰","扫帚"],["擦桌上的水","抹布"],["照亮暗角","手电筒"],
      ["给花浇水","洒水壶"],["梳头发","梳子"],["刷牙","牙刷"],["看时间","钟表"]
    ];
    pairs(tools,([a,p],[b,q],i,j)=>{
      const [c,r]=tools[(j+1)%tools.length===i ? (j+2)%tools.length : (j+1)%tools.length];
      const why = p+"常用来"+a+"，"+q+"常用来"+b+"。";
      if (grade===1) match(home,"先"+a+"，再"+b+"。按顺序选最合适的工具。",p,q,r,why);
      else match(home,"卡片上画着"+p+"和"+q+"。按这个顺序，它们最适合帮你做哪两件事？",a,b,c,why);
    });
    const classes=["语文","数学","美术","体育","音乐","科学","劳动","书法"];
    pairs(classes,(a,b,i,j)=>classes.forEach((c,k)=>{
      if (k===i || k===j) return;
      const first=(i+j+k)%2===0;
      if (grade===1) {
        const slot=first?"一":"二";
        const plan=first?[c,b]:[a,c];
        add(home,"课表上先是"+a+"，再是"+b+"。老师说第"+slot+"节改上"+c+"。现在先后上什么？",
          plan.join("、"),a+"、"+b,first?a+"、"+c:c+"、"+b,"只改第"+slot+"节，另一节照常上。");
      } else {
        const slot=first?"一":"二";
        const plan=first?[c,b,a]:[a,c,b];
        add(home,"三节课依次是"+[a,b,c].join("、")+"。第"+slot+"节和第三节对换。新课表是哪张？",
          plan.join("、"),(first?[a,c,b]:[c,b,a]).join("、"),[b,a,c].join("、"),
          "把"+(first?a:b)+"和"+c+"换个位置，"+(first?b:a)+"的位置不变。");
      }
    }));

    const weather = [
      ["雨滴落下来","下雨"],["雪花飘下来","下雪"],["旗子被吹得飘起来","有风"],
      ["白茫茫的雾遮住了远处的楼","有雾"],["听见天上打雷","有雷声"],
      ["蓝天上看不到云","晴空"],["一大片灰云盖住天空","阴天"],["天上出现彩色的弧线","有彩虹"]
    ];
    weather.forEach(([a,p],i)=>weather.forEach(([b,q],j)=>{
      if(i===j)return;
      const [c,r]=weather.find((_,k)=>k!==i && k!==j);
      const why = "“"+a+"”对应“"+p+"”，“"+b+"”对应“"+q+"”。";
      if(grade===1) match(sky,"上午"+a+"，下午"+b+"。两次观察依次记什么？",p,q,r,why);
      else match(sky,"周一记着“"+p+"”，周二记着“"+q+"”。哪组观察按顺序支持这两条记录？",a,b,c,why);
    }));
    const days=["周一","周二","周三"];
    pairs(weather,([a,p],[b,q],i,j)=>{
      for(let d=0;d<3;d++){
        const odd=(i+j+d)%2===0;
        const obs=days.map((day,k)=>day+(odd===(k===d)?p:q));
        const other=days.filter((_,k)=>k!==d);
        if(grade===1) {
          add(sky,"中午的记录是"+obs.join("、")+"。哪天记的和另外两天不同？",
            days[d],...other,obs[d]+"，另外两天记的都是“"+(odd?q:p)+"”。");
        } else {
          add(sky,"值日生写下"+obs.join("、")+"。哪两天的记录都能用“"+(odd?b:a)+"”来说明？",
            other.join("和"),days[d]+"和"+other[0],days[d]+"和"+other[1],
            "“"+(odd?b:a)+"”对应“"+(odd?q:p)+"”，出现在"+other.join("和")+"的记录里。");
        }
      }
    });
  }

  function maps() {
    const topic="地理读图", compass=["北","东北","东","东南","南","西南","西","西北"];
    const orient=n=>compass[(n+16)%8];
    if(grade<=6){
      // A rotated plan tests the relation of two locations, not a north-up convention.
      const sides=["上","右上","右","右下","下","左下","左","左上"];
      const angle=grade<=4?2:1;
      for(let pole=0;pole<8;pole+=angle) {
        for(let d=0;d<8;d++){
          const way=d-pole+(grade%2===0?4:0);
          if(grade>=5 && pole%2===0) continue;
          add(grade<=5?"方向":topic,
            "指北针指向图的"+sides[pole]+"方。车站画在书店的"+sides[d]+"方。"
             +(grade%2===0?"从车站看书店":"从书店看车站")+"，它在实际的哪个方向？",
            orient(way),orient(way+4),orient(way+2),
            "把图转到北朝上，车站在书店的"+orient(d-pole)+"方。"+
            (grade%2===0?"反过来看，方向相反。":""));
        }
      }
      // On each trip, both turns matter. When the first and last legs are
      // opposed, their lengths determine which way the endpoint lies.
      for(let h=0;h<8;h+=2) for(const spin of [-2,2]) {
        for(let a=1;a<=4;a++) for(let c=1;c<=4;c++){
          const side=spin===2?"右":"左", cross=orient(h+spin);
          const off=h+spin-(spin/2)*Math.sign(a-c);
          const reverse=grade===4||grade===6;
          const dir=off+(reverse?4:0);
          const turn=grade<=4;
          const start=turn?"面向"+orient(h)+"走":"沿图向"+orient(h)+"走";
          const trip=start+a+"格，"+(turn?side+"转一个直角":"向"+cross)+"走"+(Math.abs(a-c)||2)+"格，再"+
            (turn?side+"转一个直角":"向"+orient(h+4))+"走"+c+"格。";
          add(grade<=5?"方向":topic,"在正方格地图上，"+trip+(reverse?"起点在终点":"终点在起点")+"的哪一方？",
            orient(dir),orient(dir+4),orient(dir+(a<c?1:-1)),
            "中段朝"+cross+"。首尾两段方向相反，"+(a===c?"刚好抵消":"相抵后还向"+orient(a>c?h:h+4)+"走了"+Math.abs(a-c)+"格")+
            "。终点在起点的"+orient(off)+"方。"+(reverse?"找起点时要反过来看。":""));
        }
      }
    }
    if(grade>=5){
      // Compare routes represented at different scales, including exact ties.
      const units=[50,100,150,200,250,300,400,500];
      pairs(units,(a,b,i,j)=>{
        for(let k=0;k<4;k++){
          const u=2+(i+j+k+grade)%7, v=1+(k+grade)%4;
          const prompt=(n,length)=>grade<=6?"每格代表"+n+"米，路线长"+length+"格":
            "比例尺为1∶"+(n*100)+"，图上路线长"+length+"厘米";
          const shorter=grade%2===0;
          const index=a*u===b*v?2:(a*u<b*v)===shorter?0:1;
          const choices=["甲路线","乙路线","两条一样长"];
          add(topic,"甲图"+prompt(a,u)+"。乙图"+prompt(b,v)+"。哪条路线的实地长度更"+(shorter?"短":"长")+"？",
            choices[index],choices[(index+1)%3],choices[(index+2)%3],
            (grade>=7?"按比例尺把图上厘米换成实地厘米，再除以100换成米。":"每格代表的距离乘以格数。")+
            "甲是"+a+"×"+u+"＝"+a*u+"米，乙是"+b+"×"+v+"＝"+b*v+"米。");
        }
      });
    }
    if(grade>=7){
      const label=(x,y)=>(y===0?"赤道":(y>0?"北纬":"南纬")+Math.abs(y)+"°")+"，"+
        (x===0?"本初子午线":(x>0?"东经":"西经")+Math.abs(x)+"°");
      const points=[];
      for (const y of [-20,0,20]) for(const x of [-40,-20,0,20,40]) points.push([x+(grade===8?y/4:0),y]);
      pairs(points,([a,b],[c,d],i,j)=>{
        const swap=(i+j)%2;
        const east = Math.sign(c-a)*(swap?-1:1), north = Math.sign(d-b)*(swap?-1:1);
        const dx=east===0?"":east>0?"东":"西", dy=north===0?"":north>0?"北":"南";
        const dir=compass.indexOf(dx+dy);
        const loc1=swap?label(c,d):label(a,b), loc2=swap?label(a,b):label(c,d);
        const code="甲地在"+loc1+"，乙地在"+loc2+"。";
        if (grade===7) {
          add(topic,code+"按经纬网，乙在甲的哪个方向？经度和纬度都不同时，把两个方向合起来。",
            orient(dir),orient(dir+2),orient(dir+4),
            (dy?"纬度显示乙偏"+dy:"两地同纬度")+"，"+(dx?"经度显示乙偏"+dx:"两地同经度")+"。");
        } else {
          const degrees=(swap?a-c:c-a), amount=Math.abs(degrees)*4;
          const values=amount?["领先"+amount+"分钟","落后"+amount+"分钟","相同"]:["相同","领先80分钟","落后80分钟"];
          const which=degrees<0?1:0;
          add(topic,code+"经度每向东1°，地方时就领先4分钟。乙的地方时与甲相比怎样？",
            values[which],values[(which+1)%3],values[(which+2)%3],
            degrees===0?"同一经线上的地方时相同，与纬度无关。":"乙在甲以"+dx+"，经度相差"+Math.abs(degrees)+"°，地方时相差"+amount+"分钟。");
        }
      });
    }
  }

  function science() {
    const topic=grade<=5?"自然观察":"科学观察";
    // Three factors with two settings apiece. Changing a single bit
    // gives a controlled comparison. Changing two introduces a confounder.
    const studies=[
      ["布片晾干的时间","材质 棉布 麻布","通风情况 有风 无风","折叠方式 对折 平铺"],
      ["糖溶解的时间","水温 温水 冷水","糖的形态 糖块 糖粉","搅拌情况 搅拌 静置"],
      ["纸桥能承受的重量","纸张种类 卡纸 报纸","桥面形状 波浪形 平直形","跨度 跨10厘米 跨15厘米"],
      ["小车滑下斜坡的时间","车上载重 载1块积木 载2块积木","坡面材料 木板 塑料板","坡度 缓坡 陡坡"],
      ["纸飞机飞行的距离","纸张厚度 厚纸 薄纸","机翼宽度 宽翼 窄翼","起飞高度 高1米 高2米"],
      ["冰块融化的时间","容器材料 玻璃碗 陶瓷碗","室温 室温18度 室温25度","冰块形状 球形 方块形"],
      ["影子的长度","木棒高度 短棒 长棒","光源高度 高处照 低处照","光源与棒的水平距离 水平相距1米 水平相距2米"],
      ["球第一次弹起的高度","球的种类 网球 篮球","落地表面 地毯 瓷砖","释放高度 从1米处 从半米处"],
      ["纸巾吸水的量","纸巾品牌 甲牌 乙牌","层数 一层 两层","浸水时间 浸5秒 浸10秒"],
      ["沙漏漏完的时间","沙粒大小 细沙 粗沙","孔径 小孔 大孔","沙的质量 沙重50克 沙重100克"],
      ["玩具降落伞下落的时间","伞面形状 圆形 方形","绳长 长绳 短绳","挂重 挂1枚硬币 挂2枚硬币"],
      ["风车每分钟转的圈数","叶片数 四片 六片","风速 弱风 强风","叶片材质 纸片 塑料片"]
    ];
    studies.forEach(([result,...data],n)=>{
      const factors=data.map(x=>x.split(" "));
      const settings=mask=>factors.map(([,x,y],k)=>mask&(1<<k)?y:x).join("、");
      for(let focus=0;focus<3;focus++){
        const second=(focus+1)%3, third=(focus+2)%3;
        const [x,y,z]=[focus,second,third].map(k=>factors[k][0]);
        for(let base=0;base<8;base++){
          if(base&(1<<focus)) continue;
          const m=(n+base)%2?base:base^(1<<focus);
          const a=settings(m), b=settings(m^(1<<focus));
          const c=settings(m^(1<<focus)^(1<<second)), d=settings(m^(1<<third));
          const goal="要研究"+x+"是否影响"+result+"。";
          const why="只改变"+x+"，保持"+y+"和"+z+"等其余条件相同。";
          if(grade===3) {
            add(topic,"比较"+result+"。第一组是"+a+"，第二组是"+b+"。两组哪一点不同？",
              x,y,z,"逐项比较，只有"+x+"不同，"+y+"和"+z+"都一样。");
          } else if(grade===4) {
            add(topic,goal+"第一组的条件是"+a+"，第二组应选哪组条件？",b,c,d,why);
          } else if(grade===5 || grade===6) {
            const order=[a,b,c];
            order.push(...order.splice(0,(base+n+focus)%3));
            const index=value=>"甲乙丙"[order.indexOf(value)];
            const group=(u,v)=>order.filter(e=>e===u||e===v).map(index).join("和");
            const plans=order.map(x=>index(x)+"组为"+x+"。").join("");
            if(grade===5) add(topic,goal+plans+"其余条件相同，应比较哪两组？",
              group(a,b),group(a,c),group(b,c),why);
            else add(topic,"观察"+result+"。"+plans+"其余条件相同。哪两个因素都能各自找到只改变它的对照？",
              x+"和"+y,x+"和"+z,y+"和"+z,group(a,b)+"只改变"+x+"，"+group(b,c)+"只改变"+y+"。"+z+"始终不变。");
          } else if(grade===7) {
            add(topic,goal+"甲组为"+a+"，乙组为"+c+"。除"+x+"外，哪项也发生了变化，妨碍判断？",
              y,z,"没有其他条件变化","观察到的差异还可能与"+y+"有关。"+why);
          } else {
            add(topic,"研究"+result+"。甲组为"+a+"，乙组为"+c+"。想加一组，和甲比较"+x+"的影响，和乙比较"+y+"的影响。该怎么设？",
              b,settings(m^(1<<second)),d, "新增组与甲只在"+x+"上不同，与乙只在"+y+"上不同。三组的"+z+"一致。");
          }
        }
      }
    });

    if(grade<=4) {
      const instruments=[
        ["水的温度","温度计","摄氏度"],["小球的质量","天平","克"],["赛跑的用时","秒表","秒"],
        ["旗杆的影长","卷尺","米"],["一杯水的体积","量筒","毫升"],["一天的降水量","雨量器","毫米"],
        ["风速","风速计","米每秒"],["坡板与地面的夹角","量角器","度"],["拉动小车的力","弹簧测力计","牛顿"]
      ];
      pairs(instruments,([a,p,u],[b,q,v],i,j)=>{
        const [,r,w]=instruments.find((_,k)=>k!==i&&k!==j);
        const why="用"+p+"测"+a+"，用"+q+"测"+b+"。";
        if(grade===3) match(topic,"测"+a+"和"+b+"，依次要选哪两种工具？",p,q,r,why);
        // Avoid swapping convertible units such as mm and m.
        else match(topic,"记录表先填"+a+"，再填"+b+"。哪组工具和常用单位的搭配最合适？",
          p+"（"+u+"）",q+"（"+v+"）",r+"（"+w+"）",why+"两项可以分别用"+u+"和"+v+"来记录。");
      });
    }
  }

  function signs() {
    const topic="公共标识";
    const signs=[
      ["请勿触摸","不碰展品","可以摸展品"],["请勿拍照","不拍照片","可以拍照片"],
      ["请勿饮食","不吃东西","可以吃东西"],["保持安静","放轻说话声","可以大声喊叫"],
      ["排队等候","按先来后到排队","可以插队"],["禁止攀爬","不能爬上去","可以爬上去"],
      ["单向通行","只按指定方向走","可以逆行"],["小心地滑","留意地面打滑","留意头顶低梁"],
      ["禁止奔跑","走动时不能跑","可以追跑"],["禁止游泳","不能下水游泳","可以下水游泳"],
      ["请勿投喂","不给动物喂食","可以给动物喂食"],["小心碰头","留意头上的障碍","留意脚下积水"],
      ["请勿践踏草坪","不踩草地","可以踩草地"],["仅限工作人员","非工作人员不能进入","只许游客进入"],
      ["凭票入场","进场要出示票","无票也能进场"],["暂停开放","暂时不能参观","现在可以参观"],
      ["小心台阶","留意脚下高低","留意头顶树枝"],["下车推行","下车推着车走","可以骑车通过"],
      ["靠右通行","沿右侧走","沿左侧走"],["施工绕行","绕开施工区走","穿过施工区走"]
    ];
    pairs(signs,([a,p,r],[b,q,s],i,j)=>{
      const why="“"+a+"”的意思是"+p+"，“"+b+"”的意思是"+q+"。";
      if(grade===3) add(topic,"两块提示牌分别写着“"+a+"”和“"+b+"”。按顺序看，哪组理解都对？",
        p+"，"+q,r+"，"+q,p+"，"+s,why);
      if(grade===4) {
        const other=signs.find((_,k)=>k!==i&&k!==j)[0];
        match(topic,"甲处要提示“"+p+"”，乙处要提示“"+q+"”。按顺序选最贴切的提示牌。",a,b,other,why);
      }
      if(grade===5){
        const choices=["仅第一条","仅第二条","两条都有误"];
        const k=(i*2+j)%3;
        add(topic,"讲解稿说“"+a+"”表示"+(k===1?p:r)+"，“"+b+"”表示"+(k===0?q:s)+"。哪条解读有误？",
          choices[k],choices[(k+1)%3],choices[(k+2)%3],why);
      }
    });
  }

  function schedules() {
    const topic=grade<=5?"生活常识":"生活信息判断";
    const days=["周一","周二","周三","周四","周五","周六","周日"];
    const replacements=new Set();
    pairs(days,(a,b,i,j)=>days.forEach((c,k)=>{
      if (k===i||k===j) return;
      const [both,solo]=(i+j+k)%2===0?[a,b]:[b,a];
      const plan=a+"和"+b, extra=[both,c].sort((x,y)=>days.indexOf(x)-days.indexOf(y)).join("和");
      if(grade===3) add(topic,"本周图书馆只在"+plan+"开放，你只在"+extra+"有空。哪天能去？",
        both,solo,c,"在开放日和空闲日中都能找到"+both+"。");
      if(grade===4) add(topic,"少年宫本周"+plan+"有合唱排练，"+extra+"有棋课。想选一天只参加棋课，而且不耽误排练，应选哪天？",
        c,both,solo,"棋课的两天中，"+both+"还要排练，"+c+"没有排练。");
      if(grade===5) add(topic,"旧通知说展厅本周只在"+plan+"开放。新通知改为只在"+extra+"开放。哪个原来的开放日取消了？",
        solo,c,both,both+"仍然开放，"+c+"是新增的，"+solo+"不在新安排里。");
      if(grade>=6){
        const d=days.filter(day=>day!==a&&day!==b&&day!==c)[(i+j+k)%4];
        const list=(...xs)=>xs.sort((x,y)=>days.indexOf(x)-days.indexOf(y)).join("、");
        if(grade===6) {
          const key=list(solo,d)+both+c;
          if(replacements.has(key)) return;
          replacements.add(key);
          add(topic,"本周可预约的日期原为"+list(a,b,d)+"。今天通知把"+both+"改成"+c+"，其他日期不变。现在能约哪些天？",
            list(solo,c,d),list(both,c,d),list(solo,c,both),"从旧表删去"+both+"，补上"+c+"，保留"+list(solo,d)+"。");
        }
        if(grade===7) {
          const t=(i+j+k)%3;
          const from=t===1?c:both, to=t===2?solo:d;
          const choices=["没有符合的日期",both,solo];
          add(topic,"本周展馆仅"+plan+"开放，讲解员原定仅"+extra+"有空。新通知把讲解员有空的"+from+"改成"+to+"。哪天既能进馆又有讲解员？",
            choices[t],choices[(t+1)%3],choices[(t+2)%3],
            "更新后讲解员有空的日期是"+list(t===1?both:c,to)+"，与开馆日期相比，"+(t===0?"没有重合。":"只有"+choices[t]+"重合。"));
        }
        if(grade===8) add(topic,"场馆本周仅"+list(a,b,d)+"开放。团队可选"+list(both,c,d)+"来访。领队除"+extra+"外都有空。哪天可由领队带队进馆？",
          d,solo,both,"团队可选的开放日有"+list(both,d)+"。排除领队没空的"+both+"，剩下"+d+"。");
      }
    }));
  }

  function evidence() {
    // Each miniature report has a narrow, supported finding and a specific
    // interpretation the evidence cannot establish.
    const reports=[
      ["到场的20位家长中12位赞成","到场者过半赞成","全校家长过半赞成","到场者不能直接代表全校家长"],
      ["借书记录有90笔","发生了90次借阅","有90位不同的借书人","同一人可能多次借书"],
      ["周三没测气温","周三读数缺失","周三气温为零度","缺测和测得零不同"],
      ["学校计划周五植树","植树安排在周五","树已种好","计划不能证明活动已经完成"],
      ["两班的平均身高相同","两班平均值一样","两班最高的同学一样高","平均值相同不能确定最大值"],
      ["抽查的8支笔都能写","这8支笔都能用来写字","整箱笔都没有问题","抽查只直接检验了这8支笔"],
      ["换书架后借阅量上升","两件事先后发生","全是换书架的功劳","先后发生不能排除其他原因"],
      ["三份报道都转载同一条消息","三份报道用的是同一来源","已有三份独立证据","多次转载不会增加独立来源"],
      ["今天中午比昨天中午暖","两天中午温度不同","今天全天都更暖","中午的记录不能代表其他时段"],
      ["本届比赛允许两人组队","可以两人一组","必须两人一组","允许不等于必须"],
      ["博物馆周一闭馆","周一不能进馆参观","周二一定开放","闭馆说明只涉及周一"],
      ["去年报名人数比前年多","去年报名人数增加","今年报名人数还会增加","过去的变化不能确定未来"],
      ["两只钟走时有差别","两只钟的计时结果不同","走得快的那只更准确","没有标准时间作参照就无法判断谁更准"]
    ];
    pairs(reports,([a,p,r,x],[b,q,s,y],i,j)=>{
      const topic="生活信息判断", intro="两则简报写道：“"+a+"。”“"+b+"。”";
      if (grade===6) add(topic,intro+"哪一组说法都能得到简报支持？",
        p+"，"+q,r+"，"+q,p+"，"+s,x+"。"+y+"。");
      if (grade===7) {
        const k=(i+2*j)%3, choices=["仅甲","仅乙","甲和乙"];
        add(topic,intro+"甲推断“"+(k===1?p:r)+"”，乙推断“"+(k===0?q:s)+"”。谁的推断超出了证据范围？",
          choices[k],choices[(k+1)%3],choices[(k+2)%3],x+"。"+y+"。");
      }
      if (grade===8) add(topic,intro+"哪些结论都需要补充证据才能成立？",
        r+"，"+s,p+"，"+s,r+"，"+q,x+"。"+y+"。");
    });

    // Different starting values, trends and sample sizes can reverse rankings.
    const readings=[[6,9,8],[4,5,6],[5,9,7],[6,8,8],[4,6,5],[8,4,9],[6,6,5],
      [9,8,6],[7,9,8],[7,7,7],[8,6,4],[9,4,7],[6,7,8]];
    pairs(readings,(a,b)=>{
      const compare=(x,y)=>x===y?2:x>y?0:1;
      const total=xs=>xs.reduce((u,v)=>u+v,0);
      const gap=xs=>Math.max(...xs)-Math.min(...xs);
      let prompt,why,k,choices;
      if(grade===6){
        prompt="记录连续三天的降水量（毫米）。甲站为"+a.join("、")+"，乙站为"+b.join("、")+"。这三天哪个站的降水总量更大？";
        why="三天的降水量相加，甲站共"+total(a)+"毫米，乙站共"+total(b)+"毫米。";
        k=compare(total(a),total(b));
        choices=["甲站","乙站","一样大"];
      } else if (grade===7) {
        prompt="甲、乙两地连续三天中午的气温（摄氏度）分别是"+a.join("、")+"和"+b.join("、")+"。用这三次读数的最大值减最小值衡量波动，哪地波动更大？";
        why="先分别找每地的最高和最低读数。甲地两者相差"+gap(a)+"度，乙地相差"+gap(b)+"度。";
        k=compare(gap(a),gap(b));
        choices=["甲地","乙地","一样大"];
      } else {
        // The categories are exclusive. Their sum is the sample size.
        prompt="调查上学方式，每人只选一种。步行、骑车、乘车的人数依次为甲组"+a.join("、")+"人，乙组"+b.join("、")+"人。各组受访者中步行的比例哪组更高？";
        why="分母取各组总人数。甲组是"+a[0]+"/"+total(a)+"，乙组是"+b[0]+"/"+total(b)+"，通分后比较。";
        k=compare(a[0]*total(b),b[0]*total(a));
        choices=["甲组","乙组","一样高"];
      }
      add("科学观察",prompt,choices[k],choices[(k+1)%3],choices[(k+2)%3],why);
    });
  }

  if(grade<=2) early();
  else {
    maps();
    science();
    if(grade<=5) signs();
    schedules();
    if(grade>=6) evidence();
  }
  return rows;
}
