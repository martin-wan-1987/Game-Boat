import * as THREE from 'three';
import {makeFoamTexture, makeRippleNormalTexture} from './ocean.js';
import {createCityLandscape} from './city-landscape.js';
import {TERRACE_Y, wallCrown, wallHeight} from './city-mountain.js';
import {SECTOR_COUNT} from './city-coast.js';
import {CityWater} from './city-water.js';
import {CityOperations} from './city-operations.js';
import {CityTraffic} from './city-traffic.js';
import {CityReclamation} from './city-reclamation.js';

const openingYaw=-2.66, openingElevation=.27;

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
        vec2 p=dir.xz/(up+.11)*1.35+clockTime*vec2(.008,-.003);
        vec2 curl=vec2(grain(p*.67),grain(p*.67+8.4));
        p=(p+1.7*curl)*vec2(.8,1.26);
        float cloud=grain(p)*.56+grain(p*2.1)*.28+grain(p*4.3)*.16;
        float light=pow(max(dot(sunDirection,dir),0.),4.);
        vec3 ceiling=mix(vec3(.41,.49,.56)+light*vec3(.27,.21,.13),
                         vec3(.047,.067,.088),smoothstep(.28,.69,cloud));
        float distanceVeil=1.-exp(-11.*up);
        vec3 sky=mix(horizonColor,ceiling,distanceVeil);
        gl_FragColor=vec4(sky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

export class CityHarbor {
  constructor({rippleTex=makeRippleNormalTexture(), foamTex=makeFoamTexture()} = {}) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8199a1);
    this.camera = new THREE.PerspectiveCamera(45,1,1,7500);
    this.landscape = createCityLandscape();
    this.sunDirection = new THREE.Vector3(-5,6,-2).normalize();
    this.sun = new THREE.DirectionalLight(0xf4e8cf,2.05);
    this.sun.castShadow = true;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(2048,2048);
    shadow.normalBias=.22; shadow.bias=-.00008; shadow.autoUpdate=false;
    const horizonColor = new THREE.Vector3(.30,.39,.43);
    this.water = new CityWater({landscape:this.landscape, rippleTex, foamTex, sunDirection:this.sunDirection, horizonColor});
    this.sky = makeSky({sunDirection:{value:this.sunDirection}, horizonColor:{value:horizonColor}, clockTime:{value:0}});
    this.sky.renderOrder = -1;
    this.traffic = new CityTraffic(this.landscape, (x,z) => this.water.surgeAt(x,z));
    this.reclamation = new CityReclamation(this.landscape);
    this.focus = new THREE.Vector3();
    this.overviewFocus = new THREE.Vector3();
    this.scene.add(this.landscape.group, this.water.group, this.sky, this.traffic.group, this.reclamation.group,
      new THREE.HemisphereLight(0xd8e3ea,0x879490,1.7), this.sun,this.sun.target);
    this.reset();
  }

  reset() {
    this.operations = new CityOperations();
    this.landscape.setExpansion(0,this.operations.levels);
    this.landscape.setHousing(0);
    // The first view looks past the harbour and runway towards the summit.
    this.yaw=openingYaw; this.elevation=openingElevation; this.magnification=1;
    this.overviewFocus.copy(this.landscape.viewBounds.center).lerp(new THREE.Vector3(0,TERRACE_Y,0),.70);
    this.focus.copy(this.overviewFocus);
    this.syncCoast();
    this.water.reset(0);
    this.selectedSector=this.incoming.sector;
    this.landscape.setSelected(this.selectedSector);
    this.positionCamera();
    this.update(0);
  }

  get time() { return this.operations.time; }
  get incoming() { return this.water.incoming; }

  get status() {
    const next = this.incoming, ops = this.operations.status(this.selectedSector);
    return {...ops, secondsToImpact:Math.max(0,next.impact-this.time), direction:next.direction,
      targetSector:next.sector, incomingHeight:next.height, selectedSector:this.selectedSector,
      wallHeight:wallHeight(ops.level), wallCrown:wallCrown(ops.level)};
  }

  update(dt) {
    this.operations.advance(dt, this.water, kind => {
      if (kind === 'expand') {
        this.landscape.setExpansion(this.operations.expansions,this.operations.levels);
        this.syncCoast();
      } else {
        this.landscape.setHousing(this.operations.housing);
        this.sun.shadow.needsUpdate = true;
      }
    });
    this.landscape.update(this.time);
    this.water.update(this.time);
    this.traffic.update(this.time, this.operations.logistics, this.operations.rescue);
    this.updateWorksite();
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

  updateWorksite() {
    const ops = this.operations;
    const expanding=ops.construction?.kind==='expand';
    this.reclamation.update(ops.expansions,expanding ? ops.constructionProgress : null);
    if (expanding) this.sun.shadow.needsUpdate=true;
  }

  build(kind) {
    const started = this.operations.build(kind);
    if (started && kind==='expand') {
      this.updateWorksite();
      const {angle,base,advance,sector}=this.reclamation.site;
      const radius=base+advance/2;
      this.selectedSector=sector;
      this.landscape.setSelected(sector);
      this.focus.set(radius*Math.sin(angle),wallCrown(this.operations.levels[sector]),radius*Math.cos(angle));
      this.yaw=angle+.63;
      this.elevation=.46;
      const halfWidth=58, tanHalf=Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
      this.magnification=halfWidth/(tanHalf*Math.min(1,this.camera.aspect)*this.overviewDistance);
      this.positionCamera();
    }
    return started;
  }

  syncCoast() {
    const levels = this.operations.levels;
    levels.forEach((level, sector) => this.landscape.setLevel(sector, level));
    this.water.syncCoast(levels);
    const {center,radius} = this.landscape.viewBounds, bounds=radius+25;
    this.sun.target.position.copy(center);
    this.sun.position.copy(this.sunDirection).multiplyScalar(bounds * 2).add(center);
    const shadow = this.sun.shadow;
    Object.assign(shadow.camera,{left:-bounds,right:bounds,top:bounds,bottom:-bounds,near:bounds*.55,far:bounds*3.45});
    shadow.camera.updateProjectionMatrix();
    shadow.needsUpdate = true;
    this.fitOverview();
    this.positionCamera();
  }

  fitOverview() {
    // Fit the surveyed island to both sides of the camera frustum. A bounding
    // sphere alone makes the inhabited ledge a dot on a wide desktop screen.
    const {surfacePositions}=this.landscape.viewBounds;
    const tanV=Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
    const tanH=tanV*this.camera.aspect, sinY=Math.sin(openingYaw), cosY=Math.cos(openingYaw);
    const sinE=Math.sin(openingElevation), cosE=Math.cos(openingElevation);
    let distance=0;
    for(let i=0;i<surfacePositions.count;i++) {
      const x=surfacePositions.getX(i)-this.overviewFocus.x, y=surfacePositions.getY(i)-this.overviewFocus.y;
      const z=surfacePositions.getZ(i)-this.overviewFocus.z, along=x*sinY+z*cosY;
      const right=x*cosY-z*sinY, up=y*cosE-along*sinE, front=along*cosE+y*sinE;
      distance=Math.max(distance,front+Math.abs(right)/(.88*tanH),front+Math.abs(up)/(.80*tanV));
    }
    this.overviewDistance=distance;
  }

  resize(width,height,pixelRatio=1) {
    this.camera.aspect=width/Math.max(height,1);
    this.water.resize(height,pixelRatio,this.camera.fov);
    this.fitOverview();
    this.positionCamera();
  }

  orbit(dx,dy) {
    this.yaw-=dx*.006;
    this.elevation=THREE.MathUtils.clamp(this.elevation+dy*.004,.18,1.35);
    this.positionCamera();
  }

  zoom(delta, pointer) {
    const before=this.magnification;
    const nearest=40/this.overviewDistance;
    this.magnification=THREE.MathUtils.clamp(before*Math.exp(delta*.0014),nearest,1.75);
    const {center,radius}=this.landscape.viewBounds;
    if (this.magnification<before && pointer) {
      const ray=new THREE.Raycaster();
      ray.setFromCamera(pointer,this.camera);
      const aim=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-this.focus.y),new THREE.Vector3());
      if (aim) {
        aim.sub(center).clampLength(0,radius).add(center);
        this.focus.lerp(aim,1-this.magnification/before);
      }
    } else if (this.magnification>before && before<1) {
      this.focus.lerp(this.overviewFocus,Math.min(1,(this.magnification-before)/(1-before)));
    }
    this.positionCamera();
  }

  positionCamera() {
    const sceneRadius=this.landscape.viewBounds.radius;
    const radius=this.overviewDistance*this.magnification;
    this.camera.far = Math.max(7500, radius + sceneRadius + this.sky.geometry.parameters.radius);
    this.camera.updateProjectionMatrix();
    const horizontal=radius*Math.cos(this.elevation);
    this.camera.position.set(Math.sin(this.yaw)*horizontal,Math.sin(this.elevation)*radius,Math.cos(this.yaw)*horizontal).add(this.focus);
    const p=this.camera.position;
    p.y=Math.max(p.y,this.landscape.groundHeight(p.x,p.z)+5);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
    this.sky.position.copy(this.camera.position);
  }
}
