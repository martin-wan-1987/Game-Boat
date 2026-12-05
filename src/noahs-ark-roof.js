import * as THREE from 'three';
import {mesh,box,tube} from './naval-vessels.js';
import {ARK_ROOF_EQUIPMENT,NOAHS_ARK} from './noahs-ark-layout.js';
import {ARK_FRAME_JOINTS} from './noahs-ark-bays.js';

// A plan coordinate belongs to either the flat roof or the chamfered shoulder.
// Both are sampled from the shell, including where the foredeck pitches down.
function roofPlan(surface){
  const half=NOAHS_ARK.length/2;
  const aft=surface(-half,3,1,1).x,fore=surface(half,3,1,1).x;
  // The enclosure ends are raked. Equipment footprints and the bridge eye are
  // specified in deck metres while `surface` accepts a lower-hull station.
  const station=x=>-half+2*half*(x-aft)/(fore-aft);
  const edge=(x,strip,side)=>surface(station(x),strip,0,side).z;
  function point(x,z,offset=0){
    const side=z<0?-1:1, width=side*edge(x,3,side), distance=Math.abs(z);
    if(distance<=width)return surface(station(x),3,1-distance/width,side,offset);
    const shoulder=side*edge(x,2,side);
    return surface(station(x),2,(shoulder-distance)/(shoulder-width),side,offset);
  }
  return {point,edge,aft};
}

// All patches use the same winding and UVs. The shell and its fittings can
// therefore be merged by material in the regular static bake.
function sheet(g,mat,rows,cols,sample){
  const geo=new THREE.PlaneGeometry(1,1,rows,cols);
  const {position,uv}=geo.attributes;
  for(let i=0;i<position.count;i++){
    const p=sample(uv.getX(i),1-uv.getY(i));
    position.setXYZ(i,p.x,p.y,p.z);
  }
  geo.computeVertexNormals();
  return mesh(g,geo,mat);
}

// Mitered sheet-metal joints stay continuous at doglegs. Sampling each straight
// run against the hull keeps a long seam attached across the bow break.
function joint(g,M,plan,path,width=.62){
  const points=path.map(([x,z])=>new THREE.Vector2(x,z));
  const normals=points.slice(1).map((p,i)=>{
    const d=p.clone().sub(points[i]).normalize();
    return new THREE.Vector2(-d.y,d.x);
  });
  const closed=points[0].equals(points.at(-1));
  const miters=points.map((_,i)=>{
    const a=normals[i?i-1:closed?normals.length-1:0];
    const b=normals[i===normals.length&&closed?0:Math.min(i,normals.length-1)];
    const m=a.clone().add(b).normalize();
    return m.divideScalar(m.dot(a));
  });
  for(let i=0;i<normals.length;i++){
    const from=points[i],to=points[i+1];
    sheet(g,M.lining,Math.ceil(from.distanceTo(to)/2),1,(u,v)=>{
      const p=from.clone().lerp(to,u);
      p.addScaledVector(miters[i].clone().lerp(miters[i+1],u),width*(v-.5));
      return plan.point(p.x,p.y,.12);
    });
  }
}

function landingMark(){
  const c=document.createElement('canvas');c.width=c.height=512;
  const ctx=c.getContext('2d');
  const marking='#f2f4ec';
  ctx.fillStyle='#12181b';ctx.fillRect(0,0,512,512);
  ctx.fillStyle='#1c2428';ctx.fillRect(13,13,486,486);
  ctx.fillStyle='#354046';ctx.fillRect(22,22,468,468);
  ctx.fillStyle='#2d353a';ctx.fillRect(40,40,432,432);
  ctx.strokeStyle='#20292d';ctx.lineWidth=2;
  for(let s=40;s<=472;s+=48){
    ctx.beginPath();ctx.moveTo(s,40);ctx.lineTo(s,472);
    ctx.moveTo(40,s);ctx.lineTo(472,s);ctx.stroke();
  }
  // Paired hold-down strips and inset white fasteners mark all four edges.
  for(let quarter=0;quarter<4;quarter++){
    ctx.save();ctx.translate(256,256);ctx.rotate(quarter*Math.PI/2);ctx.translate(-256,-256);
    for(let x=50;x<455;x+=38){
      ctx.fillStyle='#12181b';ctx.fillRect(x-7,19,22,12);
      ctx.fillStyle='#d1d7d3';ctx.fillRect(x-1,20,9,8);
    }
    ctx.fillStyle=marking;ctx.fillRect(42,42,51,6);ctx.fillRect(42,42,6,51);
    ctx.restore();
  }
  ctx.strokeStyle=marking;ctx.lineWidth=10;
  ctx.beginPath();ctx.arc(256,256,102,0,Math.PI*2);ctx.stroke();
  for(const [x,y] of [[116,116],[396,116],[116,396],[396,396]]){
    ctx.lineWidth=5;ctx.beginPath();ctx.arc(x,y,25,0,2*Math.PI);ctx.stroke();
  }
  ctx.fillStyle=marking;
  for(let i=0;i<4;i++){
    ctx.save();ctx.translate(256,256);ctx.rotate(i*Math.PI/2);
    ctx.fillRect(-3,95,6,31);ctx.restore();
  }
  const map=new THREE.CanvasTexture(c);
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
  return new THREE.MeshStandardMaterial({name:'方舟甲板定位标',map,roughness:.87,metalness:.12});
}

function landingPads(g,plan){
  const mat=landingMark();
  for(const x of [20,-99]){
    const sideLength=25;
    sheet(g,mat,12,8,(u,v)=>plan.point(x+(u-.5)*sideLength,(v-.5)*sideLength,.19));
  }
}

function roofSeams(g,M,plan){
  // Long seams follow the shoulder instead of cutting a straight stripe
  // through the widening bow. The angled jogs divide the roof into modules.
  for(const side of [-1,1]){
    const path=(coords)=>coords.map(([x,f])=>[x,plan.edge(x,3,side)*f]);
    joint(g,M,plan,path([[plan.aft+3,.72],[-152,.72],[-142,.82],[-73,.82],[-56,.73],
      [-37,.73],[-23,.89],[55,.89],[70,.74],[106,.74],[118,.62],[148,.62],[159,.53],[177,.53]]),.8);
    for(const [x,shift] of ARK_FRAME_JOINTS.stations){
      const inner=plan.edge(x,3,side),fold=plan.edge(x+shift,3,side);
      const row=[[x,0],[x,inner*.60],[x+shift,inner*.68],[x+shift,fold]];
      joint(g,M,plan,row,ARK_FRAME_JOINTS.width);
    }
    // Flush maintenance doors on the forward shoulder.
    for(const [x,l] of [[83,8.5],[99,12.5],[155,7]]){
      const w=2.8,z=side*Math.abs(plan.edge(x,3,side))*.88;
      const outline=[[x-l/2,z-w/2],[x+l*.30,z-w/2],[x+l/2,z-w*.12],
        [x+l/2,z+w/2],[x-l/2,z+w/2]];
      sheet(g,M.light,10,3,(u,v)=>{
        const lower=z-w/2+w*.38*Math.max(0,(u-.8)/.2);
        return plan.point(x+(u-.5)*l,THREE.MathUtils.lerp(lower,z+w/2,v),.075);
      });
      joint(g,M,plan,[...outline,outline[0]],.48);
    }
  }
}

// Swept framing and separate cockpit panes share the same projected shape;
// longitudinal ridges at the mullions remain visible at grazing angles.
function frontWindows(g,M,plan){
  for(const [centre,span,depth,sweep] of [[116,19,5.8,2.2],[146,13,4.4,1.65]]){
    const sample=(u,v,rise)=>{
      const s=2*v-1;
      return plan.point(centre+(u-.5)*depth-sweep*s*s,s*span/2,rise);
    };
    sheet(g,M.lining,6,14,(u,v)=>sample(u,v,.2));
    const count=4;
    for(let i=0;i<count;i++){
      sheet(g,M.glass,5,3,(u,v)=>sample(.12+.73*u,(i+.06+.88*v)/count,.27));
    }
    sheet(g,M.trim,2,14,(u,v)=>sample(-.08+.15*u,v,.30+.34*(1-u)));
  }
  for(const side of [-1,1])for(const [x,l] of [[116,6],[148,8.5],[174,4.5]]){
    // Narrow side-facing lights sit entirely on the outer shoulder.
    const pane=(u,v,offset)=>{
      const xx=x+(u-.5)*l,inner=plan.edge(xx,3,side),outer=plan.edge(xx,2,side);
      return plan.point(xx,THREE.MathUtils.lerp(inner,outer,.57+side*(v-.5)*.58),offset);
    };
    sheet(g,M.lining,5,2,(u,v)=>pane(u,v,.18));
    sheet(g,M.glass,5,2,(u,v)=>pane(.05+.9*u,.14+.72*v,.24));
  }
}

// Mount local Y normal to the actual roof. A rigid fitting keeps its local
// dimensions when its datum lies on a pitched patch.
function mount(g,plan,x,z){
  const p=plan.point(x,z,.12);
  const fore=plan.point(x+.1,z).sub(plan.point(x-.1,z)).normalize();
  const across=plan.point(x,z+.1).sub(plan.point(x,z-.1)).normalize();
  const up=across.clone().cross(fore).normalize();
  const group=new THREE.Group();
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fore,up,fore.clone().cross(up)));
  group.position.copy(p);g.add(group);return group;
}

function navigation(g,M,plan){
  const {x,z,halfWidth}=ARK_ROOF_EQUIPMENT.navigation;
  const frame=mount(g,plan,x,z),baseRadius=3.8;
  frame.scale.setScalar(halfWidth/baseRadius);
  const cylinder=(mat,bottom,top,y,height)=>
    mesh(frame,new THREE.CylinderGeometry(top,bottom,height,14),mat,0,y,0);
  cylinder(M.lining,baseRadius,baseRadius-.15,.33,.66);
  cylinder(M.dark,2.65,2.9,1.20,1.2);
  cylinder(M.trim,3.1,3.17,1.93,.32);
  cylinder(M.glass,2.42,2.14,2.48,1.0);
  cylinder(M.dark,2.48,2.23,3.04,.28);
  for(const z of [-1.45,1.45])box(frame,M.panel,-.5,3.45,z,1.8,.65,.78);
  box(frame,M.trim,-.65,3.6,0,1.1,.76,1.2);
  tube(frame,M.dark,[-.7,3.4,0],[-.7,6.3,0],.19);
  tube(frame,M.trim,[-.7,5.2,-1.9],[-.7,5.2,1.9],.10);
  box(frame,M.lining,-.7,5.7,0,.50,.35,3.35);
  for(const [x,z,h] of [[.75,1.05,4.75],[.3,-1.08,5.1],[-.7,0,7.05]]){
    tube(frame,M.trim,[x,3,z],[x,h,z],.085);
  }
}

function exhausts(g,M,plan){
  const {x:centreX,z,halfLength,halfWidth}=ARK_ROOF_EQUIPMENT.exhausts;
  const frame=mount(g,plan,centreX,z);
  const count=4,foot=3.7,pitch=(2*halfLength-foot)/(count-1);
  for(let i=0;i<count;i++){
    const x=(i-(count-1)/2)*pitch;
    box(frame,M.lining,x,.20,0,foot,.40,2*halfWidth);
    const cowl=box(frame,M.panel,x,1.12,-.2,3.1,1.8,3.85);
    cowl.rotation.x=.22;
    const throat=box(frame,M.lining,x,1.20,1.68,2.66,1.18,.19);
    throat.rotation.x=.22;
    for(const h of [.86,1.16,1.46])box(frame,M.trim,x,h,1.83,2.55,.065,.14);
  }
}

export function buildArkRoof(g,M,surface){
  const plan=roofPlan(surface);
  roofSeams(g,M,plan);landingPads(g,plan);frontWindows(g,M,plan);
  navigation(g,M,plan);exhausts(g,M,plan);
}
