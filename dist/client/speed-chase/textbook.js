import {select,esc,button,icon} from "./ui.js";
import {normalizeText} from "./curriculum.js";

export function textbook(data){
  if(!data.books.length)return "<p>还没有可用教材。请家长在英语练习后台审核并发布教材。</p>"+button("practice","先用自定义单词练习");
  const grades=Object.fromEntries([...new Set(data.books.map(b=>b.grade))].map(g=>[g,g+" 年级"]));
  const grade=data.books.find(b=>b.id===data.book)?.grade;
  return `<div class="sc-fields">${select("grade","年级",grades,grade)}
    ${select("book","教材",Object.fromEntries(data.books.filter(b=>!grade||b.grade===grade).map(b=>[b.id,b.title+" · "+b.volume])),data.book)}
    ${select("filter","复习范围",{all:"全部 · 到期优先",due:"待复习",wrong:"易错",learned:"已学"},"all")}
    ${select("kind","内容",{all:"全部词句",word:"单词",phrase:"短语",sentence:"句子"},"all")}
    ${select("cue","练习方式",{copy:"看英文照打",zh:"看中文拼写",picture:"看图拼写",listen:"听音拼写"},"copy")}
    ${select("duration","练习时长",{0:"不限时",60:"1 分钟",120:"2 分钟",300:"5 分钟"},0)}
    </div>
    <div class="sc-row"><b>单元 · 可多选</b>${button("units","全选 / 清空")}</div>
    <div class="sc-units">${data.units.map(u=>`<label class="sc-check"><input type="checkbox" name="unit" value="${esc(u.id)}" ${!data.selected?.length||data.selected.includes(u.id)?"checked":""}>${esc(u.title)}</label>`).join("")}</div>
    <p class="sc-count"></p>
    <p>照打只记录打字表现。盲拼按每个位置首次输入的答案评分，使用提示也会记录。成长奖励沿用英语练习规则。</p>
    ${button("textbook",icon("play")+"开始复习","sc-primary")}`;
}
export function selection(panel,data){
  const {filter,kind,cue,duration}=Object.fromEntries(new FormData(panel));
  const units=new Set([...panel.querySelectorAll("[name=unit]:checked")].map(x=>x.value));
  const target=cue==="listen"?"dictation":cue==="copy"?"card":"spell";
  const disabled=data.disabled.includes(target) || cue==="picture"&&data.disabled.includes("picture");
  const prompts=data.items.filter(x=>units.has(x.unit) && (filter==="all"||x[filter]) && (kind==="all"||x.kind===kind)
    && (cue==="copy"||x.available.includes(target)) && (cue!=="picture"||x.symbol||x.image) && (cue!=="zh"||x.zh)
    && /^[ -~]{1,1000}$/.test(normalizeText(x.en))).map(x=>({
      id:x.id,text:normalizeText(x.en),meaning:x.zh,image:x.image||x.symbol,kind:x.kind,due:x.due,audio:x.audio
    }));
  panel.querySelector(".sc-count").textContent=disabled?"家长已关闭此练习方式。":prompts.length?
    `可练习 ${prompts.length} 条，其中 ${prompts.filter(x=>x.due).length} 条到期。`:"没有符合条件的词句，请换个单元或练习方式。";
  panel.querySelector("[data-sc=textbook]").disabled=disabled||!prompts.length;
  return {mode:"practice",stage:4,challenge:"review",book:data.book,prompts,cue,duration:+duration,obstacles:false,items:false};
}
