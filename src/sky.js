/**
 * sky.js — physically based sky, sun, atmosphere, fog and environment map.
 * The same sky is baked into a cube map that the ocean shader uses for
 * reflections and that PBR materials use for image based lighting.
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CloudLayer } from './atmosphere.js';

const MOON = new THREE.Color(.48, .66, 1), OVERCAST = new THREE.Color(.28, .36, .44);
const NIGHT_FOG = new THREE.Color(.035, .055, .09);

export class SkySystem {
  constructor(renderer, scene, shadowSize = 2048) {
    this.renderer = renderer;
    this.scene = scene;

    // --- atmosphere -------------------------------------------------
    this.sky = new Sky();
    // Sky radiance and the directional sun share the scene's lighting scale.
    // Apply this before both the visible sky and the environment bake.
    this.sky.material.uniforms.skyRadiance = {value:.38};
    this.nightUniform={value:0};this.sky.material.uniforms.uNight=this.nightUniform;
    this.sky.material.uniforms.solarDisc = {value:1};
    this.sky.material.fragmentShader = 'uniform float skyRadiance,uNight,solarDisc;\n' +
      this.sky.material.fragmentShader.replace('* sundisk;', '* sundisk * solarDisc;').replace('gl_FragColor = vec4( retColor, 1.0 );',
        'gl_FragColor = vec4(mix(retColor * skyRadiance,vec3(.028,.044,.074),uNight),1.0);');
    this.sky.scale.setScalar(450000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.8;
    u.rayleigh.value = 2.2;
    u.mieCoefficient.value = 0.0028;
    u.mieDirectionalG.value = 0.82;

    this.sunElevation = 21;
    this.sunAzimuth = 225;
    scene.add(this.sky);

    // --- sun --------------------------------------------------------
    this.sunDir = new THREE.Vector3();
    // Strong, low-ish sun + little fill light = high contrast, long shadows.
    // This is what makes the ship read as a solid object instead of a flat
    // grey cut-out; the previous soft setup washed the horizon to white.
    this.sunLight = new THREE.DirectionalLight(0xffedd5, 4.3);
    this.sunLight.castShadow = true;
    const s = this.sunLight.shadow;
    // wired to the quality preset (the QUALITY.shadow tiers were previously
    // never applied — the map was hard-coded at 2048 on every tier)
    s.mapSize.set(shadowSize, shadowSize);
    s.camera.near = 1;
    s.camera.far = 1600;
    const d = 420;
    s.camera.left = -d; s.camera.right = d;
    s.camera.top = d;   s.camera.bottom = -d;
    // shadow-acne tuning for a mostly-flat megadeck at grazing sun:
    // under-biased shadows shimmer as square texel patches on the deck
    s.bias = -0.00035;
    s.normalBias = 1.4;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // ambient / bounce light from sky + sea. The GROUND colour is the sea
    // itself here — tinting it sea-green is what puts the characteristic
    // water bounce on the hull's underside and gallery structure, instead of
    // a generic dark void fill. Kept low: the Preetham sky outputs radiance
    // well above 1.0, so a "normal looking" fill washes materials out.
    this.hemi = new THREE.HemisphereLight(0xbfd8f0, 0x263e45, 0.40);
    scene.add(this.hemi);

    // --- fog --------------------------------------------------------
    // dense enough that the 12 km ocean edge is fully hidden at the horizon
    scene.fog = new THREE.FogExp2(0x9fb3c4, 0.000145);
    this.fogDensity = 0.000145;

    // --- environment map -------------------------------------------
    this.cubeRT = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.cubeCam = new THREE.CubeCamera(1, 500000, this.cubeRT);
    scene.add(this.cubeCam);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.clouds=new CloudLayer(this.sunDir,this.nightUniform);scene.add(this.clouds.mesh);
    this.setSun(this.sunElevation, this.sunAzimuth);
  }

  setSun(elevationDeg, azimuthDeg) {
    this.sunElevation = elevationDeg;
    this.sunAzimuth = azimuthDeg;
    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(900);
    this.sunLight.target.position.set(0, 0, 0);
    this.rebuildEnv();
  }

  /** Keep the shadow frustum centred on the player. */
  followTarget(pos) {
    this.sunLight.position.copy(this.sunDir).multiplyScalar(900).add(pos);
    this.sunLight.target.position.copy(pos);
    this.sunLight.target.updateMatrixWorld();
    this.cubeCam.position.copy(pos);
    this.clouds.mesh.position.copy(pos);
  }

  /** Bake the sky into a cube map (reflections) + PMREM (IBL). */
  rebuildEnv() {
    const s = this.scene;
    const prevFog = s.fog;
    const prevBg = s.background;

    // only the sky dome is visible while baking
    this.sky.visible = true;
    s.fog = null;
    s.background = null;
    // Sky irradiance only: directional sunlight is evaluated once by each
    // BRDF, while visible clouds move independently of this static capture.
    this.sky.material.uniforms.solarDisc.value = 0;
    const cloudsVisible = this.clouds.mesh.visible;
    this.clouds.mesh.visible = false;
    this.cubeCam.update(this.renderer, s);
    this.clouds.mesh.visible = cloudsVisible;
    this.sky.material.uniforms.solarDisc.value = 1;

    if (this._pmremRT) this._pmremRT.dispose();
    this._pmremRT = this.pmrem.fromCubemap(this.cubeRT.texture);
    s.environment = this._pmremRT.texture;
    s.environmentIntensity = 0.64;

    s.fog = prevFog;
    s.background = prevBg;

    this.envMap = this.cubeRT.texture;
    this.updateFogFromSky();
  }

  /** Sample the baked sky near the horizon so fog colour matches the haze. */
  updateFogFromSky() {
    // horizon-ish direction, away from the sun
    const dir = new THREE.Vector3(-this.sunDir.x, 0.02, -this.sunDir.z).normalize();
    const col = this.sampleCube(dir);
    const horizon = new THREE.Color().copy(col);
    // average with a slightly brighter sky for a soft haze
    horizon.lerp(new THREE.Color(0.78, 0.84, 0.90), 0.45);
    this.scene.fog.color.copy(horizon);
    this.fogColor = horizon.clone();
  }

  sampleCube(dir) {
    // cheap: read the cube texture through a 1x1 render? Instead approximate
    // analytically from the Preetham parameters we set.
    const e = Math.max(0, this.sunElevation) / 90;
    const sunUp = Math.max(0, this.sunDir.y);
    const base = new THREE.Color(0.62, 0.72, 0.84);
    const warm = new THREE.Color(0.95, 0.80, 0.62);
    const c = base.clone().lerp(warm, Math.pow(1 - e, 2.2) * 0.7);
    // look toward the sun a bit brighter
    const toward = Math.max(0, dir.x * this.sunDir.x + dir.z * this.sunDir.z);
    c.lerp(new THREE.Color(1.0, 0.92, 0.78), toward * 0.18 * (1 - sunUp * 0.4));
    return c;
  }

  /**
   * Storm state, 0 (calm) .. 1 (full squall). Called every frame from the main
   * loop, so it is cheap by design: it only nudges uniform/intensity values.
   *
   * Clouds, rain and maritime fog consume the same gradual storm strength.
   * The event scheduler builds it before releasing a new wave train.
   */
  get night(){return this.nightUniform.value;}
  setStorm(t,night=this.night) {
    const k = THREE.MathUtils.clamp(t, 0, 1);
    this.nightUniform.value=night;
    this._storm = k;
    this.clouds.update(this.time ?? 0,k);
    this.sunLight.intensity = (4.3-k*2.0)*(1-night*.945);
    this.sunLight.color.set(0xffedd5).lerp(MOON,night);
    // Direct moonlight is weak, but diffuse sky/sea fill must still resolve
    // dark paint outside the finite searchlight cones. Keep daylight exactly
    // unchanged and share this response across every vessel and camera.
    this.hemi.intensity = (0.40+k*0.12)*(1+night*2.6);
    // heavy, dark overcast
    this.sky.material.uniforms.turbidity.value = 3.8 + k * 12.2;
    this.sky.material.uniforms.rayleigh.value = 2.2 + k * 0.5;
    this.sky.material.uniforms.mieCoefficient.value = 0.0028 + k * 0.0222;
    this.sky.material.uniforms.mieDirectionalG.value = 0.82 + k * 0.10;

    const dens = 0.000145 + k*k*k * 0.00060;
    this.scene.fog.density = dens;
    this.fogDensity = dens;
    if (this.fogColor) {
      this.scene.fog.color.copy(this.fogColor).lerp(OVERCAST, k);
      this.scene.fog.color.lerp(NIGHT_FOG,night);
    }
    if (this.scene.environmentIntensity !== undefined) {
      this.scene.environmentIntensity = (0.64-k*.16)*(1-night*.45);
    }
  }

  dispose() {
    this.clouds.uniforms.uCloudField.value.dispose();
    this.clouds.mesh.geometry.dispose();
    this.clouds.mesh.material.dispose();
    this.pmrem.dispose();
    this.cubeRT.dispose();
    this._pmremRT?.dispose();
  }
}
