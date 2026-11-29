import {cityCoast, reclamationSector, oldRadius, CITY_SCALE, PORT_ANGLE, SECTOR_COUNT, STEPS_PER_SECTOR} from './city-coast.js';
export {PORT_ANGLE};

const TAU = 2 * Math.PI, sectorAngle = TAU / SECTOR_COUNT;
const step = sectorAngle / STEPS_PER_SECTOR;
export const QUAY_ANGLES = [.62, 2.55];
export const TRAFFIC_ROAD = .905;
export const TRAFFIC_LANE = 1.08;
const roadHalfWidth = 2.40; // two lanes, including body overhang through a bend
export const RESPONSE_BAY = {offset:-3.9, halfWidth:1.48, curb:-1.82};

export function roadPlan(angle, offset) {
  const radius = oldRadius(angle)*TRAFFIC_ROAD*CITY_SCALE;
  const x = radius*Math.sin(angle), z = radius*Math.cos(angle);
  const next = angle+.001, r = oldRadius(next)*TRAFFIC_ROAD*CITY_SCALE;
  const heading = Math.atan2(r*Math.sin(next)-x,r*Math.cos(next)-z);
  return {x:x+offset*Math.cos(heading), z:z-offset*Math.sin(heading), heading};
}

// A service lane follows the seaward shoulder between a muster point and the
// landing on its own dike. All three crews have a berth at both ends.
export function responseAngle(sector, berth, dispatched) {
  return (sector+.5)*sectorAngle + berth*.04 + (1-dispatched)*.14;
}
export const responseLanes = Array.from({length:SECTOR_COUNT},(_,sector)=>{
  const start = responseAngle(sector,-1,1)-.023, end = responseAngle(sector,1,0)+.023;
  return Array.from({length:17},(_,i)=>{
    const angle = start+(end-start)*i/16;
    return {angle, ...roadPlan(angle,RESPONSE_BAY.offset)};
  });
});

function distanceToSegment(x,z,a,b) {
  const dx=b.x-a.x, dz=b.z-a.z;
  const t=Math.min(1,Math.max(0,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz)));
  return Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
}
// Both public lanes and service aprons reserve their entire swept width before
// the city places any roadside frontage or vegetation.
const ringSteps=SECTOR_COUNT*32;
const publicLane=Array.from({length:ringSteps+1},(_,i)=>roadPlan(i*TAU/ringSteps,0));
const roadReservations = [
  {line:publicLane, halfWidth:roadHalfWidth},
  ...responseLanes.map(line=>({line, halfWidth:RESPONSE_BAY.halfWidth})),
];
export function streetClearance(x,z) {
  let clear=Infinity;
  for (const {line,halfWidth} of roadReservations) {
    for (let i=1;i<line.length;i++) {
      clear=Math.min(clear,distanceToSegment(x,z,line[i-1],line[i])-halfWidth);
    }
  }
  return clear;
}

// In frontage coordinates a reserved road capsule intersects the foundation
// exactly when its centreline touches the rectangle dilated by the lane radius.
export function frontageFits(x,z,heading,halfWidth,halfDepth) {
  const reach=Math.hypot(halfWidth,halfDepth), c=Math.cos(heading), s=Math.sin(heading);
  const local=p=>({x:(p.x-x)*c-(p.z-z)*s, z:(p.x-x)*s+(p.z-z)*c});
  for(const {line,halfWidth:lane} of roadReservations) for(let i=1;i<line.length;i++) {
    const a=line[i-1], b=line[i];
    if(distanceToSegment(x,z,a,b)>=reach+lane) continue;
    const p=local(a), q=local(b), mx=(p.x+q.x)/2, mz=(p.z+q.z)/2, dx=(q.x-p.x)/2, dz=(q.z-p.z)/2;
    const crosses=(w,d)=>Math.abs(mx)<=w+Math.abs(dx) && Math.abs(mz)<=d+Math.abs(dz)
      && Math.abs(mx*dz-mz*dx)<=w*Math.abs(dz)+d*Math.abs(dx);
    if(crosses(halfWidth+lane,halfDepth) || crosses(halfWidth,halfDepth+lane)) return false;
    for(const u of [-halfWidth,halfWidth]) for(const v of [-halfDepth,halfDepth])
      if(distanceToSegment(u,v,p,q)<lane) return false;
  }
  return true;
}

export const HOUSING_RADIUS = 5.6; // circumscribes the widest roof and balcony

const initial = cityCoast();
const dockAngles = [...QUAY_ANGLES, PORT_ANGLE];
const dockClearance = 28;
const grid = 12, additionsPerParcel = 8;

export function accessAngle(index, r) {
  const a = index * sectorAngle;
  return a + .10 * Math.sin(8 * r + a) + .025 * Math.sin(15 * r - 2 * a);
}

function rayDistance(r, from, to) {
  const delta = from - to;
  return Math.cos(delta) > 0 ? r * Math.abs(Math.sin(delta)) : r;
}

// The twelve original coastal lots occupy distinct frontages. Choose the
// middle third of each frontage farthest from the climbing streets and docks.
function originalLots() {
  const count = 12, fraction = .949;
  const approaches = Array.from({length:SECTOR_COUNT}, (_, i) => accessAngle(i, fraction));
  return Array.from({length:count}, (_, i) => {
    let best, bestClearance = -Infinity;
    for (let j = 0; j <= 6; j++) {
      const heading = (i + 1/3 + j/18) * TAU / count;
      const r = fraction * initial.radius(heading);
      const clearance = Math.min(
        streetClearance(r*Math.sin(heading),r*Math.cos(heading))-HOUSING_RADIUS,
        ...dockAngles.map(a => rayDistance(r, heading, a) - dockClearance),
        ...approaches.map(a => rayDistance(r, heading, a) - 8)
      );
      if (clearance > bestClearance) {
        bestClearance = clearance;
        best = {x:r*Math.sin(heading), z:r*Math.cos(heading), heading};
      }
    }
    return best;
  });
}

// Include both neighbouring sides when measuring lot setbacks near a seam.
function outsideSetback(x, z, ring, setback) {
  return ring.every((a, i) => distanceToSegment(x,z,a,ring[(i+1) % ring.length]) >= setback);
}

const ringVertices = coast => Array.from({length:SECTOR_COUNT*STEPS_PER_SECTOR}, (_, i) => coast.point(i*step));
const oldShore = ringVertices(initial);

// All reclaimed homes use the same world grid. A vacant cell leaves enough
// room for every roof, independently of its neighbours' construction order.
const occupied = new Set();
function reclaimedLots(stage) {
  const sector = reclamationSector(stage-1), current = cityCoast(stage);
  const shore = ringVertices(current), mid = (sector+.5)*sectorAngle;
  const targetR = (current.radius(mid) + cityCoast(stage-1).radius(mid))*.5;
  const centerX = Math.round(targetR*Math.sin(mid)/grid), centerZ = Math.round(targetR*Math.cos(mid)/grid);
  const sites = [];
  function offer(ix, iz) {
    const x = ix*grid, z = iz*grid, key = ix + ',' + iz;
    const a = (Math.atan2(x,z) + TAU) % TAU, r = Math.hypot(x,z);
    if (sites.length === additionsPerParcel || occupied.has(key) || Math.floor(a/sectorAngle) !== sector
        || r <= initial.radius(a) || r >= current.radius(a)
        || dockAngles.some(angle => rayDistance(r, a, angle) < dockClearance)
        || !outsideSetback(x,z,oldShore,HOUSING_RADIUS) || !outsideSetback(x,z,shore,14.5)) return;
    occupied.add(key);
    sites.push({x,z,heading:0});
  }
  // Grow square shells from the centre of the newest fill. The finite search
  // extent includes every world cell that can lie within this coastline.
  offer(centerX, centerZ);
  const extent = Math.ceil(current.outerRadius/grid) + Math.max(Math.abs(centerX),Math.abs(centerZ));
  for (let d=1; d<=extent && sites.length<additionsPerParcel; d++) {
    for (let offset=-d; offset<d; offset++) {
      offer(centerX+offset, centerZ-d);
      offer(centerX+d, centerZ+offset);
      offer(centerX-offset, centerZ+d);
      offer(centerX-d, centerZ-offset);
    }
  }
  return sites;
}

const lots = originalLots(), stageEnds = [lots.length];
let visibleLots = lots.slice(), visibleStage = 0;
export function housingPlots(expansions) {
  while (stageEnds.length <= expansions) {
    lots.push(...reclaimedLots(stageEnds.length));
    stageEnds.push(lots.length);
  }
  if (visibleStage !== expansions) {
    visibleLots = lots.slice(0, stageEnds[expansions]);
    visibleStage = expansions;
  }
  return visibleLots;
}

export function housingCapacity(expansions) {
  return housingPlots(expansions).length;
}
