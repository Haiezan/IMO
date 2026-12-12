// Solids use their full width, height and depth. Y is up, forward is -Z.
import * as T from "./three.module.min.js";

export function randomSequence(seed) {
  let state = (seed >>> 0) || 1;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function createKit(quality) {
  const low = quality === "low";
  const star = new T.Shape();
  for (let i=0;i<10;i++) {
    const a = i * Math.PI / 5, r = i % 2 ? .25 : .5;
    star[i ? "lineTo" : "moveTo"](r*Math.sin(a),r*Math.cos(a));
  }
  const forms = {
    box:new T.BoxGeometry(),
    ball:new T.SphereGeometry(.5, low ? 10 : 16, low ? 7 : 11),
    gem:new T.DodecahedronGeometry(.5),
    hill:new T.IcosahedronGeometry(.5,1),
    tube:new T.CylinderGeometry(.5,.5,1,low ? 10 : 16),
    cone:new T.ConeGeometry(.5,1,8),
    cap:new T.CylinderGeometry(.5,.41,1,16),
    star:new T.ExtrudeGeometry(star,{depth:1, bevelEnabled:false}).center(),
  };
  const scenery = new T.MeshLambertMaterial();
  const solid = new T.MeshStandardMaterial({vertexColors:true,roughness:.73});
  const ghost = new T.MeshLambertMaterial({color:0x79f8ff,emissive:0x186576,transparent:true,opacity:.75});
  const resources = new Set([...Object.values(forms), solid, ghost, scenery]);
  const keep = value => { resources.add(value); return value; };

  class Pieces {
    parts = [];
    add(shape,color,x,y,z,w,h=w,d=w,rx=0,ry=0,rz=0) {
      const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz));
      m.scale(new T.Vector3(w,h,d)).setPosition(x,y,z);
      this.parts.push({g:forms[shape], c:new T.Color(color), m});
      return this;
    }
    // Many blocks, panes and trees share a handful of meshes per street segment.
    instances(group,cast=true,receive=true) {
      const batches = new Map();
      for (const part of this.parts) {
        if (!batches.has(part.g)) batches.set(part.g,[]);
        batches.get(part.g).push(part);
      }
      for (const [g,parts] of batches) {
        const mesh = keep(new T.InstancedMesh(g,scenery,parts.length));
        parts.forEach(({c,m},i) => {
          mesh.setMatrixAt(i,m);
          mesh.setColorAt(i,c);
        });
        mesh.castShadow=cast; mesh.receiveShadow=receive;
        group.add(mesh);
      }
    }
    // Bake all fixed parts of each moving joint into one indexed, vertex-coloured mesh.
    mesh(material=solid) {
      const xyz=[], normal=[], rgb=[], indices=[];
      const v = new T.Vector3(), n = new T.Matrix3();
      for (const {g,c,m} of this.parts) {
        const base = xyz.length / 3;
        const {position,normal:normals} = g.attributes;
        n.getNormalMatrix(m);
        for (let i=0;i<position.count;i++) {
          v.fromBufferAttribute(position,i).applyMatrix4(m).toArray(xyz,xyz.length);
          v.fromBufferAttribute(normals,i).applyNormalMatrix(n).toArray(normal,normal.length);
          rgb.push(c.r,c.g,c.b);
        }
        for (let i=0;i<(g.index?.count ?? position.count);i++)
          indices.push(base+(g.index ? g.index.getX(i) : i));
      }
      const g = keep(new T.BufferGeometry());
      for (const [key,data] of Object.entries({position:xyz,normal,color:rgb}))
        g.setAttribute(key,new T.Float32BufferAttribute(data,3));
      g.setIndex(indices);
      const result = new T.Mesh(g,material);
      result.castShadow=material!==ghost;
      return result;
    }
  }
  for (const name of Object.keys(forms))
    Pieces.prototype[name]=function(...args){return this.add(name,...args);};

  // Penumbra beneath the shoes remains visible with shadow maps disabled.
  const shade = keep(new T.RingGeometry(.001,.5,24,3));
  shade.rotateX(-Math.PI/2);
  const p = shade.attributes.position, rgba=[];
  for(let i=0;i<p.count;i++) rgba.push(.02,.026,.06, .55*(1-Math.min(1,2*Math.hypot(p.getX(i),p.getZ(i)))));
  shade.setAttribute("color",new T.Float32BufferAttribute(rgba,4));
  const shadeMat=keep(new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}));
  return {
    pieces:()=>new Pieces(), forms, ghost, keep,
    shadow:()=>new T.Mesh(shade,shadeMat),
    dispose(){ for(const resource of resources) resource.dispose(); resources.clear(); }
  };
}
