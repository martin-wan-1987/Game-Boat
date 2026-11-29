import * as THREE from 'three';
import {createCityLandscape, SECTOR_COUNT, shorePoint, wallHeight} from './city-landscape.js';

const TAU = Math.PI * 2;
const MIN_INTERVAL = 10, MAX_INTERVAL = 20, WAVE_SPEED = 30;
const AFTER_IMPACT = 23; // Seconds for the crest to cross the island and fade into open water.
const WAVE_SLOTS = Math.ceil(AFTER_IMPACT / MIN_INTERVAL) + 1;
const MAX_LEVEL = 4;
const SHORE_SAMPLES = 512;
const coast = Array.from({length: SHORE_SAMPLES}, (_, i) => {
  const angle = (i + .5) * TAU / SHORE_SAMPLES;
  return {...shorePoint(angle), sector: Math.floor(i * SECTOR_COUNT / SHORE_SAMPLES)};
});
const islandRadius = Math.max(...coast.map(p => Math.hypot(p.x, p.z)));
const compass = ['北','东北','东','东南','南','西南','西','西北'];

// Arrival is the time the traveling crest reaches the leading support point of
// the actual sea wall. Direction, countdown, spray and water use that same front.
function nextWave(previousImpact) {
  const bearing = Math.random() * TAU;
  const dx = -Math.sin(bearing), dz = -Math.cos(bearing);
  let first = coast[0], projection = Infinity;
  for (const p of coast) {
    const along = dx * p.x + dz * p.z;
    if (along < projection) { projection = along; first = p; }
  }
  return {
    impact: previousImpact + MIN_INTERVAL + Math.random() * (MAX_INTERVAL - MIN_INTERVAL),
    height: 7 + Math.random() * 10.5, direction: compass[Math.round(8 * bearing / TAU) % 8],
    dx, dz, projection, sector: first.sector,
  };
}

const frontGLSL = /* glsl */`
  const int SLOTS = ${WAVE_SLOTS};
  uniform vec4 fronts[SLOTS]; // travel direction, current crest coordinate, height
  uniform float clockTime;
  vec2 waveAt(vec2 p) {
    float total = 0., breaking = 0.;
    for (int i=0; i<SLOTS; i++) {
      vec4 wave = fronts[i];
      float ahead = dot(wave.xy,p)-wave.z;
      float width = mix(31., 10., smoothstep(-10., 4., ahead));
      float q = ahead / width;
      float crest = exp(-q*q);
      float trough = (ahead + 43.)/22.;
      total += wave.w*(crest-.12*exp(-trough*trough));
      breaking = max(breaking, wave.w*exp(-pow(abs(ahead+2.)/12.,2.)));
    }
    return vec2(total, breaking);
  }
`;
const shoreGLSL = /* glsl */`
  uniform sampler2D shoreProfile;
  // R encodes shoreline radius in metres, G the height of this sector's crown.
  vec2 coastAt(vec2 p) {
    float angle = atan(p.x, p.y+.00001) / 6.2831853;
    return texture2D(shoreProfile,vec2(fract(angle),.5)).rg*vec2(255.,32.);
  }
`;
const noiseGLSL = /* glsl */`
  float hash21(vec2 p){ p=fract(p*vec2(.1031,.11369));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x); }
  float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
`;

function makeWater(uniforms) {
  const geometry = new THREE.PlaneGeometry(2, 2, 192, 192);
  geometry.rotateX(-Math.PI/2);
  const pos = geometry.attributes.position;
  const spread = (x) => 2650 * Math.sinh(x*4) / Math.sinh(4);
  for (let i=0; i<pos.count; i++) pos.setXYZ(i,spread(pos.getX(i)),0,spread(pos.getZ(i)));
  geometry.computeBoundingSphere();
  const mat = new THREE.ShaderMaterial({uniforms,
    vertexShader: /* glsl */`
      ${frontGLSL} ${shoreGLSL}
      varying vec3 seaPosition;
      varying float crest, shoreDistance;
      void main() {
        vec2 p = position.xz;
        vec2 profile = coastAt(p);
        shoreDistance = length(p)-profile.x;
        vec2 surge = waveAt(p);
        float chop = .44*sin(dot(p,vec2(.074,.09))-clockTime*1.15) + .31*cos(dot(p,vec2(.123,-.035))-clockTime*1.4);
        float head = surge.x+chop;
        float spill = smoothstep(profile.y,profile.y+2.,head);
        // Run-up reaches the seaward face. Water crossing the crown runs down the landward face.
        float transmitted = mix(spill*.91,1.,smoothstep(-4.,1.,shoreDistance));
        seaPosition = vec3(p.x,head*transmitted,p.y);
        crest = surge.y*transmitted;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(seaPosition,1.);
      }`,
    fragmentShader: /* glsl */`
      uniform float clockTime;
      varying vec3 seaPosition;
      varying float crest, shoreDistance;
      ${noiseGLSL}
      void main() {
        vec2 p = seaPosition.xz;
        vec3 normal = normalize(cross(dFdx(seaPosition), dFdy(seaPosition)));
        vec3 view = normalize(cameraPosition-seaPosition);
        vec3 light = normalize(vec3(-.55,.75,.42));
        float ripple = sin(p.x*.49+p.y*.16-clockTime*1.5+sin(p.y*.11)) + .6*cos(p.x*.24-p.y*.42+clockTime);
        normal = normalize(normal+vec3(ripple*.05,0.,.045*sin(p.y*.48+clockTime+p.x*.18)));
        float fresnel = pow(1.-max(0.,dot(normal,view)),3.);
        float shoal = 1.-smoothstep(5.,78.,shoreDistance);
        vec3 ocean = mix(vec3(.016,.073,.108),vec3(.024,.23,.23),shoal);
        ocean *= .64+.65*max(dot(normal,light),0.);
        ocean = mix(ocean,vec3(.37,.55,.61),fresnel*.81);
        float gleam = pow(max(dot(reflect(-light,normal),view),0.),55.);
        ocean += vec3(1.,.81,.59)*gleam*.95;
        float drift = grain(p*.090+vec2(-clockTime*.17,clockTime*.066));
        float lace = grain(p*.29+vec2(drift*1.9,clockTime*.12));
        float froth = smoothstep(4.2,12.,crest)*(0.26 + .92*smoothstep(.28,.73,drift*.63+lace*.37));
        float rim = (1.-smoothstep(1.5,7.,abs(shoreDistance-2.6))) * smoothstep(.23,.72,drift+ripple*.08)*.49;
        ocean = mix(ocean,vec3(.78,.91,.88),clamp(froth+rim,0.,.97));
        float haze = smoothstep(600.,2250.,distance(cameraPosition,seaPosition));
        gl_FragColor=vec4(mix(ocean,vec3(.43,.55,.58),haze*.83),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(geometry,mat);
}

function makeSpray(uniforms) {
  const sprayPerSample=4, positions=[], seeds=[];
  for (let i=0; i<coast.length*sprayPerSample; i++) {
    const a=(i+.5)*TAU/(coast.length*sprayPerSample), p=shorePoint(a);
    positions.push(p.x,0,p.z);
    // Stable independent release times and trajectories for each droplet.
    seeds.push((i*.61803399)%1,(i*.75487767)%1,(i*.41421356)%1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('seeds',new THREE.Float32BufferAttribute(seeds,3));
  return new THREE.Points(geometry,new THREE.ShaderMaterial({uniforms,
    transparent:true,depthWrite:false,
    vertexShader: /* glsl */`
      ${frontGLSL} ${shoreGLSL}
      uniform float pointScale;
      attribute vec3 seeds;
      varying float opacity;
      void main(){
        vec2 base=position.xz, outward=normalize(base), side=vec2(-outward.y,outward.x);
        float head=waveAt(base).x, crown=coastAt(base).y;
        float age=fract(clockTime*.9+seeds.x);
        float force=smoothstep(1.,10.,head);
        float lift=4.*age*(1.-age)*head*(.32+.85*seeds.y);
        float over=smoothstep(crown,crown+2.,head);
        vec2 kick=(outward*mix(1.,-1.,over)+side*(seeds.z-.5))*(2.+age*(4.+head*.5));
        vec3 p=vec3(base.x+kick.x, max(0.,min(crown,head))+max(0.,lift),base.y+kick.y);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        opacity=force*(1.-age)*(.55+seeds.z*.4);
        gl_PointSize=clamp(pointScale*(1.2+seeds.y*2.3)/-mv.z,1.,18.);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      varying float opacity;
      void main(){float r=length(gl_PointCoord-.5)*2.;float a=(1.-smoothstep(.10,1.,r))*opacity;
        if(a<.02)discard;gl_FragColor=vec4(.78,.91,.93,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

function makeSky(uniforms) {
  return new THREE.Mesh(new THREE.SphereGeometry(3600,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms,
    vertexShader: `varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform float clockTime;
      varying vec3 ray;
      ${noiseGLSL}
      void main(){
        vec3 dir=normalize(ray);float up=max(.0,dir.y);
        vec3 light=normalize(vec3(-.55,.75,.42));
        vec3 sky=mix(vec3(.49,.62,.66),vec3(.09,.30,.48),smoothstep(0.,.9,up));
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
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xadc5c9);
    this.camera = new THREE.PerspectiveCamera(45,1,1,7500);
    this.landscape = createCityLandscape();
    this.scene.add(this.landscape.group);
    const light = new THREE.HemisphereLight(0xffffff,0x91abb1,1.9);
    const sun = new THREE.DirectionalLight(0xffe1b9,2.6);
    sun.position.set(-300,500,200);
    this.scene.add(light,sun);
    const bytes = new Uint8Array(SHORE_SAMPLES*4);
    coast.forEach((p,i) => {bytes[i*4] = Math.round(Math.hypot(p.x,p.z)); bytes[i*4+3]=255;});
    this.profile = new THREE.DataTexture(bytes,SHORE_SAMPLES,1);
    this.profile.wrapS = THREE.RepeatWrapping;
    this.profile.minFilter = this.profile.magFilter = THREE.NearestFilter;
    this.uniforms = {
      shoreProfile:{value:this.profile},
      fronts:{value:Array.from({length:WAVE_SLOTS},() => new THREE.Vector4())},
      clockTime:{value:0}, pointScale:{value:1},
    };
    this.scene.add(makeWater(this.uniforms),makeSky(this.uniforms),makeSpray(this.uniforms));
    this.reset();
    this.resize(1,1);
  }

  reset() {
    this.time=0;
    this.waveCount=0;
    this.supplies=4;
    this.lastOutcome='';
    this.waves=[nextWave(0)];
    this.selectedSector=this.incoming.sector;
    for (let sector=0;sector<SECTOR_COUNT;sector++) this.landscape.setLevel(sector,0);
    this.landscape.setSelected(this.selectedSector);
    this.syncProfile();
    this.syncWater();
    this.yaw=Math.atan2(-this.incoming.dx,-this.incoming.dz)+1.1;
    this.elevation=.65;
    this.magnification=1;
    this.positionCamera();
  }

  get incoming() { return this.waves[this.waves.length-1]; }

  get status() {
    const next=this.incoming, level=this.landscape.getLevel(this.selectedSector);
    return {
      waveCount:this.waveCount, secondsToImpact:Math.max(0,next.impact-this.time),
      direction:next.direction, targetSector:next.sector, incomingHeight:next.height,
      selectedSector:this.selectedSector, sectorCount:SECTOR_COUNT, wallHeight:wallHeight(level),
      level, maxLevel:MAX_LEVEL, supplies:this.supplies, lastOutcome:this.lastOutcome,
    };
  }

  update(dt) {
    this.time+=dt;
    while (this.time>=this.incoming.impact) {
      const hit=this.incoming;
      const held=wallHeight(this.landscape.getLevel(hit.sector))>=hit.height;
      this.waveCount++;
      this.supplies++;
      this.lastOutcome=`第${this.waveCount}波 · ${hit.sector+1}号堤${held?'挡住海啸':'遭遇漫顶'}`;
      this.waves.push(nextWave(hit.impact));
    }
    while (this.time-this.waves[0].impact>AFTER_IMPACT) this.waves.shift();
    this.syncWater();
  }

  select(step) {
    this.selectedSector=THREE.MathUtils.euclideanModulo(this.selectedSector+step,SECTOR_COUNT);
    this.landscape.setSelected(this.selectedSector);
  }

  reinforce() {
    const level=this.landscape.getLevel(this.selectedSector);
    if (level===MAX_LEVEL || this.supplies===0) return false;
    this.landscape.setLevel(this.selectedSector,level+1);
    this.supplies--;
    this.syncProfile();
    return true;
  }

  syncProfile() {
    const data=this.profile.image.data;
    coast.forEach((p,i)=>{data[i*4+1]=Math.round(wallHeight(this.landscape.getLevel(p.sector))/32*255);});
    this.profile.needsUpdate=true;
  }

  syncWater() {
    this.uniforms.clockTime.value=this.time;
    const fronts=this.uniforms.fronts.value;
    for(let i=0;i<fronts.length;i++) {
      const w=this.waves[i];
      if(w) {
        const age=this.time-w.impact;
        const amplitude=w.height*(1-THREE.MathUtils.smoothstep(age,AFTER_IMPACT-5,AFTER_IMPACT));
        fronts[i].set(w.dx,w.dz,w.projection+age*WAVE_SPEED,amplitude);
      } else fronts[i].set(0,0,0,0);
    }
  }

  resize(width,height) {
    this.camera.aspect=width/Math.max(height,1);
    this.camera.updateProjectionMatrix();
    this.uniforms.pointScale.value=height/(2*Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2)));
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
    // Fit the full shoreline inside the narrower of the horizontal/vertical FOV.
    const halfAngle=Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))*Math.min(1,this.camera.aspect));
    const radius=(islandRadius+18)/Math.sin(halfAngle)*this.magnification;
    const horizontal=radius*Math.cos(this.elevation);
    this.camera.position.set(Math.sin(this.yaw)*horizontal,22+Math.sin(this.elevation)*radius,Math.cos(this.yaw)*horizontal);
    this.camera.lookAt(0,22,0);
    this.camera.updateMatrixWorld();
  }
}
