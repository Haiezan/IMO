"use strict";
globalThis.DailyCoach=(()=>{
  function element(tag,text,className) {
    const el=document.createElement(tag);
    if(className)el.className=className;
    if(text)el.textContent=text;
    return el;
  }
  function controls(host, label, id) {
    const button=element("button",label,"outline"), result=element("div");
    button.type="button";result.setAttribute("role","status");
    host.replaceChildren(button,result);
    button.onclick=async()=>{
      const student=owner;
      button.disabled=true;
      result.textContent="正在整理建议…";
      try {
        const r=await fetch("/api/coach",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({owner:student,action:id?"drill":"daily",id})});
        const data=await r.json();
        if(!r.ok)throw Error(data.error||"请检查登录状态后重试。");
        if(!host.isConnected||owner!==student)return;
        result.replaceChildren(element("p",data.source==="ollama"?"家庭 AI 建议":"本次使用规则建议","meta"),
          element("p",data.advice));
        if(!id)return;
        const form=element("form",null,"cardtop");
        const answer=element("input"),check=element("button","核对答案","primary"),feedback=element("p");
        answer.inputMode="numeric";answer.maxLength=12;answer.required=true;
        answer.placeholder="输入答案";answer.setAttribute("aria-label","同类题答案");
        answer.style.width="9em";answer.style.maxWidth="100%";
        form.append(answer,check);
        form.onsubmit=e=>{
          e.preventDefault();
          feedback.textContent=matches(answer.value,data.answer)?"答对了，回到原题再试试。":"再检查一次条件和计算。";
        };
        const reveal=element("details");
        reveal.append(element("summary","查看参考答案"),element("p",data.answer));
        result.append(element("p","可能的错因 · "+data.reason+"。请自行核对后选择上方的错因。","meta"),
          element("strong","同知识点加练 · 不计分"),element("p",data.prompt),form,feedback,reveal);
        button.textContent="换一道同类题";
      }catch(e){result.textContent=e.message||"暂时无法读取建议，请重试。";}
      finally{button.disabled=false;}
    };
    return button;
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-coach-drill] > button");
    if(!b||b.dataset.bound)return;
    const host=b.parentElement;
    const start=controls(host,b.textContent,host.dataset.coachDrill);
    start.dataset.bound="1";start.click();
  });
  function mount(host){
    if(!host)return;
    const details=element("details",null,"atlas-panel");
    details.style.marginTop="var(--gap)";
    const summary=element("summary","学习教练 · 今日建议");
    summary.style.cursor="pointer";
    const box=element("div");
    details.append(summary,element("p","根据近七天的练习和今天的进度，给出下一步建议。","meta"),box);
    controls(box,"生成今日建议");host.replaceChildren(details);
  }
  return {mount};
})();
