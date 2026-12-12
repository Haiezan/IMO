const {test}=require("node:test");
const assert=require("node:assert/strict");
const perf=import("./dist/client/partner/performance.js");

test("tablet budget respects orientation, density and low-memory startup",async()=>{
  const {startTier,pixelRatio}=await perf;
  assert.equal(startTier(true,4,3),"low");
  assert.equal(startTier(true,8,undefined),"medium");
  assert.equal(startTier(false,8,4),"high");
  for(const [w,h] of [[2048,1536],[800,1200],[2732,2048],[390,844]]){
    const ratio=pixelRatio(w,h,3,"low",true);
    assert.equal(ratio,pixelRatio(h,w,3,"low",true));
    assert.ok(ratio<=.95 && w*h*ratio*ratio<=520001);
    assert.ok(pixelRatio(w,h,3,"medium",true,.72)<pixelRatio(w,h,3,"medium",true));
  }
});
test("frame samples reset after remount and track long intervals without retaining frames",async()=>{
  const {FrameStats,slowWindow}=await perf;
  const f=new FrameStats(),draw={calls:30,triangles:889};
  for(let i=0;i<99;i++)f.add(33,draw);
  f.add(700,draw);
  assert.equal(f.get().p95,33);
  assert.equal(f.get().over50,1);
  assert.ok(slowWindow(f.get(),true,false));
  f.reset();
  assert.equal(f.get().fps,0);
  f.add(33,draw);
  assert.ok(!slowWindow(f.get(),true,false));
  assert.ok(slowWindow(f.get(),false,false));
  assert.ok(!slowWindow(f.get(),false,true));
});
