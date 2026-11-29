import * as THREE from 'three';

// The integer lattice wraps at a power-of-two period in both axes. Reuse
// it so building cloud/foam fields costs only filtered array reads.
const SIDE = 256;
const lattice = new Float32Array(SIDE * SIDE);
let state = 78497825;
for (let i = 0; i < lattice.length; i++) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  lattice[i] = state / 4294967296;
}
export function tileNoise(u, v, period) {
  const x = u * period, y = v * period;
  const i = Math.floor(x), j = Math.floor(y);
  const mask = period - 1;
  const x0 = i & mask, x1 = (i + 1) & mask;
  const y0 = (j & mask) * SIDE, y1 = ((j + 1) & mask) * SIDE;
  const a = x - i, b = y - j;
  const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
  const top = lattice[y0 + x0] * (1 - s) + lattice[y0 + x1] * s;
  const bottom = lattice[y1 + x0] * (1 - s) + lattice[y1 + x1] * s;
  return top * (1 - t) + bottom * t;
}

export function repeatingTexture(data, size, format) {
  const texture = new THREE.DataTexture(data, size, size, format);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
