// Whole utterances in passengers-zh.mp3. Text, then start and duration
// in milliseconds for the male and female recordings respectively.
export const lines={
  unhappy:[
    ["哎呀，车上太挤了！",0,2168,2268,2122],
    ["怎么还没到呀？",4490,1599,6189,1446],
    ["再加一趟车吧！",7735,1587,9422,1460],
    ["唉，又没挤上去。",10982,1889,12971,1888],
    ["这队伍排得可真长！",14959,2160,17219,1912],
    ["我快要迟到了！",19231,1623,20954,1460],
    ["能不能再快一点呀？",22514,2001,24615,1855],
    ["站台上人也太多了吧！",26570,2155,28825,2000],
    ["等得我腿都酸了。",30925,1773,32798,1608],
    ["唉，早知道就提前出门了。",34506,2747,37353,2730],
    ["下一班车什么时候来呀？",40183,2367,42650,2237],
    ["给我留点地方吧！",44987,1944,47031,1735],
  ],
  cheer:[
    ["太好了，准时到站！",48866,2034,51000,2020],
    ["今天这趟车真快！",53120,1926,55146,1838],
    ["坐地铁真方便！",57084,1731,58915,1493],
    ["太棒了，还有空座！",60508,2058,62666,2032],
    ["这条线开得真好！",64798,1881,66779,1706],
    ["车上凉快，坐着真舒服！",68585,2513,71198,2471],
    ["比我想的还要快！",73769,1799,75668,1687],
    ["真顺路，下次还坐这趟！",77455,2702,80257,2558],
    ["一路都很顺利，谢谢！",82915,2326,85341,2297],
    ["今天能早点回家啦！",87738,2217,90055,2027],
    ["这趟车开得真稳！",92182,1828,94110,1636],
    ["赶上了，太好了！",95846,1870,97816,1813],
  ],
  grumbles:[
    ["挤得我都快变成书签了！",99729,2534,102363,2255],
    ["我的影子还在上一站呢！",104718,2488,107306,2167],
    ["再等下去，奶茶要变热茶啦！",109573,3109,112782,2957],
  ],
  delights:[
    ["下一站，是不是月球呀？",115839,2450,118389,2501],
    ["这么快，我的歌才听了半首！",120990,2702,123792,2693],
    ["给这位调度员加个鸡腿！",126585,2606,129291,2292],
  ],
};

// Each mood has its own deck. Keep the last card across shuffles so even
// the boundary between two rounds cannot repeat a sentence.
function deck(rows,random){
  let cards=[],last;
  return ()=>{
    if(!cards.length){
      cards=rows.slice();
      for(let i=cards.length-1;i>0;i--){
        const j=Math.floor(random()*(i+1));
        [cards[i],cards[j]]=[cards[j],cards[i]];
      }
      if(cards.at(-1)===last){
        [cards[0],cards[cards.length-1]]=[cards.at(-1),cards[0]];
      }
    }
    last=cards.pop();
    return last;
  };
}

export function passengerPicker(random=Math.random){
  function pool(normal,bonus){
    const next=deck(normal,random),egg=deck(bonus,random);
    let remaining=0,bonusAt;
    return ()=>{
      if(!remaining){
        remaining=normal.length+1;
        bonusAt=4+Math.floor(random()*5);
      }
      return remaining--===bonusAt ? {row:egg(),rare:true} : {row:next(),rare:false};
    };
  }
  const decks={cheer:pool(lines.cheer,lines.delights),unhappy:pool(lines.unhappy,lines.grumbles)};
  let previous,streak=0;
  return mood=>{
    const {row,rare}=decks[mood]();
    const female=streak===2?!previous:random()<.5;
    streak=previous===female?streak+1:1;
    previous=female;
    const i=female?3:1;
    return {text:row[0],speaker:female?"女声":"男声",rare,offset:row[i]/1000,duration:row[i+1]/1000};
  };
}
