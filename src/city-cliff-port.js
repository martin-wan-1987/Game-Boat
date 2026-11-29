import * as THREE from 'three';

const steel=0x586968, zinc=0x9aa5a1, ochre=0xb58547, concrete=0xa19d88;
const rope=0x38494b, rail=0xdeb673, freight=0xb16d50, cabinDrop=6.9, trackOffset=2.4;
const cube=new THREE.BoxGeometry(1,1,1), metal=new THREE.MeshLambertMaterial();

// Towers, cabins, cables and bridge members each use the same coloured steel sections.
function sections() {
  const items=[], up=new THREE.Vector3(0,1,0), rotation=new THREE.Quaternion();
  function member(center,scale,orientation,color) {
    items.push([new THREE.Matrix4().compose(center,orientation,scale),new THREE.Color(color)]);
  }
  function box(center,w,h,d,heading,color) {
    member(center,new THREE.Vector3(w,h,d),rotation.setFromAxisAngle(up,heading),color);
  }
  function beam(a,b,w,d,color) {
    const axis=new THREE.Vector3().subVectors(b,a), length=axis.length();
    rotation.setFromUnitVectors(up,axis.divideScalar(length));
    member(new THREE.Vector3().addVectors(a,b).multiplyScalar(.5),new THREE.Vector3(w,length,d),rotation,color);
  }
  function mesh(name) {
    const mesh=new THREE.InstancedMesh(cube,metal,items.length);
    items.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color);});
    mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;mesh.computeBoundingSphere();
    return mesh;
  }
  return {box,beam,mesh};
}

function cargoCarrier(color) {
  const parts=sections(), V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const add=(x,y,z,w,h,d,color)=>parts.box(V(x,y,z),w,h,d,0,color);
  add(0,-cabinDrop+.18,0,3,.36,4.6,zinc);
  add(0,-cabinDrop+1.38,0,2.65,2.16,4.18,color);
  add(0,-cabinDrop+2.49,0,2.9,.16,4.40,0xd9c59a);
  for(const x of [-1.36,1.36]) for(const z of [-1.60,-.63,.63,1.60])
    add(x,-cabinDrop+1.39,z,.11,2.1,.13,ochre);
  add(0,-.10,0,.72,.53,.92,rope);
  for(const z of [-1.45,1.45]) for(const x of [-1.18,1.18])
    parts.beam(V(x,-cabinDrop+2.50,z),V(0,-.29,0),.16,.16,ochre);
  return parts.mesh('悬挂式集装货斗');
}

export function makeCliffTransfer({dock,upper,groundHeight,wallTop,wallPoint}) {
  const group=new THREE.Group();group.name='西港双线货运索道';
  const start=new THREE.Vector3(dock.x-35*Math.sin(dock.heading),0,dock.z-35*Math.cos(dock.heading));
  const line=new THREE.Vector3(upper.x-start.x,0,upper.z-start.z);
  const length=line.length(), forward=line.divideScalar(length);
  const side=new THREE.Vector3(forward.z,0,-forward.x), yaw=Math.atan2(forward.x,forward.z);
  const along=(s,y,offset=0)=>new THREE.Vector3(start.x+s*forward.x+offset*side.x,y,start.z+s*forward.z+offset*side.z);
  const wallS=(wallPoint.x-start.x)*forward.x+(wallPoint.z-start.z)*forward.z;
  const ground=(s,u)=>{const p=along(s,0,u);return groundHeight(p.x,p.z);};

  // Sample the whole cabin footprint, including the front and rear on a steep grade.
  // At the sea wall the required obstacle envelope includes its full-height handrail.
  function obstacle(s) {
    let y=-Infinity;
    for(const ds of [-2.4,0,2.4]) for(const u of [-4.1,0,4.1]) y=Math.max(y,ground(s+ds,u));
    if(Math.abs(s-wallS)<8.4) y=Math.max(y,wallTop);
    return y;
  }

  const spanCount=Math.ceil(length/45), anchors=[];
  for(let i=0;i<=spanCount;i++) {
    const s=i*length/spanCount;
    if(i!==0 && i!==spanCount && Math.abs(s-wallS)<10) continue;
    const platform=i===0?3.65:i===spanCount?upper.y:ground(s,0);
    anchors.push({s,y:Math.max(platform+9,obstacle(s)+cabinDrop+2.8),lift:0});
  }
  // Each span sags below its straight chord. Raise its tower heads by the
  // largest sampled deficit so even the bottom of a loaded carrier clears.
  const sag=span=>.019*span;
  for(let i=0;i<anchors.length-1;i++) {
    const a=anchors[i], b=anchors[i+1], span=b.s-a.s, steps=Math.ceil(span/.75);
    for(let j=1;j<steps;j++) {
      const t=j/steps, y=THREE.MathUtils.lerp(a.y,b.y,t)-sag(span)*4*t*(1-t);
      const missing=obstacle(a.s+t*span)+cabinDrop+2.8-y;
      if(i===0) b.lift=Math.max(b.lift,missing/t);
      else {a.lift=Math.max(a.lift,missing);b.lift=Math.max(b.lift,missing);}
    }
  }
  anchors.forEach(a=>{a.y+=a.lift;});
  function ropePoint(s,u) {
    let i=1;
    while(i<anchors.length-1 && anchors[i].s<s)i++;
    const a=anchors[i-1], b=anchors[i], span=b.s-a.s, t=(s-a.s)/span;
    return along(s,THREE.MathUtils.lerp(a.y,b.y,t)-sag(span)*4*t*(1-t),u);
  }

  const structure=sections(), {box,beam}=structure;
  const shiftY=(p,y)=>p.clone().addScaledVector(new THREE.Vector3(0,1,0),y);
  let arclength=0;
  const route=[{s:0,length:0}];
  for(let i=1;i<anchors.length;i++) {
    const a=anchors[i-1],b=anchors[i], steps=Math.ceil((b.s-a.s)/5);
    for(let j=1;j<=steps;j++) {
      const prev=route.at(-1).s, next=THREE.MathUtils.lerp(a.s,b.s,j/steps);
      for(const u of [-trackOffset,trackOffset]) {
        const p=ropePoint(prev,u),q=ropePoint(next,u);
        beam(p,q,.27,.27,rope);
        beam(shiftY(p,.51),shiftY(q,.51),.14,.14,zinc);
      }
      arclength+=ropePoint(prev,0).distanceTo(ropePoint(next,0));
      route.push({s:next,length:arclength});
    }
  }

  for(const [index,a] of anchors.entries()) {
    const terminal=index===0 || index===anchors.length-1;
    const cross=a.y+.75, half=4.8, top=along(a.s,cross,0);
    box(top,11.2,.65,1.1,yaw,ochre);
    for(const u of [-half,half]) for(const ds of [-1.85,1.85]) {
      const footY=index===0?3.65:ground(a.s+ds,u);
      const foot=along(a.s+ds,footY-.45,u), head=along(a.s+ds*.36,cross,u);
      box(shiftY(foot,.12),1.72,1.64,1.82,yaw,concrete);
      beam(foot,head,.47,.50,steel);
      if(ds<0) {
        const other=along(a.s-ds,footY,u), bays=Math.max(1,Math.round((cross-footY)/8));
        for(let j=0;j<bays;j++) {
          const p=foot.clone().lerp(head,j/bays), q=other.clone().lerp(along(a.s-ds*.36,cross,u),(j+1)/bays);
          beam(p,q,.20,.20,zinc);
        }
      }
    }
    const bracketFloor=terminal&&index===0?3.65:Math.max(ground(a.s,-half),ground(a.s,half));
    const braceLevels=Math.floor((a.y-cabinDrop-4-bracketFloor)/5.6);
    for(let tier=0;tier<braceLevels;tier++) {
      const low=bracketFloor+1+tier*5.6, high=low+5.6;
      for(const u of [-half,half]) {
        beam(along(a.s,low,u),along(a.s,high,-u),.24,.24,steel);
        const rung=y=>{
          const ends=[-1.85,1.85].map(ds=>{
            const foot=index===0?3.65:ground(a.s+ds,u);
            return along(a.s+ds*(1-.64*(y-foot)/(cross-foot)),y,u);
          });
          beam(ends[0],ends[1],.24,.26,steel);
        };
        if(tier===0) rung(low);
        rung(high);
      }
      beam(along(a.s,high,-half),along(a.s,high,half),.31,.33,zinc);
    }
    for(const u of [-trackOffset,trackOffset]) box(along(a.s,a.y+.38,u),.74,.48,2.24,yaw,steel);
    if(!terminal) continue;
    const deck=a.y-cabinDrop-.05, foot=index===0?3.65:upper.y;
    // A freight lift at the upper station transfers the raised unloading floor to road level.
    const inward=index===0?1:-1, bay=a.s-inward*3.15;
    box(along(bay-inward*1.15,deck-.21,0),9.6,.44,3.6,yaw,concrete);
    for(const u of [-4.55,4.55]) {
      box(along(bay,deck-.20,u),.85,.42,5.5,yaw,concrete);
      box(along(bay,deck+3.0,u),.38,6.0,5.5,yaw,steel);
      box(along(bay,deck+4.75,u),.45,1.15,4.45,yaw,0x81a2a0);
    }
    box(along(bay,deck+6.1,0),10.0,.53,6.25,yaw,0x73867e);
    const lift=along(bay,0,0);
    for(const u of [-2.5,2.5]) for(const ds of [-2.25,2.25]) {
      const bottom=index===0?foot:ground(bay+ds,u);
      beam(along(bay+ds,bottom-.4,u),along(bay+ds,deck,u),.38,.40,steel);
    }
    const shaft=bay-inward*1.45;
    lift.addScaledVector(forward,-inward*1.45);lift.y=(deck+foot)/2;
    box(lift,3.92,Math.max(.45,deck-foot),3.96,yaw,0x7a8380);
    for(let y=foot+4.5;y<deck;y+=4.5) {
      box(along(shaft,y,0),4.13,.26,4.15,yaw,zinc);
      box(along(shaft,y-.85,1.98),.10,1.10,2.6,yaw,0x4d6567);
    }
    box(along(shaft,foot+1.28,2),.26,2.55,2.86,yaw,zinc);
    box(along(shaft,deck+6.65,0),3.25,.60,2.6,yaw,0x829791);
    for(const u of [-1,1]) box(along(shaft,deck+7.02,u),.50,.17,1.95,yaw,steel);
  }

  // An open maintenance truss spans a gully between neighbouring trestles.
  const mid=Math.floor((anchors.length-1)/2), a=anchors[mid], b=anchors[mid+1];
  const steps=Math.ceil((b.s-a.s)/4.3);
  for(let j=0;j<steps;j++) {
    const s0=THREE.MathUtils.lerp(a.s,b.s,j/steps), s1=THREE.MathUtils.lerp(a.s,b.s,(j+1)/steps);
    for(const u of [4.55,5.95]) {
      const p=shiftY(ropePoint(s0,u),-4.9), q=shiftY(ropePoint(s1,u),-4.9);
      beam(p,q,.20,.21,steel);beam(shiftY(p,1.7),shiftY(q,1.7),.21,.20,steel);
      beam(p,shiftY(q,1.7),.17,.17,ochre);beam(q,shiftY(q,1.7),.15,.15,zinc);
    }
    beam(shiftY(ropePoint(s1,4.55),-4.8),shiftY(ropePoint(s1,5.95),-4.8),.23,.25,steel);
  }
  for(const anchor of [a,b])
    beam(along(anchor.s,anchor.y+.74,4.76),shiftY(ropePoint(anchor.s,5.95),-4.9),.40,.42,steel);
  group.add(structure.mesh('机房、索塔、山沟检修桁架与双承索'));
  const cabins=[cargoCarrier(freight),cargoCarrier(0x809380)];
  group.add(...cabins);
  const cableCycle=Math.PI*arclength/4.2;
  group.setTime=time=>{
    const f=(1-Math.cos(time*2*Math.PI/cableCycle))/2;
    for(const [i,car] of cabins.entries()) {
      const distance=(i===0?f:1-f)*arclength;
      let j=1;while(j<route.length-1 && route[j].length<distance)j++;
      const a=route[j-1],b=route[j];
      const s=THREE.MathUtils.lerp(a.s,b.s,(distance-a.length)/(b.length-a.length));
      car.position.copy(ropePoint(s,(2*i-1)*trackOffset));car.rotation.y=yaw;
    }
  };
  group.setTime(0);
  return group;
}
