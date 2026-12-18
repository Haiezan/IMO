// Positive widths and heights, with either a single radius or four corners
// in clockwise order. Keep compatibility local to the game canvas.
export function roundedRect(c,x,y,w,h,r){
  if(typeof c.roundRect==="function"){
    c.roundRect(x,y,w,h,r);
    return;
  }
  const [tl,tr,br,bl]=Array.isArray(r)?r:[r,r,r,r];
  // Scale all corners together if two adjacent arcs would overlap.
  const k=Math.min(1,w/(tl+tr),w/(bl+br),h/(tl+bl),h/(tr+br));
  c.moveTo(x+tl*k,y);
  c.arcTo(x+w,y,x+w,y+h,tr*k);
  c.arcTo(x+w,y+h,x,y+h,br*k);
  c.arcTo(x,y+h,x,y,bl*k);
  c.arcTo(x,y,x+w,y,tl*k);
  c.closePath();
}
