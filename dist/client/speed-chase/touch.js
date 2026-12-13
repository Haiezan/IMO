// One activation enters one printable character. Layout changes have no timing or score.
import {esc} from "./ui.js";

export const layouts={
  abc:["qwertyuiop","asdfghjkl","zxcvbnm"],
  num:["1234567890","-/:;()$&@","!%\"_+*="],
  sym:["[]{}#%^*+=","_\\|~<>!$@","`\"-/:&;"]
};
const action=(id,label)=>`<button type="button" class="sc-fn" data-layer="${id}">${label}</button>`;
const key=k=>`<button type="button" data-char="${esc(k)}">${k===" "?"空格":esc(k)}</button>`;
export function keyRows(layer,upper=false){
  const alpha=layer==="abc";
  const [one,two,three]=layouts[layer].map(row=>[...(upper&&alpha?row.toUpperCase():row)].map(key).join(""));
  const shift=alpha?`<button type="button" class="sc-fn" data-layer="shift" aria-label="切换大写" aria-pressed="${upper}">⇧</button>`:
    layer==="num"?action("sym","#+="):action("num","123");
  return `<div>${one}</div><div>${two}</div><div>${shift}${three}${key(".")}</div>
    <div>${action(alpha?"num":"abc",alpha?"123":"ABC")}${key(",")}${key(" ")}${key("?")}${key("'")}</div>`;
}

export function touchGuide(expected,layer,upper){
  if(!expected)return null;
  if(" ,.'?".includes(expected))return {char:expected};
  if(/[a-z]/i.test(expected)){
    if(layer!=="abc")return {layer:"abc",tip:"先点 ABC"};
    if(upper!==(expected===expected.toUpperCase()))return {layer:"shift",tip:upper?"点 ⇧ 换小写":"点 ⇧ 换大写"};
    return {char:expected};
  }
  if(layer==="abc")return {layer:"num",tip:"先点 123"};
  if(layouts[layer].some(row=>row.includes(expected)))return {char:expected};
  return layer==="num"?{layer:"sym",tip:"先点 #+="}:{layer:"num",tip:"先点 123"};
}

export function mountTouch(pad,enter,refresh){
  let layer="abc",upper=false,current,chars;
  function draw(){
    pad.innerHTML=keyRows(layer,upper);
    chars=new Map(Array.from(pad.querySelectorAll("[data-char]"),el=>[el.dataset.char,el]));
  }
  draw();
  function activate(e){
    const el=e.target.closest("button");
    if(!el||!pad.contains(el)||!pad.closest('.sc-game:is([data-phase=ready],[data-phase=play],[data-phase=online])'))return;
    const {layer:next,char}=el.dataset;
    if(next){
      if(next==="shift")upper=!upper;
      else{layer=next;upper=false;}
      draw();
      refresh();
    }else{
      if(upper){upper=false;draw();}
      enter(char);
    }
  }
  // One pointerdown per finger. Accept non-pointer accessibility activation
  // separately, since some WebKit compatibility clicks omit pointerType.
  pad.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();
    activate(e);
  };
  pad.onclick=e=>{if(!e.detail)activate(e);};
  pad.oncontextmenu=e=>e.preventDefault();
  return expected=>{
    current?.classList.remove("sc-on");
    const guide=touchGuide(expected,layer,upper);
    current=guide?.layer?pad.querySelector(`[data-layer="${guide.layer}"]`):chars.get(guide?.char);
    current?.classList.add("sc-on");
    return guide?.tip||"";
  };
}
