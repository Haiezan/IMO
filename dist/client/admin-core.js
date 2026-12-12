"use strict";
const byId=new Map(window.BANK.map(q=>[q.id,q]));
const fmt=new Intl.NumberFormat("zh-CN");
const localTime=n=>new Date(n*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false});
const statusNames={ok:"成功",failed:"失败",truncated:"截断"};
const roleNames={student:"练习账号",test:"测试账号",admin:"管理员"};
function node(tag,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function link(label,url){const a=node("a",label);a.href=url;return a;}
function routeUrl(section,params={}){
  const p=new URLSearchParams();
  for(const [k,v] of Object.entries(params))if(v!=="" && v!=null)p.set(k,v);
  return "#"+section+(p.size?"?"+p:"");
}
function action(label,handler){
  const b=node("button",label);b.type="button";
  b.onclick=async()=>{b.disabled=true;try{await handler();}catch(e){errorAt(b.parentNode,e);}finally{b.disabled=false;}};
  return b;
}
function errorAt(host,e){if(host){const p=node("p",e.message);p.setAttribute("role","alert");host.append(p);}}
async function api(path,body){
  const r=await fetch(path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(r.status===401||(r.status===403&&!path.startsWith("/api/admin/magic/"))){location.replace("/admin");throw Error("管理员登录已过期");}
  if(path==="/api/admin/english"&&body?.action==="overview"&&r.status===404)
    throw Error("当前学习主机还没有加载英语练习。请管理员核对程序版本，备份数据库并升级、重启服务后再试。");
  if(!r.ok){
    const error=Error((await r.json().catch(()=>({}))).error||"读取失败，请刷新重试。");
    error.status=r.status;throw error;
  }
  return r.json();
}
const query=(name,p={})=>api("/api/admin/console/"+name+"?"+new URLSearchParams(p));
function panel(title){const box=node("section",null,"panel");if(title)box.append(node("h2",title));return box;}
function table(head,rows){
  if(!rows.length)return node("p","当前条件下暂无记录","muted");
  const wrap=node("div",null,"scroll"),t=node("table"),h=t.createTHead().insertRow();
  head.forEach(v=>{const th=node("th",v);th.scope="col";h.append(th);});
  const body=t.createTBody();
  rows.forEach(cells=>{const tr=body.insertRow();cells.forEach(v=>tr.insertCell().append(v instanceof Node?v:String(v??"—")));});
  wrap.append(t);return wrap;
}
function metrics(items){const list=node("div",null,"metrics");
  for(const [title,value,url] of items){const c=url?link("",url):node("div");c.className="metric";c.append(node("span",title),node("strong",value));list.append(c);}return list;}
function tabs(items,selected){const bar=node("div",null,"tabs");for(const [key,label,url] of items){const a=link(label,url);if(key===selected)a.setAttribute("aria-current","page");bar.append(a);}return bar;}
function parentStudentLabel(account){return account.studentName ? account.studentName+" · "+account.name : account.name;}
function field(form,title,name,options,value,type="text"){
  const label=node("label",title),input=node(options?"select":"input");
  input.name=name;if(options){for(const [v,t] of options)input.add(new Option(t,v));}else input.type=type;
  input.value=value??"";label.append(input);form.append(label);return input;
}
function filterForm(section,p,fields){
  const form=node("form",null,"toolbar");
  for(const args of fields)field(form,...args);
  const submit=node("button","应用筛选","primary");form.append(submit);
  form.onsubmit=e=>{e.preventDefault();location.hash=routeUrl(section,{...p,...Object.fromEntries(new FormData(form)),page:1,call:""});};
  return form;
}
function pager(section,p,total,size=25){
  const bar=node("div",null,"pager"),page=Number(p.page)||1,last=Math.max(1,Math.ceil(total/size));
  if(page>1)bar.append(link("上一页",routeUrl(section,{...p,page:page-1})));
  bar.append(node("span","第 "+page+" / "+last+" 页 · 共 "+total+" 条"));
  if(page<last)bar.append(link("下一页",routeUrl(section,{...p,page:page+1})));return bar;
}
function showDrawer(title,content){
  const d=document.querySelector("#drawer"),box=document.querySelector("#drawerBody");
  box.replaceChildren(node("h2",title),content);if(!d.open)d.showModal();
}
async function showLesson(owner,question){
  const versions=await query("lesson",{owner,question}),box=node("div");
  box.append(node("p",question));
  const q=questionById(question);
  if(q?.text)box.append(node("p",q.text));
  for(const src of q?.images||[]){const img=node("img");img.src="/"+src;img.alt="原题";img.style.maxWidth="100%";box.append(img);}
  for(const card of versions){box.append(node("h3",card.model),node("pre",card.text));for(const turn of card.turns)box.append(node("p",turn.question),node("pre",turn.answer));}
  if(!versions.length)box.append(node("p","暂无已保存讲解"));
  showDrawer("题目讲解",box);
}
const gradeChoices=[["","全部年级"],...Array.from({length:8},(_,i)=>[i+1,i+1+" 年级"])];
const scrollPositions=new Map();
let previousRoute="";
async function renderRoute(){
  if(previousRoute)scrollPositions.set(previousRoute,window.scrollY);
  const current=location.hash||"#home";previousRoute=current;
  const [section,search=""]=current.slice(1).split("?"),p=Object.fromEntries(new URLSearchParams(search));
  const main=document.querySelector("main"),view=node("div");
  main.replaceChildren(view);document.querySelector("#drawer").close();
  for(const a of document.querySelectorAll("nav a")){if(a.hash==="#"+(section==="account"?"accounts":section))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");}
  const page={home:homeView,accounts:accountsView,account:accountView,family:familyView,shop:familyShopView,chinese:chineseAdminView,english:englishView,usage:usageView,magic:window.MagicAdmin?.show,"reward-rules":view=>ParentRewardRules.show(view),settings:settingsView}[section]||homeView;
  try{await page(view,p);}catch(e){errorAt(view,e);view.append(action("重试",renderRoute));}
  if(view.isConnected){document.title=(view.querySelector("h1")?.textContent||"管理后台")+" · 数学习径";window.scrollTo(0,scrollPositions.get(current)||0);}
}

