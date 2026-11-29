import * as THREE from 'three';
import {mesh,box,tube,rail} from './naval-vessels.js';
import {ringSolid,chamferPlan} from './solid.js';
import {deckHeightAt} from './deck-surface.js';
import {bakeStatic} from './mesh-bake.js';
import {flightDeckEquipment} from './nuclear-carriers.js';

function plate(group,material,bottom,top,y0,y1) {
  mesh(group,ringSolid([{y:y0,points:bottom},{y:y1,points:top}]).geometry,material);
}

function surfaceGeometry(S,points,indices) {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(points.flatMap(([x,,z])=>[
    .5+x/S.length,.5+z/(2*S.deckHalfWidth)]),2));
  geo.setIndex(indices);geo.computeVertexNormals();return geo;
}

function ribbonGeometry(S,pairs,reverse=false) {
  const indices=[];
  for(let i=0;i<pairs.length-1;i++){
    const a=2*i;
    indices.push(...(reverse?[a,a+2,a+1,a+1,a+2,a+3]:[a,a+1,a+2,a+1,a+3,a+2]));
  }
  return surfaceGeometry(S,pairs.flat(),indices);
}

function ribbon(group,material,S,pairs,reverse=false) {
  mesh(group,ribbonGeometry(S,pairs,reverse),material);
}

function deckEdge(S,x,side) {
  return [x,deckHeightAt(S,x),side*S.deckHalfWidthAt(x,side)];
}

// The deck lip and sill fair into the stem as the walking surface rises.
function sideSection(S,loft,x,side) {
  const top=deckEdge(S,x,side),rise=top[1]-S.deckY;
  // As the deck lifts clear of the bow, land the fairing on the hull
  // shoulder. The exposed bow keeps the original topside paint and number.
  const shoulder=THREE.MathUtils.smoothstep(x,S.ramp.start,(S.ramp.start+S.length/2)/2);
  const hullLevel=.70+.25*shoulder;
  const hull=loft.point(x/S.length+.5,hullLevel,side).toArray();
  const lip=[x,S.hullTopY+rise,top[2]];
  const overhang=Math.abs(top[2]-hull[2]);
  const inset=overhang*.075+Math.min(rise*1.24,overhang*.54);
  const sillDrop=Math.min(2.85+rise*.36,(lip[1]-hull[1])*.72);
  const sill=[x-rise*.54,lip[1]-sillDrop,top[2]-side*inset];
  return {top,lip,sill,hull,hullLevel};
}

function galleryZones(S,side) {
  // Continuous shelves visible in the photos, broken by the actual lifts.
  const spans=side<0?[[-131,-94],[-68,-18],[-9,49],[63,88]]:[[-135,88]];
  const lifts=S.flightOperations.elevators.filter(e=>e.side===side).map(e=>({
    start:e.x-e.length/2,end:e.x+e.length/2,depth:e.width*.64,lift:true
  }));
  const breaks=[...new Set([...spans.flat(),...lifts.flatMap(z=>[z.start,z.end])])].sort((a,b)=>a-b);
  const zones=[...lifts];
  for(let i=1;i<breaks.length;i++){
    const a=breaks[i-1],b=breaks[i],mid=(a+b)/2;
    if(spans.some(([from,to])=>from<mid&&mid<to)&&!lifts.some(z=>z.start<mid&&mid<z.end)){
      zones.push({start:a+1.15,end:b-1.15,depth:3.45,lift:false});
    }
  }
  return zones;
}

function recessedWall(p,side,zone) {
  const inset=Math.min(zone.depth,Math.abs(p.sill[2]-p.hull[2])*.80);
  const z=p.sill[2]-side*inset;
  return [[p.lip[0],p.lip[1],z],[p.sill[0],p.sill[1],z]];
}

function galleryFittings(g,M,S,zone,side,section) {
  const span=zone.end-zone.start,bays=Math.ceil(span/10);
  const edges=Array.from({length:bays+1},(_,i)=>zone.start+span*i/bays);
  const corners=S.deckOutline.map(([x])=>x).filter(x=>x>zone.start&&x<zone.end);
  const path=[...new Set([...edges,...corners])].sort((a,b)=>a-b);
  const floor=x=>section(x).sill;
  for(let i=1;i<path.length;i++){
    const a=floor(path[i-1]),b=floor(path[i]);
    const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
    for(const h of [.48,.92]){
      const bar=box(g,M.steel,(a[0]+b[0])/2,a[1]+h,(a[2]+b[2])/2,length,.085,.11);
      bar.rotation.y=-Math.atan2(b[2]-a[2],b[0]-a[0]);
    }
  }
  for(const x of edges.slice(1,-1)){
    const {sill,lip}=section(x),low=new THREE.Vector3(...sill),high=new THREE.Vector3(...lip);
    high.z-=side*.26;
    const delta=high.clone().sub(low);
    const post=box(g,M.grey,...low.lerp(high,.5).toArray(),.42,delta.length(),.35);
    post.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  }
  for(let i=0;i<bays;i+=3){
    const x=(edges[i]+edges[i+1])/2,a=floor(x-1),b=floor(x+1),p=floor(x);
    const rack=new THREE.Group();rack.position.set(x,p[1]+.64,p[2]-side*.63);
    rack.rotation.y=-Math.atan2(b[2]-a[2],b[0]-a[0]);g.add(rack);
    mesh(rack,new THREE.CapsuleGeometry(.42,2.55,3,8),M.white).rotation.z=Math.PI/2;
    for(const dx of [-.88,.88]){
      box(rack,M.steel,dx,-.47,0,.22,.34,.92);
      mesh(rack,new THREE.CylinderGeometry(.437,.437,.13,12),M.steel,dx,0,0).rotation.z=Math.PI/2;
    }
  }
}

function closeDeckEnds(g,M,S,loft) {
  for(const sign of [-1,1]){
    const t=(sign+1)/2,x=sign*S.length/2;
    const sections=[-1,1].map(side=>sideSection(S,loft,x,side));
    ribbon(g,M.grey,S,sections.map(p=>[p.top,p.lip]),sign>0);
    const crowns=[-1,1].map(side=>loft.point(t,1,side).toArray());
    if(sign>0){
      ribbon(g,M.grey,S,sections.map(p=>[p.lip,p.sill]),true);
      ribbon(g,M.grey,S,sections.map((p,i)=>[p.sill,crowns[i]]),true);
    }
    for(const [i,side] of [-1,1].entries()){
      const p=sections[i],c=crowns[i];
      let inner=c;
      if(sign<0){
        const u=THREE.MathUtils.lerp(p.hullLevel,1,(p.sill[1]-p.hull[1])/(c[1]-p.hull[1]));
        inner=loft.point(t,u,side).toArray();
        const front=[[c,inner],[p.lip,p.sill]];
        const back=front.map(pair=>pair.map(([px,y,z])=>[px+1.35,y,z]));
        ribbon(g,M.dark,S,back,side<0);
        for(const j of [0,1]){
          ribbon(g,M.grey,S,front.map((pair,k)=>[pair[j],back[k][j]]),(j===1)!==(side<0));
          ribbon(g,M.grey,S,[front[j],back[j]],(j===1)!==(side<0));
        }
        for(let j=1;j<4;j++){
          const z=THREE.MathUtils.lerp(inner[2],p.sill[2],j/4);
          box(g,M.grey,x+.19,(inner[1]+c[1])/2,z,.40,c[1]-inner[1],.52);
        }
      }
      const points=[p.hull,p.sill,inner];
      // Wind the sloped end triangle toward the relevant end of the ship.
      const crossX=(p.sill[1]-p.hull[1])*(inner[2]-p.hull[2])-(p.sill[2]-p.hull[2])*(inner[1]-p.hull[1]);
      mesh(g,surfaceGeometry(S,points,sign*crossX>0?[0,1,2]:[0,2,1]),M.grey);
    }
  }
}

export function liaoningGalleries(g,M,S,loft) {
  const end=S.length/2;
  const xs=[...new Set([...S.deckOutline.map(([x])=>x),...S.hullStations.map(([t])=>(t-.5)*S.length),
    ...Array.from({length:49},(_,i)=>-end+i*S.length/48),
    ...Array.from({length:25},(_,i)=>S.ramp.start+(end-S.ramp.start)*i/24)])].sort((a,b)=>a-b);
  // Resurface the builder's working deck, retaining its shared markings. The
  // level deck and ski-jump are a single skin, including at the tangent point.
  const deck=g.children.find(part=>part.material===M.deck);
  deck.geometry.dispose();
  deck.geometry=ribbonGeometry(S,xs.map(x=>[-1,1].map(side=>deckEdge(S,x,side))));
  for(const side of [-1,1]){
    const zones=galleryZones(S,side);
    const stations=[...new Set([...xs,...zones.flatMap(z=>[z.start,z.end])])].sort((a,b)=>a-b);
    const section=x=>sideSection(S,loft,x,side);
    const strip=(material,pairs)=>ribbon(g,material,S,pairs,side<0);
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i],mid=(a+b)/2;
      const zone=zones.find(z=>z.start<mid&&mid<z.end),sections=[section(a),section(b)];
      strip(M.grey,sections.map(p=>[p.top,p.lip]));
      strip(M.grey,sections.map(p=>[p.sill,p.hull]));
      if(zone){
        const rear=sections.map(p=>recessedWall(p,side,zone));
        strip(M.grey,sections.map((p,j)=>[p.lip,rear[j][0]]));
        strip(zone.lift?M.nonSkid:M.dark,rear);
        strip(M.nonSkid,sections.map((p,j)=>[rear[j][1],p.sill]));
      }else{
        strip(M.grey,sections.map(p=>[p.lip,p.sill]));
      }
    }
    for(const zone of zones){
      for(const x of [zone.start,zone.end]){
        const p=section(x),rear=recessedWall(p,side,zone);
        ribbon(g,M.grey,S,[[p.lip,p.sill],rear],(x===zone.end)!==(side<0));
      }
      if(!zone.lift)galleryFittings(g,M,S,zone,side,section);
    }
  }
  closeDeckEnds(g,M,S,loft);
}

function islandFootprint(h,y,overhang=0) {
  const [lower,upper]=h.rings;
  const t=(y-lower.y)/(upper.y-lower.y);
  return lower.points.map(([x,z],i)=>{
    const [tx,tz]=upper.points[i];
    return [THREE.MathUtils.lerp(x,tx,t)+Math.sign(x-h.x)*overhang,
      THREE.MathUtils.lerp(z,tz,t)+Math.sign(z-h.z)*overhang];
  });
}

// Runs are fractions of the house's longitudinal extent. Each pane has four
// corners on its actual facet, including the return around the bridge wings.
function islandOpenings(g,material,S,h,y0,y1,pitch,fill,runs) {
  const bottom=islandFootprint(h,y0,.035),top=islandFootprint(h,y1,.035);
  const minX=Math.min(...top.map(p=>p[0])),maxX=Math.max(...top.map(p=>p[0]));
  for(let i=0;i<top.length;i++){
    const next=(i+1)%top.length;
    const a=top[i],b=top[next];
    const bays=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/pitch));
    const point=(ring,y,u)=>[THREE.MathUtils.lerp(ring[i][0],ring[next][0],u),y,
      THREE.MathUtils.lerp(ring[i][1],ring[next][1],u)];
    for(let j=0;j<bays;j++){
      const x=(THREE.MathUtils.lerp(a[0],b[0],(j+.5)/bays)-minX)/(maxX-minX);
      if(!runs.some(([from,to])=>from<=x&&x<=to))continue;
      const edges=[(j+.5-fill*.5)/bays,(j+.5+fill*.5)/bays];
      ribbon(g,material,S,edges.map(u=>[point(top,y1,u),point(bottom,y0,u)]));
    }
  }
}

function bridgeCap(g,M,plan,bottom,top) {
  const shell=ringSolid([{y:bottom,points:plan},{y:top,points:plan}]).geometry;
  const tread=[],fascia=[],indices=shell.index.array;
  // The upper ring follows the lower ring in ringSolid's vertex array.
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    const faces=Math.min(a,b,c)>=plan.length?tread:fascia;
    faces.push(a,b,c);
  }
  const roof=shell.clone();
  roof.setIndex(tread);roof.computeVertexNormals();
  shell.setIndex(fascia);
  mesh(g,roof,M.nonSkid);
  mesh(g,shell,M.grey);
}

function bridgeBand(g,M,S,h,{height,pitch,brow,runs}) {
  const roof=h.rings[1].y,head=roof-.30,sill=head-height;
  islandOpenings(g,M.glass,S,h,sill,head,pitch,.89,runs);
  const cap=islandFootprint(h,roof,brow),base=islandFootprint(h,sill,brow*.70);
  bridgeCap(g,M,cap,head,roof+.06);
  plate(g,M.grey,base,base,sill-.23,sill);
}

export function liaoningIsland(g,M,S) {
  const [foundation,bridge,upper]=S.houses;
  islandOpenings(g,M.glass,S,foundation,foundation.y1-2.15,foundation.y1-1.44,
    4.25,.27,[[.04,.22],[.42,.64],[.78,.94]]);
  bridgeBand(g,M,S,bridge,{height:1.35,pitch:2.4,brow:.88,runs:[[0,.22],[.46,1]]});
  bridgeBand(g,M,S,upper,{height:1.12,pitch:1.85,brow:.60,runs:[[0,.12],[.50,1]]});
  for(let row=0;row<4;row++){
    const y=upper.y0+1.35+row*.35;
    islandOpenings(g,M.dark,S,upper,y,y+.17,4.2,.91,[[.11,.38]]);
  }

  // A shorter lookout occupies the forward terrace. Both ends derive from
  // the exposed roof span between the upper house and the navigating bridge.
  const upperBow=Math.max(...upper.rings[0].points.map(p=>p[0]));
  const bridgeBow=Math.max(...bridge.rings[1].points.map(p=>p[0]));
  const fore=bridgeBow-2.4,aft=THREE.MathUtils.lerp(upperBow,fore,.34);
  const cx=(aft+fore)/2,cz=bridge.z,length=fore-aft,baseY=bridge.y1+.06;
  const lookout={x:cx,z:cz,rings:[
    {y:baseY,points:chamferPlan(cx,cz,length,bridge.w1*.81,2.8)},
    {y:baseY+3.05,points:chamferPlan(cx+.4,cz,length-1.4,bridge.w1*.73,2.4)},
  ]};
  mesh(g,ringSolid(lookout.rings).geometry,M.grey);
  bridgeBand(g,M,S,lookout,{height:1.16,pitch:2.15,brow:.71,runs:[[.21,1]]});
  for(const side of [-1,1]){
    const z=bridge.z+side*(bridge.w1*.5+.35);
    rail(g,M.steel,[[upperBow,z],[aft,z],[fore-2.7,z]],baseY,
      {height:.82,spacing:3.5,radius:.05});
  }
  const roof=S.bridgeRoof,{x,z,y}=roof;
  // The dark-capped uptake sits abaft the separate forward pyramid mast.
  const aftX=x-roof.length*.31,foreX=x+roof.length*.29;
  const oval=(cx,length,width)=>Array.from({length:28},(_,i)=>{
    const t=i*2*Math.PI/28;
    return [cx+length*.5*Math.cos(t),z+width*.5*Math.sin(t)];
  });
  plate(g,M.grey,oval(aftX,15,9.6),oval(aftX-.9,12,7.8),y-.1,y+6.9);
  plate(g,M.dark,oval(aftX-.9,12,7.8),oval(aftX-.9,13,8.6),y+6.9,y+7.85);
  for(const offset of [-2.5,.1,2.7]){
    const throat=mesh(g,new THREE.CylinderGeometry(1.5,1.5,.16,16),M.rubber,aftX-.9+offset,y+7.9,z);
    throat.scale.z=1.47;
  }
  const mastBase=chamferPlan(foreX,z,10.8,8,1.5),mastTop=chamferPlan(foreX-.55,z,5.7,4.9,.95);
  plate(g,M.grey,mastBase,mastTop,y-.1,y+6.4);
  for(const side of [-1,1]){
    // The pale panels are flush on the sloping side of the mast housing.
    const panel=box(g,M.steel,foreX-.28,y+3.95,z+side*3.13,4.8,2.8,.19);
    panel.rotation.x=-side*.22;
    tube(g,M.grey,[foreX-1.8,y+6.25,z+side*1.8],[foreX-.4,y+17,z+side*.53],.20);
    tube(g,M.grey,[foreX+1.7,y+6.25,z+side*1.8],[foreX-.4,y+17,z+side*.53],.20);
    tube(g,M.steel,[foreX-.4,y+6.7,z],[foreX-.4,y+10,z+side*6.5],.13);
    tube(g,M.steel,[foreX-.4,y+14.2,z],[foreX-.4,y+16.0,z+side*4.9],.095);
  }
  for(const [height,span] of [[10,13],[16,9.8]])box(g,M.grey,foreX-.4,y+height,z,.78,.22,span);
  tube(g,M.steel,[foreX-.4,y+15,z],[foreX-.4,S.superstructure.topY,z],.15);
  for(const [offset,side,r] of [[-8,1,1.13],[.3,-1,1.20],[7.5,1,.95]]){
    const cx=x+offset,cz=z+side*(roof.width/2+.28);
    box(g,M.grey,cx,y-.58,cz,3.1,.25,3.1);
    mesh(g,new THREE.CylinderGeometry(r*.86,r*.88,1.15,12),M.grey,cx,y+.07,cz);
    mesh(g,new THREE.SphereGeometry(r,16,10,0,2*Math.PI,0,Math.PI/2),M.white,cx,y+.64,cz);
  }
}

export function liaoningDeck(g,M,S) {
  flightDeckEquipment(g,M,S);
  const h=S.houses[1],numberY=h.y0+2.45;
  const half=(h.w0+(h.w1-h.w0)*(numberY-h.y0)/(h.y1-h.y0))/2;
  const c=document.createElement('canvas');c.width=384;c.height=192;
  const ctx=c.getContext('2d');ctx.font='bold 158px Arial';ctx.fillStyle='#e5e5db';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(S.number,192,101);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  const marking=new THREE.MeshStandardMaterial({name:'CV-16 island number',map:tex,transparent:true,depthWrite:false,roughness:.78});
  for(const side of [-1,1]){
    const panel=mesh(g,new THREE.PlaneGeometry(7.3,3.65),marking,h.x+3,numberY,h.z+side*(half+.10));
    panel.rotation.order='YXZ';panel.rotation.y=side>0?0:Math.PI;
    panel.rotateX(-Math.atan2(h.w0-h.w1,2*(h.y1-h.y0)));
  }
  const roof=S.bridgeRoof,spin=new THREE.Group();
  spin.userData.dynamic=true;spin.position.set(roof.x+roof.length*.29-.4,roof.y+17.65,roof.z);
  box(spin,M.steel,0,.5,0,.60,2.3,3.7);
  for(const z of [-1.5,-.5,.5,1.5])box(spin,M.grey,.33,.5,z,.09,2.05,.10);
  bakeStatic(spin);g.add(spin);return {spin};
}
