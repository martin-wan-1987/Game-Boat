import {EXPANSION_FRACTION, SECTOR_COUNT, reclamationSector} from './city-coast.js';
import {housingCapacity} from './city-parcels.js';

export const MAX_WALL_LEVEL = 4;
const REINFORCE_COST = 1;
const RESIDENTS_PER_HOUSE = 12;
const RESCUE_SECONDS = 8;

const works = {
  house: {duration:5, engineering:0, civic:3},
  expand: {duration:10, engineering:6, civic:6},
};

// Each route books its load upon reaching the unloading stand or berth.
const routes = {
  air: {cycle:18, travel:13, cargo:4, stock:'civic'},
  plane: {cycle:36, travel:26, cargo:8, stock:'civic'},
  sea: {cycle:24, travel:19, cargo:6, stock:'engineering'},
};
const schedules=Object.values(routes);
const initialStock={engineering:6,civic:4};

function tripAt(route, time) {
  const cycle = Math.floor(time / route.cycle);
  const start = cycle * route.cycle, arrival = start + route.travel;
  return {start, arrival, nextStart:start+route.cycle, delivered:(cycle+Number(time>=arrival))*route.cargo};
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

  stock(kind) {
    let balance=initialStock[kind]-this.spent[kind];
    for (const route of schedules) if (route.stock===kind) balance+=tripAt(route,this.time).delivered;
    return balance;
  }
  get engineering() { return this.stock('engineering'); }
  get civic() { return this.stock('civic'); }
  get logistics() { return Object.fromEntries(Object.entries(routes).map(([name, route]) => [name, tripAt(route, this.time)])); }
  get constructionProgress() {
    if (!this.construction) return 0;
    const {kind, end} = this.construction;
    return 1 - (end - this.time) / works[kind].duration;
  }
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
      this.levels[reclamationSector(this.expansions)] = 0;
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
      construction:this.construction && {kind:this.construction.kind, remaining:this.construction.end - this.time, progress:this.constructionProgress},
      airETA:Math.max(0, logistics.air.arrival-this.time), planeETA:Math.max(0, logistics.plane.arrival-this.time),
      seaETA:Math.max(0, logistics.sea.arrival-this.time),
      lastWave:wave && {...wave, delta:wave.growth-wave.lost}, lastOutcome,
    };
  }
}
