import * as THREE from 'three';
import {HOUBEI,LIAONING,SPIRIT,YAMATO,IOWA,TYPHOON,NOAHS_ARK} from './expanded-vessel-layout.js';
import {createNavalVessel,mesh,box,tube,rail,battleshipDetails} from './naval-vessels.js';
import {ringSolid,chamferPlan} from './solid.js';
import {liaoningIsland,liaoningGalleries,liaoningDeck} from './liaoning.js';
import {Periscope} from './submarine.js';
import {createHullLoft} from './hull-loft.js';
import {modelLabel,latticeMast,glazedWheelhouse,foreProfile,foreWindows,facePanel} from './model-fittings.js';
const TAU=2*Math.PI;
// Rounded fairings share one cross-section convention along the ship's X axis.
// Each station supplies X, centre height, vertical radius and transverse radius.
function fairing(g,material,z,stations,segments=24){
  const rings=stations.map(([x,height,ry,rz])=>({
    y:x,points:Array.from({length:segments},(_,i)=>{
      const angle=TAU*i/segments;
      return [-height-ry*Math.cos(angle),z+rz*Math.sin(angle)];
    }),
  }));
  return mesh(g,ringSolid(rings).geometry.rotateZ(-Math.PI/2),material);
}
function houbeiWheelhouse(g,M,S){
  const h=S.houses[1];
  const eaves=chamferPlan(h.x+.08,h.z,h.l1+.9,h.w1+.8,h.corner);
  glazedWheelhouse(g,M,h,{eaves,sillDepth:1.38,endX:h.x});
}
function houbeiDetails(g,M,S){
  for(const side of [-1,1]){
    const z=side*3.75;
    mesh(g,ringSolid([
      {y:S.deckY,points:chamferPlan(-12,z,13,4.25,.6)},
      {y:6.15,points:chamferPlan(-13,z,8.6,3.35,.4)},
    ]).geometry,M.grey);
    for(const x of [-15.4,-14.1])box(g,M.dark,x,4.65,side*5.66,.84,.84,.06).rotation.x=-side*.1;
    tube(g,M.steel,[-4.1,8.15,side*2.45],[-2.2,11.05,side*1.03],.12);
  }
  const roof=S.bridgeRoof;
  mesh(g,ringSolid([
    {y:roof.y,points:chamferPlan(-1.1,0,3.45,2.8,.44)},
    {y:12.8,points:chamferPlan(-2.4,0,1.65,1.45,.24)},
  ]).geometry,M.grey);
  const spin=latticeMast(g,M,{x:-2.4,y:12.8,height:3.1,width:3.65});
  for(const side of [-1,1]){
    const dome=mesh(g,new THREE.SphereGeometry(.42,12,8),M.white,4.3,roof.y+.32,side*1.85);
    dome.scale.y=.84;
  }
  return {spin};
}
function spiritIntakes(g,enamel,lining){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#a42624';ctx.font='italic 900 104px Arial';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('FOSSEYS',256,66,482);
  const paint=enamel.clone();
  paint.map=new THREE.CanvasTexture(canvas);paint.map.colorSpace=THREE.SRGBColorSpace;
  paint.map.anisotropy=8;

  // The shell rolls around the lip and returns into the dark throat.
  // Both sweeps meet on the same ring. The paint follows the outer flank.
  const lip=[.14,.86];
  const shell=[[-3.00,0],[-2.78,.53],[-2.37,.76],[-1.65,.93],[-.34,1],
    [-.04,1],[.095,.975],[.16,.925],lip];
  const throat=[lip,[0,.82],[-.11,.77],[-.14,0]];
  const rounded=v=>Math.sign(v)*Math.pow(Math.abs(v),.60);
  for(const side of [-1,1])for(const [material,profile] of [[paint,shell],[lining,throat]]){
    const geometry=new THREE.LatheGeometry(profile.map(([x,r])=>new THREE.Vector2(r,x)),24);
    const {position,uv}=geometry.attributes;
    for(let i=0;i<position.count;i++){
      const x=position.getY(i),radius=Math.hypot(position.getX(i),position.getZ(i));
      const angle=TAU*(uv.getX(i)-.5),rise=(x+3)/3.16;
      const y=1.28+.27*rise-side*.55*radius*rounded(Math.sin(angle));
      const z=side*(.35+.48*rise+.35*radius*rounded(Math.cos(angle)));
      position.setXYZ(i,x,y,z);
      uv.setXY(i,.5+side*(x+1.36)/2.25,.5-side*1.55*rounded(Math.sin(angle/2)));
    }
    geometry.computeVertexNormals();
    mesh(g,geometry,material);
  }
}
function spiritDetails(g,M,S){
  M.hull.map=M.port.map=null;M.hull.color.set(0xece9dd);M.port.color.copy(M.hull.color);
  M.grey.map=null;M.grey.color.set(0xe7e4d9);
  const enamel=new THREE.MeshPhysicalMaterial({color:0xeeece1,roughness:.33,metalness:.08,clearcoat:.58});
  const trim=new THREE.MeshStandardMaterial({color:0x334b63,roughness:.42});
  // Twin planing shoes sweep into the foredeck; the centre bow remains visible between them.
  for(const side of [-1,1]){
    const z=side*1.0;
    fairing(g,enamel,z,[[-1.93,.66,.09,.22],[-1.4,.76,.16,.32],[.42,.81,.21,.35],[1.95,.77,.15,.29],[3.50,.70,.055,.13],[3.87,.65,.018,.022]]);
    tube(g,trim,[-1.4,.8,z+side*.315],[.42,.82,z+side*.35],.018);
    tube(g,trim,[.42,.82,z+side*.35],[1.95,.77,z+side*.29],.018);
    modelLabel(g,S.number,.30,.88,side*1.34,2.6,.26,side<0?Math.PI:0,'#283951');
  }
  spiritIntakes(g,enamel,M.rubber);
  fairing(g,enamel,0,[[-3.76,1.16,.30,.36],[-2.8,1.25,.49,.6],[-1.27,1.27,.58,.68],[-.22,1.22,.51,.5]]);
  const exhaust=mesh(g,new THREE.TorusGeometry(.267,.047,8,28),M.steel,-3.775,1.16,0);
  exhaust.rotation.y=Math.PI/2;
  mesh(g,new THREE.CircleGeometry(.265,28),M.rubber,-3.78,1.16,0).rotation.y=-Math.PI/2;
  fairing(g,enamel,0,[[1.20,1.36,.15,.37],[1.76,1.18,.11,.30],[2.68,.82,.045,.16]]);
  fairing(g,M.glass,0,[[-.24,1.65,.15,.34],[-.05,1.81,.23,.42],[.32,1.82,.25,.45],[.80,1.81,.24,.445],[1.12,1.76,.215,.42],[1.42,1.55,.19,.386],[1.58,1.44,.09,.34]]);
  const fin=(y,x,l,w)=>({y,points:chamferPlan(x,0,l,w,w*.3)});
  mesh(g,ringSolid([fin(1.49,-2.80,1.68,.22),fin(2.67,-3.15,.81,.12)]).geometry,enamel);
  fairing(g,enamel,0,[[-3.64,2.68,.018,1.11],[-3.40,2.70,.09,1.24],[-3.05,2.69,.08,1.28],[-2.76,2.64,.017,1.20]]);
  return {};
}
function yamatoFunnel(g,M,deckhouseRoof){
  const stack=new THREE.Group();
  // Stretch circular sections fore and aft, then rake their centres towards the stern.
  stack.matrixAutoUpdate=false;
  stack.matrix.set(
    1.5,-.42,0,-10.8,
    0,1,0,deckhouseRoof,
    0,0,1,0,
    0,0,0,1,
  );
  g.add(stack);

  // Radius and height in the stack's local frame. Each finish starts on the
  // last ring of the preceding finish, including the return down the throat.
  const blackBand=[5.05,14.4], lip=[4.98,20.35];
  const surfaces=[
    [M.grey,[[7.8,-.1],[7.35,2.2],[6.2,5.8],[5.25,11.2],blackBand]],
    [M.dark,[blackBand,[5.16,14.65],[5.23,19.8],[5.36,20.02],[5.36,lip[1]],lip,
      [4.80,19.95],[4.48,16.4],[0,16.4]]],
  ];
  for(const [material,profile] of surfaces){
    const meridian=profile.map(([radius,height])=>new THREE.Vector2(radius,height));
    mesh(stack,new THREE.LatheGeometry(meridian,32),material);
  }
  const [radius,height]=lip;
  for(const fraction of [-.72,-.36,0,.36,.72]){
    const x=radius*fraction,z=radius*Math.sqrt(1-fraction*fraction);
    tube(stack,M.steel,[x,height-.24,-z],[x,height-.24,z],.085);
  }
}
function yamatoDetails(g,M,S){
  // The pagoda is a stack of winged galleries around a shorter, solid tower.
  for(const [x,y,l,w] of [[19,18.5,32,19],[20,24.6,25,18],[20,29.5,22,17],[20,33.1,20,15],[19,38.1,12,14]]){
    const plan=chamferPlan(x,0,l,w,Math.min(3,w*.18));
    mesh(g,ringSolid([{y:y-.34,points:plan},{y,points:plan}]).geometry,M.grey);
    rail(g,M.steel,[...plan,plan[0]],y,{height:.76,spacing:3.1,radius:.048});
    for(const side of [-1,1])for(const offset of [-.25,.25]){
      tube(g,M.grey,[x+l*offset,y-1.65,side*(w/2-2.0)],[x+l*offset,y-.25,side*(w/2-.23)],.14);
    }
  }
  mesh(g,ringSolid([
    {y:33,points:chamferPlan(20,0,15,11,2.1)},
    {y:37.8,points:chamferPlan(19,0,10.5,9,2.3)},
    {y:40.3,points:chamferPlan(19,0,8.3,7.7,1.9)},
  ]).geometry,M.grey);
  const finder=mesh(g,new THREE.CylinderGeometry(.84,1.0,16,12),M.grey,19,40.4,0);
  finder.rotation.x=Math.PI/2;
  for(const side of [-1,1]){
    box(g,M.dark,19,40.55,side*7.9,1.65,.85,.38);
    for(let i=0;i<6;i++)box(g,M.glass,15.5+i*1.4,36.55,side*4.79,.93,.69,.085);
  }
  yamatoFunnel(g,M,S.houses[0].y1);
  for(const side of [-1,1])for(let x=-48;x<45;x+=11){const raft=mesh(g,new THREE.CapsuleGeometry(.65,3.5,4,12),M.grey,x,12,side*15.5);raft.rotation.z=Math.PI/2;}
  const spin=latticeMast(g,M,{x:19,y:40.8,height:6.5,width:6.2});
  latticeMast(g,M,{x:-46,y:13,height:23,width:7});
  // Stern aircraft-handling deck and crane, visible above the rear sheer line.
  const D=S.deckY;
  for(const side of [-1,1]){
    tube(g,M.grey,[-109,D,side*2.7],[-109,D+9,side*.83],.34);
    tube(g,M.steel,[-109,D+8.7,side*.83],[-120,D+13,side*.48],.15);
    tube(g,M.steel,[-109,D+5.8,side*1.55],[-120,D+13,side*.48],.13);
    tube(g,M.steel,[-46,33,0],[-65,D+.35,side*7],.065);
    tube(g,M.steel,[-46,33,0],[19,45,side*1.3],.07);
    for(const dz of [-.62,.62])tube(g,M.steel,[-119,D+.18,side*4+dz],[-93,D+.18,side*8+dz],.12);
  }
  tube(g,M.steel,[-120,D+13,0],[-120,D+8.4,0],.075);
  for(const side of [-1,1])modelLabel(g,'大和',-109,5.5,side*11.5,7,2,side<0?Math.PI:0);
  return {spin};
}
function iowaDetails(g,M,S){
  const crane=new THREE.Group();
  crane.position.set(-S.length/2+.8,S.deckY,0);
  g.add(crane);
  // The narrow foot fits between the transom and the deck walking area.
  for(const [top,bottom,height,y,material] of [[1.48,1.65,.50,.25,M.grey],[1.28,1.28,.26,.63,M.dark]]){
    mesh(crane,new THREE.CylinderGeometry(top,bottom,height,20),material,0,y,0).scale.x=.40;
  }

  // The stowed crane has a continuous knee and a shallow, forward-facing jib.
  // Both side plates come from the same profile in the ship's X/Y plane.
  const shoulder=new THREE.Vector2(.83,8.9),tip=new THREE.Vector2(11.7,9.35);
  const jib=new THREE.Shape();
  jib.moveTo(-.48,.76);
  jib.lineTo(shoulder.x,shoulder.y);
  jib.lineTo(tip.x,tip.y);
  jib.lineTo(tip.x,tip.y-.7);
  jib.lineTo(3.85,7.64);
  jib.quadraticCurveTo(2.18,7.4,1.96,5.64);
  jib.lineTo(.20,.76);
  jib.closePath();
  const halfWidth=.79,thickness=.19;
  const plate=new THREE.ExtrudeGeometry(jib,{depth:thickness,bevelEnabled:false,curveSegments:6});
  for(const z of [-halfWidth,halfWidth-thickness])mesh(crane,plate,M.grey,0,0,z);
  // The cap spans the plates along the sloped upper edge.
  const capCentre=shoulder.clone().lerp(tip,.5);
  const cap=box(crane,M.grey,capCentre.x,capCentre.y,0,shoulder.distanceTo(tip),.13,2*halfWidth+.12);
  cap.rotation.z=Math.atan2(tip.y-shoulder.y,tip.x-shoulder.x);
  for(const [x,y,radius] of [[-.03,1.52,.30],[1.57,7.99,.41],[tip.x-.34,tip.y-.39,.34]]){
    mesh(crane,new THREE.CylinderGeometry(radius,radius,2*halfWidth-thickness,14),M.dark,x,y,0).rotation.x=Math.PI/2;
  }
  const lineX=tip.x-.12,blockY=tip.y-2.8;
  tube(crane,M.steel,[lineX,tip.y-.4,0],[lineX,blockY,0],.06);
  box(crane,M.dark,lineX,blockY,0,.34,.43,.29);
  return battleshipDetails(g,M,S);
}
function typhoonSailWindows(g,M,S){
  const sail=S.houses[0],[base,roof]=sail.rings;
  const endX=sail.x+sail.l1*.10;
  const lower=foreProfile(base,endX),upper=foreProfile(roof,endX);
  // Both edges of the metal surround follow the taper of the actual sail.
  const frameEdge=drop=>upper.map((point,i)=>{
    const v=point.clone().lerp(lower[i],drop/(roof.y-base.y));
    v.x+=(v.x-sail.x)*.014;
    v.z+=(v.z-sail.z)*.014;
    return v;
  });
  const sill=frameEdge(1.48),head=frameEdge(.26);
  for(let i=0;i<head.length-1;i++)facePanel(g,M.steel,head[i],head[i+1],sill[i],sill[i+1]);
  M.glass.color.set(0x698491);
  foreWindows(g,M.glass,sill,head);
}
function typhoonDetails(g,M,S){
  const rubber=new THREE.MeshStandardMaterial({color:0x3a4042,roughness:.72,metalness:.07});
  const panel=new THREE.MeshStandardMaterial({color:0x383e40,roughness:.77,metalness:.05});
  const D=S.deckY,loft=createHullLoft(S),sail=S.houses[0];
  M.grey.map=null;M.grey.color.copy(rubber.color);
  // Sample the production pressure-hull loft at every hatch vertex; the
  // outside rows follow the curved shoulders in both directions.
  for(const side of [-1,1])for(let i=0;i<10;i++){
    const x=11+i*4.7,z=side*3.4;
    const cover=new THREE.PlaneGeometry(4.45,5.55,4,8).rotateX(-Math.PI/2).translate(x,0,z);
    const points=cover.attributes.position;
    for(let v=0;v<points.count;v++)points.setY(v,loft.topHeightAt(points.getX(v),points.getZ(v))+.065);
    cover.computeVertexNormals();mesh(g,cover,panel);
  }
  fairing(g,rubber,0,[[-37,D,.35,1.3],[-29,D+.55,1.48,4.7],[-21,D+.95,2.07,6.55],[-10,D+1.05,2.12,6.7],[-4,D+.78,1.75,5.1],[3,D+.18,.82,2.1],[6,D+.05,.28,.65]]);
  for(const [x,h] of [[-21,2.3],[-17,3.5],[-13,2.85]]){
    tube(g,M.rubber,[x,sail.y1-.05,0],[x,sail.y1+h,0],.19);
    tube(g,M.steel,[x,sail.y1-.3+h,0],[x,sail.y1+.5+h,0],.10);
  }
  const periscope=new Periscope(S.periscope);g.add(periscope.group);
  const sternFin=(y,x,l,w)=>({y,points:chamferPlan(x,0,l,w,w*.35)});
  mesh(g,ringSolid([sternFin(-.2,-74.3,19.4,2.3),sternFin(5.4,-75.4,10.8,1.52),sternFin(11.1,-77.3,5.65,.86)]).geometry,rubber);
  for(const side of [-1,1]){
    const tail=[[-78.8,side*4.0],[-80.0,side*14.1],[-76.9,side*14.25],[-70.2,side*4.5]];
    mesh(g,ringSolid([{y:-.38,points:tail},{y:.10,points:tail}]).geometry,rubber);
    fairing(g,rubber,side*5,[[-84.1,-4.7,.72,.67],[-81.7,-4.65,.90,.85],[-76.2,-4.2,1.38,1.25],[-69.5,-3.6,2.20,1.85]]);
  }
  return {periscope};
}
function noahsArkWindows(g,M,S,houses=S.houses){
  // The reference shots show long horizontal light bands rather than
  // individual cruise-ship portholes. Keep the bands on each house ring so
  // their slope and width remain derived from the shared layout.
  for(const h of houses)for(const side of [-1,1]){
    const yTop=h.y1-.92, yLow=h.y1-2.08;
    const sideTilt=Math.atan2((h.w0-h.w1)/2,h.y1-h.y0);
    for(const y of [yTop,yLow]){
      const sectionWidth=h.w0+(h.w1-h.w0)*(y-h.y0)/(h.y1-h.y0);
      const z=side*(sectionWidth/2+.14), glassZ=z+side*.065;
      const band=box(g,M.dark,h.x,y,z,h.l1*.76,.62,.10);band.rotation.x=-side*sideTilt;
      const pane=box(g,M.glass,h.x,y,glassZ,h.l1*.70,.39,.035);pane.rotation.x=-side*sideTilt;
      for(let x=h.x-h.l1*.35;x<=h.x+h.l1*.35;x+=13){
        const mullion=box(g,M.steel,x,y,glassZ+side*.025,.075,.51,.055);mullion.rotation.x=-side*sideTilt;
      }
    }
  }
  const bridge=houses.at(-1),x=bridge.x+bridge.l1/2+.055,y=bridge.y1-1.05;
  box(g,M.dark,x,y,0,.12,.95,bridge.w1*.72);
  box(g,M.glass,x+.07,y,0,.035,.62,bridge.w1*.62);
}
function noahsArkDetails(g,M,S){
  const deck=S.deckY;
  // A broad sealed hull and three low continuous galleries match the
  // authorised launch/ark shots. The structure is segmented sparingly so it
  // reads as one vessel rather than a cruise ship or apartment tower.
  for(const h of S.houses.slice(0,3))for(const side of [-1,1]){
    const z=side*(h.w1/2+.55);
    box(g,M.grey,h.x,h.y1+.12,z,h.l1*.90,.32,.52);
    tube(g,M.steel,[h.x-h.l1*.44,h.y1+.34,z],[h.x+h.l1*.44,h.y1+.34,z],.055);
    for(let x=h.x-h.l1*.38;x<=h.x+h.l1*.38;x+=26)tube(g,M.dark,[x,h.y0+.55,z-side*.08],[x,h.y1-.35,z-side*.08],.09);
    tube(g,M.orange,[h.x-h.l1*.42,h.y1+.04,z-side*.03],[h.x+h.l1*.42,h.y1+.04,z-side*.03],.07);

    // Repeated intake/service modules sit below each light band. Their black
    // vertical divisions carry the reference image's industrial rhythm.
    const moduleY=h.y0+(h.y1-h.y0)*.46;
    const sectionWidth=h.w0+(h.w1-h.w0)*(moduleY-h.y0)/(h.y1-h.y0);
    const moduleZ=side*(sectionWidth/2+.16);
    for(let x=h.x-h.l1*.36;x<=h.x+h.l1*.36;x+=30){
      box(g,M.dark,x,moduleY,moduleZ,7.2,2.9,.14);
      for(const dx of [-2.6,-1.3,0,1.3,2.6])box(g,M.steel,x+dx,moduleY,moduleZ+side*.09,.20,2.45,.07);
    }
  }
  // The fore modules step inward from the wide shell into the bridge. This
  // keeps the bow sealed and visibly sloped while retaining the low profile.
  for(const h of S.houses.slice(0,3)){
    const front=h.x+h.l1/2-.15, span=Math.min(14,h.w1*.34), midY=(h.y0+h.y1)/2;
    for(const side of [-1,1]){
      const z=side*span,window=box(g,M.glass,front+.20,midY,z,.10,3.6,span*.86);
      window.rotation.z=side*.15;
      const frame=box(g,M.steel,front+.27,midY,z,.08,4.0,.11);frame.rotation.z=side*.15;
      const panel=box(g,M.grey,front-.22,midY-1.8,side*(h.w1*.43),.40,7.0,h.w1*.10);panel.rotation.z=side*.13;
    }
  }
  const top=S.houses[3];
  // A low antenna and two equipment blocks replace the unsupported dome and
  // military-style mast. The top remains visually sparse in the reference.
  const mast=latticeMast(g,M,{x:top.x-10,y:top.y1+.25,height:8,width:7,radarWidth:8});
  box(g,M.dark,top.x+18,top.y1+.35,0,14,.7,5.5);
  box(g,M.grey,top.x-28,top.y1+.35,0,10,.7,4.2);
  // Enclosed side hatches suggest lifesaving equipment without inventing a
  // cruise-ship lifeboat inventory absent from the authorised frames.
  for(const side of [-1,1])for(const x of [top.x-28,top.x-8,top.x+12]){
    const z=side*(top.w1/2+.20),hatch=box(g,M.dark,x,top.y1-1.8,z,5.6,1.25,.08);hatch.rotation.x=-side*.03;
  }
  // Stern machinery and four deep-set propeller tunnels reinforce the scale
  // of the ark's propulsion system and align with the shared shaft positions.
  const stern=-S.length/2+11;
  mesh(g,ringSolid([{y:-1,points:chamferPlan(stern,0,22,7,2)},{y:deck+.8,points:chamferPlan(stern+2,0,18,6,1.6)}]).geometry,M.grey);
  for(const zz of [-20,-13,13,20]){
    mesh(g,new THREE.TorusGeometry(3.1,.42,12,28),M.dark,stern-4,-5.1,zz).rotation.y=Math.PI/2;
  }
  // A squared stern cap and vertical ventilation bank make the aft end read
  // as a sealed industrial terminal instead of a rounded cruise stern.
  const sternCap=stern+1;
  mesh(g,ringSolid([
    {y:deck,points:chamferPlan(sternCap,0,19,42,4.2)},
    {y:deck+8.0,points:chamferPlan(sternCap-1.2,0,15,36,3.4)},
  ]).geometry,M.grey);
  for(const z of [-15,-7.5,0,7.5,15]){
    box(g,M.dark,sternCap-8.8,deck+4.1,z,.30,5.8,4.4);
    for(const dz of [-1.3,0,1.3])box(g,M.steel,sternCap-8.98,deck+4.1,z+dz,.08,5.0,.20);
  }
  box(g,M.steel,sternCap-9.1,deck+8.1,0,.16,.32,31);
  // A broad fore lantern and ZZQ markings make the selection model legible in
  // the hangar without introducing image assets or external textures.
  modelLabel(g,'ZZQ',S.length*.20,deck+1.7,S.deckHalfWidth*.98,18,4,Math.PI/2,'#e2dfd2');
  modelLabel(g,'ZZQ',S.length*.20,deck+1.7,-S.deckHalfWidth*.98,18,4,-Math.PI/2,'#e2dfd2');
  return {mast};
}
const none=()=>{};
export const createHoubei=o=>createNavalVessel(HOUBEI,{...o,glazing:houbeiWheelhouse,decorate:houbeiDetails});
export const createLiaoning=o=>createNavalVessel(LIAONING,{...o,glazing:liaoningIsland,fittings:liaoningGalleries,decorate:liaoningDeck});
export const createSpirit=o=>createNavalVessel(SPIRIT,{...o,decorate:spiritDetails,glazing:none,fittings:none});
export const createYamato=o=>createNavalVessel(YAMATO,{...o,decorate:yamatoDetails});
export const createIowa=o=>createNavalVessel(IOWA,{...o,decorate:iowaDetails});
export const createTyphoon=o=>createNavalVessel(TYPHOON,{...o,decorate:typhoonDetails,glazing:typhoonSailWindows,fittings:none});
export const createNoahsArk=o=>createNavalVessel(NOAHS_ARK,{...o,decorate:noahsArkDetails,glazing:noahsArkWindows});
