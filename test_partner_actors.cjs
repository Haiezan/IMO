"use strict";
const {test,before}=require("node:test");
const assert=require("node:assert/strict");
let T, createActor;
const species=["fire","water","grass","thunder","ice","rock","light","dark","wind","crystal"];
const actions=["idle","walk","run","jump","attack","hit","guard","cast","win","lose","dodge","ultimate"];

before(async()=>{
  T=await import("./dist/client/speed-chase/three.module.min.js");
  ({createActor}=await import("./dist/client/partner/actors.js"));
});

test("every companion has a distinct, bounded indexed skin with valid weights",()=>{
  const shapes=new Set();
  for(const id of species){
    const actor=createActor(id);
    const [mesh]=actor.root.children;
    assert.equal(actor.root.children.length,1);
    assert.ok(mesh.isSkinnedMesh);
    assert.ok(mesh.skeleton.bones.length>=16);
    const {geometry}=mesh;
    const {position,normal,color,skinIndex,skinWeight}=geometry.attributes;
    assert.ok(geometry.index.count/3<7000);
    assert.ok(geometry.index.array.every(i=>i<position.count));
    shapes.add(position.count);
    for(const a of [normal,color,skinIndex,skinWeight]){
      assert.equal(a.count,position.count);
      assert.ok(a.array.every(Number.isFinite));
    }
    assert.ok(skinIndex.array.every(i=>i<mesh.skeleton.bones.length));
    for(let i=0;i<position.count;i++){
      assert.ok(Math.abs(1-skinWeight.getX(i)-skinWeight.getY(i))<1e-6);
    }
    actor.root.updateMatrixWorld(true);
    const v=new T.Vector3(), bounds=new T.Box3();
    for(let i=0;i<position.count;i++)bounds.expandByPoint(mesh.getVertexPosition(i,v).applyMatrix4(mesh.matrixWorld));
    assert.ok(bounds.max.y>1.3 && bounds.max.y<2.1);
    assert.ok(Math.abs(bounds.min.y)<.05);
    actor.dispose();
  }
  assert.equal(shapes.size,species.length);
  assert.throws(()=>createActor("missing"),RangeError);
});

test("all twelve poses animate the skeleton without replacing geometry or overriding navigation",()=>{
  for(const id of species){
    const actor=createActor(id,{level:5,skin:true,variant:5});
    actor.root.position.set(-2,.12,7);
    actor.root.rotation.y=.83;
    const [mesh]=actor.root.children;
    const {geometry,skeleton}=mesh;
    const poses=new Set();
    for(const action of actions){
      for(const t of [0,.36,1.9,.133]){
        actor.animate(action,t);
        actor.root.updateMatrixWorld(true);
        skeleton.update();
        assert.ok(skeleton.boneMatrices.every(Number.isFinite));
        assert.equal(mesh.geometry,geometry);
        assert.ok(actor.root.position.equals(new T.Vector3(-2,.12,7)));
        assert.equal(actor.root.rotation.y,.83);
      }
      poses.add(skeleton.boneMatrices.join(","));
    }
    assert.equal(poses.size,actions.length);
    actor.animate("idle",.133);
    actor.root.updateMatrixWorld(true);
    skeleton.update();
    assert.equal(skeleton.boneMatrices.join(","),poses.values().next().value);
    actor.dispose();
  }
});

test("skins, growth and variants share only matching geometry and release on last owner",()=>{
  const specs=[{}, {level:2}, {level:3}, {level:5}, {skin:true}, {variant:2}];
  const scene=new T.Scene();
  const actors=specs.map(options=>createActor("fire",options));
  const [a,b,c,d,e,f]=actors.map(actor=>actor.root.children[0]);
  assert.equal(a.geometry,b.geometry);
  assert.notEqual(a.skeleton,b.skeleton);
  assert.ok(a.geometry.index.count<c.geometry.index.count && c.geometry.index.count<d.geometry.index.count);
  assert.notDeepEqual(a.geometry.attributes.color.array,e.geometry.attributes.color.array);
  assert.notDeepEqual(a.geometry.attributes.color.array,f.geometry.attributes.color.array);
  let nGeo=0,nMat=0,nTexture=0;
  for(const geometry of new Set(actors.map(o=>o.root.children[0].geometry))){
    geometry.addEventListener("dispose",()=>nGeo++);
  }
  for(const actor of actors){
    scene.add(actor.root);
    const {material,skeleton}=actor.root.children[0];
    material.addEventListener("dispose",()=>nMat++);
    skeleton.computeBoneTexture();
    skeleton.boneTexture.addEventListener("dispose",()=>nTexture++);
  }
  actors[0].dispose();
  assert.equal(nGeo,0);
  for(const actor of actors){
    actor.dispose();
    actor.dispose();
  }
  assert.equal(nGeo,5);
  assert.equal(nMat,6);
  assert.equal(nTexture,6);
  assert.equal(scene.children.length,0);
});

test("a quality change preserves the live pose, shares the destination and frees the old mesh",()=>{
  for(const id of species){
    const a=createActor(id,{level:5}),b=createActor(id,{level:5});
    const [mesh]=a.root.children, original=mesh.geometry;
    const {skeleton,material}=mesh;
    let freed=0;
    original.addEventListener("dispose",()=>freed++);
    a.animate("cast",.22);
    a.root.updateMatrixWorld(true);
    skeleton.update();
    const pose=skeleton.boneMatrices.slice();
    a.root.userData.setActorQuality("medium");
    const medium=mesh.geometry;
    a.root.userData.setActorQuality("low");
    const low=mesh.geometry;
    assert.ok(low.index.count<medium.index.count && medium.index.count<original.index.count);
    assert.equal(freed,0);
    assert.equal(b.root.children[0].geometry,original);
    b.root.userData.setActorQuality("low");
    assert.equal(freed,1);
    assert.equal(b.root.children[0].geometry,mesh.geometry);
    assert.equal(mesh.material,material);
    assert.equal(mesh.skeleton,skeleton);
    a.root.updateMatrixWorld(true);
    skeleton.update();
    assert.deepEqual(skeleton.boneMatrices,pose);
    b.dispose();a.dispose();
  }
});

test("tablet meshes stay within the skin buffer budget and contain no collapsed cap triangles",()=>{
  const v=new T.Vector3(),w=new T.Vector3(),u=new T.Vector3();
  for(const id of species){
    const actor=createActor(id,{quality:"low",level:5,skin:true});
    const g=actor.root.children[0].geometry, {position,skinIndex,skinWeight,normal}=g.attributes;
    const bytes=Object.values(g.attributes).reduce((sum,a)=>sum+a.array.byteLength,g.index.array.byteLength);
    assert.ok(bytes<=65536,id+" uses "+bytes+" bytes");
    assert.equal(skinIndex.normalized,false);
    for(let i=0;i<position.count;i++){
      assert.ok(Math.abs(skinWeight.getX(i)+skinWeight.getY(i)-1)<1e-6);
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).length()-1)<.01);
    }
    for(let i=0;i<g.index.count;i+=3){
      v.fromBufferAttribute(position,g.index.getX(i));
      w.fromBufferAttribute(position,g.index.getX(i+1)).sub(v);
      u.fromBufferAttribute(position,g.index.getX(i+2)).sub(v);
      assert.ok(w.cross(u).lengthSq()>1e-15);
    }
    actor.dispose();
  }
});
