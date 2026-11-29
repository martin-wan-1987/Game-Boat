import * as THREE from 'three';
import {insideOutline,deckHeightAt} from './deck-surface.js';
import {stepDeckPayload,placeDeckPayload,releaseDeckPayload,stepAirPayload,stepFloatingPayload} from './deck-payload.js';
export const CONTAINER=Object.freeze({length:12.192,width:2.438,height:2.896});
const palette=[0x1f715b,0x315d77,0x9c5142,0xcea34f,0x818e87,0x4d686e,0x477658,0x90573f];
const prototypes=new Map();
const atlasWidth=2048,atlasHeight=1024;
const panels={side:[8,8,1520,490],roof:[8,520,1520,490],doors:[1544,8,496,490],end:[1544,520,496,490]};
function cargoAtlas(brand,resolution,bump){
  const canvas=document.createElement('canvas');canvas.width=atlasWidth*resolution;canvas.height=atlasHeight*resolution;
  const ctx=canvas.getContext('2d');ctx.scale(resolution,resolution);
  ctx.fillStyle=bump?'#838383':'#adb4b3';ctx.fillRect(0,0,atlasWidth,atlasHeight);
  for(const [name,[left,top,w,h]] of Object.entries(panels)){
    ctx.save();ctx.translate(left,top);
    const rect=(x,y,width,height,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,width,height);};
    rect(0,0,w,h,bump?'#787878':'#c0c6c3');
    const ribs=(name==='side'||name==='roof')?44:9;
    for(let i=0;i<ribs;i++){
      const pitch=w/ribs,x=i*pitch;
      rect(x+pitch*.18,10,pitch*.55,h-20,bump?'#b3b3b3':'#d1d5d2');
      rect(x+pitch*.73,10,pitch*.09,h-20,bump?'#666666':'#909c99');
    }
    if(name==='doors'){
      rect(w*.49,8,w*.02,h-16,bump?'#404040':'#4e5859');
      for(const f of [.12,.40,.60,.88]){
        const x=w*f;
        rect(x-5,15,10,h-30,bump?'#ebebeb':'#889592');
        rect(x-3,15,3,h-30,bump?'#ececec':'#e4e7e4');
        for(const v of [.14,.46,.79])rect(x-11,h*v,22,7,bump?'#eeeeee':'#717d79');
        rect(x-4,h*.62,39,8,bump?'#eeeeee':'#737e7b');
      }
    }
    if(name==='side'&&!bump){
      ctx.fillStyle='#24342e';ctx.font='bold 110px Arial';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText(brand,w/2,h*.47,w*.81);
      ctx.font='19px monospace';ctx.textAlign='left';ctx.fillText('40 HC  •  MAX GROSS 30,480 KG',58,h-48);
    }
    ctx.strokeStyle=bump?'#b8b8b8':'#707d78';ctx.lineWidth=9;ctx.strokeRect(5,5,w-10,h-10);
    for(const x of [0,w-25])for(const y of [0,h-27]){
      rect(x,y,25,27,bump?'#d6d6d6':'#8e9692');
      rect(x+7,y+8,11,9,bump?'#515151':'#4e5956');
    }
    ctx.restore();
  }
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=bump?THREE.NoColorSpace:THREE.SRGBColorSpace;map.anisotropy=8;return map;
}
function containerPrototype(brand,quality){
  const key=brand+'/'+quality;
  if(prototypes.has(key))return prototypes.get(key);
  const resolution=quality==='low'?.5:1;
  const material=new THREE.MeshStandardMaterial({name:brand+' corrugated steel and door fittings',
    map:cargoAtlas(brand,resolution,false),bumpMap:quality==='low'?null:cargoAtlas(brand,resolution,true),
    bumpScale:.028,roughness:.64,metalness:.22});
  const geometry=new THREE.BoxGeometry(CONTAINER.length,CONTAINER.height,CONTAINER.width),uv=geometry.attributes.uv;
  // BoxGeometry has four unshared vertices per face, ordered +X,-X,+Y,-Y,+Z,-Z.
  ['doors','end','roof','roof','side','side'].forEach((face,i)=>{
    const [left,top,w,h]=panels[face];
    for(let j=i*4;j<i*4+4;j++){
      const u=(left+1+uv.getX(j)*(w-2))/atlasWidth;
      const v=1-(top+1+(1-uv.getY(j))*(h-2))/atlasHeight;
      uv.setXY(j,u,v);
    }
  });
  geometry.clearGroups();geometry.computeBoundingSphere();
  const prototype={geometry,material};prototypes.set(key,prototype);return prototype;
}
/** Top-down, outside-in order is a support partial order: a box never starts
 * through a still-stowed box above it or on its route to the ship's side. */
export function cargoSlots(S){
  return S.cargo.stacks.flatMap((stack,stackIndex)=>Array.from({length:stack.tiers},(_,tier)=>({
    ...stack,stackIndex,tier,position:[stack.x,deckHeightAt(S,stack.x)+(tier+.5)*CONTAINER.height,stack.z],
  }))).sort((a,b)=>b.tier-a.tier||Math.abs(b.z)-Math.abs(a.z)||a.bay-b.bay);
}
/** Failure budget and clock are the sole source of scheduled releases. */
export class CargoRelease {
  constructor(count,configuration){this.count=count;this.configuration=configuration;this.reset();}
  reset(){this.triggered=false;this.elapsed=0;this.released=0;}
  get budget(){return Math.floor(this.count*this.configuration.releaseFraction);}
  step(dt,waveHeight,release){
    this.triggered||=waveHeight>=this.configuration.largeWaveHeight;
    if(!this.triggered)return;
    this.elapsed+=dt;
    while(this.released<this.budget&&this.elapsed>=(this.released+1)*this.configuration.releaseInterval){release(this.released);this.released++;}
  }
}
/** Translational load bodies and contacts are independent of rendering.
 * Stowed slots form a spatial index; it contains references to the bodies,
 * never a second copy of their occupancy or pose. */
export class ContainerDynamics {
  constructor(S){
    this.spec=S;this.slots=cargoSlots(S);
    this.bodies=this.slots.map((slot,index)=>({slot,index,state:'stowed',local:new THREE.Vector3(...slot.position),localQuaternion:new THREE.Quaternion(),
      relativeVelocity:new THREE.Vector3(),position:new THREE.Vector3(),quaternion:new THREE.Quaternion(),velocity:new THREE.Vector3(),spin:new THREE.Vector3(),floatHeading:0}));
    this.cells=new Map();
    for(const b of this.bodies){const key=b.slot.bay*S.cargo.columns+b.slot.column;if(!this.cells.has(key))this.cells.set(key,[]);this.cells.get(key).push(b);}
    this.active=new Set();this.inverse=new THREE.Matrix4();this.localPosition=new THREE.Vector3();this.contactPoint=new THREE.Vector3();this.pointVelocity=new THREE.Vector3();this.inverseRotation=new THREE.Quaternion();
    this.splashed=0;this.retired=0;
    this.release=new CargoRelease(this.bodies.length,S.cargo);
  }
  reset(){
    this.active.clear();this.splashed=0;this.retired=0;this.release.reset();
    for(const b of this.bodies){b.state='stowed';b.local.set(...b.slot.position);b.relativeVelocity.set(0,0,0);b.localQuaternion.identity();b.velocity.set(0,0,0);b.spin.set(0,0,0);}
  }
  get onDeck(){return this.bodies.reduce((n,b)=>n+Number(b.state==='stowed'||b.state==='sliding'),0);}
  supportAt(body,x,z,ceiling){
    const S=this.spec,cfg=S.cargo;
    if(!insideOutline(S.deckOutline,x,z))return -Infinity;
    let top=deckHeightAt(S,x);
    const contact=other=>{
      if(other!==body&&Math.abs(other.local.x-x)<=CONTAINER.length/2&&Math.abs(other.local.z-z)<=CONTAINER.width/2){
        const y=other.local.y+CONTAINER.height/2;if(y<=ceiling+.025)top=Math.max(top,y);
      }
    };
    const b0=Math.ceil((x-CONTAINER.length/2-cfg.startX)/cfg.pitchX),b1=Math.floor((x+CONTAINER.length/2-cfg.startX)/cfg.pitchX);
    const c0=Math.ceil((z-CONTAINER.width/2)/cfg.pitchZ+(cfg.columns-1)/2),c1=Math.floor((z+CONTAINER.width/2)/cfg.pitchZ+(cfg.columns-1)/2);
    for(let bay=b0;bay<=b1;bay++)for(let column=Math.max(0,c0);column<=Math.min(cfg.columns-1,c1);column++)
      for(const other of this.cells.get(bay*cfg.columns+column)??[])if(other.state==='stowed')contact(other);
    for(const other of this.active)if(other.state==='sliding')contact(other);
    return top;
  }
  update(dt,ship,physics,field,particles,motion){
    const cfg=this.spec.cargo,waveHeight=Math.max(...[-.4,0,.4].map(f=>{
      this.localPosition.set(this.spec.length*f,0,0).applyQuaternion(ship.quaternion).add(ship.position);
      return field.heightAt(this.localPosition.x,this.localPosition.z);
    }));
    this.release.step(dt,waveHeight,index=>{
      const b=this.bodies[index];b.state='sliding';b.relativeVelocity.set(0,0,Math.sign(b.local.z)*cfg.slideSpeed*.25);this.active.add(b);
    });
    ship.updateWorldMatrix(true,false);this.inverse.copy(ship.matrixWorld).invert();this.inverseRotation.copy(ship.quaternion).invert();
    for(const b of this.active){
      if(b.state==='sliding'){
        const side=Math.sign(b.slot.z)||((b.index%2)*2-1);
        // The failed-lashing release mechanism advances each load slowly;
        // acceleration, deck tilt and friction still affect its own motion.
        const bottom=b.local.y-CONTAINER.height/2;
        stepDeckPayload(b,dt,this.spec,motion,{friction:.08,height:b.local.y-deckHeightAt(this.spec,b.local.x),drive:side*1.2,speedLimit:cfg.slideSpeed});
        placeDeckPayload(b,ship);
        const top=this.supportAt(b,b.local.x,b.local.z,bottom);
        // When a load clears its actual support it falls under gravity,
        // including into a lower tier. Its original slot height is no longer
        // used as a permanent, invisible support plane.
        if(top<bottom-.025)releaseDeckPayload(b,ship,physics);
      }else if(b.state==='air'){
        const previousBottom=this.localPosition.copy(b.position).applyMatrix4(this.inverse).y-CONTAINER.height/2;
        stepAirPayload(b,dt);this.localPosition.copy(b.position).applyMatrix4(this.inverse);
        const top=this.supportAt(b,this.localPosition.x,this.localPosition.z,previousBottom),sea=field.heightAt(b.position.x,b.position.z);
        if(b.position.y-CONTAINER.height/2<=sea){
          b.state='floating';b.position.y=sea+CONTAINER.height*.08;b.velocity.y*=.15;b.floatHeading=Math.atan2(2*(b.quaternion.w*b.quaternion.y+b.quaternion.x*b.quaternion.z),1-2*(b.quaternion.y**2+b.quaternion.z**2));this.splashed++;
          for(let i=0;i<10;i++){const a=i*Math.PI/5;particles.spawn(b.position.x,sea+.2,b.position.z,Math.cos(a)*3,4+i%3,Math.sin(a)*3,2,1,0);}
        }else if(this.localPosition.y-CONTAINER.height/2<=top&&previousBottom>=top-.025){
          b.state='sliding';b.local.copy(this.localPosition);b.local.y=top+CONTAINER.height/2;
          this.contactPoint.set(this.localPosition.x,top,this.localPosition.z).applyMatrix4(ship.matrixWorld);
          this.pointVelocity.crossVectors(physics.omega,this.contactPoint.sub(physics.position)).add(physics.velocity);
          b.relativeVelocity.copy(b.velocity).sub(this.pointVelocity).applyQuaternion(this.inverseRotation);b.relativeVelocity.y=0;
          b.localQuaternion.copy(this.inverseRotation).multiply(b.quaternion);placeDeckPayload(b,ship);
        }
      }else if(b.state==='floating')stepFloatingPayload(b,dt,field,CONTAINER.height*.08);
    }
  }
  retire(b){b.state='retired';this.active.delete(b);this.retired++;}
}
export class ContainerCargo extends ContainerDynamics {
  constructor(S,{quality='high'}={}){
    super(S);this.group=new THREE.Group();this.group.name='Independent container cargo';this.group.userData.dynamic=true;
    this.matrix=new THREE.Matrix4();this.unit=new THREE.Vector3(1,1,1);this.localRotation=new THREE.Quaternion();
    this.frustum=new THREE.Frustum();this.cameraMatrix=new THREE.Matrix4();this.bound=new THREE.Sphere();
    const {geometry,material}=containerPrototype(S.cargo.brand,quality);
    this.localBound=geometry.boundingSphere;
    const instances=new THREE.InstancedMesh(geometry,material,this.bodies.length);instances.name='Individual '+S.cargo.brand+' containers';instances.frustumCulled=false;
    instances.castShadow=instances.receiveShadow=true;instances.userData.dynamic=true;instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bodies.forEach((b,i)=>instances.setColorAt(i,new THREE.Color(S.cargo.brand==='EVERGREEN'&&i%5!==0?0x3d8862:palette[(b.slot.bay*7+b.slot.column*3+b.slot.tier)%palette.length])));
    this.instances=instances;this.group.add(instances);this.reset();
  }
  reset(){
    super.reset();for(const b of this.bodies){this.matrix.compose(b.local,b.localQuaternion,this.unit);this.instances.setMatrixAt(b.index,this.matrix);}
    this.instances.instanceMatrix.needsUpdate=true;
  }
  update(dt,ship,physics,field,particles,motion){
    super.update(dt,ship,physics,field,particles,motion);
    for(const b of this.active)this.syncBody(b,ship);
    if(this.active.size)this.instances.instanceMatrix.needsUpdate=true;
  }
  syncBody(b,ship){
    if(b.state==='sliding')this.matrix.compose(b.local,b.localQuaternion,this.unit);
    else this.matrix.compose(this.localPosition.copy(b.position).applyMatrix4(this.inverse),this.localRotation.copy(ship.quaternion).invert().multiply(b.quaternion),this.unit);
    this.instances.setMatrixAt(b.index,this.matrix);
  }
  cull(camera){
    camera.updateMatrixWorld();this.cameraMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);this.frustum.setFromProjectionMatrix(this.cameraMatrix);
    for(const b of this.active)if(b.state==='floating'){
      this.bound.copy(this.localBound);this.bound.center.applyQuaternion(b.quaternion).add(b.position);
      if(!this.frustum.intersectsSphere(this.bound)){
        this.retire(b);this.matrix.makeScale(0,0,0);
        this.instances.setMatrixAt(b.index,this.matrix);this.instances.instanceMatrix.needsUpdate=true;
      }
    }
  }
}
