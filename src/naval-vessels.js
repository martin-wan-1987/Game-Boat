import * as THREE from 'three';
import {DESTROYER,BATTLESHIP,PILOT} from './new-vessel-layout.js';
import {createHullLoft} from './hull-loft.js';
import {ringSolid,chamferPlan} from './solid.js';
import {buildPropulsion} from './propulsion.js';
import {WeaponBattery} from './weapons.js';
import {bakeStatic} from './mesh-bake.js';
import {drawFlightDeck,orientDeckText} from './flight-deck.js';
import {insideOutline} from './deck-surface.js';
const TAU=Math.PI*2,UP=new THREE.Vector3(0,1,0);
function mesh(g,geo,mat,x=0,y=0,z=0){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;g.add(m);return m;}
const box=(g,m,x,y,z,l,h,w)=>mesh(g,new THREE.BoxGeometry(l,h,w),m,x,y,z);
function tube(g,m,a,b,r=.06){const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),d=B.clone().sub(A),part=mesh(g,new THREE.CylinderGeometry(r,r,d.length(),10),m,...A.add(B).multiplyScalar(.5).toArray());part.quaternion.setFromUnitVectors(UP,d.normalize());return part;}
function tex(w,h,draw){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;}
function paintTexture(rust=0){return tex(512,512,(g,w,h)=>{
  g.fillStyle='#e4e6e4';g.fillRect(0,0,w,h);
  for(let i=0;i<1500;i++){g.fillStyle=i%2?'rgba(34,40,43,.055)':'rgba(245,239,221,.04)';g.fillRect((i*.6180339%1)*w,(i*.4142135%1)*h,1+i%5,1+i%8);}
  g.strokeStyle='rgba(30,40,45,.13)';g.lineWidth=1;for(let x=0;x<w;x+=128)g.strokeRect(x,0,128,512);
  for(let i=0;i<32;i++){g.fillStyle=`rgba(122,65,36,${rust*.6})`;g.fillRect((i*.6180339%1)*w,(i*.4142135%1)*h,1+i%3,7+i%38);}
});}
function paintHullNumber(g,S,side,w,py){
  g.save();g.translate(w*.927,py(S.hullTopY*.54));if(side<0)g.scale(-1,1);g.font=`${S.length<30?'bold ':''}${S.length<30?50:95}px Arial`;g.textAlign='center';g.lineWidth=3;g.strokeStyle='#3d464a';g.strokeText(S.number,0,0);g.fillStyle='#e0e0d9';g.fillText(S.number,0,0);g.restore();
}
function hullTexture(S,side){return tex(4096,512,(g,w,h)=>{
  const py=y=>(1-(y+S.draft+1)/(S.hullTopY+S.draft+2))*h;
  // On a patterned hull the shader supplies the base coat. Paint and
  // lettering on this canvas are a decal layer over that same 3D pattern.
  if(!S.appearance.camouflage){g.fillStyle=S.appearance.hull;g.fillRect(0,0,w,h);}
  g.fillStyle=S.appearance.antifoul;g.fillRect(0,py(-.25),w,h-py(-.25));
  g.fillStyle='#20282b';g.fillRect(0,py(.35),w,py(-.25)-py(.35));
  for(let i=0;i<2100;i++){g.fillStyle=i%2?'rgba(21,30,35,.055)':'rgba(235,223,194,.035)';g.fillRect((i*.6180339%1)*w,(i*.4142135%1)*h,1+i%12,1+i%8);}
  g.strokeStyle='rgba(23,32,39,.14)';g.lineWidth=1;for(let i=0;i<80;i++)g.strokeRect(i*w/80,0,w/80,h);
  for(let i=0;i<95;i++){
    const x=(i*.6180339%1)*w,top=py(.45+(i%7)*.53),len=8+i%51;
    const gradient=g.createLinearGradient(0,top,0,top+len);gradient.addColorStop(0,`rgba(122,67,39,${S.appearance.rust*2})`);gradient.addColorStop(1,'rgba(122,67,39,0)');g.fillStyle=gradient;g.fillRect(x,top,1+i%4,len);
  }
  const mark=S.appearance.paintHullMarkings??paintHullNumber;
  mark(g,S,side,w,py);
});}
// Metres in the deck atlas, measured from the centre of the painted circle.
function numberedHelipad(g,S){
  const {x,radius}=S.helipad;
  const halfLength=x+S.length/2-1.2;
  const edge=dx=>S.deckHalfWidthAt(x+dx,1)-.65;
  const aft=edge(-halfLength),mid=edge(0),fore=edge(halfLength);
  g.beginPath();
  g.moveTo(-halfLength,-aft);g.lineTo(0,-mid);g.lineTo(halfLength,-fore);
  g.lineTo(halfLength,fore);g.lineTo(0,mid);g.lineTo(-halfLength,aft);g.closePath();
  g.stroke();

  g.beginPath();
  g.arc(0,0,radius*.46,0,TAU);
  g.moveTo(radius*.46,0);g.lineTo(halfLength,0);
  g.moveTo(radius*1.62,-mid*.89);g.lineTo(radius*1.62,mid*.89);
  for(const side of [-1,1]){
    g.moveTo(0,side*radius*.88);g.lineTo(0,side*radius*1.38);
    g.moveTo(radius*1.18,side*radius);g.lineTo(radius*1.18,side*mid*.78);
  }
  g.stroke();

  const numberX=-(halfLength+radius)/2;
  orientDeckText(g,numberX,0);
  g.font=`bold ${radius*1.28}px Arial`;g.textAlign='center';g.textBaseline='middle';
  g.fillText(S.number,0,0,radius*1.65);
}
// Late-service Missouri's painted landing area, in deck metres from the transom.
function paintMissouriQuarterdeck(g,S,w,h){
  const aft=-S.length/2+6, length=29, centre=aft+length/2, radius=4.8;
  g.save();
  g.translate(w/2,h/2);g.scale(w/S.length,-h/(2*S.deckHalfWidth));
  g.beginPath();
  for(const [x,z] of S.deckOutline)g.lineTo(x,z*.90);
  g.closePath();g.clip();
  g.fillStyle='#514e4a';
  g.fillRect(aft,-S.deckHalfWidth,length,2*S.deckHalfWidth);
  g.strokeStyle='#ddd9cb';g.lineWidth=.34;
  g.beginPath();g.arc(centre,0,radius,0,TAU);
  g.moveTo(aft,0);g.lineTo(aft+length,0);g.stroke();
  g.setLineDash([1.25,.8]);g.beginPath();
  for(const x of [centre-radius,centre+radius]){
    g.moveTo(x,-S.deckHalfWidth);g.lineTo(x,S.deckHalfWidth);
  }
  g.stroke();g.restore();
}
const deckPaintById={ [BATTLESHIP.id]:paintMissouriQuarterdeck };
function deckTexture(S){return tex(4096,1024,(g,w,h)=>{
  g.fillStyle=S.appearance.deck;g.fillRect(0,0,w,h);
  if(S.appearance.planks){
    for(let i=0;i<220;i++){const z=i*h/220;g.fillStyle=i%3?'#8c7c66':'#9d8b70';g.fillRect(0,z,w,Math.max(1,h/220-1));
      g.strokeStyle='rgba(38,28,22,.22)';g.lineWidth=.6;for(let x=(i%3)*91;x<w;x+=280){g.beginPath();g.moveTo(x,z);g.lineTo(x,z+h/220);g.stroke();}}
  }
  deckPaintById[S.id]?.(g,S,w,h);
  for(let i=0;i<1500;i++){g.fillStyle='rgba(20,23,25,.05)';g.fillRect((i*.6180339%1)*w,(i*.4142135%1)*h,8+i%15,1+i%5);}
  drawFlightDeck(g,S,w,h);
  if(S.helipad){
    const {x,radius,marking}=S.helipad,sx=w/S.length,sy=h/(2*S.deckHalfWidth);
    g.save();g.translate(w/2+x*sx,h/2);g.scale(sx,sy);
    const numbered=marking==='numbered-rings';
    g.fillStyle=g.strokeStyle=numbered ? '#e3e1d6' : '#d0cdc0';
    g.lineWidth=numbered ? .24 : .17;
    g.beginPath();g.arc(0,0,radius,0,TAU);g.stroke();
    if(numbered)numberedHelipad(g,S);
    else{
      g.fillRect(-1.55,-2.1,.46,4.2);g.fillRect(1.09,-2.1,.46,4.2);g.fillRect(-1.1,-.23,2.2,.46);
      g.strokeStyle='#bda74e';g.lineWidth=5/sy;g.beginPath();g.moveTo(-88-x,0);g.lineTo(-57-x,0);g.stroke();
    }
    g.restore();
  }
});}
const materialCache=new WeakMap();
function camouflage(material,pattern,decalLayer){
  const colours=pattern.colours.map(c=>new THREE.Color(c));
  material.onBeforeCompile=shader=>{
    shader.uniforms.uCamoPalette={value:colours};shader.uniforms.uCamoScale={value:pattern.scale};shader.uniforms.uCamoDecals={value:decalLayer?1:0};
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vPaintLocal;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPaintLocal=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vPaintLocal;uniform vec3 uCamoPalette[4];uniform float uCamoScale;uniform float uCamoDecals;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 p=vPaintLocal/uCamoScale;float paintRegion=sin(p.x*1.4+p.y*.8+sin(p.z*1.7))+.62*cos(p.y*2.1-p.x*.7)+.48*sin(p.z*2.3+p.x*.5);
        vec3 camo=paintRegion<-.55?uCamoPalette[1]:paintRegion<.2?uCamoPalette[2]:paintRegion<.8?uCamoPalette[0]:uCamoPalette[3];
        diffuseColor.rgb=mix(camo,diffuseColor.rgb,diffuseColor.a*uCamoDecals);diffuseColor.a=1.0;`);
  };
  material.customProgramCacheKey=()=> 'naval-camouflage-overlay';
}
function materials(S){
  if(materialCache.has(S))return materialCache.get(S);
  const paint=paintTexture(S.appearance.rust);
  const result={hull:new THREE.MeshPhysicalMaterial({name:S.name+' hull',map:hullTexture(S,1),roughness:.48,metalness:.16,clearcoat:.32,clearcoatRoughness:.22}),
    port:new THREE.MeshPhysicalMaterial({name:S.name+' port hull',map:hullTexture(S,-1),roughness:.48,metalness:.16,clearcoat:.32,clearcoatRoughness:.22}),
    grey:new THREE.MeshStandardMaterial({name:'Painted naval structure',color:S.appearance.paint,map:paint,roughness:.60,metalness:.14,flatShading:true}),
    deck:new THREE.MeshStandardMaterial({name:'Working deck',map:deckTexture(S),roughness:.79,metalness:S.appearance.planks?.02:.14,flatShading:true}),
    nonSkid:new THREE.MeshStandardMaterial({name:'Non-skid fittings',color:S.appearance.deck,roughness:.82,metalness:.08}),
    dark:new THREE.MeshStandardMaterial({name:'Dark machinery',color:0x323d45,roughness:.52,metalness:.45}),
    glass:new THREE.MeshPhysicalMaterial({name:'Marine windows',color:0x162c39,roughness:.12,metalness:.47,clearcoat:1}),
    steel:new THREE.MeshStandardMaterial({name:'Railings',color:0x7d878d,roughness:.38,metalness:.75}),
    white:new THREE.MeshStandardMaterial({name:'Domes and life rafts',color:0xbfc6c5,roughness:.65}),
    rubber:new THREE.MeshStandardMaterial({name:'Rubber fendering',color:0x181d23,roughness:.82}),
    orange:new THREE.MeshStandardMaterial({name:'Lifesaving gear',color:0xc85723,roughness:.66}),
  };
  if(S.appearance.camouflage)for(const key of ['hull','port','grey'])camouflage(result[key],S.appearance.camouflage,key!=='grey');
  materialCache.set(S,result);return result;
}
function rail(g,M,points,y,{height=1.05,spacing=3,radius=.045}={}){
  const segments=[];
  let perimeter=0;
  for(let i=0;i<points.length-1;i++){
    const [a,b]=[points[i],points[i+1]],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(!length)continue;
    segments.push({a,b,start:perimeter,length});
    perimeter+=length;
    for(const h of [.5,1])tube(g,M,[a[0],y+height*h,a[1]],[b[0],y+height*h,b[1]],radius);
  }
  const intervals=Math.ceil(perimeter/spacing);
  const closed=points[0][0]===points.at(-1)[0]&&points[0][1]===points.at(-1)[1];
  for(let i=0,segment=0;i<intervals+(closed?0:1)&&intervals>0;i++){
    const along=perimeter*i/intervals;
    while(segment+1<segments.length&&segments[segment+1].start<=along)segment++;
    const {a,b,start,length}=segments[segment],t=(along-start)/length;
    const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
    tube(g,M,[x,y,z],[x,y+height,z],radius*1.35);
  }
}
function windows(g,M,S,houses=S.houses){
  for(const h of houses){
    const y=h.y1-.95;
    const t=(y-h.y0)/(h.y1-h.y0),width=h.w0+(h.w1-h.w0)*t,length=h.l0+(h.l1-h.l0)*t;
    const sideTilt=Math.atan2((h.w0-h.w1)/2,h.y1-h.y0),frontTilt=Math.atan2((h.l0-h.l1)/2,h.y1-h.y0);
    const W=S.windows??{spacing:2.2,width:1.5,height:.55,frontSpacing:1.4,frontWidth:1.15};
    for(const side of [-1,1])for(let x=h.x-h.l1*.40;x<=h.x+h.l1*.40;x+=W.spacing){
      box(g,M.dark,x,y,h.z+side*(width/2+.04),W.width,W.height,.09).rotation.x=-side*sideTilt;
      box(g,M.glass,x,y,h.z+side*(width/2+.10),W.width*.85,W.height*.78,.025).rotation.x=-side*sideTilt;
    }
    if(h.y1>=S.bridgeEye[1])for(let z=-h.w1*.34;z<h.w1*.4;z+=W.frontSpacing){
      box(g,M.dark,h.x+length/2+.04,y,h.z+z,.1,W.height*1.35,W.frontWidth).rotation.z=frontTilt;
      box(g,M.glass,h.x+length/2+.10,y,h.z+z,.025,W.height*1.08,W.frontWidth*.85).rotation.z=frontTilt;
    }
  }
}
function commonFittings(g,M,S,loft){
  const pilot=S.id==='pilot',r=pilot?.023:.065;
  rail(g,M.steel,[...S.deckOutline,S.deckOutline[0]],S.deckY,{height:pilot?.84:1.05,spacing:pilot?.85:3.5,radius:pilot?.023:.045});
  for(const side of [-1,1]){
    const anchor=loft.point(.93,.74,side),size=pilot?.14:.72;
    mesh(g,new THREE.CircleGeometry(size,12),M.dark,anchor.x,anchor.y,anchor.z+side*.03).rotation.y=side>0?0:Math.PI;
    tube(g,M.steel,[anchor.x,anchor.y,anchor.z+side*.1],[anchor.x,anchor.y-size*1.5,anchor.z+side*.1],size*.15);
    tube(g,M.steel,[anchor.x-size*.7,anchor.y-size*1.3,anchor.z+side*.1],[anchor.x+size*.7,anchor.y-size*1.3,anchor.z+side*.1],size*.2);
    for(let i=0;i<(pilot?4:18);i++){
      const x=-S.length*.4+i*S.length*.8/(pilot?4:18),z=side*(S.deckHalfWidthAt(x,side)-.45);
      box(g,M.dark,x,S.deckY+.13,z,pilot?.3:.9,pilot?.16:.25,pilot?.25:.6);
      for(const d of [-1,1])tube(g,M.steel,[x+d*(pilot?.1:.25),S.deckY,z],[x+d*(pilot?.1:.25),S.deckY+(pilot?.28:.65),z],r*2);
    }
    for(const x of pilot?[-3.5,-.4]:[-S.length*.22,0,S.length*.21]){
      const z=side*(S.deckHalfWidthAt(x,side)-.65),ring=mesh(g,new THREE.TorusGeometry(pilot?.23:.44,pilot?.07:.115,8,20),M.orange,x,S.deckY+(pilot?1:1.4),z);ring.rotation.y=0;
    }
  }
  for(const h of S.houses)for(const side of [-1,1]){
    for(let y=h.y0+.5;y<h.y1;y+=.34)tube(g,M.steel,[h.x-h.l0*.32,y,side*(h.w0/2+.13)],[h.x-h.l0*.32+.65,y,side*(h.w0/2+.13)],r*.6);
    box(g,M.dark,h.x-h.l0*.2,h.y0+1.05,side*(h.w0/2+.07),.75,1.65,.035);
  }
}
function vls(g,M,x,y,rows,cols){
  box(g,M.grey,x+(rows-1)*.68,y+.12,0,rows*1.36,.22,cols*1.12+.25);
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
    const z=(j-(cols-1)/2)*1.12;
    box(g,M.dark,x+i*1.36,y+.25,z,1.15,.06,.94);box(g,M.grey,x+i*1.36,y+.30,z,1.03,.065,.82);
    box(g,M.steel,x+i*1.36+.32,y+.35,z+.27,.2,.04,.08);
  }
}
function ledge(g,material,outline,y,thickness){
  mesh(g,ringSolid([{y:y-thickness,points:outline},{y,points:outline}]).geometry,material);
}
function groundTackle(g,M,S,y){
  const drum=S.beamWater*.039,stockX=S.length*.397;
  for(const side of [-1,1]){
    const z=S.deckHalfWidthAt(stockX,side)*.40*side;
    mesh(g,new THREE.CylinderGeometry(drum*1.19,drum*1.35,drum*.4,12),M.grey,stockX,y+drum*.2,z);
    mesh(g,new THREE.CylinderGeometry(drum*.92,drum,drum*.62,14),M.dark,stockX,y+drum*.66,z);
    mesh(g,new THREE.CylinderGeometry(drum*1.1,drum*1.1,drum*.20,14),M.steel,stockX,y+drum*1.04,z);
    const endX=S.length*.446,endZ=S.deckHalfWidthAt(endX,side)*.78*side;
    const dx=endX-stockX,dz=endZ-z,links=Math.ceil(Math.hypot(dx,dz)/(drum*.72));
    const race=box(g,M.grey,(stockX+endX)/2,y+.045,(z+endZ)/2,Math.hypot(dx,dz),.08,drum*.85);
    race.rotation.y=-Math.atan2(dz,dx);
    for(let i=1;i<=links;i++){
      const f=i/links,link=mesh(g,new THREE.TorusGeometry(drum*.23,drum*.069,4,8),M.dark,stockX+dx*f,y+drum*.28,z+dz*f);
      link.rotation.order='YXZ';link.rotation.y=race.rotation.y;link.rotation.x=i%2?Math.PI*.5:Math.PI*.12;link.scale.x=1.72;
    }
  }
}
function destroyerDetails(g,M,S){
  const D=S.deckY;
  groundTackle(g,M,S,D);
  vls(g,M,43,D,8,8);vls(g,M,-26,D,6,8);
  const mastBase=S.bridgeRoof.y;
  const bridge=S.houses[1],hangar=S.houses[2];
  ledge(g,M.grey,chamferPlan(bridge.x,0,bridge.l1+1,bridge.w1+2,bridge.corner),bridge.y1,.32);
  mesh(g,ringSolid([{y:mastBase,points:chamferPlan(8,0,15,9,1.7)},{y:mastBase+14,points:chamferPlan(8,0,7,5,1.1)}]).geometry,M.grey);
  const doorHeight=hangar.y1-D-.85,batter=(hangar.l0-hangar.l1)/(2*(hangar.y1-D));
  const sternFace=y=>hangar.x-hangar.l0/2+(y-D)*batter;
  for(const side of [-1,1]){
    box(g,M.dark,8,23,side*4.65,6,.09,.10).rotation.x=side*.10;
    const panel=box(g,M.glass,9,20,side*4.97,5.5,4,.12);panel.rotation.x=side*.12;
    for(let x=-7;x<=20;x+=7)mesh(g,new THREE.SphereGeometry(.8,14,10),M.white,x,17.15,side*5.7);
    for(let x=-44;x<=-39;x+=2.6){const raft=mesh(g,new THREE.CylinderGeometry(.4,.4,1.75,12),M.white,x,D+2.3,side*8.25);raft.rotation.z=Math.PI/2;}
    const doorY=D+doorHeight/2;
    box(g,M.dark,sternFace(doorY)-.08,doorY,side*3.6,.12,doorHeight,6.7).rotation.z=-Math.atan(batter);
    for(let y=D+.48;y<D+doorHeight;y+=.54)box(g,M.grey,sternFace(y)-.17,y,side*3.6,.10,.39,6.38);
    for(const x of [-50,-46,-42])box(g,M.dark,x,D+4.25,side*7.83,2.65,1.6,.12).rotation.x=-side*.11;
  }
  for(const [x,top,l,w] of [[-9,22,13,12],[-37,16.7,9,11]]){
    mesh(g,ringSolid([{y:D,points:chamferPlan(x+.35,0,l+1.6,w+2,2.1)},{y:12,points:chamferPlan(x,0,l,w,2)},{y:top,points:chamferPlan(x-1,0,l*.7,w*.7,1.5)}]).geometry,M.grey);
    box(g,M.dark,x-1,top+.03,0,l*.68,.08,w*.68);
    for(let z=-w*.3;z<w*.35;z+=.9)box(g,M.steel,x-1,top+.1,z,l*.65,.13,.14);
  }
  const spin=new THREE.Group();spin.position.set(8,mastBase+16,0);spin.userData.dynamic=true;
  box(spin,M.dark,0,0,0,1.3,.45,4.5);tube(spin,M.steel,[0,-2,0],[0,1.5,0],.10);bakeStatic(spin);g.add(spin);
  for(const [x,z] of [[-43,-5.5],[-43,5.5],[18,-6.5],[18,6.5]])tube(g,M.steel,[x,16,z],[x,22,z],.06);
  return {spin};
}
function battleshipDetails(g,M,S){
  const parent=g;g=new THREE.Group();parent.add(g);g.position.y=S.deckLift??0;
  const D=S.deckY-(S.deckLift??0);
  groundTackle(g,M,S,D);
  // Sister ships share the same staggered conning tower and paired oval uptakes.
  for(const house of S.houses.slice(1)){
    const top=house.y1-g.position.y;
    const outline=chamferPlan(house.x,house.z,house.l1+2,house.w1+3.1,house.corner+1);
    ledge(g,M.grey,outline,top,.38);
    rail(g,M.steel,[...outline,outline[0]],top,{height:.95,spacing:2.7});
  }
  const oval=(x,length,width)=>Array.from({length:20},(_,i)=>{
    const a=TAU*i/20;return [x+length*.5*Math.cos(a),width*.5*Math.sin(a)];
  });
  for(const [x,y,l,w] of [[-4,27,12,9.5],[-40,23,10,9]]){
    const lip=oval(x-1,l*.85,w*.9);
    mesh(g,ringSolid([{y:8.7,points:oval(x,l,w)},{y:y-1,points:oval(x-1,l*.79,w*.84)},{y:y-.78,points:lip},{y,points:lip}]).geometry,M.grey);
    ledge(g,M.dark,oval(x-1,l*.77,w*.83),y+.05,.08);
    for(const side of [-1,1]){
      tube(g,M.grey,[x+.9,10,side*w*.40],[x-.75,y+1,side*w*.4],.28);
      for(let h=12;h<y-2;h+=2.5)tube(g,M.steel,[x-l*.27,h,side*w*.43],[x+l*.18,h,side*w*.43],.06);
    }
  }
  for(const side of [-1,1]){
    const catwalk=chamferPlan(-27,side*8.3,39,2.6,.7);
    ledge(g,M.grey,catwalk,10.7,.4);rail(g,M.steel,[[-46,side*9.6],[-8,side*9.6]],10.7);
    for(const x of S.historicalFit===1945?[]:[-38,-25])for(let j=0;j<4;j++){
      const launcher=box(g,M.grey,x,12,side*(7.4+j*.82),7,1.0,.75);launcher.rotation.z=.1;
      box(g,M.dark,x+3.55,12.33,side*(7.4+j*.82),.09,.75,.65);
    }
    const tenderX=-53.6,tenderZ=side*9.8;
    const tenderPlan=(l,w)=>[[.53,0],[.20,.46],[-.25,.50],[-.46,.32],[-.46,-.32],[-.25,-.50],[.20,-.46]].map(([a,b])=>[tenderX+a*l,tenderZ+b*w]);
    mesh(g,ringSolid([{y:10,points:tenderPlan(8.4,1.1)},{y:11,points:tenderPlan(9.5,2.45)}]).geometry,M.white);
    ledge(g,M.dark,tenderPlan(8.8,1.94),11.06,.06);
    box(g,M.grey,tenderX-.2,11.38,tenderZ,2.8,.66,1.4);
    for(const dx of [-2.7,2.7]){
      tube(g,M.steel,[tenderX+dx,8.7,side*7.6],[tenderX+dx,13.8,side*8.3],.19);
      tube(g,M.steel,[tenderX+dx,13.8,side*8.3],[tenderX+dx,14.2,tenderZ],.14);
      tube(g,M.dark,[tenderX+dx,14.2,tenderZ],[tenderX+dx,11,tenderZ],.045);
    }
    for(let x=-49;x<48;x+=7.5){const raft=mesh(g,new THREE.CylinderGeometry(.45,.45,1.9,12),M.white,x,9.5,side*12.4);raft.rotation.z=Math.PI/2;}
  }
  // Lattice masts, radar dishes and yards; all stay on the same tower datum.
  for(const [x,y] of [[24,28],[-37,24]]){
    for(const z of [-2,2])tube(g,M.steel,[x-1,y,z],[x,48-(x<0?9:0),0],.17);
    for(let h=y;h<46-(x<0?9:0);h+=2.2){tube(g,M.steel,[x-1,h,-1.8],[x+1,h+2.2,1.8],.07);tube(g,M.steel,[x-1,h,1.8],[x+1,h+2.2,-1.8],.07);}
    for(const h of [y+4,y+10])tube(g,M.steel,[x,h,-8],[x,h,8],.12);
    for(const z of [-7,-4,4,7])tube(g,M.steel,[x,y+10,z],[x,y+14,z],.045);
  }
  const spin=new THREE.Group();spin.position.set(24,48,0);spin.userData.dynamic=true;
  box(spin,M.dark,0,0,0,.35,4.3,7.6);for(let z=-3.8;z<4;z+=.76)tube(spin,M.steel,[.19,-2,z],[.19,2,z],.045);bakeStatic(spin);g.add(spin);
  const dish=mesh(g,new THREE.SphereGeometry(1.8,16,12,0,TAU,0,Math.PI*.48),M.dark,33,31,0);dish.rotation.z=-Math.PI/2;
  for(let x=-115;x<115;x+=16)for(const side of [-1,1])box(g,M.grey,x,D+.4,side*Math.max(.5,S.deckHalfWidthAt(x,side)-1.5),1.1,.8,.75);
  return {spin};
}
function pilotDetails(g,M,S){
  const D=S.deckY;
  const cap=S.bridgeRoof,topThickness=.09;
  const roof=chamferPlan(cap.x,cap.z,cap.length,cap.width,.52);
  ledge(g,M.rubber,roof,cap.y-topThickness,.10);
  ledge(g,M.grey,roof,cap.y,topThickness);
  const label=tex(512,128,(c,w,h)=>{
    c.fillStyle='#d6a634';c.fillRect(0,0,w,h);c.fillStyle='#19252c';
    c.font='bold 90px Arial';c.textAlign='center';c.fillText('PILOT',w/2,98);
  });
  const lettering=new THREE.MeshStandardMaterial({map:label,roughness:.6});
  // The longitudinal grab rails leave the boarding strip accessible on both sides.
  for(const side of [-1,1]){
    const edge=S.deckOutline.filter(p=>p[1]*side>=0);
    for(let i=0;i<edge.length-1;i++)tube(g,M.rubber,[edge[i][0],D,edge[i][1]],[edge[i+1][0],D,edge[i+1][1]],.15);
    for(let x=-6;x<5;x+=1.2){const z=side*(S.deckHalfWidthAt(x,side)-.12);tube(g,M.rubber,[x+.35,D-.05,z],[x-.3,-.07,z],.09);}
    const plate=mesh(g,new THREE.PlaneGeometry(2,.5),lettering,-1,2.1,side*1.43);if(side<0)plate.rotation.y=Math.PI;
    box(g,M.dark,-3.5,2.45,side*1.32,.65,1.6,.06);
    tube(g,M.steel,[-3.4,3.1,side*1.56],[1.38,3.1,side*1.56],.033);
    for(const x of [-3.37,-1.5,.1,1.36])tube(g,M.steel,[x,3.03,side*1.32],[x,3.1,side*1.56],.025);
    tube(g,M.rubber,[-6,D-.16,side*2.10],[-2.2,D-.16,side*2.10],.13);
    // Stainless recovery frame and transom rail around the aft working deck.
    tube(g,M.steel,[-6.35,D,side*1.64],[-6.11,2.82,side*1.55],.052);
    tube(g,M.steel,[-5.68,D,side*1.64],[-6.11,2.82,side*1.55],.035);
    const vent=box(g,M.dark,-2.94,2.06,side*1.43,.58,.28,.048);
    for(let j=-1;j<=1;j++)box(g,M.steel,vent.position.x,2.06+j*.064,side*1.46,.51,.024,.032);
    for(const x of [-2.2,-.7,.8]){
      tube(g,M.steel,[x,2.9,side*1.46],[x+.23,3.25,side*1.46],.018);
      tube(g,M.steel,[x,3.08,side*1.46],[x+.42,3.08,side*1.46],.013);
    }
  }
  mesh(g,ringSolid([
    {y:D,points:chamferPlan(3.05,0,3.12,2.35,.42)},
    {y:D+.42,points:chamferPlan(2.84,0,2.65,1.84,.38)}
  ]).geometry,M.grey);
  box(g,M.rubber,3.1,D+.44,0,1.08,.046,.94);
  box(g,M.glass,3.1,D+.47,0,.95,.04,.80);
  tube(g,M.steel,[-6.11,2.82,-1.55],[-6.11,2.82,1.55],.052);
  tube(g,M.steel,[-1.8,3.75,0],[-1.8,6.25,0],.046);
  for(const z of [-.7,.7]){tube(g,M.steel,[-1.8,4.9,z],[-1.8,6.6,z],.017);tube(g,M.steel,[-2.3,4.9,z],[-1.3,4.9,z],.025);}
  const spin=new THREE.Group();spin.position.set(-1.8,4.55,0);spin.userData.dynamic=true;box(spin,M.white,0,0,0,.23,.18,1.2);bakeStatic(spin);g.add(spin);
  mesh(g,new THREE.SphereGeometry(.23,12,10),M.white,-2.5,3.96,0);
  const raft=mesh(g,new THREE.CapsuleGeometry(.22,.62,3,10),M.white,-2.83,4.12,.64);
  raft.rotation.z=Math.PI/2;
  for(const dx of [-.21,.21])tube(g,M.rubber,[-2.83+dx,4.12,.64],[-2.83+dx+.043,4.12,.64],.232);
  box(g,M.dark,-6.9,1.02,0,1.25,.16,2.4);rail(g,M.steel,[[-7.35,-1.2],[-7.35,1.2]],1.1,{height:.72,spacing:.6,radius:.022});
  for(let i=0;i<5;i++)tube(g,M.steel,[-6.2,.3+i*.2,-1.9],[-6.2,.3+i*.2,-1.55],.026);
  return {spin};
}
const details={destroyer:destroyerDetails,battleship:battleshipDetails,pilot:pilotDetails};
export function createNavalVessel(S,{quality='high',decorate=details[S.id],glazing=windows,fittings=commonFittings,visibleHouses=S.houses}={}){
  const g=new THREE.Group();g.name=S.name;const M=materials(S),loft=createHullLoft(S);
  g.add(loft.buildMesh(M.hull,M.port,quality==='low'?72:128,quality==='low'?16:26));
  if(S.deckStructure!==false){
    const deck=ringSolid([{y:S.hullTopY,points:S.deckOutline},{y:S.deckY,points:S.deckOutline}]).geometry;
    const pos=deck.attributes.position,uv=deck.attributes.uv;
    for(let i=0;i<pos.count;i++)uv.setXY(i,.5+pos.getX(i)/S.length,.5+pos.getZ(i)/(S.deckHalfWidth*2));
    mesh(g,deck,M.deck);
  }
  const patches=loft.buildPatches(quality==='low'?18:26,quality==='low'?10:14);
  for(const h of visibleHouses){const solid=ringSolid(h.rings);mesh(g,solid.geometry,M.grey);}
  glazing(g,M,S,visibleHouses);fittings(g,M,S,loft);const animated=decorate(g,M,S);
  for(const w of S.weapons){
    const [x,y,z]=w.position;
    const support=S.houses.filter(h=>h.y1<=y+.05&&insideOutline(h.rings.at(-1).points,x,z)).reduce((top,h)=>Math.max(top,h.y1),S.deckY);
    if(y>support+.1)mesh(g,new THREE.CylinderGeometry(w.width*.46,w.width*.48,y-support,20),M.grey,x,(y+support)/2,z);
    if(w.openMount){const tray=mesh(g,new THREE.CylinderGeometry(w.width*.7,w.width*.7,.18,20),M.grey,x,y-.09,z);tray.name=w.id+' gun platform';}
  }
  const propulsion=buildPropulsion(S);g.add(propulsion.group);const weapons=new WeaponBattery(S.weapons,S.battery);g.add(weapons.group);
  bakeStatic(g);g.userData={vessel:S,loft,patches,propulsion,weapons,...animated};return g;
}
export const createDestroyer=opts=>createNavalVessel(DESTROYER,{glazing:(g,M,S)=>windows(g,M,S,[S.houses[1]]),...opts});
export const createBattleship=opts=>createNavalVessel(BATTLESHIP,opts);
export const createPilot=opts=>createNavalVessel(PILOT,opts);
export {mesh,box,tube,rail,battleshipDetails};
