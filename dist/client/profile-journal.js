"use strict";
const profileJournal=(()=>{
  function el(tag,text,cls){
    const n=document.createElement(tag);
    if(text!==undefined)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  }
  function button(label,fn){
    const b=el("button",label,"outline"); b.type="button";b.onclick=fn;return b;
  }
  function settings(p,request,api){
    const box=$("inside"),dialog=$("dialog"),form=el("form",undefined,"profile-form");
    const prefs=p.style.personalization;
    function select(label,name,options){
      const wrap=el("label",label),input=el("select");input.name=name;
      for(const [id,title] of options)input.add(new Option(title,id));
      input.value=String(prefs[name]);wrap.append(input);form.append(wrap);
    }
    form.append(el("h2","个人设置"),el("p","学习偏好随账号保存。"));
    select("首页首选练习","subject",[["math","每日奥数"],["english","教材英语"]]);
    select("奥数专项默认题量","quantity",[[3,"3 题"],[5,"5 题"],[10,"10 题"]]);
    select("英语首页推荐","review",[["standard","按学习计划"],["due","优先到期复习"]]);
    select("英语课文默认语速","rate",[["0.72","慢"],["0.94","标准"],["1.1","快"]]);
    const label=el("label","站内学习提醒（可选，按设备时间）"),time=el("input");
    time.type="time";time.name="reminder";time.value=prefs.reminder;label.append(time);form.append(label);
    form.append(button("清除提醒时间",()=>{time.value="";}));
    const save=el("button","保存偏好","primary"),status=el("p");status.setAttribute("role","status");
    form.append(save,status);
    const device=el("section",undefined,"profile-device");
    device.append(el("h3","本设备设置"),button("网站外观与界面动画",()=>{dialog.close();$("atlas-theme")?.focus();}));
    const tools=el("div");tools.innerHTML=duelAudio.controls();device.append(tools);
    tools.onclick=e=>{const b=e.target.closest("[data-audio]");if(b)duelAudio.toggle(b);};
    let version=p.version;
    form.onsubmit=async e=>{
      e.preventDefault();if(save.disabled)return;
      const preferences=Object.fromEntries(new FormData(form));preferences.quantity=Number(preferences.quantity);
      save.disabled=true;
      try{
        const result=await request({...p,version},"preferences",{preferences});
        api.changed(result);
        if(form.isConnected&&dialog.open){dialog.close();$("profile-notice").textContent="学习偏好已保存";}
      }catch(error){
        status.textContent=error.message;
        if(error.status===409){
          const r=await fetch("/api/profile",{cache:"no-store"}).catch(()=>null);
          if(r?.ok){const latest=await r.json();if(latest.owner===p.owner){version=latest.version;status.textContent="其他页面已更新。已保留本次选择，如需覆盖学习偏好请再次保存。";}}
        }
      }finally{save.disabled=false;}
    };
    box.replaceChildren(form,device);if(!dialog.open)dialog.showModal();
  }
  function history(p,request){
    const box=$("inside"),dialog=$("dialog"),title=el("h2","我的成长历程");
    const chart=el("section",undefined,"journal-trend"),list=el("ol",undefined,"journal-list");
    const status=el("p");status.setAttribute("role","status");
    let cursor=null,loading=false;
    const shown=new Set(),more=button("加载更多",load);
    box.replaceChildren(title,chart,list,status,more);
    if(!dialog.open)dialog.showModal();
    async function load(){
      if(loading)return;
      loading=true;more.disabled=true;status.textContent="正在读取成长记录…";
      try{
        const result=await request(p,"timeline",{cursor});
        if(!title.isConnected||!dialog.open)return;
        if(!cursor){
          chart.replaceChildren(el("h3","近四周学习天数"));
          const bars=el("div",undefined,"journal-bars");
          for(const w of result.weeks){
            const column=el("div"),bar=el("progress");bar.max=7;bar.value=w.days;bar.setAttribute("aria-label",w.start+" 起学习天数");
            column.append(el("small",w.start.slice(5)+" 起"),bar,el("strong",w.days+" 天"));bars.append(column);
          }
          chart.append(bars);
        }
        for(const row of result.events){
          if(shown.has(row.key))continue;
          shown.add(row.key);
          const item=el("li"),day=el("time",row.day);day.dateTime=row.day;
          item.append(day,el("strong",row.title),el("small",row.source));list.append(item);
        }
        cursor=result.next;more.hidden=!cursor;more.textContent="加载更多";
        status.textContent=shown.size?"":"完成一次学习后，这里会留下第一条足迹。";
        if(!shown.size)status.append(button("去练习",()=>{dialog.close();go(p.style.personalization.subject==="english"?"english":"math");}));
      }catch(error){status.textContent=error.message;more.hidden=false;more.textContent="重试";}
      finally{more.disabled=false;loading=false;}
    }
    load();
  }
  function reminder(){
    const host=document.querySelector("[data-study-reminder]");
    if(!host||!owner)return;
    const value=studentProfile.preferences?.reminder,now=new Date();
    const clock=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
    const key="atlas-reminder:"+owner,day=dayKey();
    host.hidden=!value||clock<value||localStorage.getItem(key)===day;
    if(!host.hidden&&!host.childElementCount){
      host.append(el("span","到你设置的学习时间了。"),button("今天知道了",()=>{localStorage.setItem(key,dayKey());host.hidden=true;}));
    }
  }
  setInterval(()=>{if(!document.hidden)reminder();},60000);
  return {settings,history,reminder};
})();
