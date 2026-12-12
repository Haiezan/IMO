"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const relief = require("./dist/client/magic-relief.js");

function paper(size) {
  const rgba = new Uint8ClampedArray(4*size*size).fill(255);
  for (let y=0; y<size; ++y) for (let x=0; x<size; ++x) {
    const u = x/size, v = y/size;
    if ((u-.5)**2 + (v-.35)**2 < .115**2) rgba.set([24,128,232,255], 4*(x+size*y));
    if (Math.abs(u-v) < .006 && u>.54 && u<.82) rgba.set([0,0,0,255], 4*(x+size*y));
  }
  rgba.set([15,45,66,0],0);
  return rgba;
}

function bounds(p) {
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (let i=0; i<p.length; ++i) {
    min[i%3] = Math.min(min[i%3],p[i]);
    max[i%3] = Math.max(max[i%3],p[i]);
  }
  return {min,max};
}

function cross(p,a,b,c) {
  const u=p[b]-p[a], v=p[b+1]-p[a+1], w=p[b+2]-p[a+2];
  const x=p[c]-p[a], y=p[c+1]-p[a+1], z=p[c+2]-p[a+2];
  return [v*z-w*y,w*x-u*z,u*y-v*x];
}

function inspect(mesh, size) {
  const {positions:p, indices:t, normals:n, colors:c} = mesh;
  assert.ok(p instanceof Float32Array && n instanceof Float32Array && c instanceof Float32Array);
  assert.ok(t instanceof Uint16Array);
  assert.equal(p.length,n.length);
  assert.equal(p.length,c.length);
  assert.ok(p.every(Number.isFinite) && c.every(value=>value>=0 && value<=1));
  assert.equal(p.length%3,0);
  assert.equal(t.length%3,0);
  const vertices = p.length/3;
  assert.ok(vertices < 65536 && vertices > size**2);
  const {min,max} = bounds(p);
  for (let i=0; i<3; ++i) assert.ok(Math.abs(max[i]+min[i]) < 1e-6);
  for (let i=0; i<2; ++i) assert.ok(Math.abs(max[i]-1) < 1e-6);
  assert.ok(max[2]-min[2] > .14 && max[2]-min[2] < .3);
  for (let i=0; i<n.length; i+=3) assert.ok(Math.abs(Math.hypot(n[i],n[i+1],n[i+2])-1) < 1e-5);

  // An oriented, watertight manifold has exactly two opposite half-edges
  // for each edge, no unsupported vertices, and positive signed volume.
  const edges=new Map(), used=new Set();
  function edge(a,b) {
    assert.ok(a<vertices && b<vertices && a!==b);
    used.add(a);
    const key = Math.min(a,b)*65536+Math.max(a,b);
    const direction = a<b ? 1 : -1;
    if (edges.has(key)) {
      assert.equal(edges.get(key),-direction);
      edges.set(key,0);
    } else edges.set(key,direction);
  }
  let volume=0;
  for (let i=0; i<t.length; i+=3) {
    const a=t[i], b=t[i+1], c=t[i+2];
    edge(a,b);
    edge(b,c);
    edge(c,a);
    const [x,y,z] = cross(p,3*a,3*b,3*c);
    assert.ok(Math.hypot(x,y,z)>1e-10, "zero area face " + i/3);
    if (i < 6*(size-1)**2) assert.ok(z>0, "front faces must point to +Z");
    volume += (p[3*a]*x+p[3*a+1]*y+p[3*a+2]*z)/6;
  }
  assert.ok([...edges.values()].every(v=>v===0));
  assert.equal(used.size,vertices);
  assert.equal(vertices-edges.size+t.length/3,2);
  assert.ok(volume > .4 && volume < 1, "unexpected signed volume " + volume);
  assert.ok(n[n.length-1]<-.99);
}

const size=128;
const mesh = relief.build(paper(size),size);

test("a closed oriented relief has positive volume, centred bounds and valid shared normals",()=>{
  inspect(mesh,size);
  inspect(relief.build(paper(31),31),31);
  inspect(relief.build(paper(192),192),192);
});

test("the original grid keeps +Y up, sRGB colours, transparent paper and raised linework",()=>{
  const {positions:p, colors:c} = mesh;
  assert.deepEqual([...c.subarray(0,3)],[1,1,1]);
  const blue = 3*(64 + 45*size), white = 3*(64 + 82*size);
  assert.ok(p[blue+1]>0 && p[white+1]<0);
  assert.ok(p[blue+2]-p[white+2]>.04);
  assert.ok(Math.abs(c[blue+1]-.2158605) < 1e-6);
  assert.ok(c[blue]<c[blue+1] && c[blue+1]<c[blue+2]);
  const ink = 3*(90+90*size);
  assert.ok(p[ink+2]-p[ink+3*8+2]>.012);
  assert.deepEqual([...c.subarray(ink,ink+3)], [0,0,0]);
  const rgba=paper(16), copy=rgba.slice();
  assert.deepEqual(relief.build(rgba,16),relief.build(rgba,16));
  assert.deepEqual(rgba,copy);
});

test("GLB 2.0 binary chunk, scene, accessors and embedded arrays round trip",async()=>{
  const blob = relief.encode(mesh,"glb");
  assert.equal(blob.type,"model/gltf-binary");
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.ok(bytes.length<1.5*1024*1024);
  assert.equal(bytes.toString("ascii",0,4),"glTF");
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const length=bytes.readUInt32LE(12), second=20+length;
  assert.equal(length%4,0);
  assert.equal(bytes.toString("ascii",16,20),"JSON");
  const doc=JSON.parse(bytes.toString("utf8",20,second));
  assert.equal(doc.asset.version,"2.0");
  const node=doc.nodes[doc.scenes[doc.scene].nodes[0]];
  const prim=doc.meshes[node.mesh].primitives[0];
  assert.equal(prim.mode,4);
  assert.ok(doc.materials[prim.material]);
  const binary=bytes.readUInt32LE(second);
  assert.equal(binary%4,0);
  assert.equal(bytes.readUInt32LE(second+4),0x004e4942);
  assert.equal(second+8+binary,bytes.length);
  assert.equal(doc.buffers.length,1);
  assert.equal(doc.buffers[0].byteLength,binary);
  assert.equal(doc.buffers[0].uri,undefined);
  const pairs=[[prim.attributes.POSITION,mesh.positions],[prim.attributes.NORMAL,mesh.normals],
               [prim.attributes.COLOR_0,mesh.colors],[prim.indices,mesh.indices]];
  for (const [id,src] of pairs) {
    const accessor=doc.accessors[id], view=doc.bufferViews[accessor.bufferView];
    const index=src===mesh.indices;
    assert.equal(accessor.componentType,index ? 5123 : 5126);
    assert.equal(accessor.type,index ? "SCALAR" : "VEC3");
    assert.equal(accessor.count,src.length/(index?1:3));
    assert.equal(view.buffer,0);
    assert.equal(view.target,index?34963:34962);
    assert.equal(view.byteOffset%4,0);
    assert.equal(view.byteLength,src.byteLength);
    const start=second+8+view.byteOffset+(accessor.byteOffset||0);
    assert.deepEqual(bytes.subarray(start,start+view.byteLength),
                     Buffer.from(src.buffer,src.byteOffset,src.byteLength));
  }
  const pos=doc.accessors[prim.attributes.POSITION], {min,max}=bounds(mesh.positions);
  assert.deepEqual(pos.min,min);
  assert.deepEqual(pos.max,max);
});

test("binary STL has 50 bytes per face, outward unit normals and 60 mm print coordinates",async()=>{
  const blob=relief.encode(mesh,"stl");
  assert.equal(blob.type,"model/stl");
  const data=new DataView(await blob.arrayBuffer());
  const {indices:t,positions:p} = mesh, {min}=bounds(p);
  assert.equal(data.getUint32(80,true),t.length/3);
  assert.equal(data.byteLength,84+50*t.length/3);
  const v=[];
  for (let i=0,offset=84; i<t.length; i+=3,offset+=50) {
    assert.equal(data.getUint16(offset+48,true),0);
    for (let j=0; j<9; ++j) {
      const axis=j%3, k=3*t[i+Math.floor(j/3)]+axis;
      const expected=Math.fround(30*(p[k]-(axis===2 ? min[2] : 0)));
      v[j]=data.getFloat32(offset+12+j*4,true);
      assert.equal(v[j],expected);
    }
    const [a,b,c] = cross(v,0,3,6), l=Math.hypot(a,b,c);
    const x=data.getFloat32(offset,true),y=data.getFloat32(offset+4,true),z=data.getFloat32(offset+8,true);
    assert.ok(Math.abs(Math.hypot(x,y,z)-1)<1e-5);
    assert.ok(l>0 && (a*x+b*y+c*z)/l>.99999);
  }
});

test("browser global, size guard and unsupported format",()=>{
  const window={};
  vm.runInNewContext(readFileSync(require.resolve("./dist/client/magic-relief.js"),"utf8"), {window,Blob,TextEncoder});
  const tiny=window.MagicRelief.build(paper(8),8);
  assert.ok(window.MagicRelief.encode(tiny,"glb") instanceof Blob);
  for (const s of [0,3,4.5,193]) assert.throws(()=>relief.build(paper(8),s),TypeError);
  assert.throws(()=>relief.build(new Uint8ClampedArray(6),128),TypeError);
  assert.throws(()=>relief.encode(mesh,"jpg"),TypeError);
});
