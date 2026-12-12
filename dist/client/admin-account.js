function renderRewards(host,draws,catalog,wallet){
  const el=id=>host.querySelector("#"+id);
  el("wallet").textContent="账号累计获星 "+wallet.earnedStars+" 颗 · 已用 "+(wallet.stickerCost+wallet.revivalCost+(wallet.shopStarSpent||0))+
    " 颗 · 可用 "+wallet.stars+" 颗 · 可用积分 "+wallet.points+" 分 · 成长经验 "+wallet.xp+" XP";
  const facts=wallet.facts;
  const list=el("milestones");
  list.replaceChildren(node("h3",activeTitle(facts)));
  const unlocked=growthRules["里程碑"].filter(([,metric,target])=>facts[metric]>=target);
  const badges=node("div",null,"badges");
  for(const [name] of unlocked)badges.append(node("span",name,"chip"));
  if(!unlocked.length)badges.textContent="尚未获得勋章";
  list.append(badges);
  const copies=new Map();
  for(const {card} of draws)copies.set(card,(copies.get(card)||0)+1);
  const shelf=el("collection");shelf.replaceChildren();
  if(!copies.size)shelf.textContent="尚未收藏贴图";
  for(const [id,count] of copies){
    const card=catalog.get(id),figure=node("figure");
    if(card){
      const img=node("img");img.loading="lazy";img.alt="";img.src="/stickers/"+encodeURIComponent(id)+".webp";figure.append(img);
    }
    figure.append(node("figcaption",(card?.name||id)+" ×"+count));shelf.append(figure);
  }
}

function adminRewardAmount(row){
  return (row.points??0)+" 积分 · "+(row.xp??0)+" 经验 · "+(row.stars??0)+" 颗星";
}

function reviewInk(owner,a){
  const box=node("div"),form=node("form",null,"family-form");
  const q=questionById(a.id), canvas=node("canvas",null,"ink-history");
  canvas.width=canvas.height=240;
  inkCanvas(canvas,a.ink);
  box.append(node("p","目标字 · "+q.answer+"　"+q.topic),canvas,
    node("p",inkRecordText(a)||"旧版记录，暂无 AI 评分。"),
    node("p","60 分达标。保存将更新本次作答结果，并重新计算练习奖励和错题记录。"));
  const current=a.inkParent || a.inkAI;
  const score=field(form,"手写分数","score",null,current?.score??"","number");
  score.required=true;score.min=0;score.max=100;
  const feedback=field(form,"手写评语","feedback",null,a.inkParent?.feedback||"");
  feedback.maxLength=300;
  const save=node("button","保存手写评分","primary");form.append(save);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(save.disabled)return;
    save.disabled=true;
    box.querySelector("[role=alert]")?.remove();
    try{
      await api("/api/admin/ink-score",{owner,name:a.rowName,version:a.inkVersion||0,score:score.valueAsNumber,feedback:feedback.value.trim()});
      await renderRoute();
    }catch(err){errorAt(box,err);}finally{save.disabled=false;}
  };
  box.append(form);
  showDrawer("修正手写评分",box);
}

function attemptRow(a,openLesson,owner){
    const q=questionById(a.id),li=document.createElement("li");
    const time=Number.isFinite(a.durationMs)?" · "+Math.round(a.durationMs/1000)+" 秒":"";
    const record=node("details");record.className="attempt";
    record.append(node("summary",[a.day,a.grade+" 年级",(q.basic?subjectNames[subjectOf(q)]+"基础练习":q.paper)+" 第 "+q.num+" 题",
      a.inkPending?"待家长复核":a.ok?"答对":"答错",a.inkParent?"家长修正 "+a.inkParent.score+" 分":a.inkAI?.score!=null?"AI "+a.inkAI.score+" 分":""].filter(Boolean).join(" · ")+time));
    if(q.text)record.append(node("p",q.text));
    if(q.diagram==="street")record.insertAdjacentHTML("beforeend",streetMap());
    if(q.options)record.append(node("p","选项："+q.options.join("　/　")));
    if(q.explanation)record.append(node("p","解析："+q.explanation));
    if(a.actualMode==="spell")record.append(node("p","实际题型：看义默写"));
    if(a.ink){
      for(const [label,ink] of [["第一次书写",a.firstDraft],["提交的字",a.ink]]){
        if(!ink)continue;
        const canvas=node("canvas");canvas.width=canvas.height=180;canvas.className="ink-history";
        record.append(node("p",label),canvas);inkCanvas(canvas,ink);
      }
      if(a.inkShape)record.append(node("p","字形："+a.inkShape),node("p","笔顺："+a.inkOrder));
      if(q.kind==="ink" && a.rowName)record.append(node("p",inkRecordText(a)||"旧版记录，暂无 AI 评分。"),
        action("修正手写评分",()=>reviewInk(owner,a)));
      record.append(node("p",(a.recognized && !a.inkShape?"识别为“"+a.recognized+"”。":"")+a.inkAdvice));
    }
    record.append(node("p","作答："+(a.input??"—")+"　参考答案："+(q.answer??"见题面")),
      node("p",q.topic+" · "+"★".repeat(q.difficulty)+" · 本次 "+adminRewardAmount(a)));
    record.ontoggle=()=>{
      if(!record.open || record.querySelector("img"))return;
      for(const src of q.images||[]){
        const img=node("img");img.src="/"+src;img.alt="第 "+q.num+" 题题面";record.append(img);
      }
    };
    li.append(record);
    record.append(action("已有讲解",()=>openLesson(a.id)));
    return li;
}

let createdStudentId;
function addStudent(back){
  const form = node("form", null, "family-form account-create");
  const name = field(form, "用户名", "name");
  name.required = true;
  name.maxLength = 48;
  name.autocomplete = "off";
  const grade = field(form, "所在年级", "grade", [["", "请选择年级"], ...gradeChoices.slice(1)]);
  grade.required = true;
  const password = field(form, "密码（8 至 128 位）", "password", null, "", "password");
  const confirmPassword = field(form, "确认密码", "confirmPassword", null, "", "password");
  for(const input of [password, confirmPassword]){
    input.required = true;
    input.minLength = 8;
    input.maxLength = 128;
    input.autocomplete = "new-password";
  }
  const error = node("p", null, "wide");
  error.setAttribute("role", "alert");
  const submit = node("button", "创建账号", "primary");
  form.append(submit, error);
  form.oninput = () => { error.textContent = ""; };
  form.onsubmit = async event => {
    event.preventDefault();
    if(submit.disabled) return;
    if(!name.value.trim()){
      error.textContent = "请填写用户名。";
      name.focus();
      return;
    }
    if(password.value !== confirmPassword.value){
      error.textContent = "两次输入的密码不一致，请重新输入。";
      confirmPassword.focus();
      return;
    }
    submit.disabled = true;
    error.textContent = "";
    try{
      const student = await api("/api/admin/accounts", {
        name: name.value.trim(), grade: Number(grade.value), password: password.value
      });
      createdStudentId = student.id;
      location.hash = routeUrl("account", {id: student.id, back});
    }catch(err){
      error.textContent = err.message;
      submit.disabled = false;
    }
  };
  showDrawer("新增学生", form);
  form.closest("dialog").addEventListener("close", () => form.reset(), {once: true});
  name.focus();
}

function validAccountPage(view,section,p,total){
  if(!view.isConnected)return false;
  const last=Math.max(1,Math.ceil(total/25));
  if(!p.page||Number(p.page)<=last)return true;
  // A review can remove the only pending item on the last page.
  location.replace(routeUrl(section,{...p,page:last}));
  return false;
}

async function accountsView(view,p){
  const back = new URLSearchParams(p).toString();
  const heading = node("div", null, "accounts-heading");
  const add = action("新增学生", () => addStudent(back));
  add.className = "primary";
  const actions=node("div",null,"accounts-heading");
  const refresh=action("刷新数据",renderRoute);
  actions.append(refresh,add);
  heading.append(node("h1", "账号管理"), actions);
  const overview=p.view==="overview";
  view.append(heading,tabs([
    ["recent","近期练习",routeUrl("accounts",{...p,view:""})],
    ["overview","账号总览",routeUrl("accounts",{...p,view:"overview"})]
  ],overview?"overview":"recent"));
  const role=p.role??"student";
  const box=panel();
  const fields=[["搜索账号或姓名","search",null,p.search],["角色","role",[["all","全部角色"],...Object.entries(roleNames)],role],
    ["账号年级","grade",gradeChoices,p.grade],["练习时间","active",[["","全部"],["1","今天有作答"]],p.active],
    ["排序","sort",[["recent","最近练习"],["name","账号名称"],["attempts","近 7 天作答次数"]],p.sort||"recent"]];
  const filters=filterForm("accounts",p,fields);
  filters.append(action("清除筛选",()=>{
    const clean=routeUrl("accounts",{view:overview?"overview":""});
    if(location.hash===clean)return renderRoute();
    location.hash=clean;
  }));
  box.append(filters);view.append(box);
  refresh.disabled=true;
  const [data,totals]=await Promise.all([
    query("accounts",{...p,role:role==="all"?"":role}),
    overview?api("/api/admin/accounts"):null
  ]).finally(()=>{refresh.disabled=false;});
  if(!validAccountPage(view,"accounts",p,data.total))return;
  if(!data.total){
    const empty=role==="student"&&!p.search&&!p.grade&&!p.active;
    box.append(node("p",empty?"暂无练习账号，点击「新增学生」即可创建。":"没有匹配的账号，请调整或清除筛选条件。","muted"));
    return;
  }
  const labels=["账号","角色","年级"];
  const identity=a=>[link(parentStudentLabel(a),routeUrl("account",{id:a.id,back})),roleNames[a.role],a.grade];
  const accuracy=(correct,count)=>count>0?Math.round(100*correct/count)+"%":"—";
  if(overview){
    const byOwner=new Map(totals.map(row=>[row.id,row]));
    box.append(table([...labels,"累计作答","累计正确率","累计积分","累计获星","贴图数量"],data.items.map(a=>{
      const row=byOwner.get(a.id);
      return [...identity(a),row?.attempts,accuracy(row?.correct,row?.attempts),row?.points,row?.stars,row?.draws];
    })),node("p","累计正确率为答对次数除以各年级题库作答总次数，含重试和待复核手写。积分和星星按累计获得数统计。","muted"));
  }else{
    box.append(table([...labels,"最近练习日期","近 7 天作答","近 7 天正确率"],data.items.map(a=>[
      ...identity(a),a.lastDay||"暂无",a.attempts,accuracy(a.correct,a.attempts-(a.pending||0))
    ])),node("p","统计题库作答，含重试。近 7 天正确率仅计算已判定的作答。","muted"));
  }
  box.append(pager("accounts",p,data.total));
}
function manageAccount(a){
  const box=node("div"),gradeForm=node("form",null,"toolbar"),passwordForm=node("form",null,"toolbar");
  const identity=node("form",null,"toolbar");
  const studentName=field(identity,"学生姓名（仅家长可见）","studentName",null,a.studentName||"");
  const permission=node("label","允许使用自定义头像（关闭后删除已上传照片）");
  const allowPhoto=document.createElement("input"); allowPhoto.type="checkbox"; allowPhoto.checked=Boolean(a.allowPhoto);
  permission.prepend(allowPhoto);
  identity.append(permission,node("button","保存档案设置","primary"));
  identity.onsubmit=async event=>{
    event.preventDefault();
    if(a.allowPhoto && !allowPhoto.checked && !confirm("关闭后将删除当前自定义头像。继续吗？"))return;
    try {await api("/api/admin/profile-controls",{id:a.id,studentName:studentName.value,allowPhoto:allowPhoto.checked,version:a.profileVersion||0});
      localStorage.setItem("atlas-profile-change",JSON.stringify([a.id,Date.now()]));await renderRoute();}
    catch(err){errorAt(box,err);}
  };
  box.append(identity);
  const grade=field(gradeForm,"账号年级","grade",gradeChoices.slice(1),a.grade);
  gradeForm.append(node("button","保存年级","primary"));
  gradeForm.onsubmit=async e=>{e.preventDefault();const value=Number(grade.value);
    if(value===a.grade||!confirm(a.name+"：从 "+a.grade+" 年级调整为 "+value+" 年级？"))return;
    try{await api("/api/admin/grade",{id:a.id,grade:value,previousGrade:a.grade});await renderRoute();}catch(err){errorAt(box,err);}};
  const pwd=field(passwordForm,"新密码（8 至 128 位）","password",null,"","password");pwd.required=true;pwd.minLength=8;pwd.maxLength=128;pwd.autocomplete="new-password";
  passwordForm.append(action("显示 / 隐藏",()=>{pwd.type=pwd.type==="text"?"password":"text";}),node("button","保存新密码"));
  passwordForm.onsubmit=async e=>{e.preventDefault();if(!confirm("重设「"+a.name+"」的密码？该账号各设备需重新登录。"))return;
    try{await api("/api/admin/password",{id:a.id,password:pwd.value});pwd.value="";box.append(node("p","密码已更新"));}catch(err){errorAt(box,err);}};
  box.append(gradeForm,node("h3","重设密码"),passwordForm,node("h3","测试账号标记"),action(a.role==="test"?"取消测试标记":"标记为测试账号",async()=>{
    await api("/api/admin/test-label",{id:a.id,enabled:a.role!=="test"});await renderRoute();}));
  showDrawer("管理账号 · "+a.name,box);
}
function reviewHomework(row){
  const isVideo = row.media_type?.startsWith("video/");
  const box = node("div",null,"family-admin");
  const media = node(isVideo ? "video" : "img");
  media.src = "/api/admin/homework-photo?id="+encodeURIComponent(row.id);
  if(isVideo){
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
    media.setAttribute("aria-label","作业视频");
  }else media.alt = row.day+" 提交的作业照片";
  media.style.maxWidth = "100%";

  function assessment(label,value,feedback){
    const block = node("div",null,"family-assessment");
    const description = value == null ? "无法判定" : value+" 分 · "+(value>=60?"达标":"未达标");
    block.append(node("b",label+" · "+description));
    if(feedback)block.append(node("p",feedback));
    box.append(block);
  }
  if(row.parent_score != null)assessment("家长修正",row.parent_score,row.parent_feedback);
  const aiScore = row.ai_score === undefined ? row.score : row.ai_score;
  assessment("AI 评分",aiScore,row.ai_feedback ?? row.feedback);

  const form = node("form",null,"family-form");
  const score = field(form,"作业评分","score",null,row.score,"number");
  Object.assign(score,{min:0,max:100,step:1,required:true});
  const label = node("label","家长评语（选填）","wide");
  const feedback = node("textarea");
  feedback.rows = 2;
  feedback.maxLength = 500;
  feedback.value = row.parent_feedback || "";
  label.append(feedback);
  const result = node("div",null,"family-notice");
  result.setAttribute("role","status");
  score.oninput = ()=>{
    const n = score.valueAsNumber;
    const award=n>=90 ? row.rewardRates.excellent : n>=60 ? row.rewardRates.pass : {};
    result.hidden = !score.validity.valid;
    result.textContent = (n>=60?"达标":"未达标")+" · "+adminRewardAmount(award);
  };
  score.oninput();
  const saveScore = node("button","保存评分","primary");
  form.append(result,label,saveScore);

  const rewards = node("form",null,"toolbar");
  const stars = field(rewards,"本次星数","stars",null,row.stars,"number");
  Object.assign(stars,{min:0,max:999,step:1,required:true});
  const saveStars = node("button","保存星数");
  stars.disabled = saveStars.disabled = row.score == null;
  rewards.append(saveStars);
  const error = node("p");
  error.setAttribute("role","alert");
  async function save(event,path,data){
    event.preventDefault();
    if(saveScore.disabled)return;
    saveScore.disabled = saveStars.disabled = true;
    error.textContent = "";
    try{
      await api("/api/admin/homework-"+path,{id:row.id,version:row.version,...data});
      await renderRoute();
    }catch(err){
      error.textContent = err.message;
      saveScore.disabled = false;
      saveStars.disabled = row.score == null;
    }
  }
  form.onsubmit = event=>save(event,"score",{score:score.valueAsNumber,feedback:feedback.value.trim()});
  rewards.onsubmit = event=>save(event,"stars",{stars:Number(stars.value),previous:row.stars});
  box.append(node("p","更正评分按这份作业原先约定的奖励结算。评分后可单独调整本次星数。","muted"),
    form,rewards,error,media);
  showDrawer(row.day+" · 第 "+row.slot+" 次作业打卡",box);
  if(isVideo)box.closest("dialog").addEventListener("close",()=>media.pause(),{once:true});
}
async function boxPreferences(host,id){
  const config=await api("/api/admin/boxes?id="+encodeURIComponent(id));
  const form=node("form",null,"family-form");
  form.append(node("h3","角色盲盒"));
  const toggle=(label,checked)=>{
    const wrap=node("label",label),input=node("input");
    input.type="checkbox";input.checked=checked;wrap.prepend(input);form.append(wrap);return input;
  };
  const enabled=toggle("允许抽取",config.enabled),ten=toggle("允许十连",config.tenEnabled);
  const unlimited=toggle("每日不限张数",config.dailyLimit===null);
  const limit=field(form,"每天最多张数","box-daily",null,config.dailyLimit??10,"number");
  limit.min=0;limit.max=Number.MAX_SAFE_INTEGER;limit.step=1;limit.required=true;
  limit.disabled=unlimited.checked;
  unlimited.onchange=()=>{limit.disabled=unlimited.checked;};
  const button=node("button","保存盲盒设置","primary"),notice=node("p",null,"muted");
  notice.setAttribute("role","status");
  const usage=node("p");
  const showUsage=value=>{usage.textContent=value.day+" · 今日已获得 "+value.dayUsed+" 张，"+(value.remaining===null?"每日不限。":"剩余 "+value.remaining+" 张。北京时间每天 0 点重置。");};
  showUsage(config);
  const refresh=node("button","刷新今日额度");refresh.type="button";
  refresh.onclick=async()=>{
    refresh.disabled=true;
    try{showUsage(await api("/api/admin/boxes?id="+encodeURIComponent(id)));}
    catch(error){notice.textContent=error.message;}
    finally{refresh.disabled=false;}
  };
  form.append(usage,refresh,button,notice);
  form.onsubmit=async e=>{
    e.preventDefault();if(button.disabled)return;button.disabled=true;
    try{
      const saved=await api("/api/admin/boxes",{id,version:config.version,enabled:enabled.checked,tenEnabled:ten.checked,dailyLimit:unlimited.checked?null:limit.valueAsNumber});
      config.version=saved.version;
      showUsage(saved);
      notice.textContent="今日额度设置已保存。";
    }catch(error){notice.textContent=error.message;}finally{button.disabled=false;}
  };
  host.append(form);
}
async function trialPreferences(host,owner){
  let data=await api("/api/admin/growth/trial?owner="+encodeURIComponent(owner));
  const area=node("details"),title=node("summary","学习和家庭计奖试点"),body=node("div",null,"family-form");
  const notice=node("p",null,"muted");notice.setAttribute("role","status");
  area.append(title,body,notice);host.append(area);
  function render(){
    const r=data.report,learn=r.rates.learn,limited=r.incomplete.length>0;
    body.replaceChildren(node("p","A 档按单项练习计奖。B 档可预约新学和复习目标，按完成成果获得奖励。每个孩子单独选择，盲盒设置与档位独立。"),node("h3",data.state==="A"?"当前沿用 A 档":(data.state==="B1"?"B 档已生效":"已预约 "+data.start+" 启用 B 档")),
      node("p","按当前设置，每个新预约的 B 档学习目标可获 "+adminRewardAmount(learn)+"，每日最多两个。已开的英语会话和既有家庭任务沿用原约。"),
      limited?node("p","当前自定义规则无法用历史完整推算。需另行核对"+r.incomplete.join("、")+"。"):
        node("small","可估范围按这个孩子当前的设置计算。历史缺少当时的目标约定，最终能否获得奖励取决于实际预约和成果。"),
      table(limited?["最近四个完整周","原规则实得分"]:["最近四个完整周","原规则实得分","B 档可估积分区间"],
        r.weeks.map(w=>limited?[w.start,w.actualP]:[w.start,w.actualP,"0–"+w.candidateP])),
      node("small","当前有 "+data.openEnglish+" 个未完英语会话、"+r.pendingTasks+" 项待审任务、"+r.recurringTasks+" 项重复计划。"));
    if(data.state==="B1")return;
    if(data.exchangeGaps.length && data.state==="A"){body.append(node("p",data.exchangeGaps.join("、")+" 年级有旧换星序号待核对，暂缓切换。"));return;}
    if(!r.standardEnglish && data.state==="A"){body.append(node("p","英语使用特殊分值或关闭了奖励。未确认映射，此账号保留 A 档。"));return;}
    const cancel=data.state==="scheduled", label=cancel?"撤销试点预约":"预约 "+data.nextStart+" 启用 B 档";
    const agree=node("input");agree.type="checkbox";
    if(!cancel){const wrap=node("label","我已核对近期收入和旧约，愿意为这个孩子试用 B 档。");wrap.prepend(agree);body.append(wrap);}
    const b=node("button",label);b.type="button";b.disabled=!cancel;
    agree.onchange=()=>b.disabled=!agree.checked;
    b.onclick=async()=>{
      if(b.disabled)return;b.disabled=true;
      try{data=await api("/api/admin/growth/trial",{owner,action:cancel?"cancel":"schedule",review:data.review,agreed:agree.checked});
          render();notice.textContent=cancel?"已保留原计奖约定。":"预约已保存，生效前可在此撤销。";}
      catch(e){notice.textContent=e.message;b.disabled=false;}
    };body.append(b);
  }
  render();
}
async function accountView(view,p){
  const account=(await query("accounts",{id:p.id})).items[0];
  if(!account)throw Error("找不到此账号");
  const a=account,tab=p.tab||"summary",base={id:a.id,back:p.back||""};
  view.append(link("← 账号列表",routeUrl("accounts",Object.fromEntries(new URLSearchParams(p.back||"")))),node("h1",parentStudentLabel(a)),
    node("p",roleNames[a.role]+" · "+a.grade+" 年级"+(a.lastDay?" · 最近练习 "+a.lastDay:""),"muted"));
  if(a.id === createdStudentId){
    createdStudentId = undefined;
    const notice = node("p", "学生账号已创建，可以在学生入口登录。");
    notice.setAttribute("role", "status");
    view.append(notice);
  }
  if(a.role!=="admin")view.append(action("管理账号",()=>manageAccount(a)),link("家庭任务与兑换",routeUrl("family",{owner:a.id})), "　",link("语文学习报告",routeUrl("chinese",{student:a.id})), "　",link("英语目标与报告",routeUrl("english",{tab:"student",owner:a.id})));
  if(a.role!=="admin" && tab!=="rewards")view.append("　",link("奖励规则",ParentRewardRules.locationFor(base)));
  const items=[["summary","学习概况"],["history","作答记录"],["homework","作业打卡"],["rewards","成长与奖励"],["usage","模型用量"]];
  if(a.role!=="admin")items.push(["games","游戏时长"]);
  view.append(tabs(items.map(([key,label])=>[key,label,routeUrl("account",{...base,tab:key})]),tab));
  if(tab==="usage"){await usageView(view,p,true);return;}
  const box=panel();view.append(box);
  if(tab==="games"){
    const clock=await query("game-time",{id:a.id});
    box.append(node("h2","每日游戏时长"),node("p","按北京时间跨设备合计。到点后可以收尾，保存的关卡改天也能继续。"));
    const form=node("form",null,"toolbar");
    const input=field(form,"每日分钟数","minutes",null,clock.limitMinutes,"number");
    input.min=0;input.max=240;input.step=1;input.placeholder="不限时";
    const hint=node("p","留空表示不限时，0 表示暂停游戏。设置每天沿用，随时可以调整。","muted");
    const submit=node("button","保存时长","primary"),notice=node("p");
    notice.setAttribute("role","status");form.append(submit);
    form.onsubmit=async e=>{
      e.preventDefault();if(submit.disabled)return;submit.disabled=true;
      try{
        const minutes=input.value===""?null:input.valueAsNumber;
        await api("/api/admin/game-time",{id:a.id,minutes});
        notice.textContent=minutes===null?"已保存，每日不限时。":"已保存，每日 "+minutes+" 分钟。";
      }catch(err){notice.textContent=err.message;}finally{submit.disabled=false;}
    };
    box.append(form,hint,notice,node("h3","近期实际游玩"),
      table(["日期","游玩时间"],Object.entries(clock.days).sort(([a],[b])=>b.localeCompare(a)).map(([day,seconds])=>
        [day,Math.floor(seconds/60)+" 分 "+seconds%60+" 秒"])));
    return;
  }
  if(tab==="homework"){
    box.append(filterForm("account",p,[["打卡年级","level",gradeChoices,p.level],
      ["评分状态","status",[["","全部评分状态"],["pending","待评分"]],p.status]]));
    const data=await query("homework",p);
    if(!validAccountPage(view,"account",p,data.total))return;
    if(p.status==="pending"&&!data.total){
      box.append(node("p","当前条件下没有待评分的作业。","muted"),link("查看全部作业",routeUrl("account",{...base,tab})));
      return;
    }
    if(p.status==="pending"){
      box.append(table(["操作","日期","年级"],data.items.map(r=>[
        action("查看与修正",()=>reviewHomework(r)),r.day+" · 第 "+r.slot+" 次",r.grade
      ])),pager("account",p,data.total));
      return;
    }
    box.append(table(["日期","年级","当前评分","奖励","操作"],data.items.map(r=>[
      r.day+" · 第 "+r.slot+" 次",r.grade,
      r.score == null ? "待家长评分" : (r.parent_score == null ? "AI " : "家长 ")+r.score+" 分 · "+(r.score>=60?"达标":"未达标"),
      r.score == null ? "待评分" : adminRewardAmount(r),action("查看与修正",()=>reviewHomework(r))
    ])),pager("account",p,data.total));
    return;
  }
  if(tab==="history"){
    box.append(filterForm("account",p,[["年级","level",gradeChoices,p.level],["科目","subject",[["","全部科目"],...Object.entries(subjectNames)],p.subject],
      ["结果","result",[["","全部结果"],["1","答对"],["0","答错"]],p.result],
      ["手写筛选","ink",[["","全部作答"],["all","全部手写"],["pending","待复核手写"]],p.ink],
      ["开始日期","from",null,p.from,"date"],["结束日期","to",null,p.to,"date"]]));
    const result=await query("history",p);
    if(!validAccountPage(view,"account",p,result.total))return;
    if(p.ink==="pending"&&!result.total){
      box.append(node("p","当前条件下没有待复核的手写作答。","muted"),link("查看全部作答",routeUrl("account",{...base,tab})));
      return;
    }
    const list=node("ol");list.start=((Number(p.page)||1)-1)*25+1;
    for(const row of result.items)list.append(questionById(row.id)?attemptRow(row,id=>showLesson(a.id,id),a.id):node("li",row.day+" · "+row.id));
    if(p.ink==="pending")list.querySelector(".attempt")?.setAttribute("open","");
    box.append(result.total?list:node("p","当前条件下暂无作答记录"),pager("account",p,result.total));return;
  }
  const q="?id="+encodeURIComponent(a.id);
  if(tab==="rewards"){
    if(a.role!=="admin"){
      if(p.view==="rules"){await ParentRewardRules.show(box,a,base);return;}
      ParentRewardRules.entry(box,base);
    }
    if(a.role!=="admin"){
      if(document.documentElement.dataset.familyGrowth==="1")await trialPreferences(box,a.id);
      if(document.documentElement.dataset.familyBoxes==="1")await boxPreferences(box,a.id);
    }
    const [rewards,cards]=await Promise.all([api("/api/admin/rewards"+q),api("/stickers/catalog.json")]);
    const content=node("div");content.innerHTML='<p id="wallet"></p><div id="milestones"></div><h3>贴图收藏</h3><div id="collection" class="collection"></div>';
    box.append(content);renderRewards(content,rewards.draws,new Map(cards.map(c=>[c.id,c])),rewards.wallet);
    if(a.role!=="admin"){
      const details=node("details"),body=node("div");
      details.append(node("summary","积分收支与待办提醒"),body);box.append(details);
      details.ontoggle=async()=>{
        if(!details.open||details.dataset.loaded)return;
        details.dataset.loaded="1";body.textContent="正在读取已确认的收支…";
        try {
          const s=await api("/api/admin/growth?view=summary&owner="+encodeURIComponent(a.id));
          body.replaceChildren(node("p","账号当前可用 "+s.balance+" 分"),
            table(["已过的 28 天","净获分","净支出（已扣退款）"],s.periods.map(w=>[w.start+" 至 "+w.end,w.income,w.spent])),
            node("p",s.pending+" 笔申请已等待至少七天，"+s.overdue+" 笔待兑现订单超过约定日。"));
          if(s.unknownDates)body.append(node("small",s.unknownDates+" 笔历史记录日期未知，已留在账本，不参与按期统计。"));
          if(s.checkRewards)body.append(node("p","连续两期支出不足收入一半，余额已超过当前心愿价格三倍。可以和孩子核对是否在攒更大的心愿，或有想兑却无法兑现的奖励。"));
        }catch(e){delete details.dataset.loaded;body.textContent=e.message;}
      };
    }
    const journey=node("section");
    box.append(journey);
    globalThis.GrowthJourney?.mount(journey,a.id,true);
    return;
  }
  const attempts=(await api("/api/admin/history"+q)).filter(r=>r&&questionById(r.id));
  box.append(filterForm("account",p,[["历史年级","level",gradeChoices,p.level]]));
  const records=attempts.filter(r=>!p.level||String(r.grade)===p.level).reverse();
  const right=records.filter(r=>r.ok).length,graded=records.filter(r=>!r.inkPending).length;
  if(graded<records.length)view.append(link("待复核手写 · "+(records.length-graded)+" 次",routeUrl("account",{...base,tab:"history",level:p.level,ink:"pending"})));
  view.append(metrics([["作答次数",records.length],["答对次数",right],["正确率",graded?Math.round(100*right/graded)+"%":"—"],
    ["练习所得积分",walletFor(records,0).points]]));
  const detail=panel("各科学习情况");
  detail.append(table(["科目","作答次数","答对次数","基础练习首答正确"],Object.entries(subjectNames).map(([k,v])=>{
    const group=records.filter(r=>subjectOf(questionById(r.id))===k),first=group.filter(r=>!r.inkPending&&questionById(r.id).basic&&(r.tryNo||1)===1);
    return [v,group.length,group.filter(r=>r.ok).length,first.filter(r=>r.ok).length+" / "+first.length];
  })));view.append(detail);
  const level=Number(p.level || a.grade);
  const math=panel("奥数学习报告 · "+level+" 年级");
  const report=node("div",null,"ma-view");
  const originals=records.filter(r=>r.grade===level && !byId.get(r.id).basic);
  scoreAttempts(originals);
  const today=new Date().toLocaleDateString("sv-SE");
  const questions=window.BANK.filter(q=>q.grade===level);
  mathPanels(report,mathAnalysis.analyze(originals,questions,today),false);
  math.append(node("p","依据已同步作答生成。选择历史年级可查看其他年级。","muted"),report);
  view.append(math);
}

