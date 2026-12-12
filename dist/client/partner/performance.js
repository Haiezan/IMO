// Local measurements only. A ring of frame intervals keeps sampling cost constant.
export function startTier(touch,cores,ram){
  if(touch&&(ram<=3||cores<=3))return "low";
  return touch||cores<=4?"medium":"high";
}

export function pixelRatio(width,height,dpr,tier,touch,scale=1){
  const budget=touch?{low:520000,medium:1120000,high:2073600}:{low:830000,medium:1680000,high:3400000};
  const maximum={low:.95,medium:1.25,high:1.7}[tier];
  return Math.min(dpr,maximum,Math.sqrt(budget[tier]/(width*height)))*scale;
}

export class FrameStats {
  constructor(){
    this.bins=new Uint32Array(252);
    this.reset();
  }
  reset(){
    this.frames=this.ms=this.over50=this.draws=this.triangles=0;
    this.bins.fill(0);
  }
  add(dt,info){
    if(dt<=0)return;
    this.frames++;this.ms+=dt;
    if(dt>50)this.over50++;
    this.draws+=info.calls;this.triangles+=info.triangles;
    this.bins[Math.min(251,Math.round(dt))]++;
  }
  get(){
    let count=0,p95=0;
    for(;p95<this.bins.length;p95++){
      count+=this.bins[p95];
      if(count>=this.frames*.95)break;
    }
    const n=this.frames||1;
    return {seconds:this.ms/1000,fps:this.frames?1000*this.frames/this.ms:0,p95,over50:this.over50,
      draws:Math.round(this.draws/n),triangles:Math.round(this.triangles/n)};
  }
}

export function slowWindow(sample,touch,eco){
  return sample.fps<(eco||touch?27:46)||sample.p95>(eco||touch?53:36);
}
