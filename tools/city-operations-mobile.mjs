/** The same measured game supplies layout, real touches and screenshots. */
import {createHash} from 'node:crypto';
import {appendFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {applySurface,captureCase,measureCandidate,mobileVariants,prepareCandidate,setCandidateState} from './mobile-ui-audit.mjs';
import {cityStates,cityShotStates,pickCityState} from './city-operations-states.mjs';
import {testCityOperations} from './city-operations-touch.mjs';
import {captureCityDetails,detailShotNames} from './city-operations-details.mjs';

const testDirectory=fileURLToPath(new URL('./',import.meta.url));
const testFiles=['mobile-ui-audit.mjs','city-operations-states.mjs','city-operations-touch.mjs','city-focus-touch.mjs','city-operations-details.mjs','city-operations-mobile.mjs'];
const digest=data=>createHash('sha256').update(data).digest('hex');
const pretty=value=>JSON.stringify(value,null,2)+'\n';

async function identifyCandidate(root,url){
  const src=(await readdir(path.join(root,'src'))).filter(s=>s.endsWith('.js')).map(s=>'src/'+s);
  const files=['index.html','assets/loading-bg.png','assets/lobby-bg.png',...src.sort()];
  const runtime={};
  for(const name of files){
    const expected=digest(await readFile(path.join(root,name)));
    const resource=new URL(name,url);
    const response=await fetch(resource,{cache:'no-store'});
    if(!response.ok || digest(new Uint8Array(await response.arrayBuffer()))!==expected)
      throw Error('Served game does not match the frozen checkout for '+name+' at '+resource.href);
    runtime[name]=expected;
  }
  runtime['package-lock.json']=digest(await readFile(path.join(root,'package-lock.json')));
  const harness=Object.fromEntries(await Promise.all(testFiles.map(async f=>[f,digest(await readFile(path.join(testDirectory,f)))])));
  return {root,url,runtime,harness};
}

function sharedCases(vessels){
  const entries=vessels.map(ship=>({ship,state:'helm'}));
  const shared={
    carrier:['loading','loading-ready','lobby','mode','open-sea','mode-random','waves','cameras','walk','help','pause','result','random-helm','grounding-stats'],
    tanker:['stats','anchor-lowering','anchor-set'],
    destroyer:['night-waves','mode-combat','combat-method','combat-lobby','combat-map','combat-help','combat-pause','combat-victory','combat-defeat','combat-draw'],
    yamato:['guns-port-weapons','combat-overheated-weapons'],
    typhoon:['submarine-scope-cameras'],
  };
  for(const [ship,states] of Object.entries(shared)){
    if(!vessels.includes(ship))throw Error('Shared HUD representative disappeared from the running fleet: '+ship);
    for(const state of states)entries.push({ship,state});
  }
  return entries;
}

function shotsFor(variant,i){
  const shots=[];
  if(variant.screenOrientation.type==='portraitPrimary'&&!variant.insets){
    const states=[cityShotStates.overview,cityShotStates.housing,cityShotStates.operations,cityShotStates.scarcity,cityShotStates.expansion,cityShotStates.paused];
    shots.push({ship:'city',state:states[Math.floor(i/3)%states.length]});
  }
  const exceptional={
    '320x568-portrait':[cityShotStates.housing,cityShotStates.operations,cityShotStates.transport,cityShotStates.allCargo],
    '568x320-landscape-left':[cityShotStates.housing],
    '852x393-landscape-right':[cityShotStates.overview],
    'synthetic-island-left':[cityShotStates.operations,cityShotStates.housing,cityShotStates.transport],
    'synthetic-island-right':[cityShotStates.expansion,cityShotStates.paused],
    'synthetic-android-hole':[cityShotStates.housing,cityShotStates.overview],
    '673x841-portrait':[cityShotStates.expansion,cityShotStates.earthworks],
  };
  for(const state of exceptional[variant.name]??[])if(!shots.some(s=>s.state===state))shots.push({ship:'city',state});
  if(variant.name==='320x568-portrait')shots.push({ship:'carrier',state:'mode'});
  if(variant.name==='synthetic-android-hole')shots.push({ship:'destroyer',state:'combat-map'});
  return shots;
}

async function inspectScenePixels(page,png){
  const base64=(await readFile(png)).toString('base64');
  return page.evaluate(async data=>{
    const shot=new Image();shot.src='data:image/png;base64,'+data;await shot.decode();
    const ctx=new OffscreenCanvas(shot.width,shot.height).getContext('2d');
    ctx.drawImage(shot,0,0);
    const rgba=ctx.getImageData(0,0,shot.width,shot.height).data;
    const mask=[...document.querySelectorAll('#cityHud .city-panel,#cityHud button')].map(el=>el.getBoundingClientRect());
    const safe=__viewport.rect,colors=new Set();
    let samples=0;
    for(let y=safe.top+12;y<safe.bottom-12;y+=12)for(let x=safe.left+12;x<safe.right-12;x+=12){
      if(mask.some(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom))continue;
      const pixel=4*(Math.floor(y*shot.height/innerHeight)*shot.width+Math.floor(x*shot.width/innerWidth));
      colors.add((rgba[pixel]<<16)|(rgba[pixel+1]<<8)|rgba[pixel+2]);samples++;
    }
    return {samples,colors:colors.size,contextLost:__game.renderer.getContext().isContextLost()};
  },base64);
}

export async function auditCityMobile(task,{pageLabel='p1',candidateRoot,url,output}){
  if(!path.isAbsolute(candidateRoot)||!path.isAbsolute(output))throw Error('Supply absolute frozen candidate and evidence directories');
  const before=await identifyCandidate(candidateRoot,url);
  await mkdir(output,{recursive:true});
  await writeFile(path.join(output,'candidate.json'),pretty(before));
  const page=task.page(pageLabel);
  const provenance=await prepareCandidate(page,url);
  const fleet=await page.evaluate(()=>{
    const ships=[...document.querySelectorAll('#shipCards [data-ship]')].map(el=>el.dataset.ship);
    return {ships,registered:Object.keys(__game.vessels)};
  });
  if(!fleet.ships.length||JSON.stringify([...fleet.ships].sort())!==JSON.stringify([...fleet.registered].sort()))throw Error('The hangar and running fleet disagree');
  const shots=[],failures=[],sceneFrames={};
  const openingEntry={ship:'city',state:'clicked-worksite'};
  const openingViewport=mobileVariants.findIndex(v=>v.name==='393x852-portrait');
  const touch=await testCityOperations(page,mobileVariants,applySurface,async()=>{
    // Preserve the player's first view after the real expansion tap. captureCase
    // holds the rendered frame; the remaining touch flow resumes its session.
    const active=await page.evaluate(()=>__game.running);
    try { await capture(openingViewport,openingEntry); }
    finally { await page.evaluate(running=>{__game.running=running;},active); }
  });
  await writeFile(path.join(output,'touch.json'),pretty(touch));
  // Freeze simulation time while preserving the renderer's normal foreground
  // loop. A pending resize may replace the drawing buffer before composition.
  await page.evaluate(()=>{__game.running=false;});
  const shared=sharedCases(fleet.ships);
  const cases=[...shared,...cityStates.map(state=>({ship:'city',state}))];
  const requested=mobileVariants.map(shotsFor);
  const jsonl=path.join(output,'geometry.jsonl');await writeFile(jsonl,'');
  let count=0;
  function record(variant,c){
    count++;
    for(const failure of c.failures)failures.push({viewport:variant.name,ship:c.ship,state:c.state,...failure});
    return JSON.stringify({viewportName:variant.name,...c})+'\n';
  }
  async function capture(i,entry){
    const name=mobileVariants[i].name+'-'+entry.ship+'-'+entry.state;
    await page.waitForFunction(()=>{
      const r=__game.renderer,c=r.domElement,k=r.getPixelRatio();
      return c.width===Math.floor(innerWidth*k)&&c.height===Math.floor(innerHeight*k);
    });
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await captureCase(page,output+'/',name,shots);
    if(entry.ship==='city')sceneFrames[name]=await inspectScenePixels(page,path.join(output,name+'.png'));
  }
  async function progress(phase,finished,total){
    await writeFile(path.join(output,'progress.json'),pretty({phase,finished,total,geometryCases:count,failures:failures.length,captured:shots.length}));
  }
  for(const [i,v] of mobileVariants.entries()){
    await applySurface(page,v);
    const group=await page.evaluate(({entries,chooser,measure})=>{
      const pick=(0,eval)('('+chooser+')'),read=(0,eval)('('+measure+')');
      return entries.map(entry=>{pick(entry);return {...entry,...read()};});
    },{entries:shared,chooser:setCandidateState.toString(),measure:measureCandidate.toString()});
    await appendFile(jsonl,group.map(c=>record(v,c)).join(''));
    for(const entry of requested[i].filter(entry=>entry.ship!=='city')){
      await page.evaluate(setCandidateState,entry);await capture(i,entry);
    }
    await progress('shared-layout',i+1,mobileVariants.length);
  }
  // Construct expensive real city histories once. Holding the same outcome
  // across device shapes makes changes in wrapping and clipping comparable.
  for(const [s,state] of cityStates.entries()){
    await page.evaluate(pickCityState,state);
    await page.evaluate(()=>{__game.running=false;});
    const entry={ship:'city',state};
    for(const [i,v] of mobileVariants.entries()){
      await applySurface(page,v);
      const c={...entry,...await page.evaluate(measureCandidate)};
      await appendFile(jsonl,record(v,c));
      if(requested[i].some(r=>r.ship==='city'&&r.state===state))await capture(i,entry);
    }
    await progress('city-layout',s+1,cityStates.length);
  }
  const expectedShots=requested.flatMap((entries,i)=>entries.flatMap(e=>{
    const key=mobileVariants[i].name+'-'+e.ship+'-'+e.state;
    return [key+'.png',key+'-debug.png'];
  }));
  const openingName=mobileVariants[openingViewport].name+'-'+openingEntry.ship+'-'+openingEntry.state;
  expectedShots.push(openingName+'.png',openingName+'-debug.png');
  const detailIndex=mobileVariants.findIndex(v=>v.name==='852x393-landscape-right');
  await applySurface(page,mobileVariants[detailIndex]);
  const clockRunning=await page.evaluate(()=>{const c=__game.clock,active=c.running;c.stop();return active;});
  let details;
  const detailEntry=name=>({ship:'city',state:'detail-'+name});
  try {
    details=await captureCityDetails(page,{
      output,
      capture:name=>capture(detailIndex,detailEntry(name)),
    });
  } finally {
    if(clockRunning)await page.evaluate(()=>__game.clock.start());
  }
  await writeFile(path.join(output,'details.json'),pretty(details));
  for(const name of detailShotNames){
    const key=mobileVariants[detailIndex].name+'-city-'+detailEntry(name).state;
    expectedShots.push(key+'.png',key+'-debug.png');
  }
  const exceptions=(await page.events()).filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Log.entryAdded'&&e.params?.entry?.level==='error');
  const errors=await page.evaluate(()=>__layoutErrors);
  const after=await identifyCandidate(candidateRoot,url);
  const unchanged=JSON.stringify(before)===JSON.stringify(after);
  const screenshotHashes=Object.fromEntries(await Promise.all(shots.map(async name=>[name,digest(await readFile(path.join(output,name)))])));
  const blankFrames=Object.entries(sceneFrames).filter(([,frame])=>frame.colors<2||frame.contextLost).map(([name])=>name);
  const errorsTotal=failures.length+exceptions.length+errors.length+blankFrames.length;
  const automated=unchanged&&touch.passed&&touch.checks.length>0&&!errorsTotal&&expectedShots.length===shots.length&&expectedShots.every(n=>Object.hasOwn(screenshotHashes,n));
  const report={
    phase:'awaiting-visual-review',status:automated?'incomplete':'failed',automated,unchanged,generatedAt:new Date().toISOString(),
    provenance,before,after,coverage:{vessels:fleet.ships,viewports:mobileVariants.length,geometryCases:count,casesPerViewport:cases.length,cityStates,sharedCases:cases.filter(c=>c.ship!=='city'),touchChecks:touch.checks.length},
    failures,exceptions,errors,sceneFrames,blankFrames,touchFailures:touch.checks.filter(c=>!c.pass),shots:screenshotHashes,
    limitations:['Chromium mobile emulation and three labelled synthetic obstructions. Physical iOS and Android runtime/system insets are unverified.'],
  };
  await writeFile(path.join(output,'audit.json'),pretty(report));
  return report;
}

export async function finishCityMobile(output,{reviewedShots,notes,issues}){
  const report=JSON.parse(await readFile(path.join(output,'audit.json'),'utf8'));
  if(!Array.isArray(reviewedShots)||!notes||!Array.isArray(issues))throw Error('Provide actually inspected shots, visual observations and discovered issues');
  const names=Object.keys(report.shots),missing=[];
  for(const name of names){
    if(!reviewedShots.includes(name)||digest(await readFile(path.join(output,name)))!==report.shots[name])missing.push(name);
  }
  report.visual={reviewedShots,notes,issues,missing,reviewedAt:new Date().toISOString()};
  report.unchanged=report.unchanged&&JSON.stringify(await identifyCandidate(report.before.root,report.before.url))===JSON.stringify(report.before);
  report.status=!report.automated||issues.length?'failed':report.unchanged&&names.length&&!missing.length?'passed':'incomplete';
  report.phase='reviewed';
  await writeFile(path.join(output,'audit.json'),pretty(report));
  await writeFile(path.join(output,'README.md'),[
    '# 孤城运营移动审核','',
    'Chromium 移动模拟审核状态为 '+({passed:'通过',incomplete:'未完成',failed:'失败'})[report.status]+'。','',
    '本轮在 '+report.coverage.viewports+' 个视口测量 '+report.coverage.geometryCases+' 组真实布局，覆盖 '+report.coverage.vessels.length+' 个机库条目的共享舰船界面与 '+report.coverage.cityStates.length+' 个城防运营状态。共执行 '+report.coverage.touchChecks+' 项输入检查，逐图核对 '+(names.length-missing.length)+' 张正式画面与热区图。','',
    notes,'',...issues,'','真机和官方模拟器的操作系统遮挡读取未验证。源码散列、触控证据、浏览器错误与布局行框分别见 candidate.json、touch.json、audit.json 和 geometry.jsonl。','',
  ].join('\n'));
  return report;
}
