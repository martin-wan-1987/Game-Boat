import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
export async function verifySeaRework(page,output){
 await mkdir(output,{recursive:true});const report={at:new Date().toISOString(),checks:[],shots:[]};
 const note=(name,data)=>{report.checks.push({name,...data});console.log(name,JSON.stringify(data));};
 const shot=async name=>{await page.evaluate(()=>__game.render());await page.screenshot({path:output+'/'+name+'.png'});report.shots.push(name+'.png');};
 await page.goto('http://127.0.0.1:8765/index.html');
 await page.waitForSelector('#enterBtn.on',{state:'visible', timeout:180000});
 for(const selector of ['#enterBtn','#toMode','#openSeaMode','[data-mode="free"]','#startGame'])await page.click(selector);
 await page.waitForFunction(()=>__game.running&&__game.mode==='free',undefined,{timeout:10000});
 note('entry through hangar and open-sea menu',await page.evaluate(()=>({fleet:Object.keys(__game.vessels).length,mode:__game.mode,ship:__game.vessel.id})));
 await page.evaluate(()=>{const g=__game;g.loop=()=>{};g._govDone=true;g.applyPixelRatio(1);g.applyShadow(1024);g.applyOceanSeg(224);g.startGame('free');g.skySys.setStorm(g.storm,0);g.__qaSea=g.field.sea;});
 const state=()=>page.evaluate(()=>{const g=__game;return {time:g.time,storm:g.storm,packets:g.field.packets.length,requests:g.tsunami.events.length,pending:g.tsunami.pending.length,waveState:g.tsunami.state,programs:g.renderer.info.programs.length,trees:g.islands.treeCount,damage:g.damage.state,grounded:!!g.damage.grounding};});
 const advance=async seconds=>{let left=seconds;while(left>1e-7){const dt=Math.min(left,3);await page.evaluate(dt=>__game.advance(dt),dt);left-=dt;}};
 await shot('sea-before');const before=await state();
 await page.evaluate(()=>{document.querySelector('[data-tier="broad"]').click();});
 assert.equal((await state()).packets,0);await advance(22);const mid=await state();assert.ok(mid.storm>before.storm,JSON.stringify({before,mid}));assert.equal(mid.packets,0);await shot('weather-22s');
 await advance(22.9);assert.equal((await state()).packets,0);await advance(.2);
 const first=await state();assert.ok(first.packets>0);await page.evaluate(()=>{__game.__qaFirst=[...__game.field.packets];__game.__qaSignature=__game.__qaFirst.map(p=>JSON.stringify(p));for(const id of ['broad','random','rogue'])document.querySelector('[data-tier="'+id+'"]').click();});
 const kept=await page.evaluate(()=>__game.__qaFirst.every((p,i)=>__game.field.packets.includes(p)&&JSON.stringify(p)===__game.__qaSignature[i]));assert.ok(kept);
 await advance(7);const stacked=await state();assert.ok(stacked.packets>32);assert.equal(stacked.requests,4);assert.equal(stacked.programs,before.programs);await shot('overlapping-waves');
 note('weather before first front / old packets retained / no shader compilation',{before,mid,first,stacked,kept});
 const frames=[];
 for(let i=0;i<131;i++){
  const mode=['orbit','chase','bridge','deck','cinema','walk'][i%6];
  const row=await page.evaluate(({mode})=>{
   const g=__game;g.setCamera(mode);g.advance(.18);g.render();
   const gl=g.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,pixels=new Uint8Array(16*16*4);let sum=0,samples=0;
   for(const fx of [.2,.5,.8])for(const fy of [.2,.5,.8]){gl.readPixels(Math.floor(w*fx),Math.floor(h*fy),16,16,gl.RGBA,gl.UNSIGNED_BYTE,pixels);for(let j=0;j<pixels.length;j+=4){sum+=pixels[j]+pixels[j+1]+pixels[j+2];samples+=3;}}
   return {mode,activeMode:g.rig.mode,time:g.time,clearance:g.camera.position.y-g.field.heightAt(g.camera.position.x,g.camera.position.z),brightness:sum/samples,finite:[...g.camera.position.toArray(),...g.phys.position.toArray(),g.phys.quaternion.w].every(Number.isFinite),packets:g.field.packets.length};
  },{mode});frames.push(row);
  if(i>=125)await shot('wave-camera-'+mode);
 }
 await writeFile(output+'/camera-frames.json',JSON.stringify(frames,null,2));
 assert.ok(frames.every(r=>r.mode===r.activeMode&&r.finite&&r.clearance>=1.19&&r.brightness>3));
 note('131 actual rendered frames / six cameras',{frames:frames.length,black:frames.filter(r=>r.brightness<=3).length,underwater:frames.filter(r=>r.clearance<1.19).length,minClearance:Math.min(...frames.map(r=>r.clearance)),minBrightness:Math.min(...frames.map(r=>r.brightness))});report.frames=frames;
 // Controlled physical drop: same actual solver and water-FX path, flat sea
 // isolates re-entry from an unrelated passing ambient crest.
 await page.evaluate(()=>{const g=__game;g.startGame('free');g.field.sea=[];g.phys.position.y+=18;g.phys.velocity.y=-12;g.setCamera('orbit');});
 let splash;
 for(let i=0;i<180;i++){
  splash=await page.evaluate(()=>{const g=__game;g.advance(1/60);return {time:g.time,alive:g.waterFX.alive,last:g.waterFX.lastEntry,y:g.phys.position.y,vy:g.phys.velocity.y};});
  if(splash.alive>=1200)break;
 }
 assert.ok(splash.alive>=1200&&splash.last.volume>0&&splash.last.energy>0);
 const drop=await page.evaluate(()=>{const f=__game.waterFX;let i=f.sprayLife.findIndex(life=>life>0);for(let j=0;j<f.capacity;j++)if(f.sprayLife[j]>0&&f.sprayVelocity[j*3+1]>f.sprayVelocity[i*3+1])i=j;return {i,life:f.sprayLife[i],vy:f.sprayVelocity[i*3+1]};});
 await advance(1.2);
 const continued=await page.evaluate(i=>({life:__game.waterFX.sprayLife[i],vy:__game.waterFX.sprayVelocity[i*3+1],alive:__game.waterFX.alive}),drop.i);
 assert.ok(Math.abs(continued.life-(drop.life-1.2))<.0001&&Math.abs(continued.vy-(drop.vy-9.81*1.2))<.001,'Airborne entry spray must retain its slot and follow gravity');
 await shot('hull-reentry-splash');note('measured hull re-entry / dense ballistic spray / retained airborne drops',{...splash,drop,continued});
 const island=await page.evaluate(async()=>{
  const {ISLANDS,shoreRadius}=await import('/src/islands.js');const I=ISLANDS[0],g=__game;g.field.sea=g.__qaSea;g.startGame('free');
  g.phys.reset(I.x-shoreRadius(I,Math.PI)-g.vessel.length/2+4,I.z,0);g.phys.velocity.set(8,0,0);g.advance(1/60);
  return {time:g.time,grounded:!!g.damage.grounding,position:g.phys.position.toArray(),velocity:g.phys.velocity.toArray(),started:g.damage.grounding?.startedAt};
 });assert.ok(island.grounded);assert.equal(island.velocity[0],0);
 await advance(30);await shot('grounding-30s');
 const during=await page.evaluate(()=>({state:__game.damage.state,remaining:__game.damage.groundingRemaining(__game.time),position:__game.phys.position.toArray()}));assert.equal(during.state,'sinking');assert.ok(during.remaining>44&&during.remaining<=45.01);
 await advance(45.1);const lost=await page.evaluate(()=>({state:__game.damage.state,duration:__game.damage.lostAt-__game.damage.grounding.startedAt,position:__game.phys.position.toArray()}));assert.equal(lost.state,'lost');assert.equal(lost.duration,75);assert.equal(lost.position[0],island.position[0]);assert.equal(lost.position[2],island.position[2]);
 note('actual island contact / 75 s gradual sinking',{island,during,lost});
 await page.evaluate(()=>__game.resetScenario());assert.ok(await page.evaluate(()=>!__game.damage.grounding&&__game.lostAt===null&&__game.field.packets.length===0));
 // Show terrain from a real orbit at its approach; the forest is instanced
 // geometry rather than a texture or screenshot-only substitute.
 await page.evaluate(async()=>{const {ISLANDS,shoreRadius}=await import('/src/islands.js');const g=__game,I=ISLANDS[0];g.phys.reset(I.x-shoreRadius(I,Math.PI)-g.vessel.length/2-160,I.z,0);g.phys.localToWorld(new (await import('three')).Vector3(),g.shipMesh.position);g.shipMesh.quaternion.copy(g.phys.quaternion);g.rig.theta=-.7;g.rig.phi=1.12;g.rig.radius=720;g.rig._snap=true;g.rig.update(0,g.shipMesh,g.field,g.tsunami.dir,0,g.cameraView());g.hud.update(.16,g.hudState());g.render();});await shot('island-forest');
 report.events=(await page.events()).filter(e=>e.method==='Runtime.exceptionThrown'||e.params?.entry?.level==='error');assert.equal(report.events.length,0);report.status='passed';
 await writeFile(output+'/browser-regression.json',JSON.stringify(report,null,2));return report;
}
