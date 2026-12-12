import * as THREE from "three";

// 让同一道具在缩略图、编辑器和导出中保留完全相同的枝叶。
export function randomStream(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pattern = "leaf" | "bark" | "shade" | "water";
const textures = new Map<Pattern, THREE.CanvasTexture>();
export function pattern(kind: Pattern) {
  const cached = textures.get(kind);
  if (cached) return cached;
  const sheet = document.createElement("canvas");
  const n = sheet.width = sheet.height = kind === "water" ? 1024 : 256;
  const c = sheet.getContext("2d")!;
  const rng = randomStream(7191);
  if (kind === "leaf") {
    // 一片枝梢的透空轮廓。主枝由网格绘制，末端用交错叶片。
    for (let i = 0; i < 28; i++) {
      const a = i * 2.4, r = Math.sqrt(rng()) * 91;
      const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
      c.strokeStyle = "#807557"; c.lineWidth = 2;
      c.beginPath(); c.moveTo(128,128); c.lineTo(x,y); c.stroke();
      for (let j = 0; j < 16; j++) {
        const v = 140 + Math.floor(114*rng());
        c.fillStyle = `rgb(${v},${v},${v-17})`;
        c.beginPath();
        c.ellipse(x + (rng()-.5)*48,y + (rng()-.5)*48,4+8*rng(),3+3*rng(),a+rng()*2,0,Math.PI*2);
        c.fill();
      }
    }
  } else if (kind === "shade") {
    const fade = c.createRadialGradient(128,128,0,128,128,127);
    fade.addColorStop(0,"rgba(28,18,12,0.76)");
    fade.addColorStop(.34,"rgba(33,23,18,0.36)");
    fade.addColorStop(1,"rgba(40,31,28,0)");
    c.fillStyle = fade; c.fillRect(0,0,n,n);
  } else {
    const lake = kind === "water";
    c.fillStyle = lake ? "#c2d6dc" : "#9e928a"; c.fillRect(0,0,n,n);
    for (let i=0; i<(lake?23000:3000); i++) {
      const x = rng()*n, y = rng()*n, length = rng()*(lake?54:65);
      c.globalAlpha = .08 + rng()*.42;
      c.fillStyle = rng() < .48 ? (lake?"#58778a":"#40312a") : "#fff0d4";
      for (const dx of [0,-n]) for (const dy of [0,-n]) {
        c.fillRect(x+dx,y+dy,lake?length:1+rng()*2,lake?1+rng()*3:length);
      }
    }
  }
  const tex = new THREE.CanvasTexture(sheet);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (kind === "water" || kind === "bark") {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(kind === "water"?2:1,kind === "water"?4:3);
    tex.anisotropy = 4;
  }
  textures.set(kind, tex);
  return tex;
}

export function contactShade() {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(),new THREE.MeshBasicMaterial({
    map:pattern("shade"),transparent:true,depthWrite:false,toneMapped:false,
  }));
  plane.rotation.x = -Math.PI/2;
  plane.raycast = () => {};
  plane.userData.groundShade = true;
  return plane;
}

type Plant = "tree" | "sakura" | "bush" | "hedge";
const V = THREE.Vector3;
export function plant(group: THREE.Group, kind: Plant, id: string, size: number[], color: string) {
  let seed = 314159;
  for (const letter of id) seed = Math.imul(seed ^ letter.charCodeAt(0),16777619);
  const rng = randomStream(seed);
  const tree = kind === "tree" || kind === "sakura";
  const [w,h,d] = kind === "tree" ? [1.95,4.2,1.95] : size;
  const stems: number[] = [], barkUV: number[] = [], faces: number[] = [];
  const leaves: number[] = [], colors: number[] = [], uv: number[] = [], triangles: number[] = [];
  const tint = new THREE.Color(color);
  // 锥台的两圈顶点共享法线，相邻枝段在节点略有重叠。
  function stem(a: THREE.Vector3,b: THREE.Vector3,r0:number,r1:number,steps=5) {
    const axis = b.clone().sub(a).normalize();
    const right = new V(1,0,0).cross(axis).normalize(), front = axis.clone().cross(right);
    const start = stems.length/3;
    for (let j=0;j<=steps;j++) {
      const phi = j/steps*Math.PI*2;
      const dir = right.clone().multiplyScalar(Math.cos(phi)).addScaledVector(front,Math.sin(phi));
      stems.push(...a.clone().addScaledVector(dir,r0).toArray(),...b.clone().addScaledVector(dir,r1).toArray());
      barkUV.push(j/steps,0,j/steps,a.distanceTo(b)/h);
      const k = start+2*j;
      if (j<steps) faces.push(k,k+2,k+1,k+1,k+2,k+3);
    }
  }
  function spray(center: THREE.Vector3, radius: number) {
    const shade = tint.clone().multiplyScalar((.7 + rng()*.8) * (.72+center.y/h*.93));
    for (let j=0;j<3;j++) {
      const a = j*2.094 + rng(), k=leaves.length/3;
      const u = new V(Math.cos(a),rng()*.42-.21,Math.sin(a)).multiplyScalar(radius);
      const v = new V(-Math.sin(a),.45+rng()*.8,Math.cos(a)).normalize().multiplyScalar(radius);
      if (j===1) v.y *= -1;
      for (const [s,t] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
        leaves.push(...center.clone().addScaledVector(u,s).addScaledVector(v,t).toArray());
        colors.push(shade.r,shade.g,shade.b);
        uv.push((s+1)/2,(t+1)/2);
      }
      triangles.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  if (tree) {
    const r = Math.min(h*.023,w*.07)*(.84+rng()*.28);
    const bend = new V((rng()-.5)*w*.16,0,(rng()-.5)*d*.16);
    const at = (t:number) => bend.clone().multiplyScalar(t*t).setY(h*t);
    stem(at(0),at(.08),r*1.55,r,12);
    stem(at(.075),at(.47),r,r*.78,12);
    stem(at(.46),at(.91),r*.8,r*.18,10);
    for (let i=0;i<7;i++) {
      const a=i*.898;
      stem(at(.04), new V(Math.cos(a)*r*3,0,Math.sin(a)*r*3),r*.55,r*.05);
    }
    for (let i=0;i<23;i++) {
      const t = .33+i*.023 + rng()*.04, a = i*2.4 + rng()*.65;
      const reach = (.32+rng()*.15)*Math.min(1,(1-t)*3.4);
      const origin=at(t);
      const fork=origin.clone().add(new V(Math.cos(a)*w*reach*.63,h*.09,Math.sin(a)*d*reach*.63));
      stem(origin,fork,r*.37,r*.16);
      for (let j=-1;j<=1;j++) {
        const angle=a+j*.66;
        const end=fork.clone().add(new V(Math.cos(angle)*w*reach*.36,h*(.035+rng()*.075),Math.sin(angle)*d*reach*.36));
        stem(fork,end,r*.17,r*.025);
        spray(end,Math.min(w,h*.6)*(.16+rng()*.11));
      }
    }
  } else {
    const hedge=kind==="hedge";
    const count=Math.min(150,Math.max(25,Math.ceil(w*d*23)));
    for(let i=0;i<count;i++){
      const x=rng()-.5,z=rng()-.5;
      const top=hedge?1:Math.sqrt(Math.max(.04,1-3*(x*x+z*z)));
      spray(new V(x*w*.84,h*top*(.2+rng()*.58),z*d*.84),Math.min(h*.44,w*.38,d*.42));
    }
  }
  function mesh(vertices:number[],indices:number[],coords:number[],foliage:boolean) {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(coords,2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    if (foliage) geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
    const mat=new THREE.MeshLambertMaterial(foliage ? {
      map:pattern("leaf"),vertexColors:true,alphaTest:.36,side:THREE.DoubleSide,
      emissive:tint,emissiveIntensity:.21,
    } : {map:pattern("bark"),color:"#927862"});
    group.add(new THREE.Mesh(geo,mat));
  }
  if(tree) mesh(stems,faces,barkUV,false);
  mesh(leaves,triangles,uv,true);
  const shade=contactShade();
  shade.scale.set(w*1.12,d*1.12,1); shade.position.y=.006;
  group.add(shade);
}

// 水面的近处带细波，远处逐渐混入天光。两种水面使用相同的着色。
export function lakeMaterial(color: string) {
  const mat = new THREE.MeshStandardMaterial({
    color, map:pattern("water"),roughness:.63,metalness:0,emissive:color,emissiveIntensity:.14,
    bumpMap:pattern("water"),bumpScale:.08,
  });
  mat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      float grazing = pow(1.0 - abs(dot(normalize(vViewPosition),normal)), 3.0);
      outgoingLight += grazing * vec3(0.20,0.26,0.29) * diffuseColor.g;
      #include <opaque_fragment>
    `);
  };
  return mat;
}
