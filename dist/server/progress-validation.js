// Keep row keys and original-question judging in step with LAN progress_validation.py.
const rowName = /^(?:grade|avatar|resume|target:[1-8]|exchange:[1-8]:[1-9]\d*|plan:[1-8]-\d{4}-\d{2}-\d{2}|attempt:.+|math-session:[1-8]:[\p{L}\p{N}_-]+|math-(?:favorite|reason):[\w-]+)$/u;
const bankCache = new WeakMap();
const integer = (n,lo,hi) => Number.isSafeInteger(n) && n>=lo && n<=hi;
const text = (s,max) => typeof s==="string" && s.length>0 && s.length<=max;
const object = value => value!==null && typeof value==="object" && !Array.isArray(value);

function requireValue(ok) {
  if (!ok) throw new TypeError("练习记录格式有误，请核对日期和作答。");
}
export function validDay(day) {
  if (typeof day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) return false;
  const instant=Date.parse(day+"T00:00:00Z");
  return Number.isFinite(instant) && new Date(instant).toISOString().slice(0,10)===day &&
         day<=new Date(Date.now()+86400000).toISOString().slice(0,10);
}
function normalized(value) {
  return String(value).normalize("NFKC").replace(/\s/g,"").replace(/[−–]/g,"-").replace(/⁄/g,"/").toUpperCase();
}
function fraction(s) {
  const parts=/^([+-]?)(\d+)(?:\.(\d+))?(?:\/(\d+)|(%))?$/.exec(s);
  if (!parts) return null;
  const decimals=parts[3]||"", divisor=BigInt(parts[4]||(parts[5]?"100":"1"));
  if (!divisor) return null;
  return [BigInt(parts[2]+decimals)*(parts[1]==="-"?-1n:1n),10n**BigInt(decimals.length)*divisor];
}
function matches(input,answer) {
  const x=normalized(input),y=normalized(answer);
  if (x===y) return true;
  if (y.includes("或")) {
    const choices=y.split("或");
    return choices.includes(x) || x.split(/[或、,]/).sort().join("|")===choices.sort().join("|");
  }
  const a=fraction(x),b=fraction(y);
  return !!(a && b && a[0]*b[1]===a[1]*b[0]);
}
export async function questionBank(assets,url) {
  if (bankCache.has(assets)) return bankCache.get(assets);
  const response=await assets.fetch(new Request(new URL("/bank.js",url)));
  if (!response.ok) throw Error("无法读取题库。");
  const source=(await response.text()).trim();
  const records=JSON.parse(source.replace(/^window\.BANK=/,"").replace(/;$/,""));
  const bank=new Map(records.map(q=>[q.id,{grade:q.grade,answer:q.answer,difficulty:q.difficulty}]));
  bankCache.set(assets,bank);
  return bank;
}
export function subject(qid,grade,bank) {
  if (!text(qid,120)) return null;
  const item=bank.get(qid);
  if (item) return item.grade===grade && item.answer!=null?"original":null;
  const math=/^basic-(\d{4}-\d{2}-\d{2})-([1-8])-([1-9]|1\d|20)$/.exec(qid);
  if (math && +math[2]===grade && validDay(math[1])) return "math";
  const expanded=/^basic-math-([1-8])-more([1-9][0-9]{0,3})$/.exec(qid);
  if (expanded && +expanded[1]===grade && +expanded[2]<=1800) return "math";
  const course=/^basic-(en|zh|life)-([1-8])-([a-z]{1,12}[0-9]{1,4})$/.exec(qid);
  return course && +course[2]===grade ? course[1] : null;
}
function attempt(name,value,bank) {
  requireValue(object(value));
  const {grade,day,key,id,input,basicSlot,basicSubject,tryNo=1}=value;
  const scope=subject(id,grade,bank);
  requireValue(integer(grade,1,8) && validDay(day) && text(key,150) && /^[\p{L}\p{N}_-]+$/u.test(key) &&
               scope && typeof value.ok==="boolean" && text(input,512) && integer(tryNo,1,3));
  if (basicSlot!=null) {
    requireValue(scope!=="original" && integer(basicSlot,1,20) && (basicSubject===scope || (basicSubject==null && scope==="math")));
    const prefix=basicSubject?basicSubject+":":"";
    requireValue(name==="attempt:basic-slot:"+prefix+day+":"+basicSlot+":try"+tryNo);
  } else {
    requireValue(scope==="original" || key==="review-"+grade+"-"+day);
    requireValue(name==="attempt:"+key+":"+id+(tryNo>1?":try"+tryNo:""));
  }
  for (const [field,limit] of [["gain",10],["stars",5],["durationMs",Number.MAX_SAFE_INTEGER]]) {
    if (field in value) requireValue(integer(value[field],0,limit));
  }
  for (const key of ["inkAdvice","inkOrder","inkShape","recognized","actualMode"]) {
    if (key in value) requireValue(typeof value[key]==="string" && value[key].length<=2048);
  }
  for (const key of ["ink","firstDraft"]) {
    if (!(key in value)) continue;
    const strokes=value[key];
    requireValue(Array.isArray(strokes) && integer(strokes.length,1,24) && strokes.every(line=>
      Array.isArray(line) && integer(line.length,1,120) && line.every(p=>Array.isArray(p) && p.length===2 &&
        p.every(n=>integer(n,0,100)))));
  }
  if (scope!=="original") return value;
  const ok=matches(input,bank.get(id).answer);
  return {...value,ok,...(ok?{}:{gain:0,stars:0})};
}
function validateMathSession(name, value, bank) {
  requireValue(object(value) && integer(value.grade,1,8) && ["daily","topics","library","mistakes"].includes(value.page));
  const s = value.session;
  requireValue(object(s) && text(s.title,100) && text(s.key,150) && name === "math-session:"+value.grade+":"+s.key);
  requireValue(Array.isArray(s.ids) && s.ids.length && s.ids.length <= bank.size &&
               s.ids.every(id => subject(id,value.grade,bank) === "original"));
  const selected = new Set(s.ids);
  requireValue(selected.size === s.ids.length && (!("index" in s) || integer(s.index,-1,s.ids.length)));
  if (s.mode != null) {
    requireValue(["paper","challenge"].includes(s.mode) && value.page === "library" && s.key.startsWith(s.mode+"-"));
  } else requireValue(!/^(paper|challenge)-/.test(s.key));
  if (s.mode === "challenge") {
    requireValue(integer(s.limitMs,1,86400000) && integer(s.deadline,1,Number.MAX_SAFE_INTEGER));
  }
  const {drafts={}, times={}, submitted=false} = s;
  requireValue(object(drafts) && object(times) && typeof submitted === "boolean");
  requireValue(Object.entries(drafts).every(([id,v]) => selected.has(id) && typeof v === "string" && v.length <= 150));
  requireValue(Object.entries(times).every(([id,n]) => selected.has(id) && integer(n,0,Number.MAX_SAFE_INTEGER)));
  if (submitted) requireValue(s.mode && validDay(s.day) && text(s.at,24) && Number.isFinite(Date.parse(s.at)));
}
export function examAttempts(value, bank, stamp) {
  const {grade,session:s} = value;
  return s.ids.flatMap((id,i) => {
    const input = s.drafts?.[id];
    if (!input?.trim()) return [];
    const entry = {grade,day:s.day,at:s.at,id,key:s.key,tryNo:1,input,
      durationMs:s.times?.[id] || 0,ok:matches(input,bank.get(id).answer)};
    return [{name:"attempt:"+s.key+":"+id,stamp:stamp+":"+String(i).padStart(4,"0"),value:entry}];
  });
}
export function validateRow(row,bank) {
  requireValue(object(row) && text(row.name,320) && rowName.test(row.name) &&
    typeof row.stamp==="string" && row.stamp.length<=100 && row.value!=null &&
    JSON.stringify(row.value).length<=(row.name.startsWith("math-session:") ? 200000 : 50000));
  const {name,value}=row;
  if (name.startsWith("attempt:")) {
    requireValue(!/^attempt:(paper|challenge)-/.test(name));
    return attempt(name,value,bank);
  }
  if (name==="grade") requireValue(integer(value,1,8));
  else if (name==="avatar") requireValue(text(value,120) && /^[a-zA-Z0-9_-]+$/.test(value));
  else if (name.startsWith("exchange:")) requireValue(integer(value,1,2147483647) && String(value)===name.split(":")[2]);
  else if (name.startsWith("target:")) {
    const grade=Number(name.slice(-1));
    let total=0;
    for (const q of bank.values()) if (q.grade===grade && q.answer!=null) total++;
    requireValue(integer(value,1,total));
  } else if (name.startsWith("plan:")) {
    const grade=Number(name[5]);
    requireValue(validDay(name.slice(7)) && Array.isArray(value) && value.length<=bank.size &&
      value.every(id=>subject(id,grade,bank)==="original"));
  } else if (name.startsWith("math-favorite:")) {
    requireValue(bank.has(name.split(":")[1]) && typeof value === "boolean");
  } else if (name.startsWith("math-reason:")) {
    requireValue(bank.get(name.split(":")[1])?.answer != null &&
      ["", "概念理解错误", "计算错误", "审题错误", "解题方法错误", "粗心失误", "不会解答"].includes(value));
  } else if (name.startsWith("math-session:")) {
    validateMathSession(name,value,bank);
  } else if (name==="resume") {
    requireValue(object(value) && integer(value.grade,1,8) && ["daily","topics","library","mistakes","basic","all-mistakes"].includes(value.page));
    const s=value.session;
    requireValue(object(s) && text(s.key,150) && text(s.title,100) && Array.isArray(s.ids) && s.ids.length<=10000 &&
                 s.ids.every(id=>subject(id,value.grade,bank)));
  } else requireValue(false);
  return value;
}
