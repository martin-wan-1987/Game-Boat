import {PORT_ANGLE,PORT_HALF_CHANNEL} from './city-coast.js';

// World metres, seconds and compass bearings. The first two trains carry the
// long easterly swell and the shorter wind seas cross it at different angles.
const swell = [
  {length:172, amplitude:4.1, bearing:252, phase:.73},
  {length:113, amplitude:2.7, bearing:280, phase:2.47},
  {length:73, amplitude:1.55, bearing:224, phase:4.09},
  {length:48, amplitude:1.05, bearing:310, phase:1.38},
];

// Each continuously advected wind patch has its own size, orientation and velocity.
// The two spatial scales turn and strengthen the four crossing trains independently.
const windPatches = [
  {size:345, rotation:.39, u:9.4, v:37.3, du:.009, dv:-.0035},
  {size:214, rotation:-.86, u:41.7, v:6.8, du:-.004, dv:.012},
].map(p => ({...p, c:Math.cos(p.rotation)/p.size, s:Math.sin(p.rotation)/p.size}));
const gainFloor = .50, gainStart = .22, gainEnd = .77;

const bands = swell.map(({length,amplitude,bearing,phase}) => {
  const k = 2*Math.PI/length, angle = bearing*Math.PI/180;
  // Stokes' second harmonic sharpens the crest. Normalize the positive
  // extremum to the designed amplitude so every superposition stays bounded.
  const harmonic = .5*k*amplitude;
  const first = amplitude/(1+harmonic);
  const bendA = k*76*Math.sin(phase), bendB = k*47*Math.cos(phase);
  const gustMix = .5+.32*Math.cos(phase);
  // |grad noise| <= 1.875*sqrt(2)/cell size for quintic interpolation of [0,1].
  // Use the shortest possible local wavelength for the sampling band limit.
  const bandLimit = k+1.875*Math.SQRT2*(Math.abs(bendA)/windPatches[0].size+Math.abs(bendB)/windPatches[1].size);
  return {kx:k*Math.sin(angle), kz:k*Math.cos(angle), omega:Math.sqrt(9.81*k),
    phase, first, second:first*harmonic, bendA,bendB,gustMix,bandLimit};
});

export const STORM_HEIGHT_LIMIT = swell.reduce((sum,band)=>sum+band.amplitude,0);
const leeTransmission = .19;
const surfWidth = 37;
// The strongest isolated, unbent carrier at full wind gain defines a regular
// crest for this spectrum. Only extra directional compression from a group
// or a locally shortened wavelength initiates offshore foam.
const crestOnset = Math.max(...bands.map(b=>Math.hypot(b.kx,b.kz)*(b.first+2*b.second)));
const whiteCrest = .32;
const rolloffStart = .18, nyquist = .5; // cycles per sample
const surfOnset = -.085, surfCrest = .175, recedingFoam = .16;

function smoothstep(start,end,value) {
  const t = Math.max(0,Math.min(1,(value-start)/(end-start)));
  return t*t*(3-2*t);
}

// Power-of-two wrapping makes the lattice hash exact in float32 as well as JS.
function permute(x) {
  const n = x-256*Math.floor(x/256), h = n*(2*n+23);
  return h-256*Math.floor(h/256);
}
function fade(x) {return x*x*x*(x*(6*x-15)+10);}
function fadeSlope(x) {return 30*x*x*(x-1)*(x-1);}

function windPatch(x,z,time,{c,s,u,v,du,dv}) {
  const a=c*x-s*z+u+du*time, b=s*x+c*z+v+dv*time;
  const ix=Math.floor(a), iy=Math.floor(b), fx=a-ix, fy=b-iy;
  const left=permute(ix)+iy, right=permute(ix+1)+iy;
  const v00=permute(left)/255, v10=permute(right)/255, v01=permute(left+1)/255, v11=permute(right+1)/255;
  const sx=fade(fx), sy=fade(fy), cross=v11-v10-v01+v00;
  const dx=fadeSlope(fx)*(v10-v00+cross*sy), dy=fadeSlope(fy)*(v01-v00+cross*sx);
  return {value:v00+(v10-v00)*sx+(v01-v00)*sy+cross*sx*sy, x:dx*c+dy*s, z:dy*c-dx*s};
}

// The same protected shipping channel sets the lee on the mesh and under the hull.
export function stormShelter(angle,shoreDistance) {
  const offAxis = Math.acos(Math.cos(angle-PORT_ANGLE));
  const aperture = 1-smoothstep(PORT_HALF_CHANNEL,3*PORT_HALF_CHANNEL,offAxis);
  return aperture*(1-smoothstep(90,310,shoreDistance));
}

// shelter is an amplitude boundary condition (0 for open sea, 1 for the port).
// Slopes are local wave slopes at this exposure. The shelter mask varies over
// the harbour entrance on a much longer scale than a ship's footprint.
export function filteredStormAt(x,z,time,shoreDistance,shelter,footprint) {
  const transmission = 1+(leeTransmission-1)*shelter;
  const windA=windPatch(x,z,time,windPatches[0]), windB=windPatch(x,z,time,windPatches[1]);
  let height=0, slopeX=0, slopeZ=0;
  let xx=0, xz=0, zz=0;
  for (const {kx,kz,omega,phase,first,second,bendA,bendB,gustMix,bandLimit} of bands) {
    const forcing=windA.value+(windB.value-windA.value)*gustMix;
    const t=Math.min(1,Math.max(0,(forcing-gainStart)/(gainEnd-gainStart)));
    const gain=gainFloor+(1-gainFloor)*t*t*(3-2*t);
    const gainSlope=(1-gainFloor)*6*t*(1-t)/(gainEnd-gainStart);
    const angle=kx*x+kz*z-omega*time+phase+bendA*(windA.value-.5)+bendB*(windB.value-.5);
    const phaseX=kx+bendA*windA.x+bendB*windB.x, phaseZ=kz+bendA*windA.z+bendB*windB.z;
    const s = Math.sin(angle);
    const cycles = bandLimit*footprint/(2*Math.PI);
    const fundamental = first*(1-smoothstep(rolloffStart,nyquist,cycles));
    const harmonic = second*(1-smoothstep(rolloffStart,nyquist,2*cycles));
    const boundWave = harmonic*(2*s*s-1);
    const slope = Math.cos(angle)*(fundamental+4*harmonic*s);
    const wave = fundamental*s+boundWave;
    height += gain*wave;
    slopeX += gain*phaseX*slope+wave*gainSlope*(windA.x+(windB.x-windA.x)*gustMix);
    slopeZ += gain*phaseZ*slope+wave*gainSlope*(windA.z+(windB.z-windA.z)*gustMix);
    // A wave compresses along its local propagation direction. Superpose the
    // directional strains before testing for a breaking crest. The maximum
    // wind-patch bend is < 0.83k, so the local wavevector cannot vanish.
    const weight=gain*(fundamental*s+2*boundWave)/Math.hypot(phaseX,phaseZ);
    xx+=weight*phaseX*phaseX;
    xz+=weight*phaseX*phaseZ;
    zz+=weight*phaseZ*phaseZ;
  }
  const trace=(xx+zz)*transmission;
  const principal=.5*(trace+transmission*Math.hypot(xx-zz,2*xz));
  const caps = smoothstep(crestOnset,whiteCrest,principal);
  const shoaling = 1-smoothstep(0,surfWidth,Math.abs(shoreDistance));
  const wash = shoaling*transmission*(recedingFoam+(1-recedingFoam)*smoothstep(surfOnset,surfCrest,trace));
  return {height:height*transmission,slopeX:slopeX*transmission,slopeZ:slopeZ*transmission,foam:Math.max(caps,wash)};
}

export function stormAt(x,z,time,shoreDistance,shelter=0) {
  return filteredStormAt(x,z,time,shoreDistance,shelter,0);
}

// Embed the exact CPU spectrum as compile-time constants. No per-frame
// spectrum upload or CPU evaluation of the ocean grid is needed.
export const stormGLSL = /* glsl */`
  float stormHash(float x) {
    float n=mod(x,256.);
    return mod(n*(2.*n+23.),256.);
  }
  vec3 windPatch(vec2 p,float time,vec2 rot,vec2 offset,vec2 drift) {
    vec2 pos=vec2(dot(vec2(rot.x,-rot.y),p),dot(rot.yx,p))+offset+time*drift;
    vec2 cell=floor(pos), f=fract(pos);
    float l=stormHash(cell.x)+cell.y, r=stormHash(cell.x+1.)+cell.y;
    vec4 v=vec4(stormHash(l),stormHash(r),stormHash(l+1.),stormHash(r+1.))/255.;
    vec2 t=f*f*f*(f*(6.*f-15.)+10.), dt=30.*f*f*(f-1.)*(f-1.);
    float mixed=v.w-v.y-v.z+v.x;
    vec2 delta=v.yz-v.xx;
    vec2 grad=dt*(delta+mixed*t.yx);
    return vec3(v.x+dot(delta,t)+mixed*t.x*t.y,dot(grad,rot),dot(grad,vec2(-rot.y,rot.x)));
  }
  void addStormBand(vec2 p,float time,vec2 k,float omega,float phase,
      float first,float second,float limit,float footprint,vec2 bend,float gustMix,
      vec3 a,vec3 b,inout vec3 field,inout vec3 strain) {
    float cycles=limit*footprint*${1/(2*Math.PI)};
    first*=1.-smoothstep(${rolloffStart},${nyquist},cycles);
    second*=1.-smoothstep(${rolloffStart},${nyquist},2.*cycles);
    vec3 forcing=mix(a,b,gustMix);
    float t=clamp((forcing.x-${gainStart})/${gainEnd-gainStart},0.,1.);
    float gain=mix(${gainFloor},1.,t*t*(3.-2.*t));
    vec2 gainSlope=${(1-gainFloor)*6/(gainEnd-gainStart)}*t*(1.-t)*forcing.yz;
    float angle=dot(k,p)-omega*time+phase+dot(bend,vec2(a.x,b.x)-.5);
    vec2 phaseSlope=k+bend.x*a.yz+bend.y*b.yz;
    float s=sin(angle), boundWave=second*(2.*s*s-1.), wave=first*s+boundWave;
    float slope=cos(angle)*(first+4.*second*s);
    field+=vec3(gain*wave,gain*slope*phaseSlope+wave*gainSlope);
    float weight=gain*(first*s+2.*boundWave)*inversesqrt(dot(phaseSlope,phaseSlope));
    strain+=weight*phaseSlope.xxy*phaseSlope.xyy;
  }
  vec4 filteredStormAt(vec2 p,float time,float shoreDistance,float shelter,float footprint) {
    vec3 field=vec3(0.),strain=vec3(0.);
    ${windPatches.map(({c,s,u,v,du,dv},i)=>
      `vec3 wind${i}=windPatch(p,time,vec2(${c},${s}),vec2(${u},${v}),vec2(${du},${dv}));`).join('\n    ')}
    ${bands.map(({kx,kz,omega,phase,first,second,bendA,bendB,gustMix,bandLimit}) =>
      `addStormBand(p,time,vec2(${kx},${kz}),${omega},${phase},${first},${second},${bandLimit},footprint,vec2(${bendA},${bendB}),${gustMix},wind0,wind1,field,strain);`).join('\n    ')}
    float transmission=mix(1.,${leeTransmission},shelter);
    field*=transmission;
    strain*=transmission;
    float trace=strain.x+strain.z;
    float principal=.5*(trace+length(vec2(strain.x-strain.z,2.*strain.y)));
    float caps=smoothstep(${crestOnset},${whiteCrest},principal);
    float shoaling=1.-smoothstep(0.,${surfWidth.toFixed(1)},abs(shoreDistance));
    float wash=shoaling*transmission*mix(${recedingFoam},1.,smoothstep(${surfOnset},${surfCrest},trace));
    return vec4(field,max(caps,wash));
  }
  vec4 stormAt(vec2 p,float time,float shoreDistance,float shelter) {
    return filteredStormAt(p,time,shoreDistance,shelter,0.);
  }
`;
