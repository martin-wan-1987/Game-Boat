import * as THREE from 'three';
import {trianglesToPatches} from './solid.js';
import {createHullLoft} from './hull-loft.js';

// A bulb faired into the raked forefoot. Its upper skin is clipped at the
// keel joint. The closed volume used for displacement is the exposed lobe.
export function arkBulbGeometry(spec){
  const stations=18,ring=12,positions=[],indices=[],uvs=[];
  const first=.786,last=.941,loft=createHullLoft(spec);
  const row=(u,angle)=>{
    const t=first+(last-first)*u;
    const joint=loft.point(t,0,1).y;
    const depth=spec.draft+joint,r=Math.pow(Math.sin(Math.PI*u),.63);
    const centre=joint-depth*.72*u;
    return [(t-.5)*spec.length,Math.min(joint,centre-depth*.53*r*Math.cos(angle)),spec.beamWater*.081*r*Math.sin(angle)];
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
