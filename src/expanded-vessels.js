import * as THREE from 'three';
import {HOUBEI,LIAONING,SPIRIT,YAMATO,IOWA,TYPHOON} from './expanded-vessel-layout.js';
import {createNavalVessel,mesh,box,tube,rail,battleshipDetails} from './naval-vessels.js';
import {ringSolid,chamferPlan} from './solid.js';
import {bakeStatic} from './mesh-bake.js';
import {liaoningIsland,liaoningGalleries,liaoningDeck} from './liaoning.js';
import {Periscope} from './submarine.js';
const TAU=2*Math.PI;
function label(g,text,x,y,z,w,h,rotation=0,ink='#d8dedb'){
  const c=document.createElement('canvas');c.width=1024;c.height=256;const ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle=ink;ctx.font='bold 165px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,135,1000);
  const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;
  const m=mesh(g,new THREE.PlaneGeometry(w,h),new THREE.MeshStandardMaterial({map:texture,transparent:true,roughness:.7,depthWrite:false}),x,y,z);m.rotation.y=rotation;
}
function mast(g,M,x,y,z,height,width){
  for(const side of [-1,1])tube(g,M.steel,[x,y,z+side*width*.25],[x,y+height,z],Math.max(.055,width*.017));
  for(let h=1;h<height;h+=2.2)tube(g,M.steel,[x,y+h,z-width*.25*(1-h/height)],[x,y+h+2,z+width*.25*(1-h/height)],.06);
  tube(g,M.steel,[x,y+height*.65,z-width/2],[x,y+height*.65,z+width/2],.1);
  const spin=new THREE.Group();spin.userData.dynamic=true;spin.position.set(x,y+height,z);
  box(spin,M.dark,0,0,0,.5,1.1,width*.85);bakeStatic(spin);g.add(spin);return spin;
}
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
function houbeiDetails(g,M,S){
  // Static batching places the hulls, cross-deck and houses in a common local frame.
  // Sample one continuous paint field across the seams and preserve the waterline.
  for(const material of [M.hull,M.port,M.grey,M.deck]){
    material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 vBoatPaint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n vBoatPaint=position;');
      shader.fragmentShader='varying vec3 vBoatPaint;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
        vec3 p=vBoatPaint*vec3(.49,.8,.55);
        float blotch=sin(p.x+.9*sin(p.z))+1.1*cos(p.y+.63*p.x)+.55*sin(p.z+1.8*p.x-p.y);
        vec3 paint=mix(vec3(.50,.56,.57),vec3(.12,.29,.49),smoothstep(-.45,-.40,blotch));
        paint=mix(paint,vec3(.037,.105,.24),smoothstep(1.07,1.12,blotch));
        float hullLettering=smoothstep(.52,.72,diffuseColor.r);
        diffuseColor.rgb=mix(diffuseColor.rgb,paint,.88*(1.-hullLettering)*smoothstep(-.12,.16,vBoatPaint.y));`);
    };
  }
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
  const spin=mast(g,M,-2.4,12.8,0,3.1,3.65);
  for(const side of [-1,1]){
    const dome=mesh(g,new THREE.SphereGeometry(.42,12,8),M.white,4.3,roof.y+.32,side*1.85);
    dome.scale.y=.84;
  }
  return {spin};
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
    // The two intakes face forward alongside the cockpit.
    const intakeZ=side*.49;
    fairing(g,enamel,intakeZ,[[-2.65,1.19,.27,.16],[-1.68,1.39,.44,.3],[-.48,1.41,.48,.34],[-.20,1.44,.46,.33]]);
    const mouth=mesh(g,new THREE.CircleGeometry(1,28),M.rubber,-.192,1.44,intakeZ);
    mouth.rotation.y=Math.PI/2;mouth.scale.set(.27,.385,1);
    label(g,S.number,.30,.88,side*1.34,2.6,.26,side<0?Math.PI:0,'#283951');
  }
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
  mesh(g,ringSolid([{y:11,points:chamferPlan(-12,0,17,12,2.8)},{y:29,points:chamferPlan(-18,0,15,10,2.7)}]).geometry,M.grey);
  mesh(g,ringSolid([{y:27.9,points:chamferPlan(-17.65,0,15.35,10.34,2.7)},{y:30,points:chamferPlan(-18.3,0,15.34,10.3,2.7)}]).geometry,M.dark);
  for(let z=-3;z<=3;z+=1.5)tube(g,M.steel,[-23.5,30.08,z],[-13.05,30.08,z],.10);
  for(const side of [-1,1])for(let x=-48;x<45;x+=11){const raft=mesh(g,new THREE.CapsuleGeometry(.65,3.5,4,12),M.grey,x,12,side*15.5);raft.rotation.z=Math.PI/2;}
  const spin=mast(g,M,19,40.8,0,6.5,6.2);mast(g,M,-46,13,0,23,7);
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
  for(const side of [-1,1])label(g,'大和',-109,5.5,side*11.5,7,2,side<0?Math.PI:0);
  return {spin};
}
function typhoonDetails(g,M,S){
  const rubber=new THREE.MeshStandardMaterial({color:0x3a4042,roughness:.72,metalness:.07});
  const panel=new THREE.MeshStandardMaterial({color:0x383e40,roughness:.77,metalness:.05});
  const D=S.deckY;
  // The long, shallow casing crown blends the flat centreline into the shoulders.
  // Its width follows the same section outline used for the visible hull.
  const stations=[-.48,-.42,-.32,-.18,.05,.24,.34,.41,.465,.49];
  const crownAt=x=>.54*Math.cos(Math.PI*x/S.length);
  fairing(g,rubber,0,stations.map(f=>{
    const x=S.length*f;
    return [x,D-.48, .48+crownAt(x),S.deckHalfWidthAt(x,1)];
  }),36);
  M.grey.map=null;M.grey.color.copy(rubber.color);
  for(const side of [-1,1])for(let i=0;i<10;i++){
    const x=11+i*4.7,z=side*3.4;
    const skin=D-.48+(.48+crownAt(x))*Math.sqrt(1-(z/S.deckHalfWidthAt(x,1))**2);
    const hatch=box(g,panel,x,skin+.055,z,4.45,.11,5.55);
    hatch.rotation.x=side*.027;hatch.rotation.z=-.54*Math.PI/S.length*Math.sin(Math.PI*x/S.length);
  }
  fairing(g,rubber,0,[[-37,D,.35,1.3],[-29,D+.55,1.48,4.7],[-21,D+.95,2.07,6.55],[-10,D+1.05,2.12,6.7],[-4,D+.78,1.75,5.1],[3,D+.18,.82,2.1],[6,D+.05,.28,.65]]);
  for(const [x,h] of [[-21,2.3],[-17,3.5],[-13,2.85]]){
    tube(g,M.rubber,[x,14.35,0],[x,14.4+h,0],.19);
    tube(g,M.steel,[x,14.1+h,0],[x,14.9+h,0],.10);
  }
  const periscope=new Periscope(S.periscope);g.add(periscope.group);
  const sternFin=(y,x,l,w)=>({y,points:chamferPlan(x,0,l,w,w*.35)});
  mesh(g,ringSolid([sternFin(-.2,-74.3,19.4,2.3),sternFin(5.4,-75.4,10.8,1.52),sternFin(11.1,-77.3,5.65,.86)]).geometry,rubber);
  for(const side of [-1,1]){
    const tail=[[-78.8,side*4.0],[-80.0,side*14.1],[-76.9,side*14.25],[-70.2,side*4.5]];
    mesh(g,ringSolid([{y:-.38,points:tail},{y:.10,points:tail}]).geometry,rubber);
    fairing(g,rubber,side*5,[[-84.1,-4.7,.72,.67],[-81.7,-4.65,.90,.85],[-76.2,-4.2,1.38,1.25],[-69.5,-3.6,2.20,1.85]]);
    for(let x=-20.3;x<=-10;x+=1.65)box(g,M.glass,x,13.54,side*3.88,1.04,.55,.07);
  }
  return {periscope};
}
const none=()=>{};
export const createHoubei=o=>createNavalVessel(HOUBEI,{...o,decorate:houbeiDetails});
export const createLiaoning=o=>createNavalVessel(LIAONING,{...o,glazing:liaoningIsland,fittings:liaoningGalleries,decorate:liaoningDeck});
export const createSpirit=o=>createNavalVessel(SPIRIT,{...o,decorate:spiritDetails,glazing:none,fittings:none});
export const createYamato=o=>createNavalVessel(YAMATO,{...o,decorate:yamatoDetails});
export const createIowa=o=>createNavalVessel(IOWA,{...o,decorate:battleshipDetails});
export const createTyphoon=o=>createNavalVessel(TYPHOON,{...o,decorate:typhoonDetails,glazing:none,fittings:none});
