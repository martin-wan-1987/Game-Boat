import * as THREE from 'three';
import {mesh,tube} from './naval-vessels.js';

// The outboard legs and the curved stern rail carry the AquaTheater sails.
// Fit the photographed rig to the aft apron of the registered hotel layout.
export function addTheaterRig(group,M,ship){
  const {well,topY}=ship.hotel;
  const stern=Math.min(...ship.deckOutline.map(([x])=>x));
  const apron=well.x-well.length/2-stern;
  const deck=ship.deckY,height=(topY-deck)*.61;
  const railX=stern+apron*.30;
  const span=ship.deckHalfWidthAt(railX,1)-1;
  const railPoint=u=>new THREE.Vector3(stern+apron*(.06+.24*u*u),deck+1.6,span*u);
  const foreFoot=new THREE.Vector3(stern+apron*.53,deck,span);
  const head=new THREE.Vector3(stern+apron*.40,deck+height,span*.53);
  const stayEnd=foreFoot.clone().lerp(head,.56);
  const mirror=(point,side)=>new THREE.Vector3(point.x,point.y,side*point.z);
  const stayPoint=u=>new THREE.Vector3(stayEnd.x,stayEnd.y-.35*(1-u*u),u*stayEnd.z);
  function spar(a,b,footRadius,headRadius){
    const axis=b.clone().sub(a);
    const part=mesh(group,new THREE.CylinderGeometry(headRadius,footRadius,axis.length(),12),M.white);
    part.position.copy(a).lerp(b,.5);
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize());
  }
  for(const side of [-1,1]){
    const aftFoot=railPoint(side);aftFoot.y=deck;
    const tip=mirror(head,side);
    spar(mirror(foreFoot,side),tip,.89,.57);
    spar(aftFoot,tip,.58,.43);
  }
  tube(group,M.white,mirror(head,-1).toArray(),head.toArray(),.34);
  // The painted crown and anchor are seen from astern against the open frame.
  const anchor=new THREE.Shape([
    [0,-.96],[.93,-.38],[.93,-.04],[.66,-.16],[.67,-.30],[.14,-.56],
    [.14,.15],[.72,.15],[.72,.30],[-.72,.30],[-.72,.15],[-.14,.15],
    [-.14,-.56],[-.67,-.30],[-.66,-.16],[-.93,-.04],[-.93,-.38],
  ].map(([x,y])=>new THREE.Vector2(x,y)));
  const crown=new THREE.Shape([
    [-.68,.41],[-.91,.93],[-.40,.70],[0,1.12],[.40,.70],[.91,.93],[.68,.41],
  ].map(([x,y])=>new THREE.Vector2(x,y)));
  const badgeScale=span*.246;
  for(const side of [-1,1]){
    const z=side*badgeScale*.35;
    tube(group,M.white,[head.x-.20,head.y,z],[head.x-.20,head.y+badgeScale*.35,z],.15);
  }
  const badge=mesh(group,new THREE.ExtrudeGeometry([crown,anchor],{depth:.08,bevelEnabled:false}),
    new THREE.MeshStandardMaterial({name:'AquaTheater crown and anchor',color:0x173761,roughness:.56}),
    head.x-.33,head.y-.23*badgeScale,0);
  badge.rotation.y=-Math.PI/2;
  badge.scale.setScalar(badgeScale);

  const panels=6,columns=6,rows=5,positions=[],indices=[];
  for(let i=0;i<=panels;i++){
    const u=2*i/panels-1,foot=railPoint(u);
    tube(group,M.white,[foot.x,deck,foot.z],foot.toArray(),.15);
    if(i<panels){
      const next=2*(i+1)/panels-1;
      tube(group,M.white,foot.toArray(),railPoint(next).toArray(),.20);
      tube(group,M.steel,stayPoint(u).toArray(),stayPoint(next).toArray(),.12);
    }
  }
  for(let panel=0;panel<panels;panel++){
    const start=positions.length/3;
    for(let row=0;row<=rows;row++)for(let col=0;col<=columns;col++){
      const s=col/columns,t=row/rows;
      // Four fixed corners, with hollow-cut edges and a bowed fabric belly.
      const edgeInset=.07*(1-2*s)*Math.sin(Math.PI*t);
      const u=2*(panel+s+edgeInset)/panels-1;
      const billow=Math.sin(Math.PI*s),point=railPoint(u).lerp(stayPoint(u),t);
      point.x-=.78*billow*Math.sin(Math.PI*t);
      point.y+=billow*(.43*(1-t)-.62*t);
      positions.push(point.x,point.y,point.z);
      if(row<rows&&col<columns){
        const a=start+row*(columns+1)+col,b=a+columns+1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
  }
  const cloth=new THREE.BufferGeometry();
  cloth.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  cloth.setIndex(indices);cloth.computeVertexNormals();
  mesh(group,cloth,new THREE.MeshStandardMaterial({
    name:'AquaTheater tension sails',color:0xf0e3c9,side:THREE.DoubleSide,roughness:.92,
  }));
}
