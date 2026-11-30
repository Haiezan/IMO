const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const atlas = vm.createContext({window:{devicePixelRatio:3}});
vm.runInContext(fs.readFileSync(require.resolve("./dist/client/skyline-map.js"),"utf8"),atlas);

function canvas(width,height) {
  const colors=new Set();
  const ctx=new Proxy({},{
    get(target,key) {
      if(key in target)return target[key];
      if(key==="createLinearGradient")return ()=>({addColorStop(){}});
      if(key==="ellipse")return (x,y,rx,ry)=>assert.ok([x,y,rx,ry].every(Number.isFinite) && rx>=0 && ry>=0);
      return ()=>{};
    },
    set(target,key,value){
      if(key==="fillStyle" || key==="strokeStyle")colors.add(value);
      target[key]=value;return true;
    }
  });
  return {width:0,height:0,clientWidth:width,clientHeight:height,getContext:()=>ctx,colors};
}

function parcels(first=1) {
  return Array.from({length:8},(_,i)=>{
    const lot=first+i,site=(lot-1)%3;
    return {id:"lot-"+lot,lot,site,height:[10,16,24][site],state:"built",light:["amber","aqua","rose"][site]};
  }).reverse().concat({id:"map-buy",site:0,state:"buy"});
}

test("nine projected parcels retain reachable map and keyboard anchors on desktop and phone",()=>{
  for(const [w,h] of [[300,350],[390,420],[760,380],[1120,440]]){
    const surface=canvas(w,h);
    const spots=atlas.skyDistrictMap(surface,{area:"expansion",plots:parcels(10001)});
    assert.equal(spots.length,9);
    assert.equal(surface.width,w*2);
    assert.equal(surface.height,h*2);
    assert.equal(atlas.skyDistrictHit(spots,-1,-1),null);
    for(const [i,spot] of spots.entries()){
      assert.ok(spot.x>=22 && spot.x<=w-22 && spot.y>=22 && spot.y<=h-22);
      assert.ok(spot.hull.length>=4);
      assert.equal(atlas.skyDistrictHit(spots,spot.x,spot.y),spot.id);
      for(const other of spots.slice(i+1)){
        assert.ok(Math.abs(other.x-spot.x)>=44 || Math.abs(other.y-spot.y)>=44,"44px labels overlap");
      }
    }
    for(const dye of ["#ffcf74","#aff9d9","#ffc2ce"])assert.ok(surface.colors.has(dye));
  }
});

test("new purchases leave existing buildings and the sale sign in their neighborhood locations",()=>{
  const lots=parcels(),surface=canvas(420,440);
  const full=atlas.skyDistrictMap(surface,{area:"expansion",plots:lots});
  const first=atlas.skyDistrictMap(surface,{area:"expansion",plots:lots.filter(p=>p.id==="lot-1" || p.id==="map-buy")});
  for(const p of first){
    const same=full.find(item=>item.id===p.id);
    assert.deepEqual(p.polygon,same.polygon);
  }
  const next=atlas.skyDistrictMap(surface,{area:"expansion",plots:parcels(2)});
  for(const p of full.filter(item=>item.id!=="lot-1")){
    const same=next.find(item=>item.id===p.id);
    assert.deepEqual(p.polygon,same.polygon);
  }
});

test("building numbers attach to the upper storeys and remain distinct across foreground height changes",()=>{
  for(const [w,h] of [[300,350],[390,420],[920,480]]){
    const options={area:"expansion",plots:parcels()};
    for(const short of [1,6,10]){
      for(const p of options.plots)if(p.site===0 && p.state==="built")p.height=short;
      const spots=atlas.skyDistrictMap(canvas(w,h),options);
      const home=spots.find(p=>p.id==="lot-1"),front=spots.find(p=>p.id==="lot-6");
      const baseY=(home.polygon[0][1]+home.polygon[2][1])/2;
      assert.ok(home.y<baseY,"rear house number stays above its foundation center");
      assert.ok(home.y<front.y || Math.abs(home.x-front.x)>=44);
      for(const [i,p] of spots.entries())for(const other of spots.slice(i+1))
        assert.ok(Math.abs(other.x-p.x)>=44 || Math.abs(other.y-p.y)>=44);
    }
  }
});

test("undeveloped, locked, active works, selected blueprints and seasonal streets draw safely",()=>{
  const home=[{id:"plot-0",state:"empty",site:0},{id:"plot-1",state:"locked",site:1},
    {id:"plot-2",state:"built",site:2,height:12,active:true}];
  const original=atlas.skyDistrictMap(canvas(600,360),{area:"original",plots:home});
  assert.deepEqual(Array.from(original,spot=>spot.id).sort(),["plot-0","plot-1","plot-2"]);
  for(const site of [0,1,2]){
    const p={id:"map-buy",site,state:"buy",previewSite:site,isNew:true};
    const spots=atlas.skyDistrictMap(canvas(330,370),{area:"expansion",plots:[p],selectedId:p.id,sceneMs:site*480000+90000});
    assert.equal(atlas.skyDistrictHit(spots,spots[0].x,spots[0].y),p.id);
  }
  assert.equal(atlas.skyDistrictMap(canvas(1,1),{area:"expansion",plots:parcels()}).length,0);
});

function streetPlots(segment,purchased) {
  const plots=segment===0?["河畔住宅","商务办公楼","城市观景台"].map((label,site)=>({
    id:"plot-"+site,site,stableSlot:site,label,state:"built",height:[10,16,24][site]
  })):[];
  const first=segment===0?1:6+(segment-1)*8;
  const last=segment===0?5:first+7;
  for(let n=first;n<=last && n<=purchased+1;n++){
    const bought=n<=purchased,site=(n-1)%3;
    plots.push({id:bought?"lot-"+n:"map-buy",lot:n,site,stableSlot:(n+2)%8,
      label:bought?n+"号":"待售地",state:bought?"built":"buy",height:bought?[10,16,24][site]:0});
  }
  return plots;
}

function labelWidth(id) {
  if(id.startsWith("plot-")) return [70.2,83.25,83.25][Number(id.slice(5))];
  if(id==="map-buy") return 64.2;
  return Math.max(44,id.slice(4).length*7.8+31);
}

test("one continuous street keeps the three contracts, sale signs and paid addresses on the same foundations",()=>{
  for(const [w,h] of [[300,350],[390,420],[760,380],[1120,440]]){
    const draw=(segment,plots)=>{
      const surface=canvas(w,h);
      surface.parentElement={querySelectorAll:()=>plots.map(p=>({
        dataset:{mapId:p.id},getBoundingClientRect:()=>({width:labelWidth(p.id)})
      }))};
      return atlas.skyDistrictMap(surface,{area:"street",segment,plots});
    };
    for(const segment of [0,1,2,1250]){
      const start=segment===0?0:5+(segment-1)*8;
      const end=segment===0?5:start+8;
      let before=draw(segment,streetPlots(segment,start));
      for(let purchased=start+1;purchased<=end;purchased++){
        const plots=streetPlots(segment,purchased);
        const after=draw(segment,plots.slice().reverse());
        for(const old of before){
          const id=old.id==="map-buy"?"lot-"+purchased:old.id;
          assert.deepEqual(after.find(s=>s.id===id).polygon,old.polygon,`foundation changed for ${id}`);
        }
        assert.equal(after.length,Math.min(8,plots.length));
        for(const [index,spot] of after.entries()){
          assert.equal(atlas.skyDistrictHit(after,spot.x,spot.y),spot.id);
          for(const other of after.slice(index+1)){
            const spacing=(labelWidth(spot.id)+labelWidth(other.id))/2;
            assert.ok(Math.abs(other.x-spot.x)>=spacing || Math.abs(other.y-spot.y)>=44,
              `overlapping street signs: ${spot.id} and ${other.id} at ${w}×${h}`);
          }
        }
        before=after;
      }
      assert.equal(before.length,8);
      assert.ok(!before.some(s=>s.id==="map-buy"),"the next address is on the following street segment");
      const following=draw(segment+1,streetPlots(segment+1,end));
      assert.deepEqual(Array.from(following,s=>s.id),["map-buy"]);
      const back=draw(segment,streetPlots(segment,end));
      for(const old of before) assert.deepEqual(back.find(s=>s.id===old.id).polygon,old.polygon);
    }
  }
});

test("an explicit stable slot takes precedence over legacy area, purchase id and array order",()=>{
  const home=streetPlots(0,0);
  const original=atlas.skyDistrictLayout(400,450,home,"street");
  for(const area of ["original","expansion","street"]){
    const testPlot={id:"lot-999",lot:999,state:"buy",site:2,stableSlot:1};
    const layout=atlas.skyDistrictLayout(400,450,[testPlot],area);
    const actual=layout.cells[0],expected=original.sites[1];
    assert.deepEqual([actual.u,actual.v],[expected.u,expected.v]);
    assert.deepEqual(layout.at(actual.u,actual.v),original.at(expected.u,expected.v));
  }
});
