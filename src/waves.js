/** Metres, seconds. One differentiable surface for geometry and hydrodynamics.
 * Ambient Gerstner spectrum plus finite C2 wave packets from any direction.
 * The packet basis and its derivatives below generate the JS and GLSL forms.
 */
export const G = 9.81;
export const MAX_SEA = 24;
const TAU = Math.PI * 2;
const POWER = 3;
const PACKET_GROWTH=2;
const PACKET_FADE=8;
const smooth=u=>u*u*u*(10-15*u+6*u*u);
const smoothDerivative=u=>30*u*u*(1-u)*(1-u);
const LOBES = [{offset:0,width:1,weight:1},{offset:1.25,width:.45,weight:-.04}];
const FRONT = -Math.min(...LOBES.map(l=>l.offset-l.width));
const BACK = Math.max(...LOBES.map(l=>l.offset+l.width));
// Every compact basis and its transverse envelope lie in [0,1]. Sum the
// signed lobe weights separately to enclose peaks and troughs of either sign.
export const packetEnvelope = Object.freeze({
  front:FRONT, back:BACK,
  min:LOBES.reduce((sum,l)=>sum+Math.min(0,l.weight),0),
  max:LOBES.reduce((sum,l)=>sum+Math.max(0,l.weight),0),
});
export const rand = (min,max)=>min+Math.random()*(max-min);
export const omegaOfK = k=>Math.sqrt(G*k);
export const phaseSpeed = length=>Math.sqrt(G*length/TAU);

function basis(x) {
  const q=Math.max(0,1-x*x);
  return [q**POWER,-2*POWER*x*q**(POWER-1)];
}
function profile(s,width) {
  let y=0,slope=0;
  for(const l of LOBES){
    const [f,d]=basis((s/width-l.offset)/l.width);
    y+=l.weight*f;slope+=l.weight*d/(width*l.width);
  }
  return [y,slope];
}

export class WavePacket {
  constructor({x,z,dirX,dirZ,height,thickness,lateralWidth,speed,t0=0,kind='plane',duration=1e9,eventId=null}) {
    const n=Math.hypot(dirX,dirZ);
    this.dx=dirX/n;this.dz=dirZ/n;this.x=x;this.z=z;
    this.height=height;this.width=thickness/2;this.lateral=lateralWidth/2;
    this.speed=speed;this.t0=t0;
    this.radial=kind==='radial';
    this.duration=duration;this.eventId=eventId;
  }
  get leadingExtent(){return FRONT*this.width;}
  get trailingExtent(){return BACK*this.width;}
  coordinates(x,z,t){
    const px=x-this.x,pz=z-this.z;
    if(this.radial)return [this.trailingExtent+this.speed*(t-this.t0)-Math.hypot(px,pz),0];
    return [px*this.dx+pz*this.dz+this.speed*(t-this.t0),-px*this.dz+pz*this.dx];
  }
  distanceToCrest(x,z,t){return -this.coordinates(x,z,t)[0];}
  sample(x,z,t,out){
    out.y=out.dx=out.dz=out.vy=0;
    if(t<this.t0||t>=this.t0+this.duration)return out;
    const px=x-this.x,pz=z-this.z,radius=this.radial?Math.hypot(px,pz):0;
    const s=this.radial?this.trailingExtent+this.speed*(t-this.t0)-radius:px*this.dx+pz*this.dz+this.speed*(t-this.t0);
    const r=this.radial?0:-px*this.dz+pz*this.dx;
    if(s<=-this.leadingExtent||s>=this.trailingExtent||Math.abs(r)>=this.lateral)return out;
    const [eta,ds]=profile(s,this.width),[cross,dr]=basis(r/this.lateral);
    // An emitted ring starts with its rear support outside the origin.
    // Every active point therefore has radius > 0, including at birth.
    const dx=this.radial?-px/radius:this.dx,dz=this.radial?-pz/radius:this.dz;
    const u=Math.max(0,Math.min(1,(t-this.t0)/PACKET_GROWTH));
    const fade=Math.max(0,Math.min(1,(this.t0+this.duration-t)/PACKET_FADE));
    const birth=smooth(u);
    const strength=birth*smooth(fade);
    const growth=smoothDerivative(u)/PACKET_GROWTH*smooth(fade)-birth*smoothDerivative(fade)/PACKET_FADE;
    const along=this.height*ds*cross*strength,across=this.radial?0:this.height*eta*dr/this.lateral*strength;
    out.y=this.height*eta*cross*strength;out.dx=along*dx-across*dz;out.dz=along*dz+across*dx;out.vy=along*this.speed+this.height*eta*cross*growth;
    return out;
  }
}

/** H(b) = b + sum(Q A d cos(phi)), with its analytic Jacobian.
 * The jet is scratch for one query, never a time/position-keyed cache.
 * Its phase terms also generate the vertical surface, so a Newton inverse
 * and its final surface evaluation do not repeat trigonometric work. */
function horizontalSea(field,bx,bz,jet) {
  let px=0,pz=0,txx=1,txz=0,tzx=0,tzz=1;
  for(let i=0;i<field.sea.length;i++){
    const w=field.sea[i],A=w.amp*field.agitation,QA=w.steep*A;
    const f=w.k*(w.dx*bx+w.dz*bz)-w.omega*field.time+w.phase,S=Math.sin(f),C=Math.cos(f);
    jet.phases[i*3]=A;jet.phases[i*3+1]=S;jet.phases[i*3+2]=C;
    px+=QA*w.dx*C;pz+=QA*w.dz*C;
    txx-=QA*w.k*w.dx*w.dx*S;txz-=QA*w.k*w.dx*w.dz*S;
    tzx-=QA*w.k*w.dx*w.dz*S;tzz-=QA*w.k*w.dz*w.dz*S;
  }
  jet.x=bx+px;jet.z=bz+pz;jet.txx=txx;jet.txz=txz;jet.tzx=tzx;jet.tzz=tzz;
  jet.jac=txx*tzz-txz*tzx;
  return jet;
}

/** Complete the same surface from its horizontal jet. Packets contribute
 * only vertically; their height, slopes and velocity are evaluated once. */
function surfaceFromJet(field,bx,bz,out,jet) {
  const {x:px,z:pz,txx,txz,tzx,tzz}=jet;
  let py=0,vx=0,vy=0,vz=0,txy=0,tzy=0,eventY=0;
  for(let i=0;i<field.sea.length;i++){
    const w=field.sea[i],A=jet.phases[i*3],S=jet.phases[i*3+1],C=jet.phases[i*3+2],QA=w.steep*A;
    py+=A*S;txy+=A*w.k*w.dx*C;tzy+=A*w.k*w.dz*C;
    vx+=QA*w.dx*w.omega*S;vz+=QA*w.dz*w.omega*S;vy-=A*w.omega*C;
  }
  for(const p of field.packets){
    const pulse=p.sample(bx,bz,field.time,field._pulse);
    py+=pulse.y;eventY+=pulse.y;txy+=pulse.dx;tzy+=pulse.dz;vy+=pulse.vy;
  }
  const nx=tzy*txz-tzz*txy,ny=tzz*txx-tzx*txz,nz=tzx*txy-tzy*txx;
  const length=Math.hypot(nx,ny,nz);
  Object.assign(out,{x:px,y:py,z:pz,nx:nx/length,ny:ny/length,nz:nz/length,vx,vy,vz,
    jac:txx*tzz-txz*tzx,txx,txz,tzx,tzz,eventY});return out;
}

export class WaveField {
  constructor(){this.sea=[];this.packets=[];this.time=0;this.agitation=1;this._seaJet={phases:new Float64Array(MAX_SEA*3)};this._pulse={};}
  /** Direction weights partition spectrum energy, not wave height. */
  buildSea(hs,dirX,dirZ,spread=.5,peakLen=90,directions=[{angle:0,weight:1}]) {
    this.sea.length=0;
    const wp=Math.sqrt(TAU*G/peakLen),base=Math.atan2(dirZ,dirX);
    const n=MAX_SEA/directions.length,ratio=(3.4/.34)**(1/(n-1));
    for(const sector of directions)for(let i=0;i<n;i++) {
      const omega=wp*.34*ratio**i,dw=omega*(ratio-1)*.9;
      const spectrum=.0081*G*G/omega**5*Math.exp(-1.25*(wp/omega)**4);
      const angle=base+sector.angle+rand(-spread,spread),k=omega*omega/G;
      this.sea.push({dx:Math.cos(angle),dz:Math.sin(angle),amp:Math.sqrt(2*spectrum*dw*sector.weight),
        k,omega,phase:rand(0,TAU),steep:rand(.5,.8),len:TAU/k});
    }
    this.calibrateSea(hs);return this;
  }
  calibrateSea(hs){
    const m0=this.sea.reduce((sum,w)=>sum+w.amp*w.amp/2,0);
    if(m0===0)return;
    const scale=hs/(4*Math.sqrt(m0));for(const w of this.sea)w.amp*=scale;
    // A contraction bound for the horizontal map, so its inverse is unique.
    const contraction=this.sea.reduce((sum,w)=>sum+w.steep*w.amp*w.k,0);
    const horizontal=Math.min(1,.42/contraction);
    for(const w of this.sea)w.steep*=horizontal;
  }
  get significantSeaHeight(){return 4*Math.sqrt(this.sea.reduce((s,w)=>s+w.amp*w.amp/2,0))*this.agitation;}
  replacePackets(inputs){
    this.clearPackets();return this.appendPackets(inputs);
  }
  appendPackets(inputs){
    const packets=inputs.map(o=>new WavePacket({...o,t0:this.time+(o.delay??0)}));
    this.packets.push(...packets);return packets;
  }
  clearPackets(){this.packets.length=0;}
  /** Normalized local encounter with an event of at least minHeight. */
  encounterAt(x,z,minHeight){
    let peak=0;for(const packet of this.packets)peak=Math.max(peak,packet.height);
    if(peak<minHeight||peak===0)return 0;
    const q=Math.max(0,Math.min(1,this.sampleWorld(x,z,this._encounter??(this._encounter={})).eventY/peak));
    return q*q*(3-2*q);
  }
  distanceToCrest(x,z){return this.packets.length?this.packets[0].distanceToCrest(x,z,this.time):Infinity;}
  eventHeightAt(x,z,t=this.time){
    let y=0;
    for(const p of this.packets)y+=p.sample(x,z,t,this._pulse).y;
    return y;
  }
  update(dt){this.time+=dt;this.packets=this.packets.filter(p=>this.time<p.t0+p.duration);}

  sampleBase(bx,bz,out){
    return surfaceFromJet(this,bx,bz,out,horizontalSea(this,bx,bz,this._seaJet));
  }
  /** Newton inverse of H. The injective horizontal Gerstner map excludes
   * the purely vertical packets; complete their surface only at H^-1(x,z). */
  sampleWorld(x,z,out){
    let bx=x,bz=z;const jet=horizontalSea(this,bx,bz,this._seaJet);
    for(let i=0;i<8;i++){
      const ex=jet.x-x,ez=jet.z-z;
      if(Math.abs(ex)+Math.abs(ez)<.0001)break;
      bx-=(jet.tzz*ex-jet.txz*ez)/jet.jac;bz-=(-jet.tzx*ex+jet.txx*ez)/jet.jac;
      horizontalSea(this,bx,bz,jet);
    }
    return surfaceFromJet(this,bx,bz,out,jet);
  }
  heightAt(x,z){return this.sampleWorld(x,z,this._height??(this._height={})).y;}
}

const PULSE_GLSL=LOBES.map(l=>`{
  float u=(s/width-${l.offset.toFixed(8)})/${l.width.toFixed(8)};
  float q=max(0.0,1.0-u*u);
  eta+=${l.weight.toFixed(8)}*pow(q,${POWER.toFixed(1)});
  ds+=${(-2*POWER*l.weight).toFixed(8)}*u*pow(q,${(POWER-1).toFixed(1)})/(width*${l.width.toFixed(8)});
}`).join('\n');
export function glslWaves(){return /* glsl */`
#define MAX_SEA ${MAX_SEA}
uniform int uSeaCount,uPacketCount;
uniform vec4 uSeaA[MAX_SEA],uSeaB[MAX_SEA];
uniform sampler2D uPackets;
uniform float uPacketCapacity;
uniform float uTime,uCamDist,uAgit;
float packetSmooth(float u){return u*u*u*(10.0-15.0*u+6.0*u*u);}
float packetDerivative(float u){return 30.0*u*u*(1.0-u)*(1.0-u);}
struct WaveSample {vec3 pos;vec3 nrm;vec3 vel;float jac;};
WaveSample sampleWaves(vec2 p,vec2 cellSpan,out float unresolvedSlopePower){
  vec3 pos=vec3(0.0),vel=vec3(0.0);
  unresolvedSlopePower=0.;
  float txx=1.0,txz=0.0,txy=0.0,tzx=0.0,tzz=1.0,tzy=0.0;
  for(int i=0;i<MAX_SEA;i++){
    if(i>=uSeaCount)break;
    vec4 A=uSeaA[i],B=uSeaB[i];float amp=A.z*uAgit,QA=A.w*amp;
    float f=B.x*dot(A.xy,p)-B.y*uTime+B.z,S=sin(f),C=cos(f);
    pos.xz+=QA*A.xy*C;pos.y+=amp*S;
    // Rectangular-lattice Nyquist limit on each axis. Keep point positions
    // and velocity exact; the optical normal represents the resolvable band.
    vec2 phaseSpan=abs(B.x*A.xy)*cellSpan;
    float cycles=max(phaseSpan.x,phaseSpan.y)/${TAU};
    float keep=1.-smoothstep(.30,.50,cycles);
    float slope=amp*B.x;
    unresolvedSlopePower+=.5*slope*slope*(1.-keep*keep);
    float compression=keep*QA*B.x*S;
    txx-=compression*A.x*A.x;txz-=compression*A.x*A.y;
    tzx-=compression*A.x*A.y;tzz-=compression*A.y*A.y;
    txy+=keep*slope*A.x*C;tzy+=keep*slope*A.y*C;
    vel.xz+=QA*A.xy*B.y*S;vel.y-=amp*B.y*C;
  }
  for(int i=0;i<uPacketCount;i++){
    float column=(float(i)+.5)/uPacketCapacity;
    vec4 C=texture2D(uPackets,vec2(column,5.0/6.0));
    if(uTime<C.x||uTime>=C.x+C.z)continue;
    vec4 A=texture2D(uPackets,vec2(column,1.0/6.0)),B=texture2D(uPackets,vec2(column,.5));
    vec2 d=A.zw,side=vec2(-d.y,d.x),delta=p-A.xy;
    bool radial=C.y>.5;float radius=radial?length(delta):0.0,width=B.y;
    float s=radial?${BACK.toFixed(8)}*width+B.w*(uTime-C.x)-radius:dot(delta,d)+B.w*(uTime-C.x);
    float r=radial?0.0:dot(delta,side);
    if(s<=-${FRONT.toFixed(8)}*width || s>=${BACK.toFixed(8)}*width || abs(r)>=B.z)continue;
    if(radial){d=-delta/radius;side=vec2(-d.y,d.x);}
    float eta=0.0,ds=0.0;
    ${PULSE_GLSL}
    float v=r/B.z,q=max(0.0,1.0-v*v),crossProfile=pow(q,${POWER.toFixed(1)});
    float dr=-${(2*POWER).toFixed(1)}*v*pow(q,${(POWER-1).toFixed(1)})/B.z;
    float growthTime=clamp((uTime-C.x)/${PACKET_GROWTH.toFixed(1)},0.0,1.0);
    float fade=clamp((C.x+C.z-uTime)/${PACKET_FADE.toFixed(1)},0.0,1.0),birth=packetSmooth(growthTime);
    float strength=birth*packetSmooth(fade);
    float growth=packetDerivative(growthTime)/${PACKET_GROWTH.toFixed(1)}*packetSmooth(fade)-birth*packetDerivative(fade)/${PACKET_FADE.toFixed(1)};
    float along=B.x*ds*crossProfile*strength,across=radial?0.0:B.x*eta*dr*strength;
    pos.y+=B.x*eta*crossProfile*strength;txy+=along*d.x+across*side.x;tzy+=along*d.y+across*side.y;
    vel.y+=along*B.w+B.x*eta*crossProfile*growth;
  }
  pos.xz+=p;
  WaveSample o;o.pos=pos;o.vel=vel;o.nrm=normalize(cross(vec3(tzx,tzy,tzz),vec3(txx,txy,txz)));
  o.jac=txx*tzz-txz*tzx;return o;
}
WaveSample sampleWaves(vec2 p){
  float unresolved;
  return sampleWaves(p,vec2(0.),unresolved);
}`;}
export function makeWaveUniforms(THREE){
  const arr=n=>Array.from({length:n},()=>new THREE.Vector4());
  const packets=new THREE.DataTexture(new Float32Array(12),1,3,THREE.RGBAFormat,THREE.FloatType);
  packets.needsUpdate=true;
  return {uSeaCount:{value:0},uSeaA:{value:arr(MAX_SEA)},uSeaB:{value:arr(MAX_SEA)},
    uPacketCount:{value:0},uPackets:{value:packets},uPacketCapacity:{value:1},
    uTime:{value:0},uCamDist:{value:0},uAgit:{value:1}};
}
export function applyWaveUniforms(u,field){
  u.uSeaCount.value=field.sea.length;
  field.sea.forEach((w,i)=>{u.uSeaA.value[i].set(w.dx,w.dz,w.amp,w.steep);u.uSeaB.value[i].set(w.k,w.omega,w.phase,0);});
  u.uPacketCount.value=field.packets.length;
  // Packet storage grows as data, never as shader source or a fixed uniform
  // array. Appending a train cannot truncate an older train or recompile GLSL.
  let texture=u.uPackets.value,capacity=texture.image.width;
  if(field.packets.length>capacity){
    capacity=2**Math.ceil(Math.log2(field.packets.length));
    texture.dispose();texture=new texture.constructor(new Float32Array(capacity*12),capacity,3,texture.format,texture.type);
    u.uPackets.value=texture;u.uPacketCapacity.value=capacity;
  }
  const data=texture.image.data;
  field.packets.forEach((p,i)=>{
    data.set([p.x,p.z,p.dx,p.dz],i*4);
    data.set([p.height,p.width,p.lateral,p.speed],(capacity+i)*4);
    data.set([p.t0,Number(p.radial),p.duration,0],(capacity*2+i)*4);
  });texture.needsUpdate=true;
  u.uTime.value=field.time;u.uAgit.value=field.agitation;
}
