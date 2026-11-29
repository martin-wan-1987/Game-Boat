import * as THREE from 'three';

export const SECTOR_COUNT = 8;
export const wallHeight = level => 8 + 2.5 * level;
const TAU = Math.PI * 2;
const sectorArc = TAU / SECTOR_COUNT;
const stepsPerSector = 18;
const slices = stepsPerSector * SECTOR_COUNT;

function radius(angle) {
  return 154 + 8 * Math.cos(2 * angle - 0.4) + 6.5 * Math.sin(3 * angle + 0.2)
    + 4 * Math.sin(5 * angle - 0.8) + 2.1 * Math.cos(8 * angle);
}

export function shorePoint(angle) {
  const r = radius(angle);
  return {x: Math.sin(angle) * r, z: Math.cos(angle) * r};
}

// Cross section through the hill and its basalt shelf. Streets follow the terraces.
const hill = [
  [0, 49], [.12, 49], [.18, 46.5], [.24, 41], [.34, 40], [.39, 36], [.46, 32],
  [.55, 31.3], [.60, 28], [.67, 23.8], [.75, 23], [.81, 17], [.85, 12.5], [.915, 11],
  [.96, 4.2], [.998, 1.6], [1.018, .7], [1.048, -2.8], [1.10, -9],
];

function ground(angle, r) {
  let i = 1;
  while (i < hill.length - 1 && r > hill[i][0]) i++;
  const [r0, y0] = hill[i-1], [r1, y1] = hill[i];
  const t = (r - r0) / (r1 - r0);
  return THREE.MathUtils.lerp(y0, y1, t) + Math.min(1, r * 4) * (
    1.1 * Math.cos(angle * 3 - .9 + r * 2) + .85 * Math.sin(angle * 5 + r * 3));
}

function polar(angle, fraction, elevation = 0) {
  const p = shorePoint(angle);
  return [p.x * fraction, ground(angle, fraction) + elevation, p.z * fraction];
}

// Interpolate the *same* vertices for the wall, its rails, joints and wave-return lip.
function coastal(angle, offset, y) {
  const r = radius(angle) + offset;
  return [Math.sin(angle) * r, y, Math.cos(angle) * r];
}

const colors = new Map();
function pigment(value) {
  if (!colors.has(value)) colors.set(value, new THREE.Color(value));
  return colors.get(value);
}

class Faces {
  constructor() { this.xyz = []; this.rgb = []; }
  triangle(a,b,c,color,brightness = 1) {
    this.xyz.push(...a,...b,...c);
    const {r,g,b: blue} = pigment(color);
    for (let i=0;i<3;i++) this.rgb.push(r * brightness,g * brightness,blue * brightness);
  }
  quad(a,b,c,d,color,brightness = 1) {
    this.triangle(a,b,c,color,brightness); this.triangle(a,c,d,color,brightness);
  }
  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz,3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb,3));
    geometry.computeVertexNormals(); geometry.computeBoundingSphere();
    return geometry;
  }
}

function randomStream() {
  let state = 8461;
  return () => { state = (Math.imul(1664525,state) + 1013904223) >>> 0; return state / 4294967296; };
}

function buildGround(faces, random) {
  for (let i = 0; i < slices; i++) {
    const a = i * TAU/slices, b = (i + 1) * TAU/slices;
    faces.triangle(polar(0,0),polar(a,hill[1][0]),polar(b,hill[1][0]),0x869269);
    for (let j = 2; j < hill.length; j++) {
      const [inner,y0] = hill[j-1], [outer,y1] = hill[j];
      const steep = (y0 - y1)/(154*(outer-inner));
      const color = outer > 1 ? 0x545b59 : steep > .65 ? 0x887f6e : steep > .36 ? 0x7c835f : 0x819468;
      faces.quad(polar(a,inner),polar(a,outer),polar(b,outer),polar(b,inner),color,.94+.09*random());
    }
  }
}

function roads(faces) {
  function roadStrip(left,right,point,color,count) {
    for(let i=0;i<count;i++) faces.quad(point(left,i/count),point(right,i/count),
      point(right,(i+1)/count),point(left,(i+1)/count),color);
  }
  const ringPoint = (r,t) => polar(TAU*t,r,.32);
  for (const r of [.145,.37,.585,.793,.905]) {
    roadStrip(r-.014,r+.014,ringPoint,0xd9c7a1,slices);
    roadStrip(r-.009,r+.009,(fraction,t)=>polar(TAU*t,fraction,.38),0x666d69,slices);
  }
  // Radial climbing roads wind sideways through the terrace cuts.
  for (let index=0;index<SECTOR_COUNT;index++) {
    const point = (offset,t,up) => {
      const r = THREE.MathUtils.lerp(.14,.91,t), a = accessAngle(index,r) + offset / (r*154);
      return polar(a,r,up);
    };
    roadStrip(1.65,-1.65,(n,t)=>point(n,t,.33),0xc9ba99,26);
    roadStrip(1.18,-1.18,(n,t)=>point(n,t,.42),0x737773,26);
  }
}

function accessAngle(index,r) { return index*sectorArc + .075*Math.sin(r*10); }

// The surface is swept from an outer toe, up a battered face, across the crest,
// and down its city side. All sections sample identical angles at their joints.
function wallGeometry(index,level,selected) {
  const faces = new Faces(), h = wallHeight(level), start = index * sectorArc;
  const profile = [[3.4,-4],[3.4,1.1],[2.4,1.75],[.45,h-1.15],[.98,h-.65],
    [.98,h],[-3.85,h],[-3.85,h-.5],[-4.55,1.3],[-4.55,-4]];
  const concrete = [0x59666a,0xabb3ad,0x99a39f,0x77888b,0xd5d8cd,0xc5c9bd,0x82918f,0x8e9894,0x687773];
  function sweep(a,b,cross,shade) {
    for (let j=1;j<cross.length;j++) {
      const [x,y] = cross[j-1], [u,v] = cross[j];
      faces.quad(coastal(a,x,y),coastal(b,x,y),coastal(b,u,v),coastal(a,u,v),shade[j-1]);
    }
  }
  function end(angle,cross,reverse,color) {
    const points=cross.map(([x,y])=>coastal(angle,x,y));
    for(let j=1;j<points.length-1;j++) {
      if(reverse) faces.triangle(points[0],points[j+1],points[j],color);
      else faces.triangle(points[0],points[j],points[j+1],color);
    }
  }
  function capped(a,b,cross,color) {
    sweep(a,b,cross,[...Array(cross.length-1)].fill(color));
    end(a,cross,false,color);end(b,cross,true,color);
  }
  const trim = selected ? 0xffb94e : 0x668c88;
  for(let i=0;i<stepsPerSector;i++) {
    const a = start + i*TAU/slices, b = start + (i+1)*TAU/slices;
    sweep(a,b,profile,concrete);
    // The high-visibility line is mounted on the front fascia and the coping.
    sweep(a,b,[[1.005,h-.52],[1.005,h-.12],[.94,h+.03],[.32,h+.03]],[trim,trim,trim]);
    // Narrow metal rail on the city side, with open space between rails.
    for(const y of [h+.62,h+1.26]) sweep(a,b,[[-2.95,y],[-2.95,y+.13],[-3.07,y+.13],[-3.07,y]],
      [0x556963,0xaebbb2,0x61716b]);
    capped(a,a+.0017,[[-2.90,h],[-2.90,h+1.4],[-3.13,h+1.4],[-3.13,h]],0x677a72);
    if(i % 3 === 0) {
      capped(a,a+.006,[[4.4,-1],[4.4,.95],[1.25,h-.96],[.57,h-.96],[2.63,.9]],0x85918c);
    }
  }
  end(start,profile,false,0x727f7d);end(start+sectorArc,profile,true,0x727f7d);
  return faces.geometry();
}

// Repeated city details use one GPU instance batch per primitive.
function details(root) {
  const geometries = {
    box:new THREE.BoxGeometry(1,1,1), oct:new THREE.CylinderGeometry(.5,.5,1,8),
    taper:new THREE.CylinderGeometry(.34,.5,1,12), roof:new THREE.ConeGeometry(.7071,1,4).rotateY(Math.PI/4),
    fir:new THREE.ConeGeometry(.5,1,6), crown:new THREE.IcosahedronGeometry(.5,0),
  };
  const batches = new Map(), matrix = new THREE.Object3D();
  function add(type,x,y,z,sx,sy,sz,angle,color) {
    matrix.position.set(x,y,z);matrix.rotation.set(0,angle,0);matrix.scale.set(sx,sy,sz);matrix.updateMatrix();
    if(!batches.has(type)) batches.set(type,[]);
    batches.get(type).push([matrix.matrix.clone(),color]);
  }
  function finish() {
    const material = new THREE.MeshLambertMaterial();
    for(const [type,items] of batches) {
      const mesh=new THREE.InstancedMesh(geometries[type],material,items.length);
      mesh.name=`城镇细部 ${type}`;
      items.forEach(([transform,color],index)=>{mesh.setMatrixAt(index,transform);mesh.setColorAt(index,pigment(color));});
      mesh.computeBoundingSphere();root.add(mesh);
    }
  }
  return {add,finish};
}

function settlement(detail,random) {
  const cladding=[0xdbd2b9,0xd9c3a4,0xe5ddc6,0xacbcad,0xccb6a0,0xc1c6ba];
  const roofTiles=[0xb1654e,0x995c48,0x718884,0x546e73];
  const leaves=[0x527953,0x386746,0x476e50,0x65905d];
  const pick = colors => colors[Math.floor(random()*colors.length)];
  function plant(a,r,conifer) {
    const [x,groundY,z]=polar(a,r), height=3.2+random()*5.4, width=height*(.39+.18*random());
    const yaw=random()*TAU;
    detail.add('oct',x,groundY+height*.18,z,.44,height*.50,.44,yaw,0x756b50);
    if(conifer) {
      detail.add('fir',x,groundY+height*.53,z,width,height*.72,width,yaw,pick(leaves));
      detail.add('fir',x,groundY+height*.75,z,width*.74,height*.55,width*.74,yaw,0x4e7954);
    } else {
      detail.add('crown',x,groundY+height*.58,z,width*1.4,height*.69,width*1.2,yaw,pick(leaves));
      detail.add('crown',x+width*.2,groundY+height*.75,z,width,height*.52,width,yaw+.8,pick(leaves));
    }
  }
  function building(a,r,w,d,h,house) {
    const [x,base,z]=polar(a,r), wall=pick(cladding), roof=pick(roofTiles), yaw=a;
    function place(type,u,y,v,width,height,depth,color,extraYaw=0) {
      detail.add(type,x+u*Math.cos(yaw)+v*Math.sin(yaw),base+y,z-u*Math.sin(yaw)+v*Math.cos(yaw),
        width,height,depth,yaw+extraYaw,color);
    }
    place('box',0,-.35,0,w+.64,1.5,d+.64,0x968e7b);
    place('box',0,h/2,0,w,h,d,wall);
    if(house) {
      place('roof',0,h+1.05,0,w+1.15,2.15,d+1.15,roof);
      place('box',w*.23,h+1.3,0,.67,1.8,.7,0x937b68);
      for(const edge of [-1,1]) place('box',edge*w*.26,h*.53,d/2+.04,w*.17,h*.28,.12,0x435f64);
    } else {
      const stories=Math.max(2,Math.round(h/3.1));
      for(let story=1;story<=stories;story++) {
        const y= h * (story-.4)/stories;
        for(const edge of [-1,1]) {
          place('box',0,y,edge*(d/2+.035),w*.77,.8,.14,0x506d70);
          place('box',edge*(w/2+.035),y,0,.14,.8,d*.68,0x597275);
        }
      }
      place('box',0,h+.22,0,w+.5,.44,d+.5,0xece5d1);
      place('box',-w*.13,h+.73,0,w*.53,.63,d*.51,roof);
      place('box',w*.17,h+.86,d*.14,1.3,.88,1.2,0x888d82);
    }
  }
  // Each terrace is divided into residential blocks and planted groves. Their
  // angular limits follow the climbing avenues, keeping crossings clear.
  const rows = [[.276,.337,1,1],[.445,.537,2,2],[.662,.735,2,3],[.858,.871,1,3]];
  rows.forEach(([inner,outer,depth,slots],row)=>{
    for(let sector=0;sector<SECTOR_COUNT;sector++) {
      for(let layer=0;layer<depth;layer++) for(let lot=0;lot<slots;lot++) {
        const r=depth===1 ? (inner+outer)/2 : THREE.MathUtils.lerp(inner,outer,layer/(depth-1));
        const a=accessAngle(sector,r)+(lot+.5)/slots*sectorArc;
        const park=(sector*3+lot+row)%7===0 || (row===2 && sector===6);
        if(park) {
          for(let k=0;k<8;k++) plant(a+(random()-.5)*sectorArc/slots*.66,r+(random()-.5)*.046,true);
        } else {
          const house=row>=2 || (sector+lot)%4===2;
          const w=(house?5.1:7.1)+random()*2.2, d=(house?4.8:6.3)+random()*2;
          building(a,r,w,d,house?3.3+random()*2:7+random()*(row===0?10:5),house);
          plant(a+sectorArc/slots*.27,r, false);
        }
      }
    }
  });
  for(let i=0;i<370;i++) {
    const r=[.20,.405,.624,.821,.935][i%5]+(random()-.5)*.025, a=random()*TAU;
    const roadDistance=Math.abs(THREE.MathUtils.euclideanModulo(a-accessAngle(0,r)+sectorArc/2,sectorArc)-sectorArc/2)*r*radius(a);
    if(roadDistance>3.2) plant(a,r,random()>.28);
  }
}

function beacon(detail) {
  const base=ground(0,0), limestone=0xe3d6b6, verdigris=0x527e78;
  const add=(kind,y,w,h,d,color,yaw=0)=>detail.add(kind,0,base+y,0,w,h,d,yaw,color);
  add('oct',.32,33,.65,33,0xc4b99f,Math.PI/8);
  add('oct',.82,22,.7,22,limestone,Math.PI/8);
  add('box',2.8,11,3.5,10,0xa98970);
  add('box',4.68,12,.45,11,limestone);
  add('taper',12.2,8.7,15.1,8.7,limestone);
  add('taper',15.12,6.77,2.05,6.77,0xa9654c);
  add('oct',19.97,8,.52,8,0x506663);
  add('oct',20.47,7.2,.45,7.2,verdigris);
  add('oct',22.05,5.6,3.05,5.6,0xffcf75);
  for(let i=0;i<8;i++) {
    const a=TAU*i/8;
    detail.add('box',2.7*Math.sin(a),base+22.05,2.7*Math.cos(a),.42,3.22,.42,a,0x526966);
  }
  add('fir',25.05,7.9,3.15,7.9,verdigris);
  add('oct',27.1,.26,1.35,.26,0xe7d7b2);
}

export function createCityLandscape() {
  const group=new THREE.Group();group.name='孤城岛与环岛海堤';
  const random=randomStream(), terrain=new Faces(), detail=details(group);
  buildGround(terrain,random);roads(terrain);settlement(detail,random);beacon(detail);detail.finish();
  const surface=new THREE.MeshLambertMaterial({vertexColors:true});
  const land=new THREE.Mesh(terrain.geometry(),surface);land.name='海岛岩层、梯地与街道';group.add(land);
  const levels=Array(SECTOR_COUNT).fill(0);
  let selected=-1;
  const walls=levels.map((level,index)=>{
    const mesh=new THREE.Mesh(wallGeometry(index,level,false),surface);
    mesh.name=`环岛海堤 ${index+1}`;group.add(mesh);return mesh;
  });
  function redraw(index) {
    walls[index].geometry.dispose();walls[index].geometry=wallGeometry(index,levels[index],index===selected);
  }
  function setLevel(index,level) {
    if(levels[index]===level) return;
    levels[index]=level;redraw(index);
  }
  function setSelected(index) {
    if(selected===index) return;
    const previous=selected;selected=index;
    if(previous>=0) redraw(previous);
    if(selected>=0) redraw(selected);
  }
  return {group,getLevel: index => levels[index],setLevel,setSelected};
}
