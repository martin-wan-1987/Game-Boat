export const SECTOR_COUNT = 8;
export const STEPS_PER_SECTOR = 18;
export const CITY_SCALE = Math.sqrt(3);
export const EXPANSION_FRACTION = .05;
export const PORT_ANGLE = 1.5 * Math.PI;
export const PORT_HALF_CHANNEL = 8 * Math.PI / 180;

// The two mountain sectors and two airport sectors stay on original bedrock.
export const RECLAMATION_SECTORS = Object.freeze([0, 5, 6, 7]);
export function reclamationSector(completed) {
  return RECLAMATION_SECTORS[completed % RECLAMATION_SECTORS.length];
}

const TAU = 2 * Math.PI;
const sides = SECTOR_COUNT * STEPS_PER_SECTOR;
const angleStep = TAU / sides;
const sinStep = Math.sin(angleStep);

// The original settlement is laid out in these local coordinates.
export function oldRadius(angle) {
  return 154 + 8 * Math.cos(2 * angle - .4) + 6.5 * Math.sin(3 * angle + .2)
    + 4 * Math.sin(5 * angle - .8) + 2.1 * Math.cos(8 * angle);
}

const original = Array.from({length: sides}, (_, i) => CITY_SCALE * oldRadius(i * angleStep));
// Zero displacement and zero slope at both ends keep neighbouring sea walls joined.
const weights = original.map((_, i) => {
  const position = (i % STEPS_PER_SECTOR) / STEPS_PER_SECTOR;
  const offChannel = Math.acos(Math.cos(i * angleStep - PORT_ANGLE)) - PORT_HALF_CHANNEL;
  // Preserve one additional mesh edge so interpolated faces cannot cut the
  // shipping lane. Ease the reclamation outward beyond its two banks.
  const bank = Math.min(1, Math.max(0, (offChannel-angleStep) / (.25*TAU/SECTOR_COUNT)));
  return (Math.sin(Math.PI*position) * Math.sin(.5*Math.PI*bank)) ** 2;
});

function polygonArea(radii) {
  return .5 * sinStep * radii.reduce((sum, r, i) => sum + r * radii[(i + 1) % sides], 0);
}
const parcelArea = polygonArea(original) * EXPANSION_FRACTION;

// A triangle between two rays has area r0*r1*sin(angleStep)/2. Moving
// both endpoint radii by d*weight grows each sector by linear*d + quadratic*d².
const sectors = Array.from({length: SECTOR_COUNT}, (_, sector) => {
  let linear = 0, quadratic = 0;
  for (let k = 0; k < STEPS_PER_SECTOR; k++) {
    const i = sector * STEPS_PER_SECTOR + k, j = (i + 1) % sides;
    linear += original[i] * weights[j] + original[j] * weights[i];
    quadratic += weights[i] * weights[j];
  }
  return {linear: linear * sinStep / 2, quadratic: quadratic * sinStep / 2};
});

export function cityCoast(count = 0) {
  const gains = sectors.map(({linear, quadratic}, sector) => {
    const order = RECLAMATION_SECTORS.indexOf(sector);
    if (order < 0) return 0;
    const cycle = RECLAMATION_SECTORS.length;
    const parcels = Math.floor(count / cycle) + Math.min(1, Math.max(0, count % cycle - order));
    const area = parcels * parcelArea;
    return 2 * area / (linear + Math.sqrt(linear * linear + 4 * quadratic * area));
  });
  const radii = original.map((r, i) => r + gains[Math.floor(i / STEPS_PER_SECTOR)] * weights[i]);
  function radius(angle) {
    const turns = angle / TAU;
    const coordinate = (turns - Math.floor(turns)) * sides;
    const edge = Math.floor(coordinate);
    const a = radii[edge % sides], b = radii[(edge + 1) % sides];
    const phi = (coordinate - edge) * angleStep;
    // Intersection of this ray with the actual straight polygon edge.
    return a * b * sinStep / (a * Math.sin(phi) + b * Math.sin(angleStep - phi));
  }
  function point(angle) {
    const r = radius(angle);
    return {x: Math.sin(angle) * r, z: Math.cos(angle) * r};
  }
  return {point, radius, area: polygonArea(radii), outerRadius: Math.max(...radii), sectorCount: SECTOR_COUNT};
}
