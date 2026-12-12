import {promptStream} from "./curriculum.js";

export const rows = [String.fromCharCode(96)+"1234567890-=", "qwertyuiop[]\\", "asdfghjkl;'", "zxcvbnm,./", " "];
const shifted = ['~!@#$%^&*()_+', 'QWERTYUIOP{}|', 'ASDFGHJKL:"', 'ZXCVBNM<>?', ' '];
const fingers = ["0012334456777","0123344567777","01233445677","0123344567"];
const names = ["左手小指","左手无名指","左手中指","左手食指","右手食指","右手中指","右手无名指","右手小指"];
export function keyInfo(character) {
  if (character===" ") return {key:" ",shift:false,finger:"拇指",hand:"both"};
  for (let row=0;row<4;row++) {
    const i=rows[row].indexOf(character), j=shifted[row].indexOf(character);
    const column=Math.max(i,j);
    if (column<0) continue;
    const n=Math.min(7,Number(fingers[row][column]));
    const finger=names[n]+(j<0 ? "" : n<4 ? " + 右 Shift" : " + 左 Shift");
    return {key:rows[row][column],shift:j>=0,finger,hand:n<4 ? "left" : "right"};
  }
  return {key:"",shift:false,finger:"",hand:"both"};
}

export function printable(event) {
  if (typeof event==="string") return /^[ -~]$/.test(event) ? event : null;
  if (!event || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
      event.isComposing || event.keyCode===229 || (event.type && event.type!=="keydown")) return null;
  return typeof event.key==="string" && /^[ -~]$/.test(event.key) ? event.key : null;
}

function add(map, key, correct, ms) {
  const sample=map[key] ??= {correct:0,errors:0,ms:0};
  sample[correct ? "correct" : "errors"]++;
  sample.ms+=ms;
}

const round = x => Math.round(x*10)/10;
export class Typing {
  constructor(config,random) {
    this.next=promptStream(config,random);
    this.blind=config.cue!=="copy";
    this.correct=this.errors=this.words=this.completed=this.combo=this.maxCombo=0;
    this.elapsed=this.last=this.active=this.maxWindow=0;
    this.keys=Object.create(null);
    this.pairs=Object.create(null);
    this.missed=Object.create(null);
    this.attempts=[];
    this.sent=new Set();
    this.hits=[];
    this.startPrompt();
  }
  startPrompt() {
    this.prompt=this.next(this.weak);
    this.started=this.elapsed;
    this.index=0;
    this.first="";
    this.hinted=this.wrong=false;
    this.weak="";
    this.tokens=[];
    const englishFrom=this.prompt.kind==="pinyin" ? this.prompt.englishFrom ?? -1 : 0;
    if (this.prompt.kind!=="keys" && englishFrom>=0) {
      for (const m of this.prompt.text.matchAll(/[a-z]+(?:['-][a-z]+)*/gi)) {
        if (m.index<englishFrom) continue;
        this.tokens.push({word:m[0].toLowerCase(),start:m.index,end:m.index+m[0].length});
      }
    }
  }
  get expected() {return this.prompt.text[this.index];}
  get accuracy() {return this.correct+this.errors ? round(this.correct*100/(this.correct+this.errors)) : 100;}
  get wpm() {return round(this.correct*12/Math.max(1,this.elapsed));}
  get cpm() {return round(this.correct*60/Math.max(1,this.elapsed));}
  get peakWpm() {return Math.min(300,Math.max(this.maxWindow,this.wpm));}
  tick(seconds) {
    this.elapsed=seconds;
    while (this.hits.length && this.hits[0]<=seconds-5) this.hits.shift();
  }
  input(key) {
    const ok=key===this.expected;
    const dt=Math.min(3,this.elapsed-this.last);
    this.active+=dt;
    this.last=this.elapsed;
    if (!this.blind) {
      const ms=Math.round(dt*1000);
      add(this.keys,this.expected,ok,ms);
      if (this.previous) add(this.pairs,this.previous+this.expected,ok,ms);
    } else if (this.first.length===this.index) {
      // Corrections move the runner but never replace first-attempt spelling.
      this.first+=key;
    }
    this.wrong=!ok;
    if (!ok) {
      this.errors++;
      this.combo=0;
      this.weak=this.expected;
      const token=this.tokens.find(w=>w.start<=this.index && w.end>this.index);
      if (token) this.missed[token.word]=(this.missed[token.word] || 0)+1;
      return false;
    }
    this.hits.push(this.elapsed);
    this.maxWindow=Math.max(this.maxWindow,round(this.hits.length*12/5));
    this.correct++;
    this.maxCombo=Math.max(this.maxCombo,++this.combo);
    this.previous=key;
    this.index++;
    if (this.tokens.some(w=>w.end===this.index)) this.words++;
    if (this.index===this.prompt.text.length) {
      const {id}=this.prompt;
      if (this.blind && id && !this.sent.has(id) && this.attempts.length<100) {
        this.sent.add(id);
        this.attempts.push({id,answer:this.first,ms:Math.round((this.elapsed-this.started)*1000),hint:this.hinted});
      }
      this.completed++;
      this.startPrompt();
    }
    return true;
  }
  result() {
    const {elapsed,active,correct,errors,words,maxCombo,peakWpm,keys,pairs,missed,attempts,wpm,cpm,accuracy}=this;
    return {elapsed,active,correct,errors,words,maxCombo,peakWpm,keys,pairs,missed,attempts,wpm,cpm,accuracy};
  }
}
