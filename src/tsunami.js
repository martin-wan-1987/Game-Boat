/** Event placement, independent of wave sampling and vessel type. */
import * as THREE from 'three';
import {rand} from './waves.js';
const PI=Math.PI;
export const SEA_STATE={hs:5.6,peakLength:92,spread:.52,
  directions:[{angle:0,weight:.42},{angle:PI,weight:.26},{angle:PI/2,weight:.16},{angle:-PI/2,weight:.16}]};
export const TSUNAMI_TIERS=Object.fromEntries(Object.entries({
  rogue:{label:'疯狗浪',hMin:4.7,hMax:5.3,danger:.4,thickness:76,spacing:98,speed:22,lateralWidth:1300,storm:.68,
    groups:[{bearing:0,count:8,scale:1,decay:.97},{bearing:PI,count:6,scale:.95,decay:.97,phase:.5},{bearing:PI/2,count:6,scale:.82,decay:.97,phase:.25},{bearing:-PI/2,count:6,scale:.82,decay:.97,phase:.75}],
    warn:'四面密集碎浪，约 5 米浪头，保持舵效'},
  large:{label:'大型海啸',hMin:12,hMax:15,danger:.75,thickness:190,spacing:280,speed:24,lateralWidth:2200,storm:.85,
    groups:[{bearing:0,count:3,scale:1,decay:.94},{bearing:PI,count:1,scale:.78,decay:1,phase:3},{bearing:PI/2,count:2,scale:.6,decay:.9,phase:-.5,stride:2},{bearing:-PI/2,count:2,scale:.6,decay:.9,phase:.5,stride:2}],
    warn:'十几米厚浪组成一组，侧后方伴随较低浪峰'},
  broad:{label:'30 米大浪',hMin:30,hMax:30,danger:.7,thickness:210,spacing:340,speed:18,lateralWidth:2500,storm:.55,
    groups:[{bearing:0,count:3,scale:1,decay:.92},{bearing:PI,count:1,scale:.67,decay:1,phase:3},{bearing:PI/2,count:2,scale:.6,decay:.95,phase:-.5,stride:2},{bearing:-PI/2,count:2,scale:.6,decay:.95,phase:.5,stride:2}],
    warn:'210 米厚浪；从距船体 20–300 米的随机方位进入'},
}).map(([id,tier],i)=>[id,{id,key:String(i+1),...tier}]));

// A random height is another use of the same train generator.
TSUNAMI_TIERS.random={...TSUNAMI_TIERS.large,id:'random',key:'4',label:'随机大浪',hMin:6,hMax:30,
  warn:'随机 6–30 米；追加浪群，保留所有正在通过的浪'};
export const WAVE_PRELUDE=45;
export const WAVE_SPAWN={min:20,max:300};
const forward=new THREE.Vector3(),side=new THREE.Vector3();
export function hullExtent(ship,dx,dz){
  forward.set(1,0,0).applyQuaternion(ship.quaternion);side.set(0,0,1).applyQuaternion(ship.quaternion);
  return Math.abs(forward.x*dx+forward.z*dz)*ship.vessel.length/2
    +Math.abs(side.x*dx+side.z*dz)*ship.vessel.beamWater/2;
}
/** Requests own their weather lead-in and identity. The field owns every live
 * packet; adding a request never clears or moves packets already at sea. */
export class TsunamiManager {
  constructor(field){this.field=field;this.dir=new THREE.Vector3(1,0,0);this.reset();}
  reset(){
    this.events=[];this.sequence=0;this.state='idle';this.focus=null;this.front=null;this.time=0;
    this.peakRoll=0;this.peakPitch=0;this.worstUp=1;this.rollHistory=[];this.field.clearPackets();
  }
  get active(){return this.events.length>0;}
  get tier(){return this.focus?.tier??null;}
  get height(){return this.focus?.height??0;}
  get danger(){return this.tier?.danger??0;}
  get pending(){return this.events.filter(e=>!e.spawned);}
  get countdown(){return Math.max(0,(this.pending[0]?.spawnAt??this.time)-this.time);}
  get stormTarget(){
    return this.events.reduce((peak,e)=>{
      const u=Math.max(0,Math.min(1,(this.time-e.requestedAt)/WAVE_PRELUDE));
      return Math.max(peak,.42+(Math.max(.78,e.tier.storm)-.42)*u*u*(3-2*u));
    },.42);
  }
  distanceToCrest(position){
    return this.front?this.front.p.distanceToCrest(position.x,position.z,this.field.time):Infinity;
  }
  distanceToFront(ship){
    if(!this.front)return Infinity;
    const {p}=this.front,origin=ship.localToWorld(new THREE.Vector3(),new THREE.Vector3());
    const extent=p.radial?Math.hypot(ship.vessel.length,ship.vessel.beamWater)/2:hullExtent(ship,p.dx,p.dz);
    return p.distanceToCrest(origin.x,origin.z,this.field.time)-p.leadingExtent-extent;
  }
  trigger(id,ship,time){const tier=TSUNAMI_TIERS[id];return tier?this.triggerSpec(tier,ship,time):null;}
  triggerSpec(tier,ship,time,{height=rand(tier.hMin,tier.hMax),heading,epicentre=null,prelude=!epicentre}={}){
    // A stratified random bearing separates successive fronts even if requests
    // arrive in the same frame. The first front can arrive from any bearing.
    const previous=this.events.at(-1);
    heading??=(previous?.heading??ship.heading+rand(-PI,PI))+(previous?PI*(3-Math.sqrt(5))+rand(-.28,.28):0);
    const lastPending=this.pending.at(-1);
    const spawnAt=prelude?(lastPending?lastPending.spawnAt+1.5:this.events.length?time+1.5:time+WAVE_PRELUDE):time;
    const event={id:++this.sequence,tier,height,heading,gap:rand(WAVE_SPAWN.min,WAVE_SPAWN.max),
      requestedAt:time,spawnAt,epicentre,spawned:false};
    this.events.push(event);this.focus=event;this.time=time;
    this.dir.set(Math.cos(heading),0,Math.sin(heading));
    if(!prelude)this.spawn(event,ship);
    if(this.state==='idle'||this.state==='clearing')this.state=prelude?'building':'inbound';return tier;
  }
  spawn(event,ship){
    const {tier,height,heading,gap,epicentre,id}=event;
    const origin=ship.localToWorld(new THREE.Vector3(),new THREE.Vector3());
    const packet=(angle,scale,decay,index,delay)=>{
      const dx=Math.cos(angle),dz=Math.sin(angle),offset=hullExtent(ship,dx,dz)+tier.thickness/2+gap;
      return {x:origin.x+dx*offset,z:origin.z+dz*offset,dirX:dx,dirZ:dz,
        height:height*scale*decay**index,thickness:tier.thickness,lateralWidth:tier.lateralWidth,speed:tier.speed,
        delay,duration:(offset+tier.thickness+1800)/tier.speed+8,eventId:id};
    };
    const inputs=epicentre?Array.from({length:tier.count},(_,i)=>({...packet(heading,1,tier.decay,i,i*tier.spacing/tier.speed),
      kind:'radial',x:epicentre.x,z:epicentre.z,duration:(epicentre.distanceTo(origin)+tier.thickness+2200)/tier.speed+8})):
      tier.groups.flatMap(group=>Array.from({length:group.count},(_,i)=>packet(heading+group.bearing,group.scale,group.decay,i,
        (Math.max(0,group.phase??0)+i*(group.stride??1))*tier.spacing/tier.speed)));
    this.field.appendPackets(inputs);event.spawned=true;event.origin=origin;event.spawnedAt=this.field.time;
    event.expiresAt=Math.max(...inputs.map(p=>this.field.time+p.delay+p.duration));
  }
  bearingFromBow(ship){
    forward.set(1,0,0).applyQuaternion(ship.quaternion);side.set(0,0,1).applyQuaternion(ship.quaternion);
    return Math.atan2(this.dir.dot(side),this.dir.dot(forward))*180/PI;
  }
  update(dt,time,ship,state){
    this.time=time;
    for(const e of this.events)if(!e.spawned&&time>=e.spawnAt)this.spawn(e,ship);
    this.events=this.events.filter(e=>!e.spawned||this.field.time<e.expiresAt);
    const origin=ship.localToWorld(new THREE.Vector3(),new THREE.Vector3());
    const encounters=this.field.packets.filter(p=>p.eventId!==null&&this.field.time>=p.t0).map(p=>{
      const d=p.distanceToCrest(origin.x,origin.z,this.field.time),extent=p.radial?Math.hypot(ship.vessel.length,ship.vessel.beamWater)/2:hullExtent(ship,p.dx,p.dz);
      const lateral=!p.radial&&Math.abs(p.coordinates(origin.x,origin.z,this.field.time)[1])>p.lateral+hullExtent(ship,-p.dz,p.dx);
      return {p,d,extent,active:!lateral&&d<p.leadingExtent+extent&&d>-p.trailingExtent-extent};
    });
    const nearest=encounters.filter(e=>e.d>-e.p.trailingExtent-e.extent).sort((a,b)=>Math.max(0,a.d)/a.p.speed-Math.max(0,b.d)/b.p.speed)[0];
    this.front=nearest??null;
    this.focus=this.events.find(e=>e.id===nearest?.p.eventId)??this.pending[0]??this.events.at(-1)??null;
    if(this.focus){
      if(nearest?.p.radial)this.dir.set(nearest.p.x-origin.x,0,nearest.p.z-origin.z).normalize();
      else if(nearest)this.dir.set(nearest.p.dx,0,nearest.p.dz);
      else this.dir.set(Math.cos(this.focus.heading),0,Math.sin(this.focus.heading));
    }
    this.state=!this.active?'idle':encounters.some(e=>e.active)?'active':nearest?'inbound':this.pending.length?'building':'clearing';
    const a=state.attitude;this.peakRoll=Math.max(this.peakRoll,Math.abs(a.roll));this.peakPitch=Math.max(this.peakPitch,Math.abs(a.pitch));
    this.worstUp=Math.min(this.worstUp,a.up.y);this.rollHistory.push(a.roll);if(this.rollHistory.length>240)this.rollHistory.shift();
  }
}
