import * as THREE from 'three';
import {createNavalVessel,mesh,box,tube,rail} from './naval-vessels.js';
import {modelLabel,latticeMast,liferafts,gallery} from './model-fittings.js';
import {ContainerCargo} from './container-cargo.js';
import {ringSolid,chamferPlan} from './solid.js';
import {aquaDomeLayout,iconHotelHouses,addAquaDome} from './icon-of-the-seas.js';
import {addTheaterRig} from './symphony-of-the-seas.js';
function containerDetails(g,M,S){
  const deck=S.deckY,bridge=S.houses.at(-1);
  const livery={
    MSC:{paint:0xccab72,mark:'MSC',ink:'#232827'},
    EVERGREEN:{paint:0x24704c,mark:'E',ink:'#f1eee6'},
    OOCL:{paint:0xf0ede3,mark:'OOCL',ink:'#b32d35'},
  }[S.cargo.brand];
  for(const side of [-1,1]){
    for(const h of S.houses.filter((_,i)=>i%3===1))gallery(g,M,{x:h.x,y:h.y1,z:side*(h.w1/2+.6),length:h.l1,width:1.1});
    liferafts(g,M,{x:S.bridgeX-8,y:S.deckY+8,z:side*S.beamWater*.38,count:5});
    const boat=mesh(g,new THREE.CapsuleGeometry(1.6,5.2,5,18),M.orange,S.bridgeX-17,S.deckY+10,side*S.beamWater*.38);boat.rotation.z=Math.PI/2;boat.scale.z=.70;
    for(const x of [S.bridgeX-20,S.bridgeX-14])tube(g,M.steel,[x,S.deckY+8,side*S.beamWater*.37],[x,S.deckY+13,side*S.beamWater*.44],.15);
    // The navigation station projects from the side of the wheelhouse.
    const inboard=bridge.w1/2-1.2,outboard=S.beamWater*.53;
    const wingZ=side*(inboard+outboard)/2,wingWidth=outboard-inboard;
    mesh(g,ringSolid([
      {y:bridge.y0,points:chamferPlan(bridge.x+2,wingZ,10.2,wingWidth,.65)},
      {y:bridge.y0+.65,points:chamferPlan(bridge.x+2,wingZ,11.0,wingWidth+.4,.7)},
    ]).geometry,M.grey);
    box(g,M.glass,bridge.x+2,bridge.y0+1.40,side*(outboard-.1),8.8,1.6,.18);
    box(g,M.grey,bridge.x+2,bridge.y0+2.35,wingZ,10.4,.35,wingWidth+.45);
    for(const x of [bridge.x-1.3,bridge.x+5.3]){
      tube(g,M.grey,[x,bridge.y0-4,side*inboard],[x,bridge.y0,side*(outboard-.35)],.27);
    }
    const radome=mesh(g,new THREE.SphereGeometry(1.25,14,10),M.white,bridge.x-8,bridge.y1+1.8,side*bridge.w1*.32);
    box(g,M.grey,radome.position.x,bridge.y1+.4,radome.position.z,1.45,.8,1.45);
  }
  const exhaustPaint=new THREE.MeshStandardMaterial({name:S.cargo.brand+' funnel paint',color:livery.paint,roughness:.64});
  const funnelRing=(offset,height,length,width,corner)=>({
    y:deck+height,points:chamferPlan(S.funnelX+offset,0,length,width,corner)
  });
  const foot=funnelRing(0,.05,28,S.beamWater*.62,2.5),platform=funnelRing(0,6,26,S.beamWater*.56,2.5);
  mesh(g,ringSolid([foot,platform]).geometry,M.grey);
  const collar=funnelRing(-2.6,29,14.3,11.5,2.5);
  mesh(g,ringSolid([funnelRing(0,6,20,15.8,3.4),funnelRing(-1.8,19,15.9,11.5,2.5),collar]).geometry,exhaustPaint);
  mesh(g,ringSolid([collar,funnelRing(-3.3,32.2,13.7,10.7,2.5)]).geometry,M.dark);
  for(const side of [-1,1]){
    modelLabel(g,livery.mark,S.funnelX-2.2,deck+24,side*5.79,9.1,5.5,side<0?Math.PI:0,livery.ink);
    for(const x of [-5.3,0]){
      const pipe=mesh(g,new THREE.CylinderGeometry(1.5,1.7,3.4,14,1,true),M.dark,S.funnelX+x,deck+33.6,side*2.45);
      const rim=mesh(g,new THREE.TorusGeometry(1.5,.16,6,14),M.steel,pipe.position.x,deck+35.3,pipe.position.z);
      rim.rotation.x=Math.PI/2;
    }
    for(let i=0;i<4;i++){
      const height=2+i*.68,level=(height-.05)/(platform.y-foot.y);
      const halfWidth=THREE.MathUtils.lerp(foot.points[0][1],platform.points[0][1],level);
      box(g,M.dark,S.funnelX,deck+height,side*halfWidth,14,.25,.34);
    }
  }
  const bayEdges=new Map();
  for(const stack of S.cargo.stacks){
    // Hatch covers, lashing bridges and corner supports remain when boxes
    // leave; these structures are static and are baked with the ship.
    box(g,M.dark,stack.x,S.deckY+.08,stack.z,12.3,.15,2.46);
    for(const dx of [-5.8,5.8])box(g,M.steel,stack.x+dx,S.deckY+.25,stack.z,.20,.35,2.2);
    const extent=Math.abs(stack.z)+S.cargo.pitchZ/2;
    bayEdges.set(stack.x,Math.max(extent,bayEdges.get(stack.x)??0));
  }
  for(const [centre,extent] of bayEdges){
    const x=centre-S.cargo.pitchX/2;
    const halfWidth=Math.min(extent,S.deckHalfWidthAt(x,1)-.8);
    for(const h of [3.1,6.2])box(g,M.grey,x,deck+h,0,.29,.30,2*halfWidth);
    for(let z=-halfWidth;z<halfWidth;z+=S.cargo.pitchZ*3)box(g,M.steel,x,deck+3.1,z,.26,6.2,.27);
    box(g,M.steel,x,deck+3.1,halfWidth,.26,6.2,.27);
  }
  const forwardCargo=Math.max(...bayEdges.keys())+S.cargo.pitchX/2;
  const bow=S.deckOutline.reduce((tip,[x])=>Math.max(tip,x),forwardCargo);
  const winchX=THREE.MathUtils.lerp(forwardCargo,bow,.28);
  for(const side of [-1,1]){
    const z=side*S.deckHalfWidthAt(winchX,side)*.43;
    box(g,M.grey,winchX,deck+.30,z,4.2,.60,3.8);
    tube(g,M.dark,[winchX,deck+1.2,z-1.8],[winchX,deck+1.2,z+1.8],.95);
    for(const edge of [-1,1])tube(g,M.steel,[winchX,deck+1.2,z+edge*1.85],[winchX,deck+1.2,z+edge*1.6],1.27);
    const hawseX=THREE.MathUtils.lerp(winchX,bow,.50),hawseZ=side*S.deckHalfWidthAt(hawseX,side)*.78;
    tube(g,M.dark,[winchX,deck+.8,z],[hawseX,deck+.25,hawseZ],.20);
  }
  const mastX=THREE.MathUtils.lerp(winchX,bow,.42);
  tube(g,M.white,[mastX,deck,0],[mastX-.9,deck+8.5,0],.23);
  tube(g,M.white,[mastX-.65,deck+6,-2.8],[mastX-.65,deck+6,2.8],.13);
  return {spin:latticeMast(g,M,{x:S.bridgeX-1,y:S.bridgeRoof.y,z:0,height:10,width:5,radarWidth:4.8})};
}
function cruiseWindows(g,M,S,houses){
  const balcony=new THREE.MeshStandardMaterial({name:'Tinted balcony windbreaks',color:0x7197a1,roughness:.32,metalness:.22});
  for(const h of houses){
    const y=h.y0+1.6,f=(y-h.y0)/(h.y1-h.y0),w=h.w0+(h.w1-h.w0)*f;
    for(const side of [-1,1]){
      const z=h.z+side*(w/2+.035);
      const span=h.l1*.94,count=Math.floor(span/2.55),pitch=span/count;
      const hasBalcony=h.y0>S.deckY+14;
      if(hasBalcony){
        box(g,M.grey,h.x,h.y0+.17,z+side*.52,span,.23,1.15);
        box(g,M.steel,h.x,h.y0+1.46,z+side*1.02,span,.08,.08);
      }
      for(let i=0;i<count;i++){
        const x=h.x-span/2+(i+.5)*pitch;
        const pane=mesh(g,new THREE.PlaneGeometry(1.76,1.77),M.glass,x,y,z);
        pane.rotation.set(Math.atan2(side*(h.w1-h.w0)/2,h.y1-h.y0),side<0?Math.PI:0,0);
        if(hasBalcony){
          box(g,balcony,x,h.y0+1.02,z+side*1.01,pitch-.12,.79,.05);
          box(g,M.grey,x-pitch/2,h.y0+.9,z+side*.51,.08,1.15,.98);
        }
      }
    }
    const front=h.x+(h.l0+(h.l1-h.l0)*f)/2;
    for(let z=-h.w1*.4;z<h.w1*.41;z+=2.3)box(g,M.glass,front+.04,y,h.z+z,.03,1.15,1.52);
  }
}
function pool(g,M,water,x,y,z,length,width){
  box(g,M.white,x,y-.45,z,length+1.8,.9,width+1.8);box(g,water,x,y+.015,z,length,.055,width);
  for(const side of [-1,1])tube(g,M.steel,[x+length/2-1,y+.2,z+side*width*.25],[x+length/2-1,y-1,z+side*width*.25],.055);
}
function glazedRoof(g,glass,frame,x,y,rx,ry,rz){
  const dome=mesh(g,new THREE.SphereGeometry(1,48,24,0,Math.PI*2,0,Math.PI/2),glass,x,y,0);
  dome.scale.set(rx,ry,rz);
  const point=(u,v)=>new THREE.Vector3(x+(rx+.12)*Math.cos(u),y+(ry+.12)*Math.sin(u)*Math.sin(v),(rz+.12)*Math.sin(u)*Math.cos(v));
  const rib=sample=>{
    const pts=Array.from({length:25},(_,i)=>sample(Math.PI*i/24));
    mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),30,.115,5,false),frame);
  };
  for(let i=0;i<=8;i++)rib(t=>point(t,i*Math.PI/8));
  for(let i=1;i<7;i++)rib(t=>point(i*Math.PI/7,t));
}
function cruiseDetails(g,M,S,houses,dome){
  const {topY,well}=S.hotel;
  const roof=houses.findLast(h=>h.x>0);
  const chairEnd=Math.min(108,roof.x+roof.l1/2-roof.corner-1);
  const teak=new THREE.MeshStandardMaterial({name:'Promenade teak',color:0xb2a079,roughness:.82});
  const blue=new THREE.MeshPhysicalMaterial({name:'Cruise observation glazing',color:0x45828e,metalness:.34,roughness:.12,clearcoat:1});
  const yellow=new THREE.MeshStandardMaterial({color:0xdca72c,roughness:.55});
  const leaves=new THREE.MeshStandardMaterial({name:'Central Park foliage',color:0x425c31,roughness:.92});
  const water=new THREE.MeshPhysicalMaterial({name:'Lido pool water',color:0x287e92,roughness:.11,metalness:.22,clearcoat:1});
  box(g,teak,well.x,well.y,0,well.length,.22,well.width);
  for(let x=well.x-well.length/2+7;x<well.x+well.length/2-8;x+=12){
    for(const side of [-1,1]){
      mesh(g,new THREE.CylinderGeometry(.17,.30,3.1,10),M.dark,x,well.y+1.7,side*4.3);
      const crown=mesh(g,new THREE.IcosahedronGeometry(2.2,1),leaves,x,well.y+4.2,side*4.3);crown.scale.y=1.35;
    }
  }
  for(const side of [-1,1]){
    modelLabel(g,S.name.toUpperCase(),30,5.6,side*(S.beamWater/2+.04),132,5.6,side<0?Math.PI:0,'#315c73');
    for(let x=-115;x<100;x+=14){
      const z=side*(S.beamWater/2+3.8),y=S.deckY+4.5;
      const lifeboat=mesh(g,new THREE.CapsuleGeometry(1.3,8.3,6,20),yellow,x,y,z);lifeboat.rotation.z=Math.PI/2;lifeboat.scale.y=.70;
      box(g,M.glass,x,y+.83,z,7.7,.9,1.6);
      for(const xx of [x-4,x+4]){tube(g,M.white,[xx,S.deckY+2,side*S.beamWater/2],[xx,S.deckY+7,z],.16);tube(g,M.steel,[xx,S.deckY+7,z],[xx,y+1,z],.055);}
    }
    gallery(g,M,{x:-18,y:S.deckY+3,z:side*(S.beamWater/2+1.2),length:267,width:2.1});
    for(let x=-125;x<chairEnd;x+=3.8)for(const z of [side*(S.beamWater/2-2),side*(S.beamWater/2-5)]){
      const chair=box(g,M.white,x,topY+.38,z,1.9,.10,.57);chair.rotation.z=.12;
      for(const d of [-.6,.6])tube(g,M.steel,[x+d,topY,z],[x+d,topY+.36,z],.035);
    }
  }
  // Bridge wings and the forward window band are modelled independently
  // from the hotel decks; no low-resolution window atlas is enlarged.
  mesh(g,ringSolid([{y:S.deckY+18.3,points:chamferPlan(139,0,28,S.beamWater+6,4)},
    {y:S.deckY+22,points:chamferPlan(140,0,27,S.beamWater+5,4)}]).geometry,M.grey);
  for(let z=-S.beamWater*.48;z<S.beamWater*.49;z+=1.9)box(g,M.glass,153.6,S.deckY+21,z,.035,1.1,1.6);
  for(const side of [-1,1])box(g,M.glass,139,S.deckY+21,side*(S.beamWater/2+2.8),22,1.1,.035);
  // Short glazed links join the two hotel blocks along the promenade.
  for(const h of S.houses.filter(h=>h.x>0&&h.y0>=well.y)){
    const aft=S.houses.find(a=>a.x<0&&a.y0===h.y0),from=aft.x+aft.l1/2,to=h.x-h.l1/2;
    for(const side of [-1,1]){
      const z=side*(h.w1/2-3.4),x=(to+from)/2;
      box(g,blue,x,h.y0+1.55,z,to-from,2.45,4.5);
      box(g,M.white,x,h.y0+.22,z,to-from,.4,5.05);
    }
  }
  const funnelSites=S.iconClass?[[-21,0,20,16]]:[[-34,-14,15,8],[-34,14,15,8]];
  for(const [x,z,length,width] of funnelSites){
    const rings=[[topY-.8,x+2,length*.85,width*.85],[topY+7,x,length,width],[topY+11,x-3,length*.87,width*.93]]
      .map(([y,cx,l,w])=>({y,points:chamferPlan(cx,z,l,w,1.8)}));
    mesh(g,ringSolid(rings.slice(0,2)).geometry,blue);
    mesh(g,ringSolid(rings.slice(1)).geometry,M.dark);
    for(const frac of [-.27,0,.27]){
      mesh(g,new THREE.CylinderGeometry(width*.12,width*.13,1.55,16),M.dark,x-3+frac*length,topY+11.7,z);
    }
  }
  for(const [x,length,width] of [[35,18,10],[-76,16,11],[-121,10,8]]){
    box(g,teak,x,topY-.4,0,length+7,1,well.width+6);
    pool(g,M,water,x,topY+.5,0,length,width);
  }
  if(S.iconClass)box(g,M.grey,-19,topY-.5,0,25,1.4,well.width+7);
  const slidePaint=[0x3b92b0,0xd45749,0xd9b342,0x745d99].map(color=>new THREE.MeshStandardMaterial({color,roughness:.31,metalness:.10}));
  for(let i=0;i<(S.iconClass?6:3);i++){
    const points=Array.from({length:60},(_,j)=>{const t=j/59,a=t*Math.PI*(S.iconClass?4:3)+i*1.25;
      return new THREE.Vector3(-118+Math.cos(a)*(8+i*.7),topY+12*(1-t)+1.0,Math.sin(a)*(5+i*.7));});
    mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),90,.62,10,false),slidePaint[i%slidePaint.length]);
  }
  for(const x of [-126,-118,-108])tube(g,M.white,[x,topY,0],[x,topY+12,0],.23);
  if(S.iconClass){
    addAquaDome(g,dome);
    // The Hideaway's suspended pool projects beyond the aft hotel.
    const aftEdge=well.x-well.length/2;
    box(g,teak,aftEdge,topY-4.5,0,15,1,well.width+7);
    pool(g,M,water,aftEdge-3,topY-3.65,0,8,13);
    for(const side of [-1,1]){
      tube(g,M.white,[aftEdge+5,topY-12,side*11],[aftEdge-6,topY-5,side*8],.48);
    }
  }else{
    glazedRoof(g,blue,M.white,107,topY,25.5,4.3,17.6);
    const aft=well.x-well.length/2,stageY=S.deckY+4.2;
    box(g,M.grey,aft-9,S.deckY+1.96,0,25,3.92,21);
    pool(g,M,water,aft-15,stageY,0,10,8.8);
    addTheaterRig(g,M,S);
    for(let i=0;i<7;i++){
      const height=.5+i*.8;
      box(g,teak,aft-9+i*1.52,stageY+height/2,0,1.6,height,20.6+i*.25);
    }
    const drySlide=new THREE.MeshStandardMaterial({color:0x654783,roughness:.42});
    for(const side of [-1,1]){
      const path=Array.from({length:60},(_,i)=>{const t=i/59;return new THREE.Vector3(aft-15*t+Math.sin(t*Math.PI*4)*2.5,topY-1-t*(topY-stageY-2),side*(9.5+Math.cos(t*Math.PI*3)*2));});
      mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),90,.73,10,false),drySlide);
    }
  }
  for(const [x,z] of [[58,-10],[58,10],[-55,-10],[-55,10]])mesh(g,new THREE.SphereGeometry(2.0,24,16),M.white,x,topY+2,z);
  return {spin:latticeMast(g,M,{x:124,y:topY,z:0,height:8,width:4.0,radarWidth:4.2})};
}
export function createContainerShip(spec,options){
  const model=createNavalVessel(spec,{...options,decorate:containerDetails});
  const cargo=new ContainerCargo(spec,options);model.add(cargo.group);model.userData.cargo=cargo;return model;
}
export function createCruiseShip(spec,options){
  const dome=spec.iconClass?aquaDomeLayout(spec):null;
  const visibleHouses=dome?iconHotelHouses(spec,dome):spec.houses;
  return createNavalVessel(spec,{...options,visibleHouses,glazing:cruiseWindows,
    decorate:(g,M,S)=>cruiseDetails(g,M,S,visibleHouses,dome)});
}
