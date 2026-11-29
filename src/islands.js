import * as THREE from 'three';
import {glslWaves} from './waves.js';
const TAU=Math.PI*2;
/** One terrain description drives the mesh, shore foam, land exclusion and
 * contact normals. Positions are shared by free and random sea modes. */
export const ISLANDS=[
  {x:900,z:-560,radius:275,height:92,phase:.7,coast:[.29,.15,.08,.04]},
  {x:2200,z:920,radius:610,height:185,phase:2.1,coast:[-.20,.22,.10,-.05]},
  {x:-1500,z:450,radius:340,height:115,phase:4.0,coast:[.12,-.24,.07,.06]},
  {x:350,z:-1810,radius:480,height:160,phase:1.6,coast:[.34,.08,-.06,.05]},
  {x:-1050,z:-1650,radius:160,height:55,phase:3.3,coast:[-.13,.18,.13,.06]},
  {x:3100,z:-1700,radius:360,height:118,phase:5.4,coast:[.24,-.17,.08,-.04]},
  {x:-3250,z:1600,radius:690,height:210,phase:1.0,coast:[.19,.20,-.12,.06]},
  {x:650,z:2380,radius:205,height:72,phase:4.5,coast:[-.26,.12,.09,.05]},
];
const hash=(x,z,seed=0)=>{const v=Math.sin(x*127.1+z*311.7+seed*73.3)*43758.5453;return v-Math.floor(v);};
function noise(x,z){
  const ix=Math.floor(x),iz=Math.floor(z),fx=x-ix,fz=z-iz,a=fx*fx*(3-2*fx),b=fz*fz*(3-2*fz);
  return (hash(ix,iz)*(1-a)+hash(ix+1,iz)*a)*(1-b)+(hash(ix,iz+1)*(1-a)+hash(ix+1,iz+1)*a)*b;
}
function relief(x,z,phase){
  let sum=0,weight=.57,frequency=1;
  for(let octave=0;octave<5;octave++){sum+=weight*(noise(x*frequency+phase*7,z*frequency-phase*3)-.5);frequency*=2.08;weight*=.47;}
  return sum;
}
// Harmonics describe long ridges, coves and headlands. The same expression
// generates the shoreline sampler, derivative and GPU land exclusion.
const COAST=[{n:2,p:1},{n:3,p:-1},{n:5,p:.7},{n:7,p:1.3}];
export const islandBound=I=>I.radius*(1+I.coast.reduce((s,a)=>s+Math.abs(a),0));
export function shoreRadius(I,a){return I.radius*(1+COAST.reduce((s,h,i)=>s+I.coast[i]*Math.sin(h.n*a+h.p*I.phase),0));}
export function shoreDerivative(I,a){return I.radius*COAST.reduce((s,h,i)=>s+I.coast[i]*h.n*Math.cos(h.n*a+h.p*I.phase),0);}
export function terrainHeight(I,x,z){
  const dx=x-I.x,dz=z-I.z,a=Math.atan2(dz,dx),r=Math.hypot(dx,dz)/shoreRadius(I,a);
  if(r>=1)return -I.height*(r-1)*.22;
  const ridges=1+.23*r*Math.sin(3*a+I.phase+3*r)+.12*r*Math.sin(9*a-I.phase+7*r);
  return I.height*Math.pow(1-r,.78)*(ridges+.40*relief(dx/I.radius*4,dz/I.radius*4,I.phase));
}
export const islandGLSL=()=>`
uniform vec4 uIslands[${ISLANDS.length}],uIslandShapes[${ISLANDS.length}];uniform float uIslandPhases[${ISLANDS.length}];
bool islandWater(vec2 p){
  for(int i=0;i<${ISLANDS.length};i++){
    vec2 d=p-uIslands[i].xy;float a=atan(d.y,d.x),phase=uIslandPhases[i];
    vec4 shape=uIslandShapes[i];
    float edge=uIslands[i].z*(1.0+${COAST.map((h,i)=>`shape[${i}]*sin(${h.n.toFixed(1)}*a+${h.p.toFixed(1)}*phase)`).join('+')});
    if(dot(d,d)<edge*edge)return true;
  }
  return false;
}`;
/** Instance low-poly trunks/crowns over the actual terrain. A dense canopy
 * and colour/height variation carry the distant silhouette at two draws. */
function forest(I,group,trunkGeometry,crownGeometry,trunkMaterial,crownMaterial){
  const step=21,bound=islandBound(I),trees=[];
  for(let x=-bound;x<bound;x+=step)for(let z=-bound;z<bound;z+=step){
    const px=I.x+x+(hash(x,z,I.phase)-.5)*step*.8,pz=I.z+z+(hash(z,x,I.phase)-.5)*step*.8;
    const y=terrainHeight(I,px,pz),slope=Math.hypot(terrainHeight(I,px+3,pz)-y,terrainHeight(I,px,pz+3)-y)/3;
    if(y>5&&slope<1.1)trees.push({x:px,y,z:pz,size:.72+hash(x,z,I.phase+1)*.72});
  }
  const trunks=new THREE.InstancedMesh(trunkGeometry,trunkMaterial,trees.length),crowns=new THREE.InstancedMesh(crownGeometry,crownMaterial,trees.length);
  const transform=new THREE.Object3D(),colour=new THREE.Color();
  trees.forEach((t,i)=>{
    const h=16*t.size;
    transform.position.set(t.x,t.y+h*.25,t.z);transform.rotation.set(0,hash(t.x,t.z,0)*TAU,0);transform.scale.set(.65*t.size,h*.5,.65*t.size);transform.updateMatrix();trunks.setMatrixAt(i,transform.matrix);
    transform.position.y=t.y+h*.72;transform.scale.set(9*t.size,h*.55,8*t.size);transform.updateMatrix();crowns.setMatrixAt(i,transform.matrix);
    colour.setHSL(.25+hash(t.x,t.z,1)*.08,.28+hash(t.z,t.x,3)*.23,.13+hash(t.x,t.z,4)*.09);crowns.setColorAt(i,colour);
  });
  trunks.name='Dense island trunks';crowns.name='Dense island canopy';
  trunks.receiveShadow=crowns.receiveShadow=true;trunks.castShadow=crowns.castShadow=true;
  trunks.computeBoundingSphere();crowns.computeBoundingSphere();group.add(trunks,crowns);return trees.length;
}
export class Islands {
  constructor(waveUniforms,foamTexture){
    this.group=new THREE.Group();this.group.name='Rocky island archipelago';
    this.uniforms={uIslands:{value:ISLANDS.map(I=>new THREE.Vector4(I.x,I.z,I.radius,I.height))},uIslandPhases:{value:ISLANDS.map(I=>I.phase)},uIslandShapes:{value:ISLANDS.map(I=>new THREE.Vector4(...I.coast))}};
    const bumpPixels=new Uint8Array(256*256*4);
    for(let z=0;z<256;z++)for(let x=0;x<256;x++){const i=(z*256+x)*4,value=Math.round(110+70*relief(x/22,z/22,2));bumpPixels.set([value,value,value,255],i);}
    const bump=new THREE.DataTexture(bumpPixels,256,256);bump.wrapS=bump.wrapT=THREE.RepeatWrapping;bump.needsUpdate=true;
    const rock=new THREE.MeshStandardMaterial({name:'Eroded coastal terrain',vertexColors:true,roughness:.94,metalness:.01,bumpMap:bump,bumpScale:.45});
    const n=128,rings=56,foamPos=[],foamUV=[],foamIndices=[],rockSites=[];
    const trunkGeometry=new THREE.CylinderGeometry(.65,1,1,5),crownGeometry=new THREE.IcosahedronGeometry(1,0);
    const trunkMaterial=new THREE.MeshStandardMaterial({color:0x65513b,roughness:1}),crownMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:1,flatShading:true});
    let treeCount=0;
    for(const I of ISLANDS){
      const positions=[],colours=[],uvs=[],indices=[];
      for(let j=0;j<=rings;j++)for(let i=0;i<=n;i++){
        const a=i/n*TAU,r=shoreRadius(I,a)*(.012+1.068*(1-j/rings)),x=I.x+Math.cos(a)*r,z=I.z+Math.sin(a)*r,y=terrainHeight(I,x,z);
        positions.push(x,y,z);uvs.push(x/55,z/55);
        const slope=Math.hypot(terrainHeight(I,x+2,z)-terrainHeight(I,x-2,z),terrainHeight(I,x,z+2)-terrainHeight(I,x,z-2))/4;
        const moss=Math.max(0,1-slope*.95)*Math.min(1,Math.max(0,(y-6)/22))*(.55+.45*noise(x/25,z/25));
        const variation=.035*(noise(x/9,z/9)-.5),wet=1-(1-Math.min(1,Math.max(0,y/9)))*.28;
        colours.push((.36+variation-moss*.16)*wet,(.37+variation-moss*.05)*wet,(.34+variation-moss*.18)*wet);
        if(j<rings&&i<n){const b=j*(n+1)+i;indices.push(b,b+n+1,b+1,b+1,b+n+1,b+n+2);}
      }
      const centre=positions.length/3;positions.push(I.x,terrainHeight(I,I.x,I.z),I.z);colours.push(.32,.35,.27);uvs.push(I.x/55,I.z/55);
      const top=rings*(n+1);for(let i=0;i<n;i++)indices.push(centre,top+i+1,top+i);
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));geo.setIndex(indices);geo.computeVertexNormals();
      const land=new THREE.Mesh(geo,rock);land.castShadow=land.receiveShadow=true;this.group.add(land);
      treeCount+=forest(I,this.group,trunkGeometry,crownGeometry,trunkMaterial,crownMaterial);
      for(let k=0;k<Math.ceil(I.radius*I.radius*.006);k++){
        const a=hash(k,I.phase)*TAU,r=shoreRadius(I,a)*Math.sqrt(hash(I.phase,k+21))*.97,x=I.x+Math.cos(a)*r,z=I.z+Math.sin(a)*r,y=terrainHeight(I,x,z);
        if(y>1&&y<I.height*.8&&hash(k+16,I.phase)<.13)rockSites.push({x,y,z,scale:2.3+hash(k+17,I.phase)*6,angle:a});
      }
      const base=foamPos.length/3;
      for(let i=0;i<=n;i++)for(const distance of [1.2,20]){
        const a=i/n*TAU,r=shoreRadius(I,a)+distance;
        foamPos.push(I.x+Math.cos(a)*r,0,I.z+Math.sin(a)*r);foamUV.push(a*I.radius/12,(distance-1.2)/18.8);
        if(i<n&&distance===1.2){const b=base+2*i;foamIndices.push(b,b+1,b+2,b+1,b+3,b+2);}
      }
    }
    const boulders=new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1,1),
      new THREE.MeshStandardMaterial({color:0x65716b,roughness:.96,bumpMap:bump,bumpScale:.18}),rockSites.length);
    const transform=new THREE.Object3D(),tint=new THREE.Color();
    for(const [index,site] of rockSites.entries()){
      transform.position.set(site.x,site.y+site.scale*.29,site.z);
      transform.rotation.y=site.angle;
      transform.scale.set(site.scale,site.scale*.7,site.scale*.84);
      transform.updateMatrix();
      boulders.setMatrixAt(index,transform.matrix);
      boulders.setColorAt(index,tint.setScalar(.78+hash(index,site.x)*.32));
    }
    boulders.name='Coastal boulders';
    boulders.castShadow=boulders.receiveShadow=true;
    this.group.add(boulders);
    this.scenery={trees:treeCount,rocks:rockSites.length};
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(foamPos,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(foamUV,2));geo.setIndex(foamIndices);
    const mat=new THREE.ShaderMaterial({name:'Wave wash at rock walls',uniforms:{...waveUniforms,uShoreFoam:{value:foamTexture},uShoreNight:{value:0}},transparent:true,depthWrite:false,side:THREE.DoubleSide,
      vertexShader:`${glslWaves()} varying vec2 vUV;varying float vWash;varying vec3 vShore;
      void main(){WaveSample s=sampleWaves(position.xz);vUV=uv;vWash=clamp(.25+max(0.0,s.pos.y)*.11+length(s.nrm.xz)*.8,0.0,1.0);vShore=s.pos;
        gl_Position=projectionMatrix*viewMatrix*vec4(s.pos+vec3(0,.09,0),1);}`,
      fragmentShader:`uniform sampler2D uShoreFoam;uniform float uShoreNight,uTime;varying vec2 vUV;varying float vWash;varying vec3 vShore;
      void main(){float wash=texture2D(uShoreFoam,vec2(vUV.x-uTime*.12,vUV.y*1.4+uTime*.08)).a;
        float fade=1.0-smoothstep(.08,.95,vUV.y);gl_FragColor=vec4(vec3(.82,.87,.88)*(1.0-uShoreNight*.68),wash*fade*vWash*.9);}`});
    this.foam=new THREE.Mesh(geo,mat);this.foam.frustumCulled=false;this.foam.renderOrder=2;this.group.add(this.foam);
    this._position=new THREE.Vector3();
    this.sprayDebt=0;
  }
  get treeCount(){return this.scenery.trees;}
  /** Geometry only: a terrain contact is a breach, never a spring or a
   * separating impulse. DamageModel owns the one-way grounding timeline. */
  contact(physics){
    const S=physics.vessel,p=this._position;
    for(const I of ISLANDS){
      if(Math.hypot(physics.position.x-I.x,physics.position.z-I.z)>islandBound(I)*1.08+Math.hypot(S.length,S.beamWater)/2)continue;
      const intersects=()=>{
        const dx=p.x-I.x,dz=p.z-I.z,a=Math.atan2(dz,dx),r=shoreRadius(I,a);
        if(Math.hypot(dx,dz)>r*1.08||p.y>terrainHeight(I,p.x,p.z))return null;
        const derivative=shoreDerivative(I,a),normal=new THREE.Vector3(r*Math.cos(a)+derivative*Math.sin(a),0,r*Math.sin(a)-derivative*Math.cos(a)).normalize();
        return {island:I,point:p.clone(),normal};
      };
      for(const patch of physics.patches){
        if(patch.kind==='deck')continue;
        physics.localToWorld(patch.pos,p);const hit=intersects();if(hit)return hit;
      }
      for(const [x,z] of S.deckOutline){
        physics.localToWorld(p.set(x,-S.draft*.2,z),p);const hit=intersects();if(hit)return hit;
      }
    }
    return null;
  }
  update(dt,field,ship,particles,night){
    this.foam.material.uniforms.uShoreNight.value=night;this.sprayDebt+=dt*240;
    const count=Math.floor(this.sprayDebt);this.sprayDebt-=count;
    const nearby=ISLANDS.filter(I=>Math.hypot(ship.position.x-I.x,ship.position.z-I.z)<islandBound(I)+1000);
    if(!nearby.length)return;
    for(let k=0;k<count;k++){
      const I=nearby[k%nearby.length],toward=Math.atan2(ship.position.z-I.z,ship.position.x-I.x),a=toward+(Math.random()-.5)*2.1,r=shoreRadius(I,a),x=I.x+Math.cos(a)*(r+2),z=I.z+Math.sin(a)*(r+2),s=field.sampleWorld(x,z,{});
      const strength=Math.max(0,s.vy)*.65+Math.max(0,s.y)*.25;
      if(strength<.45)continue;
      const vx=Math.cos(a)*(2+Math.random()*4),vz=Math.sin(a)*(2+Math.random()*4),vy=3+Math.min(12,strength*2)+Math.random()*3;
      particles.spawn(x,s.y+.25,z,vx,vy,vz,3,.8+Math.random()*.9,0);
    }
  }
}
