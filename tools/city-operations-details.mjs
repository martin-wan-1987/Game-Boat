import assert from 'node:assert/strict';
import {pickCityState} from './city-operations-states.mjs';

const buildFractions = [0, .25, .5, .75, 1];
const buildingFrames = buildFractions.map(fraction => ({
  name: 'reclamation-' + Math.round(fraction * 100), fraction,
}));
const flightFrames = ['departure', 'approach', 'unloading'].map(phase => ({
  name: 'plane-' + phase, phase,
}));
export const detailShotNames = [...buildingFrames, ...flightFrames].map(frame => frame.name);

// The screen's largest unobstructed rectangle determines where close-up
// subjects appear. Both the normal and diagnostic shot use the same camera.
function clearCanvasRectangle() {
  const safe = __viewport.rect;
  const panels = [...document.querySelectorAll('#cityHud .city-panel,#cityHud button')]
    .map(element => element.getBoundingClientRect()).filter(r => r.width && r.height);
  function edges(start, end, first, last) {
    return [...new Set([start, end, ...panels.flatMap(r => [r[first], r[last]])])]
      .filter(x => x >= start && x <= end).sort((a, b) => a - b);
  }
  const xs = edges(safe.left, safe.right, 'left', 'right');
  const ys = edges(safe.top, safe.bottom, 'top', 'bottom');
  let area = 0, rect;
  for (const left of xs) for (const right of xs) {
    if (right <= left) continue;
    for (const top of ys) for (const bottom of ys) {
      const size = (right-left)*(bottom-top);
      if (size <= area || panels.some(p => left < p.right && right > p.left && top < p.bottom && bottom > p.top)) continue;
      area = size;
      rect = {left, right, top, bottom};
    }
  }
  if (!rect) throw Error('The city HUD leaves no visible canvas rectangle.');
  return rect;
}

function placeCamera({center, radius, bearing, elevation, rect}) {
  const city = __game.city, camera = city.camera;
  const canvas = __game.renderer.domElement.getBoundingClientRect();
  const verticalScale = Math.tan(camera.fov * Math.PI / 360);
  const fraction = Math.min(rect.right-rect.left, rect.bottom-rect.top) / canvas.height;
  const distance = radius / Math.sin(Math.atan(.78 * fraction * verticalScale));
  const target = city.focus.clone().fromArray(center);
  const horizontal = distance * Math.cos(elevation);
  camera.position.set(horizontal*Math.sin(bearing), distance*Math.sin(elevation), horizontal*Math.cos(bearing)).add(target);
  camera.lookAt(target);
  const scale = distance * verticalScale * 2 / canvas.height;
  camera.translateX((canvas.x+canvas.width/2 - (rect.left+rect.right)/2) * scale);
  camera.translateY(((rect.top+rect.bottom)/2 - canvas.y-canvas.height/2) * scale);
  camera.updateMatrixWorld();
  city.sky.position.copy(camera.position);
  __game.render();
  const point = target.project(camera);
  const screen = {x:canvas.x+(point.x+1)*canvas.width/2, y:canvas.y+(1-point.y)*canvas.height/2};
  if (document.elementFromPoint(screen.x,screen.y)!==__game.renderer.domElement)
    throw Error('A control covers the subject of the city detail shot.');
  return {
    position:camera.position.toArray(), rotation:camera.quaternion.toArray(), center, radius, bearing, elevation, rect,
    screen,
  };
}

function advanceTo(time) {
  const game = __game, dt = time - game.city.time;
  if (dt < 0) throw Error('Cannot rewind the live city.');
  game.running = true;
  game.step(dt);
  game.running = false;
  if (Math.abs(game.city.time-time) > 1e-8) throw Error('The running city did not reach the requested instant.');
}

async function constructionSetup() {
  const T = await import('three');
  const city = __game.city, stage = city.status.expansions, work = city.reclamation;
  const {sector,angle,advance} = work.site;
  // Use the actual truck and the unloading road's finished reach. Include
  // the new ground while keeping the tips of long submerged piles out of frame.
  work.group.updateWorldMatrix(true,true);
  const bounds = new T.Box3().setFromObject(work.truck.group,true);
  const from = city.landscape.constructionPoint(angle,0);
  const start = new T.Vector3(from.x,from.y,from.z);
  const finish = start.clone().add(new T.Vector3(Math.sin(angle),0,Math.cos(angle)).multiplyScalar(advance));
  bounds.expandByPoint(start).expandByPoint(finish);
  const sphere = bounds.getBoundingSphere(new T.Sphere());
  return {
    stage, sector, angle, start:city.time, end:city.operations.construction.end,
    center:sphere.center.toArray(), radius:sphere.radius*1.2, bearing:angle+.79, elevation:.54,
  };
}

function constructionSample(angle) {
  const city = __game.city, land = city.landscape;
  const site = city.reclamation.group;
  site.updateWorldMatrix(true, true);
  const visible = [];
  site.traverseVisible(node => {
    if (node.isMesh && node.geometry.getAttribute('position').count)
      visible.push({name:node.name,vertices:node.geometry.getAttribute('position').count});
  });
  const edge = land.constructionPoint(angle, 1);
  const p = city.focus.clone();
  const surfaces = ['山腰筑堤台地','山脊、海崖与礁岸'].map(name => {
    const mesh = land.group.getObjectByName(name);
    if (!mesh?.visible) throw Error('Missing drawn terrain surface: '+name);
    const position = mesh.geometry.getAttribute('position');
    // Sample the vertex of the displayed mesh nearest the queried work front.
    let distance = Infinity, nearest, vertex;
    for (let i=0; i<position.count; i++) {
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      const d = (p.x-edge.x)**2+(p.y-edge.y)**2+(p.z-edge.z)**2;
      if (d < distance) { distance=d; nearest=p.toArray(); vertex=i; }
    }
    return {name,vertex,nearest,morph:[...(mesh.morphTargetInfluences ?? [])]};
  });
  return {
    time:city.time, expansions:city.status.expansions, construction:city.status.construction,
    edge, published:land.coastPoint(angle), surfaces, visible,
  };
}

async function flightSetup() {
  const {runwayPoint} = await import(new URL('src/city-airport.js', document.baseURI).href);
  const city = __game.city, plane = city.traffic.plane, frame = city.landscape.runway;
  // Measure the climb and descent on a full real flight, then photograph the
  // same phases of the next scheduled service. Model and operations share a clock.
  __game.running = true;
  __game.step(city.operations.logistics.plane.nextStart-city.time);
  const trip = city.operations.logistics.plane;
  const duration = trip.arrival - trip.start;
  const samples = Array.from({length:65}, (_, i) => {
    const u = i/64;
    __game.step(trip.start+u*duration-city.time);
    return {u,y:plane.position.y};
  });
  __game.running = false;
  const stand = runwayPoint(frame,frame.stand.along,frame.stand.cross);
  const peak = Math.max(...samples.map(s => s.y));
  const crossings = samples.filter(s => s.y >= stand.y+(peak-stand.y)*.30);
  if (!(peak > stand.y && crossings.length > 1)) throw Error('No departure and return above the runway.');
  const start = trip.nextStart;
  const arrival = start+duration;
  return {start,arrival,stand,model:plane.name,
    times:{departure:start+duration*crossings[0].u,approach:start+duration*crossings.at(-1).u,unloading:arrival}};
}

async function planeSample() {
  const T = await import('three');
  const city = __game.city, plane = city.traffic.plane;
  const visible = [];
  plane.traverseVisible(node=>{
    if (node.isMesh) visible.push({name:node.name,vertices:node.geometry.getAttribute('position').count});
  });
  const box = new T.Box3().setFromObject(plane,true);
  const sphere = box.getBoundingSphere(new T.Sphere());
  const p = plane.getWorldPosition(new T.Vector3());
  const bearing = city.landscape.runway.heading+Math.PI*.64;
  return {time:city.time, position:p.toArray(), orientation:plane.quaternion.toArray(), visible,
    bounds:[box.min.toArray(),box.max.toArray()], center:sphere.center.toArray(), radius:sphere.radius*1.48,
    bearing,elevation:.42,trip:city.operations.logistics.plane,eta:city.status.planeETA,civic:city.status.civic,
    hud:document.getElementById('citySupply').textContent};
}

export async function captureCityDetails(page, {capture}) {
  await page.evaluate(pickCityState, 'city-expansion-construction');
  const rect = await page.evaluate(clearCanvasRectangle);
  const site = await page.evaluate(constructionSetup);
  const construction = [];
  for (const {name, fraction} of buildingFrames) {
    await page.evaluate(advanceTo, site.start+fraction*(site.end-site.start));
    const state = await page.evaluate(constructionSample, site.angle);
    assert.equal(state.expansions, site.stage+Number(fraction===1));
    if (fraction<1) {
      assert.equal(state.construction.kind, 'expand');
      assert.ok(Math.abs(state.construction.progress-fraction)<1e-8);
      assert.ok(state.visible.length, 'Construction equipment must be visible until completion.');
    }
    if (fraction>0 && fraction<1) assert.ok(state.surfaces.every(s=>s.morph[0]>0&&s.morph[0]<1));
    if (fraction===1) assert.equal(state.construction, null);
    if (construction.length) {
      const prior = construction.at(-1).edge;
      assert.ok(Math.hypot(state.edge.x,state.edge.z)>Math.hypot(prior.x,prior.z), 'Rendered work front did not progress.');
    }
    const camera = await page.evaluate(placeCamera,{...site,rect});
    await capture(name);
    construction.push({name,fraction,...state,camera});
  }

  const flight = await page.evaluate(flightSetup);
  const aircraft = [];
  for (const {name,phase} of flightFrames) {
    const t = flight.times[phase];
    const unloading = phase==='unloading';
    let before;
    if (unloading) {
      await page.evaluate(advanceTo, t-.001);
      before = await page.evaluate(planeSample);
    }
    await page.evaluate(advanceTo,t);
    const plane = await page.evaluate(planeSample);
    assert.ok(plane.visible.length && plane.radius>0);
    assert.equal(plane.trip.start,flight.start);
    if (unloading) {
      assert.equal(plane.eta,0);
      const {x,y,z} = flight.stand;
      assert.ok(Math.hypot(plane.position[0]-x,plane.position[1]-y,plane.position[2]-z)<.01);
      assert.equal(plane.civic-before.civic,8);
    } else {
      assert.ok(plane.eta>0 && plane.position[1]>flight.stand.y);
    }
    const camera = await page.evaluate(placeCamera,{...plane,rect});
    await capture(name);
    aircraft.push({name,phase,...plane,camera});
  }
  return {construction,aircraft,site,flight};
}
