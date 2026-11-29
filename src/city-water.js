import * as THREE from 'three';
import {CityWaveField, runoffHead, inlandLimit, shoaling, seaSurge} from './city-wave.js';
import {STORM_HEIGHT_LIMIT, filteredStormAt, stormGLSL, stormShelter} from './city-storm.js';
import {citySkyGLSL, createCitySkyUniforms} from './city-sky.js';
import {waterOptics, waterShadowVertex} from './water-optics.js';

const TAU = 2 * Math.PI;

// Each angular row starts on the same coast polygon as the wall. No triangle
// connects the outer sea to the inner runoff mesh across a defended shoreline.
function ribbon(rows,inland) {
  const steps=inland ? 72 : 144, rowLength=steps+1, count=rows*rowLength;
  const positions=new Float32Array(3*count), distances=new Float32Array(count);
  const ridges=new Float32Array(count), coastal=new Float32Array(3*count), gains=new Float32Array(count);
  const spacing=new Float32Array(count), indices=[];
  const offsets=Float64Array.from({length:rowLength},(_,col)=>{
    const f=col/steps;
    return inland ? -f : 6400*Math.expm1(f*4.5)/Math.expm1(4.5);
  });
  for(let row=1;row<rows;row++) for(let col=1;col<=steps;col++) {
    const c=row*rowLength+col, d=c-1, b=c-rowLength, a=b-1;
    if(inland) indices.push(a,d,b,d,c,b);
    else indices.push(a,b,d,d,b,c);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
  geometry.setAttribute('coastal',new THREE.BufferAttribute(coastal,3));
  if(!inland) geometry.setAttribute('spacing',new THREE.BufferAttribute(spacing,1));
  const channels=inland ? 2 : 3;
  const levels=new THREE.BufferAttribute(new Float32Array(channels*count),channels).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('surface',levels);
  geometry.setIndex(indices);
  return {geometry,levels,distances,ridges,positions,coastal,gains,spacing,rowLength,offsets,inland};
}

function surveyRow(mesh,row,profile,angleStep,landscape) {
  const {rowLength,positions,distances,coastal,ridges,gains,spacing,offsets,inland}=mesh;
  const {angle,sin,cos,radius,shoreRadius}=profile, start=row*rowLength;
  const extent=inland ? Math.min(radius,inlandLimit) : 1;
  let crest=-Infinity;
  for(let col=0;col<rowLength;col++) {
    const i=start+col,distance=extent*offsets[col],r=radius+distance;
    const x=sin*r,z=cos*r,y=landscape.groundHeight(x,z),foot=r-shoreRadius;
    positions[3*i]=x;positions[3*i+1]=inland ? y : 0;positions[3*i+2]=z;
    distances[i]=distance;coastal[3*i]=foot;coastal[3*i+1]=stormShelter(angle,foot);coastal[3*i+2]=y;
    gains[i]=shoaling(y);
    if(inland) {crest=Math.max(crest,y);ridges[i]=crest;}
  }
  if(!inland) {
    // For each point, recover the hydraulic head lost over any ridge seaward of it.
    for(let col=rowLength-1;col>=0;col--) {
      const i=start+col,local=coastal[3*i+2]/gains[i];
      ridges[i]=Math.max(0,crest-local);crest=Math.max(crest,local);
      const radialSpan=distances[start+Math.min(rowLength-1,col+1)]-distances[start+Math.max(0,col-1)];
      spacing[i]=Math.max(radialSpan*.5,(radius+distances[i])*angleStep);
    }
    profile.barrier=Math.max(profile.barrier,crest);
  }
}

function uploadRow(attribute,row,length) {
  attribute.addUpdateRange(row*length*attribute.itemSize,length*attribute.itemSize);
  attribute.needsUpdate=true;
}

const surfaceVertex = /* glsl */`
  ${waterShadowVertex}
  uniform float clockTime;
  attribute vec3 coastal;
  #ifdef INLAND
    attribute vec2 surface;
  #else
    attribute vec3 surface;
    attribute float spacing;
    varying vec4 seaField;
    ${stormGLSL}
  #endif
  varying vec3 seaPosition;
  varying float crest,shoreDistance,waterDepth,columnDepth;
  void main() {
    shoreDistance=coastal.x;
    seaPosition=position;
    #ifdef INLAND
      seaPosition.y+=surface.x;
      waterDepth=surface.y;
      crest=max(0.,surface.y)*1.8;
    #else
      vec2 radial=normalize(position.xz), along=vec2(radial.y,-radial.x);
      vec4 storm=filteredStormAt(position.xz,clockTime,shoreDistance,coastal.y,spacing);
      float freeWind=1.-smoothstep(0.,${STORM_HEIGHT_LIMIT},surface.x);
      float head=surface.x+storm.x*freeWind;
      waterDepth=head-coastal.z;
      seaPosition.y=max(coastal.z,head);
      seaField=vec4(radial*surface.y+along*surface.z,coastal.y,freeWind);
      crest=min(surface.x*.15,max(0.,waterDepth)*.9);
    #endif
    columnDepth=seaPosition.y-coastal.z;
    projectWaterShadow((modelMatrix*vec4(seaPosition,1.)).xyz);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(seaPosition,1.);
  }
`;

const surfaceFragment = /* glsl */`
  ${citySkyGLSL}
  ${waterOptics}
  uniform sampler2D rippleMap,foamMap;
  varying vec3 seaPosition;
  varying float crest,shoreDistance,waterDepth,columnDepth;
  #ifndef INLAND
    varying vec4 seaField;
    ${stormGLSL}
  #endif
  float hash21(vec2 p){p=fract(p*vec2(.1031,.11369));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
  float grain(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
  void main() {
    if(waterDepth <= .025) discard;
    vec2 p=seaPosition.xz;
    vec3 view=normalize(cameraPosition-seaPosition);
    float footprint=max(length(dFdx(p)),length(dFdy(p)));
    float windFoam=0.;
    #ifdef INLAND
      vec3 facet=normalize(cross(dFdx(seaPosition),dFdy(seaPosition)));
      vec2 baseSlope=-facet.xz/max(facet.y,.05);
    #else
      vec4 storm=filteredStormAt(p,clockTime,shoreDistance,seaField.z,footprint);
      // Fine whitecap contrast falls into the sea haze before the horizon.
      // Nearshore breakers stay readable from the elevated city camera.
      float offshoreFade=smoothstep(90.,1600.,max(0.,shoreDistance));
      float visibility=mix(1.,.07,offshoreFade)*mix(.18,1.,smoothstep(.05,.29,view.y));
      vec2 baseSlope=seaField.xy+storm.yz*seaField.w*mix(.35,1.,sqrt(visibility));
      windFoam=storm.w*seaField.w*visibility;
    #endif
    vec2 advect=vec2(clockTime*.23,-clockTime*.12);
    float broad=mix(grain(p*.032+advect*.13),.5,smoothstep(6.,20.,footprint));
    float middle=mix(grain(p*.087-advect*.062),.5,smoothstep(2.,8.,footprint));
    vec2 warp=vec2(broad,middle)*4.;
    vec2 uv=(p+warp*.55-advect)*.008;
    mat2 crossWind=mat2(.83,-.56,.56,.83);
    vec3 rough=texture2D(rippleMap,uv).rgb;
    vec3 fine=texture2D(rippleMap,crossWind*uv*3.1+advect*.004).rgb;
    vec2 resolved=1.-vec2(smoothstep(1.,8.,footprint),smoothstep(.15,2.2,footprint));
    const vec2 gains=vec2(.46,.27);
    vec2 slope=baseSlope+(2.*rough.rg-1.)*gains.x*resolved.x
      +((2.*fine.rg-1.)*crossWind)*gains.y*resolved.y;
    vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
    float variance=dot(gains*gains,vec2(unresolvedSlope(rough,resolved.x),unresolvedSlope(fine,resolved.y)));
    float alpha2=waterAlphaSquared(normal,variance);
    float fresnel=waterFresnel(dot(normal,view));
    float visibleSun=waterSunVisibility(), nl=max(dot(normal,sunDirection),0.);

    // Diffuse seabed return through a vertical water column. Skylight travels
    // down to the bed; the return path follows the refracted viewing ray.
    vec3 intoWater=refract(-view,normal,1./waterIndex);
    float pathLength=columnDepth*(1.+1./max(.001,-intoWater.y));
    vec3 bedTransmission=exp(-vec3(.32,.12,.08)*pathLength);
    vec3 body=mix(vec3(.012,.049,.078),vec3(.075,.145,.12),bedTransmission);
    body*=(.85+.26*broad)*(.76+.36*visibleSun*nl);
    vec3 reflection=reflect(-view,normal);
    float skyWeight=fresnel*skyFraction(reflection,alpha2);
    vec3 ocean=mix(body,citySkyRadiance(reflection),skyWeight);
    ocean+=sunColor*sunIntensity*visibleSun*waterSunGlint(normal,view,sunDirection,alpha2);
    float drift=grain(p*.074+warp*.41-advect*.24);
    float sheet=texture2D(foamMap,(p+warp-advect)*.021).a;
    float lace=texture2D(foamMap,(p+vec2(middle,broad)*4.+advect)*.078).a;
    float foam=max(windFoam,smoothstep(1.,15.,crest+(drift-.50)*4.))
      *(.07+.57*smoothstep(.34,.66,sheet)+.30*smoothstep(.40,.68,lace));
    float rim=(1.-smoothstep(.6,5.,abs(shoreDistance-3.)))*smoothstep(.40,.72,drift+.12*lace)*.43;
    vec3 foamLight=vec3(.77,.85,.80)*(.64+.36*visibleSun*nl);
    ocean=mix(ocean,foamLight,clamp(foam+rim,0.,.94));
    float haze=smoothstep(1400.,5800.,length(p));
    gl_FragColor=vec4(mix(ocean,horizonColor,haze),smoothstep(.025,1.1,waterDepth));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function surfaceMaterial(uniforms,inland) {
  return new THREE.ShaderMaterial({uniforms,lights:true,transparent:true,depthWrite:true, defines: inland ? {INLAND:1} : {},
    vertexShader:surfaceVertex,fragmentShader:surfaceFragment});
}

const dropsPerRay = 8;
function sprayGeometry(angles) {
  const positions=[], seeds=[], shelters=[];
  for(const {angle} of angles) {
    for(const foot of [1,0]) {
      const index=positions.length/3;
      for(let n=0;n<dropsPerRay;n++) {
        const i=index+n;
        positions.push(0,0,0);
        seeds.push((i*.61803399)%1,(i*.75487767)%1,(i*.41421356)%1);
        shelters.push(foot,stormShelter(angle,0));
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('seeds',new THREE.Float32BufferAttribute(seeds,3));
  geometry.setAttribute('breakSite',new THREE.Float32BufferAttribute(shelters,2));
  geometry.setAttribute('contact',new THREE.BufferAttribute(new Float32Array(2*positions.length/3),2).setUsage(THREE.DynamicDrawUsage));
  return geometry;
}

function sprayMaterial(uniforms) {
  return new THREE.ShaderMaterial({uniforms, transparent:true,depthWrite:false,
    vertexShader: /* glsl */`
      uniform float clockTime,pointScale;
      attribute vec2 contact,breakSite;
      attribute vec3 seeds;
      ${stormGLSL}
      varying float opacity;
      void main(){
        vec2 outward=normalize(position.xz), side=vec2(-outward.y,outward.x);
        float age=fract(clockTime*.9+seeds.x);
        vec4 wind=stormAt(position.xz,clockTime,0.,breakSite.y);
        float surf=breakSite.x*max(0.,wind.x)*wind.w;
        float pressure=min(20.,max(surf,contact.y));
        float force=smoothstep(.5,5.,pressure);
        float lift=4.*age*(1.-age)*pressure*(.30+.85*seeds.y);
        vec2 kick=(outward+side*(seeds.z-.5))*(1.5+age*(4.+pressure*.55));
        vec3 p=vec3(position.x+kick.x,max(surf,contact.x)+lift,position.z+kick.y);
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
  constructor({landscape,rippleTex,foamTex,sunDirection,horizonColor,skyUniforms=createCitySkyUniforms({sunDirection,horizonColor})}) {
    this.landscape = landscape;
    this.field = new CityWaveField(landscape);
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...skyUniforms,
      rippleMap:{value:rippleTex},foamMap:{value:foamTex},pointScale:{value:1},
    };
    this.group = new THREE.Group();
    const count=landscape.coastSegments*2;
    this.angles=Array.from({length:count+1},(_,i)=>{
      const angle=(i%count)*TAU/count;
      return {angle,sin:Math.sin(angle),cos:Math.cos(angle)};
    });
    this.outer=ribbon(this.angles.length,false);this.inner=ribbon(this.angles.length,true);
    this.sea=new THREE.Mesh(this.outer.geometry,surfaceMaterial(this.uniforms,false));
    this.sea.name='堤外海面';
    this.flood=new THREE.Mesh(this.inner.geometry,surfaceMaterial(this.uniforms,true));
    this.sea.receiveShadow=this.flood.receiveShadow=true;
    this.flood.name='堤内漫顶径流';
    this.spray=new THREE.Points(sprayGeometry(this.angles),sprayMaterial(this.uniforms));
    this.spray.name='堤面反溅浪花';
    this.group.add(this.sea,this.flood,this.spray);
    this.syncCoast();
    this.reset();
  }

  syncCoast() {
    const count=this.angles.length-1, dirty=new Uint8Array(count);
    for(let i=0;i<count;i++) {
      const profile=this.angles[i],a=profile.angle;
      const wall=this.landscape.coastPoint(a),foot=this.landscape.shorePoint(a);
      // Construction may change the slope while the completed defence is stationary.
      const grade=this.landscape.constructionPoint(a,1);
      const radius=Math.hypot(wall.x,wall.z),shoreRadius=Math.hypot(foot.x,foot.z),gradeRadius=Math.hypot(grade.x,grade.z);
      if(radius===profile.radius && shoreRadius===profile.shoreRadius && gradeRadius===profile.gradeRadius) continue;
      Object.assign(profile,{radius,shoreRadius,gradeRadius});
      // Terrain triangles interpolate the two neighbouring angular columns.
      dirty[(i+count-1)%count]=dirty[i]=dirty[(i+1)%count]=1;
    }
    if(!dirty.includes(1)) return;
    Object.assign(this.angles[count],this.angles[0]);
    const sprayPosition=this.spray.geometry.attributes.position;
    for(let row=0;row<=count;row++) {
      if(!dirty[row%count]) continue;
      const p=this.angles[row];
      p.exposed=this.landscape.exposed(p.angle);
      p.barrier=this.landscape.approachRidge(p.angle);
      for(const mesh of [this.outer,this.inner]) {
        surveyRow(mesh,row,p,TAU/count,this.landscape);
        const attrs=mesh.geometry.attributes;
        uploadRow(attrs.position,row,mesh.rowLength);uploadRow(attrs.coastal,row,mesh.rowLength);
        if(!mesh.inland) uploadRow(attrs.spacing,row,mesh.rowLength);
      }
      for(let n=0;n<2*dropsPerRay;n++) {
        const radius=n<dropsPerRay ? p.shoreRadius : p.radius;
        sprayPosition.setXYZ(row*2*dropsPerRay+n,radius*p.sin,0,radius*p.cos);
      }
      uploadRow(sprayPosition,row,2*dropsPerRay);
    }
    for(const mesh of [this.sea,this.flood,this.spray]) mesh.geometry.computeBoundingSphere();
    this.field.setApproaches(this.angles);
  }

  get incoming() { return this.field.incoming; }

  reset(time = 0) {
    this.field.reset(time);
    this.update(time);
  }

  landfall(time,levels) {
    return this.field.landfall(levels);
  }

  // Intersect the ship's vertical with the same two triangles the GPU draws.
  // This includes the loss of unresolved wave bands at larger grid spacing.
  surgeAt(x,z) {
    const {positions,distances,rowLength,levels,coastal,spacing}=this.outer;
    const count=this.angles.length-1, step=TAU/count;
    const angle=THREE.MathUtils.euclideanModulo(Math.atan2(x,z),TAU);
    const row=Math.min(count-1,Math.floor(angle/step)), phi=angle-row*step;
    const r0=this.angles[row].radius,r1=this.angles[row+1].radius,r=Math.hypot(x,z);
    const sin0=Math.sin(step-phi),sin1=Math.sin(phi),sinStep=Math.sin(step);
    if(r*(r1*sin0+r0*sin1)<r0*r1*sinStep) return 0;
    let lo=0,hi=rowLength-1;
    // Intersection of the bearing with each straight edge of the ocean rings.
    while(hi-lo>1) {
      const mid=(lo+hi)>>>1, ra=r0+distances[mid],rb=r1+distances[mid];
      if(ra*rb*sinStep < r*(rb*sin0+ra*sin1)) lo=mid;
      else hi=mid;
    }
    const a=row*rowLength+lo,b=a+1,d=a+rowLength,c=d+1;
    function bary(i,j,k) {
      const xi=positions[3*i],zi=positions[3*i+2], ux=positions[3*j]-xi,uz=positions[3*j+2]-zi;
      const vx=positions[3*k]-xi,vz=positions[3*k+2]-zi;
      const det=ux*vz-uz*vx, wj=((x-xi)*vz-(z-zi)*vx)/det, wk=(ux*(z-zi)-uz*(x-xi))/det;
      return [1-wj-wk,wj,wk];
    }
    let vertices=[a,b,d],weights=bary(a,b,d);
    if(weights[0]<0) {vertices=[d,b,c];weights=bary(d,b,c);}
    let height=0;
    for(let k=0;k<3;k++) {
      const id=vertices[k],src=id*3,surge=levels.array[src];
      const storm=filteredStormAt(positions[src],positions[src+2],this.field.time,coastal[src],coastal[src+1],spacing[id]);
      height+=weights[k]*(surge+storm.height*(1-THREE.MathUtils.smoothstep(surge,0,STORM_HEIGHT_LIMIT)));
    }
    return height;
  }

  update(time) {
    this.field.advance(time);
    this.uniforms.clockTime.value = time;
    const {outer,inner} = this;
    const sea = outer.levels.array, flood = inner.levels.array;
    const contact = this.spray.geometry.attributes.contact;
    sea.fill(0);flood.fill(0);contact.array.fill(0);
    for(let i=1;i<flood.length;i+=2) flood[i]=-inlandLimit;
    let overflowing=false;
    for(let row=0;row<this.angles.length;row++) {
      const profile=this.angles[row],{angle,radius,shoreRadius,exposed,barrier}=profile;
      const rays=this.field.raysAt(angle,radius,exposed,barrier);
      const start=row*outer.rowLength, first=row*inner.rowLength;
      let footHead=0;
      for(const ray of rays) {
        for(let i=start;i<start+outer.rowLength;i++) {
          sea[3*i]=Math.max(sea[3*i],seaSurge(ray,outer.distances[i],outer.gains[i],outer.ridges[i]));
        }
        footHead=Math.max(footHead,seaSurge(ray,shoreRadius-radius,shoaling(0),0));
        if(ray.crown===null || !ray.reached) continue;
        for(let i=first;i<first+inner.rowLength;i++) {
          const inland=-inner.distances[i];
          const signed=runoffHead(ray,inland,inner.ridges[i]);
          if(signed <= flood[2*i+1]) continue;
          const ground=inner.positions[3*i+1], drop=Math.max(0,inland-this.landscape.wallInnerCrest);
          const lip=Math.max(0,ray.crown-ground)*Math.exp(-drop*.43);
          flood[2*i]=lip+Math.max(0,signed);
          flood[2*i+1]=signed;
          overflowing ||= signed>.025;
        }
      }
      const wallHead=sea[start*3], wallBase=outer.coastal[start*3+2];
      for(let n=0;n<dropsPerRay;n++) {
        const i=(row*2*dropsPerRay+n)*2, j=i+dropsPerRay*2;
        contact.array[i]=footHead;contact.array[i+1]=footHead;
        contact.array[j]=wallHead;contact.array[j+1]=Math.max(0,wallHead-wallBase);
      }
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
