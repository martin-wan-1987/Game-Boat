import * as THREE from 'three';
import {mesh,box,tube,rail} from './naval-vessels.js';
import {ringSolid,chamferPlan} from './solid.js';
import {deckHeightAt} from './deck-surface.js';
import {bakeStatic} from './mesh-bake.js';

const lifts=[{x:-87,length:20,width:13},{x:10,length:20,width:13}];
const landing={stern:[-154,4],bow:[61,-25],halfWidth:10.5};
const landingZ=x=>landing.stern[1]+(landing.bow[1]-landing.stern[1])*(x-landing.stern[0])/(landing.bow[0]-landing.stern[0]);

function plate(group,material,bottom,top,y0,y1) {
  mesh(group,ringSolid([{y:y0,points:bottom},{y:y1,points:top}]).geometry,material);
}

// Draw directly on the deck's UV atlas so paint follows the ski jump and
// remains continuous across the join with the level flight deck.
function paintDeck(material,S) {
  const canvas=material.map.image,ctx=canvas.getContext('2d');
  ctx.save();
  ctx.setTransform(canvas.width/S.length,0,0,-canvas.height/(2*S.deckHalfWidth),canvas.width/2,canvas.height/2);
  const path=(points,close=false)=>{
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for(const p of points.slice(1))ctx.lineTo(...p);
    if(close)ctx.closePath();
  };
  const line=(points,color,width,dash=[])=>{
    path(points);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);ctx.stroke();
  };
  const white='#e3e2d5',yellow='#e0b955';
  const edges=offset=>[landing.stern,landing.bow].map(([x,z])=>[x,z+offset]);
  const runway=[...edges(-landing.halfWidth),...edges(landing.halfWidth).reverse()];
  path(runway,true);ctx.fillStyle='rgba(25,30,35,.26)';ctx.fill();
  for(const sign of [-1,1]){
    const boundary=edges(sign*landing.halfWidth);
    line(boundary,white,.42);
    line(edges(sign*(landing.halfWidth-.92)),white,.8,[3.2,1.7]);
  }
  line(edges(0),yellow,.38);
  for(const x of [-146,-141,-136]) {
    line([[x,landingZ(x)-8.7],[x,landingZ(x)-3.5]],white,.62);
    line([[x,landingZ(x)+3.5],[x,landingZ(x)+8.7]],white,.62);
  }
  for(const [x,z] of [[-66,-21],[24,13]]){
    const route=[[x,z],[S.length/2,0]];
    line(route,yellow,.35);
    line([[x-2,z-4.5],[x-2,z+4.5]],white,.48);
    for(const side of [-1,1])line([[x-7,z+side*4.5],[x+5,z+side*4.5]],white,.33,[1.4,1.1]);
  }
  for(const e of lifts) {
    const outside=S.deckHalfWidthAt(e.x,1)-.6;
    ctx.fillStyle='#4d5659';ctx.fillRect(e.x-e.length/2,outside-e.width,e.length,e.width);
    line([[e.x-e.length/2,outside],[e.x-e.length/2,outside-e.width],[e.x+e.length/2,outside-e.width],[e.x+e.length/2,outside]],yellow,.3);
  }
  for(let x=-125;x<=60;x+=14){
    const z=S.deckHalfWidthAt(x,1)-4;
    line([[x-2,z],[x+2,z]],'#b1b4a9',.15);
    line([[x,z-1.6],[x,z+1.6]],'#b1b4a9',.15);
  }
  for(let x=-147;x<150;x+=5.6)for(let z=-36;z<35;z+=4.4){
    ctx.fillStyle='rgba(210,209,193,.35)';ctx.fillRect(x,z,.16,.16);
  }
  const border=S.deckOutline.map(([x,z])=>[x*.994,z*.966]);
  line([...border,border[0]],white,.36);
  ctx.translate(134,.5);ctx.rotate(Math.PI/2);
  ctx.setLineDash([]);ctx.font='bold 11px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.strokeStyle=white;ctx.lineWidth=.36;ctx.strokeText(S.number,0,0);
  ctx.restore();material.map.needsUpdate=true;
}

function ribbon(group,material,S,pairs,reverse=false) {
  const vertices=pairs.flat(2),indices=[],uv=[];
  for(let i=0;i<vertices.length;i+=3)uv.push(.5+vertices[i]/S.length,.5+vertices[i+2]/(2*S.deckHalfWidth));
  for(let i=0;i<pairs.length-1;i++){
    const a=2*i;
    indices.push(...(reverse?[a,a+2,a+1,a+1,a+2,a+3]:[a,a+1,a+2,a+1,a+3,a+2]));
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();mesh(group,geo,material);
}

export function liaoningGalleries(g,M,S,loft) {
  const end=S.length/2;
  const stations=[...new Set([...S.deckOutline.map(p=>p[0]),...Array.from({length:49},(_,i)=>-end+i*S.length/48)])].sort((a,b)=>a-b);
  const lowerAt=(x,side)=>loft.point((x+end)/S.length,.70,side).toArray();
  const shellAt=(x,side)=>{
    const [hx,hy,hz]=lowerAt(x,side);
    const rim=side*S.deckHalfWidthAt(x,side);
    return [[x,S.hullTopY,rim],[x,S.hullTopY-2.3,rim-.10*(rim-hz)],[hx,hy,hz]];
  };
  for(const side of [-1,1]){
    const shell=stations.map(x=>shellAt(x,side));
    for(const row of [0,1])ribbon(g,M.grey,S,shell.map(v=>[v[row],v[row+1]]),side<0);
    for(let i=1;i<shell.length;i++){
      const [a,b]=[shell[i-1][1],shell[i][1]];
      const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
      const sill=box(g,M.steel,(a[0]+b[0])/2,a[1],(a[2]+b[2])/2+side*.19,length,.20,.74);
      sill.rotation.y=-Math.atan2(b[2]-a[2],b[0]-a[0]);
    }
    // Recesses and their mullions follow the angle of each local side panel.
    for(let x=-135;x<114;x+=13){
      const span=7.8,a=shellAt(x,side)[0],b=shellAt(x+span,side)[0];
      const z=(a[2]+b[2])/2,zm=(z+lowerAt(x+span/2,side)[2])*.5;
      const face=box(g,M.dark,x+span/2,S.hullTopY-1.05,z+(zm-z)*.085+side*.22,Math.hypot(span,b[2]-a[2]),.8,.16);
      face.rotation.y=-Math.atan2(b[2]-a[2],span);
      for(const f of [.22,.76]){
        box(g,M.grey,x+span*f,S.hullTopY-1.04,a[2]+(b[2]-a[2])*f+(zm-z)*.085+side*.32,.18,.96,.23);
      }
    }
  }
  for(const sign of [-1,1]){
    const x=sign*end,left=shellAt(x,-1),right=shellAt(x,1);
    for(const row of [0,1])ribbon(g,M.grey,S,[[left[row+1],left[row]],[right[row+1],right[row]]],sign<0);
  }
  const sternX=-end;
  for(const side of [-1,1]){
    box(g,M.dark,sternX-.06,S.hullTopY-1.10,side*11.2,.18,1.12,15.4);
    for(const z of [6.6,12,17.2])box(g,M.grey,sternX-.17,S.hullTopY-1.10,side*z,.15,1.35,.23);
  }
}

function islandFootprint(h,y,overhang=0) {
  const f=(y-h.y0)/(h.y1-h.y0);
  return chamferPlan(h.x,h.z,h.l0+(h.l1-h.l0)*f+2*overhang,h.w0+(h.w1-h.w0)*f+2*overhang,h.corner+overhang*.35);
}

export function liaoningIsland(g,M,S) {
  for(const h of S.houses){
    const windowY=h.y1-1.15,outline=islandFootprint(h,windowY,.18);
    for(let i=0;i<outline.length;i++){
      const [a,b]=[outline[i],outline[(i+1)%outline.length]];
      const dx=b[0]-a[0],dz=b[1]-a[1],span=Math.hypot(dx,dz),count=Math.ceil(span/1.75);
      for(let j=0;j<count;j++){
        const f=(j+.5)/count;
        const pane=box(g,M.glass,a[0]+dx*f,windowY,a[1]+dz*f,span/count-.17,1.04,.15);
        pane.rotation.y=-Math.atan2(dz,dx);
      }
    }
    const upper=islandFootprint(h,h.y1,.55),ledge=islandFootprint(h,windowY-.86,1.04);
    plate(g,M.grey,upper,upper,h.y1-.28,h.y1);
    plate(g,M.grey,ledge,ledge,windowY-1.08,windowY-.86);
    rail(g,M.steel,[...ledge,ledge[0]],windowY-.86,{height:.60,spacing:3.8,radius:.046});
  }
  const roof=S.bridgeRoof,{x,z,y}=roof;
  // The dark-capped uptake sits abaft the separate forward pyramid mast.
  const aftX=x-roof.length*.31,foreX=x+roof.length*.29;
  const oval=(cx,length,width)=>Array.from({length:28},(_,i)=>{
    const t=i*2*Math.PI/28;
    return [cx+length*.5*Math.cos(t),z+width*.5*Math.sin(t)];
  });
  plate(g,M.grey,oval(aftX,15,9.6),oval(aftX-.9,12,7.8),y-.1,y+6.9);
  plate(g,M.dark,oval(aftX-.9,12,7.8),oval(aftX-.9,13,8.6),y+6.9,y+7.85);
  for(const offset of [-2.5,.1,2.7]){
    const throat=mesh(g,new THREE.CylinderGeometry(1.5,1.5,.16,16),M.rubber,aftX-.9+offset,y+7.9,z);
    throat.scale.z=1.47;
  }
  const mastBase=chamferPlan(foreX,z,10.8,8,1.5),mastTop=chamferPlan(foreX-.55,z,5.7,4.9,.95);
  plate(g,M.grey,mastBase,mastTop,y-.1,y+6.4);
  for(const side of [-1,1]){
    // The pale panels are flush on the sloping side of the mast housing.
    const panel=box(g,M.steel,foreX-.28,y+3.95,z+side*3.13,4.8,2.8,.19);
    panel.rotation.x=-side*.22;
    tube(g,M.grey,[foreX-1.8,y+6.25,z+side*1.8],[foreX-.4,y+17,z+side*.53],.20);
    tube(g,M.grey,[foreX+1.7,y+6.25,z+side*1.8],[foreX-.4,y+17,z+side*.53],.20);
    tube(g,M.steel,[foreX-.4,y+6.7,z],[foreX-.4,y+10,z+side*6.5],.13);
    tube(g,M.steel,[foreX-.4,y+14.2,z],[foreX-.4,y+16.0,z+side*4.9],.095);
  }
  for(const [height,span] of [[10,13],[16,9.8]])box(g,M.grey,foreX-.4,y+height,z,.78,.22,span);
  tube(g,M.steel,[foreX-.4,y+15,z],[foreX-.4,S.superstructure.topY,z],.15);
  for(const [offset,side,r] of [[-8,1,1.13],[.3,-1,1.20],[7.5,1,.95]]){
    const cx=x+offset,cz=z+side*(roof.width/2+.28);
    box(g,M.grey,cx,y-.58,cz,3.1,.25,3.1);
    mesh(g,new THREE.CylinderGeometry(r*.86,r*.88,1.15,12),M.grey,cx,y+.07,cz);
    mesh(g,new THREE.SphereGeometry(r,16,10,0,2*Math.PI,0,Math.PI/2),M.white,cx,y+.64,cz);
  }
}

export function liaoningDeck(g,M,S) {
  paintDeck(M.deck,S);
  const end=S.length/2;
  const xs=[...new Set([S.ramp.start,...S.deckOutline.map(p=>p[0]).filter(x=>x>S.ramp.start),...Array.from({length:41},(_,i)=>S.ramp.start+(end-S.ramp.start)*i/40)])].sort((a,b)=>a-b);
  const at=(x,side)=>[x,deckHeightAt(S,x),side*S.deckHalfWidthAt(x,side)];
  ribbon(g,M.deck,S,xs.map(x=>[at(x,-1),at(x,1)]));
  for(const side of [-1,1]){
    ribbon(g,M.grey,S,xs.map(x=>{const p=at(x,side);return [p,[x,S.deckY,p[2]]];}),side<0);
    for(let x=S.ramp.start+6;x<end;x+=7.8){
      const p=at(x,side);
      tube(g,M.steel,[x,S.deckY,p[2]+side*.1],[x,p[1]-.18,p[2]+side*.1],.10);
    }
  }
  ribbon(g,M.grey,S,[-1,1].map(side=>{const p=at(end,side);return [[end,S.deckY,p[2]],p];}));
  for(const x of [-111,-102,-93,-84]){
    const z=landingZ(x),r=landing.halfWidth+1.6;
    tube(g,M.steel,[x-1.65,S.deckY+.075,z-r],[x+1.65,S.deckY+.075,z+r],.057);
  }
  // Shallow recessed embarkation galleries and capsule rafts below the lip.
  for(const side of [-1,1])for(const x of [-118,-103,-53,-38,40,56,72]){
    const z=side*(S.deckHalfWidthAt(x,side)-.15),y=S.hullTopY-.55;
    for(const dx of [-1.75,1.75]){
      const pod=mesh(g,new THREE.CapsuleGeometry(.40,1.9,3,8),M.white,x+dx,y,z+.42*side);
      pod.rotation.z=Math.PI/2;
    }
  }
  const h=S.houses[1],numberY=h.y0+2.45;
  const half=(h.w0+(h.w1-h.w0)*(numberY-h.y0)/(h.y1-h.y0))/2;
  const c=document.createElement('canvas');c.width=384;c.height=192;
  const ctx=c.getContext('2d');ctx.font='bold 158px Arial';ctx.fillStyle='#e5e5db';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(S.number,192,101);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;
  const marking=new THREE.MeshStandardMaterial({name:'CV-16 island number',map:tex,transparent:true,depthWrite:false,roughness:.78});
  for(const side of [-1,1]){
    const panel=mesh(g,new THREE.PlaneGeometry(7.3,3.65),marking,h.x+3,numberY,h.z+side*(half+.10));
    panel.rotation.order='YXZ';panel.rotation.y=side>0?0:Math.PI;
    panel.rotateX(-Math.atan2(h.w0-h.w1,2*(h.y1-h.y0)));
  }
  const roof=S.bridgeRoof,spin=new THREE.Group();
  spin.userData.dynamic=true;spin.position.set(roof.x+roof.length*.29-.4,roof.y+17.65,roof.z);
  box(spin,M.steel,0,.5,0,.60,2.3,3.7);
  for(const z of [-1.5,-.5,.5,1.5])box(spin,M.grey,.33,.5,z,.09,2.05,.10);
  bakeStatic(spin);g.add(spin);return {spin};
}
