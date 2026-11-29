/** The browser evaluates this function by source. Enumerating the same
 * scenarios in Node supplies the viewport matrix and its screenshot choices.
 * Every stock change, construction and rescue below uses the running game. */
export function pickCityState(state) {
  let game, city;
  const status = () => city.status;
  const expect = (condition, detail) => {
    if (!condition) throw new Error(state + ': ' + detail);
  };
  const development = () => document.getElementById('cityWorkTab').click();
  const step = seconds => {
    expect(Number.isFinite(seconds) && seconds > 0, 'invalid event interval ' + seconds);
    game.step(seconds);
  };

  // A route whose ETA is zero is unloading. The next shore impact advances
  // the same clock through its departure without inventing a delivery time.
  function waitFor(test, next, description) {
    for (let event = 0; event < 64 && !test(status()); event++) step(next(status()));
    expect(test(status()), description);
  }
  const supplyTime = (s, route) => s[route] || s.secondsToImpact;
  const enoughEngineering = cost => waitFor(s => s.engineering >= cost,
    s => supplyTime(s, 'seaETA'), 'freighter did not deliver engineering stock');
  const enoughCivic = cost => waitFor(s => s.civic >= cost,
    s => supplyTime(s, 'airETA'), 'aircraft did not deliver civic stock');
  const reinforce = () => {
    const level = status().level;
    game.cityAction('reinforce');
    expect(status().level === level + 1, 'wall upgrade did not commit');
  };
  function finishWall() {
    const {maxLevel, level, reinforceCost} = status();
    for (let n = level; n < maxLevel; n++) {
      enoughEngineering(reinforceCost);
      reinforce();
    }
  }
  function prepareExpansion() {
    const {sectorCount, expandEngineering, expandCivic} = status();
    for (let n = 0; n < sectorCount; n++) {
      finishWall();
      game.cityAction('next');
    }
    enoughEngineering(expandEngineering);
    enoughCivic(expandCivic);
    expect(status().canExpand, 'fully fortified island cannot expand');
    development();
  }
  function startWork(kind) {
    game.cityAction(kind);
    expect(status().construction?.kind === kind, kind + ' did not begin');
  }
  function finishWork() {
    const project = status().construction;
    expect(project, 'no construction to finish');
    step(project.remaining);
    expect(!status().construction, project.kind + ' did not complete');
  }
  function reachHousingCapacity() {
    const initial = status();
    for (let i = initial.housing; i < initial.maxHousing; i++) {
      enoughCivic(initial.houseCost);
      startWork('house');
      finishWork();
      expect(status().housing === i + 1, 'completed dwelling did not enter housing count');
    }
    enoughCivic(initial.houseCost); // Housing capacity is the remaining restriction.
    expect(status().housing === status().maxHousing && !status().canBuild, 'housing cap unavailable');
  }
  const beforeLandfall = () => {
    step(status().secondsToImpact - .25);
    expect(status().waveCount === 0 && status().secondsToImpact < 1, 'pre-impact warning missed');
  };
  // Read a real double-digit wave report with enough exposed residents for
  // multi-digit rescue and loss labels. No population or wave fields are set.
  function reachRescue() {
    // Replay the weather randomness across viewport runs. CityWaveField still
    // chooses each sector, height and interval, and CityOperations computes
    // exposure. Restore the browser RNG before the player's next event.
    const originalRandom = Math.random;
    let seed = 1301;
    try {
      Math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      waitFor(s => s.waveCount >= 10 && s.lastWave.atRisk >= 30,
        s => s.secondsToImpact, 'no populated overtopping case reached');
    } finally {
      Math.random = originalRandom;
    }
    const wave = status().lastWave;
    expect(city.time >= wave.start && city.time < wave.end, 'rescue fleet did not launch at landfall');
  }
  const cases = {
    'city-ready': {shot: 'overview', run() {
      expect(status().waveCount === 0 && !status().construction, 'unexpected starting city');
    }},
    'city-development': {run: development},
    'city-engineering-empty': {run() {
      const {engineering, reinforceCost} = status();
      for (let i = 0; i < Math.floor(engineering / reinforceCost); i++) {
        if (status().level === status().maxLevel) game.cityAction('next');
        reinforce();
      }
      if (status().level === status().maxLevel) game.cityAction('next');
      expect(status().engineering < reinforceCost && !status().canReinforce &&
        status().level < status().maxLevel, 'wall lacks an isolated stock restriction');
    }},
    'city-housing-construction': {shot: 'housing', run() {
      development();
      startWork('house');
    }},
    'city-civic-scarcity': {shot: 'scarcity', run() {
      development();
      const before = status();
      startWork('house');
      finishWork();
      const after = status();
      expect(after.population > before.population && after.housing === before.housing + 1 &&
        after.housing < after.maxHousing && after.civic < after.houseCost && !after.canBuild,
        'housing completion and civic shortage not observable');
    }},
    'city-housing-full': {run() {
      development();
      reachHousingCapacity();
    }},
    'city-wall-full': {run() {
      finishWall();
      expect(status().level === status().maxLevel && !status().canReinforce, 'wall cap unavailable');
    }},
    'city-expansion-ready': {run: prepareExpansion},
    'city-expansion-construction': {shot: 'expansion', run() {
      prepareExpansion();
      startWork('expand');
    }},
    'city-expansion-midpoint': {shot: 'earthworks', run() {
      prepareExpansion();
      startWork('expand');
      const work = status().construction;
      step(work.remaining / 2);
      expect(Math.abs(status().construction.progress - .5) < 1e-8 &&
        !status().canExpand && !status().canBuild, 'active construction not at midpoint');
    }},
    'city-expansion-complete': {run() {
      prepareExpansion();
      const before = status();
      startWork('expand');
      finishWork();
      const after = status();
      expect(after.expansions === before.expansions + 1 && after.maxHousing > before.maxHousing &&
        after.fullWalls === before.sectorCount - 1, 'first reclaimed parcel did not open');
    }},
    'city-storm-warning': {run: beforeLandfall},
    'city-storm-held': {run() {
      expect(status().selectedSector === status().targetSector, 'starting selection is not the forecast sector');
      finishWall();
      step(status().secondsToImpact);
      expect(status().lastWave.excess <= 0, 'upgraded sea wall failed to hold the first wave');
    }},
    'city-rescue-active': {run: reachRescue},
    'city-rescue-settled': {shot: 'operations', run() {
      reachRescue();
      const {lastWave, population} = status();
      step(lastWave.end - city.time);
      const after = status();
      expect(after.lastWave.number === lastWave.number && after.lastWave.saved >= 10 &&
        after.lastWave.lost >= 10 && after.population === population + after.lastWave.delta,
        'multi-digit rescue and population change did not settle');
    }},
    'city-transport-unloading': {shot: 'transport', run() {
      const {plane} = city.operations.logistics;
      step(plane.arrival - city.time);
      expect(status().planeETA === 0 && status().airETA > 0 && status().seaETA > 0,
        'transport unloading did not appear beside the other route countdowns');
    }},
    'city-deliveries-unloading': {shot: 'allCargo', run() {
      const etas = s => [s.airETA, s.planeETA, s.seaETA];
      waitFor(s => etas(s).every(seconds => seconds === 0),
        s => Math.min(...etas(s).filter(seconds => seconds > 0)), 'no shared unloading window');
    }},
    'city-paused-development': {shot: 'paused', run() {
      development();
      startWork('house');
      game.cityAction('pause');
      expect(game.paused && status().construction?.kind === 'house', 'active construction did not pause');
    }},
  };
  if (state === undefined) {
    return {
      names: Object.keys(cases),
      shots: Object.fromEntries(Object.entries(cases).filter(([, c]) => c.shot).map(([name, c]) => [c.shot, name])),
    };
  }
  expect(Object.hasOwn(cases, state), 'unknown city QA state');
  game = window.__game;
  game.startGame('city');
  city = game.city;
  cases[state].run();
  return city.status;
}

const catalog = pickCityState();
export const cityStates = catalog.names;
export const cityShotStates = catalog.shots;
