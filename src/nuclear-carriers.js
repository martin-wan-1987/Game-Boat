import * as THREE from 'three';
import {createNavalVessel,mesh,box,tube,rail} from './naval-vessels.js';
import {modelLabel,latticeMast,liferafts,gallery} from './model-fittings.js';
import {ringSolid,chamferPlan} from './solid.js';
import {flightFrame,flightWires} from './flight-deck.js';
import {insideOutline} from './deck-surface.js';

export function flightDeckEquipment(g,M,S){
  const operations=S.flightOperations;
  for(const e of operations.elevators){
    box(g,M.nonSkid,e.x,S.deckY+.035,e.z,e.length,.09,e.width);
    for(let x=e.x-e.length/2;x<=e.x+e.length/2;x+=3.5)tube(g,M.steel,[x,S.deckY-4.7,e.z],[x,S.deckY-.17,e.z+e.side*e.width*.4],.15);
    for(const side of [-1,1])box(g,M.dark,e.x+side*(e.length/2-.3),S.deckY+.095,e.z,.18,.06,e.width*.8);
  }
  for(const [a,b] of flightWires(operations))tube(g,M.steel,[a[0],S.deckY+.09,a[1]],[b[0],S.deckY+.09,b[1]],.065);
  if(operations.catapults)for(const axis of operations.launch){
    const f=flightFrame(axis);
    for(const offset of [-.25,.25])tube(g,M.steel,[axis.start[0]+f.normal[0]*offset,S.deckY+.035,axis.start[1]+f.normal[1]*offset],
      [axis.end[0]+f.normal[0]*offset,S.deckY+.035,axis.end[1]+f.normal[1]*offset],.045);
    for(let panel=-2;panel<=2;panel++){
      const x=f.start[0]-f.tangent[0]*5+f.normal[0]*panel*2,z=f.start[1]-f.tangent[1]*5+f.normal[1]*panel*2;
      const deflector=box(g,M.grey,x,S.deckY+.12,z,5,.16,1.88);deflector.rotation.y=-Math.atan2(f.tangent[1],f.tangent[0]);
      for(let k=-1;k<=1;k++)tube(g,M.steel,[x+k*1.4,S.deckY+.21,z-.65],[x+k*1.4,S.deckY+.21,z+.65],.035);
    }
  }
}

function carrierFittings(g,M,S,loft){
  flightDeckEquipment(g,M,S);
  carrierDeckSides(g,M,S,loft);
  for(const w of S.weapons){
    const [x,y,z]=w.position;
    const points=chamferPlan(x,z,8,6,1);
    mesh(g,ringSolid([{y:y-.55,points},{y:y,points}]).geometry,M.grey);
    rail(g,M.steel,[...points,points[0]],y,{height:.75});
  }
  // The working balcony sits outside the transom, below the flight deck.
  const stern=loft.point(0,.73,1),width=2*stern.z;
  gallery(g,M,{x:stern.x-1.35,y:stern.y,z:0,length:3.3,width});
  box(g,M.dark,stern.x-.13,stern.y+1.8,0,.25,3.6,width*.91);
  for(let bay=0;bay<=6;bay++){
    const z=(bay/6-.5)*width*.91;
    box(g,M.grey,stern.x-.53,stern.y+1.8,z,.84,3.6,.24);
    tube(g,M.steel,[stern.x,stern.y-1.55,z],[stern.x-2.9,stern.y-.24,z],.13);
  }
}

// Cross sections span the gap between the flight-deck perimeter and the hull.
// Each lift cuts a full-depth, open-ended recess out of that same shell.
function carrierDeckSides(g,M,S,loft){
  const Y=S.hullTopY, panels=new Map();
  function face(material,a,b,c,d,side){
    if(!panels.has(material))panels.set(material,[]);
    const p=panels.get(material),vertices=side>0?[a,b,c,c,b,d]:[c,b,a,d,b,c];
    for(const v of vertices)p.push(...v);
  }
  function section(x,side,lift){
    const hull=loft.point(x/S.length+.5,.68,side);
    const beam=S.deckHalfWidthAt(x,side);
    const inset=lift?Math.min(lift.width*.72,Math.max(0,beam-Math.abs(hull.z))):.5;
    const z=side*(beam-inset);
    return {rim:[x,Y,side*beam],wall:[x,Y,z],sill:[x,Y-4.1,z],hull:hull.toArray()};
  }
  for(const side of [-1,1]){
    const lifts=S.flightOperations.elevators.filter(e=>e.side===side);
    const stations=[...new Set([...S.deckOutline.map(([x])=>x),...S.hullStations.map(([t])=>(t-.5)*S.length),
      ...lifts.flatMap(e=>[e.x-e.length/2,e.x+e.length/2])])].sort((a,b)=>a-b);
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i],mid=(a+b)/2;
      const lift=lifts.find(e=>Math.abs(mid-e.x)<e.length*.5);
      const p=section(a,side,lift),q=section(b,side,lift);
      face(lift?M.dark:M.grey,p.wall,p.sill,q.wall,q.sill,side);
      face(M.grey,p.sill,p.hull,q.sill,q.hull,side);
      if(lift)continue;
      const railLine=[p.rim,q.rim].map(([x,,z])=>[x,z+side*.25]);
      rail(g,M.steel,railLine,Y+.06,{spacing:4.6,height:.68});
      // Pod cradles follow the same local tangent as their gallery.
      if(b-a>13){
        const count=Math.max(2,Math.floor((b-a)/6));
        const podBank=new THREE.Group();
        podBank.position.set(mid,Y-.43,(p.rim[2]+q.rim[2])/2+side*.51);
        podBank.rotation.y=-Math.atan2(q.rim[2]-p.rim[2],b-a);
        liferafts(podBank,M,{x:0,y:0,z:0,count,spacing:2.3});g.add(podBank);
      }
    }
    for(const lift of lifts)for(const end of [-1,1]){
      const x=lift.x+end*lift.length/2,p=section(x,side,lift),q=section(x,side,null);
      face(M.grey,p.wall,p.sill,q.wall,q.sill,side*end);
      face(M.grey,p.sill,p.hull,q.sill,q.hull,side*end);
    }
  }
  for(const end of [-1,1]){
    const x=end*S.length/2, port=section(x,-1),starboard=section(x,1);
    // Only bridge the actual overhang; the hull loft already closes the centre.
    for(const cross of [port,starboard]){
      const inner=[x,Y,cross.hull[2]];
      const innerSill=[x,cross.sill[1],cross.hull[2]];
      const outward=-end*Math.sign(cross.rim[2]);
      face(M.grey,inner,innerSill,cross.wall,cross.sill,outward);
      face(M.grey,innerSill,cross.hull,cross.sill,cross.hull,outward);
    }
  }
  for(const [material,vertices] of panels){
    const geo=new THREE.BufferGeometry(),uv=[];
    for(let j=0;j<vertices.length;j+=3)uv.push(vertices[j]/14,vertices[j+1]/7);
    geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.computeVertexNormals();mesh(g,geo,material);
  }
}

function bridgeGlazing(g,M,S){
  const vertices=[],uv=[];
  for(const h of S.houses.slice(1)){
    // Parallel offsets of a 45-degree chamfer keep the glass, sill and
    // gallery on the same eight wall faces as each tier changes section.
    const section=(y,outset)=>{
      const t=THREE.MathUtils.clamp((y-h.y0)/(h.y1-h.y0),0,1);
      const length=THREE.MathUtils.lerp(h.l0,h.l1,t),width=THREE.MathUtils.lerp(h.w0,h.w1,t);
      return {y,points:chamferPlan(h.x,h.z,length+2*outset,width+2*outset,h.corner+(2-Math.SQRT2)*outset)};
    };
    const sillY=h.y1-2.02,headY=h.y1-.38;
    const sill=section(sillY,1.25),brow=section(h.y1+.08,1.55);
    mesh(g,ringSolid([section(sillY-.80,0),section(sillY-.28,1.25),sill]).geometry,M.grey);
    mesh(g,ringSolid([section(headY,1.55),brow]).geometry,M.grey);
    rail(g,M.steel,brow.points.slice(2,6),brow.y,{height:.88});
    const glass=[section(sillY,.06),section(headY,.06)];
    for(let i=0;i<sill.points.length;i++){
      const next=(i+1)%sill.points.length;
      const [a,b]=[glass[0].points[i],glass[0].points[next]];
      const span=Math.hypot(b[0]-a[0],b[1]-a[1]),bays=Math.ceil(span/1.8);
      // Leave the painted house visible between adjacent panes as a mullion.
      for(let bay=0;bay<bays;bay++){
        const left=bay/bays+.09/span,right=(bay+1)/bays-.09/span;
        for(const [u,row] of [[left,0],[right,0],[left,1],[left,1],[right,0],[right,1]]){
          const {y,points}=glass[row],a=points[i],b=points[next];
          vertices.push(THREE.MathUtils.lerp(a[0],b[0],u),y,THREE.MathUtils.lerp(a[1],b[1],u));
          uv.push(u,row);
        }
      }
    }
  }
  const panes=new THREE.BufferGeometry();
  panes.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  panes.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  panes.computeVertexNormals();mesh(g,panes,M.glass);
}
function carrierDetails(g,M,S){
  const ix=S.islandX,iz=S.superstructure.z,roof=S.bridgeRoof.y;
  const base=S.houses[0];
  gallery(g,M,{x:base.x,y:base.y1+.13,z:base.z-base.w1/2-1.1,length:base.l1*.86,width:1.6});
  const shoulder=S.houses[1],numberY=shoulder.y0+(shoulder.y1-shoulder.y0)*.36;
  const halfWidth=THREE.MathUtils.lerp(shoulder.w0,shoulder.w1,.36)*.5;
  for(const side of [-1,1]){
    const label=modelLabel(g,S.number,shoulder.x+3,numberY,iz+side*(halfWidth+.09),18,5.5,side<0?Math.PI:0);
    label.rotation.order='YXZ';
    label.rotateX(-Math.atan2(shoulder.w0-shoulder.w1,2*(shoulder.y1-shoulder.y0)));
  }
  for(const [x,z,r] of S.domes){
    // Bridge platforms carry the radomes even where the upper house steps in.
    const baseX=THREE.MathUtils.clamp(ix+x,S.bridgeRoof.x-S.bridgeRoof.length*.43,S.bridgeRoof.x+S.bridgeRoof.length*.43);
    const baseZ=THREE.MathUtils.clamp(iz+z,iz-S.bridgeRoof.width*.43,iz+S.bridgeRoof.width*.43);
    const pad=chamferPlan((ix+x+baseX)/2,(iz+z+baseZ)/2,Math.abs(ix+x-baseX)+2*r,Math.abs(iz+z-baseZ)+2*r,.28);
    mesh(g,ringSolid([{y:roof-.34,points:pad},{y:roof,points:pad}]).geometry,M.grey);
    mesh(g,new THREE.CylinderGeometry(r*.8,r*.9,1.1,18),M.white,ix+x,roof+.55,iz+z);
    mesh(g,new THREE.SphereGeometry(r,24,16),M.white,ix+x,roof+1.45,iz+z);
  }
  for(const side of [-1,1]){
    const x=S.bridgeRoof.x+side*S.bridgeRoof.length*.33;
    box(g,M.grey,x,roof+1.3,iz,4.5,2.6,4.0);box(g,M.dark,x,roof+2.61,iz,3.8,.07,3.3);
    for(let y=0;y<2;y+=.3)box(g,M.dark,x,roof+.4+y,iz+2.02,3.6,.055,.03);
  }
  let spin;
  if(S.radar==='integrated'){
    const bottom=roof+2,height=S.mastHeight,mastRise=height*.62;
    mesh(g,ringSolid([{y:roof,points:chamferPlan(ix-3,iz,8.7,7.6,1.4)},
      {y:bottom,points:chamferPlan(ix-3,iz,8,7,1.3)},
      {y:bottom+mastRise,points:chamferPlan(ix-4,iz,4,3.6,.7)}]).geometry,M.grey);
    const panelY=roof+8,t=(panelY-bottom)/mastRise,cx=ix-3-t;
    for(const side of [-1,1]){
      box(g,M.glass,cx,panelY,iz+side*(3.5-1.7*t+.07),3.1,3.2,.12).rotation.x=-side*Math.atan2(1.7,mastRise);
      box(g,M.glass,cx+side*(4-2*t+.07),panelY,iz,.12,3.2,3.1).rotation.z=Math.atan2(1+2*side,mastRise);
    }
    spin=latticeMast(g,M,{x:ix-4,y:bottom+height*.6,z:iz,height:height*.4,width:3.0,radarWidth:3.5});
  }else spin=latticeMast(g,M,{x:ix-5,y:roof,z:iz,height:S.mastHeight,width:7.2,radarWidth:8.5});
  for(const [i,span] of S.yardSpans.entries()){
    const y=roof+S.mastHeight*(.50+i*.25);box(g,M.grey,ix-5,y,iz,1.5,.3,span);
    for(const side of [-1,1])for(let z=3;z<span/2;z+=2.2)tube(g,M.dark,[ix-5,y,iz+side*z],[ix-5,y+2,iz+side*z],.055);
  }
  // A separate SPS-48 panel sits forward on Nimitz; Ford carries integrated
  // fixed arrays. The aft move/three lifts/three wires are in its own layout.
  if(S.family==='nimitz'){
    const x=ix+15;
    const support=S.houses.reduce((y,h)=>insideOutline(h.rings.at(-1).points,x,iz)?Math.max(y,h.y1):y,S.deckY);
    const panel=box(g,M.grey,x,roof+6,iz,4.8,6,.4);panel.rotation.z=-.15;
    tube(g,M.steel,[x,support,iz],[x,roof+3,iz],.32);
    for(let y=-2.5;y<2.6;y+=.5)box(g,M.steel,x,roof+6+y,iz+.24,4.6,.045,.035);
  }
  for(const side of [-1,1])for(const end of [-1,1]){
    const x=S.bridgeRoof.x+end*S.bridgeRoof.length*.34,z=iz+side*S.bridgeRoof.width*.43;
    tube(g,M.steel,[x,roof,z],[x,roof+5,z],.07);
  }
  return {spin};
}
export const createNuclearCarrier=(spec,options)=>createNavalVessel(spec,{...options,decorate:carrierDetails,fittings:carrierFittings,glazing:bridgeGlazing});
