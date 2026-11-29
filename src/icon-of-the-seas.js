import * as THREE from 'three';
import {chamferPlan} from './solid.js';

// Photo proportions fitted to the game's existing bridge and hotel decks.
export function aquaDomeLayout(ship){
  const x=ship.length*.329,rx=ship.length*.091;
  return {x,rx,rz:ship.beamWater*.59,height:ship.beamWater*.55,
    sill:ship.deckY+7*ship.hotel.floorHeight,hotelEnd:x-.56*rx};
}

// Above the sill the observation hall takes the place of the forward cabins.
// Clip their visible shells and glazing together; the registered decks still
// define drag, walking limits and camera clearance.
export function iconHotelHouses(ship,dome){
  return ship.houses.map(h=>{
    if(h.y0<dome.sill||h.x+h.l0/2<=dome.hotelEnd)return h;
    const aft=h.x-h.l0/2,length=dome.hotelEnd-aft,x=(dome.hotelEnd+aft)/2;
    const l1=length-(h.l0-h.l1);
    return {...h,x,l0:length,l1,rings:[
      {y:h.y0,points:chamferPlan(x,h.z,length,h.w0,h.corner)},
      {y:h.y1,points:chamferPlan(x,h.z,l1,h.w1,h.corner)},
    ]};
  });
}

export function addAquaDome(group,dome){
  const sectors=40,positions=[],colors=[],normals=[];
  const panes=[0x245374,0x305c7a].map(tint=>new THREE.Color(tint));
  const frame=new THREE.Color(0x849ba9),crown=new THREE.Color(0xa8bdcd);
  const crownNormal=v=>new THREE.Vector3((v.x-dome.x)/dome.rx**2,
    (v.y-dome.sill)/dome.height**2,v.z/dome.rz**2).normalize();
  const triangle=(a,b,c,tint,normalAt)=>{
    const face=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for(const v of [a,b,c]){
      positions.push(v.x,v.y,v.z);
      colors.push(tint.r,tint.g,tint.b);
      const n=normalAt?normalAt(v):face;
      normals.push(n.x,n.y,n.z);
    }
  };
  // Shrinking a triangle towards its incenter by d / inradius puts each
  // edge d metres from its neighbour-facing seam, on this exact glass facet.
  function panel(a,b,c,tint){
    const ab=a.distanceTo(b),bc=b.distanceTo(c),ca=c.distanceTo(a);
    const perimeter=ab+bc+ca;
    const center=a.clone().multiplyScalar(bc).addScaledVector(b,ca).addScaledVector(c,ab).divideScalar(perimeter);
    const twiceArea=b.clone().sub(a).cross(c.clone().sub(a)).length();
    const inset=.10*perimeter/twiceArea;
    const outer=[a,b,c],inner=outer.map(v=>v.clone().lerp(center,inset));
    triangle(...inner,tint);
    for(let i=0;i<3;i++){
      const j=(i+1)%3;
      triangle(outer[i],outer[j],inner[j],frame);
      triangle(outer[i],inner[j],inner[i],frame);
    }
  }
  // Stagger circumferential stations by half a bay on each course. Both
  // glazing and sheet-metal crown terminate on the same latitudinal ring.
  const glassCourses=5,join=.87;
  const latitudes=[...Array.from({length:glassCourses+1},(_,i)=>join*i/glassCourses),1.10,1.34];
  const rings=latitudes.map((v,row)=>Array.from({length:sectors},(_,i)=>{
    const a=(i+(row%2)/2)*Math.PI*2/sectors;
    return new THREE.Vector3(dome.x+dome.rx*Math.cos(v)*Math.cos(a),
      dome.sill+dome.height*Math.sin(v),dome.rz*Math.cos(v)*Math.sin(a));
  }));
  for(let row=0;row<rings.length-1;row++){
    const lower=rings[row],upper=rings[row+1];
    for(let i=0;i<sectors;i++){
      const j=(i+1)%sectors,k=(i+row%2)%sectors,next=(k+1)%sectors;
      if(row<glassCourses){
        panel(lower[i],upper[k],lower[j],panes[0]);
        panel(lower[j],upper[k],upper[next],panes[1]);
      }else{
        triangle(lower[i],upper[k],lower[j],crown,crownNormal);
        triangle(lower[j],upper[k],upper[next],crown,crownNormal);
      }
    }
  }
  const foot=new THREE.Vector3(dome.x,dome.sill,0),tip=new THREE.Vector3(dome.x,dome.sill+dome.height,0);
  for(let i=0;i<sectors;i++){
    const j=(i+1)%sectors;
    triangle(rings.at(-1)[i],tip,rings.at(-1)[j],crown,crownNormal);
    triangle(foot,rings[0][i],rings[0][j],panes[0]);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  const shell=new THREE.Mesh(geometry,new THREE.MeshPhysicalMaterial({
    name:'AquaDome glazing and metal crown',vertexColors:true,metalness:.31,roughness:.32,clearcoat:.48,
  }));
  shell.castShadow=shell.receiveShadow=true;
  group.add(shell);
}
