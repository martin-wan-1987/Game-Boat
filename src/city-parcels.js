import {cityCoast, PORT_ANGLE, SECTOR_COUNT, STEPS_PER_SECTOR} from './city-coast.js';
export {PORT_ANGLE};

const TAU = 2 * Math.PI, sectorAngle = TAU / SECTOR_COUNT;
const step = sectorAngle / STEPS_PER_SECTOR;
export const QUAY_ANGLES = [.62, 2.55];
export const RESPONSE_BAY = {offset:3.45, angleFromSectorCenter:.14, berthAngleSpacing:.04};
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
  return ring.every((a, i) => {
    const b = ring[(i+1) % ring.length], dx = b.x-a.x, dz = b.z-a.z;
    const t = Math.min(1, Math.max(0, ((x-a.x)*dx + (z-a.z)*dz) / (dx*dx + dz*dz)));
    return (x-a.x-t*dx)**2 + (z-a.z-t*dz)**2 >= setback**2;
  });
}

const ringVertices = coast => Array.from({length:SECTOR_COUNT*STEPS_PER_SECTOR}, (_, i) => coast.point(i*step));
const oldShore = ringVertices(initial);

// All reclaimed homes use the same world grid. A vacant cell leaves enough
// room for every roof, independently of its neighbours' construction order.
const occupied = new Set();
function reclaimedLots(stage) {
  const sector = (stage-1) % SECTOR_COUNT, current = cityCoast(stage);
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
