import {Vector3} from 'three';
import {deckHeightAt} from './deck-surface.js';
import {createHullLoft} from './hull-loft.js';
import {arkBulbPatches} from './noahs-ark-bulb.js';

// All coordinates are game metres. The longitudinal profiles describe the
// supplied reference silhouette, with +X forward and +Z to starboard.
const length=384, beamWater=68, draft=14, seamY=17, roofY=58;
const roofAft=-166, roofFore=.48*length;
const bow=length/2;
const roofStart=30;
const navigationRadius=5.32;
export const ARK_ROOF_EQUIPMENT={
  navigation:{x:-35,z:17,halfLength:navigationRadius,halfWidth:navigationRadius},
  exhausts:{x:-143,z:-5.2,halfLength:7.85,halfWidth:2.5},
};

// Relative half breadth and immersed depth at each station. The stern is
// transom-ended. The bow retains a flat face wide enough for the round hatch.
const form=[
  [0,.73,.48], [.045,.83,.67], [.12,.95,.91], [.23,1,1],
  [.48,1,1], [.61,.96,.97], [.72,.86,.68], [.8125,.70,5/draft],
  [.890625,.53,3/draft], [.96875,.39,2/draft], [1,.32,1.5/draft],
];
const makeStations=scale=>form.map(([t,breadth,depth])=>[t,breadth*scale,depth,3,2.25,0]);
// createHullLoft takes the maximum sectional radius, whereas beamWater
// describes the breadth at y=0. Measure this conversion on its own loft.
const datum={length,beamWater,draft,hullTopY:seamY,hullStations:makeStations(.5)};
const halfAtWater=createHullLoft(datum).point(.375,draft/(draft+seamY),1).z;

export const NOAHS_ARK={
  id:'noahs-ark-zzq',name:"Noah's Ark ZZQ",displayName:'诺亚方舟 ZZQ',designation:'ARK ZZQ',number:'ZZQ',
  appearance:{hull:'#374149',antifoul:'#33282a',deck:'#59636b',paint:0x7b858b,rust:.035},
  length,beamWater,draft,operatingDraft:draft,designMass:185000000,hullTopY:seamY,deckY:roofY,
  // A sealed multi-compartment ark has submarine-like reserve integrity.
  // This changes its damage response, while the hydrostatic solver still
  // derives mass and lift from the same visible envelope.
  buoyancyScale:1.12,structural:{rollElastic:34,rollFailure:52,pitchElastic:18},
  floodingRateScale:.22,sinkingFloodThreshold:.58,
  hullStations:makeStations(.5*beamWater/(2*halfAtWater)),
  ramp:{start:roofStart,rise:(30-roofY)*((bow-roofStart)/(roofFore-roofStart))**2},
  houses:[],weapons:[],deckBlocks:[],deckStructure:false,
  walkRestrictedAreas:Object.values(ARK_ROOF_EQUIPMENT).map(({x,z,halfLength,halfWidth})=>
    [x-halfLength,x+halfLength,z-halfWidth,z+halfWidth]),
  topsidesPatches:arkTopsidesPatches,
  gyradiusRoll:26,gyradiusPitch:108,gyradiusYaw:108,
  downflood:{height:27,halfBeam:30,sealed:true},lossPoint:[-8,24,0],
  dynamics:{wettedArea:29200,swayArea:6900,friction:.0028,surgeRecovery:.46,
    rollLinear:6.8e8,rollQuadratic:6.4e8,pitchDamping:7e10,yawDamping:2.7e10,
    thrust:3.85e7,freeSpeed:18,rudderArea:98,rudderDepth:11,clr:[-42,-9.5,0]},
  propulsion:{
    shafts:[-21,-8,8,21].map(z=>({position:[-184,-7.9,z],radius:3.25,blades:5,hand:Math.sign(z),rpm:150})),
    rudders:[-20,20].map(z=>({position:[-188,-7.95,z],length:5.5,height:7.4})),
  },
};

const lower=createHullLoft(NOAHS_ARK);
export const arkRoofHeightAt=x=>deckHeightAt(NOAHS_ARK,x);

// Each row rolls from the lower hull to the centre of the roof. The first
// coordinate is the fraction of the rise (also the transom/bow rake), the
// second is the remaining half breadth. Paired p4 points meet at the ridge.
const folds=[[0,1],[.21,.987],[.77,.91],[1,.72],[1,0]];
export function arkSection(t,side=1){
  const seam=lower.point(t,1,side);
  const roofX=roofAft+t*(roofFore-roofAft),height=arkRoofHeightAt(roofX);
  return folds.map(([rise,breadth])=>new Vector3(
    seam.x+(roofX-seam.x)*rise,
    seam.y+(height-seam.y)*rise,
    seam.z*breadth,
  ));
}

// Integrate the same folded envelope for immersion. The roof carries deck
// drag; the outer sides and raked end faces carry pressure. No contact face
// is needed at the seam internal to the joined hulls.
function arkTopsidesPatches(stations){
  const patches=[];
  function quad(a,b,c,d,kind,winding=1){
    for(const [p,q,r] of [[a,b,d],[d,b,c]]){
      const normal=q.clone().sub(p).cross(r.clone().sub(p)).multiplyScalar(winding);
      const area=normal.length()/2;
      patches.push({kind,area,pos:p.clone().add(q).add(r).multiplyScalar(1/3),nrm:normal.normalize()});
    }
  }
  for(const side of [-1,1]){
    let left=arkSection(0,side);
    for(let i=1;i<=stations;i++){
      const right=arkSection(i/stations,side);
      for(let j=0;j<folds.length-1;j++){
        quad(left[j],right[j],right[j+1],left[j+1],j===folds.length-2?'deck':'side',side);
      }
      left=right;
    }
  }
  for(const t of [0,1]){
    const side=2*t-1,a=arkSection(t,side),b=arkSection(t,-side);
    // The two top edges share a plane; their chord is the top of this cap.
    for(let i=0;i<folds.length-2;i++)quad(a[i],b[i],b[i+1],a[i+1],'side');
  }
  return patches.concat(arkBulbPatches(NOAHS_ARK));
}

// The edge stations form the game deck polygon. Walk constraints interpolate
// those same segments so rail clearance agrees with the projected water mask.
const edges=Array.from({length:65},(_,i)=>arkSection(i/64)[3]);
export function arkRoofHalfWidthAt(x){
  if(x<roofAft||x>roofFore)return 0;
  const step=(x-roofAft)/(roofFore-roofAft)*(edges.length-1);
  const i=Math.min(Math.floor(step),edges.length-2);
  return edges[i].z+(edges[i+1].z-edges[i].z)*(step-i);
}
NOAHS_ARK.deckOutline=edges.slice().reverse().map(p=>[p.x,p.z]).concat(edges.map(p=>[p.x,-p.z]));
NOAHS_ARK.deckHalfWidthAt=arkRoofHalfWidthAt;
NOAHS_ARK.deckHalfWidth=Math.max(...edges.map(p=>p.z));
NOAHS_ARK.overallBeam=2*lower.point(.375,1,1).z;

// Place the working longitudinal CG over the integrated calm-water lift.
// This keeps a transom-heavy hull on its intended even keel at rest.
let lift=0,liftMoment=0;
for(const face of lower.buildPatches()){
  if(face.kind==='deck'||face.pos.y>=0)continue;
  const force=face.pos.y*face.area*face.nrm.y;
  lift+=force;
  liftMoment+=face.pos.x*force;
}
NOAHS_ARK.cg=[liftMoment/lift,-2.4,0];
NOAHS_ARK.bridgeEye=[121,arkRoofHeightAt(121)+1.65,0];
NOAHS_ARK.deckEye=[82,arkRoofHeightAt(82)+1.75,-11];
NOAHS_ARK.walkStart=[76,0];
NOAHS_ARK.superstructure={x:(roofAft+roofFore)/2,z:0,length:roofFore-roofAft,
  width:2*NOAHS_ARK.deckHalfWidth,centreY:(seamY+roofY)/2,topY:roofY};
const lampX=roofStart-14;
NOAHS_ARK.bridgeRoof={x:lampX,z:0,y:arkRoofHeightAt(lampX),length:14,width:2*arkRoofHalfWidthAt(lampX)};
