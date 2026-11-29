import * as THREE from 'three';
import {SECTOR_COUNT, STEPS_PER_SECTOR} from './city-coast.js';
import {TERRACE_Y} from './city-mountain.js';
import {RUNWAY} from './city-airport.js';
import {mountainForest} from './city-mountain-forest.js';
import {tileNoise,repeatingTexture} from './sea-texture.js';

const TAU=2*Math.PI, columns=2*SECTOR_COUNT*STEPS_PER_SECTOR, rows=65;
const last=rows-1, toe=last-1, angleStep=TAU/columns, sinStep=Math.sin(angleStep);
const bedLevel=-16, submergedWidth=40;
const saturate=t=>Math.max(0,Math.min(1,t));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>{const s=saturate(t);return s*s*(3-2*s);};

function hash(i,j) {
  let a=Math.imul(i,374761393)+Math.imul(j,668265263);
  a=Math.imul(a^(a>>>13),1274126177);
  return ((a^(a>>>16))>>>0)/4294967296;
}
function noise(x,z) {
  const i=Math.floor(x),j=Math.floor(z),u=smooth(x-i),v=smooth(z-j);
  return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);
}

// Surveyed ridge lines, in metres. Each has a different strike, end height
// and flank gradient; their intersections form saddles, spurs and cirques.
const divides=[
  {grade:1.73, chain:[[315,232,199],[369,256,271],[408,262,354],[445,213,284],
    [492,189,371],[531,141,455],[565,93,371],[613,69,311],[678,92,412],
    [715,42,335],[756,18,290],[800,14,321],[868,-28,207],[945,-91,87]]},
  {grade:1.68, chain:[[531,141,455],[533,212,359],[577,272,302],[613,309,348],[646,367,219],[662,450,135]]},
  {grade:1.46, chain:[[531,141,455],[468,97,331],[458,28,293],[419,-53,330],[384,-100,222],[355,-135,151]]},
  {grade:1.58, chain:[[678,92,412],[722,147,342],[756,183,287],[827,194,253],[915,248,101]]},
  {grade:1.64, chain:[[759,18,290],[713,-24,242],[675,-87,212],[660,-164,138]]},
];
const spines=divides.flatMap(({grade,chain})=>chain.slice(1).map(([bx,bz,by],i)=>{
  const [ax,az,ay]=chain[i],dx=bx-ax,dz=bz-az;
  return {ax,az,ay,dx,dz,dy:by-ay,grade,inv:1/(dx*dx+dz*dz)};
}));
function ridgeField(x,z) {
  let h=0;
  for(const s of spines) {
    const u=saturate(((x-s.ax)*s.dx+(z-s.az)*s.dz)*s.inv);
    const side=Math.hypot(x-s.ax-s.dx*u,z-s.az-s.dz*u);
    h=Math.max(h,s.ay+u*s.dy-s.grade*side);
  }
  return h;
}

function coastWidth(a) {
  const east=Math.max(0,Math.sin(a+.04)),south=Math.max(0,-Math.cos(a));
  return 193+15*Math.sin(3*a-.3)+13*Math.sin(5*a+.4)+9*Math.cos(8*a+.2)
    + 682*east**2.5 + 153*south*south + 98*Math.exp(-(((a-3.73)/.35)**2));
}

function relief(x,z,r,inner,shore) {
  const width=shore-inner,t=(r-inner)/width;
  const near=smooth((r-inner)/22)*smooth((shore-r)/24);
  const broad=noise(x*.010+8.3,z*.010-2), rubble=noise(x*.047,z*.047);
  const fold=noise(x*.021+1.61,z*.021+4.5);
  // Ravines and projecting rock ribs break the otherwise straight coastal descent.
  const cutline=1-Math.abs(2*noise(x*.009+fold*.83,z*.012-broad*.7)-1);
  const section=t+(broad-.5)*.18*near;
  const strike=.29+.24*noise(x*.004-3,z*.004+8);
  const ledges=.40*smooth(section)+.39*smooth((section-strike)/.17)+.21*smooth((section-strike-.27)/.17);
  const skirt=TERRACE_Y*(1-ledges)+near*(22*(fold-.5)+7*(rubble-.5)-19*cutline**4);
  const fromPeak=Math.hypot(x-531,z-141), bearing=Math.atan2(z-141,x-531);
  const watershed=6*bearing+.63*Math.sin(3*bearing-.4)+.37*Math.sin(5*bearing+.2)
    +fromPeak*.009+1.1*(broad-.5);
  const gullies=smooth(fromPeak/73)*(15+36*fold)*(.5+.5*Math.cos(watershed))**3.5;
  const spine=ridgeField(x+14*(fold-.5),z+14*(broad-.5))-gullies;
  const interior=smooth((r-inner)/54)*smooth((shore-r)/103);
  let y=skirt+interior*Math.max(0,spine+9*(fold-.5)+4*(rubble-.5)-skirt);

  // Graded airport shoulder, apron to the south, and the two approach slopes.
  const along=Math.abs(x-RUNWAY.x), across=z-RUNWAY.z;
  const apron=Math.hypot(Math.max(0,along-255),Math.max(0,across-32,-77-across));
  const undershoot=Math.hypot(Math.max(0,along-(RUNWAY.length/2+54)),Math.max(0,Math.abs(across)-32));
  const shoulder=Math.min(apron,undershoot);
  const batter=shoulder/(97+29*broad);
  const formed=.69*smooth(batter)+.31*smooth((batter-.25)/.60);
  const approach=1-smooth((Math.abs(across)-30)/54);
  const glide=TERRACE_Y+Math.max(0,along-RUNWAY.length/2)*.018;
  y=mix(y,Math.min(y,glide),approach);
  // A rock beach ties the eroded gully floors into the zero-metre shoreline.
  const beach=(7+4*fold)*(1-Math.exp(-(shore-r)/35));
  return Math.max(beach,mix(TERRACE_Y,y,formed));
}

const colors={
  turf:new THREE.Color(0x72794f), meadow:new THREE.Color(0x8b9368), forest:new THREE.Color(0x526b53),
  slab:new THREE.Color(0x788078), strata:new THREE.Color(0x9a9582),
  shale:new THREE.Color(0x676e6a), wet:new THREE.Color(0x494e4b)
};
const tint=new THREE.Color(),rockTint=new THREE.Color();
function colorMountain(geometry) {
  const pos=geometry.attributes.position,norm=geometry.attributes.normal;
  const rgb=new Float32Array(pos.count*3);
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i), z=pos.getZ(i), y=pos.getY(i);
    const grain=noise(x*.049,z*.049), vegetation=noise(x*.009+.8,z*.009-.4);
    const strike=x*.021+z*.013+y*.096+noise(x*.007,z*.007)*3.6;
    const vein=.5+.5*Math.sin(strike);
    const rock=smooth((.85-norm.getY(i)+(grain-.5)*.19)/.42);
    const treeline=smooth((y-270+(vegetation-.5)*39)/94);
    tint.copy(colors.forest).lerp(colors.turf,smooth((vegetation-.18)/.54)).lerp(colors.meadow,grain*.40);
    rockTint.copy(colors.shale).lerp(colors.slab,vegetation).lerp(colors.strata,vein*.63);
    tint.lerp(rockTint,Math.max(rock,treeline)).lerp(colors.wet,1-smooth((y+2)/14));
    tint.multiplyScalar(.90+.17*grain+.042*vein);
    tint.toArray(rgb,i*3);
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(rgb,3));
}

// A mipmapped field holds mineral bedding, quartz veins and ground cover.
function mountainMaterial() {
  const size=256, bytes=new Uint8Array(4*size*size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++) {
    const u=x/size,v=y/size,fold=tileNoise(u,v,4),chips=tileNoise(u,v,64),grain=tileNoise(u,v,256);
    const bed=v*8+u*2+fold*2.3+.40*tileNoise(u,v,16);
    const phase=bed-Math.floor(bed);
    const split=1-smooth(Math.min(phase,1-phase)/.18);
    const joint=1-smooth(Math.abs(tileNoise(u+fold*.05,v,16)-.47)/.045);
    const k=4*(y*size+x);
    bytes[k]=255*saturate(.31+.35*fold+.25*chips+.16*grain-.31*split-.16*joint);
    bytes[k+1]=255*saturate(.94*Math.pow(.5+.5*Math.cos(TAU*(bed+.17)),14)*(.35+.65*fold));
    bytes[k+2]=255*(.15+.4*tileNoise(u,v,16)+.25*chips+.2*grain);
    bytes[k+3]=255;
  }
  const detail=repeatingTexture(bytes,size,THREE.RGBAFormat);
  detail.anisotropy=4;
  const material=new THREE.MeshLambertMaterial({vertexColors:true,bumpMap:detail,bumpScale:1.35});
  material.onBeforeCompile=shader=>{
    const varyings='varying vec3 mountainPoint;\nvarying vec3 mountainNormal;\n';
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <morphtarget_vertex>', `#include <morphtarget_vertex>
      mountainPoint=transformed; mountainNormal=objectNormal;
      vBumpMapUv=vec2(dot(transformed,vec3(.72,.08,.68)),dot(transformed,vec3(-.26,.91,.34)))/56.;`);
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 weight=pow(abs(normalize(mountainNormal)),vec3(4.));
      weight/=dot(weight,vec3(1.));
      vec2 rake=mountainPoint.xz/188.;
      vec3 stoneField=texture2D(bumpMap,mountainPoint.zy/53.+rake*.35).rgb*weight.x+
        texture2D(bumpMap,mountainPoint.xz/67.).rgb*weight.y+
        texture2D(bumpMap,mountainPoint.xy/57.+rake*.52).rgb*weight.z;
      vec3 vegetation=texture2D(bumpMap,rake).rgb;
      float bareRock=max(smoothstep(.16,.51,1.-mountainNormal.y),smoothstep(255.,365.,mountainPoint.y));
      float stone=.50+.78*stoneField.r+.17*vegetation.r+.20*stoneField.g;
      float turf=.58+.59*stoneField.b+.31*vegetation.b;
      diffuseColor.rgb*=mix(turf,stone,bareRock);`);
  };
  material.addEventListener('dispose',()=>detail.dispose());
  return material;
}

// A fixed angular/radial topology provides matching vertices for construction
// morphs. Both the collision surface and the renderer use the triangles below.
const indices=new Uint16Array(columns*last*6);
for(let i=0,k=0;i<columns;i++) for(let j=0;j<last;j++) {
  const a=i*rows+j,b=a+1,d=((i+1)%columns)*rows+j,c=d+1;
  if((i+j)%2===0) {indices.set([a,b,c,a,c,d],k);}
  else {indices.set([a,b,d,b,c,d],k);}
  k+=6;
}

function makeSpoke(coast,i) {
  const a=i*angleStep,s=Math.sin(a),c=Math.cos(a),inner=coast.radius(a),width=coastWidth(a);
  const radius=new Float64Array(rows),height=new Float32Array(rows);
  for(let j=0;j<rows;j++) {
    // Vary interior sample spacing to break radial triangulation patterns.
    const shift=j===0||j>=toe?0:.32*(hash(i,j)-.5);
    const r=j===last?inner+width+submergedWidth:inner+width*(j+shift)/toe;
    radius[j]=r;
    if(j===last)height[j]=bedLevel;
    else if(j===toe)height[j]=0;
    else if(j===0)height[j]=TERRACE_Y;
    else height[j]=relief(s*r,c*r,r,inner,inner+width);
  }
  return {radius,height,s,c};
}

// Interpolate edge endpoints before intersecting the ray, as a GPU morph does.
function intercept(slice,j,k) {
  const {left,right,toLeft,toRight,sinLeft,sinRight,t}=slice;
  const a=mix(left.radius[j],toLeft.radius[j],t),b=mix(right.radius[k],toRight.radius[k],t);
  return a*b*sinStep/(a*sinLeft+b*sinRight);
}
function heightAtEdge(slice,j,k) {
  const {left,right,toLeft,toRight,sinLeft,sinRight,t}=slice;
  const l=mix(left.radius[j],toLeft.radius[j],t)*sinLeft, r=mix(right.radius[k],toRight.radius[k],t)*sinRight;
  return (mix(left.height[j],toLeft.height[j],t)*r+mix(right.height[k],toRight.height[k],t)*l)/(l+r);
}

export function createMassif(baseCoast) {
  const fields=new WeakMap();
  function field(coast) {
    if(!fields.has(coast))fields.set(coast,{spokes:new Array(columns),geometry:null});
    return fields.get(coast);
  }
  function spoke(coast,i) {
    const spokes=field(coast).spokes;
    return spokes[i]??(spokes[i]=makeSpoke(coast,i));
  }
  function sliceAt(angle,coast,target,t) {
    const turns=angle/TAU,col=(turns-Math.floor(turns))*columns,i=Math.floor(col);
    const phi=(col-i)*angleStep,left=i%columns,right=(i+1)%columns;
    return {i:left,left:spoke(coast,left),right:spoke(coast,right),
      toLeft:spoke(target,left),toRight:spoke(target,right),t,
      sinLeft:Math.sin(phi),sinRight:Math.sin(angleStep-phi)};
  }
  function terrain(coast) {
    const f=field(coast);
    if(f.geometry)return f.geometry;
    const pos=new Float32Array(columns*rows*3),uv=new Float32Array(columns*rows*2);
    for(let i=0;i<columns;i++) {
      const {radius,height,s,c}=spoke(coast,i);
      for(let j=0;j<rows;j++) {
        const k=3*(i*rows+j);
        pos[k]=s*radius[j];pos[k+1]=height[j];pos[k+2]=c*radius[j];
        const q=2*(i*rows+j);uv[q]=pos[k]/56;uv[q+1]=pos[k+2]/56;
      }
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(pos,3));
    geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    geometry.setIndex(new THREE.BufferAttribute(indices,1));
    geometry.computeVertexNormals();colorMountain(geometry);
    geometry.computeBoundingSphere();geometry.computeBoundingBox();
    f.geometry=geometry;
    return geometry;
  }
  function elevation(angle,r,coast,target=coast,t=0) {
    const s=sliceAt(angle,coast,target,t);
    if(r<=intercept(s,0,0))return TERRACE_Y;
    if(r>=intercept(s,last,last))return bedLevel;
    let low=0,high=last;
    while(high-low>1) {
      const j=(low+high)>>1;
      if(r<intercept(s,j,j))high=j;else low=j;
    }
    const left=(s.i+low)%2===0?low:high,right=low+high-left;
    const diagonal=intercept(s,left,right);
    const row=r<diagonal?low:high,edge=intercept(s,row,row);
    if(r===diagonal)return heightAtEdge(s,left,right);
    return mix(heightAtEdge(s,row,row),heightAtEdge(s,left,right),(r-edge)/(diagonal-edge));
  }
  function peakAlong(angle,coast) {
    const s=sliceAt(angle,coast,coast,0);
    // A plane intersects a vertical radial slice in a straight line; its
    // highest point is on a ring or diagonal edge, never between them.
    let peak=TERRACE_Y;
    for(let j=0;j<toe;j++) {
      const left=(s.i+j)%2===0?j:j+1, right=2*j+1-left;
      peak=Math.max(peak,heightAtEdge(s,j,j),heightAtEdge(s,left,right));
    }
    return peak;
  }
  const pos=terrain(baseCoast).attributes.position.array;
  let high=1;
  for(let j=4;j<pos.length;j+=3)if(pos[j]>pos[high])high=j;
  const summit={x:pos[high-1],y:pos[high],z:pos[high+1]};
  const massif = {
    summit,peakAlong,elevation,
    terrain,material:mountainMaterial,
    shoreRadius:(angle,coast,target=coast,t=0)=>intercept(sliceAt(angle,coast,target,t),toe,toe),
    forest:coast=>mountainForest(massif,coast),
    exposed:angle=>peakAlong(angle,baseCoast)<TERRACE_Y+2
  };
  return massif;
}
