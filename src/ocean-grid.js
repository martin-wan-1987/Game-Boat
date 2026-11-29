import * as THREE from 'three';
import {packetEnvelope} from './waves.js';

const FLOAT_EPSILON = 2 ** -23;
const {fround} = Math;

// Keep unnormalised clip planes. Subtracting the w and z rows of a long-range
// projection to normalise the far plane also magnifies clip-space roundoff.
class ClipVolume {
  constructor() {
    this.product = new Float64Array(16);
    this.absoluteProduct = new Float64Array(16);
    this.planes = new Float64Array(6 * 4);
  }
  update(camera,maxX,maxY,maxZ) {
    const p=camera.projectionMatrix.elements, v=camera.matrixWorldInverse.elements;
    for(let column=0;column<4;column++) for(let row=0;row<4;row++) {
      let sum=0, scale=0;
      for(let k=0;k<4;k++){
        const term=fround(p[4*k+row])*fround(v[4*column+k]);
        sum+=term;scale+=Math.abs(term);
      }
      this.product[4*column+row]=sum;
      this.absoluteProduct[4*column+row]=scale;
    }
    // A bound on the intermediate magnitudes of P*V*x covers either matrix
    // multiplication order and fused or separate multiply-adds in the shader.
    for(let side=0;side<6;side++){
      const row=side>>1, sign=(side&1)===0 ? 1 : -1;
      let error=0;
      for(let c=0;c<4;c++){
        const w=4*c+3, r=4*c+row;
        this.planes[4*side+c]=this.product[w]+sign*this.product[r];
        const bound=c===0?maxX:c===1?maxY:c===2?maxZ:1;
        error+=(this.absoluteProduct[w]+this.absoluteProduct[r])*bound;
      }
      this.planes[4*side+3]+=16*FLOAT_EPSILON*error;
    }
  }
  intersects(x,y,z,hx,hy,hz) {
    for(let i=0;i<this.planes.length;i+=4){
      const a=this.planes[i], b=this.planes[i+1], c=this.planes[i+2], d=this.planes[i+3];
      if(a*x+b*y+c*z+d+Math.abs(a)*hx+Math.abs(b)*hy+Math.abs(c)*hz<0) return false;
    }
    return true;
  }
}

export class OceanGrid extends THREE.BufferGeometry {
  constructor(extent,seg,grade) {
    super();
    this.extent=extent;
    this.segments=seg;
    // Preserve the original anchor lattice (about two innermost intervals).
    this.snapStep=(Math.sinh(grade/seg)/Math.sinh(grade))*extent*4;
    const n=seg+1, axis=new Float32Array(n);
    for(let i=0;i<n;i++) axis[i]=Math.sinh(grade*(i/seg*2-1))/Math.sinh(grade)*extent;
    const center=Math.ceil(seg/2);
    this.finestCell=axis[center]-axis[center-1];
    const span=axis.map((x,i)=>Math.max(x-axis[Math.max(0,i-1)],axis[Math.min(seg,i+1)]-x));
    const pos=new Float32Array(n*n*3), cellSpan=new Float32Array(n*n*2);
    for(let j=0;j<n;j++) for(let i=0;i<n;i++){
      const p=j*n+i;
      pos[p*3]=axis[i];pos[p*3+2]=axis[j];
      cellSpan[p*2]=span[i];cellSpan[p*2+1]=span[j];
    }
    this.setAttribute('position',new THREE.BufferAttribute(pos,3));
    this.setAttribute('cellSpan',new THREE.BufferAttribute(cellSpan,2));
    this.boundingSphere=new THREE.Sphere(new THREE.Vector3(),extent*1.5);

    const indices=n*n<=65535?new Uint16Array(seg*seg*6):new Uint32Array(seg*seg*6);
    let p=0;
    for(let j=0;j<seg;j++) for(let i=0;i<seg;i++){
      const a=j*n+i,b=a+1,c=a+n,d=c+1;
      indices[p++]=a;indices[p++]=c;indices[p++]=b;
      indices[p++]=b;indices[p++]=c;indices[p++]=d;
    }
    this.fullIndices=indices;
    this.setIndex(new THREE.BufferAttribute(indices.slice(),1).setUsage(THREE.DynamicDrawUsage));
    this.setDrawRange(0,indices.length);

    this.volume=new ClipVolume();
    const k=Math.min(8,seg);
    this.cuts=Array.from({length:k+1},(_,i)=>Math.floor(i*seg/k));
    this.tiles=[];
    for(let j=0;j<k;j++) for(let i=0;i<k;i++){
      const left=axis[this.cuts[i]],right=axis[this.cuts[i+1]],top=axis[this.cuts[j]],bottom=axis[this.cuts[j+1]];
      this.tiles.push({x:(left+right)/2,z:(top+bottom)/2,hx:(right-left)/2,hz:(bottom-top)/2,low:0,high:0});
    }
    this.mask=new Uint8Array(k).fill((1<<k)-1);
  }

  select(camera,u) {
    const {tiles,mask}=this, ox=fround(u.uOffset.value.x), oz=fround(u.uOffset.value.y);
    const count=u.uSeaCount.value, agitation=fround(u.uAgit.value);
    let height=0,reachX=0,reachZ=0;
    for(let i=0;i<count;i++){
      const a=u.uSeaA.value[i], amp=Math.abs(fround(a.z)*agitation), qa=Math.abs(fround(a.w))*amp;
      height+=amp;reachX+=qa*Math.abs(fround(a.x));reachZ+=qa*Math.abs(fround(a.y));
    }
    for(const tile of tiles){tile.low=-height;tile.high=height;}

    // Wave packets are sampled at the undisplaced parameter point. Test the
    // swept packet strip or annulus against each tile on that same plane.
    const texture=u.uPackets.value.image, stride=texture.width*4, data=texture.data;
    const packets=u.uPacketCount.value, time=fround(u.uTime.value);
    let vertical=height;
    for(let i=0;i<packets;i++){
      const a=i*4,b=stride+a,c=2*stride+a,start=data[c];
      if(time<start || time>=fround(start+data[c+2])) continue;
      const px=data[a],pz=data[a+1],dx=data[a+2],dz=data[a+3];
      const h=data[b],width=data[b+1],lateral=data[b+2],travel=fround(data[b+3]*fround(time-start));
      const front=packetEnvelope.front*width, back=packetEnvelope.back*width;
      const lo=Math.min(h*packetEnvelope.min,h*packetEnvelope.max),hi=Math.max(h*packetEnvelope.min,h*packetEnvelope.max);
      vertical+=Math.max(Math.abs(lo),Math.abs(hi));
      const pad=16*FLOAT_EPSILON*(1+this.extent+Math.abs(ox)+Math.abs(oz)+Math.abs(px)+Math.abs(pz)+Math.abs(travel)+front+back);
      const radial=data[c+1]>.5;
      for(const tile of tiles){
        const x=tile.x+ox-px,z=tile.z+oz-pz;
        if(radial){
          const near=Math.hypot(Math.max(0,Math.abs(x)-tile.hx),Math.max(0,Math.abs(z)-tile.hz));
          const far=Math.hypot(Math.abs(x)+tile.hx,Math.abs(z)+tile.hz);
          if(far<travel-pad || near>travel+back+front+pad) continue;
        }else{
          const s=dx*x+dz*z+travel,r=-dz*x+dx*z;
          const along=Math.abs(dx)*tile.hx+Math.abs(dz)*tile.hz;
          const across=Math.abs(dz)*tile.hx+Math.abs(dx)*tile.hz;
          if(s+along< -front-pad || s-along>back+pad || Math.abs(r)>lateral+across+pad) continue;
        }
        tile.low+=lo;tile.high+=hi;
      }
    }
    // Include float32 summation, smooth envelope polynomials and the final
    // world-space addition. Bounds must also enclose the shader at block seams.
    const maxX=this.extent+Math.abs(ox)+reachX,maxZ=this.extent+Math.abs(oz)+reachZ;
    const px=FLOAT_EPSILON*(count+8)*(1+maxX),pz=FLOAT_EPSILON*(count+8)*(1+maxZ);
    const py=FLOAT_EPSILON*(count+packets+48)*(1+vertical);
    this.volume.update(camera,maxX+px,vertical+py,maxZ+pz);
    let first=mask.length;
    for(let j=0;j<mask.length;j++){
      let row=0;
      for(let i=0;i<mask.length;i++){
        const t=tiles[j*mask.length+i];
        if(this.volume.intersects(t.x+ox,(t.low+t.high)/2,t.z+oz,t.hx+reachX+px,(t.high-t.low)/2+py,t.hz+reachZ+pz)) row|=1<<i;
      }
      if(row!==mask[j]) {mask[j]=row;first=Math.min(first,j);}
    }
    if(first<mask.length) this.compact(first);
  }

  compact(firstChanged) {
    // Copy visible row spans in the original primitive order. Active tiles
    // share their existing boundary vertices, including on the outermost row.
    const {mask,cuts,segments,fullIndices,index}=this;
    let write=0, uploadStart=0;
    for(let j=0;j<mask.length;j++){
      const rows=cuts[j+1]-cuts[j];
      let cells=0;
      for(let i=0;i<mask.length;i++) if(mask[j]&(1<<i)) cells+=cuts[i+1]-cuts[i];
      if(j>=firstChanged){
        let runStart=0, offset=0;
        for(let i=0;i<=mask.length;i++){
          if(mask[j]&(1<<i)) continue;
          if(i>runStart){
            const length=(cuts[i]-cuts[runStart])*6;
            for(let r=0;r<rows;r++){
              const src=((cuts[j]+r)*segments+cuts[runStart])*6;
              index.array.set(fullIndices.subarray(src,src+length),write+r*cells*6+offset);
            }
            offset+=length;
          }
          runStart=i+1;
        }
      }
      write+=rows*cells*6;
      if(j<firstChanged) uploadStart=write;
    }
    this.setDrawRange(0,write);
    if(write>uploadStart){
      index.clearUpdateRanges();
      index.addUpdateRange(uploadStart,write-uploadStart);
      index.needsUpdate=true;
    }
  }
}
