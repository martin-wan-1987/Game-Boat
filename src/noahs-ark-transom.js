import * as THREE from 'three';
import {mesh,tube} from './naval-vessels.js';

// An eight-corner boundary in station coordinates (beam fraction, height
// fraction). A small rake shears an entire edge without changing its seal.
function outline(s,width,low,high,cornerS,cornerV,rake=0){
  const l=s-width/2,r=s+width/2;
  return [
    [l+cornerS,low],[r-cornerS,low],[r,low+cornerV],[r,high-cornerV],
    [r-cornerS,high],[l+cornerS,high],[l,high-cornerV],[l,low+cornerV],
  ].map(([u,v])=>new THREE.Vector2(u+rake*(v-low)/(high-low),v));
}

function transomMetal(g,point){
  // Mapping the extrusion's three axes directly through the transom retains
  // its rake and changing breadth, including around the inspection cutouts.
  function plate(material,outer,back,front,hole){
    const shape=new THREE.Shape(outer);
    if(hole)shape.holes.push(new THREE.Path(hole.slice().reverse()));
    const geo=new THREE.ExtrudeGeometry(shape,{depth:front-back,bevelEnabled:false});
    const {position,uv}=geo.attributes;
    for(let i=0;i<position.count;i++){
      const p=point(position.getY(i),position.getX(i),back+position.getZ(i));
      position.setXYZ(i,p.x,p.y,p.z);
      uv.setXY(i,p.z*.14,p.y*.14);
    }
    geo.computeVertexNormals();
    mesh(g,geo,material);
  }
  function hinge(a,b,v,depth,radius,mat){
    tube(g,mat,point(v,a,depth).toArray(),point(v,b,depth).toArray(),radius);
  }
  return {plate,hinge};
}

// Coordinates measured at the waist joint between the two stern castings.
const sideLock=.73,centreWeb=.312;

export function buildArkTransom(g,M,point){
  const {plate,hinge}=transomMetal(g,point);
  for(const side of [-1,1]){
    const profile=(s,w,low,high,cs,cv,rake=0)=>outline(side*s,w,low,high,cs,cv,side*rake);
    const leaf=profile(.554,.746,.068,.964,.036,.027,.012);
    const window=profile(.55,.438,.189,.866,.029,.023,.018);
    plate(M.rubber,profile(.554,.778,.051,.974,.038,.029,.012),.015,.17);
    // Each sloping door is one pierced leaf. The floor of its service well
    // stays behind the coaming and the two separate smoked inset panels.
    plate(M.panel,leaf,.17,.55,window);
    plate(M.lining,window,.16,.21);
    const border=profile(.55,.488,.172,.884,.032,.023,.018);
    plate(M.trim,border,.55,.68,window);
    for(const s of [.473,.619]){
      plate(M.dark,profile(s,.137,.246,.808,.012,.012,.018),.21,.29);
      plate(M.grille,profile(s,.107,.260,.799,.009,.009,.018),.29,.34);
    }
    for(const v of [.307,.705]){
      plate(M.lining,profile(.555,.294,v,v+.017,.005,.002,.001),.34,.405);
    }
    const outerSpine=profile(.891,.066,.068,.956,.014,.018,.012);
    plate(M.dark,outerSpine,.54,.69);
    plate(M.panel,profile(.89,.044,.078,.946,.009,.013,.012),.69,.81);

    // The sill carries the hinge pin, compression dogs and a visible shank
    // for each lock. All protrusions stay within a metre of the door skin.
    for(const s of [.36,sideLock]){
      plate(M.lining,profile(s,.122,.010,.148,.014,.014),.14,.50);
      plate(M.dark,profile(s,.088,.026,.126,.012,.013),.50,.67);
      const mid=side*s;
      hinge(mid-.051,mid+.051,.088,.64,.28,M.trim);
      for(const dz of [-.032,.032]){
        hinge(mid+dz-.011,mid+dz+.011,.088,.64,.37,M.dark);
      }
      plate(M.trim,profile(s,.037,.029,.072,.006,.006),.64,.82);
    }
    for(const v of [.223,.58]){
      const mid=side*(.87+.012*v),block=profile(.865,.10,v-.018,v+.018,.014,.008);
      plate(M.dark,block,.68,.75);
      hinge(mid-.054,mid+.054,v,.70,.22,M.trim);
    }
    const sign=profile(.825,.105,.024,.048,.005,.003);
    plate(M.rubber,sign,.12,.22);
    for(let i=0;i<3;i++){
      const s=.792+i*.025;
      plate(M.warning,profile(s,.013,.028,.044,.003,.002,.009),.22,.245);
    }
  }
  // Broad, projecting centre seal with two dark contact lines at the flanks.
  plate(M.rubber,outline(0,.384,.021,.994,.028,.019),.02,.22);
  plate(M.trim,outline(0,.348,.031,.986,.026,.018),.22,.48);
  plate(M.panel,outline(0,centreWeb,.043,.979,.024,.017),.48,.73);
  // Stencilled '01' is built into the narrow centre door, like the end view.
  plate(M.dark,outline(-.029,.052,.614,.688,.004,.004),.73,.752,
    outline(-.029,.032,.625,.676,.003,.003));
  plate(M.dark,outline(.025,.010,.614,.688,.002,.002),.73,.752);
  // Short steel tongues meet the below-waist ribs at their common datum.
  plate(M.panel,outline(0,centreWeb,0,.047,.012,.005),.15,.53);
  for(const side of [-1,1]){
    plate(M.dark,outline(side*sideLock,.10,0,.031,.007,.004),.08,.40);
  }
}

export function buildArkLowerTransom(g,M,point){
  const {plate,hinge}=transomMetal(g,(v,s,depth)=>{
    const p=point(v,s,depth);
    // The three cast lock shoes extend just below their supporting keel edge.
    p.y-=.45*Math.max(0,1-v/.14);
    return p;
  });
  // A folded centre web, then one narrower guide below each outer door dog.
  // The unplated shell between guides shows through to the keel.
  plate(M.rubber,outline(0,centreWeb+.056,.18,1,.017,.018),.025,.17);
  plate(M.trim,outline(0,centreWeb+.018,.19,1,.014,.017),.17,.33);
  plate(M.panel,outline(0,centreWeb,.205,1,.014,.016),.33,.53);
  for(const side of [-1,1]){
    const s=side*sideLock;
    plate(M.rubber,outline(s,.148,.15,1,.017,.016),.025,.14);
    plate(M.dark,outline(s,.116,.17,1,.012,.012),.14,.40);
    // The steel wear strip stops short of the black socket at the foot.
    plate(M.trim,outline(s,.036,.32,.96,.006,.012),.40,.48);
  }
  // Each lock hinges into a projecting black socket with a visible bevel and
  // a short, dull pin across its upper lug.
  for(const s of [-sideLock,0,sideLock]){
    const width=s===0?.25:.19,head=s===0?.44:.37;
    plate(M.dark,outline(s,width+.047,0,head,.038,.046),.05,.56);
    plate(M.trim,outline(s,width+.018,.012,head-.018,.033,.041),.56,.71);
    plate(M.rubber,outline(s,width,.013,head-.04,.031,.038),.71,1.27);
    plate(M.dark,outline(s,width*.59,.057,head-.10,.016,.027),1.27,1.42);
    const pinY=head-.088;
    hinge(s-width*.36,s+width*.36,pinY,1.42,.20,M.trim);
  }
}
