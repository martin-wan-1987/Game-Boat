import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RUNWAY} from './city-airport.js';
import {PORT_ANGLE} from './city-coast.js';
import {tileNoise} from './sea-texture.js';

const TAU = 2*Math.PI;
const up = new THREE.Vector3(0,1,0);
const smoothstep = THREE.MathUtils.smoothstep;

function fraction(seed, channel) {
  let bits = Math.imul(seed+1, 747796405) + Math.imul(channel+1, 2891336453);
  bits = Math.imul(bits ^ (bits >>> 16), 2246822507);
  return ((bits ^ (bits >>> 13)) >>> 0) / 4294967296;
}

// Trunk, branch and canopy colours are baked into each prototype. Every
// instance of a species, including its small forks, fits in one draw.
// Mipmaps integrate small leaf gaps into continuous canopy at town-view distances.
function foliageAtlas() {
  const side=128, width=2*side, pixels=new Uint8Array(width*side*4);
  for(let y=0;y<side;y++) for(let x=0;x<width;x++) {
    const u=(x%side+.5)/side, v=(y+.5)/side, bark=x>=side;
    const cluster=tileNoise(u,v,16), leaf=tileNoise(u,v,64);
    const dapple=bark ? .80+.20*tileNoise(u,v*.14,32) : .52+.35*cluster+.23*leaf;
    const i=4*(y*width+x), grey=255*Math.min(1,dapple);
    pixels[i]=grey;pixels[i+1]=grey;pixels[i+2]=grey;
    pixels[i+3]=bark || .62*cluster+.38*leaf>.34 ? 255 : 0;
  }
  const atlas=new THREE.DataTexture(pixels,width,side);
  atlas.magFilter=THREE.LinearFilter;atlas.minFilter=THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps=true;atlas.needsUpdate=true;
  return atlas;
}

function coloredPart(geometry, tint, bark=false) {
  const color = new THREE.Color(tint), p = geometry.attributes.position;
  const values = new Float32Array(3*p.count);
  geometry.computeBoundingBox();
  const {min,max} = geometry.boundingBox;
  for (let i=0; i<p.count; i++) {
    const height = (p.getY(i)-min.y)/(max.y-min.y);
    const light = .68 + .34*height;
    values.set([color.r*light,color.g*light,color.b*light],i*3);
  }
  const uv=geometry.attributes.uv;
  const start = bark ? .504 : .004;
  for(let i=0;i<uv.count;i++) uv.setX(i,start+.492*uv.getX(i));
  geometry.setAttribute('color',new THREE.BufferAttribute(values,3));
  return geometry;
}

function branch(from, to, radius, tint) {
  const start = new THREE.Vector3(...from), end = new THREE.Vector3(...to);
  const axis = end.clone().sub(start);
  const wood = new THREE.CylinderGeometry(radius*.55,radius,axis.length(),5,1,true).toNonIndexed();
  wood.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
  const center = start.lerp(end,.5);
  return coloredPart(wood.translate(center.x,center.y,center.z),tint,true);
}

function leafCluster(center, size, rotation, tint) {
  const leaf = new THREE.IcosahedronGeometry(1,0);
  const normal=leaf.attributes.normal, p=leaf.attributes.position;
  for(let i=0;i<p.count;i++) normal.setXYZ(i,p.getX(i),p.getY(i),p.getZ(i));
  leaf.rotateY(rotation).scale(...size).translate(...center);
  return coloredPart(leaf,tint);
}

function needleTier(phase, y, radius, thickness, tint) {
  const sides = 10, positions = [], uv=[], edge = [];
  for(let j=0; j<sides; j++) {
    const a = phase+TAU*j/sides;
    const reach = radius*(j%2===0 ? 1.05 : .73)*(.90+.13*Math.sin(3*a+.4));
    edge.push([Math.sin(a)*reach, y+.032*Math.cos(a*5+phase)+.018*Math.sin(a), Math.cos(a)*reach]);
  }
  for(let j=0; j<sides; j++) {
    const right = edge[(j+1)%sides];
    positions.push(.016*Math.cos(phase),y+thickness,.014*Math.sin(phase),...edge[j],...right);
    positions.push(0,y-.035,0,...right,...edge[j]);
    const left=j/sides, end=(j+1)/sides,mid=(left+end)*.5;
    uv.push(mid,1,left,0,end,0,mid,.62,end,0,left,0);
    // Drooping boughs extend past the crown, leaving sky between adjacent sprays.
    if(j%2===0) {
      const a=phase+TAU*j/sides,dx=Math.sin(a),dz=Math.cos(a);
      const tip=[1.27*edge[j][0],edge[j][1]-.035,1.27*edge[j][2]];
      const fork=[.78*tip[0],y+.007,.78*tip[2]];
      const l=[fork[0]+.27*radius*dz,y-.025,fork[2]-.27*radius*dx];
      const r=[fork[0]-.23*radius*dz,y-.041,fork[2]+.23*radius*dx];
      const origin=[dx*radius*.29,y+.10,dz*radius*.29];
      positions.push(...origin,...r,...l,...l,...r,...tip);
      uv.push(.5,1,1,.44,0,.44,0,.44,1,.44,.5,0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return coloredPart(g,tint);
}

function prototype(stem, foliage) {
  return mergeGeometries([...stem,...foliage],false);
}

function spruce() {
  const wood=0x665c4c;
  return prototype([branch([0,-.035,0],[.016,.95,-.006],.024,wood)],[
    needleTier(.40,.32,.256,.42,0x3f5946),needleTier(1.03,.47,.225,.36,0x48664e),
    needleTier(.61,.64,.163,.29,0x547254),needleTier(1.29,.78,.117,.23,0x637d5d),
  ]);
}

function spreadingTree(pine) {
  const bark = pine ? 0x785f47 : 0x706550;
  const wood=[branch([0,-.035,0],[.035,.69,.025],.030,bark)];
  const colors = pine ? [0x495f43,0x597345,0x647a52,0x53694c] : [0x5c7544,0x70834e,0x7b8a4e,0x5f7950];
  const count = pine ? 3 : 4;
  const foliage=[];
  for (let j=0;j<count;j++) {
    const a = TAU*j/count+.67*j;
    const y = .47+.067*j;
    const tip = [.185*Math.sin(a), y + .11, .18*Math.cos(a)];
    wood.push(branch([.016,y-.20,0],tip,.014,bark));
    foliage.push(leafCluster(tip,pine?[.235,.128,.208]:[.245,.218,.226],a,colors[j]));
  }
  foliage.push(leafCluster([.025,.83,.025],pine?[.226,.167,.20]:[.235,.205,.225],.76,pine?0x6d8054:0x819057));
  return prototype(wood,foliage);
}

function operationalClearance(x,z,angle,rimDistance) {
  const across = Math.abs(z-RUNWAY.z), along = Math.abs(x-RUNWAY.x);
  // The approach corridor continues beyond both thresholds; the apron and
  // access sheds occupy the downslope side of the graded runway bench.
  const flightCorridor = along < RUNWAY.length/2+320 && across < RUNWAY.width/2+29;
  const apron = along < RUNWAY.length/2+60 && z > RUNWAY.z-78 && z < RUNWAY.z+36;
  return rimDistance>15 && Math.cos(angle-PORT_ANGLE)<Math.cos(.12)
    && !(x<0 && Math.abs(z)<8) && !flightCorridor && !apron;
}

export function mountainForest(massif, coast) {
  const group = new THREE.Group();
  group.name = '山坡混交林';
  const species = [
    {name:'云杉',geometry:spruce(),trees:[]},
    {name:'山松',geometry:spreadingTree(true),trees:[]},
    {name:'阔叶混交林',geometry:spreadingTree(false),trees:[]},
  ];
  const terrain = massif.terrain(coast), index=terrain.index.array, p=terrain.attributes.position;
  const faceCount = index.length/3;
  const projected = new Float64Array(faceCount);
  let area = 0;
  const triangle=new THREE.Triangle(), normal=new THREE.Vector3();
  function loadFace(face) {
    triangle.setFromAttributeAndIndices(p,index[3*face],index[3*face+1],index[3*face+2]);
  }
  for(let i=0;i<faceCount;i++) {
    loadFace(i);
    const {a,b,c}=triangle;
    projected[i]=.5*Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x));
    area+=projected[i];
  }
  // Samples have equal projected density over the entire slope. Limit the
  // total at town-view distances, including after extensive reclamation.
  const samplesPerSquareMetre=Math.min(1/66,12300/area);
  for(let i=0;i<faceCount;i++) {
    const count = Math.floor(projected[i]*samplesPerSquareMetre+fraction(i,0));
    if (!count) continue;
    loadFace(i);
    triangle.getNormal(normal);
    const soil = smoothstep(Math.abs(normal.y),.56,.86);
    const {a,b,c}=triangle;
    for(let j=0;j<count;j++) {
      const seed=(Math.imul(i,4051)+j)|0;
      const radial=Math.sqrt(fraction(seed,1)), side=fraction(seed,2);
      const u=1-radial, v=radial*(1-side), w=radial*side;
      const x=u*a.x+v*b.x+w*c.x, z=u*a.z+v*b.z+w*c.z, y=u*a.y+v*b.y+w*c.y;
      const azimuth=Math.atan2(x,z), distance=Math.hypot(x,z);
      if (y<7 || y>370 || !operationalClearance(x,z,azimuth,distance-coast.radius(azimuth))) continue;
      const grove=.68*tileNoise(x/6000,z/6000,64)+.32*tileNoise((x+30)/2400,(z-62)/2400,64);
      const treeline=1-smoothstep(y,285,370), tide=smoothstep(y,7,30);
      const stocking=.95*smoothstep(grove,.30,.63)*soil*treeline*tide;
      if(fraction(seed,3)>=stocking) continue;
      const needleRatio=.28+.56*smoothstep(y,50,265)+.12*(grove-.50);
      const kind = fraction(seed,4)>needleRatio ? 2 : Number(fraction(seed,5)<.30);
      const mature=.58+.40*fraction(seed,6)+.12*grove;
      const height=[22,18,16.5][kind]*mature*(.75+.25*treeline);
      const breadth=1.12+.39*fraction(seed,7);
      const tone=.76+.33*fraction(seed,8);
      species[kind].trees.push({x,y,z,azimuth,height,breadth,turn:TAU*fraction(seed,9),tone,warmth:fraction(seed,10)-.5});
    }
  }
  const map=foliageAtlas();
  const material=new THREE.MeshLambertMaterial({vertexColors:true,map,alphaTest:.37,side:THREE.DoubleSide});
  material.addEventListener('dispose',()=>map.dispose());
  for(const kind of species) {
    const mesh = new THREE.InstancedMesh(kind.geometry,material,kind.trees.length);
    mesh.name='山坡 · '+kind.name;
    mesh.castShadow=true; mesh.receiveShadow=true;
    kind.mesh=mesh;
    group.add(mesh);
  }
  // On a reclaimed slope the original woodland is cleared before grading.
  // The ungraded stands always retain their original poses, including on reset.
  const pose=new THREE.Object3D(), color=new THREE.Color();
  group.clearEarthworks = activeCoast => {
    for (const {mesh,trees} of species) {
      let n=0;
      for(const tree of trees) {
        const {x,y,z,azimuth,height,breadth,turn,tone,warmth}=tree;
        if(activeCoast.radius(azimuth)-coast.radius(azimuth)>.01) continue;
        pose.position.set(x,y,z);pose.rotation.y=turn;
        pose.scale.set(height*breadth,height,height*breadth);pose.updateMatrix();
        mesh.setMatrixAt(n,pose.matrix);
        mesh.setColorAt(n,color.setRGB(tone*(1+.19*warmth),tone,tone*(1-.16*warmth)));
        n++;
      }
      mesh.count=n;mesh.instanceMatrix.needsUpdate=true;
      if(n)mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
    }
  };
  group.clearEarthworks(coast);
  return group;
}
