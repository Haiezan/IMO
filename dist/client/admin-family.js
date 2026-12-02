"use strict";
const familyCategories={chinese:"语文",math:"数学",english:"英语",reading:"阅读",sport:"运动",music:"乐器",art:"艺术",chore:"家务",habit:"生活习惯",custom:"自定义"};
const familyDifficulty=["单步","独立常规","多步骤","迁移挑战","持续探究"];
const familyRewardStates={pending:"待确认",fulfilled:"已兑现",rejected:"已退回",cancelled:"已取消"};

function familyMutation(owner){
  // Keep the same token after a lost response, including on plain HTTP LAN origins.
  let fingerprint="",requestId="";
  return async data=>{
    const next=JSON.stringify(data);
    if(next!==fingerprint){
      fingerprint=next;
      requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    }
    return api("/api/admin/family",{...data,owner,requestId});
  };
}

function familySubmit(form,label,handler,owner){
  const button=node("button",label,"primary"),send=familyMutation(owner);
  form.append(button);
  form.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled)return;
    form.querySelector("[role=alert]")?.remove();
    button.disabled=true;
    const old=button.textContent;
    button.textContent="处理中…";
    try{await handler(Object.fromEntries(new FormData(form)),send);}
    catch(error){errorAt(form,error);}
    finally{button.disabled=false;button.textContent=old;}
  };
}

function familyAction(label,owner,command,warning){
  const send=familyMutation(owner);
  return action(label,async()=>{
    if(warning&&!confirm(warning))return;
    await send(command);
    await renderRoute();
  });
}

function familyField(form,label,name,options,value,attrs={}){
  const input=field(form,label,name,options,value,attrs.type||"text");
  const {wide,type,...rest}=attrs;
  Object.assign(input,rest);
  if(wide)input.parentNode.className="wide";
  return input;
}

function familyList(items,render,empty){
  if(!items.length)return node("p",empty,"muted");
  const list=node("ul",null,"family-list");
  items.forEach(item=>{
    const li=node("li");
    render(li,item);
    list.append(li);
  });
  return list;
}

function familyPager(key,current,total,p){
  const navigation=node("div",null,"pager"),last=Math.max(1,Math.ceil(total/25));
  if(last<=1)return navigation;
  if(current>1)navigation.append(link("上一页",routeUrl("family",{...p,[key]:current-1})));
  navigation.append(node("span",current+" / "+last));
  if(current<last)navigation.append(link("下一页",routeUrl("family",{...p,[key]:current+1})));
  return navigation;
}

function familyScaleEditor(owner,scale) {
  const details=node("details",null,"panel"), form=node("form",null,"family-form");
  details.append(node("summary","调整任务积分规则"),
    node("p","新的五档分值用于此后分配给这个孩子的任务。已分配任务沿用原分值。","muted"));
  familyDifficulty.forEach((name,i)=>familyField(form,name,"tier"+i,null,scale[i],
    {type:"number",min:1,max:99,required:true}));
  familySubmit(form,"保存积分规则",async(values,send)=>{
    const amounts=familyDifficulty.map((_,i)=>Number(values["tier"+i]));
    await send({action:"setPointScale",amounts,previous:scale});await renderRoute();
  },owner);
  details.append(form);
  return details;
}

function familyTaskEditor(owner,snapshot){
  const box=panel("分配任务"),form=node("form",null,"family-form");
  const name=familyField(form,"任务名称","title",null,"",{wide:true,required:true,maxLength:60});
  familyField(form,"怎样算完成","condition",null,"",{wide:true,required:true,maxLength:200});
  familyField(form,"类别","category",Object.entries(familyCategories),"reading");
  familyField(form,"难度与积分","difficulty",familyDifficulty.map((text,i)=>[i+1,text+" · "+snapshot.pointScale[i]+" 分"]),1);
  familyField(form,"预计分钟","minutes",null,5,{type:"number",min:1,max:180,required:true});
  familyField(form,"打卡后","review",[["1","等待家长审核"],["0","立即确认"]],"1");
  familyField(form,"开始日期","startDay",null,snapshot.today,{type:"date",min:snapshot.today,required:true});
  familyField(form,"重复","repeat",[["once","仅当天"],["daily","每天"]],"once");
  familySubmit(form,"分配给这个孩子",async(data,send)=>{
    await send({...data,action:"createTask",minutes:Number(data.minutes),difficulty:Number(data.difficulty),review:data.review==="1"});
    await renderRoute();
  },owner);
  const helper=node("details"),plan=node("form",null,"family-form"),notice=node("p",null,"family-notice");
  notice.hidden=true;notice.setAttribute("role","status");
  helper.append(node("summary","根据日程起草一个小任务"),node("p","主机上的模型可根据已有作业和日常安排起草一项任务。生成后可在下方修改。","muted"));
  familyField(plan,"已有课程、作业或家务","activity",null,"",{wide:true,maxLength:120});
  familyField(plan,"当前兴趣（选填）","interests",null,"",{wide:true,maxLength:80});
  familyField(plan,"想安排的类别","category",Object.entries(familyCategories),"reading");
  familyField(plan,"熟悉程度","ability",["需要陪伴","正在熟悉","可以独立完成"].map(x=>[x,x]),"正在熟悉");
  familyField(plan,"年龄（选填）","age",null,"",{type:"number",min:3,max:18});
  familyField(plan,"今天可用的总分钟数","available",null,15,{type:"number",min:1,max:180,required:true});
  familySubmit(plan,"生成草稿",async(data,send)=>{
    const result=await send({...data,action:"suggest",age:data.age?Number(data.age):null,available:Number(data.available)});
    notice.hidden=false;notice.textContent=result.message;
    if(result.draft){
      for(const [key,value] of Object.entries(result.draft))form.elements.namedItem(key).value=key==="review"?(value?"1":"0"):value;
      name.focus();
    }
  },owner);
  helper.append(plan);box.append(helper,notice,form);
  return box;
}

function familyApprovals(owner,data,p){
  const box=panel("打卡审核");
  box.append(familyList(data.pending,(li,r)=>{
    const command={action:"reviewTask",task:r.task,day:r.day,version:r.version};
    li.append(node("strong",r.title),node("p",r.day+" · "+r.condition));
    if(r.note)li.append(node("p",r.note));
    li.append(familyAction("确认完成",owner,{...command,decision:"approve"}),
              familyAction("请再试试",owner,{...command,decision:"reject"},"退回这次打卡，今天的任务可以重新提交。"));
  },"当前没有待审核的打卡。"),familyPager("reviewPage",Number(p.reviewPage)||1,data.reviewTotal,p));
  return box;
}

function familyRewardEditor(owner,data){
  const box=panel("家庭奖励"),form=node("form",null,"family-form");
  box.append(node("p","可约定一次共同活动、选择周末去处或一件纪念装饰。","muted"));
  familyField(form,"奖励名称","title",null,"",{required:true,maxLength:60,wide:true});
  familyField(form,"所需积分","cost",null,5,{type:"number",min:1,max:9999,required:true});
  familySubmit(form,"添加奖励",async(item,send)=>{
    await send({...item,cost:Number(item.cost),action:"createReward"});await renderRoute();
  },owner);
  box.append(form,familyList(data.rewards,(li,r)=>{
    li.append(node("strong",r.title),node("p",r.cost+" 积分"),
      familyAction("下架",owner,{action:"archiveReward",reward:r.id},"下架这项奖励？已申请的兑换仍可处理。"));
  },"还没有可兑换的家庭奖励。"));
  return box;
}

function familyTrends(data,p){
  const box=panel("家庭成长记录");
  const windows=[["today","近七天"],["week","本周"],["month","本月"]];
  box.append(tabs(windows.map(([key,title])=>[key,title,routeUrl("family",{...p,period:key})]),data.period));
  const days=data.trend.filter(d=>d.day<=data.today);
  const total=days.reduce((a,d)=>({completed:a.completed+d.completed,minutes:a.minutes+d.minutes}),{completed:0,minutes:0});
  box.append(node("p","完成 "+total.completed+" 项 · 按任务预计用时合计 "+total.minutes+" 分钟"));
  const peak=Math.max(1,...days.map(d=>d.completed)),bars=node("div",null,"family-trend");
  bars.setAttribute("aria-label","各日已确认的任务数量");
  for(const d of days){
    const bar=node("div"),meter=node("span");
    const label=d.day+" 完成 "+d.completed+" 项";
    bar.title=label;bar.setAttribute("aria-label",label);bar.setAttribute("role","img");
    meter.style.height=(d.completed/peak*100)+"%";bar.append(meter);bars.append(bar);
  }
  const range=node("div",null,"family-trend-axis");
  range.append(node("small",days[0].day),node("small",days[days.length-1].day));
  box.append(bars,range);
  const categories=Object.entries(data.distribution).sort((a,b)=>b[1]-a[1]);
  if(categories.length)box.append(node("p",categories.map(([key,n])=>familyCategories[key]+" "+n+" 项").join(" · ")));
  const detail=node("details");
  detail.append(node("summary","查看每日明细与等级变化"),table(["日期","已完成","预计分钟","经验变化","累计经验","等级"],
    days.map(d=>[d.day,d.completed,d.minutes,d.xp,d.totalXp,d.level])));
  box.append(detail);return box;
}

async function familyView(view,p){
  view.classList.add("family-admin");
  view.append(node("h1","家庭任务"));
  if(!p.owner){
    const box=panel("为哪个孩子安排任务");
    box.append(filterForm("family",p,[["搜索学生","search",null,p.search]]));view.append(box);
    const accounts=await query("accounts",{...p,role:"student",sort:"name"});
    box.append(familyList(accounts.items,(li,a)=>li.append(link(a.name+" · "+a.grade+" 年级",routeUrl("family",{owner:a.id}))),
                           "没有匹配的学生账号。可在「账号管理」中点击「新增学生」。"),pager("family",p,accounts.total));
    return;
  }
  const owner=p.owner,params=new URLSearchParams(p);
  const [account,data]=await Promise.all([query("accounts",{id:owner}),api("/api/admin/family?"+params)]);
  view.append(link("← 选择其他孩子",routeUrl("family")),node("h2",account.items[0]?.name||"孩子的计划"),
    metrics([["积分",data.summary.points],["累计经验",data.summary.xp],
             ["今日已完成",data.summary.completedToday+" / "+data.summary.plannedToday],["待审核打卡",data.reviewTotal]]));
  const columns=node("div",null,"family-columns"),plans=panel("当前计划");
  plans.append(familyList(data.plans,(li,t)=>{
    li.append(node("strong",t.title),node("p",t.condition),node("p",[familyCategories[t.category],t.minutes+" 分钟",t.points+" 积分",t.startDay,t.repeat==="daily"?"每天":"一次"].join(" · ")),
      familyAction("归档",owner,{action:"archiveTask",task:t.id},"归档这项计划？新的打卡将关闭，历史记录会保留。"));
  },"还没有计划，可先分配一件孩子原本就要做的事。"));
  const history=panel("奖励兑现");
  history.append(familyList(data.redemptions,(li,r)=>{
    li.append(node("strong",r.title),node("p",r.day+" · "+r.cost+" 积分 · "+familyRewardStates[r.status]));
    if(r.status==="pending"){
      const cmd={action:"reviewReward",redemption:r.id};
      li.append(familyAction("确认已兑现",owner,{...cmd,decision:"fulfilled"},"确认已将这项奖励交给孩子？"),
        familyAction("退还积分",owner,{...cmd,decision:"rejected"},"结束本次兑换并退还积分？"));
    }
  },"暂无兑换申请。"),familyPager("redemptionPage",data.redemptionPage,data.redemptionTotal,p));
  columns.append(familyTaskEditor(owner,data),familyApprovals(owner,data,p),plans,familyRewardEditor(owner,data),history);
  view.append(columns,familyScaleEditor(owner,data.pointScale),familyTrends(data,p));
  const ledger=panel("家庭任务与兑换流水");
  ledger.append(table(["日期","项目","原因","积分变化","经验变化"],data.ledger.map(e=>[e.day,e.title,e.reason,e.points,e.xp])),
                familyPager("ledgerPage",data.ledgerPage,data.ledgerTotal,p));
  view.append(ledger);
}
