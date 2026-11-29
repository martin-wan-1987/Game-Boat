/**
 * ocean.js — the sea surface.
 *
 * A single, crack-free, graded grid centred on the ship: cells are ~1.8 m
 * near the player and grow to ~50 m at the horizon, so we get detail where it
 * matters and a horizon that reaches 12 km without a million vertices.
 *
 * The vertex shader calls the *same* Gerstner code the buoyancy solver uses,
 * so what you see is literally what the ship is floating on.
 */
import * as THREE from 'three';
import { glslWaves, applyWaveUniforms } from './waves.js';
import { cloudGLSL } from './atmosphere.js';
import { repeatingTexture, tileNoise } from './sea-texture.js';
import {searchlightGLSL} from './searchlights.js';
import {solidWaterGLSL} from './solid-water.js';
import {islandGLSL} from './islands.js';

/* ------------------------------------------------------------------ *
 * Procedural textures
 * ------------------------------------------------------------------ */
/** Mean slope in RG and its second moment in B. Hardware mip filtering
 * gives both the resolved normal and the subpixel slope variance. */
export function makeRippleNormalTexture(size = 256) {
  const sx = new Float32Array(size * size), sy = new Float32Array(size * size);
  const angleStep = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < 32; i++) {
    const frequency = 2.7 * Math.pow(14, i / 31);
    const angle = Math.sin(i * angleStep) * 1.22;
    const kx = Math.round(frequency * Math.cos(angle)), ky = Math.round(frequency * Math.sin(angle));
    const gain = .058 / Math.sqrt(1 + frequency / 12) / Math.hypot(kx, ky);
    const phase = new Float32Array(size);
    for (let j = 0; j < size; j++) phase[j] = Math.cos(j * Math.PI * 2 / size + i * angleStep);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const idx = x + y * size, p = phase[((kx * x + ky * y) % size + size) % size];
      sx[idx] += kx * gain * p;
      sy[idx] += ky * gain * p;
    }
  }
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < sx.length; i++) {
    data[4 * i] = 127.5 * (1 + sx[i]);
    data[4 * i + 1] = 127.5 * (1 + sy[i]);
    data[4 * i + 2] = 255 * (sx[i] * sx[i] + sy[i] * sy[i]);
    data[4 * i + 3] = 255;
  }
  return repeatingTexture(new Uint8Array(data.buffer), size, THREE.RGBAFormat);
}

/** Periodic ridged noise stretches films around bubbles. Alpha stays
 * continuous for hull wakes and shoreline wash. */
export function makeFoamTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size, v = (y + .5) / size;
    const px = u + .11 * tileNoise(u, v, 4), py = v + .10 * tileNoise(u + .31, v, 4);
    const body = tileNoise(px, py, 8);
    const filament = Math.exp(-13 * Math.abs(body - .45));
    const bubbles = tileNoise(px + .21, py + .13, 32);
    const k = (x + y * size) * 4;
    data[k] = data[k + 1] = data[k + 2] = 255;
    data[k + 3] = 255 * (.10 + .42 * body + .35 * filament + .13 * bubbles);
  }
  return repeatingTexture(data, size, THREE.RGBAFormat);
}

/* ------------------------------------------------------------------ *
 * Graded grid
 * ------------------------------------------------------------------ */
function buildGrid(extent, seg, grade) {
  const n = seg + 1;
  const pos = new Float32Array(n * n * 3);
  const remap = (u) => (Math.sinh(grade * u) / Math.sinh(grade)) * extent;
  for (let j = 0; j < n; j++) {
    const v = remap((j / seg) * 2 - 1);
    for (let i = 0; i < n; i++) {
      const u = remap((i / seg) * 2 - 1);
      const k = (j * n + i) * 3;
      pos[k] = u; pos[k + 1] = 0; pos[k + 2] = v;
    }
  }
  const idx = new Uint32Array(seg * seg * 6);
  let p = 0;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b;
      idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), extent * 1.5);
  return g;
}

/* ------------------------------------------------------------------ *
 * Ocean
 * ------------------------------------------------------------------ */
export class Ocean {
  /**
   * @param {object} opts
   * @param {object} opts.waveUniforms shared wave uniform block
   */
  constructor({ waveUniforms,searchlightUniforms,solidWater, extent = 12000, seg = 384, grade = 5.2, quality = 'high' }) {
    this.extent = extent;
    this.seg = seg;
    this.grade = grade;

    const ripple = makeRippleNormalTexture(256);
    const foamTex = makeFoamTexture(256);
    ripple.repeat.set(1, 1);
    this.rippleTex = ripple;
    this.foamTex = foamTex;

    this.uniforms = Object.assign({}, waveUniforms,searchlightUniforms,solidWater.uniforms, {
      uOffset:      { value: new THREE.Vector2() },
      uEnvMap:      { value: null },
      uReflection:  { value: null },
      uReflectionMatrix: { value: new THREE.Matrix4() },
      uSunDir:      { value: new THREE.Vector3(0, 1, 0) },
      uSunColor:    { value: new THREE.Color(1, 0.95, 0.85) },
      uSunStrength: { value: 2.9 },
      uDeepColor:   { value: new THREE.Color(0x10404c) },
      uShallowColor:{ value: new THREE.Color(0x2a6970) },
      uSSSColor:    { value: new THREE.Color(0x48a69c) },
      uFoamColor:   { value: new THREE.Color(0xe6f0f5) },
      uFogColor:    { value: new THREE.Color(0x9fb3c4) },
      uFogDensity:  { value: 0.000115 },
      uRippleNrm:   { value: ripple },
      uFoamTex:     { value: foamTex },
      uRippleAmt:   { value: 1.0 },
      uExposure:    { value: 1.0 },
    });

    const geo = buildGrid(extent, seg, grade);
    // finest cell size — used to snap the grid so vertices never swim
    this.finestCell = (Math.sinh(grade / seg) / Math.sinh(grade)) * extent;

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        ${glslWaves()}
        uniform vec2 uOffset;
        varying vec3  vWorld;
        varying vec3  vNrm;
        varying float vFoam;
        varying float vHeight;
        varying float vDist;

        void main() {
          vec2 wp = position.xz + uOffset;
          WaveSample s = sampleWaves(wp);
          vec3 worldPos = vec3(s.pos.x, s.pos.y, s.pos.z);

          vWorld  = worldPos;
          vNrm    = s.nrm;
          vHeight = s.pos.y;
          vDist   = distance(worldPos, cameraPosition);

          // Whitecaps follow compression / breaking, not world elevation.
          // A 30 m long swell can have a gentle face with no white water.
          float j = s.jac;
          float fold = 1.0 - smoothstep(0.63, 0.86, j);
          // Vertical packets add slope and velocity without compressing the
          // horizontal map. Their rising front breaks before the lee face.
          float front = smoothstep(0.32, 0.79, length(s.nrm.xz)) * smoothstep(0.2, 4.5, s.vel.y);
          vFoam = max(fold, front);

          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        ${cloudGLSL()}
        ${searchlightGLSL(searchlightUniforms.uSearchPosition.value.length)}
        ${solidWaterGLSL(solidWater.maxEdges,solidWater.maxActors)}
        ${islandGLSL()}

        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uDeepColor;
        uniform vec3  uShallowColor;
        uniform vec3  uSSSColor;
        uniform vec3  uFoamColor;
        uniform vec3  uFogColor;
        uniform float uFogDensity;
        uniform float uTime;
        uniform float uRippleAmt;
        uniform float uExposure;
        uniform float uSunStrength;
        uniform mat4 uReflectionMatrix;
        uniform sampler2D uReflection;
        uniform samplerCube uEnvMap;
        uniform sampler2D   uRippleNrm;
        uniform sampler2D   uFoamTex;

        varying vec3  vWorld;
        varying vec3  vNrm;
        varying float vFoam;
        varying float vHeight;
        varying float vDist;

        void main() {
          if(solidWater(vWorld)||islandWater(vWorld.xz))discard;
          vec3 V = normalize(cameraPosition - vWorld);
          float dist = vDist;

          // ---- fine capillary ripples -----------------------------------
          vec3 gN = normalize(vNrm);
          float fade = 1.0 - smoothstep(390.0, 3200.0, dist);
          // Rotate both coordinates and gradients. Coarse slopes deform
          // the secondary footprint into irregular wind rows.
          mat2 across = mat2(.868, -.496, .496, .868);
          mat2 crossWind = mat2(.526, .851, -.851, .526);
          vec2 uv = vWorld.xz;
          vec3 swell = texture2D(uRippleNrm, uv * .017 + vec2(-.0030, .0011) * uTime).rgb;
          vec2 s1 = swell.rg * 2.0 - 1.0;
          vec3 chop = texture2D(uRippleNrm, across * uv * .071 + .08 * s1 + vec2(-.011, .003) * uTime).rgb;
          vec3 ripple = texture2D(uRippleNrm, crossWind * uv * .24 + vec2(.014, -.019) * uTime).rgb;
          vec2 s2 = (chop.rg * 2.0 - 1.0) * across;
          vec2 s3 = (ripple.rg * 2.0 - 1.0) * crossWind;
          vec2 slope = (.70 * s1 + .43 * s2 + .22 * s3) * uRippleAmt * fade;
          vec3 N = normalize(gN + vec3(slope.x, 0.0, slope.y) * gN.y);
          float variance = max(0.0, .49 * (swell.b - dot(s1,s1))
            + .185 * (chop.b - dot(s2,s2)) + .048 * (ripple.b - dot(s3,s3)));

          float sun = cloudTransmission(vWorld, uSunDir);
          float crest = smoothstep(-1.6, 3.8, vHeight);
          vec3 body = mix(uDeepColor, uShallowColor, crest * .54);
          body *= (.62 + .38 * sun) * (1.0 - .79 * uNight);

          // Sky follows the reflected ray. The planar target contains solid
          // objects over transparent black and contributes their silhouettes.
          vec3 R = reflect(-V, N);
          R.y = abs(R.y);
          vec3 sky = textureCube(uEnvMap, R).rgb;
          sky = mix(sky, uFogColor, .32 * (1.0 - smoothstep(.02, .45, R.y)));
          sky = mix(sky, vec3(.022, .036, .065), uNight);
          vec4 cloud = cloudSky(vWorld, R, uSunDir);
          sky = mix(sky, cloud.rgb, cloud.a);
          vec4 reflected = uReflectionMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
          vec2 reflectionUV = reflected.xy / reflected.w + N.xz * .031 * fade;
          vec2 edge = min(reflectionUV, 1.0 - reflectionUV);
          float inside = smoothstep(.0, .035, min(edge.x,edge.y)) * step(0.0, reflected.w);
          vec4 geometry = texture2D(uReflection, clamp(reflectionUV, .001, .999));
          sky = sky * (1.0 - geometry.a * inside) + geometry.rgb * inside;

          float nv = clamp(dot(N, V), .001, 1.0);
          float fres = .0204 + .9796 * pow(1.0 - nv, 5.0);
          vec3 col = mix(body, sky, fres);

          // Integrate unresolved texture and geometric slope variance.
          // Sunlight enters only through the direct GGX term.
          vec3 dNx = dFdx(N), dNy = dFdy(N);
          vec3 H = normalize(uSunDir + V);
          float nh = max(dot(N, H), 0.0), nl = max(dot(N, uSunDir), .0);
          float alpha2 = .0013 + .52 * variance + .10 * (dot(dNx,dNx) + dot(dNy,dNy)) + .018 * (1.0 - fade);
          float denominator = nh * nh * (alpha2 - 1.0) + 1.0;
          float distribution = alpha2 / (3.14159265 * denominator * denominator);
          float smith = .5 / max(.001, nl * sqrt(nv * nv * (1.0 - alpha2) + alpha2)
                                + nv * sqrt(nl * nl * (1.0 - alpha2) + alpha2));
          float fSun = .0204 + .9796 * pow(1.0 - max(dot(V, H), .0), 5.0);
          col += uSunColor * uSunStrength * sun * nl * distribution * smith * fSun;
          col += searchSurface(vWorld,N,V);

          float facingLight = max(dot(-V, uSunDir), 0.0);
          float transmitted = crest * facingLight * facingLight * (.32 + .68 * sun);
          col += uSSSColor * transmitted * .41 * (1.0 - .95 * uNight);

          vec2 drift = vec2(-.11, .036) * uTime;
          float sheet = texture2D(uFoamTex, (uv + drift) * .035).a;
          float lace = texture2D(uFoamTex, across * uv * .13 - drift * .027).a;
          float foam = smoothstep(.10, .62, vFoam - (1.0 - sheet) * .38);
          float coverage = foam * mix(.42, .96, smoothstep(.29, .72, lace + .15 * foam));
          vec3 foamLight = uFoamColor * (.28 + .40 * sun + .22 * nl) * (1.0 - .78 * uNight);
          col = mix(col, foamLight, coverage);

          // ---- distance fade / fog -------------------------------------
          float f = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
          f = clamp(f, 0.0, 1.0);
          col = mix(col, uFogColor, f);

          gl_FragColor = vec4(col * uExposure, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    this.mesh.matrixAutoUpdate = false;
  }

  setEnvMap(tex) { this.uniforms.uEnvMap.value = tex; }
  setClouds(clouds) { Object.assign(this.uniforms,clouds.uniforms); }
  setReflection(texture, matrix) {
    this.uniforms.uReflection.value = texture;
    this.uniforms.uReflectionMatrix.value = matrix;
  }
  setSun(dir, color) {
    this.uniforms.uSunDir.value.copy(dir);
    this.uniforms.uSunColor.value.copy(color);
  }
  setFog(color, density) {
    this.uniforms.uFogColor.value.copy(color);
    this.uniforms.uFogDensity.value = density;
  }

  update(time, shipPos, waveField) {
    applyWaveUniforms(this.uniforms, waveField);
    this.uniforms.uTime.value = time;
    this.uniforms.uCamDist.value = this._camDist || 0;
    // The graded grid is centred on the SHIP, not the camera: the finest
    // cells (~1.2-1.6 m) then always sit exactly where the hull meets the
    // water, so steep waves never slice through the ship side between
    // coarse vertices — the "water clipping into the hull" artefact. With a
    // camera-centred grid, orbiting put the ship 600 m out in 5-10 m cells.
    // Snapping to whole cells keeps the vertices static in world space.
    const c = this.finestCell * 4;
    this.uniforms.uOffset.value.set(
      Math.round(shipPos.x / c) * c,
      Math.round(shipPos.z / c) * c,
    );
  }

  /** Per-frame camera distance, used for the short-wave LOD fade. */
  setCamDist(d) { this._camDist = d; }

  /** Swap in a coarser grid (quality governor). Same maths, fewer cells. */
  rebuild(seg) {
    if (seg >= this.seg) return;
    this.seg = seg;
    this.mesh.geometry.dispose();
    this.mesh.geometry = buildGrid(this.extent, seg, this.grade);
    this.finestCell = (Math.sinh(this.grade / seg) / Math.sinh(this.grade)) * this.extent;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.rippleTex.dispose();
    this.foamTex.dispose();
  }
}
