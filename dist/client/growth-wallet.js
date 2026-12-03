"use strict";
window.GrowthWallet = (() => {
  const filters = { "":"全部来源", practice:"练习", family:"家庭和教材", achievement:"里程碑和称号",
    exchange:"换星", game:"游戏", collection:"角色收藏", homework:"作业", oral:"口语" };

  function open() {
    const host = document.createElement("section");
    const heading = document.createElement("h2");
    heading.textContent = "账号账本";
    const summary = document.createElement("p");
    summary.setAttribute("role","status");
    const kind = document.createElement("select");
    kind.setAttribute("aria-label","流水来源");
    for (const [key,label] of Object.entries(filters)) kind.add(new Option(label,key));
    if(document.documentElement.dataset.growthPreview==="1")kind.add(new Option("试点后的逐笔变动","postings"));
    const list = document.createElement("ol"), more = document.createElement("button");
    more.textContent = "查看更多";
    more.className = "outline";
    host.append(heading,kind,summary,list,more);
    $("inside").replaceChildren(host);
    if (!$("dialog").open) $("dialog").showModal();
    let request=0, cursor="";
    async function load(append) {
      const turn=++request;
      if(!append){cursor="";list.replaceChildren();}
      more.disabled=true;
      more.hidden=true;
      summary.textContent="正在读取已确认的流水…";
      const shadow=kind.value==="postings";
      const params = new URLSearchParams({view:shadow?"postings":"ledger"});
      if(!shadow)params.set("kind",kind.value);
      if(cursor) params.set("cursor",cursor);
      try {
        const response=await fetch("/api/growth?"+params,{cache:"no-store"});
        if(!response.ok) throw Error();
        const data=await response.json();
        if(turn!==request || !host.isConnected) return;
        const w=data.wallet;
        summary.textContent="账号可用 "+w.points+" 分 · "+w.stars+" 星 · 累计经验 "+w.xp+" XP";
        if(shadow)summary.textContent+=Object.keys(data.difference).length?" · 对账有差异，待核实":" · 与账号余额一致";
        for(const item of data.items){
          const li=document.createElement("li"), amounts=[];
          for(const [key,unit] of [["points","分"],["stars","星"],["xp","经验"]]){
            if(item[key])amounts.push((item[key]>0?"+":"")+item[key]+" "+unit);
          }
          li.textContent=(item.day || "历史记录 · 日期未知")+"　"+item.label+"　"+amounts.join(" / ");
          list.append(li);
        }
        if(!list.children.length)summary.textContent+=" · 当前条件下暂无流水";
        cursor=data.cursor || "";
        more.hidden=!cursor;
        more.textContent="查看更多";
      } catch {
        if(turn!==request || !host.isConnected)return;
        summary.textContent="暂时无法读取账本，请重试。";
        more.textContent="重试";more.hidden=false;
      } finally {if(turn===request)more.disabled=false;}
    }
    kind.onchange=()=>load(false);
    more.onclick=()=>load(Boolean(cursor));
    load(false);
  }
  return {open};
})();
