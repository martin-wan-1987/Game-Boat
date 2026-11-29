import {SECTOR_COUNT, wallHeight} from './city-landscape.js';

const TAU = 2 * Math.PI;
const arc = TAU / SECTOR_COUNT;
const compass = ['北','东北','东','东南','南','西南','西','西北'];
const incomingSpeed = 30, reflectedSpeed = 20, runoffSpeed = 8;
const wakeLifetime = 28;
const overtopping = (height,crown) => Math.max(0,height-crown);
export const runoffReach = excess => excess * 9;

function ease(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

// A finite crest followed by a longer falling limb. Its maximum is exactly one.
function incidentPulse(t) {
  return t < 0 ? ease(1 + t / 1.05) : 1 - ease(t / 2.65);
}

// Reflection and overflow both start at the wall and propagate causally from contact.
function releasePulse(t) {
  return t < .75 ? ease(t / .75) : 1 - ease((t - .75) / 3.8);
}

function nextWave(previousImpact) {
  const sector = Math.floor(Math.random() * SECTOR_COUNT);
  const bearing = (sector + .27 + .46 * Math.random()) * arc;
  return {
    sector, bearing, dx: -Math.sin(bearing), dz: -Math.cos(bearing),
    direction: compass[Math.round(bearing / TAU * compass.length) % compass.length],
    impact: previousImpact + 10 + Math.random() * 10, height: 7 + Math.random() * 10.5,
    start: previousImpact, crown: null,
  };
}

export class CityWaveField {
  reset(time) {
    this.time = time;
    this.waves = [nextWave(time)];
  }

  get incoming() { return this.waves.at(-1); }

  landfall(levels) {
    const wave = this.incoming;
    wave.crown = wallHeight(levels[wave.sector]);
    this.waves.push(nextWave(wave.impact));
    return {sector: wave.sector, height: wave.height, excess: overtopping(wave.height,wave.crown)};
  }

  advance(time) {
    this.time = time;
    while (this.waves[0].crown !== null && time - this.waves[0].impact > wakeLifetime) this.waves.shift();
  }

  // The warning, impact and rendering all describe a single finite wave packet.
  // It is widest offshore and tapers continuously to zero at both district ends.
  raysAt(angle, shoreRadius) {
    const normalized = ((angle % TAU) + TAU) % TAU;
    const rays = [];
    for (const wave of this.waves) {
      const delta = normalized - wave.bearing;
      const edge = (delta < 0 ? wave.sector : wave.sector + 1) * arc;
      const across = Math.abs(delta / (edge - wave.bearing));
      if (across >= 1) continue;
      const age = this.time - wave.impact;
      const height = wave.height * (1 - ease((across - .14) / .86));
      const crown = wave.crown;
      rays.push({
        age: age - .5 * shoreRadius * delta * delta / incomingSpeed,
        gain: ease((this.time - wave.start) / 2) * (1 - ease((age - wakeLifetime + 5) / 5)),
        height, crown, excess: crown === null ? 0 : overtopping(height,crown),
      });
    }
    return rays;
  }
}

export function seaSurge(ray, offshore) {
  const incident = ray.height * incidentPulse(ray.age + offshore / incomingSpeed);
  const reflected = ray.crown === null ? 0 : Math.min(ray.height, ray.crown) * .85
    * releasePulse(ray.age - offshore / reflectedSpeed) / (1 + offshore / 200);
  // The incident crest turns at the wall. Its two travelling limbs share the
  // contact maximum rather than stacking twice the incident head at the coping.
  return ray.gain * Math.max(incident, reflected);
}

export function runoffDepth(ray, inland, ridge) {
  if (ray.excess <= 0) return 0;
  const slopeLoss = inland / runoffReach(1);
  const released = ray.age - inland / runoffSpeed;
  const inlet = overtopping(ray.height * incidentPulse(released),ray.crown) * ease(released / .35);
  const available = Math.min(ray.excess - slopeLoss, ray.height - slopeLoss - ridge, inlet);
  return Math.max(0,available) * ray.gain;
}
