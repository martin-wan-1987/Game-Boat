import * as THREE from 'three';
import {trianglesToPatches} from './solid.js';
import {createHullLoft} from './hull-loft.js';

// A shallow forefoot fairing, faired into the raked bow. The old bulb was a
// long, deep red lobe below the keel. It read as a separate object in the
// player camera and put the pressure centre too far aft. This envelope stays
// close to the actual bow keel, so the visible skin and the sealed volume
// share one compact fairing.
export function arkBulbGeometry(spec){
  const stations=18,ring=12,positions=[],indices=[],uvs=[];
  const first=.90,last=.996,loft=createHullLoft(spec);
  const row=(u,angle)=>{
    const t=first+(last-first)*u;
    const joint=loft.point(t,0,1).y;
    const r=Math.pow(Math.sin(Math.PI*u),.8);
    const centre=joint-1.75*r;
    const radius=1.85*r;
    return [(t-.5)*spec.length,Math.min(joint-.02,centre-radius*Math.cos(angle)),spec.beamWater*.045*r*Math.sin(angle)];
  };
  positions.push(...row(0,0));uvs.push(0,.5);
  for(let i=1;i<stations;i++)for(let j=0;j<ring;j++){
    positions.push(...row(i/stations,2*Math.PI*j/ring));uvs.push(i/stations,j/ring);
  }
  const nose=positions.length/3;
  positions.push(...row(1,0));uvs.push(1,.5);
  for(let j=0;j<ring;j++){
    const next=(j+1)%ring;
    indices.push(0,1+j,1+next);
    for(let i=0;i<stations-2;i++){
      const a=1+i*ring+j,b=1+i*ring+next;
      indices.push(a,a+ring,b,b,a+ring,b+ring);
    }
    const a=1+(stations-2)*ring+j,b=1+(stations-2)*ring+next;
    indices.push(a,nose,b);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}
export function arkBulbPatches(spec){
  const geometry=arkBulbGeometry(spec),patches=trianglesToPatches(geometry,'sealed');
  geometry.dispose();return patches;
}
