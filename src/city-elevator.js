import * as THREE from 'three';
import {PORT_ANGLE, SECTOR_COUNT} from './city-coast.js';

const TAU = Math.PI * 2;
const CABIN_HEIGHT = 3.3;
const CABIN_FLOOR = .32;
const TRAVEL_SPEED = 3.2;
const APPROACH_RADIUS = 9;

/**
 * A vertical passenger lift between the city road and the inner sea-wall
 * platform.  The elevator owns one scalar phase.  Geometry and player pose
 * both derive from that phase, so a request cannot teleport the cabin.
 */
export class CityElevator {
  constructor(landscape, {angle = PORT_ANGLE + .18, inward = 12} = {}) {
    this.landscape = landscape;
    this.angle = angle;
    this.inward = inward;
    this.progress = 0;
    this.targetProgress = 0;
    this.direction = 0;
    this.moving = false;
    this.speed = TRAVEL_SPEED;

    this.group = new THREE.Group();
    this.group.name = '堤坝乘客电梯';
    this.group.rotation.y = angle;
    this.cabin = new THREE.Group();
    this.cabin.name = '电梯轿厢';
    this.group.add(this.cabin);

    this.frameMaterial = new THREE.MeshLambertMaterial({color: 0x5d7775});
    this.railMaterial = new THREE.MeshLambertMaterial({color: 0xc2b27e});
    this.platformMaterial = new THREE.MeshLambertMaterial({color: 0x8e9b95});
    this.cabinMaterial = new THREE.MeshLambertMaterial({color: 0xb88755});
    this.glassMaterial = new THREE.MeshLambertMaterial({color: 0x6c9ca0, transparent: true, opacity: .68});
    this._buildGeometry();
    this.reset();
  }

  _buildGeometry() {
    const frame = new THREE.BoxGeometry(1, 1, 1);
    const beam = (name, x, y, z, width, height, depth, material, parent = this.group) => {
      const mesh = new THREE.Mesh(frame, material);
      mesh.name = name;
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, depth);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.columns = [-3.9, 3.9].flatMap(x => [-3.9, 3.9].map(z =>
      beam('电梯井立柱', x, 0, z, .62, 1, .62, this.frameMaterial)));
    this.crossBeams = [
      beam('底部横梁', 0, .3, -3.9, 8.4, .42, .5, this.frameMaterial),
      beam('底部横梁', 0, .3, 3.9, 8.4, .42, .5, this.frameMaterial),
      beam('顶部横梁', 0, 0, -3.9, 8.4, .42, .5, this.frameMaterial),
      beam('顶部横梁', 0, 0, 3.9, 8.4, .42, .5, this.frameMaterial),
    ];
    this.basePlatform = beam('岸线电梯平台', 0, .18, 0, 10.4, .36, 10.4, this.platformMaterial);
    this.topPlatform = beam('坝顶电梯平台', 0, 0, 0, 10.4, .36, 10.4, this.platformMaterial);
    this.topPlatform.position.y = 0;
    for (const z of [-4.9, 4.9]) beam('平台护栏', 0, 0, z, 10.4, 1.25, .16, this.railMaterial);
    for (const x of [-4.9, 4.9]) beam('平台护栏', x, 0, 0, .16, 1.25, 10.4, this.railMaterial);

    beam('轿厢底板', 0, CABIN_FLOOR, 0, 5.6, .32, 5.6, this.cabinMaterial, this.cabin);
    for (const x of [-2.65, 2.65]) for (const z of [-2.65, 2.65])
      beam('轿厢立柱', x, CABIN_HEIGHT / 2, z, .18, CABIN_HEIGHT, .18, this.railMaterial, this.cabin);
    for (const z of [-2.65, 2.65]) beam('轿厢玻璃', 0, CABIN_HEIGHT / 2, z, 5.25, CABIN_HEIGHT - .35, .08, this.glassMaterial, this.cabin);
    for (const x of [-2.65, 2.65]) beam('轿厢玻璃', x, CABIN_HEIGHT / 2, 0, .08, CABIN_HEIGHT - .35, 5.25, this.glassMaterial, this.cabin);
    beam('轿厢顶梁', 0, CABIN_HEIGHT, 0, 5.8, .22, 5.8, this.railMaterial, this.cabin);
    this._cabY = CABIN_FLOOR;
  }

  _sector() {
    return Math.floor(THREE.MathUtils.euclideanModulo(this.angle, TAU) / (TAU / SECTOR_COUNT));
  }

  reset() {
    this.progress = 0;
    this.targetProgress = 0;
    this.direction = 0;
    this.moving = false;
    this.riding = false;
    this.platformY = undefined;
    this.sync();
  }

  /** Re-projects the station against the landscape's authoritative terrain. */
  sync() {
    const coast = this.landscape.coastPoint(this.angle);
    const radialX = Math.sin(this.angle), radialZ = Math.cos(this.angle);
    const centerRadius = Math.hypot(coast.x, coast.z) - this.inward;
    this.x = radialX * centerRadius;
    this.z = radialZ * centerRadius;
    this.baseY = this.landscape.groundHeight(this.x, this.z) + .04;
    this.topY = this.landscape.wallCrestY(this._sector()) + .08;
    this.span = Math.max(2, this.topY - this.baseY);
    this.group.position.set(this.x, this.baseY, this.z);
    this.columns.forEach(column => { column.scale.y = this.span; column.position.y = this.span / 2; });
    this.crossBeams[2].position.y = this.span;
    this.crossBeams[3].position.y = this.span;
    this.topPlatform.position.y = this.span;
    this._applyCabin();
  }

  _applyCabin() {
    const y = this.progress * Math.max(0, this.span - CABIN_FLOOR);
    this._cabY = CABIN_FLOOR + y;
    this.cabin.position.y = y;
  }

  get base() { return {x: this.x, y: this.baseY, z: this.z}; }
  get top() { return {x: this.x, y: this.topY, z: this.z}; }
  get cabinY() { return this.baseY + this._cabY; }
  get heading() { return this.angle; }
  get playerPoint() { return {x:this.x, y:this.baseY, z:this.z}; }
  get status() {
    return {prompt:this.prompt, progress:this.progress, moving:this.moving,
      riding:this.riding, direction:this.direction, base:this.base, top:this.top,
      cabinY:this.cabinY};
  }
  get prompt() {
    if (this.moving) return this.direction > 0 ? '电梯上行中' : '电梯下行中';
    if (this.riding) return '按 E 下轿 · 再按 E 启动电梯';
    return this.progress < .5 ? '按 E 登上堤坝电梯' : '按 E 返回岸线平台';
  }

  /** Returns true when a player can use either station. */
  canInteract(position) {
    const horizontal = Math.hypot(position.x - this.x, position.z - this.z);
    const stationY = this.progress < .5 ? this.baseY : this.topY;
    const vertical = Number.isFinite(position.y) ? Math.abs(position.y - stationY) <= 5.5 : true;
    return horizontal <= APPROACH_RADIUS && vertical;
  }

  /** Starts a ride at the nearest station. Returns false while already moving. */
  trigger(position) {
    if (this.moving || !this.canInteract(position)) return false;
    if (this.riding) {
      this.riding=false;
      position.y=this.cabinY;
      return true;
    }
    position.x=this.x;position.z=this.z;position.y=this.cabinY;
    this.targetProgress = this.progress < .5 ? 1 : 0;
    this.direction = Math.sign(this.targetProgress - this.progress);
    this.moving = this.direction !== 0;
    this.riding = this.moving;
    return this.moving;
  }

  /** Advances the cabin continuously. `targetProgress` is optional for tests. */
  update(dt, targetProgress) {
    if (targetProgress && typeof targetProgress === 'object') {
      targetProgress.y=this.cabinY;
    } else if (targetProgress !== undefined && !this.moving) {
      this.targetProgress = THREE.MathUtils.clamp(targetProgress, 0, 1);
      this.direction = Math.sign(this.targetProgress - this.progress);
      this.moving = this.direction !== 0;
    }
    if (this.moving) {
      const step = this.speed * Math.max(0, dt) / this.span;
      this.progress += this.direction * step;
      if ((this.direction > 0 && this.progress >= this.targetProgress) ||
          (this.direction < 0 && this.progress <= this.targetProgress)) {
        this.progress = this.targetProgress;
        this.moving = false;
        this.direction = 0;
        this.platformY = this.progress > .5 ? this.topY : this.baseY;
      }
      this._applyCabin();
      if (targetProgress && typeof targetProgress === 'object') {
        targetProgress.y=this.moving ? this.cabinY : (this.progress > .5 ? this.topY : this.baseY);
      }
    }
    return this.progress;
  }

  floorFor(position) {
    if (this.riding) return this.cabinY;
    if (this.platformY !== undefined && Math.hypot(position.x-this.x,position.z-this.z)<=8)
      return this.platformY;
    return this.landscape.groundHeight(position.x,position.z);
  }

  /** World-space point where a rider's feet should be placed. */
  riderPoint(out = new THREE.Vector3()) {
    return out.set(this.x, this.cabinY, this.z);
  }
}
