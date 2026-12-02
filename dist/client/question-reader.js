"use strict";

const questionReader = (() => {
  const zh="zh-CN", en="en-US";
  const mathWords={"+":"加","−":"减","-":"减","×":"乘以","÷":"除以",">":"大于","<":"小于","=":"等于","□":"空格"};
  // Use Mandarin homophones for pinyin options: an English voice would spell them.
  const syllables={shān:"山",sān:"三",shuǐ:"水",suǐ:"髓",mù:"木",mǔ:"母",huǒ:"火",huò:"或",rì:"日",lì:"力",tián:"田",tiān:"天",niǎo:"鸟",liǎo:"了结的了",má:"麻",chuán:"船",cuán:"攒动的攒",qiáo:"桥",jiāo:"交",chūn:"春",cūn:"村",chuāng:"窗",cuāng:"声母是刺的声母，韵母是汪的韵母，第一声",xuě:"雪",xiě:"写",zhú:"竹",zú:"足",dēng:"灯",dēn:"声母是灯的声母，韵母是恩，第一声"};
  let currentQuestion="", fillHintRead=false;
  function leave(){stop();currentQuestion="";fillHintRead=false;}
  const supported = narration.supported;
  function stop(){narration.stop("question");}
  function eligible(q){return q.subject==="en" || q.grade<=2;}
  function parts(text,defaultLang){
    if(!/[\u3400-\u9fff]/.test(text)){
      return /[\p{L}\p{N}]/u.test(text) ? [{text:text.trim(),lang:/[A-Za-z]/.test(text)?en:defaultLang}] : [];
    }
    const chunks=[];
    for(const match of text.matchAll(/[A-Za-z]+(?:[’'-][A-Za-z]+)*(?:[ ,.!?;:’'\n-]+[A-Za-z]+(?:[’'-][A-Za-z]+)*)*[.!?]?|[^A-Za-z]+/g)){
      const value=match[0].trim();
      if(value && /[\p{L}\p{N}]/u.test(value))chunks.push({text:value,lang:/^[A-Za-z]/.test(value)?en:/[\u3400-\u9fff]/.test(value)?zh:defaultLang});
    }
    return chunks;
  }
  function missingNumber(text){
    let expression=text.trim().replace(/^计算[：:]/,"").replace(/[。.?？]$/,"")
      .replace(/_{2,}|＿+|[（(]\s*[)）]/g,"□").replace(/\s+/g,"")
      .replace(/＝/g,"=").replace(/＋/g,"+").replace(/－/g,"-");
    // A few bank items restate the same unknown after the equation.
    const conditional=expression.match(/^如果([^，,]+)[，,]那么□=□$/);
    if(conditional)expression=conditional[1];
    if(!/^[\d.+−×÷□-]+=[\d.+−×÷□-]+$/.test(expression) || !/\d/.test(expression) ||
       expression.split("□").length!==2 || !/(?:^|[+−×÷=-])□(?=$|[+−×÷=-])/.test(expression))return "";
    return expression.replace(/=□$/,"=多少").replace("□","几")
      .replace(/[+−×÷=-]/g,c=>mathWords[c])+"？";
  }
  function englishFill(text){
    const spans=text.split(/_{2,}|＿+/);
    const multi=spans.length>2;
    const atStart=/(?:^|[.!?])\s*$/u.test(spans[0]);
    const atEnd=/^\s*(?:$|[.!?])/u.test(spans[1]);
    let hint="听句子，停顿处需要填词。";
    if(multi)hint="听句子，每个停顿处都需要填词。";
    else if(atEnd)hint="听句子，最后一个词需要你来填。";
    else if(atStart)hint="听句子，句首的停顿处需要填词。";
    const chunks=[{lang:zh,text:hint,fillHint:true}];
    for(let i=0;i<spans.length;i++){
      let phrase=spans[i];
      if(i){
        // Preserve the inflection of a question ending in a blank.
        const punctuation=phrase.match(/^\s*([.!?]+)/);
        if(punctuation && chunks.at(-1)?.lang===en)chunks.at(-1).text+=punctuation[1];
        phrase=phrase.replace(/^\s*[,;:.!?]+\s*/,"");
        chunks.push({pauseMs:500});
      }
      chunks.push(...parts(phrase,en));
    }
    return chunks;
  }
  function prompt(q){
    let text=q.text || "";
    if(q.topic==="看图选词")text=text.includes("从左到右")?"按从左到右的顺序选词。":"看图，选择图中事物的英文。";
    if(q.topic==="拼音辨认")text=text.includes("两个字")?"按顺序选出框里两个字的读音。":"请看题目中的汉字，选择正确的读音。";
    if(q.kind==="ink")text=q.topic+"。"+text.substring(text.indexOf("，")+1);
    if(q.kind==="gap")text="请补全单词。"+text.replace(/＿+/g,"，空格，");
    if(q.subject==="en"){
      if(q.kind!=="gap" && /_{2,}|＿+/.test(text))return englishFill(text);
    }else{
      const question=(!q.subject || q.subject==="math") && missingNumber(text);
      if(question)return [{lang:zh,text:question}];
      text=text.replace(/[+−×÷<>=□-]/g,c=>mathWords[c]).replace(/_{2,}|（\s*）/g,"空格");
    }
    return parts(text,q.subject==="en"?en:zh);
  }
  function listeningWord(q){
    return {lang:en,text:q.word+({sun:". The sun is bright.",red:". The apple is red."}[q.word] || "")};
  }
  function optionText(q,value){
    if(q.topic==="拼音辨认" && syllables[value])return [{lang:zh,text:syllables[value]}];
    return parts(mathWords[value] || value,q.subject==="en"?en:zh);
  }
  function play(chunks,onError){
    narration.play("question",chunks,{rate:lang => lang === en ? 0.94 : 1,error:onError});
  }
  function numberedOption(audio,n){
    const label="选项"+n+"，";
    if(audio[0]?.lang===zh)return [{lang:zh,text:label+audio[0].text},...audio.slice(1)];
    return [{text:label,lang:zh},...audio];
  }
  const audioIcons={
    speaker:'<path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
    list:'<path d="M3 5h14M3 11h8M3 17h6"/><path fill="currentColor" d="m15 10 7 5-7 5z"/>',
    replay:'<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
    stop:'<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
    headphones:'<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="12" width="4" height="8" rx="2"/><rect x="17" y="12" width="4" height="8" rx="2"/>'
  };
  function decorate(button,icon,label){
    button.classList.add("audio-icon-button");
    button.title=label;
    button.setAttribute("aria-label",label);
    button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+audioIcons[icon]+'</svg>';
  }
  function mount(q,sessionKey,answered){
    if(!eligible(q)){leave();return;}
    const key=JSON.stringify([cacheKey,sessionKey,q.id]);
    const entering=key!==currentQuestion;
    if(entering)fillHintRead=false;
    if(entering || answered)stop();
    currentQuestion=key;
    const panel=document.getElementById("question-audio");
    if(!panel)return;
    const note=document.createElement("small");
    note.setAttribute("role","status");
    const wordButton=document.getElementById("word-audio");
    if(wordButton)decorate(wordButton,"headphones","播放单词");
    if(!supported()){note.textContent="此浏览器暂不支持朗读。";panel.append(narration.settings([]),note);return;}
    const fail=message=>{
      fillHintRead=false;
      const status=document.querySelector("#question-audio [role=status]");
      if(status)status.textContent=message || "语音未能播放，可点回转箭头重听。";
    };
    function button(icon,label,handler){
      const b=document.createElement("button");b.type="button";decorate(b,icon,label);b.onclick=handler;
      return b;
    }
    const speak=chunks=>{note.textContent="";play(chunks,fail);};
    const stem=prompt(q);
    const readStem=()=>{
      const meaningMode=q.kind==="listen" && document.getElementById("answerform")?.dataset.mode==="spell";
      if(meaningMode)return [{lang:zh,text:"看义默写。"+q.meaning}];
      if(stem[0]?.fillHint){
        if(fillHintRead)return stem.slice(1);
        fillHintRead=true;
      }
      return stem;
    };
    if(stem.length)panel.append(button("speaker","朗读题目",()=>speak(readStem())));
    const choices=[];
    for(const input of document.querySelectorAll('#answerform input[type="radio"], #answerform [data-letter]')){
      const label=input.closest("label") || input;
      const audio=optionText(q,input.dataset.letter || input.value),n=choices.length+1;
      choices.push(numberedOption(audio,n));
      const wrapper=document.createElement("div");
      wrapper.className="spoken-option";label.before(wrapper);wrapper.append(label);
      wrapper.append(button("speaker","朗读第 "+n+" 个选项",()=>speak(audio)));
    }
    if(answered && !choices.length){
      const values=q.options || (q.kind==="gap"?ordered([...new Set((q.answer+"aeirst").split(""))],q.id):
        [">","<","="].includes(q.answer)?[">","<","="]:[]);
      values.forEach((value,i)=>choices.push(numberedOption(optionText(q,value),i+1)));
    }
    if(choices.length)panel.append(button("list","朗读全部选项",()=>speak(choices.flat())));
    const replay=()=>{
      const form=document.getElementById("answerform");
      const word=q.kind==="listen" && form && form.dataset.mode!=="spell"?[listeningWord(q)]:[];
      speak([...readStem(),...word,...choices.flat()]);
    };
    const preference=cacheKey+":auto-read";
    const label=document.createElement("label"),toggle=document.createElement("input");
    toggle.type="checkbox";
    toggle.setAttribute("role","switch");
    toggle.checked=localStorage.getItem(preference)==="on";
    toggle.onchange=()=>{
      localStorage.setItem(preference,toggle.checked?"on":"off");
      if(toggle.checked)replay();
      else {stop();note.textContent="";}
    };
    label.className="auto-read-switch";
    label.title="自动朗读";
    toggle.setAttribute("aria-label","自动朗读");
    label.append(toggle,"自动");
    panel.prepend(label);
    panel.append(button("replay","重听整题",replay),button("stop","停止朗读",()=>{stop();note.textContent="";}),narration.settings(q.subject==="en"?[zh,en]:[zh],speak),note);
    if(entering && !answered && toggle.checked)replay();
  }
  return {eligible,mount,parts,prompt,optionText,listeningWord,play,stop,leave,supported};
})();
window.addEventListener("pagehide",questionReader.leave);
