import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

import {cityCoast, reclamationSector, SECTOR_COUNT, PORT_ANGLE} from './city-coast.js';

const arc = 2 * Math.PI / SECTOR_COUNT;
const smooth = THREE.MathUtils.smoothstep;
const grade = .085;
const deckY = (crown, station) => crown + .44 - grade * (station + 1);
const depot=5.95;
function truckStation(advance, p) {
  return depot + Math.max(0,advance-depot-2.1)*smooth(p,0,.29)*(1-smooth(p,.77,1));
}

// Place the unloading road on the shorter flank of each new fan. The section
// facing away from the cargo channel remains accessible throughout the work.
export function reclamationSite(completed) {
  const sector = reclamationSector(completed), previous = cityCoast(completed), next = cityCoast(completed+1);
  const mid = (sector+.5)*arc;
  const side = Math.sin(mid-PORT_ANGLE)>=0 ? 1 : -1;
  const edge = mid + side*arc/2;
  const advance = angle => next.radius(angle) - previous.radius(angle);
  const reach = Math.min(32, .65*advance(mid));
  let lo = 0, hi = 1;
  for (let i=0; i<32; i++) {
    const u=(lo+hi)*.5;
    if (advance(edge+(mid-edge)*u)<reach) lo=u; else hi=u;
  }
  const angle=edge + (mid-edge)*(lo+hi)*.5;
  return {sector,angle,base:previous.radius(angle),advance:advance(angle)};
}

// Metres, with the cab facing +Z and the wheel contact plane at Y=0.
export function createTruck() {
  const group = new THREE.Group();
  group.name = '工程车';
  const finish = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.76, metalness:.12});
  const amber = 0xedaa34, lip = 0xffc65b, iron = 0x374044, rubber = 0x292c2c;
  const frame = new THREE.Object3D();
  let pieces = [];
  function part(geometry, color, x, y, z, rx=0, ry=0, rz=0) {
    frame.position.set(x,y,z);
    frame.rotation.set(rx,ry,rz);
    frame.updateMatrix();
    geometry.applyMatrix4(frame.matrix);
    const paint = new THREE.Color(color);
    const rgb = new Float32Array(geometry.attributes.position.count * 3);
    for(let i=0;i<rgb.length;i+=3) paint.toArray(rgb,i);
    geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    pieces.push(geometry);
  }
  function box(color,x,y,z,w,h,l,rx=0,ry=0,rz=0) {
    part(new THREE.BoxGeometry(w,h,l),color,x,y,z,rx,ry,rz);
  }
  function cylinder(color,x,y,z,r,h,rz=0) {
    part(new THREE.CylinderGeometry(r,r,h,16),color,x,y,z,0,0,rz);
  }
  function batch(parent,name) {
    const merged = mergeGeometries(pieces);
    for(const item of pieces) item.dispose();
    pieces = [];
    const mesh = new THREE.Mesh(merged,finish);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  box(iron,0,1.22,-.05,1.58,.48,7.95);
  box(0x4c5050,0,1.57,-1.07,1.84,.22,5.54);
  for(const z of [-3.15,-1.38,2.67]) {
    cylinder(iron,0,.79,z,.19,2.85,Math.PI/2);
    for(const side of [-1,1]) {
      cylinder(rubber,side*1.37,.79,z,.79,.59,Math.PI/2);
      cylinder(0x4b4c47,side*1.674,.79,z,.47,.055,Math.PI/2);
      cylinder(0xae986b,side*1.714,.79,z,.29,.065,Math.PI/2);
      cylinder(iron,side*1.756,.79,z,.14,.045,Math.PI/2);
    }
  }
  for(const side of [-1,1]) {
    box(iron,side*1.33,1.50,-2.27,.72,.18,3.66);
    box(amber,side*1.34,1.66,2.68,.75,.22,1.93);
    box(iron,side*1.20,.97,.43,.69,.60,1.42);
    box(0xb69a68,side*1.40,1.37,1.89,.52,.10,.62);
  }

  box(amber,0,2.03,2.55,2.79,1.03,2.26);
  box(0xd19630,0,2.10,3.95,2.59,.82,.80);
  box(0x465055,0,2.11,4.359,1.53,.49,.06);
  for(let y=1.94;y<2.34;y+=.095) box(0x6a7576,0,y,4.396,1.42,.025,.035);
  for(const side of [-1,1]) {
    box(0xffe6af,side*1.06,2.30,4.375,.32,.17,.07);
    box(iron,side*1.09,1.52,4.34,.74,.27,.19);
  }

  // The dark glazing wraps onto both doors; individual pillars support the roof.
  box(0x51666b,0,2.98,2.56,2.58,.91,1.74);
  box(0x9fbbbd,0,2.99,3.43,2.27,.66,.055);
  for(const side of [-1,1]) {
    for(const z of [1.68,2.19,3.45]) box(amber,side*1.30,2.98,z,.105,1.02,.10);
    box(iron,side*1.441,2.36,2.02,.065,.072,.30);
    box(iron,side*1.515,3.06,3.17,.34,.06,.06);
    box(iron,side*1.68,3.13,3.17,.11,.29,.18);
  }
  box(amber,0,3.49,2.57,2.80,.17,2.03);
  cylinder(amber,-.68,3.67,2.18,.14,.20);
  cylinder(0xe77f20,-.68,3.82,2.18,.12,.15);
  cylinder(0x515757,1.01,2.44,1.27,.105,1.65);
  cylinder(0x252b2d,1.01,3.29,1.27,.125,.10);
  box(iron,0,1.18,-3.97,2.87,.20,.16);
  for(const side of [-1,1]) box(0xa3382d,side*1.16,1.24,-4.062,.29,.12,.045);
  batch(group,'底盘、驾驶室与三轴车轮');

  // Everything on the tipper is modelled relative to the one rear hinge.
  const bed = new THREE.Group();
  bed.name = '可翻转车斗';
  bed.position.set(0,1.74,-3.99);
  group.add(bed);
  const rear = -.38, front = 5.10, floor = .13, rim = 1.59;
  const centre = (front+rear)/2, length = front-rear, halfWidth = 1.57;
  box(0x917347,0,floor/2,centre,2*halfWidth,floor,length);
  for(const side of [-1,1]) {
    box(0xc98d2d,side*halfWidth,(rim+floor)/2,centre,.12,rim-floor,length);
    box(lip,side*halfWidth,rim,centre,.21,.14,length+.06);
    for(let i=0;i<=5;i++){
      const z = rear+.14+i*(length-.28)/5;
      box(amber,side*(halfWidth+.078),.85,z,.09,1.36,.12,-.11);
    }
  }
  box(amber,0,(rim+floor)/2,front,2*halfWidth,rim-floor,.13);
  box(lip,0,rim+.09,front+.21,2*halfWidth+.16,.13,.55);
  batch(bed,'敞口料斗');

  const gate = new THREE.Group();
  gate.name = '上铰尾门';
  gate.position.set(0,rim,rear-.012);
  bed.add(gate);
  const depth = rim-floor;
  box(0xc88c34,0,-depth/2,0,2*halfWidth-.09,depth,.12);
  for(const x of [-.96,0,.96]) box(amber,x,-depth/2,-.09,.11,depth-.12,.10);
  box(lip,0,-depth+.065,-.055,2*halfWidth-.06,.13,.16);
  batch(gate,'尾挡板与加强筋');

  const outlet = new THREE.Object3D();
  outlet.name = '斗尾排砂口';
  outlet.position.set(0,floor,rear-.095);
  bed.add(outlet);
  // A tapered heap sits inside the bed. Both slack ends recede as it empties.
  const mound = new THREE.IcosahedronGeometry(1,1);
  const vertices = mound.attributes.position, colors = new Float32Array(vertices.count * 3);
  const dye = new THREE.Color();
  for(let i=0;i<vertices.count;i++) {
    const x=vertices.getX(i), y=vertices.getY(i), z=vertices.getZ(i);
    vertices.setXYZ(i,1.45*x,Math.max(0,y)*1.55,(length*.48)*z);
    dye.setHex(0xc99b59).multiplyScalar(.92+.09*(1+y)*.5+.035*Math.sin(x*19+z*8));
    dye.toArray(colors,3*i);
  }
  mound.setAttribute('color',new THREE.BufferAttribute(colors,3));mound.computeVertexNormals();
  const load = new THREE.Mesh(mound,finish);
  load.name='车斗余砂'; load.castShadow=load.receiveShadow=true;bed.add(load);
  // The lift pin follows the bed, while the lower pin is fixed to the chassis.
  // The piston fills the remaining distance beyond the constant-length barrel.
  const basePin = new THREE.Vector3(0,1.35,.44);
  const liftPin = new THREE.Vector3(0,-.02,3.48);
  const pistonAxis = new THREE.Vector3(), up = new THREE.Vector3(0,1,0);
  const sleeveLength = .66;
  cylinder(0x4d5556,0,sleeveLength/2,0,.19,sleeveLength);
  const sleeve = batch(group,'倾卸液压缸');
  sleeve.position.copy(basePin);
  cylinder(0xafb6b6,0,.5,0,.105,1);
  const rod = batch(sleeve,'伸缩活塞杆');
  rod.position.y = sleeveLength;
  const maxTilt = THREE.MathUtils.degToRad(48);
  function setDump(tilt,loadFraction) {
    const angle = maxTilt*tilt;
    bed.rotation.x = -angle;
    gate.rotation.x = angle*1.3;
    pistonAxis.copy(liftPin).applyQuaternion(bed.quaternion).add(bed.position).sub(basePin);
    rod.scale.y = pistonAxis.length()-sleeveLength;
    sleeve.quaternion.setFromUnitVectors(up,pistonAxis.normalize());
    const size = Math.cbrt(loadFraction);
    load.visible = loadFraction>0;
    load.scale.setScalar(size);
    load.position.set(0,floor+.008,rear+(centre-rear)*size);
  }
  setDump(0,1);
  return {group,bed,load,gate,outlet,setDump};
}

// The work road is a temporary unloading trestle connected to the in-service
// wall crown. Spaced wheelways leave a continuous slot for the falling soil.
function buildTrestle(site, crown, land) {
  const pieces=[], box=new THREE.BoxGeometry(1,1,1), pose=new THREE.Object3D();
  const sand=new THREE.Color();
  const length=site.advance+9;
  function beam(x,y,z,w,h,l,color,rx=0) {
    pose.position.set(x,y,z);pose.scale.set(w,h,l);pose.rotation.set(rx,0,0);pose.updateMatrix();
    const geometry=box.clone().applyMatrix4(pose.matrix);
    const colors=new Float32Array(geometry.attributes.position.count*3);
    sand.setHex(color);
    for(let i=0;i<colors.length;i+=3) sand.toArray(colors,i);
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));pieces.push(geometry);
  }
  const inclination=Math.atan(grade), along=Math.hypot(1,grade);
  const girder=(x,offset,start,end,width,depth,color)=>
    beam(x,deckY(crown,(start+end)*.5)+offset,(start+end)*.5,width,depth,(end-start)*along,color,inclination);
  // A flared landing leaves room to turn from the wall-top maintenance lane.
  girder(0,-.16,-1.35,5.8,11.5,.32,0xa39a85);
  for(const side of [-1,1]){
    girder(1.37*side,-.12,4.8,length,1.45,.24,0xa79d80);
    girder(1.37*side,-.58,4.8,length,.52,.76,0x585d57);
    girder(2.08*side,.09,5.8,length,.13,.16,0xb8a26a);
  }
  const c=Math.cos(site.angle),s=Math.sin(site.angle);
  for(let z=6;z<=length;z+=6) for(const side of [-1,1]){
    const x=1.62*side, yTop=deckY(crown,z)-.55;
    const foot=land.groundHeight((site.base+z)*s+x*c,(site.base+z)*c-x*s)-1;
    const height=yTop-foot;
    beam(x,(yTop+foot)*.5,z,.54,height,.64,0x766d59);
    beam(x,yTop,z,1.56,.42,.9,0x666e63);
  }
  box.dispose();
  const result=mergeGeometries(pieces);
  for(const geometry of pieces) geometry.dispose();
  return result;
}

const streamRings=11, streamSides=7;
function sandStream() {
  const geometry=new THREE.BufferGeometry(),indices=[];
  geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(streamRings*streamSides*3),3).setUsage(THREE.DynamicDrawUsage));
  for(let j=0;j<streamRings-1;j++)for(let k=0;k<streamSides;k++){
    const a=j*streamSides+k,b=j*streamSides+(k+1)%streamSides;
    indices.push(a,b,a+streamSides,b,b+streamSides,a+streamSides);
  }
  geometry.setIndex(indices);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshLambertMaterial({color:0xe2bd83,side:THREE.DoubleSide,flatShading:true}));
  mesh.name='倾倒砂石';mesh.frustumCulled=false;return mesh;
}

// A discharged windrow stays where it was tipped. As the bench reaches its
// finished grade it is spread into the permanent ground instead of popping off.
const rows=9, lanes=7;
function sandPile() {
  const geometry=new THREE.BufferGeometry(), index=[],colors=new Float32Array(rows*lanes*3);
  const tint=new THREE.Color();
  for(let j=0;j<rows;j++)for(let k=0;k<lanes;k++){
    const i=j*lanes+k;
    tint.setHex(0xcba56d).multiplyScalar(.91+.09*Math.sin(i*4.72)).toArray(colors,i*3);
    if(j<rows-1 && k<lanes-1)index.push(i,i+lanes,i+1,i+1,i+lanes,i+lanes+1);
  }
  geometry.setIndex(index);
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(rows*lanes*3),3).setUsage(THREE.DynamicDrawUsage));
  const mesh=new THREE.Mesh(geometry,new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true}));
  mesh.name='新卸的砂土堆';mesh.frustumCulled=false;mesh.receiveShadow=true;
  return mesh;
}

export class CityReclamation {
  constructor(landscape) {
    this.land=landscape;
    this.group=new THREE.Group();this.group.name='填海施工现场';this.group.visible=false;
    this.truck=createTruck();
    this.trestle=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshLambertMaterial({vertexColors:true}));
    this.trestle.name='临时卸料栈桥';this.trestle.receiveShadow=true;this.trestle.castShadow=true;
    this.stream=sandStream();this.pile=sandPile();
    this.gravel=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshLambertMaterial({color:0xc79558}),46);
    this.gravel.name='散落砂砾';this.gravel.frustumCulled=false;this.gravel.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.trestle,this.truck.group,this.stream,this.gravel,this.pile);
    this.origin=new THREE.Vector3();this.stone=new THREE.Object3D();this.completed=null;
  }

  update(completed, progress) {
    // The coast itself owns the continuous terrain. The legal wall, housing
    // sites and supplies only advance when Operations commits the project.
    this.land.setConstructionProgress(progress ?? 0);
    this.group.visible=progress!==null;
    if(progress===null){this.completed=null;return;}
    if(this.completed!==completed) {
      this.completed=completed;
      this.site=reclamationSite(completed);
      const {sector,angle,base}=this.site;
      this.crown=this.land.wallCrestY(sector);
      const dumpStation=p=>truckStation(cityCoast(completed+p).radius(angle)-base,p)+7;
      this.firstDeposit=dumpStation(.32);
      this.lastDeposit=dumpStation(.72);
      const old=this.trestle.geometry;
      this.trestle.geometry=buildTrestle(this.site,this.crown,this.land);old.dispose();
      this.group.position.set(base*Math.sin(angle),0,base*Math.cos(angle));this.group.rotation.y=angle;
    }
    const {angle,base}=this.site;
    const rim=this.land.constructionPoint(angle,1);
    const advance=Math.hypot(rim.x,rim.z)-base;
    const station=truckStation(advance,progress);
    const truck=this.truck.group;
    truck.position.set(0,deckY(this.crown,station)+.008,station);
    truck.rotation.order='YXZ';truck.rotation.set(-Math.atan(grade),Math.PI,0,'YXZ');
    const tilt=smooth(progress,.22,.44)*(1-smooth(progress,.72,.84));
    this.truck.setDump(tilt,1-smooth(progress,.32,.71));
    this.updatePile(progress);
    this.updateSand(progress);
  }

  updatePile(p) {
    const fill=smooth(p,.32,.72), size=Math.cbrt(fill)*(1-smooth(p,.79,1));
    const visible=size>.005;this.pile.visible=visible;
    if(!visible)return;
    const {angle,base}=this.site, c=Math.cos(angle),s=Math.sin(angle);
    const tail=this.firstDeposit, front=THREE.MathUtils.lerp(tail,this.lastDeposit,fill);
    this.pileShape={tail,front,size};
    const attr=this.pile.geometry.attributes.position;
    for(let j=0;j<rows;j++){
      const z=THREE.MathUtils.lerp(tail-3.2*size,front+3.2*size,j/(rows-1));
      const reach=z-THREE.MathUtils.clamp(z,tail,front);
      const width=Math.sqrt(Math.max(0,(3.2*size)**2-reach**2));
      for(let k=0;k<lanes;k++){
        const x=width*(2*k/(lanes-1)-1);
        const surface=this.land.groundHeight((base+z)*s+x*c,(base+z)*c-x*s);
        attr.setXYZ(j*lanes+k,x,surface+this.heapHeight(x,z)-.055,z);
      }
    }
    attr.needsUpdate=true;
  }

  heapHeight(x,z) {
    if(!this.pile.visible)return 0;
    const {tail,front,size}=this.pileShape;
    const along=z-THREE.MathUtils.clamp(z,tail,front);
    return 1.85*size*Math.max(0,1-Math.hypot(x,along)/(3.2*size));
  }

  updateSand(p) {
    const {group,bed,outlet}=this.truck;
    group.updateMatrix();bed.updateMatrix();
    const source=this.origin.copy(outlet.position).applyMatrix4(bed.matrix).applyMatrix4(group.matrix);
    const {angle,base}=this.site, sin=Math.sin(angle), cos=Math.cos(angle);
    // Ballistic centreline. Find where this stream meets the actual growing
    // mountainside, which can slope away below the outboard deck edge.
    const gravity=9.81, outward=1.5;
    const surface=t=>{
      const r=base+source.z+outward*t;
      return this.land.groundHeight(r*sin,r*cos)+this.heapHeight(0,source.z+outward*t);
    };
    const fall=t=>source.y-.75*t-.5*gravity*t*t;
    const head=smooth(p,.30,.36)*(1-smooth(p,.68,.735));
    this.stream.visible=this.gravel.visible=p>.30&&p<.83;
    if(!this.stream.visible)return;
    let lo=0,hi=Math.sqrt(2*Math.max(1,source.y+20)/gravity);
    for(let i=0;i<12;i++){const t=(lo+hi)*.5;if(fall(t)>surface(t))lo=t;else hi=t;}
    const duration=(lo+hi)*.5, start=smooth(p,.72,.82), end=smooth(p,.30,.405);
    const attr=this.stream.geometry.attributes.position;
    for(let j=0;j<streamRings;j++) {
      const fraction=THREE.MathUtils.lerp(start,end,j/(streamRings-1)),t=duration*fraction;
      const radius=(.31+.23*fraction)*Math.sqrt(Math.max(.015,head*(1-fraction)+fraction*(1-start)));
      for(let k=0;k<streamSides;k++){
        const a=2*Math.PI*k/streamSides;
        const width=radius*(1+.10*Math.sin(3*a-17*fraction+p*85));
        attr.setXYZ(j*streamSides+k,source.x+width*Math.cos(a),fall(t),source.z+outward*t+width*Math.sin(a));
      }
    }
    attr.needsUpdate=true;
    for(let i=0;i<this.gravel.count;i++){
      const f=(i*.61803398875+p*6)%1, q=start+(end-start)*f,t=q*duration;
      const spread=((i*.41421356237)%1-.5)*(.7+q*.7),r=.065+(i%5)*.018;
      this.stone.position.set(source.x+spread,fall(t),source.z+outward*t+Math.sin(i*5.1)*(.22+.45*q));
      this.stone.rotation.set(i+q*3,q*5,i*.7);this.stone.scale.set(r,r*1.2,r*.9);
      this.stone.updateMatrix();this.gravel.setMatrixAt(i,this.stone.matrix);
    }
    this.gravel.instanceMatrix.needsUpdate=true;
  }
}
