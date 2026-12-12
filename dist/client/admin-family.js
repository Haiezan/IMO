"use strict";
const familyCategories={chinese:"语文",math:"数学",english:"英语",reading:"阅读",sport:"运动",music:"乐器",art:"艺术",chore:"家务",habit:"生活习惯",custom:"自定义"};
const familyDifficulty=["单步","独立常规","多步骤","迁移挑战","持续探究"];
const familyRewardStates={pending:"待确认",fulfilled:"已兑现",rejected:"已退回",cancelled:"已取消"};
const familyAutoReview="AI 达标自动确认，其余交家长审核";
const familySources={household:"独立家庭成果",contribution:"每周额外贡献",subject:"由学科结算",record:"仅记录"};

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
    node("p","新的五档分值用于此后分配给全家孩子的任务。已分配任务沿用原分值。","muted"));
  familyDifficulty.forEach((name,i)=>familyField(form,name,"tier"+i,null,scale[i],
    {type:"number",min:1,max:99,required:true}));
  familySubmit(form,"保存积分规则",async(values,send)=>{
    const amounts=familyDifficulty.map((_,i)=>Number(values["tier"+i]));
    await send({action:"setPointScale",amounts,previous:scale});await renderRoute();
  },owner);
  details.append(form);
  return details;
}

function familyTaskRate(scale,level,categoryRates,category,source,trial){
  if(trial && source==="record")return {points:0,stars:0,xp:[3,5,8,12,15][level-1]};
  if(trial && source==="subject")return {};
  const rate=categoryRates?.[category] || {};
  const points=rate.points ?? scale[level-1], stars=rate.stars ?? 0;
  return {points,stars,xp:rate.xp ?? (points+5*stars || scale[level-1])};
}

function familyTaskFields(form,today,scale,trial=false,goals=[],categoryRates={}){
  const name=familyField(form,"任务名称","title",null,"",{wide:true,required:true,maxLength:60});
  familyField(form,"怎样算完成","condition",null,"",{wide:true,required:true,maxLength:200});
  const category=familyField(form,"类别","category",Object.entries(familyCategories),"reading");
  const levels=familyDifficulty.map((text,i)=>[i+1,scale?text+" · "+scale[i]+" 分":text]);
  const difficulty=familyField(form,scale?"难度与积分":"难度","difficulty",levels,1);
  if(trial){
    familyField(form,"试点任务奖励来源","settlementSource",[["","请选择成果归属"],["household","单独完成的家庭成果"],
      ["contribution","额外家庭贡献（每周一次，3 或 5 分，家长审核）"],
      ["subject","已在学科学习中结算"],["record","按难度记录成长经验"]],"",{required:true});
    familyField(form,"家庭预算优先顺序","priority",null,30,{type:"number",min:1,max:30,required:true});
    familyField(form,"成果类型","evidenceOrigin",[["","按任务类别核对"],["routine","日常家庭事务"],
      ["platform","站内学科练习、课堂或复习"],["paper","纸笔答卷或学校作业"],
      ["separate","另做一件可由家长核验的独立作品"]],"");
    familyField(form,"独立作品要交付什么（如适用）","separateWork",null,"",{wide:true,maxLength:160});
    if(goals.length){
      const linked=familyField(form,"关联今天的学科目标（选填）","linkedGoal",[["","不关联"]],"");
      function showMatchingGoals(){
        const selected=linked.value;
        linked.replaceChildren(new Option("不关联",""));
        for(const goal of goals.filter(g=>g.category===category.value)){
          const label=goal.subjectLabel+" · "+(goal.purpose==="new"?"新学习":"复习")+" · "+goal.day;
          linked.add(new Option(label,goal.id,false,goal.id===selected));
        }
        linked.closest("label").hidden=linked.options.length===1;
      }
      category.addEventListener("change",showMatchingGoals);
      showMatchingGoals();
    }
    form.append(node("p","学科练习和已有答卷可留记录。有奖的学科或自定义任务须提交另外约定的家庭作品，由家长核验。","muted trial-help"));
  }
  if(scale){
    const result=node("p",null,"muted");
    function refreshRate(){
      const source=form.elements.settlementSource?.value;
      const value=familyTaskRate(scale,Number(difficulty.value),categoryRates,category.value,source,trial);
      result.textContent="本次分配 · "+activityRewardText(value);
      for(const [i,option] of Array.from(difficulty.options).entries()){
        const rate=familyTaskRate(scale,i+1,categoryRates,category.value,source,trial);
        option.textContent=familyDifficulty[i]+(categoryRates[category.value]?" · "+activityRewardText(rate):" · "+scale[i]+" 分");
      }
    }
    form.append(result);
    for(const field of [category,difficulty,form.elements.settlementSource])field?.addEventListener("change",refreshRate);
    refreshRate();
  }
  familyField(form,"预计分钟","minutes",null,5,{type:"number",min:1,max:180,required:true});
  familyField(form,"打卡后","review",[["1","家长审核"],["0","AI 达标自动确认"]],"1");
  const lastDay=new Date(today);
  lastDay.setUTCDate(lastDay.getUTCDate()+366);
  familyField(form,"开始日期","startDay",null,today,{type:"date",min:today,max:lastDay.toISOString().slice(0,10),required:true});
  familyField(form,"重复","repeat",[["once","仅当天"],["daily","每天"]],"once");
  return name;
}

function fillFamilyTask(form,draft){
  for(const [key,value] of Object.entries(draft)){
    const input=form.elements.namedItem(key);
    if(input)input.value=key==="review"?(value?"1":"0"):value;
  }
  if(draft.category)form.elements.namedItem("category")?.dispatchEvent(new Event("change"));
}

function familyTaskData(data){
  return {...data,...(data.priority?{priority:Number(data.priority)}:{}),title:data.title.trim(),condition:data.condition.trim(),
    minutes:Number(data.minutes),difficulty:Number(data.difficulty),review:data.review==="1"};
}

function familyTaskEditor(owner,snapshot){
  const box=panel("分配任务"),form=node("form",null,"family-form");
  if(snapshot.contractsPaused){
    box.append(node("p","这个孩子的试点未在当前主机开放。请在原试点预览中签订新约。已有任务仍可查看。"));
    return box;
  }
  const name=familyTaskFields(form,snapshot.today,snapshot.pointScale,snapshot.growthPolicy==="B1",snapshot.subjectGoals,snapshot.categoryRates);
  familySubmit(form,"分配给这个孩子",async(data,send)=>{
    await send({...familyTaskData(data),action:"createTask",growthPolicy:snapshot.growthPolicy});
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
      fillFamilyTask(form,result.draft);
      name.focus();
    }
  },owner);
  helper.append(plan);
  box.append(helper,notice,node("p","本地 AI 会按完成条件评分。选择自动确认后，未达标或无法判定的打卡仍由家长审核。","muted"),form);
  return box;
}

function familyBatchRoster(children,host){
  const box = panel("选择学生");
  const controls = node("div",null,"batch-actions");
  const list = node("div",null,"batch-roster");
  function checkbox(parent,label){
    const row = node("label",null,"batch-choice");
    const input = node("input");
    input.type = "checkbox";
    row.append(input,node("span",label));
    parent.append(row);
    return input;
  }
  const all = checkbox(controls,"全选学生");
  const count = node("span",null,"muted");
  controls.append(count);
  const choices = children.map(child=>{
    const input = checkbox(list,child.name+" · "+child.grade+" 年级");
    input.parentNode.append(node("small","可添加 "+child.remaining+" 项"));
    return {child,input};
  });
  function selected(){
    return choices.filter(row=>row.input.checked).map(row=>row.child);
  }
  function update(){
    const total = selected().length;
    all.checked = total === children.length;
    all.indeterminate = total > 0 && !all.checked;
    count.textContent = "已选 "+total+" / "+children.length+" 人";
  }
  all.onchange = ()=>{
    for(const {input} of choices)input.checked = all.checked;
    update();
  };
  list.onchange = update;
  update();
  box.append(controls);
  if(children.length > 6){
    const search = node("input");
    search.type = "search";
    search.placeholder = "搜索学生";
    search.setAttribute("aria-label","搜索学生");
    const hint = node("small");
    search.oninput = ()=>{
      const term = search.value.trim().toLowerCase();
      for(const {input,child} of choices){
        input.parentNode.hidden = !child.name.toLowerCase().includes(term);
      }
      const matches = choices.filter(row=>!row.input.parentNode.hidden).length;
      hint.textContent = term ? "找到 "+matches+" 人。全选包括搜索结果以外的学生。" : "";
    };
    box.append(search,hint);
  }
  box.append(list);
  host.append(box);
  return selected;
}

function familyBatchReview(editor,children,tasks,send){
  const box = panel("核对分配");
  const total = children.length * tasks.length;
  box.append(node("p",children.length+" 名学生 · 每人 "+tasks.length+" 项任务 · 共 "+total+" 项","family-notice"));
  box.append(familyList(tasks,(li,task)=>{
    li.append(node("strong",task.title),node("p",task.condition),node("p",[
      familyCategories[task.category],familyDifficulty[task.difficulty-1],task.minutes+" 分钟",
      task.startDay,task.repeat==="daily"?"每天":"仅当天",task.review?"AI 评分后由家长审核":familyAutoReview,
      task.settlementSource?"试点 · "+familySources[task.settlementSource]:""
    ].filter(Boolean).join(" · ")));
  }));
  const levels = [...new Set(tasks.map(task=>task.difficulty))].sort();
  box.append(node("h3","每位学生完成一项任务可得的积分"),
    node("p","一次任务按分配时的规则；常规每日任务在新一天首次提交时锁定当天奖励；试点任务保留签约规则。","muted"),
    familyList(children,(li,child)=>{
      const points = child.growthPolicy==="B1"||tasks.some(t=>child.categoryRates?.[t.category])?
        tasks.map(t=>t.title+" "+activityRewardText(familyTaskRate(child.pointScale,t.difficulty,
          child.categoryRates,t.category,t.settlementSource,child.growthPolicy==="B1")))
        :levels.map(level=>familyDifficulty[level-1]+" "+child.pointScale[level-1]+" 分");
      li.append(node("strong",child.name+" · "+child.grade+" 年级"),node("p",points.join(" · ")));
    }));
  const actions = node("fieldset",null,"batch-actions");
  const back = action("返回修改",()=>{
    box.remove();
    editor.hidden = false;
    editor.querySelector("button[type=submit]").focus();
  });
  const save = node("button","确认分配","primary");
  actions.append(back,save);
  box.append(actions);
  save.onclick = async ()=>{
    if(actions.disabled)return;
    actions.disabled = true;
    save.textContent = "正在分配…";
    box.querySelector("[role=alert]")?.remove();
    try{
      await send({action:"createBatch",owners:children.map(child=>child.id),tasks,
        growthPolicies:Object.fromEntries(children.map(c=>[c.id,c.growthPolicy]))});
      editor.remove();
      const notice = node("p","已向 "+children.length+" 名学生分配任务，每人 "+tasks.length+" 项，共 "+total+" 项。","family-notice");
      notice.setAttribute("role","status");
      box.replaceChildren(notice,node("h2","查看学生计划"),
        familyList(children,(li,child)=>li.append(link(child.name,routeUrl("family",{owner:child.id})))),
        action("继续安排",renderRoute));
      if(box.isConnected)window.scrollTo(0,0);
    }catch(error){
      errorAt(box,error instanceof TypeError || error instanceof SyntaxError
        ? Error("未收到分配结果。请留在此页，再点「确认分配」重试，任务只会分配一次。") : error);
      actions.disabled = false;
      save.textContent = "确认分配";
    }
  };
  editor.hidden = true;
  editor.after(box);
  const heading = box.querySelector("h2");
  heading.tabIndex = -1;
  heading.focus();
  window.scrollTo(0,0);
}

async function familyBatchView(view){
  view.classList.add("family-batch");
  view.append(link("← 家庭任务",routeUrl("family")),node("h1","批量安排任务"));
  const {children,today} = await api("/api/admin/family?batch=1");
  if(!children.length){
    view.append(node("p","还没有学生账号。"),link("前往账号管理新增学生",routeUrl("accounts")));
    return;
  }
  const send = familyMutation();
  const editor = node("fieldset");
  const setup = node("div",null,"family-columns");
  const selected = familyBatchRoster(children,setup);
  const generator = panel("按提示词生成任务");
  const plan = node("form",null,"family-form");
  const promptLabel = node("label","任务提示词","wide");
  const prompt = node("textarea");
  prompt.name = "prompt";
  prompt.required = true;
  prompt.maxLength = 500;
  prompt.rows = 3;
  prompt.placeholder = "每天阅读 10 分钟、练英语口语 5 分钟、整理书桌 5 分钟";
  promptLabel.append(prompt);
  plan.append(promptLabel);
  const count = familyField(plan,"生成数量","count",null,3,{type:"number",min:1,max:10,required:true});
  const generate = node("button","生成草稿");
  const notice = node("p",null,"family-notice");
  notice.hidden = true;
  notice.setAttribute("role","status");
  plan.append(generate);
  generator.append(node("p","草稿会追加到下方列表。分配前请核对开始日期和重复安排。","muted"),plan,notice);
  setup.append(generator);

  const form = node("form");
  const heading = node("div",null,"batch-actions");
  const counter = node("h2");
  const add = node("button","添加任务");
  add.type = "button";
  const list = node("div",null,"family-columns");
  const review = node("button","核对分配","primary");
  review.type = "submit";
  heading.append(counter,add);
  form.append(heading,list,review);
  editor.append(setup,form);
  view.append(editor);

  function syncRewardSource(){
    const visible=selected().some(c=>c.growthPolicy==="B1");
    for(const input of list.querySelectorAll("[name=settlementSource],[name=priority],[name=evidenceOrigin],[name=separateWork]")){
      input.disabled=!visible;
      input.closest("label").hidden=!visible;
    }
    for(const note of list.querySelectorAll(".trial-help"))note.hidden=!visible;
  }
  setup.addEventListener("change",syncRewardSource);
  function updateTasks(){
    const size = list.childElementCount;
    list.querySelectorAll("h3").forEach((title,i)=>{ title.textContent = "任务 "+(i+1); });
    counter.textContent = "待分配任务（"+size+" / 10）";
    review.hidden = !size;
    add.disabled = generate.disabled = count.disabled = size === 10;
    count.max = Math.max(1,10-size);
    if(count.valueAsNumber > Number(count.max))count.value = count.max;
    form.querySelector("[role=alert]")?.remove();
  }
  function appendDraft(draft){
    const card = panel();
    const bar = node("div",null,"batch-actions");
    const fields = node("fieldset",null,"family-form");
    const name = familyTaskFields(fields,today,null,children.some(c=>c.growthPolicy==="B1"));
    if(draft)fillFamilyTask(fields,draft);
    bar.append(node("h3"),action("删除任务",()=>{
      card.remove();
      updateTasks();
    }));
    card.append(bar,fields);
    list.append(card);
    syncRewardSource();
    return name;
  }
  add.onclick = ()=>{
    appendDraft().focus();
    updateTasks();
  };
  updateTasks();

  plan.onsubmit = async event=>{
    event.preventDefault();
    if(editor.disabled || generate.disabled)return;
    notice.hidden = true;
    generator.querySelector("[role=alert]")?.remove();
    const owners = selected().map(child=>child.id);
    if(!owners.length)return errorAt(generator,Error("请先选择学生。"));
    if(!prompt.value.trim())return errorAt(generator,Error("请填写任务提示词。"));
    editor.disabled = true;
    generate.textContent = "正在生成…";
    try{
      const result = await api("/api/admin/family",{
        action:"suggestBatch",owners,prompt:prompt.value.trim(),count:count.valueAsNumber
      });
      result.drafts.forEach(appendDraft);
      updateTasks();
      notice.textContent = result.message;
      notice.hidden = false;
    }catch(error){
      errorAt(generator,error);
    }finally{
      editor.disabled = false;
      generate.textContent = "生成草稿";
    }
  };
  form.onsubmit = event=>{
    event.preventDefault();
    if(editor.disabled || editor.hidden || !list.childElementCount)return;
    form.querySelector("[role=alert]")?.remove();
    const recipients = selected();
    if(!recipients.length)return errorAt(form,Error("请先选择学生。"));
    if(recipients.some(c=>c.contractsPaused))return errorAt(form,Error("所选学生含未在本机开放的试点账号，请在原试点预览中分配。"));
    const tasks = Array.from(list.querySelectorAll("fieldset"),fields=>{
      const entries = Array.from(fields.elements,input=>[input.name,input.value]);
      return familyTaskData(Object.fromEntries(entries));
    });
    const blank = tasks.findIndex(task=>!task.title || !task.condition);
    if(blank>=0)return errorAt(form,Error("请填写任务 "+(blank+1)+" 的名称和完成条件。"));
    const full = recipients.filter(child=>child.remaining<tasks.length);
    if(full.length){
      return errorAt(form,Error(full.map(child=>child.name).join("、")+"的计划将超过 30 项。请减少任务，或先归档旧计划。"));
    }
    familyBatchReview(editor,recipients,tasks,send);
  };
}

function familyMediaPreview(record,video){
  const kind = video ? "视频" : "照片";
  const box = node("div",null,"family-media-preview");
  const media = node(video ? "video" : "img");
  const label = record.day+" · "+record.title+" · 打卡"+kind;
  if(video){
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
    media.setAttribute("aria-label",label);
  }else{
    media.alt = label;
  }
  media.onerror = ()=>{
    media.hidden = true;
    errorAt(box,Error("无法加载"+kind+"。打卡可能已更新，请刷新页面后重试。"));
  };
  box.append(node("strong",record.title),node("p",record.day,"muted"),media);
  if(record.note)box.append(node("p",record.note));
  const dialog = document.querySelector("#drawer");
  dialog.setAttribute("aria-label",label);
  showDrawer("打卡"+kind,box);
  dialog.addEventListener("close",()=>{
    media.onerror = null;
    if(video)media.pause();
    media.removeAttribute("src");
    if(video)media.load();
    box.remove();
    dialog.removeAttribute("aria-label");
  },{once:true});
  const params = new URLSearchParams({task:record.task ?? record.id,day:record.day,version:record.version});
  media.src = "/api/admin/family/media?"+params;
}

function familyCheckinEvidence(li,record){
  if(record.note)li.append(node("p",record.note,"family-checkin-note"));
  if(!record.mediaType)return;
  const video = record.mediaType.startsWith("video/");
  const button = node("button",video ? "查看视频" : "查看照片");
  button.type = "button";
  button.setAttribute("aria-haspopup","dialog");
  button.onclick = ()=>familyMediaPreview(record,video);
  li.append(button);
}

function familyScores(host,record){
  function result(box,label,assessment){
    const verdict = {pass:"达标",fail:"未达标",uncertain:"无法判定"}[assessment.verdict];
    const score = assessment.score == null ? "" : " · "+assessment.score+" 分";
    box.append(node("b",label+score+" · "+verdict));
    if(assessment.feedback)box.append(node("p",assessment.feedback));
  }
  for(const [label,assessment] of [["家长修正",record.parent],["AI 评分",record.ai]]){
    if(!assessment)continue;
    const box = node("div",null,"family-assessment");
    result(box,label,assessment);
    if(assessment.writing)result(box,"书写",assessment.writing);
    host.append(box);
  }
}

function familyCorrectScore(owner,record){
  const box = node("div",null,"family-admin");
  const form = node("form",null,"family-form");
  box.append(node("strong",record.title),node("p",record.day+" · "+record.condition));
  familyScores(box,record);
  box.append(node("p","任务评分满分 100，60 分及以上确认完成，低于 60 分退回。书写单独评分。","muted"),form);
  const current = record.parent || record.ai;
  const attrs = {type:"number",min:0,max:100,step:1};
  const score = familyField(form,"任务评分","score",null,current?.score,{...attrs,required:true});
  const writing = familyField(form,"书写评分（选填）","writing",null,current?.writing?.score,attrs);
  function comment(label,name,value){
    const row = node("label",label,"wide");
    const input = node("textarea");
    input.name = name;
    input.value = value || "";
    input.rows = 2;
    input.maxLength = 300;
    row.append(input);
    form.append(row);
    return input;
  }
  comment("任务评语（选填）","feedback",record.parent?.feedback);
  const writingNote = comment("书写评语（选填）","writingFeedback",record.parent?.writing?.feedback);
  const status = node("div",null,"wide family-notice");
  status.setAttribute("role","status");
  form.append(status);
  function update(){
    writingNote.disabled = writing.value === "";
    status.hidden = !score.validity.valid;
    status.textContent = score.valueAsNumber >= 60
      ? "保存后确认完成。" : record.status==="approved" ? "保存后退回打卡，并扣回已发放的奖励。" : "保存后退回打卡。";
  }
  form.oninput = update;
  update();
  function grade(score,feedback){
    return {score,verdict:score>=60?"pass":"fail",feedback:feedback.trim()};
  }
  familySubmit(form,"保存修正",async(values,send)=>{
    const assessment = grade(Number(values.score),values.feedback);
    assessment.writing = values.writing === "" ? null : grade(Number(values.writing),values.writingFeedback);
    if(record.status==="approved" && assessment.verdict==="fail" && !confirm("退回这次打卡并扣回已发放的奖励？"))return;
    const separate=record.separateWork&&record.status!=="approved"&&assessment.verdict==="pass";
    if(separate&&!confirm("已核对这份独立的家庭作品？ "+record.separateWork))return;
    await send({action:"correctAssessment",task:record.task??record.id,day:record.day,version:record.version,assessment,
      ...(separate?{confirmSeparateWork:true}:{})});
    await renderRoute();
  },owner);
  showDrawer("修正评分",box);
  score.focus();
}

function familyApprovals(owner,data,p){
  const box=panel("打卡审核");
  if(data.pending.length)box.append(node("p","本地 AI 参考文字、照片或视频截图。请核对打卡内容，如有误判可修正评分。","muted"));
  box.append(familyList(data.pending,(li,r)=>{
    const command={action:"reviewTask",task:r.task,day:r.day,version:r.version};
    li.append(node("strong",r.title),node("p",r.day+" · "+r.condition),node("p","提交时约定 · "+activityRewardText(r)));
    familyCheckinEvidence(li,r);
    familyScores(li,r);
    const verdict = r.ai?.verdict;
    if(verdict!=="fail")li.append(familyAction("确认完成",owner,{...command,decision:"approve",...(r.separateWork?{confirmSeparateWork:true}:{})},
      r.separateWork?"已核对这份独立的家庭作品？ "+r.separateWork:""));
    if(verdict!=="pass")li.append(familyAction("请再试试",owner,{...command,decision:"reject"},"退回这次打卡，今天的任务可以重新提交。"));
    li.append(action("修正评分",()=>familyCorrectScore(owner,r)));
  },"当前没有待审核的打卡。"),familyPager("reviewPage",Number(p.reviewPage)||1,data.reviewTotal,p));
  return box;
}

function familyOrders(owner,data,p){
  const pending=p.redemptionScope==="pending";
  const box=panel(pending?"待处理兑换":"奖励兑现");
  box.append(familyList(data.redemptions,(li,r)=>familyOrderRow(li,r,owner,data.today),
      pending?"没有待确认或待兑现的申请。":"暂无兑换申请。"),
    familyPager("redemptionPage",data.redemptionPage,data.redemptionTotal,p));
  if(!pending)box.append(link("只看待处理兑换",routeUrl("family",{owner,redemptionScope:"pending"})),
    "　",link("管理全家奖励商店",routeUrl("shop")));
  return box;
}

function familyCheckinHistory(data,p){
  const section = node("section",null,"family-checkins");
  const all = p.checkinScope==="all";
  const records = all ? data.checkins : data.tasks.filter(t=>t.status==="approved" || t.status==="rejected").reverse();
  const page = all ? data.checkinPage : Math.max(1,Math.min(Math.ceil(records.length/25),parseInt(p.checkinPage,10)||1));
  const scopes = [["","当前时段"],["all","全部日期"]];
  section.append(node("h3","打卡记录"),
    tabs(scopes.map(([key,label])=>[key,label,routeUrl("family",{...p,checkinScope:key,checkinPage:""})]),all?"all":""),
    familyList(all ? records : records.slice((page-1)*25,page*25),(li,t)=>{
      const status = t.status==="rejected" ? "已退回" : "已确认";
      li.append(node("strong",t.title),node("p",t.day+" · "+status+" · "+t.condition));
      familyCheckinEvidence(li,t);
      familyScores(li,t);
      if(!t.linkedGoal)li.append(action("修正评分",()=>familyCorrectScore(p.owner,t)));
    },"所选日期内没有已确认或已退回的打卡。"),
    familyPager("checkinPage",page,all ? data.checkinTotal : records.length,p));
  return section;
}

const familyRewardKinds={custom:"自定义",family:"家庭选择",physical:"实物",experience:"体验",decoration:"纪念装饰"};

function rewardImageUrl(reward){
  return "/api/admin/family/reward-image?reward="+reward.id+"&v="+reward.version;
}

async function rewardUpload(file){
  const url=URL.createObjectURL(file), img=new Image();
  try{
    img.src=url;
    await img.decode();
    const scale=Math.min(1,640/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const context=canvas.getContext("2d");
    context.fillStyle="#fff";
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/jpeg",0.86);
  }catch{throw Error("无法读取图片，请选择 JPEG、PNG 或 WebP 文件。");}
  finally{URL.revokeObjectURL(url);}
}

async function composeRewardIllustration(draft){
  const backdrop=new Image();
  backdrop.src=draft.image;
  await backdrop.decode();
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=400;
  const ctx=canvas.getContext("2d");
  ctx.drawImage(backdrop,0,0,400,400);
  ctx.fillStyle="rgba(255,255,255,0.92)";
  ctx.beginPath();ctx.arc(200,200,116,0,Math.PI*2);ctx.fill();
  ctx.font='146px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillStyle="#233d38";
  ctx.fillText(draft.symbol,200,202,195);
  return canvas.toDataURL("image/jpeg",0.89);
}

function familyRewardForm(reward){
  const form=node("form",null,"family-form");
  const title=familyField(form,"奖励名称","title",null,reward?.title||"",{required:true,maxLength:60,wide:true});
  familyField(form,"标价币种","currency",[["points","积分"],["stars","星星"]],reward?.currency||"points");
  familyField(form,"价格","cost",null,reward?.cost??5,{type:"number",min:1,max:9999,required:true});
  const kind=familyField(form,"奖励类型","kind",Object.entries(familyRewardKinds),reward?.kind||"custom");
  if(reward)kind.disabled=true;
  familyField(form,"剩余库存（留空不限）","stock",null,reward?.stock??"",{type:"number",min:0,max:9999});
  familyField(form,"每人每周限兑（留空不限）","weeklyLimit",null,reward?.weeklyLimit??"",{type:"number",min:1,max:9999});
  const instructions=familyField(form,"兑现说明（选填）","instructions",null,reward?.instructions||"",{maxLength:200,wide:true});
  const label=node("label","奖励介绍（选填）","wide"),description=node("textarea");
  description.name="description";description.rows=3;description.maxLength=400;description.value=reward?.description||"";
  label.append(description);form.append(label);
  const photoLabel=node("label","上传奖励图片","wide"),file=node("input");
  file.type="file";file.accept="image/jpeg,image/png,image/webp";photoLabel.append(file);
  const preview=node("img"),status=node("p","","muted wide");
  preview.alt="奖励图片预览";preview.width=128;status.setAttribute("role","status");
  let image;
  function showImage(value){
    preview.hidden=!value;
    if(value)preview.src=value;else preview.removeAttribute("src");
    remove.hidden=!value;
  }
  async function busy(message,work){
    const controls=[...form.elements].filter(el=>!el.disabled);
    controls.forEach(el=>el.disabled=true);
    status.textContent=message;
    try{await work();status.textContent="草稿已更新，保存后全家可见。";}
    catch(error){status.textContent=error.message;}
    finally{controls.forEach(el=>el.disabled=false);}
  }
  function generate(part){
    if(!title.value.trim()){title.focus();status.textContent="请先填写奖励名称。";return;}
    return busy(part==="image"?"正在绘制奖励插画…":"正在撰写介绍…",async()=>{
      const draft=await api("/api/admin/family",{action:"draftReward",part,title:title.value,
        instructions:instructions.value,kind:kind.value,description:description.value});
      if(part==="image"){image=await composeRewardIllustration(draft);file.value="";showImage(image);}
      else description.value=draft.description;
    });
  }
  file.onchange=()=>{const selected=file.files[0];if(selected)busy("正在读取图片…",async()=>{
    image=await rewardUpload(selected);showImage(image);
  });};
  const remove=action("移除图片",()=>{image=null;file.value="";showImage(null);});
  showImage(reward?.hasImage?rewardImageUrl(reward):null);
  form.append(action("AI 生成介绍",()=>generate("description")),photoLabel,preview,
    action("AI 生成图片",()=>generate("image")),remove,status);
  familySubmit(form,reward?"保存奖励":"添加奖励",async(item,send)=>{
    await send({...item,kind:kind.value,cost:Number(item.cost),stock:item.stock===""?null:Number(item.stock),
      weeklyLimit:item.weeklyLimit===""?null:Number(item.weeklyLimit),reward:reward?.id,rewardVersion:reward?.version,
      image,action:reward?"updateReward":"createReward"});
    await renderRoute();
  });
  return form;
}
async function familyShopView(view){
  view.classList.add("family-admin");
  view.append(node("h1","奖励商店"),node("p","在这里上架的奖励对所有学生可见，库存由全家共用。","muted"));
  const data=await api("/api/admin/family?catalog=1");
  const editor=panel("添加奖励"),box=panel("在售奖励");
  editor.append(familyRewardForm());
  box.append(familyList(data.rewards,(li,r)=>{
    if(r.hasImage){
      const image=node("img");image.alt="";image.width=96;image.loading="lazy";image.src=rewardImageUrl(r);li.append(image);
    }
    li.append(node("strong",r.title),node("p",[familyRewardKinds[r.kind],r.cost+(r.currency==="stars"?" 星":" 积分"),
      r.stock!=null?"库存 "+r.stock:"",r.weeklyLimit?"每人每周限兑 "+r.weeklyLimit+" 次":""].filter(Boolean).join(" · ")));
    if(r.description)li.append(node("p",r.description));
    li.append(action("调整奖励",()=>showDrawer("调整奖励",familyRewardForm(r))),
      familyAction("下架",undefined,{action:"archiveReward",reward:r.id,rewardVersion:r.version},"为全家下架这项奖励？已申请的兑换仍可处理。"));
  },"还没有可兑换的家庭奖励。"));
  const columns=node("div",null,"family-columns");columns.append(editor,box);view.append(columns);
}

function familyBudgetPreview(owner,data){
  const box=node("details",null,"panel"), form=node("form",null,"family-form"), result=node("div");
  box.append(node("summary","预演家庭任务预算"),node("p","勾选拟换约的任务，按优先顺序试算。预演不改已签协议和余额。","muted"),form,result);
  const start=familyField(form,"预演起始日","startDay",null,data.today,{type:"date",min:data.today,required:true});
  const choices=data.plans.filter(t=>t.growthPolicy!=="B1").map((t,i)=>{
    const fieldset=node("fieldset",null,"wide"), label=node("label"), checked=node("input");
    checked.type="checkbox"; label.append(checked,node("span",t.title+" · 原约 "+activityRewardText(t))); fieldset.append(label);
    const priority=familyField(fieldset,"优先顺序","priority",null,i+1,{type:"number",min:1,max:30,required:true});
    const points=familyField(fieldset,"拟定积分（已设置类别积分时采用类别值）","points",null,t.points,{type:"number",min:0,max:999,required:true});
    priority.disabled=points.disabled=true;
    checked.onchange=()=>{priority.disabled=points.disabled=!checked.checked;};
    form.append(fieldset); return {task:t.id,checked,priority,points};
  });
  const submit=node("button","查看七日预演","primary"); form.append(submit);
  form.onsubmit=async event=>{
    event.preventDefault();
    const chosen=choices.filter(c=>c.checked.checked).sort((a,b)=>a.priority.valueAsNumber-b.priority.valueAsNumber||a.task-b.task);
    const proposed=chosen.map(c=>({task:c.task,points:c.points.valueAsNumber}));
    submit.disabled=true;
    try {
      const response=await api("/api/admin/family",{action:"previewBudget",owner,startDay:start.value,proposed});
      const lines=[];
      for(const d of response.days){
        lines.push(node("h3",d.day),node("p","原约总额 "+d.legacyTotal+" 分 · 预演 "+d.points+" 分、"+d.xp+" XP · 每日积分预算 15，经验按完成情况累计"));
        if(d.tasks.length)lines.push(table(["任务","年级","方案","积分","XP","星数"],d.tasks.map(t=>[
          t.title,t.grade,{legacy:"沿用原约",reserved:t.held?"已签试点协议":"已预留（模拟）",subject:"学科内结算",
            record:"成长经验",over:"超预算，未预留"}[t.outcome],t.points,t.xp,t.stars])));
      }
      result.replaceChildren(...lines);
    }catch(e){result.replaceChildren();errorAt(result,e);}
    finally{submit.disabled=false;}
  };
  return box;
}

function familyOrderRow(li,r,owner,today){
  const pending=r.status==="pending", agreed=pending&&r.approvedOn;
  const state=r.correction?"兑现记录已更正":agreed?(r.cancelAskedOn?"学生申请取消":"已同意 · 待兑现"):familyRewardStates[r.status];
  li.append(node("strong",r.title),node("p",[r.day,r.cost+(r.currency==="stars"?" 星":" 积分"),state,
    r.dueDay?"约定 "+r.dueDay:""].filter(Boolean).join(" · ")));
  if(r.instructions)li.append(node("p",r.instructions,"muted"));
  if(r.feedback)li.append(node("p",r.feedback,"muted"));
  if(r.correction)li.append(node("p",r.correction+(r.refunded?" · 已退款":"")+(r.restocked?" · 已补回库存":"")));
  if(r.status==="fulfilled" && !r.correction){
    const details=node("details"), form=node("form",null,"family-form");
    details.append(node("summary","更正兑现记录"),form);
    familyField(form,"更正原因","reason",null,"",{required:true,maxLength:200,wide:true});
    familyField(form,r.currency==="stars"?"原扣星星":"原扣积分","refund",[["0","保留扣款"],["1","全额退回账号"]],"0");
    familyField(form,"库存","restock",[["0","维持现状"],["1","补回本单占用库存"]],"0");
    familySubmit(form,"保存兑现更正",async(fields,send)=>{
      if(!confirm("确认记录这次更正？同一订单只能更正一次。"))return;
      await send({action:"correctDelivery",redemption:r.id,version:r.version,reason:fields.reason,
        refund:fields.refund==="1",restock:fields.restock==="1"});
      await renderRoute();
    },owner);
    li.append(details);
  }
  if(!pending)return;
  if(agreed && r.dueDay && r.dueDay < today)li.append(node("small","已过约定兑现日。请与孩子确认安排。"));
  if(!agreed && Date.parse(today)-Date.parse(r.day)>=3*86400000)li.append(node("small","这笔申请已等待至少 3 天。"));
  if(!agreed){
    const details=node("details"), form=node("form",null,"family-form");
    details.append(node("summary","先同意，稍后兑现"),form);
    familyField(form,"约定兑现日（选填）","dueDay",null,"",{type:"date"});
    familyField(form,"给孩子的话（选填）","feedback",null,"",{maxLength:200,wide:true});
    familySubmit(form,"同意申请",async(fields,send)=>{
      await send({action:"approveReward",redemption:r.id,version:r.version,dueDay:fields.dueDay,feedback:fields.feedback});
      await renderRoute();
    },owner);
    li.append(details);
  }
  const cmd={action:"reviewReward",redemption:r.id,version:r.version};
  li.append(familyAction("确认已兑现",owner,{...cmd,decision:"fulfilled"},"确认已将这项奖励交给孩子？"),
    familyAction((agreed?"取消并退还":"退还")+(r.currency==="stars"?"星星":"积分"),owner,{...cmd,decision:agreed?"cancelled":"rejected"},"结束本次兑换并将原扣款退回孩子的账号？"));
}

function familyTrends(data,p){
  const box=panel("家庭成长记录");
  const windows=[["today","今天"],["week","本周"],["month","本月"]];
  box.append(tabs(windows.map(([key,title])=>[key,title,routeUrl("family",{...p,period:key,checkinScope:"",checkinPage:""})]),data.period));
  const days=data.trend.filter(d=>d.day<=data.today);
  const total=days.reduce((a,d)=>({completed:a.completed+d.completed,minutes:a.minutes+d.minutes}),{completed:0,minutes:0});
  box.append(node("p",(data.period==="today"?"近七天":"")+"完成 "+total.completed+" 项 · 按任务预计用时合计 "+total.minutes+" 分钟"));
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
  box.append(detail,familyCheckinHistory(data,p));return box;
}

async function familyView(view,p){
  view.classList.add("family-admin");
  if(p.batch==="1")return familyBatchView(view);
  const heading = node("div",null,"batch-actions");
  const batch = action("批量安排任务",()=>{ location.hash = routeUrl("family",{batch:1}); });
  batch.className = "primary";
  heading.append(node("h1","家庭任务"),batch);
  view.append(heading);
  if(!p.owner){
    const box=panel("为哪个孩子安排任务");
    box.append(filterForm("family",p,[["搜索学生","search",null,p.search]]));view.append(box);
    const accounts=await query("accounts",{...p,role:"student",sort:"name"});
    box.append(familyList(accounts.items,(li,a)=>li.append(link(parentStudentLabel(a)+" · "+a.grade+" 年级",routeUrl("family",{owner:a.id}))),
                           "没有匹配的学生账号。可在「账号管理」中点击「新增学生」。"),pager("family",p,accounts.total));
    return;
  }
  const owner=p.owner,params=new URLSearchParams(p);
  const [account,data]=await Promise.all([query("accounts",{id:owner}),api("/api/admin/family?"+params)]);
  const name=account.items[0]?parentStudentLabel(account.items[0]):"孩子的计划";
  if(p.review==="checkins"||p.redemptionScope==="pending"){
    const orders=p.redemptionScope==="pending";
    const total=orders?data.redemptionTotal:data.reviewTotal;
    const key=orders?"redemptionPage":"reviewPage",last=Math.max(1,Math.ceil(total/25));
    if(Number(p[key])>last){
      if(view.isConnected)location.replace(routeUrl("family",{...p,[key]:last}));
      return;
    }
    view.append(node("h2",name),link("← 工作台",routeUrl("home")),"　",link("全部家庭任务与兑换",routeUrl("family",{owner})),
      orders?familyOrders(owner,data,p):familyApprovals(owner,data,p));
    return;
  }
  view.append(link("核对英语学习记录",routeUrl("english",{tab:"activity",owner,days:7})),"　");
  view.append(link("← 选择其他孩子",routeUrl("family")),node("h2",name),
    metrics([["积分",data.summary.points],["累计经验",data.summary.xp],
             ["今日已完成",data.summary.completedToday+" / "+data.summary.plannedToday],["待审核打卡",data.reviewTotal]]));
  const columns=node("div",null,"family-columns"),plans=panel("当前计划");
  plans.append(familyList(data.plans,(li,t)=>{
    li.append(node("strong",t.title),node("p",t.condition),node("p",[familyCategories[t.category],t.minutes+" 分钟",activityRewardText(t),
      t.growthPolicy==="B1"?familySources[t.settlementSource]:"",t.startDay,t.repeat==="daily"?"每天":"一次",t.review?"家长审核":familyAutoReview].filter(Boolean).join(" · ")),
      familyAction("归档",owner,{action:"archiveTask",task:t.id},"归档这项计划？新的打卡将关闭，历史记录会保留。"));
  },"还没有计划，可先分配一件孩子原本就要做的事。"));
  columns.append(familyTaskEditor(owner,data),familyApprovals(owner,data,p),plans,familyOrders(owner,data,p));
  view.append(columns,familyScaleEditor(owner,data.pointScale),familyBudgetPreview(owner,data),familyTrends(data,p));
  const ledger=panel("家庭任务与兑换流水");
  ledger.append(table(["日期","记录时年级","项目","原因","积分变化","经验变化","星数变化"],data.ledger.map(e=>[e.day,e.grade,e.title,e.reason,e.points,e.xp,e.stars])),
                familyPager("ledgerPage",data.ledgerPage,data.ledgerTotal,p));
  view.append(ledger);
}
