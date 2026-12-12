// Run with node --test test_magic_board.cjs. No DOM or image files needed.
const test=require("node:test");
const assert=require("node:assert/strict");
const {project,checkImage,mayHavePixels}=require("./dist/client/magic-board.js");

test("only skip known empty and disjoint layer regions",()=>{
  const changed=[12,20,8,5];
  assert.equal(mayHavePixels(undefined,changed),true,"restored image has unknown coverage");
  assert.equal(mayHavePixels(null,changed),false,"new, unpainted layer");
  for(const bounds of [[11,20,1,3],[20,20,5,3],[12,14,4,6],[12,25,4,6]]){
    assert.equal(mayHavePixels(bounds,changed),false,"no shared pixel");
  }
  for(const bounds of [changed,[0,0,13,21],[19,24,1,1],[13,22,2,2],[0,0,1536,1152]]){
    assert.equal(mayHavePixels(bounds,changed),true,"overlap must be drawn");
  }
});

test("the paper correction sends each corner to the selected source corner",()=>{
  const corners=[{x:23,y:30},{x:417,y:9},{x:393,y:365},{x:8,y:401}];
  const [a,b,c,d,e,f,g,h]=project(corners);
  [[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],i)=>{
    const z=g*u+h*v+1;
    assert.ok(Math.abs((a*u+b*v+c)/z-corners[i].x)<1e-7);
    assert.ok(Math.abs((d*u+e*v+f)/z-corners[i].y)<1e-7);
  });
});

test("reject a folded or collapsed paper selection",()=>{
  const a={x:0,y:0},b={x:100,y:0},c={x:100,y:100},d={x:0,y:100};
  assert.deepEqual(project([a,b,c,d]).map(v=>v||0),[100,0,0,0,100,0,0,0]);
  assert.equal(project([a,c,b,d]),null);
  assert.equal(project([a,a,c,d]),null);
});

function header(hex) {
  return Uint8Array.from(Buffer.from(hex.replace(/\s/g,""),"hex")).buffer;
}
test("inspect image dimensions before invoking the browser decoder",()=>{
  const png="89504e47 0d0a1a0a 0000000d 49484452 ";
  assert.doesNotThrow(()=>checkImage(header(png+"00000600 00000480")));
  assert.throws(()=>checkImage(header(png+"00001000 00001000")),/太大/);
  assert.throws(()=>checkImage(header(png+"00008000 00000001")),/太大/);
  assert.throws(()=>checkImage(header(png+"00000000 00000001")),/静态/);
  assert.doesNotThrow(()=>checkImage(header("ffd8 ffc2 0011 08 03f0 0460")));
  assert.doesNotThrow(()=>checkImage(header("52494646 00000000 57454250 5650384c 00000000 2f 11111111")));
  assert.throws(()=>checkImage(header("ffd8 ff")),/静态/);
  assert.throws(()=>checkImage(header("3c7376673e")),/静态/);
});
test("never flatten animated PNG or WebP into a misleading still import",()=>{
  const png="89504e47 0d0a1a0a 0000000d 49484452 00000600 00000480 0802000000 00000000";
  assert.throws(()=>checkImage(header(png+"00000008 6163544c 00000000")),/静态/);
  assert.throws(()=>checkImage(header("52494646 00000000 57454250 56503858 00000000 02000000 00200000 10000000")),/静态/);
});
