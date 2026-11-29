import * as THREE from 'three';
import {TERRACE_Y} from './city-mountain.js';

// Local +along is east on runway 09. +cross faces the terminal.
export const RUNWAY = Object.freeze({
  x:0, y:TERRACE_Y+.12, z:-355, heading:Math.PI/2, length:460, width:22,
  stand:Object.freeze({along:-142,cross:28}),
});

export function runwayPoint(frame, along, cross, height=0) {
  const s=Math.sin(frame.heading), c=Math.cos(frame.heading);
  return {x:frame.x+along*s+cross*c,y:frame.y+height,z:frame.z+along*c-cross*s};
}

// Percent of service time, position in the runway frame and tangent in metres per percent.
// Shared ground curves drive the wheels and define the paved taxiways.
const gate=RUNWAY.stand;
const flightPath=[
  [0, gate.along,gate.cross,0, 0,0,0],
  [3,-134,gate.cross,0, 3.5,0,0],
  [12,-68,0,0, 4.8,0,0],
  [28.5,113,0,0, 16,0,0],
  [36,239,0,25, 17,0,5],
  [41,323,10,54, 16,5,6],
  [46,384,50,77, 4,9,2],
  [51,358,76,73, -12,1,-3],
  [55,309,63,54, -13,-8,-5.4],
  [59,250,26,29, -16,-8.5,-6],
  [63,181,2,6, -18,-2.6,-4],
  [66,127,0,0, -18,0,0],
  [87,-176,0,0, -3.7,0,0],
  [90,-190,14,0, 0,7.3,0],
  [93,-176,28,0, 5,0,0],
  [100,gate.along,gate.cross,0, 0,0,0],
];

function axis(p0,p1,v0,v1,h,u) {
  const a=2*(p0-p1)+h*(v0+v1), b=3*(p1-p0)-h*(2*v0+v1);
  return [((a*u+b)*u+h*v0)*u+p0, ((3*a*u+2*b)*u+h*v0)/h];
}

function flightAt(progress) {
  const t=THREE.MathUtils.clamp(progress,0,100);
  let i=0;
  while(i<flightPath.length-2 && t>flightPath[i+1][0]) i++;
  const a=flightPath[i], b=flightPath[i+1], h=b[0]-a[0], u=(t-a[0])/h;
  const [along,da]=axis(a[1],b[1],a[4],b[4],h,u);
  const [cross,dc]=axis(a[2],b[2],a[5],b[5],h,u);
  const [height,dh]=axis(a[3],b[3],a[6],b[6],h,u);
  const speed=Math.hypot(da,dc);
  return {along,cross,height,speed,heading:Math.atan2(dc,da),
    pitch:-Math.atan2(dh,speed)*THREE.MathUtils.smoothstep(height,0,10)};
}

export function updateCommuterPlane(plane,frame,time,trip) {
  const span=trip.arrival-trip.start, percent=100*(time-trip.start)/span, pose=flightAt(percent);
  const p=runwayPoint(frame,pose.along,pose.cross,pose.height);
  // Airframe roll follows the change of track over its response time.
  const rollResponse=.7, halfWindow=.5*rollResponse*100/span;
  const turn=flightAt(percent+halfWindow).heading-flightAt(percent-halfWindow).heading;
  const turnRate=Math.atan2(Math.sin(turn),Math.cos(turn))/rollResponse;
  const bank=THREE.MathUtils.clamp(-Math.atan(pose.speed*100/span*turnRate/9.81),-.42,.42);
  plane.position.set(p.x,p.y,p.z);
  plane.rotation.set(pose.pitch,frame.heading+pose.heading,bank*THREE.MathUtils.smoothstep(pose.height,8,40),'YXZ');
  // Retain accumulated rotation while the propellers are off at the loading stand.
  const active=THREE.MathUtils.clamp(time-trip.start,0,span);
  const previous=trip.start*span/(trip.nextStart-trip.start);
  for(const prop of plane.userData.propellers) prop.rotation.z=(previous+active)*48;
}

function taxiPavement(group) {
  const finishes=[[11.8,0x8f9188],[10.9,0x656d69],[.25,0xe8bf67]];
  for(const [layer,[width,color]] of finishes.entries()) {
    const xyz=[];
    for(const [start,end] of [[0,12],[87,100]]) {
      const edges=[];
      for(let i=0;i<=42;i++){
        const p=flightAt(start+(end-start)*i/42);
        const dx=Math.cos(p.heading)*width/2, dz=-Math.sin(p.heading)*width/2;
        edges.push([[p.cross-dx,0,p.along-dz],[p.cross+dx,0,p.along+dz]]);
      }
      function face(a,b,c,d){xyz.push(...a,...b,...c,...b,...d,...c);}
      for(let i=0;i<edges.length-1;i++){
        const [l,r]=edges[i], [l1,r1]=edges[i+1];
        face(l,l1,r,r1);
        if(layer===0){
          const foot=p=>[p[0],TERRACE_Y-RUNWAY.y-.06,p[2]];
          face(l,foot(l),l1,foot(l1));face(r1,foot(r1),r,foot(r));
        }
      }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    g.computeVertexNormals();g.computeBoundingSphere();
    const material=new THREE.MeshLambertMaterial({color,polygonOffset:true,polygonOffsetFactor:-(1+layer),polygonOffsetUnits:-(1+layer)});
    const mesh=new THREE.Mesh(g,material);
    mesh.name=['滑行道基层','机坪联络道','滑行中线'][layer];mesh.receiveShadow=true;mesh.renderOrder=layer+1;group.add(mesh);
  }
}

export function createRunway(frame=RUNWAY) {
  const group=new THREE.Group();
  group.name='山城民航短距机场'; group.position.set(frame.x,frame.y,frame.z); group.rotation.y=frame.heading;
  const units={box:new THREE.BoxGeometry(1,1,1),pole:new THREE.CylinderGeometry(.5,.5,1,8),mark:new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2)};
  const parts={box:[],pole:[],mark:[]}, pose=new THREE.Object3D();
  // Construction dimensions run along and across the flight strip.
  function add(shape,color,a,c,y,length,width,height) {
    pose.position.set(c,y,a); pose.scale.set(width,height,length);pose.updateMatrix();
    parts[shape].push([pose.matrix.clone(),color]);
  }
  const mark=(color,a,c,length,width)=>add('mark',color,a,c,0,length,width,1);
  const asphalt=0x535c60, bead=0xe2dfcd, steel=0x687b7b, cream=0xd7d1b9, blue=0x467787;
  const {length,width}=frame, half=length*.5;
  add('box',0x999c8b,0,0,-.10,length+1.6,width+2.5,.18);
  add('box',asphalt,0,0,-.045,length,width,.09);
  for(const side of [-1,1]){
    mark(bead,0,side*(width/2-.45),length-1,.29);
    for(let a=-half+7;a<half;a+=26) add('pole',0xe8dfbc,a,side*(width/2+.72),.17,.26,.26,.34);
  }
  for(let a=-half+64;a<=half-64;a+=19) mark(bead,a,0,8.7,.40);
  const digits={'0':'abcdef','9':'abcdfg','2':'abdeg','7':'abc'};
  const strokes={a:[0,1.58,1.58,.34],g:[0,0,1.58,.34],d:[0,-1.58,1.58,.34],
    b:[.70,.80,.32,1.45],c:[.70,-.80,.32,1.45],e:[-.70,-.80,.32,1.45],f:[-.70,.80,.32,1.45]};
  for(const sign of [-1,1]){
    for(const c of [-7.6,-5.3,-3,3,5.3,7.6]) mark(bead,sign*(half-9),c,10,1.10);
    for(const c of [-6.0,6.0]) mark(bead,sign*(half-51),c,12.0,1.72);
    const id=sign<0?'09':'27';
    for(let k=0;k<2;k++) for(const stroke of digits[id[k]]){
      const [x,z,w,l]=strokes[stroke], scale=1.75;
      mark(bead,sign*(half-26)-sign*z*scale,-sign*((k-.5)*2.15+x)*scale,l*scale,w*scale);
    }
  }
  const stand=frame.stand;
  add('box',0xaaafa1,stand.along,33,-.08,76,30,.16);
  for(const a of [-162,-149,-136,-123]) mark(0x929c94,a,33,.08,29);
  for(const c of [21,28,35,42]) mark(0x929c94,stand.along,c,75,.07);
  taxiPavement(group);
  // A glazed hall, handling shed and separate control cab face the apron.
  function hall(a,l,w,color) {
    add('box',cream,a,52.6,2.13,l,w,4.30);
    add('box',steel,a,52.6,4.39,l+1.15,w+1.15,.39);
    add('box',color,a,52.6-w*.5-.04,2.78,l-.85,.12,1.93);
    for(let x=-l*.5+1.5;x<l*.5;x+=3.6) add('box',cream,a+x,52.6-w*.5-.14,2.80,.20,.14,2.05);
  }
  hall(-138,31,8.0,blue);
  hall(-171,20,10.1,0x798b86);
  add('box',steel,-138,46.8,3.05,27.2,4.05,.36);
  for(const a of [-148,-138,-128]) add('pole',steel,a,45.25,1.47,.22,.22,2.96);
  add('box',cream,-112,54.2,4.5,4.8,4.85,9.0);
  add('box',steel,-112,54.2,8.52,6.28,6.55,.65);
  add('box',blue,-112,54.2,10.13,6.05,6.18,2.70);
  add('box',cream,-112,54.2,11.68,7.1,6.92,.50);
  for(const x of [-1,1])for(const z of [-1,1]) add('box',steel,-112+2.88*z,54.2+2.9*x,10.16,.17,.17,2.75);
  add('pole',steel,-111,54.2,13.45,.16,.16,3.25);
  for(let j=0;j<5;j++) add('box',j%2===0?0xa58056:0x879c90,-180+j*2.6,43+j%2*2.25,1.04,2.22,1.88,2.08);
  for(const a of [-184,-105]) {
    add('pole',steel,a,44,4.06,.26,.26,8.10);
    add('box',steel,a,43.48,8.12,1.8,1.4,.22);
  }
  for(const [shape,items] of Object.entries(parts)){
    const paint=shape==='mark';
    const material=new THREE.MeshLambertMaterial({polygonOffset:paint,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
    const mesh=new THREE.InstancedMesh(units[shape],material,items.length);
    mesh.name={box:'跑道机场与航站设施',pole:'机场助航灯与杆件',mark:'跑道和机坪漆线'}[shape];
    items.forEach(([m,color],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,new THREE.Color(color));});
    mesh.castShadow=!paint;mesh.receiveShadow=true;mesh.renderOrder=paint?2:0;group.add(mesh);
  }
  return group;
}

export function createCommuterPlane(paintedModel, bodyPaint) {
  const shell=0xf1efdf, belly=0x117c7d, stripe=0x55bab0, dark=0x28454f, metal=0x9eada9;
  const graphite=0x323c3d, amber=0xf5bb55;
  // Stations from the tail cone to the radome: z, centre height, half-beam, half-height.
  const stations=[
    [-9.2,2.95,.025,.04],[-8.3,2.97,.40,.45],[-6.5,2.92,.70,.68],
    [-4.35,2.78,1.04,.96],[-3.25,2.65,1.18,1.13],[-2,2.62,1.27,1.20],
    [3.65,2.62,1.27,1.20],[4.85,2.58,1.23,1.15],[5.75,2.50,1.14,.99],
    [6.65,2.36,.97,.78],[7.65,2.23,.68,.54],[8.7,2.20,.23,.22],[9.0,2.20,.02,.03],
  ];
  function skin(z, angle, lift=0) {
    const end=stations.findIndex(s=>s[0]>=z);
    const hi=stations[Math.max(1,end)], lo=stations[Math.max(0,end-1)];
    const t=(z-lo[0])/(hi[0]-lo[0]), mix=(i)=>lo[i]+(hi[i]-lo[i])*t;
    return [(mix(2)+lift)*Math.sin(angle),mix(1)+(mix(3)+lift)*Math.cos(angle),z];
  }

  // A gridded skin or a closed aerofoil is generated from ordered cross sections.
  function surface(rows, closed=false) {
    const columns=rows[0].length, vertices=rows.flat(2), indices=[];
    for(let r=1;r<rows.length;r++) for(let c=0;c<(closed?columns:columns-1);c++) {
      const a=(r-1)*columns+c,b=r*columns+c;
      const next=(c+1)%columns;
      indices.push(a,b,r*columns+next,a,r*columns+next,(r-1)*columns+next);
    }
    if(closed) for(let c=1;c<columns-1;c++) {
      const k=(rows.length-1)*columns;
      indices.push(0,c,c+1,k,k+c+1,k+c);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(vertices.length/3*2),2));
    g.setIndex(indices);g.computeVertexNormals();
    return g;
  }
  const body=new THREE.Mesh(paintedModel(add=>{
    function paint(rows,color,closed=false) {
      const g=surface(rows,closed);add(g,color,0,0,0,1,1,1);g.dispose();
    }
    function strut(start,end,diameter,color) {
      const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end), delta=b.clone().sub(a);
      const rotation=new THREE.Euler().setFromQuaternion(new THREE.Quaternion()
        .setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize()),'YXZ');
      const p=a.lerp(b,.5);
      add('tube',color,p.x,p.y,p.z,diameter,delta.length(),diameter,rotation.x,rotation.y,rotation.z);
    }
    const rad=Math.PI/180;
    for(const [start,end,color] of [[-116,116,shell],[116,126,stripe],[126,234,belly],[234,244,stripe]]) {
      const segments=Math.ceil((end-start)/12);
      paint(stations.map(([z])=>Array.from({length:segments+1},(_,i)=>skin(z,(start+(end-start)*i/segments)*rad))),color);
    }
    // Cockpit glazing, cabin windows and the lower livery all follow the same loft.
    for(const side of [-1,1]) {
      const panel=(from,to,angleLow,angleHigh,color,lift=.029)=>{
        const cuts=[from,(from+to)*.5,to,...stations.map(s=>s[0]).filter(z=>z>from && z<to)].sort((a,b)=>a-b);
        const rows=cuts.map(z=>{
          const low=angleLow(z), span=angleHigh(z)-low;
          return Array.from({length:10},(_,i)=>skin(z,(low+span*(side===1?i:9-i)/9)*side*rad,lift));
        });
        paint(rows,color);
      };
      for(let i=0;i<7;i++) {
        const z=-3.00+i*.96;
        panel(z,z+.60,()=>59,()=>84,dark);
      }
      panel(4.05,5.21,z=>48-9*(z-4.05),()=>82,dark,.035);
      panel(5.35,6.67,z=>39-26*(z-5.35),z=>81-17*(z-5.35),dark,.035);
    }
    // Profile points are chord fraction from the leading edge and camber.
    const foil=[[0,0],[.10,.052],[.32,.073],[.66,.047],[1,.004],[.72,-.016],[.32,-.029],[.08,-.022]];
    function aerofoil(stations,vertical,colors) {
      const rings=stations.map(([span,level,leading,chord])=>foil.map(([u,v])=>
        vertical?[-chord*v,span,leading-u*chord]:[span,level+chord*v,leading-u*chord]));
      for(let i=1;i<rings.length;i++) paint([rings[i-1],rings[i]],colors[i-1],true);
    }
    const wingSide=[
      [0,3.79,1.87,2.92],[5.75,3.93,1.89,2.72],[8.85,4.08,1.44,2.13],
      [9.83,4.17,1.14,1.79],[10.11,4.23,.88,1.32],
    ];
    const mirrored=side=>[...side.slice(1).reverse().map(([x,...rest])=>[-x,...rest]),...side];
    aerofoil(mirrored(wingSide),false,[belly,stripe,shell,shell,shell,shell,stripe,belly]);
    aerofoil(mirrored([[0,3.36,-5.88,2.26],[2.81,3.45,-6.74,1.58],[3.58,3.53,-7.12,1.07]]),
      false,[belly,shell,shell,belly]);
    aerofoil([[2.98,0,-5.9,2.91],[4.15,0,-6.79,2.12],[5.6,0,-7.92,1.37],[6.18,0,-8.22,.94]],
      true,[shell,belly,stripe]);
    const tire=new THREE.CylinderGeometry(.5,.5,1,16);
    tire.rotateZ(Math.PI/2);
    function wheel(x,z,r,width) {
      add(tire,graphite,x,r,z,width,2*r,2*r);
      add(tire,metal,x,r,z,width+.025,r*1.03,r*1.03);
    }
    for(const s of [-1,1]) {
      const nacelle=3.25*s;
      add('oval',belly,nacelle,3.57,1.12,1.11,1.22,3.94);
      add('oval',shell,nacelle,3.75,1.30,1.10,1.01,3.33);
      add('oval',graphite,nacelle,3.43,2.71,.70,.57,.43);
      // Paired wing lift struts terminate below the wing, clear of the prop discs.
      strut([s*.95,2.06,-.31],[s*5.84,3.92,1.28],.117,metal);
      strut([s*.96,2.03,-.46],[s*5.84,3.90,-.31],.108,metal);
      strut([s*.88,1.79,-.52],[s*1.62,.42,-.90],.17,metal);
      strut([s*.88,1.67,-1.90],[s*1.62,.42,-.90],.12,metal);
      wheel(s*1.62,-.90,.415,.32);
      add('oval',s===1?0x55bb91:0xde6d56,s*10.10,4.23,.76,.20,.13,.24);
    }
    strut([0,1.76,5.12],[0,.31,5.35],.15,metal);
    wheel(0,5.35,.31,.23);
    tire.dispose();
  }),bodyPaint);
  body.name='山城双发通勤客机';
  const blades=paintedModel(add=>{
    for(let j=0;j<3;j++) {
      const angle=j*Math.PI*2/3;
      add('oval',graphite,-.82*Math.sin(angle),.82*Math.cos(angle),0,.25,1.83,.112,0,0,angle);
      add('oval',amber,-1.63*Math.sin(angle),1.63*Math.cos(angle),.004,.155,.265,.089,0,0,angle);
    }
    add('oval',metal,0,0,.09,.40,.40,.60);
  });
  body.userData.propellers=[-1,1].map(s=>{
    const rotor=new THREE.Mesh(blades,bodyPaint);
    rotor.name=s===1?'右螺旋桨':'左螺旋桨';
    rotor.position.set(3.25*s,3.59,3.15);
    body.add(rotor);
    return rotor;
  });
  return body;
}
