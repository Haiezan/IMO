function tokenValue(r,key){
  if(!r.calls)return "0";
  const known=r[key+"Known"];if(!known)return "未上报";
  return fmt.format(r[key])+(known<r.calls?"（"+known+"/"+r.calls+" 次上报）":"");
}
async function callDrawer(id){
  const r=await query("call",{id});if(!r.id)throw Error("找不到调用记录");
  const box=node("div"),dl=node("dl");
  const counts=k=>r[k]==null?"未上报":fmt.format(r[k]);
  for(const [key,val] of [["调用编号",r.id],["账号",r.name],["完成时间",localTime(r.finished)],["提供方",r.provider],["模型",r.model],
    ["服务机器",r.machine||"未记录"],["用途",r.feature],["结果",statusNames[r.status]],["耗时",(r.elapsed_ms/1000).toFixed(1)+" 秒"],["输入 Token",counts("input")],
    ["输出 Token",counts("output")],["缓存命中 Token",counts("cached")],["关联题目",r.question||"未记录"]])dl.append(node("dt",key),node("dd",val));
  box.append(dl);
  if(r.question)box.append(action("查看题目与讲解",()=>showLesson(r.owner,r.question)));
  for(const row of r.related)if(row.id!==r.id)box.append(action("同次讲解 · 调用 "+row.id,()=>callDrawer(row.id)));
  showDrawer("模型调用详情",box);
}
function detailRows(rs){return rs.map(r=>[action(localTime(r.finished),()=>callDrawer(r.id)),r.name,r.feature,r.model,r.machine||"—",statusNames[r.status],
  (r.elapsed_ms/1000).toFixed(1)+" 秒",...[r.input,r.output,r.cached].map(v=>v==null?"未上报":fmt.format(v))]);}
const callHeaders=["完成时间（北京时间）","账号","用途","模型","服务机器","结果","耗时","输入 Token","输出 Token","缓存命中 Token"];
async function usageView(view,p,locked=false){
  const section=locked?"account":"usage", key=locked?"usageTab":"tab", tab=p[key]||"accounts";
  const owner=locked?p.id:p.owner||"", filters={days:p.days||"7",owner,provider:p.provider||"",model:p.model||"",feature:p.feature||"",
    status:p.status||"",start:p.start||"",end:p.end||"",page:p.page||1};
  if(!locked)view.append(node("h1","模型用量"));
  const options=await query("options");
  const modelOptions=[["","全部模型"],...options.models.map(m=>[m.model,m.provider+" / "+m.model])];
  const fields=[["统计时段","days",[["1","今天"],["7","近 7 天"],["30","近 30 天"],["0","全部记录"],["custom","自定义日期"]],filters.days],
    ["开始日期","start",null,p.start,"date"],["结束日期","end",null,p.end,"date"]];
  if(!locked)fields.push(["账号","owner",[["","全部账号"],...options.users.map(u=>[u.id,u.name])],owner]);
  fields.push(["模型","model",modelOptions,filters.model],["用途","feature",[["","全部用途"],...options.features.map(v=>[v,v])],filters.feature],
    ["结果","status",[["","全部结果"],...Object.entries(statusNames)],filters.status]);
  const form=filterForm(section,{...p,provider:""},fields);
  function dateFields(){for(const k of ["start","end"]){const input=form.elements[k];input.parentNode.hidden=form.elements.days.value!=="custom";input.required=!input.parentNode.hidden;}}
  form.elements.days.onchange=dateFields;dateFields();
  const box=panel();box.append(form);view.append(box);
  const report=await query("usage",filters),r=report.total;
  const route=(t,extra={})=>routeUrl(section,{...p,[key]:t,page:1,...extra});
  const ownerName=options.users.find(u=>u.id===owner)?.name||"全部账号";
  box.append(node("p",ownerName+" · "+(report.dates[0]||"记录起始")+" 至 "+report.dates[1]+"（北京时间）","muted"),
    action("刷新用量",renderRoute),document.createTextNode("　"));
  const csv=link("导出筛选明细 CSV","/api/admin/console/export?"+new URLSearchParams(filters));csv.download="模型调用明细.csv";box.append(csv);
  view.append(metrics([["调用次数",fmt.format(r.calls),route("calls")],["输入 Token",tokenValue(r,"input")],
    ["输出 Token",tokenValue(r,"output")],["缓存命中 Token",tokenValue(r,"cached")]]));
  const sectionBox=panel();view.append(sectionBox);
  sectionBox.append(tabs([["accounts","按账号",route("accounts")],["models","按模型",route("models")],["calls","调用明细",route("calls")]],tab));
  if(tab==="calls"){sectionBox.append(table(callHeaders,detailRows(report.items)),pager(section,p,r.calls));}
  else{
    const cells=(row,url)=>[link(fmt.format(row.calls),url),row.failed,row.truncated,...["input","output","cached"].map(k=>tokenValue(row,k))];
    const headers=[tab==="models"?"提供方 / 模型":"账号","调用次数","失败","截断","输入 Token","输出 Token","缓存命中 Token"];
    const total=[ownerName+"汇总",...cells(r,route("calls"))];
    const entries=tab==="models"?report.models.map(m=>[m.provider+" / "+m.model,...cells(m,route("calls",{model:m.model,provider:m.provider}))]):
      report.accounts.map(a=>[a.name,...cells(a,route("calls",{owner:a.id}))]);
    sectionBox.append(table(headers,[total,...entries]));
  }
  sectionBox.append(node("p","缓存命中计入输入 Token。"+(r.cacheBase?"已上报调用的缓存命中率 "+(100*r.cacheHits/r.cacheBase).toFixed(1)+"%。":"")+"缺失字段按上报次数标注。","muted"));
  if(report.trend.length){
    const trend=panel("每日调用"),bars=node("div",null,"trend");
    const max=Math.max(...report.trend.map(d=>d.calls));
    for(const d of report.trend){const bar=node("span");bar.style.height=(100*d.calls/max)+"%";bar.title=d.day+" · "+d.calls+" 次";bars.append(bar);}
    trend.append(bars,node("small",report.trend[0].day+" 至 "+report.trend.at(-1).day+" · 仅显示有调用的日期"));view.append(trend);
  }
}

