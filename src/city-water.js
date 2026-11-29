import * as THREE from 'three';
import {CityWaveField, runoffDepth, runoffReach, seaSurge} from './city-wave.js';

const TAU = 2 * Math.PI;

// Each angular row starts on the same coast polygon as the wall. No triangle
// connects the outer sea to the inner runoff mesh across a defended shoreline.
function ribbon(angles, landscape, inland) {
  const steps = inland ? 64 : 116;
  const rowLength = steps + 1, count = angles.length * rowLength;
  const positions = new Float32Array(3 * count), distances = new Float32Array(count);
  const ridges = inland ? new Float32Array(count) : null;
  const indices = [];
  for (let row = 0; row < angles.length; row++) {
    const {sin, cos, radius} = angles[row];
    let ridge = -Infinity;
    for (let col = 0; col <= steps; col++) {
      const i = row * rowLength + col, f = col / steps;
      const distance = inland ? -radius * f ** 1.45 : 3100 * Math.expm1(f * 3.5) / Math.expm1(3.5);
      const x = sin * (radius + distance), z = cos * (radius + distance);
      const y = inland ? landscape.groundHeight(x,z) : 0;
      positions.set([x,y,z], 3 * i);
      distances[i] = distance;
      if (inland) {
        ridge = Math.max(ridge,y);
        ridges[i] = ridge;
      }
      if (row > 0 && col > 0) {
        const a = i - rowLength - 1, b = i - rowLength, c = i, d = i - 1;
        if (inland) indices.push(a,d,b, d,c,b);
        else indices.push(a,b,d, d,b,c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('crossShore', new THREE.BufferAttribute(distances,1));
  // Runoff carries bed displacement and depth. The sea carries height and both slopes.
  const channels = inland ? 2 : 3;
  const levels = new THREE.BufferAttribute(new Float32Array(channels * count),channels).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('surface',levels);
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return {geometry, levels, distances, ridges, positions, rowLength};
}

const surfaceVertex = /* glsl */`
  uniform float clockTime;
  attribute float crossShore;
  #ifdef INLAND
    attribute vec2 surface;
  #else
    attribute vec3 surface;
    varying vec2 seaSlope;
  #endif
  varying vec3 seaPosition;
  varying float crest, shoreDistance, waterDepth;
  void main() {
    shoreDistance = crossShore;
    waterDepth = surface.y;
    seaPosition = position;
    seaPosition.y += surface.x;
    #ifdef INLAND
      crest = surface.y * 1.6;
    #else
      // Wind ripples die out against the toe. They add no hydraulic head to the wall.
      vec2 radial = normalize(position.xz), along = vec2(radial.y,-radial.x);
      vec2 k1 = vec2(.072,.033), k2 = vec2(-.046,.082);
      float p1 = dot(position.xz,k1)-clockTime*.94, p2 = dot(position.xz,k2)+clockTime*.64;
      float toe = smoothstep(1.,10.,crossShore);
      seaPosition.y += toe * (.23*sin(p1)+.13*sin(p2));
      seaSlope = radial*surface.y + along*surface.z + toe*(.23*cos(p1)*k1+.13*cos(p2)*k2);
      crest = surface.x;
    #endif
    gl_Position = projectionMatrix*modelViewMatrix*vec4(seaPosition,1.);
  }
`;

const surfaceFragment = /* glsl */`
  uniform float clockTime;
  uniform vec3 sunDirection,horizonColor;
  uniform sampler2D rippleMap,foamMap;
  varying vec3 seaPosition;
  varying float crest,shoreDistance,waterDepth;
  #ifndef INLAND
    varying vec2 seaSlope;
  #endif
  float hash21(vec2 p){p=fract(p*vec2(.1031,.11369));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
  float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
  void main() {
    #ifdef INLAND
      if(waterDepth <= .025) discard;
    #endif
    vec2 p=seaPosition.xz;
    vec3 view=normalize(cameraPosition-seaPosition);
    float footprint=max(length(dFdx(p)),length(dFdy(p)));
    #ifdef INLAND
      vec3 facet=normalize(cross(dFdx(seaPosition),dFdy(seaPosition)));
      vec2 baseSlope=-facet.xz/max(facet.y,.05);
    #else
      vec2 baseSlope=seaSlope;
    #endif
    vec2 advect=vec2(clockTime*.23,-clockTime*.12);
    float broad=grain(p*.032+advect*.13), middle=grain(p*.087-advect*.062);
    vec2 warp=vec2(broad,middle)*4.;
    vec2 uv=(p+warp*.55-advect)*.008;
    vec2 rough=texture2D(rippleMap,uv).rg*2.-1.;
    vec2 fine=texture2D(rippleMap,mat2(.83,-.56,.56,.83)*uv*3.1+advect*.004).rg*2.-1.;
    vec2 slope=baseSlope+rough*.46*(1.-smoothstep(1.,8.,footprint))+fine*.27*(1.-smoothstep(.15,2.2,footprint));
    vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
    float fresnel=pow(1.-max(0.,dot(normal,view)),3.);
    float shoal=1.-smoothstep(0.,76.,shoreDistance);
    vec3 ocean=mix(vec3(.019,.084,.128),vec3(.035,.145,.146),shoal)*(.85+.26*broad);
    ocean*=.76+.36*max(dot(normal,sunDirection),0.);
    ocean=mix(ocean,vec3(.30,.43,.49),fresnel*.77);
    ocean+=vec3(1.,.81,.59)*pow(max(dot(reflect(-sunDirection,normal),view),0.),65.)*.17;
    ocean*=mix(.50,1.,smoothstep(1.,9.,abs(shoreDistance)));
    float drift=grain(p*.074+warp*.41-advect*.24);
    float sheet=texture2D(foamMap,(p+warp-advect)*.021).a;
    float lace=texture2D(foamMap,(p+vec2(middle,broad)*4.+advect)*.078).a;
    float foam=smoothstep(2.,13.,crest+(drift-.50)*5.)
      *(.09+.56*smoothstep(.30,.58,sheet)+.33*smoothstep(.37,.61,lace));
    float rim=(1.-smoothstep(.6,5.,abs(shoreDistance-3.)))*smoothstep(.40,.72,drift+.12*lace)*.43;
    ocean=mix(ocean,vec3(.77,.85,.80),clamp(foam+rim,0.,.94));
    float haze=smoothstep(600.,2250.,distance(cameraPosition,seaPosition));
    gl_FragColor=vec4(mix(ocean,horizonColor,haze),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function surfaceMaterial(uniforms,inland) {
  return new THREE.ShaderMaterial({uniforms, defines: inland ? {INLAND:1} : {},
    vertexShader:surfaceVertex,fragmentShader:surfaceFragment});
}

const dropsPerRay = 8;
function sprayGeometry(angles) {
  const positions = [], seeds = [];
  for (const {sin,cos,radius} of angles) {
    const index = positions.length / 3;
    for (let n=0; n<dropsPerRay; n++) {
      const i = index + n;
      positions.push(radius * sin,0,radius * cos);
      seeds.push((i*.61803399)%1,(i*.75487767)%1,(i*.41421356)%1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('seeds',new THREE.Float32BufferAttribute(seeds,3));
  geometry.setAttribute('contact',new THREE.BufferAttribute(new Float32Array(positions.length/3),1).setUsage(THREE.DynamicDrawUsage));
  return geometry;
}

function sprayMaterial(uniforms) {
  return new THREE.ShaderMaterial({uniforms, transparent:true,depthWrite:false,
    vertexShader: /* glsl */`
      uniform float clockTime,pointScale;
      attribute float contact;
      attribute vec3 seeds;
      varying float opacity;
      void main(){
        vec2 outward=normalize(position.xz), side=vec2(-outward.y,outward.x);
        float age=fract(clockTime*.9+seeds.x);
        float force=smoothstep(1.,10.,contact);
        float lift=4.*age*(1.-age)*contact*(.32+.85*seeds.y);
        vec2 kick=(outward+side*(seeds.z-.5))*(1.5+age*(4.+contact*.6));
        vec3 p=vec3(position.x+kick.x,contact+lift,position.z+kick.y);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        opacity=force*(1.-age)*(.32+.38*seeds.z);
        gl_PointSize=clamp((.36+seeds.y*.95)*pointScale/max(1.,-mv.z),1.,45.);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */`
      varying float opacity;
      void main(){
        float a=(1.-smoothstep(.10,1.,length(gl_PointCoord-.5)*2.))*opacity;
        if(a<.02) discard;
        gl_FragColor=vec4(.78,.91,.93,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export class CityWater {
  constructor({landscape,rippleTex,foamTex,sunDirection,horizonColor}) {
    this.landscape = landscape;
    this.field = new CityWaveField();
    this.uniforms = {
      rippleMap:{value:rippleTex},foamMap:{value:foamTex},sunDirection:{value:sunDirection},
      horizonColor:{value:horizonColor},clockTime:{value:0},pointScale:{value:1},
    };
    this.group = new THREE.Group();
    this.sea = new THREE.Mesh(undefined,surfaceMaterial(this.uniforms,false));
    this.sea.name = '堤外海面';
    this.flood = new THREE.Mesh(undefined,surfaceMaterial(this.uniforms,true));
    this.flood.name = '堤内漫顶径流';
    this.spray = new THREE.Points(undefined,sprayMaterial(this.uniforms));
    this.spray.name = '堤面反溅浪花';
    this.group.add(this.sea,this.flood,this.spray);
    this.syncCoast();
    this.reset();
  }

  syncCoast() {
    const count = this.landscape.coastSegments * 2;
    this.angles = Array.from({length:count+1}, (_,i) => {
      const angle = (i % count) * TAU / count;
      const {x,z} = this.landscape.coastPoint(angle);
      return {angle,sin:Math.sin(angle),cos:Math.cos(angle),radius:Math.hypot(x,z)};
    });
    this.outer = ribbon(this.angles,this.landscape,false);
    this.inner = ribbon(this.angles,this.landscape,true);
    for (const [mesh,geometry] of [[this.sea,this.outer.geometry],[this.flood,this.inner.geometry],[this.spray,sprayGeometry(this.angles)]]) {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
  }

  get incoming() { return this.field.incoming; }

  reset(time = 0) {
    this.field.reset(time);
    this.update(time);
  }

  landfall(time,levels) {
    return this.field.landfall(levels);
  }

  // Vessels and the mesh query the same travelling incident/reflected wave.
  surgeAt(x,z) {
    const angle = Math.atan2(x,z);
    const point = this.landscape.coastPoint(angle);
    const radius = Math.hypot(point.x,point.z);
    const offshore = Math.hypot(x,z) - radius;
    if (offshore < 0) return 0;
    return this.field.raysAt(angle,radius).reduce((sum,ray)=>sum + seaSurge(ray,offshore),0);
  }

  update(time) {
    this.field.advance(time);
    this.uniforms.clockTime.value = time;
    const {outer,inner} = this;
    const sea = outer.levels.array, flood = inner.levels.array;
    const contact = this.spray.geometry.attributes.contact;
    sea.fill(0); flood.fill(0); contact.array.fill(0);
    let overflowing = false;
    for (let row = 0; row < this.angles.length; row++) {
      const {angle,radius} = this.angles[row];
      const rays = this.field.raysAt(angle,radius);
      for (const ray of rays) {
        const start = row * outer.rowLength, end = start + outer.rowLength;
        for (let i=start; i<end; i++) sea[3*i] += seaSurge(ray,outer.distances[i]);
        if (ray.excess <= 0) continue;
        const first = row * inner.rowLength;
        for (let i=first; i<first+inner.rowLength; i++) {
          const inland = -inner.distances[i];
          if (inland >= runoffReach(ray.excess)) break;
          const depth = runoffDepth(ray,inland,inner.ridges[i]);
          if (depth <= 0) continue;
          const ground = inner.positions[3*i+1];
          const drop = Math.max(0,inland-this.landscape.wallInnerCrest);
          const lip = Math.max(0,ray.crown-ground) * Math.exp(-drop*.43);
          flood[2*i] = Math.max(flood[2*i],lip + depth);
          flood[2*i+1] = Math.max(flood[2*i+1],depth);
          overflowing = true;
        }
      }
      const head = sea[row * outer.rowLength * 3];
      contact.array.fill(head,row*dropsPerRay,(row+1)*dropsPerRay);
    }
    // The two mesh directions are radius and coast angle. At a constant offshore
    // offset the shore itself curves, so remove its radial derivative to obtain
    // the tangent slope at a fixed world radius.
    const count = this.angles.length-1, width = outer.rowLength;
    for (let row=0; row<=count; row++) {
      const prev=(row+count-1)%count, next=(row+1)%count;
      const radius=this.angles[row].radius;
      const radiusSpan=this.angles[next].radius-this.angles[prev].radius;
      for (let col=0; col<width; col++) {
        const start=row*width, i=start+col;
        const prevCol=start+Math.max(0,col-1), nextCol=start+Math.min(width-1,col+1);
        const radial=(sea[3*nextCol]-sea[3*prevCol])/(outer.distances[nextCol]-outer.distances[prevCol]);
        const span=sea[3*(next*width+col)]-sea[3*(prev*width+col)];
        sea[3*i+1]=radial;
        sea[3*i+2]=(span-radial*radiusSpan)/((2*TAU/count)*(radius+outer.distances[i]));
      }
    }
    this.flood.visible = overflowing;
    outer.levels.needsUpdate = true;
    if (overflowing) inner.levels.needsUpdate = true;
    contact.needsUpdate = true;
  }

  resize(height,pixelRatio,fov) {
    this.uniforms.pointScale.value = height * pixelRatio / (2*Math.tan(THREE.MathUtils.degToRad(fov/2)));
  }
}
