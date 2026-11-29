import assert from 'node:assert/strict';
import {CityOperations} from '../src/city-operations.js';
import {TERRACE_Y,wallCrown} from '../src/city-mountain.js';

function simulation() {
  const city = new CityOperations();
  let nextTime = 10;
  const water = {
    get incoming() { return {impact:nextTime}; },
    landfall(at, levels) {
      assert.equal(at, nextTime);
      nextTime += 14;
      const height=TERRACE_Y+14;
      return {sector:0,height,excess:Math.max(0,height-wallCrown(levels[0]))};
    },
  };
  const changes = [];
  return {city, advance:dt => city.advance(dt,water,kind => changes.push([kind,city.time])), changes};
}

const {city, advance, changes} = simulation();
assert.equal(city.build('expand'), false);
assert.ok(city.build('house'));
assert.equal(city.build('house'), false);
assert.deepEqual([city.civic,city.housing,city.population],[1,0,1200]);
advance(4.99);
assert.equal(city.housing,0);
advance(5-city.time);
assert.deepEqual([city.housing,city.population],[1,1212]);
advance(5);
assert.ok(city.rescue.atRisk > 0);
assert.deepEqual([city.engineering,city.civic],[6,1]); // crest supplied no cargo
advance(2.999);
assert.equal(city.civic,1);
advance(13-city.time);
assert.equal(city.civic,5);
assert.ok(city.build('house')); // completes at the instant the first rescue ends
advance(5);
assert.equal(city.wave.growth,12);
assert.equal(city.wave.saved + city.wave.lost, city.wave.atRisk);
assert.equal(city.status(0).lastWave.delta, city.population - 1212);
assert.equal(city.engineering,6);
advance(1);
assert.equal(city.engineering,12);
assert.deepEqual(changes,[['house',5],['house',18]]);

const flights = simulation();
const firstArrival = flights.city.logistics.plane.arrival;
flights.advance(firstArrival - .01);
const beforePlane = flights.city.civic;
assert.ok(flights.city.status(0).planeETA > 0);
flights.advance(firstArrival - flights.city.time);
assert.equal(flights.city.civic - beforePlane,8);
assert.equal(flights.city.status(0).planeETA,0);
flights.advance(0);
assert.equal(flights.city.civic - beforePlane,8);

const once = simulation(), sliced = simulation();
once.advance(133);
for (let i=0; i<532; i++) sliced.advance(.25);
assert.deepEqual(sliced.city.status(0),once.city.status(0));
const state = once.city;
for (let sector=0; sector<state.levels.length; sector++)
  while (state.reinforce(sector)) {}
assert.equal(state.fullWalls,state.levels.length);
assert.equal(state.build('expand'),false); // walls are full, the next ship has yet to dock
once.advance(6);
assert.ok(state.build('expand'));
const paid = [state.engineering,state.civic];
assert.equal(state.build('expand'),false);
assert.deepEqual([state.engineering,state.civic],paid);
assert.equal(state.status(0).construction.progress,0);
once.advance(5);
assert.equal(state.status(0).construction.progress,.5);
once.advance(4.99);
assert.equal(state.expansions,0);
once.advance(149-state.time);
assert.equal(state.expansions,1);
assert.equal(state.maxHousing,20);
assert.equal(state.fullWalls,state.levels.length-1);
assert.equal(state.levels[0],0);
assert.equal(state.canBuild('expand'),false);
console.log('Passed clock partitioning, simultaneous rescue/construction, resource deliveries, costs and staged reclamation.');
