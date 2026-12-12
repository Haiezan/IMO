"use strict";
const chineseActions=(()=>{
  const symbols=new Map();
  const names={
    back:["返回书架","返回课文","返回必背目录","上一页"],
    next:["下一页","下一组释义","下一题","下一个生字"],
    previous:["上一句"],forward:["下一句"],pause:["暂停"],stop:["停止录音","停止朗读"],
    play:["连续播放","从这句继续","示范朗读","继续练习","笔顺演示"],
    refresh:["重新播放本句","从头播放","重新书写","重新排序","重新读取","重练","换一种练法","恢复题单"],
    speaker:["听这一段","听读音","听全文","听题目","播放生字提示","听所选内容"],
    microphone:["开始录音","朗读"],headphones:["逐句听读","单元连读"],
    book:["读课文","打开原书","分级阅读","AI 释义","阅读一个新故事","继续读上次课文","我的教材","开始阅读","学习课文","翻阅教材"],
    scroll:["背诵","小学必背诗文"],globe:["AI 背景知识"],type:["调整字号"],pinyin:["显示或隐藏拼音"],
    edit:["书写","拼音手写","生字默写","开始生字默写","背诵默写","写作","练所选课文","练这一课","练同类题","专项与拓展"],
    talk:["问语文老师","提问","句子表达","阅读回应","读读我的表达"],
    hint:["分步骤提示","给我提示","获取学习提示"],star:["收藏字词"],
    scan:["识别本页文字","识别为文字"],undo:["撤销一笔"],trash:["移除本次附件","删除此版附件","删除这份作品"],
    check:["提交答案","核对并保存","选好故事线索","用这个题目"],save:["保存到作品集"],
    select:["选择全册","选择本单元","固定使用这本","选单元练习"],close:["清空选择"],calendar:["今日学习","开始今日学习","期中范围","期末综合"],
    history:["智能复习","查看复习安排","去复习"],games:["趣味语文"],folder:["我的作品集","打开作品","生字词本","查看生字词本"],
    report:["查看语文报告","查看本次完成情况"]
  };
  for(const [symbol,labels] of Object.entries(names))for(const label of labels)symbols.set(label,symbol);
  function markup(label,compact=false,symbol=symbols.get(label),caption=label){
    const text=escapeHtml(label);
    if(!symbol)return text;
    return '<svg class="action-glyph zh-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="/action-icons.svg?v=zh-actions-1#'+symbol+'"></use></svg>'+
      '<span class="'+(compact?'zh-action-sr':'zh-action-caption')+'">'+escapeHtml(caption)+'</span>';
  }
  function set(button,label,{compact=false,symbol=symbols.get(label)}={}){
    button.innerHTML=markup(label,compact,symbol);
    if(symbol)button.title=label;
  }
  return {markup,set};
})();
