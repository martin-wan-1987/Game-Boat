import * as THREE from 'three';
import {TANKER as S,CARGO_TANKS,PIPE_BANK} from './tanker-layout.js';
import {createHullLoft} from './hull-loft.js';
import {bakeStatic} from './mesh-bake.js';
import {buildPropulsion} from './propulsion.js';
import {WeaponBattery} from './weapons.js';

function texture(width,height,draw){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  draw(canvas.getContext('2d'),width,height);
  const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;
}
function mesh(g,geo,mat,x=0,y=0,z=0){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;g.add(m);return m;}
const box=(g,mat,x,y,z,l,h,w)=>mesh(g,new THREE.BoxGeometry(l,h,w),mat,x,y,z);
function tube(g,mat,a,b,r=.07){
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),dir=end.clone().sub(start);
  const m=mesh(g,new THREE.CylinderGeometry(r,r,dir.length(),10),mat,...start.clone().add(end).multiplyScalar(.5).toArray());
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());return m;
}
function rail(g,mat,points,y){
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1],length=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.ceil(length/4.5);
    for(const h of [.55,1.05])tube(g,mat,[a[0],y+h,a[1]],[b[0],y+h,b[1]],.045);
    for(let j=0;j<n;j++){const f=j/n,x=a[0]+f*(b[0]-a[0]),z=a[1]+f*(b[1]-a[1]);tube(g,mat,[x,y,z],[x,y+1.06,z],.065);}
  }
}
function hullTexture(mirror){return texture(4096,512,(g,w,h)=>{
  const py=y=>(1-(y+S.draft+1)/(S.hullTopY+S.draft+2))*h;
  g.fillStyle='#75372e';g.fillRect(0,0,w,h);
  const colour=g.createLinearGradient(0,0,0,h);colour.addColorStop(0,'#8c4536');colour.addColorStop(.25,'#743b2f');colour.addColorStop(1,'#57302a');g.fillStyle=colour;g.fillRect(0,0,w,h);
  const antifouling=g.createLinearGradient(0,py(-.9),0,h);antifouling.addColorStop(0,'#965242');antifouling.addColorStop(.55,'#824031');antifouling.addColorStop(1,'#682f29');g.fillStyle=antifouling;g.fillRect(0,py(-.9),w,h-py(-.9));
  g.fillStyle='#26272b';g.fillRect(0,py(.65),w,py(-.9)-py(.65));
  for(let i=0;i<1700;i++){
    const x=(i*.6180339%1)*w,y=(i*.4142135%1)*h;
    g.strokeStyle=`rgba(${i%3?'47,42,29':'172,112,64'},${.03+(i%7)*.009})`;g.lineWidth=1+i%3;
    g.beginPath();g.moveTo(x,y);g.lineTo(x+Math.sin(i)*2,y+12+i%77);g.stroke();
  }
  g.strokeStyle='rgba(24,26,24,.19)';g.lineWidth=1;
  for(let x=0;x<w;x+=w/58){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();}
  for(let y=0;y<h;y+=h/13){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}
  g.save();g.translate(w*.923,py(2.9));if(mirror)g.scale(-1,1);g.font='bold 35px Arial';g.textAlign='center';g.fillStyle='#e5dccb';g.fillText(S.number,0,0);g.restore();
  // Draft numerals are measured up from the keel; the loaded boot stripe
  // stays exposed above the sea when the ship sails in ballast.
  for(const t of [.04,.86]){g.save();g.translate(w*t,0);if(mirror)g.scale(-1,1);g.fillStyle='#dcd7c6';g.font='13px monospace';for(let metres=2;metres<24;metres+=2)g.fillText(String(metres),0,py(metres-S.draft));g.restore();}
});}
function deckTexture(){return texture(4096,1024,(g,w,h)=>{
  g.fillStyle='#865244';g.fillRect(0,0,w,h);
  const px=x=>(x+S.length/2)/S.length*w,pz=z=>(.5-z/S.beamWater)*h;
  for(let x=-225;x<220;x+=5){g.strokeStyle='rgba(30,27,24,.13)';g.lineWidth=1;g.beginPath();g.moveTo(px(x),0);g.lineTo(px(x),h);g.stroke();}
  for(let i=0;i<5000;i++){g.fillStyle=i%2?'rgba(18,17,15,.055)':'rgba(226,193,143,.045)';g.fillRect((i*.6180339%1)*w,(i*.4142135%1)*h,4+i%22,1+i%3);}
  g.strokeStyle='#b8a267';g.lineWidth=5;for(const z of [-30,30]){g.beginPath();g.moveTo(px(-147),pz(z));g.lineTo(px(170),pz(z));g.stroke();}
  g.strokeStyle='#c9bca2';g.lineWidth=5;g.beginPath();g.arc(px(111),pz(-21),h*8/S.beamWater,0,Math.PI*2);g.stroke();
  g.fillStyle='#d3c7ac';g.font='bold 42px Arial';g.textAlign='center';g.fillText('H',px(111),pz(-21)+13);
});}
function stowedAnchor(g,m,loft,side){
  const station=.962, height=.94;
  const seat=loft.point(station,height,side),forward=loft.point(station+.001,height,side).sub(seat);
  const anchor=new THREE.Group();
  anchor.position.copy(seat);
  anchor.rotation.y=-Math.atan2(forward.z,forward.x);
  g.add(anchor);
  const rim=mesh(anchor,new THREE.TorusGeometry(1.22,.26,8,18),m.deck,0,0,side*.2);
  rim.scale.y=.78;
  const recess=mesh(anchor,new THREE.CircleGeometry(1.24,18),m.black,0,0,side*.24);
  recess.scale.y=.78;
  if(side<0)recess.rotation.y=Math.PI;
  tube(anchor,m.dark,[0,.15,side*.47],[-.3,-3.5,side*.85],.32);
  for(const end of [-1,1]){
    const profile=new THREE.Shape();
    profile.moveTo(-.3,-3);profile.lineTo(end*1.8,-3.45);
    profile.lineTo(end*2.05,-1.8);profile.lineTo(end*1.26,-2.62);profile.lineTo(-.3,-3);
    mesh(anchor,new THREE.ExtrudeGeometry(profile,{depth:.44,bevelEnabled:false}),m.dark,0,0,side*.85-.22);
  }
}
function mooringWinch(g,m,x,y,z){
  box(g,m.deck,x,y+.22,z,5,.44,5.8);
  for(const side of [-1,1]){
    box(g,m.dark,x,y+.92,z+side*2.15,2.7,1.48,.32);
    tube(g,m.deck,[x,y+1.5,z+side*1.85],[x,y+1.5,z+side*1.6],1.36);
  }
  tube(g,m.dark,[x,y+1.5,z-2.68],[x,y+1.5,z+2.68],.42);
  tube(g,m.rail,[x,y+1.5,z-1.6],[x,y+1.5,z+1.6],.92);
}
function fittings(g,m,loft){
  const y=S.deckY;
  // Continuous raised cargo lines, actual manifolds, valves and expansion bends.
  for(const pipe of PIPE_BANK){
    const run=[[-145,y+1.35],...[-142,-42,45,164].flatMap(x=>[
      [x,y+1.35],[x+1.3,y+3],[x+4.3,y+3],[x+5.6,y+1.35]
    ]),[178,y+1.35]];
    const coating=pipe.z<0?m.pipe:m.rail;
    for(let j=1;j<run.length;j++)tube(g,coating,[...run[j-1],pipe.z],[...run[j],pipe.z],pipe.radius);
  }
  const rackHalfWidth=Math.max(...PIPE_BANK.map(p=>Math.abs(p.z)+p.radius))+.35;
  for(let x=-137;x<176;x+=13.8){
    box(g,m.dark,x,y+.63,0,.9,.34,rackHalfWidth*2);
    for(const side of [-1,1])box(g,m.deck,x,y+.25,side*(rackHalfWidth-.4),1,.5,.85);
  }
  const bayExtents=new Map();
  for(const {x,z} of CARGO_TANKS){
    const [port,starboard]=bayExtents.get(x)??[z,z];
    bayExtents.set(x,[Math.min(port,z),Math.max(starboard,z)]);
    box(g,m.deck,x+3,y+.14,z,4.6,.28,3.55);
    mesh(g,new THREE.CylinderGeometry(1.15,1.3,.65,18),m.pipe,x+3,y+.72,z);
    const hatch=mesh(g,new THREE.CylinderGeometry(1.18,1.18,.09,20),m.dark,x+3,y+1.09,z);
    for(let i=0;i<10;i++){const a=i*Math.PI/5;box(g,m.rail,x+3+Math.cos(a)*1.06,y+1.17,z+Math.sin(a)*1.06,.09,.09,.09);}
    tube(g,m.pipe,[x-4,y+.8,z],[x-4,y+3.4,z],.18);mesh(g,new THREE.SphereGeometry(.32,10,8),m.pipe,x-4,y+3.4,z);
  }
  // Tank vents in the same bay share a transverse header. The central
  // cargo lines pass over the header on the elevated pipe rack.
  for(const [x,[port,starboard]] of bayExtents){
    tube(g,m.pipe,[x-4,y+.66,port],[x-4,y+.66,starboard],.23);
  }
  for(const side of [-1,1]){
    for(const x of [-32,0,32]){
      tube(g,m.pipe,[x,y+1.5,side*4.8],[x,y+1.5,side*27],.68);
      for(const z of [12,20,26]){
        tube(g,m.pipe,[x,y+1.5,side*z],[x,y+2.6,side*z],.32);
        const wheel=mesh(g,new THREE.TorusGeometry(.55,.07,6,16),m.red,x,y+2.8,side*z);wheel.rotation.x=Math.PI/2;
        for(const d of [-.4,.4])tube(g,m.red,[x+d,y+2.8,side*z],[x-d,y+2.8,side*z],.04);
      }
      box(g,m.deck,x,y+1.6,side*28,3,2,2.5);
    }
  }
  rail(g,m.rail,[...S.deckOutline,S.deckOutline[0]],y+.12);
  for(const x of [-202,-130,-47,45,154,205]){
    for(const side of [-1,1]){const z=side*(S.deckHalfWidthAt(x,side)-2);for(const dx of [-.65,.65])mesh(g,new THREE.CylinderGeometry(.35,.47,1.1,10),m.dark,x+dx,y+.7,z);}
  }
  for(const side of [-1,1]){
    mooringWinch(g,m,-216,y,side*13);
    const edge=S.deckHalfWidthAt(-222,side);
    for(const z of [8,edge-3])for(const dx of [-.8,.8]){
      mesh(g,new THREE.CylinderGeometry(.48,.57,1.38,12),m.dark,-222+dx,y+.69,side*z);
    }
  }
  // Raised forecastle and chain/windlass deck, matched to bow photographs.
  const fore=new THREE.Shape();const pts=[[177,25],[203,19],[220,10],[229,1.3],[229,-1.3],[220,-10],[203,-19],[177,-25]];
  pts.forEach(([x,z],i)=>i?fore.lineTo(x,-z):fore.moveTo(x,-z));fore.closePath();
  const fg=new THREE.ExtrudeGeometry(fore,{depth:3,bevelEnabled:false});fg.rotateX(-Math.PI/2);mesh(g,fg,m.deck,0,y,0);
  rail(g,m.rail,[...pts,pts[0]],y+3);
  for(const side of [-1,1]){
    box(g,m.dark,192,y+3.4,side*11,5,.8,3);tube(g,m.steel,[184,y+4.2,side*11],[199,y+4.2,side*11],.6);
    for(let j=0;j<15;j++){const ring=mesh(g,new THREE.TorusGeometry(.32,.095,5,10),m.dark,199+j*1.3,y+3.25,side*11);ring.rotation.x=Math.PI/2+(j%2)*Math.PI/2;}
    stowedAnchor(g,m,loft,side);
  }
  for(const x of [-94,71,186]){
    tube(g,m.cream,[x,y,0],[x,y+25,0],.28);tube(g,m.cream,[x,y+19,-9],[x,y+19,9],.16);
    for(const side of [-1,1])tube(g,m.steel,[x,y+22,0],[x+21,y+9,side*24],.045);
    for(const z of [-6,6])box(g,m.dark,x,y+19,z,.6,1.3,.7);
  }
  // White twin-post cargo derricks in front of the aft house.
  for(const side of [-1,1]){
    tube(g,m.cream,[-142,y,side*20],[-142,y+23,side*20],.65);
    tube(g,m.cream,[-142,y+22,side*20],[-103,y+15,side*20],.39);
    tube(g,m.steel,[-142,y+25,side*20],[-103,y+15,side*20],.045);
    tube(g,m.steel,[-103,y+15,side*20],[-103,y+4,side*20],.04);
  }
  for(let x=-119;x<171;x+=28)for(const side of [-1,1])box(g,m.red,x,y+1.1,side*29,.8,1.3,.5);
}
function bridgeWing(g,paint,side){
  const wing=new THREE.Group();
  wing.position.x=-172;
  wing.scale.z=side;
  g.add(wing);

  const root=21.5,tip=37.5,length=13,post=32;
  const deck=27.725,landing=S.deckY+4.4,mid=(root+tip)/2;
  // Both transverse frames carry the wing down to the first accommodation
  // deck. Each plate includes its haunch, upright and diagonal in one profile.
  const frame=new THREE.Shape();
  frame.moveTo(root,deck-.45);
  frame.lineTo(tip,deck-.45);
  frame.lineTo(tip,deck-1.35);
  frame.lineTo(post+2.1,deck-1.55);
  frame.quadraticCurveTo(post,deck-1.8,post,deck-4);
  frame.lineTo(post,landing);
  frame.lineTo(post-1.35,landing);
  frame.lineTo(post-1.35,deck-7.1);
  frame.lineTo(root+2.6,landing);
  frame.lineTo(root+.65,landing);
  frame.lineTo(post-1.65,deck-4.65);
  frame.quadraticCurveTo(post-.45,deck-1.8,post-3.6,deck-1.65);
  frame.lineTo(root,deck-1.65);
  frame.closePath();

  const thickness=.8;
  const plate=new THREE.ExtrudeGeometry(frame,{depth:thickness,bevelEnabled:false,curveSegments:4});
  plate.rotateY(-Math.PI/2);
  box(wing,paint,0,landing-.3,(root+post)/2,length,.6,post-root);
  box(wing,paint,0,deck-.225,mid,length,.45,tip-root);
  for(const end of [-1,1]){
    mesh(wing,plate,paint,end*(length-thickness)/2+thickness/2,0,0);
    box(wing,paint,end*(length-.3)/2,deck+.55,mid,.3,1.1,tip-root);
  }
  box(wing,paint,0,deck+.55,tip-.15,length-.6,1.1,.3);
}
function accommodation(g,m){
  const base=S.deckY;
  for(let level=0;level<5;level++){
    const length=53-level*3.1,width=51-level*3.6,y=base+2.4+level*4.05;
    box(g,m.cream,-183,y,0,length,4,width);
    for(const side of [-1,1]){
      for(let x=-205+level*1.5;x<-162-level*1.5;x+=3.6)box(g,m.glass,x,y+.5,side*(width/2+.025),1.65,1.55,.09);
      const z=side*(width/2+1.2);box(g,m.cream,-183,y-1.75,z,length+1,.32,2.6);rail(g,m.rail,[[-183-length/2,z+side*1.2],[-183+length/2,z+side*1.2]],y-1.5);
    }
    for(const end of [-1,1])for(let z=-width/2+3.5;z<width/2-2;z+=4.4){
      box(g,m.glass,-183+end*(length/2+.07),y+.45,z,.14,1.35,1.9);
    }
  }
  // Open forward bridge band; the bridge camera sits just behind its glass.
  box(g,m.cream,-174,26.8,0,35,.7,43);
  const roof=S.bridgeRoof;box(g,m.cream,roof.x,roof.y-roof.thickness/2,roof.z,roof.length,roof.thickness,roof.width);
  box(g,m.cream,-192,28.75,0,1,3.4,43);
  for(const side of [-1,1])box(g,m.cream,-174,28.7,side*21.7,35,3.4,.4);
  for(let z=-20;z<=20;z+=3.5){box(g,m.glass,-156.3,28.8,z,.07,2.7,3.1);box(g,m.cream,-156.2,28.8,z+1.55,.38,3.4,.18);}
  for(const side of [-1,1]){
    bridgeWing(g,m.cream,side);
    // Lifeboats under davits, without crew.
    const boat=new THREE.Group();boat.position.set(-200,base+8,side*29);g.add(boat);
    const hull=mesh(boat,new THREE.SphereGeometry(1,18,8,0,Math.PI*2,Math.PI/2,Math.PI/2),m.orange);
    hull.scale.set(4.8,1.22,1.52);
    const strake=mesh(boat,new THREE.CylinderGeometry(1,1,.15,18),m.dark);strake.scale.set(4.8,1,1.52);
    const canopy=mesh(boat,new THREE.SphereGeometry(1,18,8,0,Math.PI*2,0,Math.PI/2),m.orange,0,.06,0);
    canopy.scale.set(4.6,1.04,1.48);
    for(const x of [-203,-197]){
      tube(g,m.cream,[x,base+6,side*26],[x,base+12,side*29],.24);
      tube(g,m.steel,[x,base+12,side*29],[x,base+8.6,side*29],.065);
    }
  }
  // The funnel casing is oval in plan. Its successive sides share each
  // section, so the stripe and canted cap follow one continuous casing.
  const sections=[
    {y:base+17.5, x:-197.2, rx:7.6, rz:5.5},
    {y:35.3, x:-197.6, rx:6.1, rz:4.7},
    {y:38.5, x:-198, rx:5.9, rz:4.55},
    {y:43.3, x:-198.6, rx:5.4, rz:4.2},
  ];
  const paint=[m.dark,m.red,m.dark];
  for(let band=0;band<paint.length;band++){
    const geo=new THREE.CylinderGeometry(1,1,1,24,1,true);
    const p=geo.attributes.position;
    for(let i=0;i<p.count;i++){
      const section=sections[band+Math.round(p.getY(i)+.5)];
      p.setXYZ(i,section.x+p.getX(i)*section.rx,section.y,1+p.getZ(i)*section.rz);
    }
    geo.computeVertexNormals();
    mesh(g,geo,paint[band]);
  }
  const top=sections.at(-1);
  const cap=mesh(g,new THREE.CylinderGeometry(1,1,.18,24),m.black,top.x,top.y,1);
  cap.scale.set(top.rx,1,top.rz);
  for(const [dx,dz,r] of [[-1.55,-1.85,1.22],[-1.55,1.85,1.22],[1.65,0,1.6]]){
    mesh(g,new THREE.CylinderGeometry(r,r,1.55,14,true),m.dark,top.x+dx,top.y+.8,1+dz);
  }
  const mast=new THREE.Group();mast.position.set(-171,31.2,0);
  tube(mast,m.cream,[0,0,0],[0,20,0],.22);for(const y of [5,12,18])tube(mast,m.cream,[0,y,-7],[0,y,7],.1);
  for(const z of [-6,-2,2,6])tube(mast,m.steel,[0,15,z],[0,20,z],.035);
  const radar=new THREE.Group();radar.position.set(0,11,0);radar.userData.dynamic=true;box(radar,m.cream,0,0,0,1,.7,6);bakeStatic(radar);mast.add(radar);g.add(mast);
  return radar;
}
export function createTanker({quality='high'}={}){
  const group=new THREE.Group();group.name=S.name;
  const physical=(name,color,roughness=.58,metalness=.09)=>new THREE.MeshPhysicalMaterial({name,color,roughness,metalness,clearcoat:.38,clearcoatRoughness:.26});
  const m={deck:physical('Weathered tanker deck',0x9a6656,.72),pipe:physical('Cargo pipe coatings',0x98685b,.48),
    cream:physical('Accommodation paint',0xd1d0b8,.61),rail:physical('Railings and bolts',0xaaa994,.46,.3),
    dark:physical('Deck machinery',0x393a36,.53,.2),black:physical('Funnel apertures',0x17191a,.75),
    red:physical('Valves and funnel band',0x863c31,.52),orange:physical('Lifeboats',0xaf693c,.67),
    steel:physical('Unpainted steel',0x858783,.34,.72),glass:physical('Bridge glazing',0x334950,.10,.12)};
  m.glass.transparent=true;m.glass.opacity=.38;m.glass.depthWrite=false;m.glass.clearcoat=1;
  const hullA=physical('Knock Nevis starboard paint',0xffffff,.53),hullB=physical('Knock Nevis port paint',0xffffff,.53);
  hullA.map=hullTexture(false);hullB.map=hullTexture(true);
  const deckMat=m.deck.clone();deckMat.name='Cargo deck surface';deckMat.map=deckTexture();deckMat.color.set(0xffffff);
  const loft=createHullLoft(S);group.add(loft.buildMesh(hullA,hullB,quality==='low'?100:180,quality==='low'?20:36));
  const shape=new THREE.Shape();S.deckOutline.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));shape.closePath();
  const deckGeo=new THREE.ShapeGeometry(shape);deckGeo.rotateX(-Math.PI/2);
  const pos=deckGeo.attributes.position,uv=deckGeo.attributes.uv;
  for(let i=0;i<pos.count;i++)uv.setXY(i,(pos.getX(i)+S.length/2)/S.length,.5-pos.getZ(i)/S.beamWater);
  mesh(group,deckGeo,deckMat,0,S.deckY,0);
  fittings(group,m,loft);const spin=accommodation(group,m),propulsion=buildPropulsion(S);group.add(propulsion.group);bakeStatic(group);
  const weapons=new WeaponBattery(S.weapons);group.add(weapons.group);
  group.userData={vessel:S,loft,patches:loft.buildPatches(quality==='low'?20:30,quality==='low'?12:16),mats:m,spin,propulsion,weapons};return group;
}
