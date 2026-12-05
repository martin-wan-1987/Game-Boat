import * as THREE from 'three';
import {makeFoamTexture, makeRippleNormalTexture} from './ocean.js';
import {createCityLandscape} from './city-landscape.js';
import {TERRACE_Y, wallCrown, wallHeight} from './city-mountain.js';
import {SECTOR_COUNT} from './city-coast.js';
import {CityWater} from './city-water.js';
import {createCitySkyUniforms,createCitySun,makeCitySky} from './city-sky.js';
import {CityOperations} from './city-operations.js';
import {CityTraffic} from './city-traffic.js';
import {CityReclamation} from './city-reclamation.js';
import {CityElevator} from './city-elevator.js';

const openingYaw=-2.66, openingElevation=.27;

export class CityHarbor {
  constructor({rippleTex=makeRippleNormalTexture(), foamTex=makeFoamTexture()} = {}) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45,1,1,7500);
    this.landscape = createCityLandscape();
    // Stations are distributed around the complete wall.  The first station
    // remains the canonical station used for the initial spawn and for older
    // callers that read `city.elevator` directly.
    const stationCount = 16;
    this.elevators = Array.from({length:stationCount}, (_, index) =>
      new CityElevator(this.landscape, {angle:-2.66 + .18 + index * Math.PI * 2 / stationCount}));
    this.elevator = this.elevators[0];
    this.sun = createCitySun();
    const skyUniforms=createCitySkyUniforms({light:this.sun});
    this.sunDirection=skyUniforms.sunDirection.value;
    this.scene.background=skyUniforms.horizonColor.value;
    this.sun.castShadow = true;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(2048,2048);
    shadow.normalBias=.22; shadow.bias=-.00008; shadow.autoUpdate=false;
    this.water = new CityWater({landscape:this.landscape, rippleTex, foamTex, skyUniforms});
    this.sky = makeCitySky(skyUniforms);
    this.traffic = new CityTraffic(this.landscape, (x,z) => this.water.surgeAt(x,z));
    this.reclamation = new CityReclamation(this.landscape);
    this.focus = new THREE.Vector3();
    this.overviewFocus = new THREE.Vector3();
    this.scene.add(this.landscape.group, ...this.elevators.map(elevator=>elevator.group), this.water.group, this.sky, this.traffic.group, this.reclamation.group,
      new THREE.HemisphereLight(0xd8e3ea,0x879490,1.7), this.sun,this.sun.target);
    this.reset();
  }

  reset() {
    this.operations = new CityOperations();
    this.landscape.setExpansion(0,this.operations.levels);
    this.landscape.setHousing(0);
    // The first view looks past the harbour and runway towards the summit.
    this.yaw=openingYaw; this.elevation=openingElevation; this.magnification=1;
    this.firstPerson = false;
    this.player = this.player || {x:0,z:0,yaw:0,pitch:0,run:false};
    this.elevators.forEach(elevator=>elevator.reset());
    const start=this.elevator.playerPoint;
    this.player.x=start.x;this.player.z=start.z;
    this.player.y=start.y;this.player.vy=0;
    this.player.yaw=this.elevator.heading + Math.PI;
    this.player.pitch=0;this.player.run=false;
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
      wallHeight:wallHeight(ops.level), wallCrown:wallCrown(ops.level),
      firstPerson:this.firstPerson,
      elevator:{...this.nearestElevator(this.player).status,near:this.player?this.nearestElevator(this.player).canInteract(this.player):false}};
  }

  update(dt,keys=new Set()) {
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
    this.walkStep(dt,keys);
    const rider=this.elevators.find(elevator=>elevator.riding);
    this.elevators.forEach(elevator=>elevator.update(dt,elevator===rider?this.player:undefined));
    this.positionCamera();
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
    this.elevators.forEach(elevator=>elevator.sync());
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
    if(this.firstPerson){this.look(dx,dy);return;}
    this.yaw-=dx*.006;
    this.elevation=THREE.MathUtils.clamp(this.elevation+dy*.004,.18,1.35);
    this.positionCamera();
  }

  look(dx,dy) {
    this.player.yaw-=dx*.004;
    this.player.pitch=THREE.MathUtils.clamp(this.player.pitch-dy*.004,-1.15,1.15);
    this.positionCamera();
  }

  nearestElevator(position=this.player) {
    return this.elevators.reduce((nearest,elevator)=>{
      if(!nearest)return elevator;
      const a=Math.hypot(position.x-elevator.x,position.z-elevator.z);
      const b=Math.hypot(position.x-nearest.x,position.z-nearest.z);
      return a<b?elevator:nearest;
    },null);
  }

  supportAt(position) {
    const elevator=this.nearestElevator(position);
    if(elevator && elevator.platformY!==undefined &&
       Math.hypot(position.x-elevator.x,position.z-elevator.z)<=8) {
      return elevator.floorFor(position);
    }
    return this.landscape.walkHeight?.(position.x,position.z,1.0);
  }

  jump() {
    if(!this.firstPerson || !this.player || this.elevators.some(elevator=>elevator.riding)) return false;
    const support=this.supportAt(this.player);
    if(!Number.isFinite(support) || this.player.y-support>.12 || this.player.vy>0) return false;
    this.player.y=support;
    this.player.vy=8.5;
    return true;
  }

  zoom(delta, pointer) {
    if(this.firstPerson){
      this.camera.fov=THREE.MathUtils.clamp(this.camera.fov*Math.exp(delta*.0014),30,70);
      this.camera.updateProjectionMatrix();
      this.positionCamera();
      return;
    }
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
    if(this.firstPerson){
      const p=this.player;
      const floor=p.y;
      this.camera.far=7500;
      this.camera.position.set(p.x,floor+1.72,p.z);
      const cp=Math.cos(p.pitch), target=new THREE.Vector3(
        p.x+Math.sin(p.yaw)*cp*20,
        floor+1.72+Math.sin(p.pitch)*20,
        p.z+Math.cos(p.yaw)*cp*20);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      this.sky.position.copy(this.camera.position);
      return;
    }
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

  walkStep(dt,keys) {
    if(!this.firstPerson || this.elevators.some(elevator=>elevator.riding) || !this.player)return;
    let forward=Number(keys.has('w'))-Number(keys.has('s'));
    let strafe=Number(keys.has('d'))-Number(keys.has('a'));
    let support=this.supportAt(this.player);
    if(Number.isFinite(support) && this.player.y<=support+.08 && this.player.vy<=0) {
      this.player.y=support;this.player.vy=0;
    }
    if(forward||strafe) {
      const length=Math.hypot(forward,strafe);
      const speed=keys.has('shift')?18:8;
      const fx=Math.sin(this.player.yaw),fz=Math.cos(this.player.yaw);
      const rx=Math.cos(this.player.yaw),rz=-Math.sin(this.player.yaw);
      let x=this.player.x+(fx*forward+rx*strafe)*speed*dt/length;
      let z=this.player.z+(fz*forward+rz*strafe)*speed*dt/length;
      // The seaward rail is a hard air-wall.  Keep the player's collision
      // capsule on the coping instead of allowing a step into empty space.
      const radial=Math.hypot(x,z), angle=Math.atan2(x,z);
      const wallRadius=this.landscape.coastRadius(angle);
      if(radial>wallRadius+.34 && radial<wallRadius+6) {
        x*= (wallRadius+.34)/radial; z*= (wallRadius+.34)/radial;
      }
      const max=this.landscape.outerRadius+1;
      const limited=Math.hypot(x,z);
      if(limited>max){x*=max/limited;z*=max/limited;}
      support=this.supportAt({x,z,y:this.player.y});
      if(support===undefined){
        const xSupport=this.supportAt({x,z:this.player.z,y:this.player.y});
        const zSupport=this.supportAt({x:this.player.x,z,y:this.player.y});
        if(xSupport!==undefined){z=this.player.z;support=xSupport;}
        else if(zSupport!==undefined){x=this.player.x;support=zSupport;}
        else support=this.supportAt(this.player);
        if(support===undefined)return;
      }
      this.player.x=x;this.player.z=z;
    }
    if(this.player.vy!==0) {
      this.player.vy-=22*Math.max(0,dt);
      this.player.y+=this.player.vy*Math.max(0,dt);
      support=this.supportAt(this.player);
      if(Number.isFinite(support) && this.player.y<=support) {
        this.player.y=support;this.player.vy=0;
      }
    }
  }

  interact() {
    if(!this.firstPerson)return false;
    return this.nearestElevator(this.player).trigger(this.player);
  }

  toggleFirstPerson() {
    this.firstPerson=!this.firstPerson;
    this.camera.fov=45;this.camera.updateProjectionMatrix();
    this.positionCamera();
  }
}
