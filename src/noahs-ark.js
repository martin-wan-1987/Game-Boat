import * as THREE from 'three';
import {NOAHS_ARK as S,arkSection} from './noahs-ark-layout.js';
import {ARK_BAY_OPENINGS,buildArkBays} from './noahs-ark-bays.js';
import {buildArkRoof} from './noahs-ark-roof.js';
import {buildArkTransom,buildArkLowerTransom} from './noahs-ark-transom.js';
import {arkBulbGeometry} from './noahs-ark-bulb.js';
import {createHullLoft} from './hull-loft.js';
import {buildPropulsion} from './propulsion.js';
import {WeaponBattery} from './weapons.js';
import {bakeStatic} from './mesh-bake.js';
import {mesh} from './naval-vessels.js';

const TAU=2*Math.PI,half=S.length/2;
const mix=THREE.MathUtils.lerp;
function paint(name,color,roughness=.62,metalness=.22){
  return new THREE.MeshStandardMaterial({name,color,roughness,metalness});
}
function atlas(width,height,draw){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  draw(canvas.getContext('2d'),width,height);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  return map;
}
function materials(){
  return {
    panel:paint('Ark graphite ceramic plating',0x414247,.77,.18),
    shoulder:paint('Ark rolled shoulder plates',0x45464a,.72,.21),
    roof:paint('Ark sealed roof',0x494a4e,.78,.17),
    sill:paint('Ark sheer belt',0x37393b),
    lining:paint('Ark aperture recesses',0x202626,.82,.1),
    dark:paint('Ark weathered black alloy',0x3e4341,.58,.33),
    trim:paint('Ark exposed steel edges',0x53565b,.57,.42),
    light:paint('Ark equipment covers',0x73757a,.61,.30),
    glass:paint('Ark bridge glazing',0x17313b,.20,.44),
    grille:paint('Ark blue steel screens',0x586875,.67,.34),
    warning:paint('Ark ochre safety paint',0xb18b39,.7,.12),
    rubber:paint('Ark black seals',0x141a1b,.85,.06),
    signal:paint('Ark red identification bands',0xa74331,.64,.15),
  };
}

// The game waterline and the hull shader use the same local Y datum. Skin
// seams, openings and the red oxide underside are painted in model metres.
function lowerHullPaint(loft){
  const mat=paint('Ark welded lower hull and antifouling',0xffffff,.66,.16);
  mat.map=atlas(4096,256,(c,w,h)=>{
    const depth=S.hullTopY+S.draft+2;
    c.setTransform(w/S.length,0,0,-h/depth,w/2,h*(S.hullTopY+1)/depth);
    const coat=c.createLinearGradient(0,0,0,S.hullTopY);
    coat.addColorStop(0,'#343537');coat.addColorStop(1,'#48494b');
    c.fillStyle=coat;c.fillRect(-half,-S.draft-1,S.length,depth);
    c.beginPath();c.moveTo(-half,-S.draft-1);
    for(let j=0;j<=128;j++){
      const keel=loft.point(j/128,0,1);
      c.lineTo(keel.x,keel.y*.69+.25);
    }
    c.lineTo(half,-S.draft-1);c.closePath();c.fillStyle='#582923';c.fill();
    c.lineWidth=.06;c.strokeStyle='rgba(28,31,31,.39)';
    for(let row=0;row<5;row++){
      const y=S.hullTopY-row*4;
      c.beginPath();c.moveTo(-half,y);c.lineTo(half,y);
      for(let x=-half+(row%2)*11;x<half;x+=22){c.moveTo(x,y);c.lineTo(x,y-4);}
      c.stroke();
    }
    for(const centre of [-125,-33,63,143])for(let row=0;row<2;row++)for(let i=0;i<12;i++){
      c.fillStyle='#202426';c.beginPath();c.arc(centre+i*2.1,6+row*.98,.25,0,TAU);c.fill();
    }
  });
  return mat;
}

// Sample both skins on the lower loft's production stations. Extra cuts for
// the equipment bays are interpolated on those segments, including at the
// sheer seam. All fittings use the same ruled faces and true outward normal.
function surfaceOf(sections){
  function pair(x,strip,side){
    const u=THREE.MathUtils.clamp((x+half)/S.length,0,1)*(sections.length-1);
    const i=Math.min(Math.floor(u),sections.length-2),f=u-i;
    const a=sections[i],b=sections[i+1];
    const p=a[strip].clone().lerp(b[strip],f),q=a[strip+1].clone().lerp(b[strip+1],f);
    p.z*=side;q.z*=side;
    return {a,b,p,q};
  }
  return (x,strip,t,side,outset=0)=>{
    const {a,b,p,q}=pair(x,strip,side);
    if(!outset)return p.lerp(q,t);
    const axis=b[strip].clone().sub(a[strip]).lerp(b[strip+1].clone().sub(a[strip+1]),t);
    axis.z*=side;
    const normal=axis.cross(q.clone().sub(p)).normalize().multiplyScalar(side);
    return p.lerp(q,t).addScaledVector(normal,outset);
  };
}

function sheet(g,material,xs,ys,point,reverse=false,cut=()=>false){
  const positions=[],uv=[],indices=[],stride=ys.length;
  for(let i=0;i<xs.length;i++)for(let j=0;j<ys.length;j++){
    const p=point(xs[i],ys[j]);
    positions.push(p.x,p.y,p.z);uv.push(i/(xs.length-1),j/(ys.length-1));
    if(i+1===xs.length||j+1===ys.length||cut((xs[i]+xs[i+1])/2,(ys[j]+ys[j+1])/2))continue;
    const a=i*stride+j,b=a+stride,c=a+1,d=b+1;
    indices.push(...(reverse?[a,c,b,c,d,b]:[a,b,c,c,b,d]));
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setIndex(indices);geom.computeVertexNormals();
  return mesh(g,geom,material);
}

function upperShell(g,M,xs,surface){
  const wallRows=[...new Set([0,1,...ARK_BAY_OPENINGS.flatMap(b=>[b.bottom,b.top])])].sort((a,b)=>a-b);
  const open=(x,t)=>ARK_BAY_OPENINGS.some(b=>x>b.from&&x<b.to&&t>b.bottom&&t<b.top);
  const finishes=[M.sill,M.panel,M.shoulder,M.roof];
  for(const side of [-1,1])for(let strip=0;strip<finishes.length;strip++){
    sheet(g,finishes[strip],xs,strip===1?wallRows:[0,1],
      (x,t)=>surface(x,strip,t,side),side<0,strip===1?open:undefined);
  }
}

// An end-face coordinate is its fraction of height and signed fraction of
// the local breadth. Door skins, rebates, fasteners and cap all share its rake.
function endFace(section,sign){
  const bottom=section[0].y,top=section[3].y;
  const rows=section.slice(0,4).map(p=>(p.y-bottom)/(top-bottom));
  function point(v,s,outset=0){
    const strip=v<rows[1]?0:v<rows[2]?1:2;
    const lo=section[strip],hi=section[strip+1];
    const p=lo.clone().lerp(hi,(v-rows[strip])/(rows[strip+1]-rows[strip]));p.z*=s;
    const normal=new THREE.Vector3(hi.y-lo.y,lo.x-hi.x,0).normalize().multiplyScalar(sign);
    return p.addScaledVector(normal,outset);
  }
  return {point,rows};
}
function noseDoor(g,M,section,point){
  const height=section[3].y-section[0].y;
  const run=section[3].x-section[0].x;
  const along=Math.hypot(height,run),radius=section[0].z*.94;
  const centre=along-radius-.75;
  const angles=Array.from({length:33},(_,i)=>TAU*i/32);
  const cap=(z,h,depth)=>{
    const arc=centre+h;
    if(arc<0)return new THREE.Vector3(section[0].x+depth,section[0].y+arc,z);
    const v=arc/along;
    return point(v,z/point(v,1).z,depth);
  };
  const sample=(angle,r,depth)=>cap(Math.cos(angle)*r,Math.sin(angle)*r,depth);
  // The forward seal extends below the sheer seam. Its bottom follows the
  // vertical lower end and its crown follows the upper casing's true rake.
  const centreRadius=radius*.14;
  const disc=new THREE.CircleGeometry(centreRadius,32),pos=disc.attributes.position;
  for(let i=0;i<pos.count;i++){
    const p=cap(-pos.getX(i),pos.getY(i),.32);pos.setXYZ(i,p.x,p.y,p.z);
  }
  disc.computeVertexNormals();mesh(g,disc,M.dark);
  const discRadii=Array.from({length:9},(_,i)=>mix(centreRadius,radius*.69,i/8));
  sheet(g,M.dark,angles,discRadii,(a,r)=>sample(a,r,.32));
  for(const [inner,outer,d0,d1,material] of [
    [radius*.67,radius*.73,.32,.77,M.trim],[radius*.73,radius*.79,.77,.63,M.rubber],
    [radius*.79,radius*.95,.63,.98,M.panel],[radius*.95,radius,.98,.17,M.lining],
  ]){
    sheet(g,material,angles,[0,1],(a,t)=>sample(a,mix(inner,outer,t),mix(d0,d1,t)));
  }
  for(let i=0;i<12;i++){
    const a=TAU*i/12;
    sheet(g,M.light,[a-.13,a+.13],[0,1],(angle,t)=>sample(angle,radius*(.81+.12*t),1.01));
  }
  sheet(g,M.lining,[-.60*radius,.60*radius],[-.13,.13],(h,z)=>cap(z,h,.36));
}

function flankDetails(g,M,surface,stationXs){
  const beltMat=paint('Ark segmented rubbing strip',0xffffff,.6,.28);
  beltMat.map=atlas(1024,32,(c,w,h)=>{
    c.fillStyle='#252c2c';c.fillRect(0,0,w,h);
    for(let i=0;i<16;i++){
      const x=i*64;c.fillStyle='#373e3e';c.fillRect(x+3,5,58,21);
      c.fillStyle=i%3?'#737d7c':'#b8c3bb';c.fillRect(x+7,10,i%3?3:13,6);
    }
  });
  beltMat.map.wrapS=THREE.RepeatWrapping;beltMat.map.repeat.x=4;
  const badge=paint('Ark bow registry',0xffffff);
  badge.map=atlas(512,160,(c,w,h)=>{
    c.clearRect(0,0,w,h);c.fillStyle='#14171a';c.font='bold 144px sans-serif';
    c.fillText('01',15,137);c.fillStyle='#a83a2a';c.fillRect(236,82,111,29);
    c.fillStyle='#272b2e';c.fillRect(244,122,112,5);c.fillRect(244,134,76,4);
  });
  badge.transparent=true;badge.depthWrite=false;
  for(const side of [-1,1]){
    sheet(g,beltMat,stationXs,[.80,.98],(x,t)=>surface(x,0,t,side,.06),side<0);
    const start=side>0?116:146,end=side>0?146:116;
    const badgeXs=Array.from({length:13},(_,i)=>mix(start,end,i/12));
    // UVs follow the printed orientation even on the opposite side.
    sheet(g,badge,badgeXs,[.07,.52],(x,t)=>surface(x,1,t,side,.18));
  }
}

export function createNoahsArk({quality='high'}={}){
  const g=new THREE.Group();g.name=S.name;
  const low=quality==='low',stations=low?72:128;
  const sections=Array.from({length:stations+1},(_,i)=>arkSection(i/stations));
  const xs=sections.map(r=>r[0].x),surface=surfaceOf(sections);
  const cuts=[...new Set([...xs,...ARK_BAY_OPENINGS.flatMap(b=>[b.from,b.to])])].sort((a,b)=>a-b);
  const M=materials(),loft=createHullLoft(S),shell=lowerHullPaint(loft);
  g.add(loft.buildMesh(shell,shell,stations,low?16:26));
  mesh(g,arkBulbGeometry(S),paint('Ark integrated forefoot fairing',0x3c4144,.72,.20));
  upperShell(g,M,cuts,surface);
  for(const sign of [-1,1]){
    const section=sign<0?sections[0]:sections.at(-1),{point,rows}=endFace(section,sign);
    sheet(g,M.panel,rows,[-1,1],point,sign<0);
    if(sign<0){
      buildArkTransom(g,M,point);
      buildArkLowerTransom(g,M,(v,s,outset=0)=>{
        const p=loft.point(0,v,1);
        return p.set(p.x-outset,p.y,p.z*s);
      });
    }
    else noseDoor(g,M,section,point);
  }
  flankDetails(g,M,surface,xs);
  buildArkBays(g,M,surface);
  buildArkRoof(g,M,surface);
  const propulsion=buildPropulsion(S);g.add(propulsion.group);bakeStatic(g);
  const weapons=new WeaponBattery(S.weapons);g.add(weapons.group);
  g.userData={vessel:S,loft,patches:loft.buildPatches(low?18:26,low?10:14),propulsion,weapons};
  return g;
}
