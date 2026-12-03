const celebrationIcons = {login:"🔥",answer:"★",title:"♛",milestone:"✦",draw:"🎁",duel:"🏆"};
const celebrationQueue = [];
let celebrationActive = false;

function celebrate(kind, title, detail, host=document.body) {
  celebrationQueue.push({kind,title,detail,host});
  if (!celebrationActive) playCelebration();
}

function playCelebration() {
  const item = celebrationQueue.shift();
  if (!item) { celebrationActive=false; return; }
  celebrationActive=true;
  const banner=document.createElement("div");
  banner.className="reward-burst burst-"+item.kind;
  banner.setAttribute("role","status");
  const emblem=document.createElement("span");
  emblem.className="burst-emblem";
  emblem.setAttribute("aria-hidden","true");
  emblem.textContent=celebrationIcons[item.kind];
  const text=document.createElement("div"), heading=document.createElement("strong"), detail=document.createElement("small");
  heading.textContent=item.title;
  detail.textContent=item.detail;
  text.append(heading,detail);
  banner.append(emblem,text);
  for(let i=0;i<14;i++){
    const spark=document.createElement("i");
    spark.setAttribute("aria-hidden","true");
    spark.style.setProperty("--angle",(i*360/14)+"deg");
    spark.style.setProperty("--reach",(46+(i%3)*16)+"px");
    emblem.append(spark);
  }
  const modal=document.querySelector("dialog[open]");
  (modal || (item.host.tagName==="DIALOG" ? document.body : item.host)).append(banner);
  setTimeout(()=>{banner.remove();playCelebration();},item.kind==="answer"?1450:2450);
}

let lastCheckin="", checkingDay=false;
async function dailyCelebration() {
  const today=dayKey();
  if(checkingDay || lastCheckin===today) return;
  checkingDay=true;
  try {
    let result;
    if(lan){
      const response=await fetch("/api/checkin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({owner})});
      if(!response.ok)return;
      result=await response.json();
    }else{
      const key=cacheKey+":login-streak";
      const record=()=>{
        const previous=JSON.parse(localStorage.getItem(key)||"null");
        if(previous?.day===today)return {fresh:false};
        const yesterday=new Date();
        yesterday.setDate(yesterday.getDate()-1);
        const streak=previous?.day===dayKey(yesterday)?previous.streak+1:1;
        localStorage.setItem(key,JSON.stringify({day:today,streak}));
        return {fresh:true,streak};
      };
      result=navigator.locks ? await navigator.locks.request(key,record) : record();
    }
    lastCheckin=today;
    if(result.fresh && result.reward && Object.values(result.reward).some(n=>n>0)){
      const {points,xp,stars}=result.reward;
      celebrate("login","今日签到",points+" 积分 · "+xp+" XP · "+stars+" 颗星");
      await synchronize();
    }else if(result.fresh && result.streak>1)celebrate("login","欢迎回来","今天也可以按自己的节奏练习");
  }catch{
    // A later sync retries check-in without blocking practice.
  }finally{checkingDay=false;}
}
