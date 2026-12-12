/* A local drawing relief. The raised enamel is a filtered height field, not an AI reconstruction. */
"use strict";
(() => {
  const FRONT = .90, CORE = .75;
  // Distance from the drawing edge, height, sRGB. The broad, flat ring on
  // the reverse is also the base when printing the badge face up.
  const RIM = [
    [.004, .054, 0xffedbb], [.010, .054, 0xaf622b], [.018, .072, 0xde8931],
    [.033, .089, 0xffcc63], [.050, .093, 0xffe899], [.070, .087, 0xfab146],
    [.086, .076, 0xd7822c], [.097, .058, 0xfac455], [.100, .034, 0xe89a42],
    [.100,-.040, 0xca712c], [.096,-.066, 0xe5a139], [.084,-.091, 0xffda76],
    [.065,-.105, 0xffbf57], [.046,-.105, 0xe99b3e], [.034,-.099, 0xa45b30],
    [.026,-.086, 0x173c62], [.018,-.082, 0x25537e]
  ];
  // A circular gold hairline and a raised eight-point star above blue enamel.
  // Star rows are relative to the star outline, all others use absolute radii.
  const BACK = [
    [.440,-.082,0x1d426d], [.422,-.082,0x365880], [.410,-.090,0xffd380],
    [.397,-.087,0xfaba54], [.383,-.082,0x193965],
    [.016,-.082,0x254873,true], [0,-.090,0xf0a440,true], [-.014,-.095,0xffdc78,true]
  ];
  const linear = Float32Array.from({length:256}, (_,i) => {
    const x = i / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  });

  function blur(src, size, step) {
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let i = 0; i < src.length; ++i) {
      const x = i % size;
      tmp[i] = (src[i-Math.min(x,step)] + 2*src[i] + src[i+Math.min(size-1-x,step)]) / 4;
    }
    for (let i = 0; i < tmp.length; ++i) {
      const y = Math.floor(i / size);
      out[i] = (tmp[i-size*Math.min(y,step)] + 2*tmp[i] + tmp[i+size*Math.min(size-1-y,step)]) / 4;
    }
    return out;
  }

  function face({positions:p, indices:t}, i, out) {
    const a = 3*t[i], b = 3*t[i+1], c = 3*t[i+2];
    const u = p[b]-p[a], v = p[b+1]-p[a+1], w = p[b+2]-p[a+2];
    const x = p[c]-p[a], y = p[c+1]-p[a+1], z = p[c+2]-p[a+2];
    out[0] = v*z - w*y;
    out[1] = w*x - u*z;
    out[2] = u*y - v*x;
  }

  function smoothNormals(mesh) {
    const {normals:n, indices:t} = mesh;
    const cross = [0,0,0];
    for (let i = 0; i < t.length; i += 3) {
      face(mesh, i, cross);
      for (let k = i; k < i+3; ++k) {
        const b = 3*t[k];
        n[b] += cross[0];
        n[b+1] += cross[1];
        n[b+2] += cross[2];
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const length = Math.hypot(n[i],n[i+1],n[i+2]);
      n[i] /= length;
      n[i+1] /= length;
      n[i+2] /= length;
    }
  }

  function build(rgba, size=128) {
    if (!Number.isInteger(size) || size < 4 || size > 192 || !ArrayBuffer.isView(rgba) ||
        rgba.BYTES_PER_ELEMENT !== 1 || rgba.length !== size*size*4) {
      throw new TypeError("请使用边长 4 至 192 像素的正方形 RGBA 画布。");
    }
    const last = size-1, grid = size*size, count = 4*last;
    const vertices = grid + count*(RIM.length + BACK.length) + 1;
    // One shared vertex at each seam, including the four corners. A closed
    // triangulated sphere topology has 2V-4 faces, including the reverse fan.
    const positions = new Float32Array(vertices*3), normals = new Float32Array(vertices*3);
    const colors = new Float32Array(vertices*3), indices = new Uint16Array(6*vertices-12);
    const mesh = {positions, normals, colors, indices};
    const ink = new Float32Array(grid);
    let cursor = 0, low = Infinity, high = -Infinity;
    function vertex(i,x,y,z,rgb) {
      const j = 3*i;
      positions[j] = x;
      positions[j+1] = y;
      positions[j+2] = z;
      low = Math.min(low,z);
      high = Math.max(high,z);
      if (rgb != null) {
        colors[j] = linear[rgb>>>16];
        colors[j+1] = linear[(rgb>>>8)&255];
        colors[j+2] = linear[rgb&255];
      }
    }
    function triangle(a,b,c) {
      indices[cursor++] = a;
      indices[cursor++] = b;
      indices[cursor++] = c;
    }

    // Composite transparent paper onto white in sRGB before decoding for glTF.
    // Saturated yellow strokes have low contrast in gray but still need height.
    for (let i = 0; i < grid; ++i) {
      const a = rgba[4*i+3] / 255;
      const r = Math.round(255 - (255-rgba[4*i])*a);
      const g = Math.round(255 - (255-rgba[4*i+1])*a);
      const b = Math.round(255 - (255-rgba[4*i+2])*a);
      colors[3*i] = linear[r];
      colors[3*i+1] = linear[g];
      colors[3*i+2] = linear[b];
      ink[i] = 1 - (.55*Math.min(r,g,b) + .45*(.2126*r + .7152*g + .0722*b)) / 255;
    }
    const near = blur(ink,size,1), soft = blur(near,size,Math.max(1,Math.round(size/64)));
    const broad = blur(soft,size,Math.max(1,Math.round(size/40)));
    for (let row = 0; row < size; ++row) {
      for (let col = 0; col < size; ++col) {
        const i = row*size + col, u = 2*col/last - 1, v = 1 - 2*row/last;
        let x = FRONT*u, y = FRONT*v;
        // Warp just the four corner squares into quarter disks. The drawing
        // stays rectilinear everywhere else, including the entire centre.
        const dx = Math.abs(x)-CORE, dy = Math.abs(y)-CORE;
        if (dx > 0 && dy > 0) {
          const c = .5 / (FRONT-CORE)**2;
          x = Math.sign(x)*(CORE + dx*Math.sqrt(1-c*dy*dy));
          y = Math.sign(y)*(CORE + dy*Math.sqrt(1-c*dx*dx));
        }
        const taper = Math.min(1, Math.min(row,col,last-row,last-col)/3);
        const lift = .008*ink[i] + .026*near[i] + .025*soft[i] + .022*broad[i];
        vertex(i,x,y,.054 + .005*(1-u*u)*(1-v*v) + taper*lift);
      }
    }
    for (let row = 0; row < last; ++row) {
      for (let col = 0; col < last; ++col) {
        const a = row*size + col, b = a+1, c = a+size, d = c+1;
        // Choose the smaller height discontinuity along the cell diagonal.
        if (Math.abs(positions[3*a+2]-positions[3*d+2]) < Math.abs(positions[3*b+2]-positions[3*c+2])) {
          triangle(a,c,d);
          triangle(a,d,b);
        } else {
          triangle(a,c,b);
          triangle(b,c,d);
        }
      }
    }

    // Walk counter-clockwise from the top left as seen from +Z. Every new
    // ring shares the previous ring's edges with the reverse winding.
    const edge = new Uint16Array(count);
    for (let k = 0; k < last; ++k) {
      edge[k] = k*size;
      edge[last+k] = last*size + k;
      edge[2*last+k] = (last-k)*size + last;
      edge[3*last+k] = last-k;
    }
    const profile = [...RIM, ...BACK];
    const centre = vertices-1;
    for (let j = 0; j < count; ++j) {
      const next = (j+1)%count;
      const x = positions[3*edge[j]], y = positions[3*edge[j]+1];
      const nx = (x-Math.max(-CORE, Math.min(CORE,x))) / (FRONT-CORE);
      const ny = (y-Math.max(-CORE, Math.min(CORE,y))) / (FRONT-CORE);
      const inv = 1 / Math.hypot(x,y), ux = x*inv, uy = y*inv;
      const lobe = Math.min(1, 4*ux*ux*uy*uy);
      const star = .145 + .19*(1-lobe)**6 + .058*lobe**10;
      let a = edge[j], b = edge[next];
      for (let k = 0; k < profile.length; ++k) {
        const [offset,z,rgb,relative] = profile[k];
        const start = grid + k*count, c = start+j, d = start+next;
        if (k < RIM.length) {
          vertex(c,x+offset*nx,y+offset*ny,z,rgb);
        } else {
          const radius = relative ? star+offset : offset;
          vertex(c,ux*radius,uy*radius,z,rgb);
        }
        triangle(a,c,b);
        triangle(b,c,d);
        a = c;
        b = d;
      }
      triangle(a,centre,b);
    }
    vertex(centre,0,0,-.101,0xffeea5);
    for (let i = 2; i < positions.length; i += 3) positions[i] -= (low+high)/2;
    smoothNormals(mesh);
    return mesh;
  }

  function glb({positions, normals, colors, indices}) {
    const arrays = [positions, normals, colors, indices];
    let bytes = 0;
    const bufferViews = arrays.map((a,i) => {
      const view = {buffer:0, byteOffset:bytes, byteLength:a.byteLength, target:i===3 ? 34963 : 34962};
      bytes += a.byteLength;
      return view;
    });
    const accessors = arrays.map((a,i) => i===3
      ? {bufferView:i,componentType:5123,count:a.length,type:"SCALAR"}
      : {bufferView:i,componentType:5126,count:a.length/3,type:"VEC3"});
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    for (let i = 0; i < positions.length; ++i) {
      min[i%3] = Math.min(min[i%3],positions[i]);
      max[i%3] = Math.max(max[i%3],positions[i]);
    }
    Object.assign(accessors[0],{min,max});
    const doc = {
      asset:{version:"2.0",generator:"IMO Magic Paintbrush - drawing relief"},
      scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0,name:"Drawing relief"}],
      meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,COLOR_0:2},indices:3,material:0,mode:4}]}],
      materials:[{pbrMetallicRoughness:{metallicFactor:.08,roughnessFactor:.46}}],
      buffers:[{byteLength:bytes}], bufferViews, accessors
    };
    const json = new TextEncoder().encode(JSON.stringify(doc));
    const padded = (json.length+3)&~3, binary = (bytes+3)&~3;
    const prefix = new Uint8Array(20+padded+8), header = new DataView(prefix.buffer);
    header.setUint32(0,0x46546c67,true);
    header.setUint32(4,2,true);
    header.setUint32(8,prefix.length+binary,true);
    header.setUint32(12,padded,true);
    header.setUint32(16,0x4e4f534a,true);
    prefix.fill(32,20,20+padded);
    prefix.set(json,20);
    header.setUint32(20+padded,binary,true);
    header.setUint32(24+padded,0x004e4942,true);
    return new Blob([prefix,...arrays,new Uint8Array(binary-bytes)],{type:"model/gltf-binary"});
  }

  function stl(mesh) {
    const {positions:p, indices:t} = mesh;
    const bytes = new Uint8Array(84+50*(t.length/3)), data = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode("IMO Magic Paintbrush drawing relief, 60 mm width"));
    data.setUint32(80,t.length/3,true);
    const n = [0,0,0];
    let base = Infinity;
    for (let i = 2; i < p.length; i += 3) base = Math.min(base,p[i]);
    let offset = 84;
    function put(value) {
      data.setFloat32(offset,value,true);
      offset += 4;
    }
    for (let i = 0; i < t.length; i += 3) {
      face(mesh,i,n);
      const len = Math.hypot(...n);
      put(n[0]/len);
      put(n[1]/len);
      put(n[2]/len);
      for (let k = i; k < i+3; ++k) {
        const j = 3*t[k];
        put(30*p[j]);
        put(30*p[j+1]);
        put(30*(p[j+2]-base));
      }
      offset += 2; // STL attribute count, zero.
    }
    return new Blob([bytes],{type:"model/stl"});
  }

  function encode(mesh, format) {
    if (format === "glb") return glb(mesh);
    if (format === "stl") return stl(mesh);
    throw new TypeError("请选择 GLB 或 STL 格式。");
  }

  const api = Object.freeze({build,encode});
  if (typeof window !== "undefined") window.MagicRelief = api;
  if (typeof module !== "undefined") module.exports = api;
})();
