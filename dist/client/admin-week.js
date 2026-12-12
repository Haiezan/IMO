"use strict";
const FamilyWeek=(()=>{
  let selected="";
  const duration=n=>!n?"—":n>=60?Math.floor(n/60)+" 分 "+Math.floor(n%60)+" 秒":Math.floor(n)+" 秒";
  const shortDay=day=>day.slice(5).replace("-","/");
  const accuracy=t=>t.graded?Math.round(100*t.correct/t.graded)+"%":"—";

  function trend(w){
    const box=node("div",null,"week-trend"),top=node("div",null,"board-top");
    const chart=node("ol",null,"week-chart"),detail=node("p",null,"week-detail");
    const peak=Math.max(...w.days.map(d=>d.answers),1);
    const bars=[];
    detail.setAttribute("role","status");
    top.append(node("h3","七日作答趋势"),node("small",shortDay(w.fromDay)+" – "+shortDay(w.today)));
    function select(index){
      const d=w.days[index];
      bars.forEach((button,i)=>button.setAttribute("aria-pressed",String(i===index)));
      detail.replaceChildren(node("strong",shortDay(d.day)),node("span",d.graded?"答对 "+d.correct+" / "+d.graded+" 次":"暂无已判作答"),
        node("span","答题 "+duration(d.seconds)),node("span","语文作品 "+d.works+" 份"));
    }
    for(const [i,d] of w.days.entries()){
      const li=node("li"),button=node("button"),track=node("span",null,"week-track"),bar=node("span");
      button.type="button";
      button.setAttribute("aria-label",d.day+" 作答 "+d.answers+" 次，查看当天明细");
      button.onclick=()=>select(i);
      bar.style.height=d.answers?Math.max(3,Math.round(d.answers*100/peak))+"%":"0";
      bar.append(node("b",fmt.format(d.answers)));track.append(bar);
      button.append(track,node("small",d.day===w.today?"今天":shortDay(d.day)));
      li.append(button);chart.append(li);bars.push(button);
    }
    select(bars.length-1);
    box.append(top,chart,detail);
    const subjects=Object.entries(w.subjects).sort((a,b)=>b[1]-a[1]);
    const list=node("p",null,"subject-counts");
    for(const [subject,n] of subjects)list.append(node("span",subject+" "+n+" 次"));
    if(!subjects.length)list.textContent="本周还没有作答。";
    box.append(list);
    return box;
  }

  function guidance(w,owner){
    const box=node("div",null,"week-guidance"),head=node("div",null,"board-top");
    const focus=w.weak.filter(e=>e.wrong>=2).map(e=>e.subject+" · "+e.skill+"（答错 "+e.wrong+" 次）");
    const suggestion=node("p");suggestion.setAttribute("role","status");
    const button=action("生成 AI 周报",async()=>{
      suggestion.textContent="正在生成…";
      try{
        const r=await api("/api/admin/coach",{action:"weekly",owner});
        suggestion.textContent=r.source==="ollama"?"家庭 AI 建议 · "+r.advice:"本次使用上方的规则建议，稍后可再试。";
      }catch(e){suggestion.textContent=e.message;}
    });
    button.prepend(adminIcon("magic"));
    head.append(node("h3","陪练建议"),button);
    box.append(head,node("p",focus.join("、")||"本周暂无同类内容重复答错。"),node("p",w.nextStep),suggestion);
    const todo=node("div",null,"week-actions");
    todo.append(link("今日任务 "+w.open.length+" 项未完成",routeUrl("family",{owner})),
      link("打卡待审 "+w.waiting+" 项",routeUrl("family",{owner,review:"checkins"})),
      link("作业待评分 "+w.homework+" 份",routeUrl("account",{id:owner,tab:"homework",status:"pending"})));
    box.append(todo);
    if(w.open.length)box.append(node("p",w.open.slice(0,4).join("、")+(w.open.length>4?" 等":""),"muted"));
    return box;
  }

  function render(host) {
    const pick=node("select"),top=node("div",null,"board-top week-top"),body=node("div");
    const title=host.querySelector("h2");
    pick.setAttribute("aria-label","周报学生");pick.hidden=true;
    top.append(title,pick);host.append(top,body);
    let version=0;
    async function load(uid) {
      const n=++version;
      const loading=node("p","正在汇总最近七天…","muted");loading.setAttribute("role","status");
      body.replaceChildren(loading);
      try {
        const data=await api("/api/admin/learning-week"+(uid?"?owner="+encodeURIComponent(uid):""));
        if(n!==version||!host.isConnected)return;
        const w=data.week,owner=data.owner;
        pick.replaceChildren(...data.students.map(s=>new Option(s.name+" · "+s.grade+" 年级",s.id)));
        pick.hidden=!w;
        selected=owner||"";
        if(!w){
          body.replaceChildren(node("p","添加学生后，这里会显示最近七天的学习情况。","muted"),link("前往账号管理","#accounts"));
          return;
        }
        pick.value=owner;
        const t=w.totals,active=w.days.filter(d=>d.answers||d.works).length;
        const summary=metrics([["练习天数",active+" 天"],["作答次数",fmt.format(t.answers)],["正确率",accuracy(t)],["语文作品",t.works+" 份"]]);
        const info=node("details"),times=node("summary","答题用时 "+duration(t.seconds)+"　游戏 "+duration(t.games));
        info.append(times,node("small","练习天数统计近七天题库、教材作答与语文作品。作品按日计数，正确率按已判定的作答次数计算，包含重试。用时只汇总有计时记录的活动。"));
        body.replaceChildren(summary,trend(w),info,guidance(w,owner));
      } catch(e) {
        if(n!==version||!host.isConnected)return;
        if(e.status===404&&uid)return load("");
        body.replaceChildren();errorAt(body,e);body.append(action("重试周报",()=>load(uid)));
      }
    }
    pick.onchange=()=>load(pick.value);
    return load(selected);
  }
  return {render};
})();
