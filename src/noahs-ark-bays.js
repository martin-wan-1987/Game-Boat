import * as THREE from 'three';
import {mesh,tube} from './naval-vessels.js';
import {NOAHS_ARK} from './noahs-ark-layout.js';

// These are the actual cuts in the shell's main side strake. The pocket
// liners and their coamings use the same edges as the shipwright's opening.
const machineryOpenings=[
  {from:-132,to:-69,bottom:.10,top:.84},
  {from:-45,to:16,bottom:.10,top:.84},
];
const intakeOpenings=Array.from({length:3},(_,row)=>{
  const bottom=.16+row*.19;
  return {from:35,to:105-row*3.4,bottom,top:bottom+.177};
});
export const ARK_BAY_OPENINGS=[...machineryOpenings,...intakeOpenings];

// Roof station, lateral jog's longitudinal run, and the lower end of its
// continuation on the side wall. The two forward seams stop above fittings.
export const ARK_FRAME_JOINTS={width:.56,stations:[
  [-165,1.5,0],[-126,-3,0],[-60,4,0],[92,3.5,.79],[136,-3,.54],
]};

function perforatedMetal(material){
  const size=64,pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const row=Math.floor(y/16),dx=((x+8*(row%2))%16)-7.5,dy=y%16-7.5;
    const distance=Math.hypot(dx,dy);
    const value=distance<3.9?62:distance<5.4?(dy>0?247:158):226;
    pixels.set([value*.94,value*.98,value,255],4*(y*size+x));
  }
  const texture=new THREE.DataTexture(pixels,size,size);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;texture.anisotropy=4;
  texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
  const perforated=material.clone();
  perforated.name='Ark perforated intake screens';perforated.map=texture;
  return perforated;
}

// A strip between two lines on the moulded shell describes the back plates,
// flared reveals, canted weather hoods and their end caps in the same frame.
function sidePlating(surface,side,batches){
  const point=(x,t,depth)=>surface(x,1,t,side,depth);
  function quad(material,a,b,c,d){
    if(!batches.has(material))batches.set(material,{positions:[],uvs:[],indices:[]});
    const {positions,uvs,indices}=batches.get(material),base=positions.length/3;
    for(const p of [a,b,c,d]){
      positions.push(p.x,p.y,p.z);
      uvs.push(p.x/1.8,p.y/1.8);
    }
    if(side===1)indices.push(base,base+1,base+2,base,base+2,base+3);
    else indices.push(base,base+2,base+1,base,base+3,base+2);
  }
  function band(material,x0,x1,t0,z0,t1,z1,shift=0){
    const spans=Math.ceil((x1-x0)/3);
    let lower=point(x0,t0,z0),upper=point(x0+shift,t1,z1);
    for(let i=1;i<=spans;i++){
      const x=x0+(x1-x0)*i/spans;
      const nextLower=point(x,t0,z0),nextUpper=point(x+shift,t1,z1);
      quad(material,lower,nextLower,nextUpper,upper);
      lower=nextLower;upper=nextUpper;
    }
  }
  function end(material,x,t0,t1,back,front){
    quad(material,point(x,t0,front),point(x,t0,back),point(x,t1,back),point(x,t1,front));
  }
  function plate(material,x0,x1,t0,t1,back,front){
    band(material,x0,x1,t0,front,t1,front);
    band(material,x0,x1,t0,back,t0,front);
    band(material,x0,x1,t1,front,t1,back);
    end(material,x0,t0,t1,front,back);end(material,x1,t0,t1,back,front);
  }
  return {point,quad,band,end,plate};
}

function machineryBay(w,M,screen,{from,to,bottom,top}){
  const back=-1.8,lip=.14;
  w.band(M.lining,from,to,bottom,back,top,back);
  w.band(M.dark,from,to,bottom,lip,bottom,back);
  w.band(M.dark,from,to,top,back,top,lip);
  w.end(M.dark,from,bottom,top,back,lip);w.end(M.dark,to,bottom,top,lip,back);
  w.plate(M.trim,from-.48,to+.48,bottom-.026,bottom,-.04,lip);
  w.plate(M.dark,from-.48,to+.48,top,top+.018,-.04,lip);
  for(const x of [from-.23,to+.23])w.plate(M.dark,x-.23,x+.23,bottom,top,-.04,lip);

  const columns=7,pitch=(to-from-1.5)/columns,rise=(top-bottom-.04)/3;
  for(let row=0;row<3;row++){
    const low=bottom+.018+row*rise,high=low+rise;
    w.plate(M.trim,from+.1,to-.1,low,low+.014,back,-.18);
    for(let col=0;col<columns;col++){
      const left=from+.75+col*pitch+.16,right=left+pitch-.32;
      if((row+col)%2===0){
        w.plate(M.dark,left,right,low+.018,high-.008,back,-.48);
        w.band(screen,left+.21,right-.21,low+.034,-.45,high-.020,-.45);
      }else{
        // Discharge slot with a silver eyebrow and two stand-off cheeks.
        const sill=low+.032,lintel=low+rise*.70;
        w.plate(M.trim,left,left+.48,sill,lintel,back,-.05);
        w.plate(M.trim,right-.48,right,sill,lintel,back,-.05);
        w.plate(M.panel,left-.08,right+.08,lintel-.030,lintel,back,.07);
        w.band(M.light,left-.08,right+.08,lintel,.07,high-.015,-.51);
        w.band(M.trim,left+.24,right-.24,sill,-.07,sill+.038,-.49);
      }
    }
  }
}

function bowIntakes(w,M,screen){
  const leftPost=64.5,rightPost=77.7,screenDepth=-.26;
  for(const {from,to,bottom,top} of intakeOpenings){
    // Each screen fills a real opening. Its bevels, posts and adjacent
    // exhaust mouth meet edge to edge without a plate behind the mesh.
    for(const [left,right] of [[from,leftPost],[rightPost,to]]){
      const low=bottom+.015,high=top-.015;
      w.band(M.trim,left+.30,right-.30,bottom,.02,low,screenDepth);
      w.band(screen,left+.30,right-.30,low,screenDepth,high,screenDepth);
      w.band(M.dark,left+.30,right-.30,high,screenDepth,top,.02);
      for(const [x0,x1] of [[left,left+.30],[right-.30,right]]){
        w.band(M.dark,x0,x1,bottom,.02,top,.02);
      }
      w.end(M.lining,left+.30,low,high,screenDepth,.02);
      w.end(M.lining,right-.30,low,high,.02,screenDepth);
    }
    const low=bottom+.044,high=top-.035;
    w.band(M.trim,leftPost,rightPost,bottom,.10,low,-1.2);
    w.band(M.rubber,leftPost,rightPost,low,-1.2,high,-1.2);
    w.band(M.panel,leftPost,rightPost,high,-1.2,top,.14);
    w.end(M.dark,leftPost,bottom,top,-1.2,.06);
    w.end(M.dark,rightPost,bottom,top,.06,-1.2);
  }
}

function frameJoints(w,M,surface,side){
  const half=NOAHS_ARK.length/2,roofFrom=surface(-half,3,1,side).x,roofTo=surface(half,3,1,side).x;
  const halfStrip=ARK_FRAME_JOINTS.width/2;
  for(const [roof,jog,stop] of ARK_FRAME_JOINTS.stations){
    const x=2*half*(roof+jog-roofFrom)/(roofTo-roofFrom)-half;
    const ribbon=(strip,t0,t1)=>w.quad(M.lining,
      surface(x-halfStrip,strip,t0,side,.12),surface(x+halfStrip,strip,t0,side,.12),
      surface(x+halfStrip,strip,t1,side,.12),surface(x-halfStrip,strip,t1,side,.12));
    ribbon(2,0,1);
    ribbon(1,stop,1);
  }
}

function foreFixtures(w,M){
  const x=151.5,span=4.6,low=.17,high=.71;
  w.plate(M.lining,x,x+span,low,high,-.02,.22);
  for(const start of [low+.035,low+.285]){
    w.quad(M.warning,w.point(x+.27,start,.25),w.point(x+span-.27,start+.11,.25),
      w.point(x+span-.27,start+.23,.25),w.point(x+.27,start+.12,.25));
  }
  // Forward running-light fairing tapers flush into the side belt.
  const ribs=[[171.4,.139,.162,.11],[175.8,.108,.197,.55],
    [180.3,.091,.229,.85],[182.8,.101,.218,.72],[184,.144,.182,.17]];
  for(let i=1;i<ribs.length;i++){
    const [a,lo,hi,da]=ribs[i-1],[b,lb,hb,db]=ribs[i];
    const skin=(ta,oa,tb,ob,tc,oc,td,od,material)=>w.quad(material,
      w.point(a,ta,oa),w.point(b,tb,ob),w.point(b,tc,oc),w.point(a,td,od));
    skin(lo,da,lb,db,hb,db,hi,da,i===3?M.light:M.glass);
    skin(hi,da,hb,db,hb,.03,hi,.03,M.trim);
    skin(lo,.03,lb,.03,lb,db,lo,da,M.lining);
  }
}

function hazardPlate(w,M,x,bottom,width,height){
  const end=x+width,top=bottom+height;
  w.plate(M.dark,x,end,bottom,top,0,.20);
  const stripe=width/7;
  for(let i=0;i<3;i++){
    const start=x+stripe*(.4+2*i);
    w.band(M.warning,start,start+stripe*.75,bottom+height*.11,.24,top-height*.11,.24,stripe*.85);
  }
}

function sternPipes(g,w,M){
  const vectorUp=new THREE.Vector3(0,1,0);
  for(let i=0;i<4;i++){
    const x=-154+i*4.35,elbow=w.point(x,.91,.65);
    w.plate(M.lining,x-.84,x+.84,.065,.89,0,.11);
    const pipePoints=[[.055,.20],[.105,.57],[.78,.57],[.865,.60],[.91,.65],[.949,1.0],[.965,1.56]]
      .map(([t,depth])=>w.point(x,t,depth));
    const bend=new THREE.CatmullRomCurve3(pipePoints);
    mesh(g,new THREE.TubeGeometry(bend,20,.43,8,false),M.dark);
    for(const t of [.13,.48,.77]){
      tube(g,M.trim,w.point(x,t-.006,.55).toArray(),w.point(x,t+.006,.55).toArray(),.49);
    }
    const mouth=w.point(x,.965,1.58),direction=mouth.clone().sub(elbow).normalize();
    const cuff=mesh(g,new THREE.CylinderGeometry(.77,.58,.82,12,1,true),M.dark,...mouth.toArray());
    cuff.quaternion.setFromUnitVectors(vectorUp,direction);
    const plug=mesh(g,new THREE.CircleGeometry(.70,12),M.rubber,...mouth.toArray());
    plug.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),direction);
  }
}

export function buildArkBays(g,M,surface){
  const batches=new Map(),screen=perforatedMetal(M.grille);
  for(const side of [-1,1]){
    const w=sidePlating(surface,side,batches);
    frameJoints(w,M,surface,side);
    for(const cut of machineryOpenings)machineryBay(w,M,screen,cut);
    bowIntakes(w,M,screen);
    foreFixtures(w,M);
    sternPipes(g,w,M);
    for(const x of [-65.5,19.2])hazardPlate(w,M,x,.022,9.0,.12);
    hazardPlate(w,M,20,.79,11,.15);
    // Watertight cabinet between the racks; a small emergency beacon sits
    // in a protective silver rim instead of dominating the grey broadside.
    w.plate(M.dark,-60,-56.3,.49,.67,0,.30);
    w.plate(M.light,-59.65,-56.65,.502,.65,.25,.64);
    w.band(M.signal,-59.3,-57,.58,.67,.632,.67);
  }
  for(const [material,{positions,uvs,indices}] of batches){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    geometry.setIndex(indices);geometry.computeVertexNormals();
    mesh(g,geometry,material);
  }
}
