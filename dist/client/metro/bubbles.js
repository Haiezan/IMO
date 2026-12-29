// One live caption, shared by the flat map and the 3D camera. CSS pixels
// keep the text readable independently of zoom, map rotation and pixel ratio.
export function speechBubble(world){
  const node=document.createElement("div");
  node.className="mc-speech";
  node.setAttribute("role","status");
  node.setAttribute("aria-atomic","true");
  node.hidden=true;
  node.innerHTML='<div><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 7v2m4-6v10m4-8v6m4-4v2"/></svg><span></span></div><strong></strong>';
  world.append(node);
  const source=node.querySelector("span"),sentence=node.querySelector("strong");
  let target;
  function show(item){
    target=item;
    node.hidden=true;
    if(!item){
      sentence.textContent=source.textContent="";
      return;
    }
    node.querySelector("svg").style.display=item.silent?"none":"";
    node.dataset.tone=item.rare?"egg":!item.scene?"pa":
      ["wait","platform","crowded","rush","class","flight","primaryWait","secondaryWait","uniWait"].includes(item.scene)?"complaint":"happy";
    source.textContent=(item.rare?"★ ":"")+item.location;
    sentence.textContent=item.text;
  }
  function place(point,w,h){
    if(!point||!target){node.hidden=true;return;}
    const {x,y}=point;
    if(x<0||x>w||y<0||y>h){node.hidden=true;return;}
    node.hidden=false;
    const width=node.offsetWidth,height=node.offsetHeight;
    const left=Math.max(6,Math.min(w-width-6,x-width/2));
    const above=y-height-29,below=y+29;
    const controls=world.querySelectorAll(".mc-task,.mc-views,.mc-atlas-nav,.mc-incident,.mc-build,.mc-scene>div,.mc-scene>span");
    function overlaps(top){
      for(const el of controls){
        if(!el.offsetWidth||el.offsetLeft>=left+width||el.offsetLeft+el.offsetWidth<=left)continue;
        if(el.offsetTop<top+height&&el.offsetTop+el.offsetHeight>top)return true;
      }
      return false;
    }
    const down=above<6||below+height<=h-6&&overlaps(above)&&!overlaps(below);
    const top=Math.max(6,Math.min(h-height-6,down?below:above));
    node.classList.toggle("below",down);
    node.style.transform="translate("+Math.round(left)+"px,"+Math.round(top)+"px)";
    node.style.setProperty("--tip",Math.max(14,Math.min(width-14,x-left))+"px");
  }
  return {show,place,get target(){return target;},remove:()=>node.remove()};
}
