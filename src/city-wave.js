import {SECTOR_COUNT} from './city-coast.js';
import {TERRACE_Y, wallCrown} from './city-mountain.js';

const TAU = 2 * Math.PI, arc = TAU / SECTOR_COUNT;
const GRAVITY = 9.81;
const compass = ['北','东北','东','东南','南','西南','西','西北'];
// The two propagation speeds are gravity-wave speeds, c = sqrt(g h).  The
// offshore source uses a 430 m equivalent depth (65 m/s), while the return
// runs along the 180 m terrace face (42 m/s). Keeping the derivation here
// prevents an arbitrary speed from becoming a second source of truth.
const offshoreEquivalentDepth = 430;
const terraceWaterDepth = TERRACE_Y;
const incomingSpeed = Math.sqrt(GRAVITY * offshoreEquivalentDepth);
const reflectedSpeed = Math.sqrt(GRAVITY * terraceWaterDepth);
const coastalSpreadSpeed = reflectedSpeed;
const runoffSpeed = 8;
const wakeLifetime = 30;
const crestMin = TERRACE_Y + 7, crestMax = TERRACE_Y + 17.5;
const metresPerMetreOfHead = 9;
const reflectionCoefficient = .86;
export const runoffReach = excess => excess * metresPerMetreOfHead;
export const inlandLimit = runoffReach(crestMax-wallCrown(0)) + 8;
const wrap = a => ((a % TAU) + TAU) % TAU;

function ease(x) {
  const t = Math.min(1,Math.max(0,x));
  return t*t*(3-2*t);
}
function gravityTimes(height) {
  // Wave height is an absolute head above the sea datum. The local free
  // surface excursion is the part above the terrace, while the falling limb
  // includes the terrace water column that stores gravitational potential.
  const excursion=Math.max(1,height-TERRACE_Y);
  return {
    rise:Math.max(1.1,Math.sqrt(2*excursion/GRAVITY)),
    fall:Math.max(4.5,Math.sqrt(2*height/GRAVITY)),
  };
}

// A finite gravity-driven crest. Before its arrival the packet rises smoothly
// from zero. Once the crest passes, it can only lose potential energy. This
// monotone falling limb is what prevents a small front from slowly lifting
// itself after it has struck the wall.
function incidentPulse(t,height) {
  const {rise,fall}=gravityTimes(height);
  return t < 0 ? ease(1+t/rise) : 1-ease(t/fall);
}
function releasePulse(t,height) {
  // Reflection is the same finite packet travelling in the opposite
  // direction. It must not have a second post-impact rise of its own.
  return incidentPulse(t,height);
}

// Run-up converts the offshore wave into its absolute head on the steep face.
// The apron is surveyed once for every ray. Values above the terrace contribute
// no further amplification, so a mountain or a runway ridge remains a barrier.
export function shoaling(ground) {
  return .32 + .68*ease(ground/TERRACE_Y);
}

export class CityWaveField {
  constructor(landscape) { this.landscape = landscape; }

  setApproaches(rows) {
    // Partition accessible sea-facing arcs at wall joints and at the edges of
    // geographic shelter. A target cannot be selected through the mountain.
    const step=TAU/(rows.length-1), arcs=[];
    for(let i=0;i<rows.length-1;i++) {
      const p=rows[i], q=rows[i+1];
      if (!p.exposed || !q.exposed || Math.max(p.barrier,q.barrier)>crestMin) continue;
      const sector=Math.floor((i+.5)*step/arc), previous=arcs.at(-1);
      if(previous && previous.sector===sector && previous.endIndex===i) {
        previous.endIndex=i+1;previous.end=(i+1)*step;
      } else arcs.push({sector,start:i*step,end:(i+1)*step,endIndex:i+1});
    }
    this.arcs=arcs;
    this.arcLength=arcs.reduce((sum,a)=>sum+a.end-a.start,0);
  }

  nextWave(previousImpact) {
    let distance=Math.random()*this.arcLength, window=this.arcs[0];
    for(const a of this.arcs) {
      window=a;
      if(distance<a.end-a.start) break;
      distance-=a.end-a.start;
    }
    const width=window.end-window.start;
    const bearing=window.start+width*(.26+.48*distance/width);
    return {
      sector:window.sector, bearing, lo:window.start, hi:window.end,
      dx:-Math.sin(bearing), dz:-Math.cos(bearing),
      direction:compass[Math.round(bearing/TAU*compass.length)%compass.length],
      impact:previousImpact+10+Math.random()*10, height:crestMin+Math.random()*(crestMax-crestMin),
      start:previousImpact, crown:null,
    };
  }

  reset(time) { this.time=time;this.waves=[this.nextWave(time)]; }
  get incoming() { return this.waves.at(-1); }

  landfall(levels) {
    const wave=this.incoming;
    wave.crown=wallCrown(levels[wave.sector]);
    const exposed=this.landscape.exposed(wave.bearing);
    const excess=exposed && wave.height>=this.landscape.approachRidge(wave.bearing) ?
      Math.max(0,wave.height-wave.crown) : 0;
    this.waves.push(this.nextWave(wave.impact));
    return {sector:wave.sector,height:wave.height,excess};
  }

  advance(time) {
    this.time=time;
    while(this.waves[0].crown!==null && time-this.waves[0].impact>wakeLifetime) this.waves.shift();
  }

  raysAt(angle, radius, exposed, barrier) {
    const normalized=wrap(angle), rays=[];
    if(!exposed) return rays;
    for(const wave of this.waves) {
      if(normalized<=wave.lo || normalized>=wave.hi) continue;
      const delta=normalized-wave.bearing, width=delta<0 ? wave.bearing-wave.lo : wave.hi-wave.bearing;
      const age=this.time-wave.impact;
      const height=wave.height*(1-(delta/width)**2);
      const delay=(Math.hypot(radius*delta,20)-20)/coastalSpreadSpeed;
      const crown=wave.crown;
      rays.push({age:age-delay,
        gain:ease((this.time-wave.start)/2)*(1-ease((age-wakeLifetime+5)/5)),
        height,crown,barrier,reached:height>=barrier});
    }
    return rays;
  }
}

export function seaSurge(ray,offshore,gain,leeLoss) {
  const incident=ray.height*incidentPulse(ray.age+offshore/incomingSpeed,ray.height);
  let rebound=0;
  if(ray.crown!==null && ray.reached) {
    const capped=Math.min(ray.height,ray.crown);
    const returned=capped*reflectionCoefficient;
    rebound=returned*releasePulse(ray.age-offshore/reflectedSpeed,ray.height)*Math.exp(-offshore/880);
  }
  const head=Math.max(incident,rebound)*ray.gain;
  // Only head exceeding an upstream rise can wet its lee. Subtracting the
  // surveyed loss gives a continuous wet line as the wave runs up.
  return gain*Math.max(0,head-leeLoss);
}

// Signed wet head is interpolated across mesh cells before fragment clipping.
// The zero contour then lies inside each front cell, also on a receding flank.
export function runoffHead(ray,inland,ridge) {
  if(ray.crown===null || !ray.reached) return -Infinity;
  const released=ray.age-inland/runoffSpeed;
  const head=ray.height*incidentPulse(released,ray.height);
  const loss=inland/metresPerMetreOfHead;
  return Math.min(head-ray.crown, ray.height-ray.crown-loss, ray.height-loss-ridge,
    released*runoffSpeed) * ray.gain;
}
