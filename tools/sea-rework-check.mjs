/** Regression gates for additive seas, physical re-entry and timed grounding.
 * The production samplers/generators are tested against independent geometric,
 * differential, ballistic and clock identities. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {FLEET} from '../src/fleet.js';
import {WaveField,WavePacket,makeWaveUniforms,applyWaveUniforms,G} from '../src/waves.js';
import {TsunamiManager,TSUNAMI_TIERS,WAVE_PRELUDE,WAVE_SPAWN,hullExtent} from '../src/tsunami.js';
import {ShipPhysics} from '../src/physics.js';
import {createHullLoft} from '../src/hull-loft.js';
import {DamageModel,GROUNDING_SECONDS} from '../src/damage.js';
import {RandomSea} from '../src/random-sea.js';
import {Islands,ISLANDS,terrainHeight,shoreRadius,shoreDerivative} from '../src/islands.js';
const output=process.argv[2]??'qa/2026-11-18/sea-rework';fs.mkdirSync(output,{recursive:true});
const report={at:new Date().toISOString(),checks:[],hashes:Object.fromEntries(fs.readdirSync('src').filter(f=>f.endsWith('.js')).map(f=>[f,createHash('sha256').update(fs.readFileSync('src/'+f)).digest('hex')]))};
const silent={spawn(){}},dt=1/120;
const body=S=>{const p=new ShipPhysics(createHullLoft(S).buildPatches(),{vessel:S});p.reset(0,0,0);return p;};
function check(name,fn){const data=fn();report.checks.push({name,...data});console.log(name,JSON.stringify(data));}
function seed(n,fn){const old=Math.random;let s=n;Math.random=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);try{return fn();}finally{Math.random=old;}}
try{
check('request lifecycle / additive trains / 20–300 m hull clearance',()=>seed(1027,()=>{
 let samples=0,min=Infinity,max=0;
 for(const {spec:S} of FLEET){
  const p=body(S),f=new WaveField(),t=new TsunamiManager(f);
  t.trigger('broad',p,0);assert.equal(f.packets.length,0);assert.equal(t.state,'building');
  f.time=WAVE_PRELUDE-.001;t.update(.1,f.time,p,p);assert.equal(f.packets.length,0);
  f.time=WAVE_PRELUDE;t.update(.001,f.time,p,p);assert.ok(f.packets.length>0);
  const originals=[...f.packets],snapshot=originals.map(p=>JSON.stringify(p));
  for(const id of ['broad','random','rogue'])t.trigger(id,p,f.time);
  assert.deepEqual(originals.map(p=>JSON.stringify(p)),snapshot);assert.ok(originals.every(p=>f.packets.includes(p)));
  f.time=WAVE_PRELUDE+5;t.update(5,f.time,p,p);
  assert.ok(f.packets.length>32);assert.ok(originals.every(p=>f.packets.includes(p)));
  assert.ok(new Set(t.events.map(e=>e.heading)).size===t.events.length);
  for(const e of t.events)for(const q of f.packets.filter(q=>q.eventId===e.id)){
   const d=(q.x-e.origin.x)*q.dx+(q.z-e.origin.z)*q.dz-q.leadingExtent-hullExtent(p,q.dx,q.dz);
   assert.ok(d>=WAVE_SPAWN.min-1e-9&&d<=WAVE_SPAWN.max+1e-9);min=Math.min(min,d);max=Math.max(max,d);samples++;
  }
  const u=makeWaveUniforms(THREE);applyWaveUniforms(u,f);assert.equal(u.uPacketCount.value,f.packets.length);assert.ok(u.uPacketCapacity.value>=f.packets.length);u.uPackets.value.dispose();
  f.time=Math.max(...t.events.map(e=>e.expiresAt))+1;f.update(0);t.update(0,f.time,p,p);assert.equal(f.packets.length,0);assert.equal(t.state,'idle');t.reset();assert.equal(t.pending.length,0);
 }
 return {vessels:FLEET.length,samples,min,max};
}));
check('packet normals and velocities / fade boundaries / delayed birth',()=>{
 let slopeError=0,velocityError=0,samples=0;
 for(const kind of ['plane','radial'])for(const angle of [0,.73,2.6])for(const time of [-1,2.5,3,3.5,12,15.5,16,17]){
  const p=new WavePacket({x:10,z:-40,dirX:Math.cos(angle),dirZ:Math.sin(angle),height:30,thickness:210,lateralWidth:2000,speed:18,t0:2,duration:14,kind});
  for(const u of [-.8,-.2,.3,.8,1.25])for(const lateral of [0,.35,.8]){
   const radius=p.trailingExtent+p.speed*(time-p.t0)-u*p.width;
   const along=u*p.width-p.speed*(time-p.t0),x=kind==='radial'?p.x+radius*Math.cos(angle):p.x+p.dx*along,z=kind==='radial'?p.z+radius*Math.sin(angle):p.z+p.dz*along;
   const sx=x-Math.sin(angle)*p.lateral*lateral,sz=z+Math.cos(angle)*p.lateral*lateral;
   const eps=1e-5,s=p.sample(sx,sz,time,{});
   const dx=(p.sample(sx+eps,sz,time,{}).y-p.sample(sx-eps,sz,time,{}).y)/(2*eps),dz=(p.sample(sx,sz+eps,time,{}).y-p.sample(sx,sz-eps,time,{}).y)/(2*eps),vy=(p.sample(sx,sz,time+eps,{}).y-p.sample(sx,sz,time-eps,{}).y)/(2*eps);
   slopeError=Math.max(slopeError,Math.abs(s.dx-dx),Math.abs(s.dz-dz));velocityError=Math.max(velocityError,Math.abs(s.vy-vy));assert.ok(Object.values(s).every(Number.isFinite));samples++;
  }
 }
 assert.ok(slopeError<1e-6&&velocityError<1e-5);return {samples,slopeError,velocityError};
});
const islands=new Islands(makeWaveUniforms(THREE),null);
check('shared coastline derivatives / distinct silhouettes / dense trees',()=>{
 let derivativeError=0;
 for(const I of ISLANDS)for(let a=0;a<Math.PI*2;a+=.07){const e=1e-5;derivativeError=Math.max(derivativeError,Math.abs((shoreRadius(I,a+e)-shoreRadius(I,a-e))/(2*e)-shoreDerivative(I,a)));assert.ok(Math.abs(terrainHeight(I,I.x+Math.cos(a)*shoreRadius(I,a),I.z+Math.sin(a)*shoreRadius(I,a)))<1e-8);}
 assert.ok(derivativeError<1e-5);assert.equal(new Set(ISLANDS.map(I=>I.coast.join(','))).size,ISLANDS.length);assert.ok(islands.treeCount>9000);return {islands:ISLANDS.length,trees:islands.treeCount,derivativeError};
});
check('all vessels / all islands / irreversible 75 s loss / no bounce',()=>{
 let cases=0;
 for(const {spec:S} of FLEET)for(const I of ISLANDS){
  const p=body(S),d=new DamageModel(S),f=new WaveField();p.reset(I.x,I.z,.73);p.velocity.set(12,-2,5);
  const hit=islands.contact(p);assert.ok(hit,`${S.id} contacts island`);assert.ok(d.ground(p,hit,100));
  const anchor=p.position.clone();let previousY=p.position.y;
  for(let elapsed=0;elapsed<=75;elapsed+=.25){
   f.time=100+elapsed;d.update(.25,p,f,silent,f.time);assert.equal(p.position.x,anchor.x);assert.equal(p.position.z,anchor.z);assert.ok(p.position.y<=previousY+1e-9);previousY=p.position.y;
   assert.equal(d.state,elapsed<75?'sinking':'lost');assert.equal(p.velocity.x,0);assert.equal(p.velocity.z,0);
   assert.equal(d.ground(p,hit,f.time),false);
  }
  assert.equal(d.lostAt-100,GROUNDING_SECONDS);assert.equal(d.grounding.startedAt,100);d.reset();assert.equal(d.grounding,null);cases++;
 }
 return {cases,duration:GROUNDING_SECONDS};
});
check('open random sea can overlap existing trains',()=>seed(93,()=>{
 const r=new RandomSea(),p=body(FLEET[0].spec),f=new WaveField(),t=new TsunamiManager(f);let scheduled=0;r.nextPhaseAt=Infinity;r.nightTarget=0;
 for(let i=0;i<20;i++){r.nextEventAt=i*30;const e=r.update(i*30,p,t,{active:false,launch:()=>({height:25})}).event;assert.ok(e);scheduled++;}
 assert.ok(t.events.length>1);return {scheduled,waves:t.events.length};
}));
check('dry gravity / flat-water stability / measured re-entry flux',()=>{
 const vessels=[];
 for(const {spec:S} of FLEET){
  const p=body(S),f=new WaveField();p.position.y=150;p.step(dt,f);assert.ok(Math.abs(p.velocity.y+G*dt)<1e-9,`${S.id} dry fall equals g`);
  p.reset(0,0,0);for(let i=0;i<120*20;i++)p.step(dt,f);
  assert.ok([...p.position.toArray(),...p.velocity.toArray(),p.quaternion.w].every(Number.isFinite));assert.ok(Math.abs(p.velocity.y)<.15,`${S.id} steady waterline`);
  const steadyY=p.position.y;p.position.y+=12;p.velocity.set(0,-8,0);p.waterEntries.length=0;
  let volume=0,energy=0,peakDown=0;
  for(let i=0;i<120*5;i++){p.step(dt,f);peakDown=Math.max(peakDown,-p.velocity.y);for(const e of p.waterEntries){volume+=e.volume;energy+=e.energy;assert.ok(e.volume>0&&e.energy>0);}p.waterEntries.length=0;}
  assert.ok(volume>0&&energy>0,`${S.id} entry flux reaches FX`);vessels.push({id:S.id,steadyY,volume,energy,peakDown});
 }
 return {vessels};
});
check('matched large-wave response versus original solver',()=>{
 // Fixed pre-entrainment solver; comparing to HEAD would start comparing
 // the candidate to itself as soon as its physics changes were committed.
 const baseline='8c8ca2349cf29c6867f804f78b01d1cc170031f5';
 let source=execFileSync('git',['show',baseline+':src/physics.js'],{encoding:'utf8'});
 source=source.replace(/from 'three'/g,`from '${import.meta.resolve('three')}'`).replace(/from '(\.\/[^']+)'/g,(_,p)=>`from '${new URL('../src/'+p.slice(2),import.meta.url).href}'`);
 fs.writeFileSync(output+'/physics-baseline.mjs',source);return {baseline,baselineSaved:output+'/physics-baseline.mjs',comparison:'see matched-response.json'};
});
// Dynamic import after writing the original module, preserving the production
// hull and exactly identical incident packets in both runs.
const {ShipPhysics:Original}=await import(new URL('../'+output+'/physics-baseline.mjs',import.meta.url));
const comparison=[];
for(const {spec:S} of FLEET.filter(e=>['carrier','tanker','pilot'].includes(e.spec.id))){
 const run=Solver=>{
  const p=new Solver(createHullLoft(S).buildPatches(),{vessel:S}),f=new WaveField();p.reset(0,0,0);
  for(let i=0;i<120*20;i++)p.step(dt,f);
  const origin=p.localToWorld(new THREE.Vector3(),new THREE.Vector3()),offset=S.length/2+105+160;
  f.appendPackets([{x:origin.x+offset,z:origin.z,dirX:1,dirZ:0,height:30,thickness:210,lateralWidth:2500,speed:18}]);
  let maxUp=0,maxRate=0,maxHeight=-Infinity,entryVolume=0;
  for(let i=0;i<120*45;i++){f.update(dt);p.step(dt,f);maxUp=Math.max(maxUp,p.velocity.y);maxRate=Math.max(maxRate,p.omega.length());maxHeight=Math.max(maxHeight,p.position.y);if(p.waterEntries){entryVolume+=p.waterEntries.reduce((v,e)=>v+e.volume,0);p.waterEntries.length=0;}}
  return {maxUp,maxRate,maxHeight,entryVolume};
 };
 const before=run(Original),after=run(ShipPhysics);comparison.push({id:S.id,before,after});
 console.log('response',JSON.stringify(comparison.at(-1)));fs.writeFileSync(output+'/matched-response.json',JSON.stringify(comparison,null,2));
 assert.ok(after.maxUp<before.maxUp,`${S.id}: entrained water lowers upward response`);
}
fs.writeFileSync(output+'/matched-response.json',JSON.stringify(comparison,null,2));console.log('matched response',JSON.stringify(comparison));
report.status='passed';
}catch(error){report.status='failed';report.error=error.stack;process.exitCode=1;console.error(error);}
fs.writeFileSync(output+'/regression.json',JSON.stringify(report,null,2));
