"use strict";
// Planning never starts a subject session or changes its target.
globalThis.StudyPlanner = (() => {
  const caps = {5:1, 10:2, 20:4, 30:5};
  const names = {math:"奥数", original:"奥数", basic:"基础", english:"英语", chinese:"语文"};
  const available = minutes => (minutes - Math.ceil(minutes / 10)) * 60;

  function pace(logs) {
    const samples = new Map();
    for (const a of logs) {
      if (!(a.durationMs > 0) || a.inkPending || a.tryNo > 1) continue;
      const key = a.id.startsWith("basic-") ? "basic" : "math";
      if (!samples.has(key)) samples.set(key, []);
      samples.get(key).push(a.durationMs / 1000);
    }
    function median(key, fallback) {
      const list = (samples.get(key)||[]).slice(-20).sort((x,y)=>x-y);
      if (list.length < 5) return fallback;
      return Math.max(15, Math.min(180, Math.ceil(list[Math.floor(list.length/2)])));
    }
    return {math:median("math",90), basic:median("basic",30)};
  }

  function collect({daily, reviews, data, tasks, goals, preferred, speed}) {
    const groups=[], reserved=new Set(), sessions=new Set(), languages=new Set();
    const add = g => { if (g.count>0 && g.seconds>0) groups.push(g); };
    const en=data?.english, zh=data?.chinese;
    for (const goal of goals || []) {
      if (goal.state==="earned") continue;
      const kind = goal.domain==="original"?"math":goal.domain;
      const items=goal.items.filter(i=>!i.seen);
      if (!items.length) continue;
      sessions.add(goal.session);
      if (["english","chinese"].includes(kind)) languages.add(kind);
      else goal.items.forEach(i=>reserved.add(i.item));
      add({key:"goal-"+goal.id,kind,rank:0,whole:true,goal:goal.id,sid:goal.session,
        ids:goal.items.map(i=>i.item),count:items.length,seconds:speed[kind]||data?.[kind]?.seconds,
        title:names[kind]+" · "+(goal.purpose==="new"?"新学目标":"巩固目标"),why:"已预约，沿用原题组"});
    }
    const due = new Set(reviews.flatMap(r=>r.items.map(i=>i.id)));
    const ids=daily.ids.filter(id=>!reserved.has(id));
    const included=ids.filter(id=>due.has(id)).length;
    if(!sessions.has(daily.key)) add({key:"daily",kind:"math",sid:daily.key,ids,count:ids.length,
      rank:included?1:2,weak:included,reviewIds:ids.filter(id=>due.has(id)),seconds:speed.math,title:"每日奥数",
      why:included?"含 "+included+" 道到期错题":"接着今天的题单做"});
    ids.forEach(id=>reserved.add(id));
    for(const r of reviews) {
      const items=r.items.filter(i=>!reserved.has(i.id));
      if (!items.length) continue;
      add({key:"review-"+r.subject,kind:r.subject,rank:1,overdue:items[0].overdue,
        weak:items.length,ids:items.map(i=>i.id),count:items.length,seconds:speed[r.subject],title:r.title,
        why:items[0].overdue?"最早已到期 "+items[0].overdue+" 天":"到了复习时间"});
    }
    if(en && !languages.has("english")) {
      const a=en.active, mode=a?"resume":en.due?"due":"daily";
      const count=a?a.total-a.cursor:en.due?Math.min(en.due,en.limit):Math.min(en.recommended,en.goal-en.done);
      add({key:"english",kind:"english",rank:a?0:en.due?1:2,mode,count,book:en.book,sid:a?.id,
        seconds:en.seconds,weak:en.weak,overdue:en.overdue,title:a?"英语续练":en.due?"英语复习":"教材英语",
        why:a?"上次练到第 "+(a.cursor+1)+" 项":en.due?"复习到期的教材词句":"按当前教材范围练习"});
    }
    if(zh && !languages.has("chinese")) {
      const left=zh.goal-zh.done, review=!left && zh.reviewSkills>0;
      add({key:"chinese",kind:"chinese",rank:review?1:2,mode:review?"due":"daily",
        book:zh.book,sid:review?null:zh.session,count:review?Math.min(zh.reviewSkills,zh.limit):left,
        seconds:zh.seconds,title:review?"语文复习":"教材语文",
        why:review?"复习本册到期知识点":"今日题单还剩 "+left+" 题"});
    }
    for(const t of tasks?.tasks||[]) {
      if(t.day!==tasks.today || t.linkedGoal || !["open","undone","rejected"].includes(t.status)
          || !["reading","chinese","english","math"].includes(t.category)) continue;
      add({key:"task-"+t.id,kind:"task",rank:t.status==="rejected"?0:3,task:t.id,
        count:1,seconds:t.minutes*60,whole:true,title:t.title,why:t.status==="rejected"?"家长请你再试一次":"家庭任务 · 完成后打卡"});
    }
    return groups.sort((a,b)=>a.rank-b.rank || (b.overdue||0)-(a.overdue||0) ||
      (b.weak||0)-(a.weak||0) || Number(b.kind===preferred)-Number(a.kind===preferred));
  }

  function dailyReason(group) {
    const due=group.ids.filter(id=>group.reviewIds.includes(id)).length;
    return due?"含 "+due+" 道到期错题":"接着今天的题单做";
  }
  function fit(groups, seconds, limit) {
    const result=[];
    for(const source of groups) {
      if(result.length>=limit) break;
      const count=Math.min(source.count, Math.floor(seconds/source.seconds));
      if(!count || (source.whole && count<source.count)) continue;
      const g={...source,count};
      if(g.ids && !g.goal) g.ids=g.ids.slice(0,count);
      if(g.reviewIds)g.why=dailyReason(g);
      result.push(g);
      seconds-=count*g.seconds;
    }
    return result;
  }
  return {collect,fit,pace,available,caps,dailyReason};
})();
