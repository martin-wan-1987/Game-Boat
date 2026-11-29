import {EXPANSION_FRACTION, SECTOR_COUNT} from './city-coast.js';
import {housingCapacity} from './city-parcels.js';

const MAX_WALL_LEVEL = 4;
const REINFORCE_COST = 1;
const RESIDENTS_PER_HOUSE = 12;
const RESCUE_SECONDS = 8;

const works = {
  house: {duration:5, engineering:0, civic:3},
  expand: {duration:10, engineering:6, civic:6},
};

// Goods reach the ledger at touchdown / docking. The subsequent stop gives
// the aircraft or freighter time to unload before its next departure.
const routes = {
  air: {cycle:18, travel:13, cargo:4},
  sea: {cycle:24, travel:19, cargo:6},
};

function tripAt(route, time) {
  const start = Math.floor(time / route.cycle) * route.cycle;
  return {start, arrival:start + route.travel, nextStart:start + route.cycle};
}

function cargoDelivered(route, time) {
  return Math.floor((time + route.cycle - route.travel) / route.cycle) * route.cargo;
}

export class CityOperations {
  constructor() {
    this.time = 0;
    this.levels = Array(SECTOR_COUNT).fill(0);
    this.housing = 0;
    this.expansions = 0;
    this.spent = {engineering:0, civic:0};
    this.population = 1200;
    this.construction = null;
    this.wave = null;
  }

  get engineering() { return 6 + cargoDelivered(routes.sea, this.time) - this.spent.engineering; }
  get civic() { return 4 + cargoDelivered(routes.air, this.time) - this.spent.civic; }
  get logistics() { return {air:tripAt(routes.air, this.time), sea:tripAt(routes.sea, this.time)}; }
  get fullWalls() { return this.levels.filter(level => level === MAX_WALL_LEVEL).length; }
  get maxHousing() { return housingCapacity(this.expansions); }
  get rescue() { return this.wave?.end > this.time ? this.wave : null; }

  canReinforce(sector) {
    return this.levels[sector] < MAX_WALL_LEVEL && this.engineering >= REINFORCE_COST;
  }

  reinforce(sector) {
    if (!this.canReinforce(sector)) return false;
    this.spent.engineering += REINFORCE_COST;
    this.levels[sector]++;
    return true;
  }

  canBuild(kind) {
    const work = works[kind];
    return !this.construction && this.engineering >= work.engineering && this.civic >= work.civic
      && (kind === 'house' ? this.housing < this.maxHousing : this.fullWalls === SECTOR_COUNT);
  }

  build(kind) {
    if (!this.canBuild(kind)) return false;
    const work = works[kind];
    this.spent.engineering += work.engineering;
    this.spent.civic += work.civic;
    this.construction = {kind, end:this.time + work.duration};
    return true;
  }

  finishConstruction() {
    const {kind} = this.construction;
    this.construction = null;
    if (kind === 'house') {
      this.housing++;
      this.population += RESIDENTS_PER_HOUSE;
      if (this.wave?.atRisk && this.time <= this.wave.end) this.wave.growth += RESIDENTS_PER_HOUSE;
    } else {
      // The new outer wall replaces just the sector that gained reclaimed land.
      this.levels[this.expansions % SECTOR_COUNT] = 0;
      this.expansions++;
    }
    return kind;
  }

  impact({sector, excess}) {
    // Exposure grows with overtopping depth and local resident density.
    const atRisk = Math.min(this.population, Math.ceil(Math.max(0, excess) * this.population / SECTOR_COUNT / 25));
    this.wave = {
      number:(this.wave?.number ?? 0) + 1, sector, excess,
      start:this.time, end:this.time + (atRisk ? RESCUE_SECONDS : 0),
      atRisk, saved:0, lost:0, growth:0,
    };
  }

  finishRescue() {
    const wave = this.wave;
    // Deeper overtopping leaves less time to evacuate the exposed residents.
    wave.saved = Math.round(wave.atRisk * 5 / (5 + wave.excess));
    wave.lost = wave.atRisk - wave.saved;
    this.population -= wave.lost;
  }

  // A construction completion, a rescue and an incoming crest can share a
  // timestamp. Apply them in this order so the crest sees the completed coast.
  advance(dt, water, onConstruction) {
    const target = this.time + dt;
    for (;;) {
      const workAt = this.construction?.end ?? Infinity;
      const rescueAt = this.rescue?.end ?? Infinity;
      const impactAt = water.incoming.impact;
      const at = Math.min(workAt, rescueAt, impactAt);
      if (at > target) break;
      this.time = at;
      if (workAt === at) {
        const kind = this.finishConstruction();
        onConstruction(kind);
      }
      if (rescueAt === at) this.finishRescue();
      if (impactAt === at) this.impact(water.landfall(at, this.levels));
    }
    this.time = target;
  }

  status(selected) {
    const logistics = this.logistics;
    const wave = this.wave;
    const rescue = this.rescue;
    let lastOutcome = '尚无海啸抵岸';
    if (wave) {
      const result = wave.excess <= 0 ? '挡住海啸' : rescue ? '漫顶 · 三队救援中'
        : '漫顶 · 救回' + wave.saved + '人';
      const delta = wave.growth - wave.lost;
      lastOutcome = '第' + wave.number + '波 · ' + (wave.sector + 1) + '号堤' + result +
        ' · 人口' + (delta >= 0 ? '+' : '−') + Math.abs(delta);
    }
    return {
      waveCount:wave?.number ?? 0, engineering:this.engineering, civic:this.civic,
      population:this.population, housing:this.housing, maxHousing:this.maxHousing, expansions:this.expansions,
      level:this.levels[selected], fullWalls:this.fullWalls, sectorCount:SECTOR_COUNT, maxLevel:MAX_WALL_LEVEL,
      houseCost:works.house.civic, expandEngineering:works.expand.engineering, expandCivic:works.expand.civic,
      reinforceCost:REINFORCE_COST, houseSeconds:works.house.duration, expandSeconds:works.expand.duration,
      expansionPercent:EXPANSION_FRACTION*100, canReinforce:this.canReinforce(selected),
      canBuild:this.canBuild('house'), canExpand:this.canBuild('expand'),
      construction:this.construction && {kind:this.construction.kind, remaining:this.construction.end - this.time},
      airETA:Math.max(0, logistics.air.arrival-this.time), seaETA:Math.max(0, logistics.sea.arrival-this.time),
      lastWave:wave && {...wave, delta:wave.growth-wave.lost}, lastOutcome,
    };
  }
}
