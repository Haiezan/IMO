// One card per trip phase. Text-only bubbles never enter the audio decoder.
export const schoolScenes={
  primaryMorning:["primary","早晨上学"],primaryWait:["primary","担心迟到"],
  primaryRide:["primary","背着书包"],primaryDoor:["primary","到校下车"],
  primaryBack:["primary","放学等车"],primaryReturn:["primary","放学乘车"],primaryHome:["primary","到家下车"],
  secondaryMorning:["secondary","赶早读"],secondaryWait:["secondary","担心迟到"],
  secondaryRide:["secondary","途中复习"],secondaryDoor:["secondary","到校下车"],
  secondaryBack:["secondary","放学等车"],secondaryReturn:["secondary","放学乘车"],
  secondaryNight:["secondary","晚自习后"],secondaryHome:["secondary","到家下车"],
  uniMorning:["student","早八出发"],uniWait:["student","赶点名"],uniRide:["student","途中看课件"],
  uniDoor:["student","抵达校园"],uniBack:["student","下课回家"],uniNight:["student","晚间返程"]
};
export const schoolText={
  primaryMorning:["今天有美术课，彩笔都带齐啦！","我的小水壶装满了，出发上学喽！"],
  primaryWait:["车怎么还不来呀？我还要去当值日生呢。","快上课了，我可不想迟到呀！"],
  primaryRide:["我把书包抱好，就不会碰到别人啦。","今天要讲故事，我再练一遍吧！"],
  primaryDoor:["到学校啦，拿好水壶和书包！","下车啦，今天我来领读！"],
  primaryBack:["放学喽！我想回家给妈妈看我的画。","小红花贴在本子上了，回家给爸爸看！"],
  primaryReturn:["回家先洗手，再吃点心！","老师今天教的那首诗，我已经会背啦！"],
  primaryHome:["到家这站啦，别忘了我的小水壶。","到站啦！回家给小豆苗浇水去。"],
  secondaryMorning:["今天早读要默写，单词再过一遍吧。","早读前得把昨天的作业交了。"],
  secondaryWait:["再等下去，早读都要开始了。","今天第一节有随堂测验，可别迟到啊。"],
  secondaryRide:["趁这几站，把古诗再背一遍。","今天物理课做实验，真想快点到！"],
  secondaryDoor:["到校了，咱们先去交作业吧。","到站了，进教室再对一下那道题。"],
  secondaryBack:["放学了，回家先把错题整理一下。","终于放学了，今天的球赛真精彩！"],
  secondaryReturn:["坐上车了，回家先把作文写完。","今天那道几何题，我好像有思路了！"],
  secondaryNight:["晚自习结束了，回家早点睡吧。","刚下晚自习，明天见！"],
  secondaryHome:["到站啦，回家把英语听力练完。","我到站了，明天学校见！"]
};
const daily={
  primary:{
    wait:["等得脚都酸啦，车什么时候来呀？","我都数了好多遍地砖啦。"],
    platform:["站台上人好多，我得排好队。","这里好挤，咱们别走散了。"],
    crowded:["车里太挤了，书包都转不过来啦。","好挤呀，我要抓紧扶手！"],
    transfer:["哇，换车这么快呀！","刚换站台就上车啦！"],
    space:["车上人不多，书包可以抱在腿上啦。","还有空位呢，真好！"],
    arrival:["到啦，我的小书包没忘！","到站喽，咱们下车吧！"],
    onTime:["正好准时到啦！","一点儿也没晚，真好！"]
  },
  secondary:{
    wait:["等这么久，我都背完一页单词了。","这趟车怎么还没来啊？"],
    platform:["站台上人好多，咱们排队吧。","这队伍排得真长啊。"],
    crowded:["车厢里好挤，先把书包拿到前面吧。","挤得连书都翻不开了。"],
    transfer:["换乘太顺了，几乎没等。","这两趟车接得正好。"],
    space:["今天车上挺空的。","人不多，正好翻翻书。"],
    arrival:["到站了，记得拿好书包。","到啦，咱们下车吧。"],
    onTime:["准点到站，时间刚好。","这趟车真准时。"]
  }
};
export function captionsFor(scene,role){
  return schoolText[scene]||daily[role]?.[scene];
}
export const schoolLines={
  uniMorning:[["今天早八，得早点到教室。",1,0,3300],["第一节是选修课，咱们早点去吧。",1,16500,3300]],
  uniWait:[["车还没来，第一节课可别迟到啊。",1,3300,3300],["等这么久，怕是赶不上点名了。",1,19800,3300]],
  uniDoor:[["到学校了，我先去实验室。",0,6600,3300],["到站了，咱们去教学楼吧。",1,23100,3300]],
  uniBack:[["下课啦，回家把报告写完。",0,9900,3300],["今天的课上完啦，回家休息喽！",1,26400,3300]],
  uniRide:[["坐上车了，正好看看课件。",0,13200,3300],["上车了，正好复习一下笔记。",1,29700,3300]],
  uniNight:[["刚从图书馆出来，回家啦。",1,33000,3300]],
};
