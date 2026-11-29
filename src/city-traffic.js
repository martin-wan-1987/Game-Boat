import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {SECTOR_COUNT} from './city-coast.js';
import {RESPONSE_BAY, TRAFFIC_LANE, responseAngle} from './city-parcels.js';
import {createCommuterPlane, updateCommuterPlane} from './city-airport.js';

const TAU = Math.PI * 2;
const trafficOrder = ['sedan','van','sedan','sedan','van','sedan','sedan','van'];
const {smoothstep, clamp} = THREE.MathUtils;
const frame = new THREE.Object3D();
frame.rotation.order = 'YXZ';
const bodyPaint = new THREE.MeshLambertMaterial({vertexColors: true});
const shapes = {
  box: new THREE.BoxGeometry(1, 1, 1),
  oval: new THREE.SphereGeometry(.5, 12, 8),
  tube: new THREE.CylinderGeometry(.5, .5, 1, 10),
  taper: new THREE.CylinderGeometry(.16, .5, 1, 10),
};
const ink = 0x29363b, glass = 0x437889, ivory = 0xe8e8dc, steel = 0xa7b5b4, orange = 0xe07938;

// A moving body has one geometry and one material, including windows, markings and wheels.
function paintedModel(build) {
  const pieces = [];
  const add = (shape, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) => {
    const source = shapes[shape] ?? shape;
    const g = source.index ? source.toNonIndexed() : source.clone();
    frame.position.set(x, y, z);
    frame.rotation.set(rx, ry, rz, 'YXZ');
    frame.scale.set(w, h, d);
    frame.updateMatrix();
    g.applyMatrix4(frame.matrix);
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(g);
  };
  build(add);
  const geometry = mergeGeometries(pieces);
  geometry.computeBoundingSphere();
  for (const piece of pieces) piece.dispose();
  return geometry;
}

function helicopter() {
  const fuselage = paintedModel(add => {
    add('oval', ivory, 0, 2.25, 0, 3.35, 3.05, 7.2);
    add('oval', glass, 0, 2.62, 1.98, 3.24, 2.23, 3.9);
    add('oval', orange, 0, 1.52, 1.54, 3.0, 1.18, 4.96);
    for (const s of [-1, 1]) {
      add('box', glass, s*1.57, 2.69, -.40, .10, .93, 1.43);
      add('box', steel, s*1.05, .61, 1.3, .14, .98, .16, 0, 0, s*.29);
      add('box', steel, s*1.05, .61, -1.43, .14, .98, .16, 0, 0, s*.29);
      add('box', ink, s*1.22, .105, .25, .19, .21, 5.0);
      add('box', ink, s*1.22, .27, 2.92, .19, .20, .66, -.42);
    }
    add('taper', ivory, 0, 2.50, -4.91, 1.38, 5.6, 1.24, -1.44);
    add('box', orange, 0, 3.70, -7.41, .18, 2.52, .96, -.31);
    add('box', orange, 0, 2.79, -6.26, 3.50, .15, .78);
    add('oval', steel, 0, 3.58, -.60, 1.86, 1.23, 3.60);
    add('tube', ink, 0, 4.31, -.34, .23, .98, .23);
  });
  const body = new THREE.Mesh(fuselage, bodyPaint);
  body.name = '空运直升机';
  const rotor = new THREE.Mesh(paintedModel(add => {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      add('box', ink, 3.85*Math.sin(a), 0, 3.85*Math.cos(a), .43, .082, 7.25, 0, a);
      add('box', 0xffce61, 7.25*Math.sin(a), .006, 7.25*Math.cos(a), .43, .096, .48, 0, a);
    }
  }), bodyPaint);
  rotor.name = '主旋翼';
  rotor.position.set(0, 4.76, -.34);
  const tailRotor = new THREE.Mesh(paintedModel(add => {
    add('box', ink, 0, 0, 0, .12, 2.22, .17);
    add('box', ivory, 0, 0, 0, .12, .17, 2.22);
  }), bodyPaint);
  tailRotor.position.set(.24, 3.67, -7.48);
  body.add(rotor, tailRotor);
  return {body, rotor, tailRotor};
}

function supplyBoat() {
  const outline = new THREE.Shape();
  outline.moveTo(-2.75, 10.4);
  outline.lineTo(-3.08, 6.6);
  outline.lineTo(-3.04, -5.5);
  outline.quadraticCurveTo(-2.37, -10.3, 0, -12);
  outline.quadraticCurveTo(2.37, -10.3, 3.04, -5.5);
  outline.lineTo(3.08, 6.6);
  outline.lineTo(2.75, 10.4);
  outline.closePath();
  const hull = new THREE.ExtrudeGeometry(outline, {depth:2.28, bevelEnabled:true,
    bevelSize:.54, bevelThickness:.65, bevelSegments:1, curveSegments:5});
  const geometry = paintedModel(add => {
    add(hull, 0x245564, 0, -1.65, 0, 1, 1, 1, -Math.PI/2);
    add('box', 0xad9371, 0, 1.35, -.60, 5.60, .17, 18.6);
    add('box', ivory, 0, 2.87, -6.82, 5.15, 2.91, 5.27);
    add('box', glass, 0, 4.54, -6.77, 5.44, .89, 4.15);
    add('box', ivory, 0, 5.13, -6.77, 5.81, .31, 4.62);
    add('tube', orange, -.55, 5.75, -8.1, .99, 1.25, .99);
    add('tube', ink, -.55, 6.39, -8.1, 1.00, .29, 1.00);
    add('tube', steel, .58, 6.98, -6.16, .20, 3.62, .20);
    add('box', ivory, .58, 8.58, -6.16, 1.72, .14, .24);
    for (const [i, color] of [0xb25943, 0x9baba1, 0xdca457, 0x497b78].entries()) {
      const x = i%2===0 ? -1.35 : 1.35, z = -.85 + 5.45*Math.floor(i/2);
      add('box', color, x, 2.59, z, 2.35, 2.34, 5.04);
      for (const rib of [-1, 0, 1]) add('box', color, x, 3.81, z+1.35*rib, 2.24, .16, .18);
    }
    for (const side of [-1, 1]) {
      for (const z of [-7.8, -2.2, 3.4]) add('oval', ink, side*3.36, .77, z, .52, .95, 1.01);
      add('box', steel, side*1.62, 1.45, 8.14, .25, .60, .25);
    }
  });
  hull.dispose();
  const body = new THREE.Mesh(geometry, bodyPaint);
  body.name = '港口补给船';
  return body;
}

function roadVehicle(type, paint) {
  const compact = type === 'sedan' || type === 'police';
  const length = compact ? 4.65 : type === 'fire' ? 6.90 : 5.62;
  const width = compact ? 1.78 : 1.93;
  return paintedModel(add => {
    add('box', ink, 0, .40, 0, width*.9, .41, length*.91);
    add('box', paint, 0, .89, 0, width, .78, length);
    for (const side of [-1, 1]) {
      for (const axle of [-1, 1])
        add('tube', ink, side*width*.48, .42, axle*length*.323, .84, .19, .84, 0, 0, Math.PI/2);
      add('box', 0xffdd97, side*width*.33, .97, length*.503, .41, .16, .06);
      add('box', 0xad3729, side*width*.36, .93, -length*.503, .28, .18, .06);
    }
    const cabZ = compact ? -.15 : length*.30, cabDepth = compact ? 2.48 : 1.52;
    add('box', glass, 0, 1.50, cabZ, width*.88, .77, cabDepth);
    add('box', paint, 0, 1.94, cabZ-.04, width*.90, .17, cabDepth*.83);
    if (!compact) {
      add('box', paint, 0, 1.70, -length*.142, width*.98, 1.84, length*.67);
      add('box', ivory, 0, 2.66, -length*.142, width, .13, length*.68);
    }
    if (type === 'fire') {
      for (const x of [-.45, .45]) add('box', steel, x, 2.87, -.76, .13, .18, 4.65);
      for (let j = -3; j <= 3; j++) add('box', steel, 0, 2.84, -.74+j*.62, .91, .14, .09);
      for (const side of [-1, 1]) add('box', steel, side*width*.49, 1.61, -.92, .08, 1.09, 3.17);
    }
    if (type === 'ambulance') {
      // Roof marking remains legible when viewed from the observation camera.
      add('box', 0x1c857f, 0, 2.748, -.61, .42, .03, 1.52);
      add('box', 0x1c857f, 0, 2.75, -.61, 1.33, .03, .43);
      for (const side of [-1, 1]) add('box', 0x247e81, side*width*.50, 1.25, -.60, .04, .26, 3.75);
    }
    if (type === 'police') {
      for (const side of [-1, 1]) add('box', 0x244c7a, side*width*.506, .93, .03, .04, .42, 3.79);
    }
    if (['fire','ambulance','police'].includes(type)) {
      for (const s of [-1, 1]) add('box', s===1 ? 0x467fd5 : 0xbf4334, s*.30, 2.09, cabZ, .58, .16, .30);
    }
  });
}

function instances(group, name, geometry, count) {
  const mesh = new THREE.InstancedMesh(geometry, bodyPaint, count);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Road vehicles change position around the whole island every frame.
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

function roadPose(landscape, angle, lane, turn) {
  const p = landscape.roadPoint(angle,lane), next = landscape.roadPoint(angle+.001,lane);
  const dx = next.x-p.x, dz = next.z-p.z, heading = Math.atan2(dx,dz);
  const grade = Math.atan2(next.y-p.y, Math.hypot(dx,dz));
  frame.position.set(p.x, p.y, p.z);
  frame.rotation.set(-grade*Math.cos(turn), heading+turn, 0, 'YXZ');
  frame.scale.set(1,1,1);
  frame.updateMatrix();
  return frame.matrix;
}

// One offshore circuit for both deliveries. Its inshore tangent lies alongside the
// quay, and its outward displacement never turns negative, including during docking.
function route(body, origin, phase, range, altitude, standOff=0) {
  const a = TAU * smoothstep(phase, 0, 1), sn = Math.sin(a), cs = Math.cos(a);
  const ahead = standOff + .5 * range * (1-cs), side = .32 * range * sn;
  const sinH = Math.sin(origin.heading), cosH = Math.cos(origin.heading);
  body.position.set(origin.x+ahead*sinH+side*cosH, origin.y+altitude, origin.z+ahead*cosH-side*sinH);
  body.rotation.y = origin.heading + Math.atan2(.32*cs, .5*sn);
}

export class CityTraffic {
  constructor(landscape, surfaceHeight) {
    this.surfaceHeight = surfaceHeight;
    this.landscape = landscape;
    this.group = new THREE.Group();
    this.group.name = '城市交通与应急服务';
    this.heli = helicopter();
    this.boat = supplyBoat();
    // Leave enough open water for the entire hull to turn clear of the fenders.
    this.boat.geometry.computeBoundingBox();
    const hull = this.boat.geometry.boundingBox;
    const halfLength = Math.max(-hull.min.z,hull.max.z), halfBeam = Math.max(-hull.min.x,hull.max.x);
    this.turnClearance = Math.hypot(halfLength,halfBeam) - halfBeam;
    this.plane = createCommuterPlane(paintedModel, bodyPaint);
    this.group.add(this.heli.body, this.boat, this.plane);
    this.cars = [
      ['sedan', '市区轿车', 0xc28b52],
      ['van', '城市客货车', 0x72939a],
    ].map(([type,name,paint]) => {
      const slots = trafficOrder.flatMap((model,index) => model===type ? [index] : []);
      return {slots, mesh:instances(this.group, name, roadVehicle(type,paint), slots.length*2)};
    });
    this.responders = [
      instances(this.group, '消防车', roadVehicle('fire', 0xbf4939), SECTOR_COUNT),
      instances(this.group, '救护车', roadVehicle('ambulance', ivory), SECTOR_COUNT),
      instances(this.group, '警车', roadVehicle('police', ivory), SECTOR_COUNT),
    ];
    const flare = new THREE.SphereGeometry(.47,8,6);
    this.beacons = this.responders.map((_, i) => {
      const mesh = new THREE.Mesh(flare, new THREE.MeshBasicMaterial({color:i===0 ? 0xff4d28 : 0x409dff}));
      this.group.add(mesh);
      return mesh;
    });
  }

  update(time, {air, sea, plane}, rescue) {
    const land = this.landscape;
    updateCommuterPlane(this.plane, land.runway, time, plane);
    const flight = clamp((time-air.start)/(air.arrival-air.start), 0, 1);
    const lift = smoothstep(flight, 0, .19) * (1-smoothstep(flight, .80, 1));
    // Fly to sea over a fixed seam between reclamation sectors so completing a
    // parcel cannot displace a helicopter already flying the circuit.
    const airport = land.airportPoint(), arc = TAU/SECTOR_COUNT;
    const bearing = Math.round(airport.heading/arc)*arc, shore = land.coastPoint(bearing);
    const offshore = (air.arrival-air.start)*7;
    const dx = shore.x+offshore*Math.sin(bearing)-airport.x;
    const dz = shore.z+offshore*Math.cos(bearing)-airport.z;
    route(this.heli.body, {...airport, heading:Math.atan2(dx,dz)},
      clamp((flight-.10)/.8,0,1), Math.hypot(dx,dz), 48*lift);
    this.heli.rotor.rotation.y = time*33;
    this.heli.tailRotor.rotation.x = time*50;

    const voyage = clamp((time-sea.start)/(sea.arrival-sea.start), 0, 1);
    // Leave and enter the berth sideways under thrusters. The propeller drives
    // the offshore circuit only after the stern has room to swing.
    const swingRoom = smoothstep(voyage,0,.14) * (1-smoothstep(voyage,.86,1));
    route(this.boat, land.dockPoint(), clamp((voyage-.14)/.72,0,1),
      (sea.arrival-sea.start)*3.15, 0, this.turnClearance*swingRoom);

    // Sample bow and stern at the same instant to follow both heave and pitch.
    const bowX = Math.sin(this.boat.rotation.y)*8, bowZ = Math.cos(this.boat.rotation.y)*8;
    const {x,z} = this.boat.position;
    const bow = this.surfaceHeight(x+bowX,z+bowZ), stern = this.surfaceHeight(x-bowX,z-bowZ);
    this.boat.position.y += (bow+stern)*.5;
    this.boat.rotation.order = 'YXZ';
    this.boat.rotation.x = -Math.atan2(bow-stern,16);

    // Both directions have fixed vehicle spacing; vans and cars interleave in each lane.
    for (const {slots,mesh} of this.cars) {
      for (let i = 0; i < mesh.count; i++) {
        const direction = i%2===0 ? 1 : -1;
        const slot = slots[Math.floor(i/2)];
        const angle = (slot+.3*direction)*TAU/trafficOrder.length + direction*time*.048;
        mesh.setMatrixAt(i, roadPose(land, angle, direction*TRAFFIC_LANE, direction===1 ? 0 : Math.PI));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    const elapsed = rescue ? clamp((time-rescue.start)/(rescue.end-rescue.start), 0, 1) : 0;
    for (const [kind, batch] of this.responders.entries()) {
      const beacon = this.beacons[kind];
      beacon.visible = false;
      for (let sector = 0; sector < SECTOR_COUNT; sector++) {
        const onCall = rescue && sector===rescue.sector && elapsed>0 && elapsed<1;
        const u = onCall ? clamp((elapsed-kind*.025)/(1-kind*.025),0,1) : 0;
        const progress = smoothstep(u,0,.37)-smoothstep(u,.75,1);
        // The crews park nose-out along their service lane. They reverse along
        // the same short apron on return, clear of the two through lanes.
        const angle = responseAngle(sector,kind-1,progress);
        batch.setMatrixAt(sector, roadPose(land,angle,RESPONSE_BAY.offset,Math.PI));
        if (onCall) {
          beacon.visible = Math.floor((time+kind*.12)*5)%2===0;
          beacon.position.copy(frame.position);
          beacon.position.y += kind===2 ? 2.3 : 2.95;
        }
      }
      batch.instanceMatrix.needsUpdate = true;
    }
  }
}
