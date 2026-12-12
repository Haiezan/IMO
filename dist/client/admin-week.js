"use strict";
const FamilyWeek=(()=>{
  const duration=n=>n>=60?Math.floor(n/60)+" 分 "+Math.floor(n%60)+" 秒":Math.floor(n)+" 秒";
  function render(host) {
    const pick=node("select"),top=node("div",null,"week-top"),body=node("div");
    const title=host.querySelector("h2");
    pick.setAttribute("aria-label","周报学生");
    const refresh=action("刷新周报",()=>load(pick.value));
    top.append(title,pick,refresh);host.append(top,body);
    let version=0;
    async function load(uid) {
      const n=++version;
      body.textContent="正在汇总最近七天…";
      try {
        const data=await api("/api/admin/learning-week"+(uid?"?owner="+encodeURIComponent(uid):""));
        if(n!==version||!host.isConnected)return;
        const w=data.week,owner=data.owner;
        pick.replaceChildren(...data.students.map(s=>new Option(s.name+" · "+s.grade+" 年级",s.id)));
        pick.hidden=!w;
        if(!w){body.textContent="添加学生后，这里会显示最近七天的学习情况。";return;}
        pick.value=owner;
        const t=w.totals,active=w.days.filter(d=>d.answers||d.works).length;
        const chart=node("ol",null,"week-chart");
        const peak=Math.max(...w.days.map(d=>d.answers),1);
        for(const d of w.days) {
          const item=node("li"),fill=node("span"),bar=node("div");
          fill.style.height=Math.round(d.answers*100/peak)+"%";
          bar.append(fill);
          item.append(node("b",d.answers),bar,node("small",d.day.slice(5)));
          item.title=d.day+" · 作答 "+d.answers+" 次 · 作品 "+d.works+" 份";
          chart.append(item);
        }
        const groups=node("div",null,"week-grid");
        const trend=node("div"),next=node("div");
        trend.append(node("h3","七日作答趋势"),chart,
          node("p",Object.entries(w.subjects).map(([k,v])=>k+" "+v+" 次").join("　")||"本周还没有作答。","muted"),
          node("p","可统计的答题用时 "+duration(t.seconds)+"　游戏 "+duration(t.games),"muted"));
        const todo=node("div",null,"week-actions");
        todo.append(link("今日待办 "+w.open.length+" 项 · 打卡待审 "+w.waiting+" 项",routeUrl("family",{owner})),
          link("作业待评分 "+w.homework+" 份",routeUrl("account",{id:owner,tab:"homework"})));
        next.append(node("h3","今天需要关注"),todo);
        if(w.open.length)next.append(node("p",w.open.slice(0,4).join("、")+(w.open.length>4?" 等":"")));
        const focus=w.weak.filter(e=>e.wrong>=2).map(e=>e.subject+" · "+e.skill+"（答错 "+e.wrong+" 次）");
        next.append(node("h3","反复出错的内容"),node("p",focus.join("、")||"本周暂无同类内容重复答错。"),
          node("h3","下周陪练建议"),node("p",w.nextStep));
        const suggestion=node("div");suggestion.setAttribute("role","status");
        const button=action("生成 AI 周报",async()=>{
          suggestion.textContent="正在生成…";
          try{
            const r=await api("/api/admin/coach",{action:"weekly",owner});
            suggestion.textContent=(r.source==="ollama"?"家庭 AI 建议 · "+r.advice:"本次使用上方的规则建议，稍后可再试。");
          }catch(e){suggestion.textContent=e.message;}
        });
        next.append(button,suggestion);groups.append(trend,next);
        body.replaceChildren(node("p",w.fromDay+" 至 "+w.today+" · 北京时间","muted"),
          metrics([["练习天数",active+" 天"],["作答次数",t.answers],["已判作答正确率",t.graded?Math.round(100*t.correct/t.graded)+"%":"—"],["语文作品（按日计）",t.works]]),
          groups,node("small","练习天数统计题库、教材作答与语文作品。正确率按已判定的作答次数计算，包含重试。用时仅汇总有计时的作答和游戏。"));
      } catch(e) {
        if(n===version){body.textContent="";errorAt(body,e);}
      }
    }
    pick.onchange=()=>load(pick.value);
    load("");
  }
  return {render};
})();
