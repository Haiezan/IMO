const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const art = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,"dist/client/skyline-art.js"),"utf8"),art);

test("a resident stays at the same room through new floors and follows the building sway",()=>{
  const canvas={},run={id:"job",floors:Array.from({length:8},()=>({offset:0}))};
  const visit=(seed,tip=0)=>{
    const tops=art.skyFloorOffsets(run.floors);
    const pose=art.skyWorkCamera(360,500,tops);
    return art.skyResidentRoom(canvas,500,pose,run,tops,tip,seed);
  };
  const first=visit(1);
  assert.equal(first.index,6);
  assert.ok(visit(1,-.2).x<first.x && visit(1,.2).x>first.x);
  run.floors.push({offset:0});
  assert.equal(visit(1).index,first.index);
  assert.equal(visit(2).index,7);
  run.floors.splice(-3);
  assert.equal(visit(2),null,"a collapsed room does not send the resident to a different floor");
});

test("resident selects only illuminated front windows, within view on a short stage",()=>{
  for(const [offset,available] of [[.4,1],[.25,2],[.1,2],[0,3]]){
    const run={id:"short",floors:[{offset:0},{offset}]};
    const tops=art.skyFloorOffsets(run.floors),pose=art.skyWorkCamera(720,240,tops);
    const selected=new Set();
    for(let seed=0;seed<9;seed++){
      const room=art.skyResidentRoom({},240,pose,run,tops,0,seed);
      assert.equal(room.index,1);
      assert.ok(room.y>pose.y-2*pose.w*.32 && room.y<240);
      const center=pose.x+tops[2]*pose.w;
      selected.add(room.x<center?"left":room.x>center+pose.w*.22?"right":"middle");
    }
    assert.deepEqual(selected,new Set(["middle","left","right"].slice(0,available)));
  }
});
