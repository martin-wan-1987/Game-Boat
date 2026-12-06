/**
 * main.js — wiring, main loop and screen flow.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

import { WaveField, makeWaveUniforms, applyWaveUniforms } from './waves.js';
import { Ocean } from './ocean.js';
import { SkySystem } from './sky.js';
import { SHIP } from './carrier-layout.js';
import { FLEET, FLEET_BY_ID, COMBAT_FLEET } from './fleet.js';
import {CombatSession} from './combat.js';
import {COMBAT_RULES} from './combat-rules.js';
import {CombatHUD,BattleEffects} from './combat-view.js';
import { AtmospherePass } from './atmosphere.js';
import { ShipPhysics } from './physics.js';
import { CameraRig, HOME_ORBIT } from './camera.js';
import {cameraModes} from './vessel-capabilities.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Screens } from './ui.js';
import { TsunamiManager, TSUNAMI_TIERS, SEA_STATE } from './tsunami.js';
import { DamageModel } from './damage.js';
import { Particles, Rain } from './fx.js';
import { VesselWaterFX } from './vessel-water.js';
import { WaterReflection } from './water-reflection.js';
import { CockpitOverlay } from './cockpit.js';
import { Audio } from './audio.js';
import {Searchlights,makeSearchlightUniforms} from './searchlights.js';
import {Meteors,meteorWave} from './meteors.js';
import {RandomSea} from './random-sea.js';
import {SolidWater} from './solid-water.js';
import {Islands} from './islands.js';
import {CarrierAircraft} from './aircraft.js';
import {DeckMotion} from './deck-payload.js';
import {CityHarbor} from './city-harbor.js';

/* ------------------------------------------------------------------ *
 * quality presets
 * ------------------------------------------------------------------ */
const QUALITY = {
  low:    { oceanSeg: 224, grade: 5.0, pixelRatio: 1.0, bloom: false, shadow: 0,    particles: 1200, shipDetail: 'low' },
  medium: { oceanSeg: 320, grade: 5.2, pixelRatio: 1.25, bloom: true, shadow: 1024, particles: 2200, shipDetail: 'high' },
  high:   { oceanSeg: 384, grade: 5.2, pixelRatio: 1.6, bloom: true, shadow: 2048, particles: 3200, shipDetail: 'high' },
  ultra:  { oceanSeg: 512, grade: 5.4, pixelRatio: 2.0, bloom: true, shadow: 4096, particles: 4200, shipDetail: 'high' },
};

function detectQuality() {
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 8;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mobile) return 'medium';
  if (cores >= 10 && mem >= 8) return 'ultra';
  if (cores >= 6) return 'high';
  return 'medium';
}

// One cost ladder. The city shares the screen resolution with the open sea,
// but doesn't use its shadow map, ocean mesh or bloom pipeline.
const seaLimits = [
  ['applyPixelRatio', 1.5], ['applyShadow', 2048],
  ['applyPixelRatio', 1.25], ['applyShadow', 1024],
  ['applyPixelRatio', 1], ['applyOceanSeg', 384],
  ['applyBloom', false], ['applyOceanSeg', 320],
  ['applyPixelRatio', .875], ['applyOceanSeg', 224],
  ['applyShadow', 0], ['applyPixelRatio', .75],
];
const qualityLimits = {sea:seaLimits, city:seaLimits.filter(([method])=>method==='applyPixelRatio')};
const SHOT_VIEWS = {
  'orbit-side': { mode: 'orbit', radius: 520, phi: 1.24, theta: 1.55 },
  'orbit-bow': { mode: 'orbit', radius: 430, phi: 1.30, theta: 0.05 },
  'orbit-high': { mode: 'orbit', radius: 780, phi: 0.85, theta: 2.5 },
  chase: { mode: 'chase' },
  deck: { mode: 'deck' },
  bridge: { mode: 'bridge' },
};

/* ------------------------------------------------------------------ *
 * App
 * ------------------------------------------------------------------ */
class Game {
  constructor() {
    const params = new URLSearchParams(location.search);
    const requestedQuality = params.get('quality');
    this.shot = params.get('shot') === '1';
    this.shotView = params.get('view') || 'orbit-side';
    this.quality = QUALITY[requestedQuality] ? requestedQuality : detectQuality();
    this.q = QUALITY[this.quality];
    this.shotSeed = Number.parseInt(params.get('seed') ?? '4172026', 10) >>> 0;
    if (this.shot) {
      let seed = this.shotSeed;
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    }
    this.time = 0;
    this.clock = new THREE.Clock();
    this.acc = 0;
    this.running = false;
    this.paused = false;
    this.showHelp = false;
    this.mode = 'free';
    this.manualNight=new URLSearchParams(location.search).get('night')==='1';
    this.vesselId=FLEET_BY_ID[new URLSearchParams(location.search).get('ship')]?.spec.id??SHIP.id;
    this.lostAt = null;
    this.resultShown = false;
    this.alertFired = false;
    this._qualityScene = 'sea';
    this._qualitySteps = {sea:0,city:0};
    this._govT = 0;
    this._govFrames = 0;
    this._govDone = false;
  }

  /* ---------------- boot ---------------- */
  async boot() {
    this.screens = new Screens({
      onStart: (mode) => this.startGame(mode),
      onCityAction: (action) => this.cityAction(action),
      onVessel: (id) => this.selectVessel(id),
      onAgain: () => this.startGame(this.mode),
      onExit: () => this.exitToLobby(),
      onResume: () => { this.paused = false; },
      onNight:()=>this.toggleNight(),
      getNight:()=>this.manualNight,
    });

    this.buildRenderer();

    const steps = [
      () => this.buildScene(),
      () => this.buildWaves(),
      () => this.buildShip(),
      () => this.buildPhysics(),
      () => this.buildEnv(),
      () => this.buildFX(),
      () => this.buildPost(),
    ];
    await this.screens.runLoading(steps);
    this.onResize();
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange',()=>this.clock.getDelta());

    // Keep the loading screen up until material programs and the real
    // postprocessing path are ready; progress alone is not a readiness signal.
    this.screens.setProgress(100, '编译着色器 · 稍候');
    this.screens.enableEnter(false);
    document.getElementById('enterBtn').addEventListener('click', () => {
      this.audio.init();
      this.audio.resume();
      this.screens.show('lobby');
    });
    this.rig._snap = true;
    this.rig.update(0, this.shipMesh, this.field, this.tsunami.dir);
    // Compile all scene materials (including ones outside the boot camera's
    // frustum) against the same target RenderPass uses, rather than the screen.
    // Both vessels and all weather/wave materials warm on the real linear
    // composer path before entry. Selection cannot compile a new variant.
    const selected=this.vesselId,target=this.renderer.getRenderTarget(),shadow=this.skySys.sunLight.castShadow;
    const compiledLights=new Set();
    try {
      for(const id of Object.keys(this.vessels)) {
        this.selectVessel(id);
        this.rig.update(0,this.shipMesh,this.field,this.tsunami.dir);
        this.meteors.warmup(true);this.skySys.setStorm(1,1);this.updateSearchlights();
        this.field.replacePackets([{x:4000,z:0,dirX:1,dirZ:0,height:30,thickness:210,lateralWidth:2200,speed:18}]);
        this.shipMesh.userData.weapons.warmup(true);
        const rival=this.rivals[id];
        this.battleEffects.warmup(true);
        this.skySys.setStorm(1);this.rain.mesh.visible=true;this.rain.mat.opacity=.4;
        // Light cardinality is part of Three's shader key. Every military
        // material must warm in both one-actor and two-actor scenes.
        for(const partner of rival?[null,rival]:[null]){
          if(partner){this.setActorVisible(partner,true);partner.mesh.userData.weapons.warmup(true);}
          for(const castShadow of [shadow,false]){
            this.skySys.sunLight.castShadow=castShadow;
            // compileAsync traverses every material, including hidden ships.
            // Only the visible light cardinality and sun shadow change here.
            const lightKey=Number(!!partner)*2+Number(castShadow);
            if(!compiledLights.has(lightKey)){
              this.renderer.setRenderTarget(this.composer.readBuffer);
              await this.renderer.compileAsync(this.scene,this.camera);
              compiledLights.add(lightKey);
            }
            this.renderer.setRenderTarget(target);this.render();
          }
          if(partner){partner.mesh.userData.weapons.warmup(false);this.setActorVisible(partner,false);}
        }
        this.shipMesh.userData.weapons.warmup(false);
        this.battleEffects.warmup(false);
      }
    } finally {
      this.renderer.setRenderTarget(target);this.skySys.sunLight.castShadow=shadow;this.selectVessel(selected);
      this.field.clearPackets();this.rain.mesh.visible=false;this.rain.mat.opacity=0;
      this.meteors.warmup(false);
      this.skySys.time=this.time;this.skySys.setStorm(this.storm);
    }

    this.render();
    this.screens.setProgress(100, '就绪');
    this.screens.enableEnter(true);
    if (this.shot || new URLSearchParams(location.search).get('play') === '1') {
      const mode=new URLSearchParams(location.search).get('mode');
      this.startGame(['random','city','combat'].includes(mode)?mode:'free');
    }

    this.loop();
  }

  buildRenderer() {
    const canvasHost = document.getElementById('app');
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.q.pixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.72;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.q.shadow > 0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    canvasHost.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      48, window.innerWidth / window.innerHeight, 0.9, 18000);

  }

  buildScene() {
    this.searchlightUniforms=makeSearchlightUniforms(2);
    this.skySys = new SkySystem(this.renderer, this.scene, this.q.shadow);
    this.rig = new CameraRig(this.camera);
  }

  buildWaves() {
    this.solidWater=new SolidWater(Math.max(...FLEET.map(({spec})=>spec.deckOutline.length)),2);
    this.waveUniforms = makeWaveUniforms(THREE);
    this.field = new WaveField();
    // Shared 5.6 m significant wave height and four-direction spectrum.
    this.field.buildSea(SEA_STATE.hs, 1, 0, SEA_STATE.spread, SEA_STATE.peakLength, SEA_STATE.directions);
    this.ocean = new Ocean({
      waveUniforms: this.waveUniforms,
      searchlightUniforms:this.searchlightUniforms,
      solidWater:this.solidWater,
      extent: 12000, seg: this.q.oceanSeg, grade: this.q.grade,
      quality: this.quality,
    });
    this.scene.add(this.ocean.mesh);
    this.islands=new Islands(this.waveUniforms,this.ocean.foamTex);this.scene.add(this.islands.group);
    Object.assign(this.ocean.uniforms,this.islands.uniforms);
  }

  get activeVessel(){return this.vessels[this.vesselId];}
  get shipMesh(){return this.activeVessel.mesh;}
  get phys(){return this.activeVessel.physics;}
  get waterFX(){return this.activeVessel.waterFX;}
  get damage(){return this.activeVessel.damage;}
  get vessel(){return this.shipMesh.userData.vessel;}
  get vesselActors(){return [...Object.values(this.vessels),...Object.values(this.rivals)];}
  get activeActors(){return this.combat?this.combat.actors.map(a=>a.entry):[this.activeVessel];}

  buildShip() {
    const makeActor=({build},visible)=>{
      const mesh=build({quality:this.q.shipDetail});
      mesh.userData.searchlights=new Searchlights(mesh.userData.vessel,mesh);mesh.add(mesh.userData.searchlights.group);
      mesh.visible=visible;this.scene.add(mesh);
      return [mesh.userData.vessel.id,{mesh,aircraft:new CarrierAircraft(mesh.userData.vessel),cargo:mesh.userData.cargo,deckMotion:new DeckMotion()}];
    };
    this.vessels=Object.fromEntries(FLEET.map(def=>makeActor(def,def.spec.id===this.vesselId)));
    this.rivals=Object.fromEntries(COMBAT_FLEET.map(def=>makeActor(def,false)));
  }
  buildPhysics() {
    for(const entry of this.vesselActors){
      entry.physics=new ShipPhysics(entry.mesh.userData.patches,{vessel:entry.mesh.userData.vessel});
      entry.physics.reset(0,0,0);entry.physics.localToWorld(new THREE.Vector3(),entry.mesh.position);
      entry.deckMotion.reset(entry.physics);
    }
  }
  selectVessel(id) {
    this.endCombat();
    this.vesselId=id;
    for(const [key,entry] of Object.entries(this.vessels)){
      this.setActorVisible(entry,key===id);
    }
    this.rig.setVessel(this.vessel);this.screens.setVessel(this.vessel);this.resetScenario({battle:false});
    this.camera.near=Math.min(.9,this.vessel.length*.00263);this.camera.updateProjectionMatrix();
    this.skySys.sunLight.shadow.normalBias=THREE.MathUtils.clamp(this.vessel.length*.00012,.02,.05);
  }
  setActorVisible(entry,visible){
    entry.mesh.visible=visible;entry.waterFX.foam.visible=entry.waterFX.drops.visible=visible;
    entry.aircraft.group.visible=visible;entry.mesh.userData.weapons.tracers.mesh.visible=visible;
  }

  buildEnv() {
    this.skySys.followTarget(new THREE.Vector3());
    this.ocean.setEnvMap(this.skySys.envMap);
    this.ocean.setClouds(this.skySys.clouds);
    const sunCol = new THREE.Color(1.0, 0.91, 0.78);
    this.ocean.setSun(this.skySys.sunDir, sunCol);
    this.ocean.setFog(this.skySys.scene.fog.color, this.skySys.fogDensity);
    this.waterReflection = new WaterReflection(Math.ceil(innerWidth * 0.5), Math.ceil(innerHeight * 0.5));
    this.ocean.setReflection(this.waterReflection);
  }

  buildFX() {
    this.particles = new Particles(this.q.particles);
    for(const entry of this.vesselActors) {
      const {vessel,loft}=entry.mesh.userData;
      entry.waterFX=new VesselWaterFX(this.waveUniforms,{vessel,loft,tex:this.ocean.foamTex,
        solidWater:this.solidWater,islands:this.islands,
        particles:this.q.particles*2,pixelRatio:this.renderer.getPixelRatio()});
      entry.waterFX.foam.visible=entry.waterFX.drops.visible=entry.mesh.visible;
      this.scene.add(entry.waterFX.foam,entry.waterFX.drops);entry.damage=new DamageModel(vessel);
      this.scene.add(entry.aircraft.group);entry.aircraft.group.visible=entry.mesh.visible;
    }
    this.scene.add(this.particles.points);this.particles.setPixelRatio(this.renderer.getPixelRatio());
    this.tsunami=new TsunamiManager(this.field);
    this.meteors=new Meteors();this.scene.add(this.meteors.group);this.randomSea=new RandomSea();
    for(const entry of this.vesselActors){
      this.scene.add(entry.mesh.userData.weapons.tracers.mesh);
      entry.mesh.userData.weapons.tracers.mesh.visible=entry.mesh.visible;
    }
    this.battleEffects=new BattleEffects();this.scene.add(this.battleEffects.group);
    this.combatHUD=new CombatHUD(()=>this.combat,()=>this.fireMissile());
    this.audio = new Audio();

    // storm / weather
    this.storm = 0;
    this.rain = new Rain(this.quality === 'low' ? 1200 : 2600);
    this.scene.add(this.rain.mesh);
    this.cockpit = new CockpitOverlay();

    this.hud = new Hud({
      // the telegraph lever writes straight into the shared input state
      onThrottle: (v) => { this.input.setThrottle(v); },
      onCamera: (m) => this.setCamera(m),
      onTsunami: (tier) => this.fireTsunami(tier),
      onAnchor: () => this.toggleAnchor(),
      onNight:()=>this.toggleNight(),
    });
  }

  buildPost() {
    const {width,height}=this.renderer.domElement;
    const target=new THREE.WebGLRenderTarget(width,height,{type:THREE.HalfFloatType,depthBuffer:true,
      depthTexture:new THREE.DepthTexture(width,height)});
    this.composer = new EffectComposer(this.renderer,target);
    // All passes consume the actual drawing-buffer dimensions, including the
    // integer rounding performed by WebGLRenderer at fractional display scales.
    this.composer.setPixelRatio(1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ssao = new SSAOPass(this.scene, this.camera, width, height, 24);
    this.ssao.kernelRadius = 14;
    this.ssao.minDistance = 0.02;
    this.ssao.maxDistance = 0.42;
    this.ssao.enabled = this.quality === 'high' || this.quality === 'ultra';
    this.composer.addPass(this.ssao);
    this.atmosphere=new AtmospherePass(this.camera,this.skySys.clouds,this.skySys.sunLight,this.searchlightUniforms);this.composer.addPass(this.atmosphere);
    if (this.q.bloom) {
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.26, 0.55, 0.90);
      this.composer.addPass(this.bloom);
    }
    // SMAA operates in the linear working buffer. OutputPass performs the
    // single final tone-map and sRGB conversion after antialiasing.
    this.composer.addPass(new SMAAPass());
    this.composer.addPass(new OutputPass());

    this.input = new Input(this.renderer.domElement, {
      onOrbit: (dx, dy) => {
        if(this.mode==='city'){this.city.orbit(dx,dy);return;}
        if (this.rig.mode === 'orbit') this.rig.orbitBy(dx * 0.005, dy * 0.005);
        if (this.rig.mode === 'walk') this.rig.walkLook(dx * 0.0032, dy * 0.0032);
      },
      onToggleRun: () => {
        this.rig.walkRun = !this.rig.walkRun;
        this.hud.pushLog(this.rig.walkRun ? '甲板行走 · 奔跑' : '甲板行走 · 慢行', this.time);
      },
      onZoom: (d,pointer) => {
        if(this.mode==='city')this.city.zoom(d,pointer);
        else if (this.rig.mode === 'orbit') this.rig.zoomBy(d);
      },
      onCityAction: (action) => this.cityAction(action),
      onCityInteract: () => this.city?.interact(),
      onThrottle: (v) => { this.hud.setThrottle(v); },
      onAnchor: () => this.toggleAnchor(),
      onTsunami: (t) => this.fireTsunami(t),
      onCamera: () => this.cycleCamera(),
      onReset: () => this.resetScenario(),
      onHelp: () => { this.showHelp = !this.showHelp; },
      onPause: () => { if (this.running) this.paused = !this.paused; },
      onMute: () => { this.audio.toggleMute(); },
      onMainFire: () => this.fireMainGun(),
      onSalvo:()=>this.requestSalvo(),onGunSide:side=>this.setGunSide(side),
      onPeriscope:()=>this.togglePeriscope(),
      onAimReset:()=>this.resetAim(),onMissile:()=>this.fireMissile(),
    });
  }

  /* ---------------- flow ---------------- */
  startGame(mode) {
    if(mode==='combat'&&!FLEET_BY_ID[this.vesselId].combat)this.selectVessel(COMBAT_FLEET[0].spec.id);
    this.mode = mode;
    this.screens.setMode(mode);
    this.screens.hideAll();
    this.input.release();
    this.running = true;
    this.paused = false;
    this.resultShown = false;
    this.lostAt = null;
    this.audio.init();
    this.audio.resume();
    this.clock.getDelta();
    this.showHelp=false;
    const defending=mode==='city';
    this.hud.show(!defending);
    this.screens.showCity(defending);
    if(defending){
      this.endCombat();
      if(this.city)this.city.reset();
      else this.city=new CityHarbor(this.ocean);
      this.city.resize(innerWidth,innerHeight,this.renderer.getPixelRatio());
      this.screens.updateCity(this.city.status,false);
      this.cockpit.show(false);
      document.getElementById('periscopeView').hidden=true;
      document.getElementById('underwater').style.opacity='0';
      this._uwOn=0;
      this.audio.update(0,{speed:0,throttle:0,seaState:2});
      return;
    }
    this.resetScenario({battle:mode==='combat'});
    if (this.shot) {
      const view=SHOT_VIEWS[this.shotView]??SHOT_VIEWS['orbit-side'];
      this.setCamera(view.mode);
      Object.assign(this.rig,view,{_snap:true});
      this.hud.show(false);
    }
    this.screens.setNight(this.manualNight,mode);
    this.hud.update(.16,this.hudState());
    this.hud.pushLog(mode==='combat'?`对战开始 · 随机敌舰 ${this.combat.enemy.spec.displayName}`:mode==='random'?'启航 · 开放海况 · 随机海况':'启航 · 开放海况 · 自由航行', 0);
    this.hud.pushLog('恶劣海况 · 四面交叉涌浪约 5–6 米', 0);
  }

  cityAction(action) {
    if(!this.running||this.mode!=='city')return;
    if(action==='exit'){
      this.exitToLobby();
      this.screens.show('mode');
      return;
    }
    if(action==='pause'){
      this.input.release();
      this.paused=!this.paused;
      this.clock.getDelta();
    }else if(!this.paused){
      if(action==='camera')this.city.toggleFirstPerson();
      if(action==='elevator')this.city.interact();
      if(action==='jump')this.city.jump();
      if(action==='prev'||action==='next')this.city.select(action==='prev'?-1:1);
      if(action==='reinforce')this.city.reinforce();
      if(action==='house'||action==='expand')this.city.build(action);
    }
    this.screens.updateCity(this.city.status,this.paused);
  }

  exitToLobby() {
    this.running = false;
    this.screens.showCity(false);
    this.paused=this.showHelp=false;this.input.release();this.endCombat();
    this.hud.update(.16,this.hudState());
    this.hud.show(false);
  }

  endCombat(){
    this.combat?.dispose();this.combat=null;
    for(const entry of Object.values(this.rivals))this.setActorVisible(entry,false);
    this.battleEffects?.update(null);this.combatHUD?.update(null);
    this.screens?.setVessel(this.vessel);
    const panel=document.getElementById('hud');
    if(panel.dataset.panel==='map')this.input.setPanel('helm');
  }

  beginCombat(){
    const enemyDefinition=COMBAT_FLEET[Math.floor(Math.random()*COMBAT_FLEET.length)];
    const enemy=this.rivals[enemyDefinition.spec.id];
    enemy.physics.reset(1000,650,Math.PI);enemy.damage.reset();enemy.waterFX.reset();
    enemy.physics.localToWorld(new THREE.Vector3(),enemy.mesh.position);
    enemy.mesh.quaternion.copy(enemy.physics.quaternion);enemy.aircraft.reset(enemy.mesh,enemy.physics);enemy.deckMotion.reset(enemy.physics);
    this.setActorVisible(enemy,true);
    this.combat=new CombatSession(this.activeVessel,FLEET_BY_ID[this.vesselId],enemy,enemyDefinition,{
      advanceVessel:(entry,dt,field)=>this.advanceVessel(entry,dt,field),
      onShot:shot=>{if(shot.kind==='shell')this.gunShot(shot,shot.actor.physics);},
      onHit:hit=>this.combatHit(hit),
    });
    this.combatHUD.update(this.combat);this.battleEffects.update(this.combat);
  }

  resetScenario({battle=this.running&&this.mode==='combat'}={}) {
    this.endCombat();this.resultShown=false;this.lostAt=null;
    this.phys.reset(0, 0, 0);
    this.phys.throttle = 0;
    this.phys.rudder = 0;
    this.phys.anchor.reset();
    this.damage.reset();
    this.tsunami.reset();
    this.meteors?.reset();this.randomSea?.reset();
    this.field.time = 0;
    this.waterFX.reset();
    this.shipMesh.userData.weapons.reset();this.input.release();
    this.shipMesh.userData.periscope?.reset();this.particles.reset();this.islands.sprayDebt=0;
    this.time = 0;
    this.lostAt=null;this.resultShown=false;
    this.alertFired = false;
    this.hud.setThrottle(0);
    this.input.setThrottle(0);
    this.hud.logs.length = 0;
    Object.assign(this.rig, this.rig.home);
    this.acc=0;this.field.agitation=1;this.phys.localToWorld(new THREE.Vector3(),this.shipMesh.position);
    this.shipMesh.quaternion.copy(this.phys.quaternion);
    this.activeVessel.aircraft.reset(this.shipMesh,this.phys);
    this.activeVessel.cargo?.reset();this.activeVessel.deckMotion.reset(this.phys);
    document.getElementById('periscopeView').hidden=true;
    // The rig has been sitting at the world origin (inside the hull) since
    // boot — while the lobby covered the screen that was invisible. Without
    // this snap the first seconds of play lerp the lens out THROUGH the hull,
    // whose unlit DoubleSide interior flashes black across the view.
    this.rig._snap = true;
    this.storm = .42;
    this.skySys?.setStorm(this.storm,this.mode==='random'?this.randomSea.nightTarget:Number(this.manualNight));
    this.cockpit?.show(false);
    if(battle)this.beginCombat();
  }

  fireTsunami(tierId) {
    if (!this.running||this.paused||this.showHelp||this.damage.grounding) return;
    const tier = TSUNAMI_TIERS[tierId];
    if (!tier) return;
    this.tsunami.trigger(tierId, this.phys, this.time);
    this.hud.pushLog(`风暴将至 · ${tier.label} ${this.tsunami.height.toFixed(1)} m 已加入浪群`, this.time);
    this.audio.alarm(tier.danger >= 0.7 ? 2 : 1);
    this.alertFired = true;
  }

  toggleAnchor() {
    if (!this.running || this.paused || this.showHelp) return;
    const p = this.phys;
    if (p.anchor.phase === 'lowering') return;
    if (p.anchor.phase === 'stowed') {
      const bow = p.localToWorld(new THREE.Vector3(this.vessel.length / 2 - 4, 0, 0),new THREE.Vector3());
      bow.y = 0;
      p.anchor.drop(bow);
      this.hud.pushLog('正在抛锚 · 3 秒后到底', this.time);
    } else {
      p.anchor.reset();
      this.hud.pushLog('起锚', this.time);
    }
  }

  toggleNight(){
    this.manualNight=!this.manualNight;
    this.screens.setNight(this.manualNight,this.screens.mode);
    if(!this.running)this.skySys.setStorm(this.storm,Number(this.manualNight));
  }
  updateSearchlights(){
    let offset=0;
    for(const {mesh} of this.activeActors){
      const lights=mesh.userData.searchlights;lights.update(this.skySys.night,this.searchlightUniforms,offset,this.time);offset+=lights.lamps.length;
    }
    for(let i=offset;i<this.searchlightUniforms.uSearchPosition.value.length;i++)this.searchlightUniforms.uSearchPosition.value[i].w=0;
  }

  fireMainGun(){
    if(!this.running||this.paused||this.showHelp)return;
    if(this.combat){
      const player=this.combat.player;
      if(player.profile.salvo)player.salvoRequested=true;
      else player.mainAuto=!player.mainAuto;
      this.combatHUD.update(this.combat);return;
    }
    const weapons=this.shipMesh.userData.weapons;
    weapons.requestMain();
    weapons.update(0,{main:true,onShot:shot=>this.gunShot(shot)});
  }
  requestSalvo(){
    if(!this.running||this.paused||this.showHelp)return;
    if(this.combat){if(this.combat.player.profile.salvo)this.combat.player.salvoRequested=true;return;}
    this.shipMesh.userData.weapons.requestSalvo();
  }
  setGunSide(side){
    if(!this.running||this.paused||this.showHelp)return;
    if(this.combat)return;
    this.shipMesh.userData.weapons.setSide(side);
  }
  gunShot({spec,origin,direction,recoilScale},physics=this.phys){
    const calibre=spec.radius*2,projectileMass=7800*Math.PI*(calibre/2)**2*calibre*5;
    physics.applyImpulseAtPoint(direction.clone().multiplyScalar(-projectileMass*780*recoilScale),origin);
    const count=Math.ceil(12+calibre*80),spread=calibre*7;
    for(let i=0;i<count;i++){
      const velocity=direction.clone().multiplyScalar(6+Math.random()*15);
      velocity.x+=(Math.random()-.5)*spread;velocity.y+=(Math.random()-.5)*spread;velocity.z+=(Math.random()-.5)*spread;
      this.particles.spawn(origin.x,origin.y,origin.z,velocity.x,velocity.y,velocity.z,1.3+Math.random()*1.8,.8+calibre*6,3);
    }
    if(physics===this.phys){this.rig.addShake(Math.min(.42,calibre*recoilScale*.18));this.audio.hit(Math.min(.6,calibre*1.1));}
  }
  resetAim(){if(this.combat&&!this.paused&&!this.showHelp)this.combat.player.aimYaw=this.combat.player.aimPitch=0;}
  fireMissile(){
    if(!this.running||this.paused||this.showHelp||!this.combat)return;
    this.combat.fireMissile(this.combat.player);this.combatHUD.update(this.combat);
  }
  combatHit({shot,point,amount,target}){
    const count=shot.kind==='ciws'?2:shot.kind==='missile'?36:18;
    for(let i=0;i<count;i++)this.particles.spawn(point.x,point.y,point.z,(Math.random()-.5)*16,4+Math.random()*14,(Math.random()-.5)*16,1.2,shot.kind==='missile'?8:3,3);
    if(target===this.combat.player){this.rig.addShake(shot.kind==='ciws'?.015:.25);if(shot.kind!=='ciws')this.audio.hit(.5);}
    if(shot.kind!=='ciws')this.hud.pushLog(`${target.side==='enemy'?'命中敌舰':'我舰中弹'} · ${Math.round(amount)} 伤害`,this.time);
  }
  togglePeriscope(){
    const optic=this.shipMesh.userData.periscope;
    if(!optic||!this.running||this.paused||this.showHelp)return;
    optic.toggle();this.input.release();this.rig._snap=true;
    this.hud.pushLog(optic.raised?'潜望镜升起中 · 舰岛视角可观察':'潜望镜收起中',this.time);
  }
  cameraView(){
    const optic=this.shipMesh.userData.periscope,bridgeOptic=optic?.mirrorView(this.rig.mode)??false;
    return {bridgeOptic,bridgeEye:bridgeOptic?optic.localEye(this.shipMesh,new THREE.Vector3()).toArray():null,
      waveDistance:this.tsunami.distanceToCrest(this.shipMesh.position)};
  }

  setCamera(mode) {
    if(!this.rig.setMode(mode))return;
    this.input.walkMode = mode === 'walk';
    this.hud.setCamera(mode);
  }

  cycleCamera() {
    const modes = cameraModes(this.vessel);
    const i = modes.indexOf(this.rig.mode);
    this.setCamera(modes[(i + 1) % modes.length]);
  }

  /* ---------------- loop ---------------- */
  loop() {
    requestAnimationFrame(() => this.loop());
    const raw = this.clock.getDelta();
    if(document.hidden)return;
    const dt = Math.min(raw, 0.05);
    this.govern(raw);
    if (!this.running) { this.render(); return; }

    if (!this.paused && !this.showHelp && dt>0) {
      this.step(this.mode==='city'?raw:dt);
    } else if(this.mode!=='city'){
      // still render, just frozen
      this.hud.update(dt, this.hudState());
    }
    this.render();
  }

  /** Price each scene independently from two seconds of active foreground frames. */
  govern(raw) {
    if (!this.running || this._govDone) return;
    const scene=this.mode==='city'?'city':'sea', limits=qualityLimits[scene];
    if (this._qualityScene!==scene) {
      this._qualityScene=scene;
      const applied=limits.slice(0,this._qualitySteps[scene]);
      const cap=applied.findLast(([method])=>method==='applyPixelRatio')?.[1]??this.q.pixelRatio;
      this.applyPixelRatio(cap);
      this._govT=0;
      this._govFrames=0;
    }
    if(this.paused || this.showHelp || document.hidden || this._qualitySteps[scene]===limits.length) return;
    // A single tab resume / shader stall must not masquerade as sustained GPU load.
    this._govT+=Math.min(raw,.05);
    this._govFrames++;
    if(this._govT<2) return;
    const average=this._govT/this._govFrames;
    this._govT = 0;
    this._govFrames=0;
    if(average<.026) return;
    while (this._qualitySteps[scene]<limits.length) {
      const [method,value]=limits[this._qualitySteps[scene]++];
      if (this[method](value)) {
        if(scene==='sea') this.hud.pushLog('性能保护 · 已自动调整画质', this.time);
        return;
      }
    }
  }

  applyPixelRatio(r) {
    r=Math.min(window.devicePixelRatio,this.q.pixelRatio,r);
    if (r === this.renderer.getPixelRatio()) return false;
    this.renderer.setPixelRatio(r);
    const {width,height}=this.renderer.domElement;
    this.composer?.setSize(width,height);
    this.particles.setPixelRatio(r);
    this.city?.resize(innerWidth,innerHeight,r);
    for(const v of this.vesselActors)v.waterFX.resize(innerHeight,r);
    return true;
  }

  applyShadow(size) {
    const light = this.skySys.sunLight;
    if (!light.castShadow || size >= light.shadow.mapSize.x) return false;
    if (size === 0) { light.castShadow = false; return true; }
    light.shadow.mapSize.set(size, size);
    if (light.shadow.map) { light.shadow.map.dispose(); light.shadow.map = null; }
    return true;
  }

  applyBloom(on) {
    if (!this.bloom || this.bloom.enabled === on) return false;
    this.bloom.enabled = on;
    return true;
  }

  applyOceanSeg(seg) {
    if (seg >= this.ocean.seg) return false;
    this.ocean.rebuild(seg);
    return true;
  }

  advanceVessel(entry,dt,field) {
    const {physics,damage}=entry;
    if(damage.grounding){
      damage.settleGrounding(physics,this.time);
      return;
    }
    physics.step(dt,field);
    const contact=this.islands.contact(physics);
    if(contact && damage.ground(physics,contact,this.time) && entry===this.activeVessel){
      this.input.setThrottle(0);this.input.release();this.rig.addShake(.6);this.audio.hit(1);
    }
  }

  step(dt) {
    if(!this.running||this.paused||this.showHelp||this.resultShown)return;
    if(this.mode==='city'){
      this.city.update(dt,this.input.keys);
      this.screens.updateCity(this.city.status,false);
      return;
    }
    this.input.update(dt,this.combat?COMBAT_RULES.steering.rudderAt:undefined);
    this.time += dt;
    this.field.update(dt);

    // ---- physics at a fixed 120 Hz -------------------------------
    this.acc += dt;
    const h = 1 / 120;
    let sub = 0;
    // single source of truth for the engine order is the Input state, which
    // both the keyboard and the draggable telegraph write into
    this.phys.throttle = this.input.throttle;
    for(const {physics} of this.activeActors)physics.waterEntries.length=0;
    const anchorBefore = this.phys.anchor.phase;
    while (this.acc >= h && sub < 6) {
      if(this.combat){
        const keys=this.input.keys;
        this.combat.step(h,{throttle:this.input.throttle,rudder:this.input.rudder,ciws:keys.has('v'),
          yaw:Number(keys.has('l'))-Number(keys.has('j')),pitch:Number(keys.has('i'))-Number(keys.has('k'))},this.field);
      }else{
        this.phys.rudder = this.input.rudder;
        this.advanceVessel(this.activeVessel,h,this.field);
      }
      this.acc -= h;
      sub++;
    }
    if (anchorBefore === 'lowering' && this.phys.anchor.phase === 'set') {
      this.hud.pushLog('锚链已经到底', this.time);
    }
    // After a stall (shader compile, GC, tab switch) the backlog would make
    // every following frame run the full 6 substeps, stretching the stall
    // into a spiral. Debt older than 100 ms is simply dropped — the sea does
    // not care about 100 ms of missed buoyancy.
    if (this.acc > 0.1) this.acc = 0;

    for(const entry of this.activeActors)this.updateVessel(entry,dt);
    const parts=this.shipMesh.userData;
    if(this.mode==='random'){
      const scheduled=this.randomSea.update(this.time,this.phys,this.tsunami,this.meteors);
      if(scheduled.phaseChanged)this.hud.pushLog(this.randomSea.nightTarget?'夜幕降临 · 留意陨石':'天亮 · 留意随机海啸',this.time);
      if(scheduled.event){
        this.hud.pushLog(scheduled.event.kind==='meteor'?`陨石来袭 · ${scheduled.event.count} 块碎石；军舰长按近防炮拦截`:`随机海啸 · 浪高 ${scheduled.event.height.toFixed(1)} m`,this.time);
        this.audio.alarm(2);
      }
    }
    if(!this.combat){
    this.meteors.prepare(dt,this.field,this.shipMesh);
    parts.weapons.update(dt,{main:this.input.keys.has('f'),ciws:this.input.keys.has('v'),rotate:Number(this.input.keys.has('l'))-Number(this.input.keys.has('j')),night:this.skySys.night,
      onShot:shot=>this.gunShot(shot),
      targets:this.meteors.fragments,onIntercept:(rock,point)=>this.meteors.intercept(rock,this.particles,point),field:this.field});
    this.meteors.resolve({time:this.time,particles:this.particles,
      onSea:(rock,point)=>{
        this.tsunami.triggerSpec(meteorWave(rock.waveHeight),this.phys,this.time,{height:rock.waveHeight,epicentre:point});
        this.hud.pushLog(`陨石入海 · ${rock.waveHeight.toFixed(1)} m 环形海啸`,this.time);this.rig.addShake(.75);this.audio.hit(1);
      },
      onHull:(rock,point)=>{
        const mass=2800*4*Math.PI*rock.radius**3/3,relative=rock.velocity.clone().sub(this.phys.velocity);
        this.damage.impact(.5*mass*relative.lengthSq(),this.shipMesh.worldToLocal(point.clone()),this.time,this.phys.mass);
        this.rig.addShake(.25);this.audio.hit(.5);
      }});
    }

    // ---- tsunami + damage ----------------------------------------
    // bow punch first: how deep the forefoot is buried in the face of the
    // wave in front of it (deck-at-waterline = 1). Drives the wall of white
    // water off the stem, the sheet flow across the deck, the droplets that
    // hit the bridge glass and the shudder through the hull — the whole
    // "crashing through a wave" experience.
    if (!this._bowLocal) {
      this._bowLocal = new THREE.Vector3();
      this._bowWorld = new THREE.Vector3();
    }
    this._bowLocal.set(this.vessel.length*.44,this.vessel.deckY,0);
    this.phys.localToWorld(this._bowLocal,this._bowWorld);
    const bowPunch = THREE.MathUtils.clamp(
      (this.field.heightAt(this._bowWorld.x, this._bowWorld.z) - this._bowWorld.y) / 3, 0, 1);

    const before = this.tsunami.state;
    this.tsunami.update(dt, this.time, this.phys, this.phys);
    if (before !== this.tsunami.state) {
      if (this.tsunami.state === 'active') this.hud.pushLog(`${this.tsunami.tier.label}抵达舰体`, this.time);
      if (this.tsunami.state === 'clearing') {
        this.hud.pushLog(
          `${this.tsunami.tier.label}通过 · 最大横摇 ${(this.tsunami.peakRoll * 57.2958).toFixed(1)}° / 最大纵摇 ${(this.tsunami.peakPitch * 57.2958).toFixed(1)}°`,
          this.time);
      }
    }

    this.damage.update(dt, this.phys, this.field, this.particles, this.time);
    if(this.combat){
      const enemy=this.combat.enemy;
      enemy.entry.damage.update(dt,enemy.physics,this.field,this.particles,this.time);
      for(const actor of this.combat.actors)if(actor.entry.damage.state==='lost')actor.damage(actor.hp);
    }
    for (const e of this.damage.events) {
      if (!e._logged) { e._logged = true; this.hud.pushLog(e.msg, e.t); }
    }
    if (this.phys.slam > 0.35 && this.time - (this._lastSlamSound || 0) > 0.5) {
      this._lastSlamSound = this.time;
      this.audio.hit(Math.min(1, this.phys.slam));
      this.rig.addShake(this.phys.slam * 0.5);
    }

    // ---- weather --------------------------------------------------
    // A squall builds and passes like weather does, over tens of seconds:
    // a first darkening while the wave is still inbound, full storm as it
    // arrives, then a slow clear. The sea itself swells with it — the
    // ambient wave field grows up to ~1.7× (field.agitation), while the
    // tsunami packet itself is untouched, so the mean sea level holds and
    // the event reads as one train pushing through a rising sea.
    const stormTarget = this.damage.state === 'sinking' || this.damage.state === 'lost'
      ? 1
      : Math.max(this.tsunami.stormTarget,this.meteors.active ? .86 : .42);
    this.storm += (stormTarget - this.storm) * (1 - Math.exp(-dt * 0.13));
    this.field.agitation += (1 - this.field.agitation)
      * (1 - Math.exp(-dt * 0.13));
    const nightTarget=this.mode==='random'?this.randomSea.nightTarget:Number(this.manualNight);
    const night=this.skySys.night+(nightTarget-this.skySys.night)*(1-Math.exp(-dt*.55));
    this.skySys.time=this.time;this.skySys.setStorm(this.storm,night);
    this.ocean.setFog(this.skySys.scene.fog.color, this.skySys.fogDensity);
    this.rain.update(dt, this.camera.position, this.storm);
    // the cockpit glass only exists in the first-person bridge view
    this.shipMesh.userData.periscope?.update(dt);
    const cameraView=this.cameraView();
    this.cockpit.show(this.rig.mode === 'bridge'&&!cameraView.bridgeOptic);
    // glass wetness = storm rain PLUS spray thrown against the windows as
    // she punches through wave faces — even on an otherwise calm day you
    // see the bow wave hit the glass
    this.cockpit.update(dt, Math.min(1, this.storm + bowPunch * 0.85), this.time);

    // ---- fx -------------------------------------------------------
    const speed = Math.hypot(this.phys.velocity.x, this.phys.velocity.z);
    this.islands.update(dt,this.field,this.shipMesh,this.particles,this.skySys.night);
    this.particles.update(dt, 0.6,this.field);

    // punching into a wave face: shudder + thud, once per plunge
    if (bowPunch > 0.45 && this.time - (this._lastPunch || 0) > 0.9) {
      this._lastPunch = this.time;
      this.audio.hit(Math.min(1, 0.3 + bowPunch * 0.6));
      this.rig.addShake(0.25 + bowPunch * 0.4);
    }

    // ---- camera / hud ---------------------------------------------
    // walk rig: first-person on the deck; keys steer the WALKER, not the ship
    const walking = this.rig.mode === 'walk';
    if (walking) this.rig.walkStep(dt, this.input.keys, this.shipMesh, this.field);
    this.rig.update(dt, this.shipMesh, this.field, this.tsunami.dir, speed,cameraView);
    this.audio.update(dt, {
      speed, throttle: this.phys.throttle,
      seaState: this.tsunami.active ? this.tsunami.height : this.field.significantSeaHeight,
    });
    this.hud.update(dt, this.hudState());
    this.combatHUD.update(this.combat);this.battleEffects.update(this.combat);

    // ---- underwater safety net --------------------------------------
    // Every rig clamps itself above the surface, but between frames (heavy
    // pitch, a crest arriving mid-frame) a lens can still dip in. If it
    // does, the screen must read as green water — never black.
    {
      const cam = this.camera.position;
      const depth = this.field.heightAt(cam.x, cam.z) - cam.y;
      const el = this._uwEl || (this._uwEl = document.getElementById('underwater'));
      const want = THREE.MathUtils.clamp(depth / 1.5, 0, 1) * 0.9;
      if (Math.abs((this._uwOn || 0) - want) > 0.02) {
        this._uwOn = want;
        el.style.opacity = want.toFixed(2);
      }
    }

    // ---- sky follows the ship -------------------------------------
    this.skySys.followTarget(this.phys.position);

    // ---- end condition --------------------------------------------
    if(this.combat){
      const outcome=this.combat.outcome;
      if(outcome){
        this.resultShown=true;this.running=false;this.input.release();
        this.screens.showCombatResult({outcome,...this.combat});this.hud.show(false);
      }
      return;
    }
    if (this.damage.state === 'lost' && this.lostAt === null) {
      this.lostAt = this.time;
      this.hud.pushLog('舰体沉没 · 记录已生成', this.time);
      this.audio.hit(1.0);
    }
    if (this.lostAt !== null && !this.resultShown && this.time - this.lostAt > 7) {
      this.resultShown = true;
      this.showResult();
    }
  }

  updateVessel(entry,dt){
    const {mesh,physics}=entry,parts=mesh.userData;
    physics.localToWorld(new THREE.Vector3(),mesh.position);mesh.quaternion.copy(physics.quaternion);
    entry.deckMotion.update(dt,mesh,physics);
    if(parts.spin)parts.spin.rotation.y+=dt*.6;
    if(parts.searchRadar)parts.searchRadar.rotation.y+=dt*.9;
    parts.flagAnimate?.(this.time);parts.propulsion.update(dt,physics.throttle,physics.speedKnots,physics.rudderAngle);
    entry.waterFX.update(this.time,dt,this.field,mesh,physics);
    entry.aircraft.update(dt,mesh,physics,this.field,this.particles,entry.deckMotion);
    entry.cargo?.update(dt,mesh,physics,this.field,this.particles,entry.deckMotion);
  }

  hudState() {
    return {
      ship: this.phys, waveField: this.field, tsunami: this.tsunami,
      damage: this.damage, time: this.time,
      showHelp: this.showHelp, paused: this.paused,
      mode:this.mode,night:this.manualNight,meteors:this.meteors,weapons:this.shipMesh.userData.weapons,
      periscope:this.shipMesh.userData.periscope,aircraft:this.activeVessel.aircraft,
    };
  }

  showResult() {
    const t = this.tsunami;
    const capsized = this.damage.flood > 0.5 || this.phys.capsized;
    this.screens.showResult({
      title: this.damage.grounding?'触 礁 沉 没':capsized ? '舰 体 倾 覆' : '舰 体 沉 没',
      sub: this.damage.grounding?'舰体触礁破损，持续进水，75 秒后沉没。':capsized
        ? '横摇超过复原力矩极限，飞行甲板边缘入水，舰体丧失稳性。'
        : '大量进水导致储备浮力耗尽，舰体缓慢下沉。',
      roll: t.peakRoll * 57.2958,
      pitch: t.peakPitch * 57.2958,
      wave: t.height || 0,
      time: this.lostAt ?? this.time,
    });
    this.hud.show(false);
  }

  render() {
    if(this.mode==='city'&&this.city){
      this.renderer.render(this.city.scene,this.city.camera);
      return;
    }
    for(const entry of this.vesselActors)if(entry.mesh.visible){entry.mesh.userData.weapons.syncTransforms();entry.cargo?.cull(this.camera);}
    this.solidWater.update(this.activeActors.map(a=>a.mesh));
    document.getElementById('periscopeView').hidden=!this.shipMesh.userData.periscope?.mirrorView(this.rig.mode)||this.paused||this.showHelp||!this.hud.el.hud.classList.contains('on');
    this.updateSearchlights();this.ocean.setSun(this.skySys.sunDir,this.skySys.sunLight.color);
    this.ocean.setCamDist(this.camera.position.distanceTo(this.phys.position));
    // grid follows the SHIP so the finest cells always sit at the waterline
    this.ocean.update(this.time, this.phys.position, this.field);
    this.ocean.uniforms.uSunStrength.value = this.skySys.sunLight.intensity;
    this.waterReflection.update(this.renderer, this.scene, this.camera,
      [this.skySys.sky,this.skySys.clouds.mesh,this.ocean.mesh,...this.vesselActors.flatMap(v=>[v.waterFX.foam,v.waterFX.drops]),this.particles.points,this.rain.mesh,this.battleEffects.group]);
    this.composer ? this.composer.render() : this.renderer.render(this.scene, this.camera);
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.city?.resize(w,h,this.renderer.getPixelRatio());
    const {width,height}=this.renderer.domElement;
    this.composer?.setSize(width,height);
    this.waterReflection.resize(Math.ceil(w * 0.5), Math.ceil(h * 0.5));
    for(const v of this.vesselActors)v.waterFX.resize(h,this.renderer.getPixelRatio());
  }

  /**
   * Fast-forward the simulation by `seconds` at a fixed 60 Hz.
   * Used by the offline capture tooling: software-rendered browsers run far
   * below real time, so the tsunami encounter would otherwise take minutes of
   * wall clock to reach.
   */
  advance(seconds, stepHz = 60) {
    const h = 1 / stepHz;
    const n = Math.max(1, Math.round(seconds * stepHz));
    for (let i = 0; i < n; i++) this.step(h);
    return this.mode==='city'?this.city.time:this.time;
  }
}

const game = new Game();
game.boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('barMsg');
  if (el) el.textContent = `启动失败: ${e.message}`;
});
window.__game = game;
