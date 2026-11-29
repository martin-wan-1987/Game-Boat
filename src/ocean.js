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
import {OceanGrid} from './ocean-grid.js';
import { reflectionGLSL } from './water-reflection.js';
import { glslWaves, applyWaveUniforms } from './waves.js';
import { cloudGLSL } from './atmosphere.js';
import { repeatingTexture, tileNoise } from './sea-texture.js';
import {searchlightGLSL} from './searchlights.js';
import {solidWaterGLSL} from './solid-water.js';
import {islandGLSL} from './islands.js';
import {waterOptics, waterShadowVertex} from './water-optics.js';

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

    this.uniforms = Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.lights), waveUniforms,searchlightUniforms,solidWater.uniforms, {
      uOffset:      { value: new THREE.Vector2() },
      uEnvMap:      { value: null },
      uSunDir:      { value: new THREE.Vector3(0, 1, 0) },
      uSunColor:    { value: new THREE.Color(1, 0.95, 0.85) },
      uSunStrength: { value: 2.9 },
      uDeepColor:   { value: new THREE.Color(0x18505b) },
      uSSSColor:    { value: new THREE.Color(0x48a69c) },
      uFoamColor:   { value: new THREE.Color(0xe6f0f5) },
      uFogColor:    { value: new THREE.Color(0x9fb3c4) },
      uFogDensity:  { value: 0.000115 },
      uRippleNrm:   { value: ripple },
      uFoamTex:     { value: foamTex },
      uRippleAmt:   { value: 1.0 },
      uExposure:    { value: 1.0 },
    });

    const geo = new OceanGrid(extent, seg, grade);

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      lights: true,
      vertexShader: /* glsl */`
        ${waterShadowVertex}
        ${glslWaves()}
        uniform vec2 uOffset;
        attribute vec2 cellSpan;
        varying vec3  vWorld;
        varying vec3  vNrm;
        varying float vSlopePower;
        varying float vFoam;
        varying float vDist;

        void main() {
          vec2 wp = position.xz + uOffset;
          WaveSample s = sampleWaves(wp, cellSpan, vSlopePower);
          vec3 worldPos = vec3(s.pos.x, s.pos.y, s.pos.z);

          vWorld  = worldPos;
          projectWaterShadow(worldPos);
          vNrm    = s.nrm;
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
        ${waterOptics}
        ${cloudGLSL()}
        ${searchlightGLSL(searchlightUniforms.uSearchPosition.value.length)}
        ${solidWaterGLSL(solidWater.maxEdges,solidWater.maxActors)}
        ${islandGLSL()}

        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uDeepColor;
        uniform vec3  uSSSColor;
        uniform vec3  uFoamColor;
        uniform vec3  uFogColor;
        uniform float uFogDensity;
        uniform float uTime;
        uniform float uRippleAmt;
        uniform float uExposure;
        uniform float uSunStrength;
        ${reflectionGLSL}
        uniform samplerCube uEnvMap;
        uniform sampler2D   uRippleNrm;
        uniform sampler2D   uFoamTex;

        varying vec3  vWorld;
        varying vec3  vNrm;
        varying float vSlopePower;
        varying float vFoam;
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
          vec3 gains = vec3(.70, .43, .22) * uRippleAmt;
          vec2 slope = (gains.x * s1 + gains.y * s2 + gains.z * s3) * fade;
          vec3 N = normalize(gN - vec3(slope.x, 0.0, slope.y) * gN.y);
          float variance = dot(gains * gains, vec3(unresolvedSlope(swell, fade),
            unresolvedSlope(chop, fade), unresolvedSlope(ripple, fade)));
          float alpha2 = waterAlphaSquared(N, variance + vSlopePower);

          float sun = cloudTransmission(vWorld, uSunDir) * waterSunVisibility();
          vec3 body = uDeepColor * (.62 + .38 * sun) * (1.0 - .79 * uNight);

          // Sky follows the reflected ray. The planar target contains solid
          // objects over transparent black and contributes their silhouettes.
          vec3 R = reflect(-V, N);
          vec3 sky = textureCube(uEnvMap, R).rgb;
          sky = mix(sky, uFogColor, .32 * (1.0 - smoothstep(.02, .45, R.y)));
          sky = mix(sky, vec3(.022, .036, .065), uNight);
          vec4 cloud = cloudSky(vWorld, R, uSunDir);
          sky = mix(sky, cloud.rgb, cloud.a);
          sky = mix(body, sky, skyFraction(R, alpha2));
          vec4 geometry = reflectedGeometry(vWorld, N, R);
          sky = sky * (1.0 - geometry.a) + geometry.rgb;

          float fres = waterFresnel(dot(N, V));
          vec3 col = mix(body, sky, fres);

          float nl = max(dot(N, uSunDir), .0);
          col += uSunColor * uSunStrength * sun * waterSunGlint(N, V, uSunDir, alpha2);
          float lampIlluminance = 0.;
          for(int i=0; i<${searchlightUniforms.uSearchPosition.value.length}; i++) {
            if(uSearchPosition[i].w>0.) {
              vec3 toLamp;
              float irradiance = searchIrradiance(i, vWorld, toLamp);
              float glint = waterSunGlint(N, V, toLamp, alpha2);
              lampIlluminance += irradiance * max(dot(N, toLamp), 0.);
              col += uSearchColour * irradiance * glint;
            }
          }
          // Diffuse volume return and white foam intercept the same light.
          vec3 lampDiffuse = uSearchColour * (lampIlluminance / 3.14159265);
          col += uDeepColor * (1. - fres) * lampDiffuse;

          float facingLight = max(dot(-V, uSunDir), 0.0);
          // A backlit wave face can scatter light towards the camera. An
          // elevated patch of otherwise level deep water has the same colour.
          float backSlope = max(0., -dot(gN.xz, uSunDir.xz));
          float transmitted = backSlope * facingLight * facingLight * sun;
          col += uSSSColor * transmitted * (1.0 - fres) * (1.0 - .95 * uNight);

          vec2 drift = vec2(-.11, .036) * uTime;
          float sheet = texture2D(uFoamTex, (uv + drift) * .035).a;
          float lace = texture2D(uFoamTex, across * uv * .13 - drift * .027).a;
          float foam = smoothstep(.10, .62, vFoam - (1.0 - sheet) * .38);
          float coverage = foam * mix(.42, .96, smoothstep(.29, .72, lace + .15 * foam));
          vec3 foamLight = uFoamColor * (.28 + (.40 + .22 * nl) * sun) * (1.0 - .78 * uNight);
          foamLight += uFoamColor * lampDiffuse;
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
    this.mesh.onBeforeRender = (_renderer,_scene,camera,geometry) => geometry.select(camera,this.uniforms);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    this.mesh.matrixAutoUpdate = false;
  }

  get finestCell() { return this.mesh.geometry.finestCell; }

  setEnvMap(tex) { this.uniforms.uEnvMap.value = tex; }
  setClouds(clouds) { Object.assign(this.uniforms,clouds.uniforms); }
  setReflection(reflection) { Object.assign(this.uniforms,reflection.uniforms); }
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
    const c = this.mesh.geometry.snapStep;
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
    this.mesh.geometry = new OceanGrid(this.extent, seg, this.grade);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.rippleTex.dispose();
    this.foamTex.dispose();
  }
}
