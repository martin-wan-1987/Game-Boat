import * as THREE from 'three';
import {makeFoamTexture, makeRippleNormalTexture} from './ocean.js';
import {createCityLandscape, wallHeight} from './city-landscape.js';
import {SECTOR_COUNT} from './city-coast.js';
import {CityWater} from './city-water.js';
import {CityOperations} from './city-operations.js';
import {CityTraffic} from './city-traffic.js';

const noiseGLSL = /* glsl */`
  float hash21(vec2 p){ p=fract(p*vec2(.1031,.11369));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x); }
  float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
`;

function makeSky(uniforms) {
  return new THREE.Mesh(new THREE.SphereGeometry(3600,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthTest:false,depthWrite:false,uniforms,
    vertexShader: `varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float clockTime;
      uniform vec3 sunDirection,horizonColor;
      varying vec3 ray;
      ${noiseGLSL}
      void main(){
        vec3 dir=normalize(ray);float up=max(.0,dir.y);
        vec3 light=sunDirection;
        vec3 sky=mix(horizonColor,vec3(.09,.30,.48),smoothstep(0.,.9,up));
        vec2 p=dir.xz/(up+.17)*2.7+vec2(clockTime*.002,0.);
        float cloud=grain(p)*.52+grain(p*2.1)*.30+grain(p*4.3)*.18;
        sky=mix(sky,vec3(.78,.80,.76),smoothstep(.49,.78,cloud)*smoothstep(0.,.18,up)*.84);
        sky+=vec3(.9,.74,.48)*pow(max(dot(light,dir),0.),32.);
        gl_FragColor=vec4(sky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

export class CityHarbor {
  constructor({rippleTex=makeRippleNormalTexture(), foamTex=makeFoamTexture()} = {}) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xadc5c9);
    this.camera = new THREE.PerspectiveCamera(45,1,1,7500);
    this.landscape = createCityLandscape();
    this.sunDirection = new THREE.Vector3(-3,5,2).normalize();
    this.sun = new THREE.DirectionalLight(0xffe1b9,2.6);
    this.sun.castShadow = true;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(2048,2048);
    shadow.normalBias=.22; shadow.bias=-.00008; shadow.autoUpdate=false;
    const horizonColor = new THREE.Vector3(.49,.62,.66);
    this.water = new CityWater({landscape:this.landscape, rippleTex, foamTex, sunDirection:this.sunDirection, horizonColor});
    this.sky = makeSky({sunDirection:{value:this.sunDirection}, horizonColor:{value:horizonColor}, clockTime:{value:0}});
    this.sky.renderOrder = -1;
    this.traffic = new CityTraffic(this.landscape, (x,z) => this.water.surgeAt(x,z));
    this.scene.add(this.landscape.group, this.water.group, this.sky, this.traffic.group,
      new THREE.HemisphereLight(0xffffff,0x91abb1,1.9), this.sun);
    this.reset();
  }

  reset() {
    this.operations = new CityOperations();
    this.landscape.setExpansion(0);
    this.landscape.setHousing(0);
    this.yaw=0; this.elevation=.65; this.magnification=1;
    this.syncCoast();
    this.water.reset(0);
    this.selectedSector=this.incoming.sector;
    this.landscape.setSelected(this.selectedSector);
    this.yaw=Math.atan2(-this.incoming.dx,-this.incoming.dz)+1.1;
    this.positionCamera();
    this.update(0);
  }

  get time() { return this.operations.time; }
  get incoming() { return this.water.incoming; }

  get status() {
    const next = this.incoming, ops = this.operations.status(this.selectedSector);
    return {...ops, secondsToImpact:Math.max(0,next.impact-this.time), direction:next.direction,
      targetSector:next.sector, incomingHeight:next.height, selectedSector:this.selectedSector, wallHeight:wallHeight(ops.level)};
  }

  update(dt) {
    this.operations.advance(dt, this.water, kind => {
      if (kind === 'expand') {
        this.landscape.setExpansion(this.operations.expansions);
        this.syncCoast();
      } else {
        this.landscape.setHousing(this.operations.housing);
        this.sun.shadow.needsUpdate = true;
      }
    });
    this.water.update(this.time);
    this.traffic.update(this.time, this.operations.logistics, this.operations.rescue);
    this.sky.material.uniforms.clockTime.value = this.time;
  }

  select(step) {
    this.selectedSector=THREE.MathUtils.euclideanModulo(this.selectedSector+step,SECTOR_COUNT);
    this.landscape.setSelected(this.selectedSector);
  }

  reinforce() {
    if (!this.operations.reinforce(this.selectedSector)) return false;
    this.landscape.setLevel(this.selectedSector, this.operations.levels[this.selectedSector]);
    this.sun.shadow.needsUpdate = true;
    return true;
  }

  build(kind) { return this.operations.build(kind); }

  syncCoast() {
    const levels = this.operations.levels;
    levels.forEach((level, sector) => this.landscape.setLevel(sector, level));
    this.water.syncCoast(levels);
    const bounds = this.landscape.outerRadius + 25;
    this.sun.position.copy(this.sunDirection).multiplyScalar(bounds * 2);
    const shadow = this.sun.shadow;
    Object.assign(shadow.camera,{left:-bounds,right:bounds,top:bounds,bottom:-bounds,near:bounds*.55,far:bounds*3.45});
    shadow.camera.updateProjectionMatrix();
    shadow.needsUpdate = true;
    this.positionCamera();
  }

  resize(width,height,pixelRatio=1) {
    this.camera.aspect=width/Math.max(height,1);
    this.water.resize(height,pixelRatio,this.camera.fov);
    this.positionCamera();
  }

  orbit(dx,dy) {
    this.yaw-=dx*.006;
    this.elevation=THREE.MathUtils.clamp(this.elevation+dy*.004,.27,1.35);
    this.positionCamera();
  }

  zoom(delta) {
    this.magnification=THREE.MathUtils.clamp(this.magnification*Math.exp(delta*.0014),.44,1.75);
    this.positionCamera();
  }

  positionCamera() {
    const halfAngle=Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))*Math.min(1,this.camera.aspect));
    const radius=(this.landscape.outerRadius+18)/Math.sin(halfAngle)*this.magnification;
    this.camera.far = Math.max(7500, radius + this.landscape.outerRadius + this.sky.geometry.parameters.radius);
    this.camera.updateProjectionMatrix();
    const horizontal=radius*Math.cos(this.elevation);
    this.camera.position.set(Math.sin(this.yaw)*horizontal,35+Math.sin(this.elevation)*radius,Math.cos(this.yaw)*horizontal);
    this.camera.lookAt(0,35,0);
    this.camera.updateMatrixWorld();
    this.sky.position.copy(this.camera.position);
  }
}
