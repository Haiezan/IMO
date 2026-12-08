"use strict";

const ParentRewardRules = (() => {
  const columns=[["points","积分"],["xp","经验"],["stars","星星"]];
  const path="/api/admin/reward-rules";
  const unlimited="unlimited";

  function button(title,handler,cls) {
    const b=node("button",title,cls);
    b.type="button";
    b.onclick=handler;
    return b;
  }

  function locationFor(base) {
    return "#reward-rules";
  }

  function entry(host,base) {
    const head=node("div",null,"accounts-heading");
    head.append(node("h2","奖励规则"),link("管理奖励规则",locationFor(base)));
    host.append(head,node("p","为全家调整今后学习、打卡等活动获得的积分、经验和星星。","muted"));
  }

  async function show(host,student,base) {
    const endpoint=path;
    const head=node("div",null,"accounts-heading");
    head.append(node("h2","奖励规则"),link("返回工作台","#home"));
    host.classList.add("reward-rule-editor");
    host.append(head,node("p","全家孩子共用这套规则，新账号自动适用。默认经验按积分＋星星×5计算。今后新开始的活动按新设置结算，已有任务的约定、余额和历史奖励保留。"));
    let snapshot=await api(endpoint);
    const selected=new Set();
    const filters=node("div",null,"toolbar");
    const groups=Array.from(new Set(snapshot.items.map(item=>item.group)));
    const group=field(filters,"规则分类","rule-group",[["","全部分类"],...groups.map(g=>[g,g])],"");
    const controls=node("div",null,"rr-actions");
    const selectAll=node("input"),allLabel=node("label","全选当前列表");
    selectAll.type="checkbox";allLabel.prepend(selectAll);
    const picked=node("span",null,"muted");
    picked.setAttribute("aria-live","polite");
    const clear=button("清空选择",()=>{selected.clear();draw();selectAll.focus();});
    const adjust=button("批量调整",()=>edit([...selected]),"primary");
    const reset=button("恢复所选原规则",()=>edit([...selected],true));
    const list=node("ul",null,"rr-list");
    list.setAttribute("aria-label","奖励规则列表");
    const notice=node("p");notice.setAttribute("role","status");
    controls.append(allLabel,picked,clear,adjust,reset);
    host.append(filters,controls,notice,list);
    const visible=()=>snapshot.items.filter(r=>!group.value||r.group===group.value);

    function selection() {
      const shown=visible(),n=shown.filter(r=>selected.has(r.key)).length;
      selectAll.checked=shown.length>0 && n===shown.length;
      selectAll.indeterminate=n>0 && n<shown.length;
      selectAll.disabled=!shown.length;
      picked.textContent="已选 "+selected.size+" 项"+(selected.size>n?"，含其他分类 "+(selected.size-n)+" 项":"");
      clear.disabled=adjust.disabled=reset.disabled=!selected.size;
    }

    function draw() {
      list.replaceChildren();
      for(const item of visible()) {
        const row=node("li"),label=node("label",null,"rr-rule"),check=node("input");
        check.type="checkbox";check.checked=selected.has(item.key);
        check.setAttribute("aria-label","选择"+item.title);
        check.onchange=()=>{if(check.checked)selected.add(item.key);else selected.delete(item.key);selection();};
        const text=node("span");
        text.append(node("strong",item.title),node("small",item.group+" · "+item.description));
        label.append(check,text);
        const values=node("dl",null,"rr-values");
        for(const [key,title] of columns) {
          const cell=node("div"),custom=item.overrides[key]!=null;
          const amount=custom?item.overrides[key]:item.defaults[key];
          cell.append(node("dt",title),node("dd",amount===unlimited?"无上限":amount));
          if(custom)cell.append(node("small","已自定"));
          values.append(cell);
        }
        const one=button("调整",()=>edit([item.key]));
        one.dataset.key=item.key;
        one.setAttribute("aria-label","调整"+item.title);
        row.append(label,values,one);list.append(row);
      }
      selection();
    }

    group.onchange=draw;
    selectAll.onchange=()=>{
      for(const item of visible()) {
        if(selectAll.checked)selected.add(item.key);else selected.delete(item.key);
      }
      draw();
    };

    function edit(keys,restore=false) {
      if(!keys.length)return;
      const items=snapshot.items.filter(r=>keys.includes(r.key));
      const dialog=document.querySelector("#drawer"),form=node("form",null,"rr-form");
      const trigger=document.activeElement;
      function returnFocus() {
        const key=trigger?.dataset.key;
        const button=key?list.querySelector("[data-key="+CSS.escape(key)+"]"):trigger;
        (button?.isConnected&&!button.disabled?button:group).focus();
      }
      const target=items.length===1?items[0].title:items.length+" 项奖励规则";
      form.append(node("p","全家 · "+target));
      if(items.length>1) {
        const details=node("details"),names=node("ul");
        details.append(node("summary","查看所选规则"));
        for(const item of items)names.append(node("li",item.title));
        details.append(names);form.append(details);
      }
      const fields=node("fieldset");
      fields.append(node("legend",restore?"各项将恢复原规则":"选择要调整的奖励"));
      form.append(fields);
      const edits=new Map();
      for(const [key,title] of columns) {
        if(!items.every(item=>!item.units || item.units.includes(key)))continue;
        const section=node("div",null,"rr-field");
        const modes=[["keep","保持现状"],["fixed","设为固定值"]];
        if(key==="points" && items.every(item=>item.unlimitedPoints))modes.push([unlimited,"无上限"]);
        modes.push(["default","恢复原规则"]);
        const mode=field(section,title+"设置","mode-"+key,modes,restore?"default":"keep");
        const v=items.length===1?items[0].overrides[key]:null;
        const amount=field(section,title+"数值","amount-"+key,null,typeof v==="number"?v:"","number");
        amount.step="1";amount.min="0";amount.max=String(snapshot.maximum);amount.required=true;
        if(items.length===1) {
          const item=items[0],original=item.defaults[key];
          const current=v===unlimited?"当前无上限":v!=null?"当前固定值为 "+v:"当前沿用原规则";
          section.append(node("small","原规则为 "+original+"　"+current));
        }
        function update() {
          amount.disabled=mode.value!=="fixed";
          amount.parentElement.hidden=amount.disabled;
          toggleSave();
        }
        mode.onchange=update;
        amount.disabled=true;amount.parentElement.hidden=true;
        edits.set(key,{mode,amount});
        fields.append(section);
      }
      const error=node("p");error.setAttribute("role","alert");
      const save=node("button","保存设置","primary");save.type="submit";
      const reload=button("查看最新规则",async()=>{
        reload.disabled=true;
        try{
          snapshot=await api(endpoint);
          if(!form.isConnected||!host.isConnected)return;
          dialog.close();draw();notice.textContent="已载入最新规则，请重新核对要调整的项目。";returnFocus();
        }catch(e){error.textContent=e.message;}finally{reload.disabled=false;}
      });
      reload.hidden=true;
      let busy=false,stale=false;
      function toggleSave() {
        save.disabled=busy||stale||[...edits.values()].every(x=>x.mode.value==="keep");
      }
      form.append(node("small","固定值范围为 0 至 "+snapshot.maximum+"，填 0 表示此项奖励为零。"),error,reload,save);
      form.onsubmit=async event=>{
        event.preventDefault();
        if(busy||stale||save.disabled||!form.reportValidity())return;
        const changes={};
        for(const [key,{mode,amount}] of edits) {
          if(mode.value==="fixed")changes[key]=amount.valueAsNumber;
          if(mode.value==="default")changes[key]=null;
          if(mode.value===unlimited)changes[key]=unlimited;
        }
        const resetAll=restore || columns.every(([key])=>changes[key]===null);
        busy=true;fields.disabled=true;toggleSave();error.textContent="";
        try{
          const updated=await api(path,{scope:'household',version:snapshot.version,keys,...(resetAll?{reset:true}:{changes})});
          if(!host.isConnected)return;
          snapshot=updated;draw();
          notice.textContent=resetAll?"已为 "+keys.length+" 项恢复原规则。":"已保存 "+keys.length+" 项规则的调整。";
          if(form.isConnected&&dialog.open){dialog.close();returnFocus();}
        }catch(e){
          stale=e.status===409;error.textContent=e.message;
          reload.hidden=!stale;
        }finally{busy=false;fields.disabled=stale;toggleSave();}
      };
      toggleSave();
      showDrawer(restore?"恢复奖励原规则":items.length===1?"调整奖励规则":"批量调整奖励规则",form);
      edits.get("points").mode.focus();
    }

    draw();
  }

  return {entry,show,locationFor};
})();
