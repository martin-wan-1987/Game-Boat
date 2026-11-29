/** Verify that a real pinch or wheel zoom keeps the selected city site under the input. */
export async function testCityFocusTouch(page) {
  const checks = [];
  const original = await page.evaluate(() => {
    const {yaw, elevation, magnification, focus} = __game.city;
    return {yaw, elevation, magnification, focus: focus.toArray()};
  });

  async function touch(type, points = []) {
    await page.cdp('Input.dispatchTouchEvent', {
      type, touchPoints: points.map(({x, y}, i) => ({x, y, id: i + 1, radiusX: 1, radiusY: 1, force: 1})),
    });
    await page.waitForFunction(points => {
      const seen = [...__cityAuditInput.active.values()];
      return seen.length === points.length && points.every(p => seen.some(q => Math.hypot(p.x - q.x, p.y - q.y) < .75));
    }, points, {timeout: 6000});
  }

  try {
    const setup = await page.evaluate(async () => {
      const city = __game.city, land = city.landscape, finished = city.status.expansions;
      if (finished < 1) throw new Error('The focus test requires a completed reclamation.');
      const [{cityCoast, reclamationSector, SECTOR_COUNT}, {runwayPoint}] = await Promise.all([
        import(new URL('src/city-coast.js', document.baseURI).href),
        import(new URL('src/city-airport.js', document.baseURI).href),
      ]);
      const bearing = (reclamationSector(finished - 1) + .5) * 2 * Math.PI / SECTOR_COUNT;
      const radius = (cityCoast(finished - 1).radius(bearing) + cityCoast(finished).radius(bearing)) / 2;
      const x = radius * Math.sin(bearing), z = radius * Math.cos(bearing);
      const runway = land.runway, airport = runwayPoint(runway, runway.stand.along, runway.stand.cross);
      const sites = {
        airport: city.focus.clone().set(airport.x, airport.y, airport.z),
        reclamation: city.focus.clone().set(x, land.groundHeight(x, z), z),
      };
      const canvas = __game.renderer.domElement, rect = canvas.getBoundingClientRect();
      const safe = __viewport.rect, span = Math.min(safe.width, safe.height) / 12;
      const baseline = city.overviewFocus.clone(), startYaw = city.yaw;
      function project(point) {
        const p = point.clone().project(city.camera);
        return {x: rect.left + (1 + p.x) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2};
      }
      function anchorAt(site) {
        const eye = city.camera.position;
        return eye.clone().lerp(site, (baseline.y - eye.y) / (site.y - eye.y));
      }
      function stage(yaw) {
        city.focus.copy(baseline);
        city.yaw = yaw; city.elevation = 1.05; city.magnification = .72;
        city.positionCamera();
      }
      const onCanvas = (x, y) => __viewport.contains(x, y) && document.elementFromPoint(x, y) === canvas;
      function reachable(site) {
        const p = project(site), anchor = anchorAt(site);
        if (anchor.distanceTo(land.viewBounds.center) >= land.viewBounds.radius) return false;
        for (let i = -4; i <= 4; i++) if (!onCanvas(p.x + span * i / 4, p.y)) return false;
        // Reject sightlines through the mountain when choosing the shared observer position.
        const eye = city.camera.position, sample = eye.clone();
        const steps = Math.ceil(Math.hypot(site.x - eye.x, site.z - eye.z) / 12);
        for (let i = 1; i < steps; i++) {
          sample.lerpVectors(eye, site, i / steps);
          if (sample.y <= land.groundHeight(sample.x, sample.z)) return false;
        }
        return true;
      }
      let bestYaw, bestScore = 0;
      for (let i = 0; i < 24; i++) {
        const yaw = startYaw + i * 2 * Math.PI / 24;
        stage(yaw);
        if (!Object.values(sites).every(reachable)) continue;
        const a = project(sites.airport), b = project(sites.reclamation), center = project(baseline);
        const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const score = Math.min(distance(a, center), distance(b, center), distance(a, b) / 2);
        if (score > bestScore) { bestScore = score; bestYaw = yaw; }
      }
      if (bestScore < 10) throw new Error('No common, off-center airport and reclaimed-land view with space for two fingers.');
      stage(bestYaw);
      const anchors = Object.fromEntries(Object.entries(sites).map(([name, site]) => [name, anchorAt(site)]));
      const observer = new AbortController(), wheels = [];
      canvas.addEventListener('wheel', e => wheels.push({x: e.clientX, y: e.clientY, delta: e.deltaY, trusted: e.isTrusted}),
        {passive: true, signal: observer.signal});
      window.__cityFocusProbe = {
        observer, wheels, stage: () => stage(bestYaw),
        read(name) {
          const site = sites[name], anchor = anchors[name];
          return {
            world: site.toArray(), point: project(site), anchor: anchor.toArray(), anchorPoint: project(anchor),
            focus: city.focus.toArray(), focusDistance: city.focus.distanceTo(anchor),
            cameraDistance: city.camera.position.distanceTo(site), magnification: city.magnification,
            contacts: __game.input.contacts.size, wheels: wheels.length,
          };
        },
      };
      return {span, sites: Object.keys(sites)};
    });

    for (const site of setup.sites) for (const input of ['wheel', 'pinch']) {
      const before = await page.evaluate(site => { __cityFocusProbe.stage(); return __cityFocusProbe.read(site); }, site);
      const {x, y} = before.point;
      let observed;
      if (input === 'wheel') {
        await page.cdp('Input.dispatchMouseEvent', {type: 'mouseWheel', x, y, deltaX: 0, deltaY: -300});
        await page.waitForFunction(count => __cityFocusProbe.wheels.length > count, before.wheels, {timeout: 6000});
        observed = await page.evaluate(() => __cityFocusProbe.wheels.at(-1));
      } else {
        const fingers = r => [{x: x - r, y}, {x: x + r, y}];
        await touch('touchStart', fingers(setup.span / 2));
        for (let i = 1; i <= 8; i++) await touch('touchMove', fingers(setup.span * (.5 + i / 16)));
        observed = await page.evaluate(() => ({contacts: [...__game.input.contacts.values()]}));
        await touch('touchEnd');
      }
      const after = await page.evaluate(site => __cityFocusProbe.read(site), site);
      const drift = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
      const siteDrift = drift(before.point, after.point), anchorDrift = drift(before.anchorPoint, after.anchorPoint);
      const nativeInput = input === 'pinch' ? observed.contacts.length === 2
        : observed.trusted && observed.delta < 0 && drift(observed, before.point) < 1.5;
      // Allow event rounding and the two sequential PointerEvents in a single pinch frame.
      const pass = nativeInput && after.contacts === 0 && after.magnification < before.magnification * .85
        && after.cameraDistance < before.cameraDistance && after.focusDistance < before.focusDistance * .85
        && siteDrift < 4 && anchorDrift < 4;
      checks.push({name: site + '-focused-' + input, pass, evidence: {before, after, observed, siteDrift, anchorDrift}});
    }
  } catch (error) {
    checks.push({name: 'city-site-focus-input', pass: false, evidence: String(error)});
  } finally {
    try {
      if (await page.evaluate(() => __cityAuditInput.active.size > 0)) await touch('touchCancel');
    } finally {
      await page.evaluate(({yaw, elevation, magnification, focus}) => {
        window.__cityFocusProbe?.observer.abort();
        delete window.__cityFocusProbe;
        const city = __game.city;
        Object.assign(city, {yaw, elevation, magnification});
        city.focus.fromArray(focus); city.positionCamera();
      }, original);
    }
  }
  return {checks};
}
