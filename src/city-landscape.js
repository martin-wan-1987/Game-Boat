import * as THREE from 'three';

import {cityCoast, reclamationSector, RECLAMATION_SECTORS, PORT_HALF_CHANNEL, CITY_SCALE, SECTOR_COUNT, STEPS_PER_SECTOR, oldRadius as radius} from './city-coast.js';
import {housingPlots, accessAngle, QUAY_ANGLES, PORT_ANGLE, TRAFFIC_ROAD, RESPONSE_BAY, roadPlan, responseLanes, streetClearance, frontageFits, HOUSING_RADIUS} from './city-parcels.js';
import {buildAirport, buildHousing, buildPort} from './city-facilities.js';

import {TERRACE_Y, TOWN_RELIEF, wallHeight, wallCrown} from './city-mountain.js';
import {MAX_WALL_LEVEL} from './city-operations.js';
import {createMassif} from './city-massif.js';
import {makeCliffTransfer} from './city-cliff-port.js';
import {RUNWAY, createRunway} from './city-airport.js';

export {SECTOR_COUNT,wallHeight};
const wallInnerCrest = 3.85;
const TAU = Math.PI * 2;
const sectorArc = TAU / SECTOR_COUNT;
const slices = STEPS_PER_SECTOR * SECTOR_COUNT;
const baseCoast = cityCoast();

function radial(angle, r) {
  return {x: Math.sin(angle) * r, z: Math.cos(angle) * r};
}

// Cross section through the hill and its basalt shelf. Streets follow the terraces.
const hill = [
  [0, 49], [.12, 49], [.18, 46.5], [.24, 41], [.34, 40], [.39, 36], [.46, 32],
  [.55, 31.3], [.60, 28], [.67, 23.8], [.75, 23], [.81, 17], [.85, 12.5], [.915, 11],
  [.96, 4.2], [.998, 1.6], [1.018, .7], [1.048, -2.8], [1.10, -9],
];

function ground(angle, r) {
  let i = 1;
  while (i < hill.length - 1 && r > hill[i][0]) i++;
  const [r0, y0] = hill[i-1], [r1, y1] = hill[i];
  const t = (r - r0) / (r1 - r0);
  const original = THREE.MathUtils.lerp(y0, y1, t) + Math.min(1, r * 4) * (
    1.1 * Math.cos(angle * 3 - .9 + r * 2) + .85 * Math.sin(angle * 5 + r * 3));
  return TERRACE_Y/CITY_SCALE + original*TOWN_RELIEF*(1-THREE.MathUtils.smoothstep(r,.915,.998));
}

function polar(angle, fraction, elevation = 0) {
  const p = radial(angle,radius(angle));
  return [p.x * fraction, ground(angle, fraction) + elevation, p.z * fraction];
}

const colors = new Map();
function pigment(value) {
  if (!colors.has(value)) colors.set(value, new THREE.Color(value));
  return colors.get(value);
}

class Faces {
  constructor() { this.xyz = []; this.rgb = []; }
  triangle(a,b,c,color,brightness = 1) {
    this.xyz.push(...a,...b,...c);
    const {r,g,b: blue} = pigment(color);
    for (let i=0;i<3;i++) this.rgb.push(r * brightness,g * brightness,blue * brightness);
  }
  quad(a,b,c,d,color,brightness = 1) {
    this.triangle(a,b,c,color,brightness); this.triangle(a,c,d,color,brightness);
  }
  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz,3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb,3));
    geometry.computeVertexNormals(); geometry.computeBoundingSphere();
    return geometry;
  }
}

function randomStream() {
  let state = 8461;
  return () => { state = (Math.imul(1664525,state) + 1013904223) >>> 0; return state / 4294967296; };
}

function buildGround(faces, random) {
  for (let i = 0; i < slices; i++) {
    const a = i * TAU/slices, b = (i + 1) * TAU/slices;
    faces.triangle(polar(0,0),polar(a,hill[1][0]),polar(b,hill[1][0]),0x869269);
    for (let j = 2; j < hill.length; j++) {
      const [inner,y0] = hill[j-1], [outer,y1] = hill[j];
      const steep = (y0 - y1)/(154*(outer-inner));
      const color = outer > 1 ? 0x545b59 : steep > .65 ? 0x887f6e : steep > .36 ? 0x7c835f : 0x819468;
      const shade=.94+.09*random();
      if (outer <= .998) faces.quad(polar(a,inner),polar(a,outer),polar(b,outer),polar(b,inner),color,shade);
    }
  }
}

function roads(faces) {
  function roadStrip(left,right,point,color,count) {
    for(let i=0;i<count;i++) faces.quad(point(left,i/count),point(right,i/count),
      point(right,(i+1)/count),point(left,(i+1)/count),color);
  }
  const ringPoint = (r,t) => polar(TAU*t,r,.32);
  for (const r of [.145,.37,.585,.793,TRAFFIC_ROAD]) {
    roadStrip(r-.014,r+.014,ringPoint,0xd9c7a1,slices);
    roadStrip(r-.009,r+.009,(fraction,t)=>polar(TAU*t,fraction,.38),0x666d69,slices);
  }
  // The reserved service pavement spans the whole crew route, including both stops.
  for (const lane of responseLanes) {
    function edge(angle,offset,lift) {
      const {x,y,z}=roadPoint(angle,offset);
      return [x/CITY_SCALE,(y+lift)/CITY_SCALE,z/CITY_SCALE];
    }
    const seaward=RESPONSE_BAY.offset-RESPONSE_BAY.halfWidth, curb=RESPONSE_BAY.curb;
    const foot=(a,offset)=>{
      const {x,z}=roadPlan(a,offset);
      return [x/CITY_SCALE,streetGround(x,z)/CITY_SCALE-.18,z/CITY_SCALE];
    };
    for (let i=1;i<lane.length;i++) {
      const a=lane[i-1].angle,b=lane[i].angle;
      for (const [left,right,color,lift] of [[seaward,curb,0xb1a390,0],[seaward+.17,curb-.16,0x77796d,.028]]) {
        faces.quad(edge(a,right,lift),edge(a,left,lift),edge(b,left,lift),edge(b,right,lift),color);
      }
      // The flat apron is retained on the downhill side of the ring road.
      faces.quad(foot(a,seaward),foot(b,seaward),edge(b,seaward,0),edge(a,seaward,0),0x928c79);
    }
    for (const cut of [lane[0],lane.at(-1)]) {
      const a=cut.angle, section=[foot(a,seaward),edge(a,seaward,0),edge(a,curb,0),foot(a,curb)];
      faces.quad(...(cut===lane[0]? section.reverse() : section),0x928c79);
    }
  }
  // Radial climbing roads wind sideways through the terrace cuts.
  for (let index=0;index<SECTOR_COUNT;index++) {
    const point = (offset,t,up) => {
      const r = THREE.MathUtils.lerp(.14,.91,t), a = accessAngle(index,r) + offset / (r*154);
      return polar(a,r,up);
    };
    roadStrip(1.65,-1.65,(n,t)=>point(n,t,.33),0xc9ba99,26);
    roadStrip(1.18,-1.18,(n,t)=>point(n,t,.42),0x737773,26);
  }
}

// The surface is swept from an outer toe, up a battered face, across the crest,
// and down its city side. All sections sample identical angles at their joints.
function wallGeometry(index,level,selected,coast) {
  const coastal=(angle,offset,y)=>{
    const p=radial(angle,coast.radius(angle)+offset);
    return [p.x,TERRACE_Y+y,p.z];
  };
  const faces = new Faces(), h = wallHeight(level), start = index * sectorArc;
  const profile = [[3.4,-4],[3.4,1.1],[2.4,1.75],[.45,h-1.15],[.98,h-.65],
    [.98,h],[-wallInnerCrest,h],[-wallInnerCrest,h-.5],[-4.55,1.3],[-4.55,-4]];
  const concrete = [0x59666a,0xabb3ad,0x99a39f,0x77888b,0xd5d8cd,0xc5c9bd,0x82918f,0x8e9894,0x687773];
  function sweep(a,b,cross,shade) {
    for (let j=1;j<cross.length;j++) {
      const [x,y] = cross[j-1], [u,v] = cross[j];
      faces.quad(coastal(a,x,y),coastal(b,x,y),coastal(b,u,v),coastal(a,u,v),shade[j-1]);
    }
  }
  function end(angle,cross,reverse,color) {
    const points=cross.map(([x,y])=>coastal(angle,x,y));
    for(let j=1;j<points.length-1;j++) {
      if(reverse) faces.triangle(points[0],points[j+1],points[j],color);
      else faces.triangle(points[0],points[j],points[j+1],color);
    }
  }
  function capped(a,b,cross,color) {
    sweep(a,b,cross,[...Array(cross.length-1)].fill(color));
    end(a,cross,false,color);end(b,cross,true,color);
  }
  const trim = selected ? 0xffb94e : 0x668c88;
  for(let i=0;i<STEPS_PER_SECTOR;i++) {
    const a = start + i*TAU/slices, b = start + (i+1)*TAU/slices;
    sweep(a,b,profile,concrete);
    // The high-visibility line is mounted on the front fascia and the coping.
    sweep(a,b,[[1.005,h-.52],[1.005,h-.12],[.94,h+.03],[.32,h+.03]],[trim,trim,trim]);
    // Narrow metal rail on the city side, with open space between rails.
    for(const y of [h+.62,h+1.26]) sweep(a,b,[[-2.95,y],[-2.95,y+.13],[-3.07,y+.13],[-3.07,y]],
      [0x556963,0xaebbb2,0x61716b]);
    capped(a,a+.0017,[[-2.90,h],[-2.90,h+1.4],[-3.13,h+1.4],[-3.13,h]],0x677a72);
    if(i % 3 === 0) {
      capped(a,a+.006,[[4.4,-1],[4.4,.95],[1.25,h-.96],[.57,h-.96],[2.63,.9]],0x85918c);
    }
  }
  end(start,profile,false,0x727f7d);end(start+sectorArc,profile,true,0x727f7d);
  return faces.geometry();
}

// The longitudinal ridge and clipped ends give the masonry houses pitched, hipped roofs.
function tiledRoof() {
  const vertices=[], uv=[];
  function triangle(a,b,c,at,bt,ct) {vertices.push(...a,...b,...c);uv.push(...at,...bt,...ct);}
  const l=[-.5,-.5,.5],r=[.5,-.5,.5],bl=[-.5,-.5,-.5],br=[.5,-.5,-.5];
  const ridgeL=[-.32,.5,0],ridgeR=[.32,.5,0];
  for(const [a,b,c,d] of [[l,r,ridgeR,ridgeL],[br,bl,ridgeL,ridgeR]]) {
    triangle(a,b,c,[0,0],[1,0],[.82,1]);triangle(a,c,d,[0,0],[.82,1],[.18,1]);
  }
  triangle(r,br,ridgeR,[0,0],[1,0],[.5,1]);
  triangle(bl,l,ridgeL,[0,0],[1,0],[.5,1]);
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();
  return geometry;
}

// Three shared, mipmapped finishes preserve fine tile and window detail when zooming.
function surfaceFinish(kind) {
  const size=128, pixels=new Uint8Array(size*size*4), rand=randomStream();
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const u=(x+.5)/size, v=(y+.5)/size;
    let rgb;
    if(kind==='roof') {
      const course=Math.floor(v*13), joint=(u*24+(course%2)*.5)%1, run=(v*13)%1;
      const tile=202+15*Math.sin(joint*Math.PI*2)+(course%3)*4;
      const value=tile-(run<.10?35:0)-(joint<.075?22:0);
      rgb=[value+10,value,value-4];
    } else {
      const floors=kind==='tenement'?3:2, bays=kind==='tenement'?4:3;
      const bay=Math.floor(u*bays), story=Math.floor(v*floors), s=(u*bays)%1, t=(v*floors)%1;
      const door=bay===1 && story===0, sill=door?.045:.23, lintel=door?.80:.76;
      rgb=v>.96?[201,190,170]:v<.085?[164,154,135]:[245,240,227];
      if(s>.19 && s<.81 && t>sill-.06 && t<lintel+.045) rgb=[205,194,171];
      if(s>.25 && s<.75 && t>sill && t<lintel) {
        rgb=door?[91,91,75]:(s<.31 || s>.69)?[100,122,110]:
          Math.abs(s-.5)<.018 || Math.abs(t-.55)<.026?[177,185,167]:[88,116,120];
      }
      if(kind==='tenement' && t>.94) rgb=[214,206,186];
    }
    const grain=(rand()-.5)*11, i=(y*size+x)*4;
    rgb.forEach((value,k)=>{pixels[i+k]=Math.min(255,Math.max(0,value+grain));});pixels[i+3]=255;
  }
  const texture=new THREE.DataTexture(pixels,size,size);
  texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.LinearFilter;
  texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;
  return new THREE.MeshLambertMaterial({map:texture});
}

// Repeated structures share one GPU instance batch per primitive and finish.
function cityFinishes() {
  const cube=new THREE.BoxGeometry(1,1,1);
  const geometries = {
    box:cube,house:cube,tenement:cube,oct:new THREE.CylinderGeometry(.5,.5,1,8),
    taper:new THREE.CylinderGeometry(.34,.5,1,12), roof:tiledRoof(),
    fir:new THREE.ConeGeometry(.5,1,6), crown:new THREE.IcosahedronGeometry(.5,0),
  };
  const plain = new THREE.MeshLambertMaterial();
  const materials = {house:surfaceFinish('house'),tenement:surfaceFinish('tenement'),roof:surfaceFinish('roof')};
  return {geometries,materials,plain};
}

function details(root,{geometries,materials,plain}) {
  const batches = new Map(), matrix = new THREE.Object3D();
  function add(type,x,y,z,sx,sy,sz,angle,color) {
    matrix.position.set(x,y,z);matrix.rotation.set(0,angle,0);matrix.scale.set(sx,sy,sz);matrix.updateMatrix();
    if(!batches.has(type)) batches.set(type,[]);
    batches.get(type).push([matrix.matrix.clone(),color]);
  }
  function finish() {
    for(const [type,items] of batches) {
      const material=materials[type] ?? plain;
      const mesh=new THREE.InstancedMesh(geometries[type],material,items.length);
      mesh.name=`城镇细部 ${type}`;
      items.forEach(([transform,color],index)=>{mesh.setMatrixAt(index,transform);mesh.setColorAt(index,pigment(color));});
      mesh.computeBoundingSphere();mesh.castShadow=mesh.receiveShadow=true;root.add(mesh);
    }
  }
  return {add,finish};
}

function localBuilder(detail,x,base,z,yaw) {
  const c=Math.cos(yaw), s=Math.sin(yaw);
  return (type,u,y,v,w,h,d,color,turn=0)=>detail.add(type,x+u*c+v*s,base+y,z-u*s+v*c,w,h,d,yaw+turn,color);
}

function serviceQuay(place) {
    // The deck is supported on paired timber piles and floats above mean sea level.
    place('box',0,3.1,7.2,24,1.2,6.4,0x796951);
    for(let u=-10;u<=10;u+=5) for(const v of [4.8,9.6]) {
      place('oct',u,-.9,v,.79,8.7,.79,0x675d4b);
      place('oct',u,3.95,v,.88,.42,.88,0xa08d6d);
    }
    for(const side of [-1,1]) {
      place('box',side*7.5,4.55,6,2.6,1.8,1.7,0x966746);
      place('box',side*7.8,5.75,6,1.7,.62,1.2,0xb58c5c);
    }
    // The shore sheds stand on a piled landing above the irregular rock toe.
    place('box',0,6.75,-8.4,18,.7,6.8,0x8f8d7f);
    for(const u of [-8,0,8]) for(const v of [-11,-5.8])
      place('oct',u,-.9,v,.9,15.2,.9,0x706e61);
    for(let i=0;i<12;i++)
      place('box',0,3.64+i*.29,4.45-i*.84,2.7,.36,1.02,0xb5a68b);
    for(const u of [-4.7,4.7]) place('box',u,9.5,-8.4,7,4.8,5.3,0xa5a695);
    place('roof',-4.7,12.6,-8.4,7.7,1.8,5.9,0x677d79);
    place('roof',4.7,12.6,-8.4,7.7,1.8,5.9,0x8b6a50);
    place('oct',0,7.6,6.7,1.0,8.0,1.0,0xb3a480);
    place('box',.8,11.52,6.7,5.9,.44,.5,0x8a8167);
    place('box',3.48,9.85,6.7,.12,3.0,.12,0x4a4f48);
}

function settlement(detail,faces,random,clearPlot,addObstacle) {
  const plaster=[0xe3d4b5,0xe8cba9,0xe7dbbd,0xcbbba5,0xd5b498,0xd4cfb9];
  const tiles=[0xa35c46,0xc07b59,0x8b5749,0xab7056,0x8d796c,0xc18760,0x777d77];
  const foliage=[0x3d6349,0x668355,0x6f8556,0x4d7450,0x547f5d];
  const pick = colors => colors[Math.floor(random()*colors.length)];
  function plant(a,r,conifer) {
    const [x,y,z]=polar(a,r), h=3.6+random()*4.9, w=h*(.49+.24*random()), yaw=random()*TAU;
    // Consume the same seed stream when a construction plot requires a clearing.
    const add=clearPlot(x*CITY_SCALE,z*CITY_SCALE,w*CITY_SCALE*(conifer?.5:.74)) ? () => {} : detail.add;
    add('oct',x,y+h*.19,z,.46,h*.52,.46,yaw,0x74664f);
    if(conifer) {
      add('fir',x,y+h*.49,z,w,h*.65,w,yaw,pick(foliage));
      add('fir',x,y+h*.75,z,w*.72,h*.58,w*.70,yaw+.5,0x4f7956);
    } else {
      const leaf=pick(foliage);
      add('crown',x,y+h*.67,z,w*1.14,h*.75,w*.94,yaw,leaf);
      for(const offset of [0,2.5,4.3]) {
        const b=yaw+offset, l=w*(.72+.22*random());
        add('crown',x+w*.27*Math.sin(b),y+h*(.48+.12*random()),z+w*.26*Math.cos(b),
          l,l*(.82+.18*random()),l*.87,b,leaf);
      }
    }
  }
  function building(a,r,w,d,h,form) {
    const [x,y,z]=polar(a,r), yaw=a+(random()-.5)*.23, place=localBuilder(detail,x,y,z,yaw);
    const tile=pick(tiles), tenement=form==='tenement', roofH=tenement?1.6:2.1;
    const footingDepth=d+.32, footingWidth=w+.32;
    const fits=depth=>{
      // The uphill side of the plinth remains fixed while its street-facing edge recedes.
      const offset=(depth-footingDepth)/2;
      return frontageFits((x+offset*Math.sin(yaw))*CITY_SCALE,(z+offset*Math.cos(yaw))*CITY_SCALE,
        yaw,footingWidth*CITY_SCALE/2,depth*CITY_SCALE/2);
    };
    let depth=footingDepth;
    if(!fits(depth)) {
      let low=0,high=depth;
      while((high-low)*CITY_SCALE>.01) {
        const mid=(high+low)/2;
        if(fits(mid)) low=mid; else high=mid;
      }
      depth=low;
    }
    // Keep the collision footprint beside the renderer's source geometry.
    // The local builder applies this same yaw and CITY_SCALE to the mesh.
    addObstacle(x*CITY_SCALE,z*CITY_SCALE,yaw,footingWidth*CITY_SCALE/2,depth*CITY_SCALE/2);
    place('box',0,-.60,(depth-footingDepth)/2,footingWidth,2.0,depth,0x9f9481);
    place(tenement?'tenement':'house',0,h/2+.33,0,w,h,d,pick(plaster));
    place('box',0,h+.32,0,w+.66,.35,d+.65,0xb1a187);
    if(tenement && random()<.27) {
      place('box',0,h+.68,0,w+.35,.52,d+.38,0xbdb29c);
      place('box',-w*.09,h+1.46,-d*.12,w*.56,1.22,d*.55,0xbdaf96);
      place('roof',-w*.09,h+2.5,-d*.12,w*.61,.94,d*.61,pick(tiles));
    } else {
      place('roof',0,h+.47+roofH/2,0,w+.80,roofH,d+.84,tile);
      place('box',0,h+.5+roofH,0,w*.64,.17,.29,0xa38467);
      place('box',w*.23,h+roofH*.76,0,.46,roofH+.6,.68,0x997a62);
    }
    if(tenement) {
      place('box',0,h*.57,d*.5+.28,w*.56,.28,.86,0xd6cbb1);
      place('box',0,h*.60,d*.5+.65,w*.55,.52,.1,0x788477);
    } else if(form==='shop') {
      place('box',0,2.23,d*.5+.57,w*.82,.20,1.25,pick([0xa5664e,0x72866e,0xc89c65]));
    }
  }
  // Terraces are subdivided by metric frontage. Small adjoining parcels share a lane;
  // passage widths and building rhythm vary with the district and the available arc.
  const districts=[
    {rows:[.285],lane:.309,front:[6.2,9.3],height:1.9},
    {rows:[.454,.535],lane:.495,front:[5.1,8.2],height:1.35},
    {rows:[.667,.742],lane:.705,front:[4.4,7.5],height:1.05},
    {rows:[.863],lane:.881,front:[4.6,8.1],height:1.0},
  ];
  districts.forEach(({rows,lane,front,height},district)=>{
    for(let sector=0;sector<SECTOR_COUNT;sector++) {
      const garden=(district===2 && sector===6)||(district===1 && sector===3);
      const a0=accessAngle(sector,lane), a1=accessAngle(sector+1,lane);
      const pad=3.0/(154*lane), lo=a0+pad, hi=a1-pad;
      for(let k=0;k<14;k++) {
        const a=THREE.MathUtils.lerp(lo,hi,k/14), b=THREE.MathUtils.lerp(lo,hi,(k+1)/14);
        const alley=(t,offset)=>polar(t,lane+Math.sin(t*13)*.005+offset,.50);
        faces.quad(alley(a,-.006),alley(a,.006),alley(b,.006),alley(b,-.006),0xb4a488);
        // Sections of old masonry support the downhill edge of each inhabited ledge.
        const r=rows.at(-1)+.023, bottom=[polar(a,r+.010,.05),polar(b,r+.010,.05)];
        const top=[polar(a,r+.010,1.05),polar(b,r+.010,1.05)];
        faces.quad(bottom[0],bottom[1],top[1],top[0],0x978c78);
        faces.quad(top[0],top[1],polar(b,r,1.05),polar(a,r,1.05),0xcaba98);
      }
      for(const [layer,baseR] of rows.entries()) {
        const start=accessAngle(sector,baseR), end=accessAngle(sector+1,baseR);
        let cursor=start+3.0/(baseR*radius(start)), block=0;
        while(cursor<end) {
          const density=baseR*radius(cursor), w=THREE.MathUtils.lerp(...front,random()), half=w*.5/density;
          const a=cursor+half, r=baseR+(.006*Math.sin(a*12+layer))+(random()-.5)*.006;
          if(a+half+3/density>end) break;
          const grove=garden || ((sector*2+district*3+block)%16===1);
          if(grove) {
            // Reserve the centre of the two public gardens for the civic hall and market.
            if(!garden || Math.abs(a-(sector+.5)*sectorArc)*density>12) {
              for(let k=0;k<5;k++) plant(a+(random()-.5)*w/density,r+(random()-.5)*.035,k%4===1);
            }
          } else {
            const form=district===0 || (district===1 && block%3!==0)?'tenement':block%5===0?'shop':'house';
            building(a,r,w,4.1+random()*2.25,(3.5+random()*1.7)*height+(form==='tenement'?2.8:0),form);
          }
          const gap=block%5===2?2.8+random()*2.2:.8+random()*1.6;
          cursor+=2*half+gap/density;block++;
        }
      }
    }
  });
  // Public halls occupy the two planted gaps in the street fabric.
  const landmarks=[
    {angle:3.5*sectorArc,r:.50,width:13.8,height:6.4,tower:true},
    {angle:6.5*sectorArc,r:.71,width:19.0,height:4.3,tower:false},
  ];
  for(const {angle,r,width,height,tower} of landmarks) {
    const [x,y,z]=polar(angle,r), place=localBuilder(detail,x,y,z,angle);
    place('box',0,-.35,0,width+2.5,2.1,8.5,0x9e927d);
    place('house',0,height/2+.4,0,width,height,6.9,0xd8c5a1);
    addObstacle(x*CITY_SCALE,z*CITY_SCALE,angle,(width+2.5)*CITY_SCALE/2,8.5*CITY_SCALE/2);
    place('roof',0,height+1.82,0,width+1.0,2.85,7.8,tower?0x846b5f:0x728780);
    if(tower) {
      const u=-width*.39;
      place('tenement',u,7.2,-.6,3.9,13.5,3.9,0xd3be97);
      place('box',u,14.05,-.6,4.4,.58,4.4,0xdaC8a5);
      place('oct',u,15.18,-.6,3.45,1.8,3.45,0x6b7a70);
      place('fir',u,17.87,-.6,4.6,3.65,4.6,0x567c74);
    } else {
      for(let j=-3;j<=3;j++) {
        place('box',j*2.8,2.05,4.85,.37,3.8,.37,0x817f68);
        place('roof',j*2.8,4.17,4.08,3.05,.72,2.3,j%2===0?0xb56d4f:0xc8ad7c);
      }
    }
  }
  for(let i=0;i<89;i++) {
    const r=[.196,.404,.627,.821,.935][i%5], a=random()*TAU, spread=3+random()*6;
    for(let k=0;k<4+(i%5);k++) {
      const t=a+(random()-.5)*spread*2/(r*radius(a)), f=r+(random()-.5)*.026;
      const nextRoad=Math.min(...Array.from({length:SECTOR_COUNT+1},(_,j)=>
        Math.abs(THREE.MathUtils.euclideanModulo(t-accessAngle(j,f)+Math.PI,TAU)-Math.PI)))*f*radius(t);
      if(nextRoad>3.55) plant(t,f,k%5===1);
    }
  }
}

function beacon(detail) {
  const base=ground(0,0), limestone=0xe3d6b6, verdigris=0x527e78;
  const add=(kind,y,w,h,d,color,yaw=0)=>detail.add(kind,0,base+y,0,w,h,d,yaw,color);
  add('oct',.32,33,.65,33,0xc4b99f,Math.PI/8);
  add('oct',.82,22,.7,22,limestone,Math.PI/8);
  add('house',2.8,11,3.5,10,0xd6b89a);
  for(const u of [-1,1]) {
    const pavilion=localBuilder(detail,u*7.0,base,0,0);
    pavilion('house',0,2.25,0,4.5,3.2,6.4,0xd9c5a2);
    pavilion('roof',0,4.74,0,5.2,1.58,7.2,0x647d75);
  }
  const parade=localBuilder(detail,0,base,0,0);
  for(let i=0;i<5;i++) parade('box',0,.82+i*.19,8-i*.59,6.4,.38,.85,0xd7cab1);
  add('box',4.68,12,.45,11,limestone);
  add('taper',12.2,8.7,15.1,8.7,limestone);
  add('taper',15.12,8.05,2.05,8.05,0xa9654c);
  add('oct',19.97,8,.52,8,0x506663);
  add('oct',20.47,7.2,.45,7.2,verdigris);
  add('oct',22.05,5.6,3.05,5.6,0xffcf75);
  for(let i=0;i<8;i++) {
    const a=TAU*i/8;
    detail.add('box',2.7*Math.sin(a),base+22.05,2.7*Math.cos(a),.42,3.22,.42,a,0x526966);
  }
  add('fir',25.05,7.9,3.15,7.9,verdigris);
  add('oct',27.1,.26,1.35,.26,0xe7d7b2);
}

// Fill grows out from the inhabited ledge. Both sides of its outer edge meet
// the mountain at the same elevation. A zero-width band keeps its topology.
function ledgeGeometry(coast) {
  const faces=new Faces();
  const cross=angle=>{
    const base=baseCoast.radius(angle), rim=coast.radius(angle);
    return [base*.998,base,Math.max(base,rim-8.8),Math.max(base,rim-5),rim];
  };
  const point=(angle,r)=>{
    const p=radial(angle,r);
    return [p.x,TERRACE_Y,p.z];
  };
  const palette=[0x8e9479,0xa49e7d,0xbfb9a3,0x949983];
  for(let i=0;i<slices;i++){
    const a=i*TAU/slices,b=(i+1)*TAU/slices,inner=cross(a),outer=cross(b);
    for(let j=1;j<inner.length;j++)
      faces.quad(point(a,inner[j-1]),point(a,inner[j]),point(b,outer[j]),point(b,outer[j-1]),palette[j-1]);
  }
  const geometry=faces.geometry();
  const normals=geometry.attributes.normal;
  for(let i=0;i<normals.count;i++) normals.setXYZ(i,0,1,0);
  return geometry;
}

function cityPoint(angle,fraction,up=0) {
  const [x,y,z]=polar(angle,fraction,up);
  return {x:x*CITY_SCALE,y:y*CITY_SCALE,z:z*CITY_SCALE,heading:angle};
}

function streetGround(x,z) {
  const a=Math.atan2(x,z);
  return CITY_SCALE*ground(a,Math.hypot(x,z)/(CITY_SCALE*radius(a)));
}
function roadPoint(angle,lane=0) {
  const p=roadPlan(angle,lane);
  const grade=lane<RESPONSE_BAY.curb ? roadPlan(angle,RESPONSE_BAY.curb) : p;
  return {...p,y:streetGround(grade.x,grade.z)+.39*CITY_SCALE};
}

// Foundations tie a level floor to every corner of its sloping site.
function foundation(detail,site,width,depth,heightAt) {
  const {x,z,heading}=site, c=Math.cos(heading), s=Math.sin(heading);
  const heights=[];
  for(const u of [-width/2,0,width/2]) for(const v of [-depth/2,0,depth/2])
    heights.push(heightAt(x+u*c+v*s,z-u*s+v*c));
  const floor=Math.max(...heights)+.18, bottom=Math.min(...heights)-.65;
  detail.add('box',x,(floor+bottom)/2,z,width,floor-bottom,depth,heading,0x918b79);
  return floor;
}

export function createCityLandscape() {
  const group=new THREE.Group();group.name='孤城岛与环岛海堤';
  const oldTown=new THREE.Group();
  oldTown.scale.setScalar(CITY_SCALE);group.add(oldTown);
  const finishes=cityFinishes(), random=randomStream(), terrain=new Faces(), detail=details(oldTown,finishes);
  const walkObstacles=[];
  const addObstacle=(x,z,yaw,halfWidth,halfDepth)=>walkObstacles.push({x,z,yaw,halfWidth,halfDepth});
  const airfield=cityPoint(3.5*sectorArc+.249,.495,1.35);
  const basePlots=housingPlots(0);
  const clearPlot=(x,z,margin)=>streetClearance(x,z)<margin || Math.hypot(x-airfield.x,z-airfield.z)<16.5+margin ||
    basePlots.some(p=>Math.hypot(x-p.x,z-p.z)<HOUSING_RADIUS+margin);
  buildGround(terrain,random);roads(terrain);settlement(detail,terrain,random,clearPlot,addObstacle);beacon(detail);detail.finish();
  const surface=new THREE.MeshLambertMaterial({vertexColors:true});
  const land=new THREE.Mesh(terrain.geometry(),surface);land.name='海岛岩层、梯地与街道';
  land.castShadow=land.receiveShadow=true;oldTown.add(land);
  const logistics=details(group,finishes);
  const originalGround=(x,z)=>ground(Math.atan2(x,z),Math.hypot(x,z)/baseCoast.radius(Math.atan2(x,z)))*CITY_SCALE;
  airfield.y=foundation(logistics,airfield,21.65,21.45,originalGround)+1.34;
  buildAirport(localBuilder(logistics,airfield.x,airfield.y,airfield.z,airfield.heading));
  logistics.finish();

  const mountain=createMassif(baseCoast);
  let coast=baseCoast, expansions=0;
  const ledge=new THREE.Mesh(ledgeGeometry(coast),surface);ledge.name='山腰筑堤台地';
  const slopes=new THREE.Mesh(mountain.terrain(coast),mountain.material());slopes.name='山脊、海崖与礁岸';
  ledge.castShadow=ledge.receiveShadow=slopes.castShadow=slopes.receiveShadow=true;
  const forest=mountain.forest(coast);
  group.add(ledge,slopes,forest,createRunway());
  function makeQuay(angle,offset,build) {
    const model=new THREE.Group(), batch=details(model,finishes);
    build(localBuilder(batch,0,0,0,0));batch.finish();
    group.add(model);model.rotation.y=angle;
    const move=()=>{
      const p=radial(angle,mountain.shoreRadius(angle,coast)+offset);
      model.position.set(p.x,0,p.z);
    };
    move();return {model,move};
  }
  const quays=QUAY_ANGLES.map(angle=>makeQuay(angle,0,serviceQuay));
  // The berth reference is the centre of the hull, outboard of the fenders.
  const port=makeQuay(PORT_ANGLE,39,buildPort);port.model.name='城港货运泊位';
  quays.push(port);

  const levels=Array(SECTOR_COUNT).fill(0);
  let selected=-1;
  const walls=levels.map((level,index)=>{
    const mesh=new THREE.Mesh(wallGeometry(index,level,false,coast),surface);
    mesh.name=`环岛海堤 ${index+1}`;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);return mesh;
  });
  function redraw(index) {
    walls[index].geometry.dispose();walls[index].geometry=wallGeometry(index,levels[index],index===selected,coast);
  }
  function setLevel(index,level) {
    if(levels[index]===level) return;
    levels[index]=level;redraw(index);
  }
  function setSelected(index) {
    if(selected===index) return;
    const previous=selected;selected=index;
    if(previous>=0) redraw(previous);
    if(selected>=0) redraw(selected);
  }
  // The surface morphs between two grades with matching vertices. The simulation
  // keeps using its finished defense line until construction publishes the next stage.
  let works=null;
  function beginWorks() {
    const next=cityCoast(expansions+1), bearing=(reclamationSector(expansions)+.5)*sectorArc;
    const start=coast.radius(bearing), range=next.radius(bearing)-start;
    const parts=[[ledge,ledgeGeometry(next)],[slopes,mountain.terrain(next)]].map(([mesh,finish])=>{
      const original=mesh.geometry, blend=original.clone();
      for(const key of ['position','normal','color']) {
        if(finish.hasAttribute(key)) blend.morphAttributes[key]=[finish.getAttribute(key)];
      }
      blend.computeBoundingSphere();
      mesh.geometry=blend;mesh.updateMorphTargets();
      return {mesh,original,finish};
    });
    works={next,bearing,start,range,parts,current:coast,t:0};
    forest.clearEarthworks(next);
  }
  function endWorks(commit) {
    for(const {mesh,original,finish} of works.parts) {
      mesh.geometry.dispose();
      mesh.geometry=commit?finish:original;
      (commit?original:finish).dispose();
      mesh.updateMorphTargets();
    }
    if(!commit) forest.clearEarthworks(coast);
    works=null;
  }
  function setConstructionProgress(fraction) {
    if(fraction<=0) {
      if(works) endWorks(false);
      return;
    }
    if(!works) beginWorks();
    works.current=cityCoast(expansions+fraction);
    works.t=(works.current.radius(works.bearing)-works.start)/works.range;
    for(const {mesh} of works.parts) mesh.morphTargetInfluences[0]=works.t;
  }
  function groundHeight(x,z) {
    const a=Math.atan2(x,z),r=Math.hypot(x,z),base=baseCoast.radius(a);
    if(r<=base) return ground(a,r/base)*CITY_SCALE;
    return mountain.elevation(a,r,coast,works?.next ?? coast,works?.t ?? 0);
  }
  function cityRadius(a) {
    return baseCoast.radius(a);
  }
  function coastRadius(a) {
    return coast.radius(a);
  }
  function insideObstacle(x,z,radius=0) {
    const all=walkObstacles.concat(housingObstacles);
    for(const obstacle of all) {
      const c=Math.cos(obstacle.yaw),s=Math.sin(obstacle.yaw);
      const dx=(x-obstacle.x)*c+(z-obstacle.z)*s;
      const dz=-(x-obstacle.x)*s+(z-obstacle.z)*c;
      if(Math.abs(dx)<=obstacle.halfWidth+radius && Math.abs(dz)<=obstacle.halfDepth+radius)return true;
    }
    return false;
  }
  function climbRoadDistance(x,z) {
    let nearest=Infinity;
    for(let sector=0;sector<SECTOR_COUNT;sector++) for(let i=0;i<=24;i++) {
      const fraction=.14+(.91-.14)*i/24;
      const angle=accessAngle(sector,fraction), p=polar(angle,fraction);
      const dx=x-p[0]*CITY_SCALE,dz=z-p[2]*CITY_SCALE;
      nearest=Math.min(nearest,Math.hypot(dx,dz));
    }
    return nearest;
  }
  // Navigation consumes this support query instead of approximating a slope or
  // walking through the instanced settlement. The city and its road edge share
  // the same `groundHeight` and coast polygon as rendering and operations.
  function walkHeight(x,z,radius=1.0) {
    const a=Math.atan2(x,z),r=Math.hypot(x,z),inner=cityRadius(a),outer=coastRadius(a);
    const wallBand=outer-5.5-radius<=r && r<=outer+1.4+radius;
    const inCity=r<=inner+radius || (r>inner && r<outer-5.5-radius);
    if(!inCity && !wallBand)return undefined;
    if(insideObstacle(x,z,radius))return undefined;
    if(wallBand)return wallCrown(levels[Math.floor(THREE.MathUtils.euclideanModulo(a,TAU)/sectorArc)]);
    const road=streetClearance(x,z)<=radius+1.5 || climbRoadDistance(x,z)<=radius+1.5;
    return groundHeight(x,z)+(road?.38*CITY_SCALE:0);
  }
  function constructionPoint(a,fraction) {
    const from=coast.radius(a),to=(works?.current ?? coast).radius(a),p=radial(a,THREE.MathUtils.lerp(from,to,fraction));
    return {...p,y:groundHeight(p.x,p.z)};
  }
  function setExpansion(count,nextLevels=levels) {
    const useFinished=works && count===expansions+1;
    const next=useFinished?works.next:cityCoast(count);
    if(works) endWorks(useFinished);
    if(count===expansions) return;
    const previous=coast;
    coast=next;expansions=count;
    if(!useFinished){
      ledge.geometry.dispose();ledge.geometry=ledgeGeometry(coast);
      slopes.geometry.dispose();slopes.geometry=mountain.terrain(coast);
    }
    if(!useFinished) forest.clearEarthworks(coast);
    walls.forEach((_,i)=>{
      // Within a sector every vertex is driven by the same radial gain.
      const mid=(i+.5)*sectorArc;
      if(previous.radius(mid)===coast.radius(mid) && levels[i]===nextLevels[i]) return;
      levels[i]=nextLevels[i];
      redraw(i);
    });
    quays.forEach(q=>q.move());
    viewBounds=measureView();
  }
  const dockPoint=()=>({x:port.model.position.x,y:0,z:port.model.position.z,heading:PORT_ANGLE});
  const wallPoint=coast.point(PORT_ANGLE), entrance=radial(PORT_ANGLE,coast.radius(PORT_ANGLE)-15);
  const transfer=makeCliffTransfer({dock:dockPoint(),wallPoint,wallTop:wallCrown(MAX_WALL_LEVEL)+1.4,
    upper:{...entrance,y:groundHeight(entrance.x,entrance.z)},groundHeight});
  group.add(transfer);
  function measureView(){
    const g=slopes.geometry;g.computeBoundingBox();
    const bounds=g.boundingBox.clone(),p=new THREE.Vector3();
    bounds.expandByPoint(p.set(port.model.position.x,20,port.model.position.z));
    const center=bounds.getCenter(new THREE.Vector3()),positions=g.getAttribute('position');
    let r=center.distanceTo(port.model.position);
    for(let i=0;i<positions.count;i++) r=Math.max(r,center.distanceTo(p.fromBufferAttribute(positions,i)));
    return {center,radius:r+15,surfacePositions:positions};
  }
  let viewBounds=measureView();
  const homes=new THREE.Group();homes.name='新建住宅';group.add(homes);
  const housingObstacles=[];
  let housing=0;
  function setHousing(count) {
    if(count===housing) return;
    const plots=housingPlots(expansions), batch=details(homes,finishes);
    housingObstacles.length=0;
    for(const mesh of homes.children) mesh.dispose();
    homes.clear();
    for(let i=0;i<count;i++) {
      const plot=plots[i];
      housingObstacles.push({x:plot.x,z:plot.z,yaw:plot.heading,halfWidth:4.45,halfDepth:3.62});
      const floor=foundation(batch,plot,8.1,6.55,groundHeight);
      buildHousing(localBuilder(batch,plot.x,floor,plot.z,plot.heading),i);
    }
    batch.finish();housing=count;
  }
  return {group,wallInnerCrest,coastSegments:slices,getLevel:index=>levels[index],setLevel,setSelected,setExpansion,setHousing,groundHeight,walkHeight,
    cityRadius,coastRadius,
    coastPoint:angle=>coast.point(angle),get outerRadius(){return coast.outerRadius;},wallCrestY:sector=>wallCrown(levels[sector]),
    shorePoint:a=>radial(a,mountain.shoreRadius(a,coast)),get viewBounds(){return viewBounds;},
    exposed:a=>RECLAMATION_SECTORS.includes(Math.floor(THREE.MathUtils.euclideanModulo(a,TAU)/sectorArc))
      && Math.acos(Math.cos(a-PORT_ANGLE))>PORT_HALF_CHANNEL && mountain.exposed(a),
    approachRidge:a=>mountain.peakAlong(a,coast),roadPoint,airportPoint:()=>({...airfield}),runway:RUNWAY,dockPoint,
    setConstructionProgress,constructionPoint,update:time=>transfer.setTime(time)};
}
