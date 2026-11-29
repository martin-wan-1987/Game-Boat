import {testCityFocusTouch} from './city-focus-touch.mjs';
import {runwayPoint} from '../src/city-airport.js';

/** Exercise the production city through the loaded Ego page's touch surface.
 * Simulation time is controlled through Game.step; UI actions use CDP touches.
 */
export async function testCityOperations(page, variants, applySurface, onExpansionStart) {
  const checks=[];
  const variant=name=>variants.find(v=>v.name===name);
  const check=(name,pass,evidence)=>{
    checks.push({name,pass:Boolean(pass),evidence});
    if(!pass)throw new Error(name);
  };
  const active=()=>page.evaluate(()=>[...window.__cityAuditInput.active.keys()]);
  const dispatch=async(type,points=[])=>{
    const before=await page.evaluate(()=>({sequence:__cityAuditInput.events.length,count:__cityAuditInput.active.size}));
    const releasing=type==='touchEnd'||type==='touchCancel';
    if(releasing&&!before.count)return;
    await page.cdp('Input.dispatchTouchEvent',{type,touchPoints:points.map(({x,y},i)=>({x,y,id:i+1,radiusX:1,radiusY:1,force:1}))});
    const pointerType={touchStart:'pointerdown',touchMove:'pointermove',touchEnd:'pointerup',touchCancel:'pointercancel'}[type];
    await page.waitForFunction(({from,pointerType,points})=>{
      const t=window.__cityAuditInput, seen=t.events.slice(from).some(e=>e.type===pointerType);
      return seen&&t.active.size===points.length&&points.every(p=>[...t.active.values()].some(q=>Math.hypot(p.x-q.x,p.y-q.y)<.75));
    },{from:before.sequence,pointerType,points},{timeout:6000});
  };
  const tap=async id=>{
    const hit=await page.evaluate(id=>{
      const el=document.getElementById(id);
      if(!el||el.disabled||!el.getClientRects().length)throw new Error('Unavailable touch control '+id);
      el.scrollIntoView({block:'nearest',inline:'nearest'});
      const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      if(!__viewport.contains(x,y)||!el.contains(document.elementFromPoint(x,y)))throw new Error('Obstructed touch control '+id);
      return {x,y,from:__cityAuditInput.events.length};
    },id);
    await dispatch('touchStart',[hit]);await dispatch('touchEnd');
    await page.waitForFunction(({id,from})=>__cityAuditInput.events.slice(from).some(e=>e.type==='click'&&e.id===id),{id,from:hit.from},{timeout:6000});
  };
  const state=()=>page.evaluate(()=>{
    const g=__game,c=g.city;
    const text=id=>document.getElementById(id).textContent.trim();
    return {...c.status,time:c.time,paused:g.paused,running:g.running,mode:g.mode,
      camera:[c.yaw,c.elevation,c.magnification],contacts:g.input.contacts.size,
      routes:c.operations.logistics, rescuing:Boolean(c.operations.rescue),
      ui:{population:text('cityPopulation'), stock:text('cityStock'), supply:text('citySupply'),
        forecast:text('cityForecast'), outcome:text('cityOutcome'), section:text('cityStatus'),
        development:text('cityDevelopment'), gate:text('cityLandGate'), work:text('cityConstruction'),
        developmentOpen:!document.getElementById('cityDevelopmentPage').hidden,
        paused:document.getElementById('cityPause').getAttribute('aria-pressed')==='true',
        houseDisabled:document.getElementById('cityHouse').disabled,expandDisabled:document.getElementById('cityExpand').disabled,
        wallDisabled:document.getElementById('cityReinforce').disabled}};
  });
  const step=async seconds=>{await page.evaluate(seconds=>__game.step(seconds),seconds);return state();};
  const numbers=s=>(s.match(/\d+/g)||[]).map(Number);
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const deliveries=[
    {route:'sea',label:'货船',stock:'engineering',load:6},
    {route:'air',label:'直升机',stock:'civic',load:4},
    {route:'plane',label:'运输机',stock:'civic',load:8},
  ];
  const supplyMatches=s=>{
    const lines=s.ui.supply.split('·').map(line=>line.trim());
    return lines.length===deliveries.length&&deliveries.every(({route,label})=>{
      const line=lines.find(line=>line.startsWith(label));
      const remaining=Math.max(0,s.routes[route].arrival-s.time);
      return line?.slice(label.length).trim()===(remaining>0?Math.ceil(remaining)+'秒':'卸货中');
    });
  };
  // No spending takes place between these samples. Count every scheduled
  // arrival in (before, after], including either aircraft sharing civic stock.
  const ledgerMatches=(before,after)=>{
    const expected={engineering:before.engineering,civic:before.civic};
    for(const {route,stock,load} of deliveries){
      const {start,arrival,nextStart}=before.routes[route];
      const completed=t=>Math.floor((t-arrival)/(nextStart-start));
      expected[stock]+=(completed(after.time)-completed(before.time))*load;
    }
    return after.engineering===expected.engineering&&after.civic===expected.civic;
  };
  const checkHud=(name,s)=>check(name,
    supplyMatches(s)&&equal(numbers(s.ui.stock),[s.engineering,s.civic])&&equal(numbers(s.ui.population),[s.population])&&
    equal(numbers(s.ui.development),[s.housing,s.maxHousing,s.expansions])&&s.ui.outcome===s.lastOutcome&&
    s.ui.expandDisabled===(s.paused||!s.canExpand)&&s.ui.houseDisabled===(s.paused||!s.canBuild)&&s.ui.wallDisabled===(s.paused||!s.canReinforce),s);
  const sampleWorksite=()=>page.evaluate(()=>{
    const city=__game.city, land=city.landscape;
    const area=point=>{
      const ring=Array.from({length:land.coastSegments},(_,i)=>point(i*2*Math.PI/land.coastSegments));
      return Math.abs(ring.reduce((twiceArea,a,i)=>{
        const b=ring[(i+1)%ring.length];
        return twiceArea+a.x*b.z-b.x*a.z;
      },0))/2;
    };
    const surfaces=['山腰筑堤台地','山脊、海崖与礁岸'].map(name=>{
      const mesh=land.group.getObjectByName(name);
      return mesh.morphTargetInfluences?.[0]??0;
    });
    const work=city.reclamation;
    return {defended:area(land.coastPoint),developed:area(a=>land.constructionPoint(a,1)),
      surfaces,visible:work.group.visible,truck:work.truck.group.position.toArray(),
      tip:work.truck.bed.rotation.x,sand:work.stream.visible&&work.gravel.visible};
  });
  const framedWorksite=()=>page.evaluate(async()=>{
    const {Raycaster,Vector2,Vector3}=await import('three');
    const city=__game.city,work=city.reclamation,camera=city.camera;
    const canvas=__game.renderer.domElement,rect=canvas.getBoundingClientRect();
    city.scene.updateMatrixWorld(true);
    const opaque=[];
    for(const group of [city.landscape.group,city.traffic.group,work.group]){
      group.traverseVisible(item=>{if(item.isMesh)opaque.push(item);});
    }
    const ray=new Raycaster(), point=new Vector3();
    function inspect(target){
      const meshes=[];
      target.traverseVisible(item=>{if(item.isMesh)meshes.push(item);});
      const box={left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};
      for(const mesh of meshes){
        const positions=mesh.geometry.attributes.position;
        for(let i=0;i<positions.count;i++){
          point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld).project(camera);
          if(point.z < -1 || point.z > 1)continue;
          const x=rect.left+(1+point.x)*rect.width/2, y=rect.top+(1-point.y)*rect.height/2;
          box.left=Math.min(box.left,x);box.right=Math.max(box.right,x);
          box.top=Math.min(box.top,y);box.bottom=Math.max(box.bottom,y);
        }
      }
      const width=box.right-box.left,height=box.bottom-box.top;
      const result={box,boxArea:width*height,world:target.getWorldPosition(point).toArray(),sample:null};
      // Only a frontmost, unobscured surface on the actual canvas counts.
      const fractions=[.5,.25,.75,.125,.875,.375,.625];
      for(const fy of fractions)for(const fx of fractions){
        const x=box.left+width*fx,y=box.top+height*fy;
        if(!Number.isFinite(x+y)||!__viewport.contains(x,y)||document.elementFromPoint(x,y)!==canvas)continue;
        ray.setFromCamera(new Vector2(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height),camera);
        ray.far=Infinity;
        const hit=ray.intersectObjects(meshes,false)[0];
        if(!hit)continue;
        ray.far=hit.distance+.01;
        const nearest=ray.intersectObjects(opaque,false)[0];
        if(nearest&&meshes.includes(nearest.object)){
          result.sample={x,y,world:nearest.point.toArray()};
          return result;
        }
      }
      return result;
    }
    return {sector:work.site.sector,visible:work.group.visible,focus:city.focus.toArray(),
      eye:camera.position.toArray(),canvas:[rect.x,rect.y,rect.width,rect.height],
      truck:inspect(work.truck.group),trestle:inspect(work.trestle)};
  });
  const nextDelivery=async kind=>{
    const eta=kind+'ETA';
    let before=await state();
    // Start at a departure and witness this particular vehicle leave and return.
    if(before.time!==before.routes[kind].start)before=await step(before.routes[kind].nextStart-before.time);
    const vehiclePosition=()=>page.evaluate(kind=>{
      const t=__game.city.traffic,vehicle={air:t.heli.body,sea:t.boat,plane:t.plane}[kind];
      return vehicle.position.toArray();
    },kind);
    const stations=await page.evaluate(()=>{
      const land=__game.city.landscape;
      return {air:land.airportPoint(),sea:land.dockPoint(),runway:land.runway};
    });
    const {runway}=stations;
    const station=kind==='plane'?runwayPoint(runway,runway.stand.along,runway.stand.cross):stations[kind];
    const stand=[station.x,station.y,station.z];
    const horizontal=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
    const departure=await vehiclePosition();
    const samples=[before];
    let taxi, rollout;
    if(kind==='plane'){
      samples.push(await step(before[eta]*.2));
      taxi=await vehiclePosition();
    }
    const outbound=await step(before.time+before[eta]/2-samples.at(-1).time), mid=await vehiclePosition();
    samples.push(outbound);
    if(kind==='plane'){
      await tap('cityPause');
      const frozen=await step(before[eta]);
      check('in-flight-pause-touch',frozen.paused&&frozen.time===outbound.time&&equal(mid,await vehiclePosition())&&
        frozen[eta]===outbound[eta]&&frozen.ui.supply===outbound.ui.supply&&ledgerMatches(outbound,frozen),frozen);
      await tap('cityPause');
      samples.push(await step(before[eta]*.25));
      rollout=await vehiclePosition();
      check('transport-runway-ground-and-air',horizontal(taxi,stand)>1&&horizontal(rollout,stand)>1&&
        Math.abs(taxi[1]-stand[1])<.01&&Math.abs(rollout[1]-stand[1])<.01&&mid[1]>stand[1]+1,
        {stand,taxi,mid,rollout});
    }
    const approaching=await step(samples.at(-1)[eta]-.125);
    const arrived=await step(approaching[eta]), parked=await vehiclePosition();
    samples.push(approaching,arrived);
    check('automatic-'+kind+'-delivery',horizontal(stand,departure)<.01&&horizontal(departure,mid)>1&&horizontal(stand,parked)<.01&&
      (kind==='sea'||(mid[1]>parked[1]+1&&Math.abs(parked[1]-stand[1])<.01))&&approaching[eta]>0&&arrived[eta]===0&&
      samples.every(supplyMatches)&&samples.slice(1).every((s,i)=>ledgerMatches(samples[i],s)),
      {departure,mid,parked,readouts:samples.map(s=>[s.time,s.engineering,s.civic,s.ui.supply])});
    if(kind!=='plane')return arrived;
    const {start,arrival,nextStart}=before.routes.plane;
    const unloading=await step((nextStart-arrival)/2), standby=await vehiclePosition();
    const next=await step(nextStart-unloading.time);
    check('transport-plane-unloads-once-per-flight',arrival-start===26&&nextStart-start===36&&
      unloading.planeETA===0&&next.planeETA===arrival-start&&equal(parked,standby)&&
      supplyMatches(unloading)&&supplyMatches(next)&&ledgerMatches(arrived,unloading)&&ledgerMatches(unloading,next),
      {arrival,unload:unloading.ui.supply,next:next.ui.supply,parked,standby,stock:[arrived.civic,unloading.civic,next.civic]});
    return next;
  };
  const cameraPoints=()=>page.evaluate(()=>{
    const canvas=__game.renderer.domElement,r=__viewport.rect;
    for(let y=Math.ceil(r.top+12);y<r.bottom-24;y+=12)for(let x=Math.ceil(r.left+12);x<r.right-110;x+=12){
      if([[x,y],[x+20,y+8],[x+96,y],[x+76,y]].every(([a,b])=>document.elementFromPoint(a,b)===canvas))return [{x,y},{x:x+96,y}];
    }
    throw new Error('City canvas has no reachable 96-pixel pinch span');
  });

  await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await applySurface(page,variant('393x852-portrait'));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const wasRunning=await page.evaluate(()=>{
    const input={events:[],active:new Map(),controller:new AbortController()};
    window.__cityAuditInput=input;
    for(const type of ['pointerdown','pointermove','pointerup','pointercancel','click']){
      window.addEventListener(type,e=>{
        const point={x:e.clientX,y:e.clientY};
        if(type==='pointerdown'||(type==='pointermove'&&input.active.has(e.pointerId)))input.active.set(e.pointerId,point);
        if(type==='pointerup'||type==='pointercancel')input.active.delete(e.pointerId);
        input.events.push({type,id:e.target.closest?.('button,.btn,.card')?.id||e.target.id,...point});
      },{capture:true,passive:true,signal:input.controller.signal});
    }
    const running=__game.clock.running;__game.clock.stop();return running;
  });
  try {
    const visibleScreen=()=>page.evaluate(()=>document.querySelector('.screen:not(.hidden)')?.id);
    if(await visibleScreen()==='loading'){
      await page.waitForFunction(()=>document.getElementById('enterBtn').classList.contains('on'),undefined,{timeout:120000});
      await tap('enterBtn');
    }
    if(await visibleScreen()==='lobby')await tap('toMode');
    check('city-mode-selection',await visibleScreen()==='mode',{screen:await visibleScreen()});
    await tap('cityMode');
    const entry=await state();
    check('city-direct-entry',entry.mode==='city'&&entry.running&&entry.waveCount===0&&entry.secondsToImpact>=10&&entry.secondsToImpact<=20&&!entry.ui.developmentOpen,entry);
    checkHud('city-entry-readouts',entry);
    await tap('cityPrev');const prev=await state();await tap('cityNext');const restored=await state();
    check('coast-section-touch',prev.selectedSector===(entry.selectedSector+entry.sectorCount-1)%entry.sectorCount&&restored.selectedSector===entry.selectedSector&&prev.ui.section!==entry.ui.section,{start:entry.ui.section,previous:prev.ui.section,restored:restored.ui.section});

    await tap('cityWorkTab');const opened=await state();
    check('development-and-expansion-gate',opened.ui.developmentOpen&&opened.ui.expandDisabled&&!opened.canExpand&&opened.fullWalls<opened.sectorCount,opened);
    await tap('cityHouse');const building=await state();
    check('house-start-touch',building.construction?.kind==='house'&&building.civic===entry.civic-entry.houseCost&&building.housing===entry.housing&&building.ui.work.includes('住宅')&&building.ui.houseDisabled,building);
    await tap('cityPause');const paused=await state(), frozen=await step(building.houseSeconds+1);
    check('pause-freezes-construction',paused.paused&&paused.ui.paused&&paused.ui.forecast.includes('暂停')&&frozen.time===paused.time&&equal(frozen.construction,paused.construction)&&frozen.waveCount===paused.waveCount,frozen);
    await tap('cityPause');const resumed=await state();
    check('city-resume-touch',!resumed.paused&&!resumed.ui.paused,resumed.ui.forecast);
    const home=await step(resumed.construction.remaining);
    check('completed-house-population',home.construction===null&&home.housing===entry.housing+1&&home.population>entry.population&&home.ui.work==='',home);
    check('insufficient-civic-blocks-next-house',home.civic<home.houseCost&&!home.canBuild&&home.ui.houseDisabled,{civic:home.civic,cost:home.houseCost,disabled:home.ui.houseDisabled});
    checkHud('house-readouts',home);

    let impact=home;
    // Some unreinforced walls still hold smaller waves. Observe up to twelve
    // natural landfalls without forcing a particular random wave outcome.
    for(let i=0;i<12&&!impact.rescuing;i++)impact=await step(impact.secondsToImpact+.0001);
    check('natural-overtopping-starts-rescue',impact.rescuing&&impact.lastWave.atRisk>0&&impact.ui.outcome.includes('救援'),impact);
    const crewPositions=()=>page.evaluate(sector=>__game.city.traffic.responders.map(batch=>{
      const position=16*sector+12;
      return [...batch.instanceMatrix.array.slice(position,position+3)];
    }),impact.lastWave.sector);
    const startPositions=await crewPositions();
    const responding=await step((impact.lastWave.end-impact.time)/2),midPositions=await crewPositions();
    check('three-responder-teams-deploy',responding.rescuing&&midPositions.length===3&&midPositions.every((p,i)=>Math.hypot(...p.map((v,j)=>v-startPositions[i][j]))>.1),{startPositions,midPositions});
    const rescued=await step(impact.lastWave.end-responding.time+.0001), result=rescued.lastWave;
    check('automatic-rescue-accounting',!rescued.rescuing&&result.number===impact.lastWave.number&&result.saved>0&&result.saved+result.lost===result.atRisk&&rescued.population===impact.population-result.lost&&rescued.ui.outcome.includes('救回'+result.saved+'人'),{before:impact.population,after:rescued.population,wave:result,outcome:rescued.ui.outcome});
    checkHud('rescue-readouts',rescued);
    await nextDelivery('air');await nextDelivery('sea');await nextDelivery('plane');

    await tap('cityWorkTab');let wall=await state();
    for(let i=0;i<wall.sectorCount;i++){
      while(wall.level<wall.maxLevel){
        if(wall.engineering<wall.reinforceCost)wall=await nextDelivery('sea');
        const before=wall;await tap('cityReinforce');wall=await state();
        check('reinforce-section-'+(wall.selectedSector+1)+'-level-'+wall.level,wall.level===before.level+1&&wall.wallHeight>before.wallHeight&&wall.engineering===before.engineering-before.reinforceCost,{level:wall.level,engineering:wall.engineering,readout:wall.ui.section});
      }
      await tap('cityNext');wall=await state();
    }
    check('full-coast-expansion-gate',wall.fullWalls===wall.sectorCount,wall.ui.gate);
    while(wall.engineering<wall.expandEngineering)wall=await nextDelivery('sea');
    while(wall.civic<wall.expandCivic)wall=await nextDelivery('air');
    const original=await sampleWorksite();
    await tap('cityWorkTab');await tap('cityExpand');const project=await state();
    check('expansion-start-touch',project.construction?.kind==='expand'&&project.construction.progress===0&&project.engineering===wall.engineering-wall.expandEngineering&&project.civic===wall.civic-wall.expandCivic&&project.ui.work.includes('人工岛'),project);
    const view=await framedWorksite();
    check('expansion-touch-frames-visible-worksite',project.selectedSector===view.sector&&
      project.camera[2]<wall.camera[2]&&view.visible&&[view.truck,view.trestle].every(target=>target.boxArea>0&&target.sample),
      {beforeMagnification:wall.camera[2],magnification:project.camera[2],selectedSector:project.selectedSector,...view});
    await onExpansionStart?.();
    let progressState=project, previous=original;
    const parcelArea=original.defended*project.expansionPercent/100;
    for(const fraction of [.25,.5,.75]){
      progressState=await step(project.time+project.expandSeconds*fraction-progressState.time);
      const site=await sampleWorksite();
      const measured=(site.developed-original.defended)/parcelArea;
      check('reclamation-progress-'+fraction,Math.abs(progressState.construction.progress-fraction)<1e-6&&
        Math.abs(measured-fraction)<1e-6&&site.defended===original.defended&&site.visible&&
        site.surfaces.every((v,i)=>v>previous.surfaces[i]&&v<1)&&
        progressState.expansions===wall.expansions&&progressState.maxHousing===wall.maxHousing&&
        progressState.fullWalls===wall.fullWalls&&!progressState.canBuild&&!progressState.canExpand&&
        progressState.ui.houseDisabled&&progressState.ui.expandDisabled,
        {site,measured,project:progressState.construction,homes:progressState.maxHousing,walls:progressState.fullWalls});
      if(fraction===.5){
        check('reclamation-truck-dumps-fill',site.sand&&Math.abs(site.tip)>Math.abs(previous.tip)&&
          !equal(site.truck,previous.truck),{earlier:previous,unloading:site});
        await tap('cityPause');
        const frozen=await step(project.expandSeconds), pausedSite=await sampleWorksite();
        check('pause-freezes-reclamation',frozen.paused&&frozen.time===progressState.time&&
          equal(frozen.construction,progressState.construction)&&equal(pausedSite,site),{site,pausedSite,time:frozen.time});
        await tap('cityPause');
      }
      previous=site;
    }
    const expanded=await step(progressState.construction.remaining), completed=await sampleWorksite();
    check('expanded-land-and-new-wall',expanded.expansions===wall.expansions+1&&expanded.fullWalls===expanded.sectorCount-1&&expanded.maxHousing>wall.maxHousing&&expanded.construction===null&&expanded.ui.expandDisabled&&
      Math.abs((completed.defended-original.defended)/parcelArea-1)<1e-6&&
      Math.abs(completed.defended-completed.developed)<1e-6&&!completed.visible,{expanded,original,completed});
    checkHud('expanded-city-readouts',expanded);
    const [wheelAt]=await cameraPoints();
    let zoomedOut=expanded;
    while(zoomedOut.camera[2]<1){
      await page.cdp('Input.dispatchMouseEvent',{type:'mouseWheel',...wheelAt,deltaX:0,deltaY:240});
      await page.waitForFunction(previous=>__game.city.magnification>previous,zoomedOut.camera[2],{timeout:6000});
      zoomedOut=await state();
    }
    const overview=await page.evaluate(()=>{
      const c=__game.city;
      return {distance:c.focus.distanceTo(c.overviewFocus),focus:c.focus.toArray(),overviewFocus:c.overviewFocus.toArray()};
    });
    check('wheel-returns-from-worksite-to-overview',zoomedOut.camera[2]>expanded.camera[2]&&overview.distance<1e-5,
      {from:expanded.camera[2],to:zoomedOut.camera[2],wheelAt,...overview});
    const focus=await testCityFocusTouch(page);
    checks.push(...focus.checks);

    const [a,b]=await cameraPoints(), start=await state();
    await dispatch('touchStart',[a]);await dispatch('touchMove',[{x:a.x+20,y:a.y+8}]);await dispatch('touchEnd');
    const dragged=await state();check('orbit-touch',dragged.camera[0]!==start.camera[0]&&dragged.contacts===0,{start:start.camera,after:dragged.camera});
    await dispatch('touchStart',[a,b]);await dispatch('touchMove',[{x:a.x+20,y:a.y},{x:b.x-20,y:b.y}]);
    const pinched=await state();
    check('pinch-touch',pinched.camera[2]>dragged.camera[2]&&pinched.contacts===2,{contacts:pinched.contacts,start:dragged.camera,after:pinched.camera});
    await applySurface(page,variant('synthetic-island-left'));
    const rotated=await state();
    check('rotate-releases-gesture',rotated.contacts===0&&equal(rotated.camera,pinched.camera),{contacts:rotated.contacts,camera:rotated.camera});
    await dispatch('touchCancel');
    await applySurface(page,variant('synthetic-android-hole'));
    const forbidden=await page.evaluate(()=>{
      const v=__viewport,h=v.surface.occlusions[0];
      return [{x:2,y:Math.floor(innerHeight/2)},{x:(h.left+h.right)/2,y:(h.top+h.bottom)/2}];
    });
    for(const p of forbidden){
      const before=await state();
      await dispatch('touchStart',[p]);await dispatch('touchMove',[{x:p.x+3,y:p.y+3}]);const during=await state();await dispatch('touchEnd');
      const after=await state();
      check('forbidden-city-touch',!during.contacts&&equal(before.camera,after.camera)&&before.selectedSector===after.selectedSector&&before.engineering===after.engineering&&before.civic===after.civic&&before.paused===after.paused&&after.running,{point:p,start:before.camera,after:after.camera,contacts:during.contacts});
    }
    await tap('cityExit');check('exit-to-modes',await visibleScreen()==='mode'&&await page.evaluate(()=>!__game.running&&document.getElementById('cityHud').hidden),{screen:await visibleScreen()});
    await tap('cityMode');const again=await state();
    check('new-city-reset',again.running&&again.time===0&&!again.ui.developmentOpen&&['housing','population','expansions','engineering','civic','fullWalls','waveCount'].every(k=>again[k]===entry[k]),again);
    await tap('cityExit');
  } catch(error) {
    if(checks.at(-1)?.pass!==false){
      const evidence=await page.evaluate(()=>({
        screen:document.querySelector('.screen:not(.hidden)')?.id,
        visible:!document.hidden,focused:document.hasFocus(),
        viewport:{width:innerWidth,height:innerHeight},
        input:__cityAuditInput.events.slice(-16),
        contacts:[...__cityAuditInput.active.values()],
      }));
      checks.push({name:'city-operations-touch',pass:false,error:String(error),stack:error.stack,evidence});
    }
  } finally {
    if((await active()).length)await dispatch('touchCancel');
    await page.evaluate(wasRunning=>{
      __cityAuditInput.controller.abort();delete window.__cityAuditInput;
      if(wasRunning)__game.clock.start();
    },wasRunning);
  }
  return {checks,passed:checks.length>0&&checks.every(c=>c.pass)};
}
