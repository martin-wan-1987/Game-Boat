import assert from 'node:assert/strict';
import {seaSurge} from '../src/city-wave.js';

// The wall sample is the user-visible failure case. A reflected gravity wave
// must not create a second, slow upward ramp at the same contact point.
const wall={height:190, gain:1, crown:185, reached:true};
const wallSamples=Array.from({length:25},(_,i)=>seaSurge({...wall,age:i*.5},0,1,0));
for(let i=1;i<wallSamples.length;i++) {
  assert.ok(wallSamples[i] <= wallSamples[i-1] + 1e-9,
    `wall head increased after impact at sample ${i}`);
}

// A reflected packet is causal. At 100 m offshore it cannot appear before
// the gravity-wave travel time from the wall.
const offshore=100;
const travelTime=offshore/Math.sqrt(9.81*180);
const before=seaSurge({...wall,age:0},offshore,1,0);
const incidentOnly=seaSurge({...wall,crown:null,reached:false,age:0},offshore,1,0);
assert.ok(Math.abs(before-incidentOnly)<1e-9, 'reflection arrived before its travel time');

console.log(JSON.stringify({
  status:'passed',
  wallSamples,
  reflectedTravelTime:travelTime,
  initialOffshoreHead:before,
}));
