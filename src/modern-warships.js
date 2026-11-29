import * as THREE from 'three';
import {createNavalVessel,mesh,box,tube} from './naval-vessels.js';
import {latticeMast,vlsBank,liferafts,glazedWheelhouse,foreProfile,foreWindows} from './model-fittings.js';
import {ringSolid,chamferPlan} from './solid.js';

const profiles={
  sejong:{doors:[.43,.43],wing:1.5,glazing:bridgeGlazing,rake:.17,lowerMast:.22,finishFunnel:sejongFunnel},
  type052d:{doors:[.73],glazing:kunmingWheelhouse,rake:.12,lowerMast:.53,finishFunnel:lowFunnelCap},
  zumwalt:{doors:[.58,.21],glazing:zumwaltWheelhouse},
};
const span=(h,y,bottom,top)=>THREE.MathUtils.lerp(h[bottom],h[top],(y-h.y0)/(h.y1-h.y0));
const widthAt=(h,y)=>span(h,y,'w0','w1');
const lengthAt=(h,y)=>span(h,y,'l0','l1');
const hangarOf=S=>S.houses.filter(h=>h.y0===S.deckY).reduce((a,b)=>a.x-a.l0/2<b.x-b.l0/2?a:b);
function sternPanel(g,material,h,y,z,height,width,offset){
  const x=h.x-lengthAt(h,y)/2-offset;
  box(g,material,x,y,z,.10,height,width).rotation.z=-Math.atan2(h.l0-h.l1,2*(h.y1-h.y0));
}
function sidePanel(g,material,h,side,x,y,length,height,offset){
  const z=side*(widthAt(h,y)/2+offset);
  box(g,material,x,y,z,length,height,.10).rotation.x=-side*Math.atan2(h.w0-h.w1,2*(h.y1-h.y0));
}
function kunmingWheelhouse(g,M,S){
  const h=S.houses[1];
  // The brow projects over the sloping bridge wall. Glass turns across both
  // forward chamfers, then ends partway down each side of the wheelhouse.
  const eaves=chamferPlan(h.x+.38,h.z,h.l1+2.1,h.w1+2.1,h.corner+1.15);
  glazedWheelhouse(g,M,h,{eaves,sillDepth:1.86,endX:h.x+h.l1*.19});
}
function zumwaltWheelhouse(g,M,S){
  const [lower,upper]=S.houses,join=lower.y1;
  const endX=lower.x+lower.l1/2-lower.w1*.68;
  // The forward brow projects at the deckhouse joint and meets the existing
  // sloping wall again behind each short side return.
  function browRing(wall,y,forward,outboard){
    const front=wall.x+lengthAt(wall,y)/2+forward;
    const wallHalf=widthAt(wall,y)/2,edge=wallHalf+outboard;
    const cut=wall.corner+.8*(forward+outboard);
    return {y,points:[
      [front-cut,edge],[front,edge-cut],[front,-edge+cut],[front-cut,-edge],
      [endX,-edge],[endX-2,-wallHalf],[endX-2,wallHalf],[endX,edge],
    ]};
  }
  const sill=browRing(lower,join-1.42,.24,.18);
  const head=browRing(lower,join-.21,1.55,.84);
  const lip=browRing(lower,join,1.88,1.02);
  const shoulder=browRing(upper,join+2.45,0,0);
  mesh(g,ringSolid([sill,head,lip,shoulder]).geometry,M.grey);
  foreWindows(g,M.glass,foreProfile(sill,endX),foreProfile(head,endX));
}
function bridgeGlazing(g,M,S){
  const bridge=S.houses[1],profile=profiles[S.id],y=bridge.y1-.94;
  const length=lengthAt(bridge,y),width=widthAt(bridge,y);
  const tilt=Math.atan2(bridge.l0-bridge.l1,2*(bridge.y1-bridge.y0));
  const span=width-2*bridge.corner-.55,panes=Math.ceil(span/1.4);
  for(let i=0;i<panes;i++){
    const z=((i+.5)/panes-.5)*span;
    box(g,M.glass,bridge.x+length/2+.09,y,z,.12,.71,span/panes-.15).rotation.z=tilt;
  }
  for(const side of [-1,1])for(let i=0;i<5;i++){
    const x=bridge.x+length/2-bridge.corner-1.1-i*1.48;
    sidePanel(g,M.glass,bridge,side,x,y,1.24,.69,.09);
  }
  const overhang=.32+profile.wing;
  const plan=chamferPlan(bridge.x,0,bridge.l1+.8,bridge.w1+overhang*2,bridge.corner+.31);
  mesh(g,ringSolid([{y:bridge.y1-.20,points:plan},{y:bridge.y1+.08,points:plan}]).geometry,M.grey);
  if(profile.wing)for(const side of [-1,1])for(const x of [bridge.x-bridge.l1*.31,bridge.x+bridge.l1*.31]){
    tube(g,M.grey,[x,bridge.y1-1.65,side*bridge.w1*.50],[x,bridge.y1-.21,side*(bridge.w1/2+overhang-.19)],.16);
  }
}
function hangarFace(g,M,S,profile){
  const h=hangarOf(S),height=(h.y1-h.y0)*.78,width=widthAt(h,h.y0+height)-2*h.corner;
  const widths=profile.doors.map(f=>f*width),gap=.49;
  let z=-(widths.reduce((a,b)=>a+b,0)+(widths.length-1)*gap)/2;
  for(const w of widths){
    const centre=z+w/2;
    sternPanel(g,M.dark,h,h.y0+height/2,centre,height,w,.09);
    for(let v=.48;v<height-.15;v+=.48)sternPanel(g,M.grey,h,h.y0+v,centre,.39,w-.20,.20);
    z+=w+gap;
  }
  const doorX=h.x-lengthAt(h,h.y0+height)/2-.22;
  box(g,M.grey,doorX,h.y0+height+.10,0,.74,.24,width+.32);
}
function lowFunnelCap(g,M,f,crown){
  const cap=chamferPlan(crown.x,0,f.length*.70,f.width*.64,1);
  mesh(g,ringSolid([{y:f.top-.02,points:cap},{y:f.top+.28,points:cap}]).geometry,M.dark);
  for(const side of [-1,1]){
    const uptake=mesh(g,new THREE.CylinderGeometry(1,1.05,.44,16),M.rubber,crown.x,f.top+.44,side*f.width*.17);
    uptake.scale.set(f.length*.24,1,f.width*.13);
  }
}
function sejongFunnel(g,M,f,crown){
  const collarY=f.top+.48;
  const lip=chamferPlan(crown.x,0,crown.length-.15,crown.width-.15,1.1);
  mesh(g,ringSolid([{y:f.top,points:crown.plan},{y:collarY,points:lip}]).geometry,M.rubber);

  // Revolve the outer wall, flared rim and inner wall together. The dark collar
  // closes the well below each mouth, including at a high orbit angle.
  const wall=[[.88,0],[.88,.45],[1,.54],[.98,.94],[.94,1],[.79,1],[.74,.06]].map(([r,h])=>new THREE.Vector2(r,h));
  for(const along of [-1,1])for(const side of [-1,1]){
    const mouth=mesh(g,new THREE.LatheGeometry(wall,16),M.dark,
      crown.x+along*crown.length*.21,collarY,side*crown.width*.205);
    mouth.scale.set(crown.length*.205,crown.width*.27,crown.width*.20);
  }

  // Seat the grilles on the actual raked casing face and retain its slope.
  const face={y0:f.bottom,y1:f.top,w0:f.width,w1:crown.width};
  const height=crown.width*.40,y=f.top-height;
  const level=(y-f.bottom)/(f.top-f.bottom);
  const x=THREE.MathUtils.lerp(f.x,crown.x,level),length=THREE.MathUtils.lerp(f.length,crown.length,level);
  const panelWidth=length*.21;
  for(const side of [-1,1])for(const along of [-1,1]){
    const centre=x+along*length*.17;
    sidePanel(g,M.steel,face,side,centre,y,panelWidth,height,.055);
    for(const division of [-.27,0,.27])sidePanel(g,M.dark,face,side,centre+division*panelWidth,y,.10,height,.12);
  }
}
function angularFunnels(g,M,S,profile){
  for(const f of S.funnels){
    const crown={x:f.x-profile.rake*(f.top-f.bottom),length:f.length*.76,width:f.width*.72};
    const base=chamferPlan(f.x,0,f.length,f.width,1.5);
    crown.plan=chamferPlan(crown.x,0,crown.length,crown.width,1.1);
    mesh(g,ringSolid([{y:S.deckY,points:base},{y:f.bottom,points:base},{y:f.top,points:crown.plan}]).geometry,M.grey);
    profile.finishFunnel(g,M,f,crown);
  }
}
function conventionalFittings(g,M,S,profile){
  const bridge=S.houses[1],hangar=hangarOf(S),mast=S.mast;
  angularFunnels(g,M,S,profile);
  const lower=mast.height*profile.lowerMast;
  mesh(g,ringSolid([
    {y:mast.y,points:chamferPlan(mast.x,0,mast.width*1.63,mast.width*1.34,.9)},
    {y:mast.y+lower,points:chamferPlan(mast.x-.55,0,mast.width*.86,mast.width*.72,.52)},
  ]).geometry,M.grey);
  const spin=latticeMast(g,M,{...mast,x:mast.x-.55,y:mast.y+lower,height:mast.height-lower,width:mast.width*.81});
  for(const side of [-1,1]){
    const shelfY=hangar.y1-2.8,rackZ=widthAt(hangar,shelfY)/2+.49;
    box(g,M.grey,hangar.x,shelfY,side*rackZ,12.7,.23,1.36);
    liferafts(g,M,{x:hangar.x,y:shelfY+.62,z:side*rackZ,count:5,spacing:2.39});
    for(const dx of [-4.8,0,4.8])tube(g,M.grey,[hangar.x+dx,shelfY-1.15,side*(rackZ-.56)],[hangar.x+dx,shelfY,side*(rackZ+.49)],.12);
    const radar=S.radar;
    for(const f of [-.22,.22])sidePanel(g,M.dark,bridge,side,bridge.x+bridge.l1*f,radar.y,radar.width*.82,radar.height*.68,.10);
    const x=-S.length*.126,z=side*(S.deckHalfWidthAt(x,side)-1.53);
    const bottom=S.deckY+1.10;
    const boat=mesh(g,new THREE.CapsuleGeometry(.72,4.45,4,12),M.rubber,x,bottom+.52,z);
    boat.rotation.z=Math.PI/2;boat.scale.x=.67;
    box(g,M.grey,x,bottom+.90,z,2.2,.51,.79);
    for(const dx of [-1.78,1.78])tube(g,M.steel,[x+dx,S.deckY,z-side*.85],[x+dx,bottom+.09,z],.15);
    const domeX=bridge.x+bridge.l1*.25,domeZ=side*(bridge.w1*.31),r=.77;
    mesh(g,new THREE.CylinderGeometry(r*.82,r,.61,12),M.grey,domeX,bridge.y1+.36,domeZ);
    mesh(g,new THREE.SphereGeometry(r,14,10,0,Math.PI*2,0,Math.PI/2),M.white,domeX,bridge.y1+.66,domeZ);
  }
  return spin;
}
function enclosedFittings(g,M,S){
  const bridge=S.houses[1],roof=bridge.y1;
  for(const side of [-1,1]){
    for(const [x,y,w,h] of [[-33,21,5.6,3.2],[-7,21,5.6,3.2],[-16,27,4.5,1.9]]){
      sidePanel(g,M.grey,bridge,side,x,y,w+.48,h+.42,.075);
      sidePanel(g,M.dark,bridge,side,x,y,w,h,.17);
    }
    const lower=S.houses[0],bayY=lower.y0+3.4;
    sidePanel(g,M.dark,lower,side,-41,bayY,8.4,3.4,.08);
    sidePanel(g,M.grey,lower,side,-41,bayY,8.09,3.14,.16);
    for(let i=0;i<4;i++)sidePanel(g,M.dark,lower,side,-51+i*.72,bayY,.31,1.3,.12);
  }
  for(const x of [-14,-22]){
    mesh(g,ringSolid([{y:roof,points:chamferPlan(x,0,5,3.7,.46)},{y:roof+3.45,points:chamferPlan(x-.65,0,2.4,2.0,.31)}]).geometry,M.grey);
    box(g,M.dark,x-.65,roof+3.48,0,2.09,.07,1.65);
  }
  for(const [x,h] of [[2.5,2.4],[-34,1.55]])tube(g,M.steel,[x,roof,0],[x-.12,roof+h,0],.093);
}
function decorate(g,M,S){
  for(const bank of S.launchBanks)vlsBank(g,M,bank);
  const profile=profiles[S.id];
  hangarFace(g,M,S,profile);
  const spin=S.mast?conventionalFittings(g,M,S,profile):null;
  if(!S.mast)enclosedFittings(g,M,S);
  return {spin};
}
export const createModernWarship=(spec,options)=>createNavalVessel(spec,{...options,glazing:profiles[spec.id].glazing,decorate});
