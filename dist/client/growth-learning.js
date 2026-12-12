"use strict";

globalThis.GrowthLearning = (() => {
  const titles={new:"新学",review:"到期巩固"}, domains={original:"奥数原题",basic:"基础练习",english:"教材英语",chinese:"教材语文"};
  const make = (tag,text) => {const node=document.createElement(tag); if(text!=null)node.textContent=text; return node;};
  function button(label,click) {
    const b=make("button",label); b.type="button";b.className="outline";b.addEventListener("click",click);return b;
  }
  function pane() {const p=make("article");p.className="gj-card";return p;}
  async function request(url,options) {
    const r=await fetch(url,options), json=await r.json();
    if (!r.ok) throw Error(json.error || "暂时无法读取学习目标。");
    return json;
  }
  function command(studentId,data,requestId) {
    return request("/api/growth/learning",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...data,owner:studentId,requestId})});
  }
  function englishButtons(host,id,studentId) {
    const notice=make("small");
    for (const [purpose,label] of Object.entries(titles)) {
      const token=uniqueId();
      host.append(button("预约"+label,async e=>{
        const b=e.currentTarget; b.disabled=true;
        try {
          await command(studentId,{action:"reserve",session:id,domain:"english",purpose},token);
          notice.textContent="已预约本组"+label+"目标，完成后主机自动结算。";
        } catch(error) {notice.textContent=error.message; b.disabled=false;}
      }));
    }
    host.append(notice);
  }
  function mount(host,studentId,parent) {
    const msg=make("p","正在读取目标及可选题组…"), content=make("div");
    msg.setAttribute("role","status");host.replaceChildren(msg,content);
    const url=(parent?"/api/admin/growth/learning":"/api/growth/learning")+"?"+new URLSearchParams({owner:studentId});
    const pending=new Map();
    let busy=false;
    async function update(message="") {
      try {
        const s=await request(url,{cache:"no-store"});
        if (!host.isConnected) return;
        msg.textContent=message; content.replaceChildren();
        if (!s.active) {
          content.append(make("p","当前沿用 A 档计奖。家长可在四周收益预演中查看试点条件。"));
          return;
        }
        content.append(make("p",s.day+" · 每天可预约一个新学目标和一个到期巩固目标。新预约达成后："+activityRewardText(s.reward)+"。"));
        const grid=make("div");grid.className="gj-grid";content.append(grid);
        for (const [purpose,label] of Object.entries(titles)) {
          const tile=pane(), goal=s.goals.find(g=>g.purpose===purpose);
          tile.append(make("h4",label));grid.append(tile);
          if (goal) {
            const complete=goal.items.filter(x=>x.seen).length;
            tile.append(make("p",domains[goal.domain]+" · "+complete+" / "+goal.items.length+" 项已作答"));
            if (goal.state==="earned") {
              tile.append(make("strong",goal.ledger?"已入账 "+activityRewardText(goal.reward):"已完成 · 本次仅记录"));
            } else if (!parent) {
              tile.append(make("p","这次预约的奖励 · "+activityRewardText(goal.reward)));
              tile.append(button("进入这组练习",()=>{
                if (goal.domain==="english") {
                  StudyLoader.load("english").then(()=>{if(tile.isConnected)englishPractice.openGoal(goal.session);})
                    .catch(()=>{if(tile.isConnected)msg.textContent="英语资源加载失败，请重试。";});
                  return;
                }
                if (goal.domain==="chinese") {
                  go("chinese",false,null,{session:goal.session});
                  return;
                }
                const ids=goal.items.map(i=>i.item);
                if (goal.domain==="basic") basicSubject=subjectOf(questionById(ids[0]));
                const target={key:goal.session,title:label+"学习目标",ids};
                go(goal.domain==="basic"?"basic":"library",false,target);
              }),button("撤销预约",()=>save({action:"cancel",id:goal.id},"已释放这个目标名额。")));
            }
          } else if (parent) {
            tile.append(make("p","孩子今天还没有预约。"));
          } else {
            const choices=s.choices[purpose], options=make("select");
            if (choices.length) {
              choices.forEach((c,i)=>options.add(new Option(c.label,String(i))));
              const field=make("label","可选题组");field.append(options);tile.append(field,
                button("预约"+label+"目标",()=>{
                  const c=choices[Number(options.value)];
                  save({action:"reserve",purpose,domain:c.domain,...(c.ids?{ids:c.ids}:{session:c.session})},"已保留今天的名额。");
                }));
            } else {
              tile.append(make("p","还没有符合条件的题组。继续正常学习，新的到期记录会出现在这里。"));
            }
          }
        }
        const paid=s.breakthroughs?.some(x=>x.ledger);
        if (paid) content.append(make("p","今天首次有证据的掌握突破已入账 3 经验。"));
        if (!parent) content.append(make("small","教材练习可在第一题作答前预约。原题至少一项核对正确，教材至少一项独立答对；全部指定项完成后入账。"));
      } catch(error) {
        if (host.isConnected) {msg.textContent=error.message;msg.append(button("重试",()=>update()));}
      }
    }
    async function save(data,message) {
      if (busy) return;
      busy=true;
      const key=JSON.stringify(data);
      if (!pending.has(key)) pending.set(key,uniqueId());
      try {
        await command(studentId,data,pending.get(key));
        pending.delete(key);await update(message);
      } catch(error) {if(host.isConnected)msg.textContent=error.message;}
      finally {busy=false;}
    }
    return update();
  }
  return {mount,englishButtons};
})();
