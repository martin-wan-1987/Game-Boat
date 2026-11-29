// Each builder works in metres, in the local frame of its service point.
// The helipad origin is its landing surface; the berth origin is water level.
export function buildAirport(place) {
  const paint=0xece4bb, asphalt=0x56615f, concrete=0xabac9e;
  place('box',0,-.75,0,21.8,1.35,21.6,concrete);
  place('oct',0,-.04,0,15.2,.08,15.2,asphalt,Math.PI/8);
  // The two nested octagons leave a continuous touchdown perimeter around the H.
  place('oct',0,.01,0,13,.02,13,paint,Math.PI/8);
  place('oct',0,.028,0,12.35,.016,12.35,asphalt,Math.PI/8);
  for(const x of [-1.45,1.45]) place('box',x,.048,0,.69,.023,4.9,paint);
  place('box',0,.048,0,2.3,.023,.69,paint);
  for(const x of [-6,6]) for(const z of [-6,6])
    place('oct',x,.17,z,.5,.35,.5,0x9fc8b1);

  // A low dispatch cabin sits along the inland perimeter, outside the rotor disc.
  place('box',-4.65,1.5,-8.5,8.4,3.05,3.4,0xbfb8a5);
  place('box',-4.65,1.94,-6.77,7.45,1.12,.11,0x42616a);
  for(const x of [-7,-5,-3]) place('box',x,1.94,-6.69,.10,1.15,.10,0xc5c6b9);
  place('box',-4.65,3.13,-8.5,8.9,.34,3.85,0x748985);
  place('box',-3.5,3.53,-8.8,1.9,.46,1.0,0xa9b5b1);
  for(const x of [2.2,4.3,6.4]) place('box',x,.59,-8.6,1.7,1.25,1.45,0xa87c55);
  place('oct',8.6,2.1,-8.45,.19,4.35,.19,0xdcd5bd);
  place('box',8.6,4.02,-7.7,.59,.47,1.55,0xd77b50);
  place('box',8.6,4.01,-7.65,.60,.48,.40,paint);
}

export function buildPort(place) {
  const deckTop=3.65, steel=0x5d7778, crane=0xc19656, concrete=0x9e9d8a;
  place('box',0,deckTop-.55,-22.25,44,1.1,27,concrete);
  for(const x of [-19,-9,0,9,19]) {
    for(const z of [-10,-32]) place('oct',x,-.45,z,1.5,6.75,1.5,0x596269);
    place('box',x,2.21,-8.6,1.4,2.52,.68,0x40494c);
    place('oct',x,3.96,-10,.76,.62,.76,0x695f58);
  }
  // A low cargo pontoon bridges the freeboard difference between ship and quay.
  const pontoonFace=-4.42, pontoonDepth=4.15, pontoonZ=pontoonFace-pontoonDepth/2;
  place('box',0,.22,pontoonZ,25,1.28,pontoonDepth,0x526166);
  place('box',0,1.02,pontoonZ,25.3,.32,pontoonDepth,0x9c8b70);
  for(const x of [-10,-5,0,5,10]) {
    place('box',x,.70,pontoonFace,1.08,1.10,.64,0x38444a);
    place('oct',x,1.39,pontoonFace-1.05,.39,.42,.39,steel);
  }
  for(let step=0;step<8;step++) {
    const rise=(step+1)*(deckTop-1.18)/8;
    place('box',10,1.18+rise/2,-5.50-step*.47,2.2,rise,.48,concrete);
  }
  const add=(kind,x,y,z,w,h,d,color)=>place(kind,x,deckTop+y,z,w,h,d,color);
  add('box',-11,2.75,-29.7,15.0,5.5,8.7,0xb3b4a2);
  add('roof',-11,6.68,-29.7,16.2,2.36,9.5,0x788d89);
  for(const x of [-15.6,-9.9,-5.7]) {
    add('box',x,1.69,-25.3,2.9,3.38,.2,steel);
    add('box',x,3.51,-24.7,3.7,.23,1.5,0x77867e);
  }

  const cargo=[0xa5654d,0x738675,0xad965f,0x667e89];
  for(let row=0;row<2;row++) for(let bay=0;bay<3;bay++) {
    const x=-14.1+6.5*bay, z=-20+3.0*row, tiers=1+(bay+row)%2;
    for(let tier=0;tier<tiers;tier++) {
      const y=1.18+tier*2.37;
      add('box',x,y,z,6.05,2.34,2.45,cargo[(row+tier+bay)%cargo.length]);
      for(const end of [-1,1]) add('box',x+2.77*end,y,z, .15,2.35,2.50,0xb0a594);
    }
  }
  // Rail-mounted portal crane, with separate trolley, ropes and lifting spreader.
  const rails=[5,14];
  for(const x of rails) {
    add('box',x,.11,-21.3,.26,.22,24.6,steel);
    for(const z of [-16,-27.5]) {
      add('box',x,.6,z,1.5,.90,2.25,0x5b6866);
      add('box',x,6.15,z,.97,10.4,1.13,crane);
    }
    add('box',x,11.59,-20.9,.96,1.02,15.3,crane);
  }
  for(const z of [-16,-27.5]) add('box',9.5,11.74,z,10.5,.9,.88,crane);
  add('box',9.5,12.53,-19.62,1.42,.92,22.48,crane);
  add('box',9.5,11.41,-29.85,3.35,1.65,2.45,steel);
  add('box',9.5,11.66,-10,.93,.8,2.7,steel);
  add('box',10.49,10.94,-10.9,1.3,1.85,1.45,0x526d70);
  for(const z of [-9.25,-10.75]) add('box',9.5,8.52,z,.13,5.67,.13,steel);
  add('box',9.5,5.66,-10,4.64,.32,2.1,crane);
}

const apartmentWalls=[0xe1cfaa,0xd8bba2,0xd1cbb8,0xe6d9bb];
const apartmentRoofs=[0x9d6853,0x687f7b,0xb27659];

export function buildHousing(place,index) {
  const wall=apartmentWalls[index%apartmentWalls.length], roof=apartmentRoofs[index%apartmentRoofs.length];
  const stories=index%2===0?3:5, width=7.15+(index%3)*.35;
  place('box',0,-.60,0,width+.62,1.95,6.62,0xa5977d);
  place('tenement',0,4.35,0,width,8,5.85,wall);
  place('box',0,8.5,0,width+.46,.32,6.23,0xc9b99b);
  const upperWidth=stories===3?width:width*.8, upperDepth=stories===3?5.85:4.64;
  const top=8.66+(stories-3)*2.55;
  if(stories>3) place('house',0,(8.66+top)/2,0,upperWidth,top-8.66,upperDepth,wall);
  place('roof',0,top+.81,0,upperWidth+.66,1.62,upperDepth+.70,roof);
  place('box',upperWidth*.27,top+1.34,-.75,.52,1.58,.56,0x9c8871);
  for(const y of [3.0,5.7]) {
    place('box',-width*.08,y,3.11,width*.5,.23,.78,0xcbbb9e);
    place('box',-width*.08,y+.34,3.46,width*.5,.48,.12,0x778982);
  }
}
