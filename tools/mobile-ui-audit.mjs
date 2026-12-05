/** Current-candidate audit, run in the documented Ego Node runtime.
 * Layout is read from live DOM. The only synthetic geometry is a labelled
 * platform input injected into the same ViewportBoundary used by gameplay.
 */
import { writeFile, readFile, mkdir, readdir, appendFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {FLEET,COMBAT_FLEET} from '../src/fleet.js';
import {TSUNAMI_TIERS} from '../src/tsunami.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const sizes = [[320,568],[375,667],[414,736],[375,812],[414,896],[360,780],[390,844],[393,852],[430,932],[402,874],[440,956],[360,640],[360,800],[412,915],[344,882],[673,841]];
const defaultOutput = root + 'qa/2026-11-29/fleet-city/mobile/';
const portrait={type:'portraitPrimary',angle:0};
const left={type:'landscapePrimary',angle:90};
const right={type:'landscapeSecondary',angle:270};
const ordinarySource='Chromium-emulated viewport using the production visualViewport and CSS env boundary';
export const mobileVariants = sizes.flatMap(([width,height]) => [
  {name:`${width}x${height}-portrait`,width,height,screenOrientation:portrait,source:ordinarySource},
  {name:`${height}x${width}-landscape-left`,width:height,height:width,screenOrientation:left,source:ordinarySource},
  {name:`${height}x${width}-landscape-right`,width:height,height:width,screenOrientation:right,source:ordinarySource},
]).concat([
  {name:'synthetic-island-left',width:852,height:393,screenOrientation:left,insets:{top:10,right:18,bottom:21,left:59},holes:[],source:'Synthetic asymmetric stress input, not a device measurement'},
  {name:'synthetic-island-right',width:852,height:393,screenOrientation:right,insets:{top:10,right:59,bottom:21,left:18},holes:[],source:'Synthetic asymmetric stress input, not a device measurement'},
  {name:'synthetic-android-hole',width:412,height:915,screenOrientation:portrait,insets:{top:32,right:10,bottom:26,left:8},holes:[{left:298,top:38,right:328,bottom:68}],source:'Synthetic internal occlusion and edge insets, not a device measurement'},
]);
async function sourceHashes() {
  const files=['index.html','package-lock.json','assets/loading-bg.png','assets/lobby-bg.png','tools/mobile-ui-audit.mjs',...(await readdir(root+'src')).filter(f=>f.endsWith('.js')).map(f=>'src/'+f)];
  return Object.fromEntries(await Promise.all(files.sort().map(async file => [file,createHash('sha256').update(await readFile(root+file)).digest('hex')])));
}
const sameHashes=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const gameHashes=hashes=>Object.fromEntries(Object.entries(hashes).filter(([file])=>file!=='tools/mobile-ui-audit.mjs'));
const auditLimitations=['No physical iOS/Android device or official simulator is available; actual system safe-area and lifecycle behavior remain unverified.','Synthetic safe areas and occlusions are injected into the real runtime platform boundary; they are not device measurements.','Screenshot generation is not visual inspection. Overall emulation status remains incomplete until each representative screenshot is opened and reviewed.'];
function applyMetrics(page,{width,height,screenOrientation}) {
  return page.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true,screenOrientation});
}
export async function applySurface(page, variant) {
  await applyMetrics(page,variant);
  await page.evaluate(v=>{
    if(v.insets)window.__viewport.setSource(()=>({left:0,top:0,width:innerWidth,height:innerHeight,insets:v.insets,occlusions:v.holes,source:v.source}));
    else window.__viewport.resetSource();
    if(screen.orientation.angle!==v.screenOrientation.angle||innerWidth!==v.width||innerHeight!==v.height)
      throw new Error('Browser did not apply viewport '+v.name+' ('+innerWidth+'×'+innerHeight+', '+screen.orientation.angle+'°)');
  },variant);
}
/** Test every displayed control and every reachable scrolled control at its
 * actual browser coordinates. A scroll changes the tested view, not the bounds.
 */
export function measureCandidate() {
  const boundary=window.__viewport,S={...boundary.rect},surface=boundary.surface;
  const V={left:0,top:0,right:innerWidth,bottom:innerHeight};
  const outer={left:surface.left+surface.insets.left,top:surface.top+surface.insets.top,right:surface.left+surface.width-surface.insets.right,bottom:surface.top+surface.height-surface.insets.bottom};
  const selector='button,.btn,.card:not(.locked),#lever';
  const name=e=>e?.id||e?.dataset.cam||e?.dataset.tier||e?.dataset.ship||e?.dataset.mode||(e?.dataset.panel?'panel:'+e.dataset.panel:null)||(e?.dataset.holdKey?'hold:'+e.dataset.holdKey:null)||(e?.dataset.inputAction?'action:'+e.dataset.inputAction:null)||e?.textContent?.trim().slice(0,50)||null;
  const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
  const intersects=(a,b)=>a.left<b.right-.1&&a.right>b.left+.1&&a.top<b.bottom-.1&&a.bottom>b.top+.1;
  const inside=(a,b)=>a.left>=b.left-.2&&a.right<=b.right+.2&&a.top>=b.top-.2&&a.bottom<=b.bottom+.2;
  const visible=e=>{for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0)return false;}const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
  const clipFor=e=>{
    let clip={...V};const scroll=[];
    for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement){
      const style=getComputedStyle(p),r=rect(p);
      // display:contents contributes children to the box tree but has no
      // principal box of its own: its overflow cannot define a clip/scroller.
      if(style.display==='contents')continue;
      if(/auto|scroll|hidden|clip/.test(style.overflowX)){clip.left=Math.max(clip.left,r.left+p.clientLeft);clip.right=Math.min(clip.right,r.left+p.clientLeft+p.clientWidth);}
      if(/auto|scroll|hidden|clip/.test(style.overflowY)){clip.top=Math.max(clip.top,r.top+p.clientTop);clip.bottom=Math.min(clip.bottom,r.top+p.clientTop+p.clientHeight);}
      if(/auto|scroll/.test(style.overflowY+style.overflowX))scroll.push(p);
    }
    return {clip,scroll};
  };
  const failures=[],controls=[],textBounds=[],gaps=[],testedViews=[];
  const record=(type,detail)=>failures.push({type,...detail});
  if(!inside(S,outer)||surface.occlusions.some(h=>intersects(S,h)))record('invalid-runtime-safe-rectangle',{safe:S,outer});
  const layoutRoot=document.querySelector('.screen:not(.hidden)')||[document.getElementById('cityHud'),document.getElementById('hud')].find(visible),layoutBounds=rect(layoutRoot);
  if(['left','right','top','bottom'].some(k=>Math.abs(S[k]-layoutBounds[k])>.2))record('layout-boundary-diverges',{safe:S,layoutBounds});
  const all=[...document.querySelectorAll(selector)].filter(visible);
  const activeAt=(x,y)=>document.elementFromPoint(x,y)?.closest(selector);
  const checkView=label=>{
    const shown=all.map(el=>({el,id:name(el),bounds:rect(el)})).filter(a=>visible(a.el)&&inside(a.bounds,clipFor(a.el).clip));
    testedViews.push({label,ids:shown.map(a=>a.id)});
    for(let i=0;i<shown.length;i++)for(let j=i+1;j<shown.length;j++){
      const a=shown[i],b=shown[j];if(a.el.contains(b.el)||b.el.contains(a.el))continue;
      const dx=Math.max(a.bounds.left-b.bounds.right,b.bounds.left-a.bounds.right,0),dy=Math.max(a.bounds.top-b.bounds.bottom,b.bounds.top-a.bounds.bottom,0),gap=Math.hypot(dx,dy);
      if(intersects(a.bounds,b.bounds))record('overlapping-actions',{ids:[a.id,b.id],view:label});
      else if(gap<7.9)record('action-gap-under-8',{ids:[a.id,b.id],gap,view:label});
      if(gap>=8&&gap<65){
        const mid=(al,ar,bl,br)=>Math.max(al,bl)<=Math.min(ar,br)?(Math.max(al,bl)+Math.min(ar,br))/2:(Math.min(ar,br)+Math.max(al,bl))/2;
        const px=mid(a.bounds.left,a.bounds.right,b.bounds.left,b.bounds.right),py=mid(a.bounds.top,a.bounds.bottom,b.bounds.top,b.bounds.bottom);
        const hit=activeAt(px,py);gaps.push({x:px,y:py,hit:name(hit),ids:[a.id,b.id],view:label});
        if(hit&&(hit===a.el||hit===b.el))record('gap-triggers-adjacent-action',{ids:[a.id,b.id],hit:name(hit),view:label});
      }
    }
  };
  checkView('initial');
  for(const el of all){
    const first=rect(el),originalClip=clipFor(el),saved=originalClip.scroll.map(p=>[p,p.scrollTop,p.scrollLeft]);
    const scrolled=!inside(first,originalClip.clip)&&saved.length>0;
    if(scrolled)el.scrollIntoView({block:'center',inline:'nearest'});
    const r=rect(el),clip=clipFor(el).clip,id=name(el),shortSide=Math.min(r.width,r.height);
    const points=[[.5,.5],[.03,.5],[.97,.5],[.5,.03],[.5,.97]].map(([x,y])=>({x:r.left+r.width*x,y:r.top+r.height*y}));
    const hits=points.map(p=>({point:p,id:name(activeAt(p.x,p.y)),same:activeAt(p.x,p.y)===el}));
    controls.push({id,tag:el.tagName,disabled:!!el.disabled,bounds:r,scrolled,hits});
    if(!Number.isFinite(r.left+r.top+r.width+r.height)||shortSide<=0)record('invalid-control-bounds',{id,bounds:r});
    if(shortSide<47.9)record('touch-target-under-48',{id,shortSide});
    if(!inside(r,S))record('outside-safe-area',{id,bounds:r});
    if(!inside(r,clip))record('unreachable-clipped-control',{id,bounds:r,clip});
    if(surface.occlusions.some(h=>intersects(r,h)))record('system-occlusion',{id});
    if(hits.some(h=>!h.same))record('ambiguous-hit',{id,hits});
    if(scrolled)checkView('reach:'+id);
    for(const [p,y,x] of saved){p.scrollTop=y;p.scrollLeft=x;}
  }
  // Real text line boxes, including dynamic labels, numbers and all existing
  // screen copy. Text in scrolling dialogs must be reachable as well.
  const textSelector='#cityHud p,#cityHud h1,#cityHud h2,#cityHud h3,#cityHud dt,#cityHud dd,#cityHud strong,#cityHud output,#cityHud button span,#cityHud button small,#inst .row .k,#inst .row .v,#shipStatusLabel,#alert .a1,#alert .a2,#dmg .hlbl,#dmgState,#help .kk span,#help .note,#help h3,#anchorStatus,#thrPct,#thrOrder,.touch-note,.screen:not(.hidden) .title,.screen:not(.hidden) .sub,.screen:not(.hidden) h1,.screen:not(.hidden) h2,.screen:not(.hidden) h3,.screen:not(.hidden) p,.screen:not(.hidden) .stat,.screen:not(.hidden) .tag,.screen:not(.hidden) .tip,.screen:not(.hidden) .barmeta span,.screen:not(.hidden) .rgrid .k,.screen:not(.hidden) .rgrid .v,.screen:not(.hidden) .rbig,#pause.on h2,#combatStatus .hp-row,#combatMapPanel .combat-readout,#weaponsPanel .combat-readout,button,.btn';
  const initialText=[];
  for(const el of document.querySelectorAll(textSelector)){
    if(!visible(el)||!el.textContent.trim())continue;
    const original=clipFor(el),saved=original.scroll.map(p=>[p,p.scrollTop,p.scrollLeft]);
    const initialVisible=inside(rect(el),original.clip);
    if(!initialVisible&&saved.length)el.scrollIntoView({block:'center',inline:'nearest'});
    const range=document.createRange();range.selectNodeContents(el);
    const lines=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0).map(r=>({left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}));
    const clip=clipFor(el).clip,text=el.textContent.trim().slice(0,120),fontSize=parseFloat(getComputedStyle(el).fontSize);
    textBounds.push({id:name(el),text,lines,fontSize});
    if(initialVisible)initialText.push({el,text,lines});
    if(lines.some(r=>!inside(r,S)||!inside(r,clip)||surface.occlusions.some(h=>intersects(r,h))))record('critical-text-clipped',{text,lines,clip});
    for(const [p,y,x] of saved){p.scrollTop=y;p.scrollLeft=x;}
  }
  for(let i=0;i<initialText.length;i++)for(let j=i+1;j<initialText.length;j++){
    const a=initialText[i],b=initialText[j];
    if(a.el.contains(b.el)||b.el.contains(a.el))continue;
    if(a.lines.some(x=>b.lines.some(y=>intersects(x,y))))record('critical-text-overlap',{texts:[a.text,b.text]});
  }
  const forbidden=[{x:Math.max(0,S.left-2),y:(S.top+S.bottom)/2},{x:Math.min(innerWidth-1,S.right+2),y:(S.top+S.bottom)/2},{x:(S.left+S.right)/2,y:Math.max(0,S.top-2)},{x:(S.left+S.right)/2,y:Math.min(innerHeight-1,S.bottom+2)},...surface.occlusions.map(h=>({x:(h.left+h.right)/2,y:(h.top+h.bottom)/2}))].filter(p=>!boundary.contains(p.x,p.y));
  const forbiddenHits=forbidden.map(p=>({...p,hit:name(activeAt(p.x,p.y))}));
  for(const p of forbiddenHits)if(p.hit)record('forbidden-area-hits-action',p);
  return {viewport:{width:innerWidth,height:innerHeight,visualScale:visualViewport?.scale},surface,safe:S,layoutBounds,controls,textBounds,gaps,forbiddenHits,testedViews,failures:[...new Map(failures.map(f=>[JSON.stringify(f),f])).values()]};
}
export function setCandidateState({state,ship}){
    const g=__game;
    if(state.startsWith('city-')){
      g.startGame('city');
      if(state==='city-build'){
        document.getElementById('cityNext').click();
        const {maxLevel,level,engineering}=g.city.status;
        for(let n=0;n<Math.min(maxLevel-level,engineering);n++)document.getElementById('cityReinforce').click();
      }
      if(state==='city-impact')g.step(g.city.status.secondsToImpact+.1);
      if(state==='city-pause')document.getElementById('cityPause').click();
      g.screens.updateCity(g.city.status,g.paused);
      return;
    }
    if(g.mode==='city')g.exitToLobby();
    g.running=false;g.paused=false;g.showHelp=false;
    if(g.vessel.id!==ship)g.selectVessel(ship);else g.resetScenario({battle:false});
    g.mode=state.startsWith('combat-')||state==='mode-combat'?'combat':state==='mode-random'||state.startsWith('random-')||state.startsWith('meteor-')?'random':'free';
    g.manualNight=state.startsWith('night-');g.screens.setMode(g.mode);
    g.skySys.setStorm(.42,g.mode==='random'||g.manualNight?1:0);g.meteors.reset();
    g.input.release();g.setCamera(state==='walk'?'walk':'orbit');g.input.walkMode=g.rig.mode==='walk';
    if(state==='walk')g.rig.walkYaw=g.rig.walkPitch=0;
    const screens={loading:'loading','loading-ready':'loading',lobby:'lobby',mode:'mode','open-sea':'mode','mode-random':'mode','mode-combat':'mode','combat-method':'combat','combat-lobby':'combatLobby'};
    const screen=screens[state];
    g.screens.hideAll();g.hud.show(!screen&&state!=='result');g.cockpit.show(false);
    const requestedPanel=state.split('-').at(-1);
    const panel=['helm','weapons','map','waves','cameras','stats'].includes(requestedPanel)?requestedPanel:state.startsWith('wave:')?'waves':'helm';
    document.getElementById('hud').dataset.panel=panel;
    for(const b of document.querySelectorAll('button[data-panel]'))b.setAttribute('aria-pressed',String(b.dataset.panel===panel));
    if(screen){
      g.screens.show(screen);
      if(state==='open-sea'||state==='mode-random')g.screens.setModeStage('open');
      g.screens.enableEnter(state==='loading-ready');
      if(state==='loading')g.screens.setProgress(57,'装配海洋交互特效');
    } else if(state==='result')g.screens.showResult({title:'舰 体 倾 覆',sub:'大量进水导致储备浮力耗尽，舰体缓慢下沉。',roll:179.9,pitch:89.9,wave:100,time:9999});
    else {
      if(state.startsWith('combat-')){
        const random=Math.random;try{Math.random=()=>.99;g.resetScenario({battle:true});}finally{Math.random=random;}
        g.input.setPanel(panel);
        if(state==='combat-overheated-weapons')g.combat.player.thermal.step(10,true);
        if(state==='combat-aim-weapons'){g.combat.player.aimYaw=-Math.PI;g.combat.player.aimPitch=.9;}
        if(state==='combat-map')g.combat.lock(g.combat.player,g.combat.enemy);
        if(state==='combat-ammo-map'){g.combat.player.missiles=0;g.combat.lock(g.combat.player,g.combat.enemy);}
        if(state==='combat-damaged-helm'){g.combat.player.damage(g.combat.player.hp-1);g.combat.enemy.damage(g.combat.enemy.hp-1);}
        if(['combat-victory','combat-defeat','combat-draw'].includes(state)){
          if(state!=='combat-victory')g.combat.player.damage(g.combat.player.hp);
          if(state!=='combat-defeat')g.combat.enemy.damage(g.combat.enemy.hp);
          g.screens.showCombatResult({outcome:state.slice(7),...g.combat});g.hud.show(false);
        }
        g.combatHUD.update(g.combat);
      }
      if(state==='restart'){g.startGame('free');g.running=false;}
      if(state.startsWith('wave:')){g.running=true;g.fireTsunami(state.slice(5));g.running=false;}
      if(state==='overlapping-waves'){
        const random=Math.random;g.running=true;try{Math.random=()=>.99;for(let i=0;i<4;i++)g.fireTsunami('broad');}finally{Math.random=random;}g.running=false;
        g.time=g.tsunami.pending.at(-1).spawnAt;g.field.time=g.time;g.tsunami.update(0,g.time,g.phys,g.phys);
        g.time+=2;g.field.time=g.time;g.tsunami.update(0,g.time,g.phys,g.phys);
      }
      if(state.startsWith('anchor-')){g.phys.anchor.drop(g.phys.position);g.phys.anchor.step(state==='anchor-set'?3:1.2);}
      if(state==='guns-port-weapons')g.shipMesh.userData.weapons.setSide(-1);
      if(state==='guns-salvo-weapons')g.shipMesh.userData.weapons.requestSalvo();
      if(g.vessel.submarine&&state==='submarine-scope-cameras'){const optic=g.shipMesh.userData.periscope;optic.toggle();optic.update(2.2);g.setCamera('bridge');}
      if(state.startsWith('meteor-'))g.meteors.launch(g.phys,100,g.time);
      if(state.startsWith('grounding-')){g.damage.ground(g.phys,{point:g.phys.position.clone()},g.time-38);g.damage.settleGrounding(g.phys,g.time);}
      g.paused=['pause','grounding-pause','combat-pause'].includes(state);g.showHelp=state==='help'||state==='combat-help';
      g.hud.update(.16,g.hudState());
      for(const [id,text] of [['iSpeed',g.vessel.speedUnit==='km/h'?'511.0':'99.9'],['iHdg','359'],['iRoll','179.9°'],['iPitch','89.9°'],['iWave','100.0'],['iRudder','35°']])document.getElementById(id).textContent=text;
      if(state==='stats')document.getElementById('dmgState').textContent='大量进水 · 弃船';
    }
    for(const el of document.querySelectorAll('.wrap,#loading .inner,#help .box,#helmPanel,#controls,#port')){el.scrollTop=0;el.scrollLeft=0;}
}
async function chooseState(page,state,ship){await page.evaluate(setCandidateState,{state,ship});}
export async function captureCase(page,output,name,shots){
  await page.evaluate(()=>{
    const g=__game;
    // Capture a single simulation instant. The random wave forecast must
    // wrap identically in the screenshot and its live control overlay.
    g.running=false;
    if(g.rig.mode==='walk'&&g.mode!=='city')g.rig.walkStep(0,g.input.keys,g.shipMesh,g.field);
    else if(g.mode!=='city')g.rig.update(0,g.shipMesh,g.field,g.tsunami.dir,0,g.cameraView());
    g.render();
  });
  const result=await page.evaluate(measureCandidate);
  await page.screenshot({path:output+name+'.png'});shots.push(name+'.png');
  await page.evaluate(({result})=>{
    const c=document.createElement('canvas');c.id='audit-debug';c.width=innerWidth;c.height=innerHeight;c.style='position:fixed;inset:0;z-index:200;pointer-events:none';document.body.appendChild(c);
    const x=c.getContext('2d'),s=result.safe;x.fillStyle='rgba(255,60,60,.22)';x.fillRect(0,0,innerWidth,s.top);x.fillRect(0,s.bottom,innerWidth,innerHeight-s.bottom);x.fillRect(0,s.top,s.left,s.bottom-s.top);x.fillRect(s.right,s.top,innerWidth-s.right,s.bottom-s.top);
    for(const h of result.surface.occlusions)x.fillRect(h.left,h.top,h.right-h.left,h.bottom-h.top);
    x.strokeStyle='#50ff9b';for(const c of result.controls.filter(c=>!c.scrolled)){const r=c.bounds;x.strokeRect(r.left,r.top,r.width,r.height);}
    x.font='11px monospace';x.fillStyle='#ff8181';x.fillText('CSS PX / SAFE AREA / LIVE HIT BOUNDS',8,12);
  },{result});
  await page.screenshot({path:output+name+'-debug.png'});shots.push(name+'-debug.png');
  await page.evaluate(()=>document.getElementById('audit-debug').remove());
}
async function touchAudit(page,tiers,ships,output){
  const checks=[],taps=[],actions=[];
  await writeFile(output+'mobile-touch-actions.jsonl','');
  await page.evaluate(()=>{
    window.__auditTouchEvents={touches:[],events:[],sequence:0,activePointers(){
      const active=new Map();
      for(const e of this.events){
        if(e.phase!=='consumed')continue;
        if(e.type==='pointerdown'||(e.type==='pointermove'&&active.has(e.pointerId)))active.set(e.pointerId,{pointerId:e.pointerId,x:e.x,y:e.y});
        if(e.type==='pointerup'||e.type==='pointercancel')active.delete(e.pointerId);
      }
      return [...active.values()];
    }};
    window.__auditTouchController=new AbortController();
    for(const type of ['touchstart','touchmove','touchend','touchcancel'])document.addEventListener(type,event=>{
      const evidence=window.__auditTouchEvents;
      evidence.touches=[...event.touches].map(t=>({id:t.identifier,x:t.clientX,y:t.clientY}));
      evidence.events.push({sequence:++evidence.sequence,type,time:performance.now(),touches:evidence.touches});
    },{capture:true,passive:true,signal:window.__auditTouchController.signal});
    for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
      const recordPointer=(event,phase)=>{
        const evidence=window.__auditTouchEvents,g=__game;
        evidence.events.push({sequence:++evidence.sequence,type,phase,time:performance.now(),pointerId:event.pointerId,
          x:event.clientX,y:event.clientY,buttons:event.buttons,defaultPrevented:event.defaultPrevented,
          target:event.target.id||event.target.dataset.holdKey||event.target.tagName,
          ...(phase==='consumed'?{input:{throttle:g.input.throttle,rudder:g.input.rudder,keys:[...g.input.keys],contacts:g.input.contacts.size},camera:{mode:g.rig.mode,theta:g.rig.theta,phi:g.rig.phi,radius:g.rig.radius}}:{})});
      };
      document.addEventListener(type,event=>recordPointer(event,'capture'),{capture:true,passive:true,signal:window.__auditTouchController.signal});
      // This bubbling listener runs after the candidate target handlers. It
      // proves event consumption without waiting for an expected game value.
      window.addEventListener(type,event=>recordPointer(event,'consumed'),{passive:true,signal:window.__auditTouchController.signal});
    }
  });
  const checkpoint=()=>writeFile(output+'mobile-touch-progress.json',JSON.stringify({checks,taps,actions},null,2));
  const liveTouches=()=>page.evaluate(()=>__auditTouchEvents.activePointers());
  const record=(name,pass,evidence)=>checks.push({name,pass:!!pass,evidence});
  // Chromium rejects a second end/cancel, and can itself cancel contacts on
  // rotation. Gesture termination consumes the actual observed PointerEvent
  // stream. Legacy touchmove has a browser slop threshold and may be absent
  // even when a small pointermove has already reached candidate handlers.
  const dispatch=async(type,touchPoints=[])=>{
    const action={sequence:actions.length+1,type,touchPoints};
    actions.push(action);
    try{
      Object.assign(action,await page.evaluate(()=>({before:__auditTouchEvents.activePointers(),beforeEventSequence:__auditTouchEvents.sequence})));
      const releasing=type==='touchEnd'||type==='touchCancel';
      if(releasing&&action.before.length===0)action.outcome='already-released';
      else {
        await page.cdp('Input.dispatchTouchEvent',{type,touchPoints:touchPoints.map((p,i)=>({...p,id:p.id??i+1,radiusX:1,radiusY:1,force:1}))});
        action.outcome='dispatched';
        const changed=releasing?action.before:touchPoints.filter(p=>!action.before.some(old=>Math.hypot(p.x-old.x,p.y-old.y)<.01));
        const pointerType={touchStart:'pointerdown',touchMove:'pointermove',touchEnd:'pointerup',touchCancel:'pointercancel'}[type];
        await page.waitForFunction(({first,pointerType,changed,points})=>{
          // Each recorded event has one sequence number and one array entry.
          const events=__auditTouchEvents.events.slice(first).filter(e=>e.type===pointerType&&e.phase==='consumed');
          const contacts=__auditTouchEvents.activePointers();
          const samePoint=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<.5;
          return changed.every(p=>events.some(e=>samePoint(e,p)))&&contacts.length===points.length&&points.every(p=>contacts.some(c=>samePoint(c,p)));
        },{first:action.beforeEventSequence,pointerType,changed,points:touchPoints},{timeout:5000});
      }
      Object.assign(action,await page.evaluate(first=>({
        consumed:__auditTouchEvents.events.slice(first).filter(e=>e.phase==='consumed'),
        after:__auditTouchEvents.activePointers(),
        legacyTouchSnapshot:__auditTouchEvents.touches,
      }),action.beforeEventSequence));
    }catch(error){action.outcome='error';action.error=String(error);throw error;}
    finally{await appendFile(output+'mobile-touch-actions.jsonl',JSON.stringify(action)+'\n');}
  };
  const flush=()=>page.evaluate(()=>{const g=__game;if(g.mode==='city'){g.screens.updateCity(g.city.status,g.paused);return;}g.input.walkMode=g.rig.mode==='walk';g.hud.update(.16,g.hudState());g.combatHUD.update(g.combat);});
  const point=selector=>page.evaluate(selector=>{
    const el=[...document.querySelectorAll(selector)].find(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');if(!el)throw new Error('Missing current-candidate control: '+selector);
    el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect();
    const p={x:r.left+r.width/2,y:r.top+r.height/2};
    if(!window.__viewport.contains(p.x,p.y)||!el.contains(document.elementFromPoint(p.x,p.y)))throw new Error('Control is unreachable: '+selector);
    return {...p,bounds:{left:r.left,top:r.top,width:r.width,height:r.height}};
  },selector);
  const tap=async selector=>{await flush();const p=await point(selector);await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);await dispatch('touchEnd');await flush();taps.push({selector,point:{x:p.x,y:p.y}});};
  const panel=async name=>{await tap(`button[data-panel="${name}"]`);record('panel-'+name,await page.evaluate(name=>document.getElementById('hud').dataset.panel===name,name),{name});};
  const sample=()=>page.evaluate(()=>{const g=__game;return {ship:g.vessel.id,panel:document.getElementById('hud').dataset.panel,mode:g.rig.mode,gameMode:g.mode,night:g.manualNight,nightValue:g.skySys.night,lights:g.shipMesh.userData.searchlights.lamps.map(l=>l.light.intensity),theta:g.rig.theta,phi:g.rig.phi,radius:g.rig.radius,walkX:g.rig.walkX,walkZ:g.rig.walkZ,walkYaw:g.rig.walkYaw,walkRun:g.rig.walkRun,keys:[...g.input.keys],contacts:g.input.contacts.size,throttle:g.input.throttle,rudder:g.input.rudder,paused:g.paused,help:g.showHelp,anchor:g.phys.anchor.phase,tier:g.tsunami.tier?.id,lastTier:g.tsunami.events.at(-1)?.tier.id,waveRequests:g.tsunami.events.length,screen:g.screens.current,time:g.time};});
  // Partition the same fixed-step simulation across bounded browser commands.
  // Historical batteries are too large for a ten-second single evaluation.
  const advance=async seconds=>{
    for(let remaining=seconds;remaining>1e-10;){const dt=Math.min(.25,remaining);await page.evaluate(dt=>__game.advance(dt),dt);remaining-=dt;}
  };
  const canvasPoints=()=>page.evaluate(()=>{
    const {rect:r}=window.__viewport,canvas=__game.renderer.domElement,pts=[];
    for(let y=r.top+14;y<r.bottom-14;y+=16)for(let x=r.left+14;x<r.right-14;x+=16)if(document.elementFromPoint(x,y)===canvas)pts.push({x,y});
    for(const a of pts)for(const b of pts)if(Math.abs(a.y-b.y)<1&&b.x-a.x>=90&&document.elementFromPoint(a.x+20,a.y+8)===canvas&&document.elementFromPoint(b.x-20,b.y+8)===canvas)return [a,b];
    throw new Error('No reachable Canvas region large enough for multi-touch');
  });
  const test=async(name,run)=>{
    const firstAction=actions.length;
    try{await run();}
    catch(error){
      checks.push({name,pass:false,error:String(error),firstAction,lastAction:actions.length});
      // Cleanup is isolated from the recorded failure; a broken protocol
      // session must not erase all preceding layout and input evidence.
      try{await dispatch('touchCancel');await page.evaluate(()=>__game.input.release());}
      catch(cleanupError){checks.push({name:name+'-cleanup',pass:false,error:String(cleanupError)});}
    }finally{await checkpoint();}
  };
  const exerciseRelease=async(kind,ship)=>{
    await panel('helm');const p=await point('[data-hold-key="a"]');await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);
    const before=await sample();
    if(kind==='cancel')await dispatch('touchCancel');
    if(kind==='leave'){await dispatch('touchMove',[{x:p.x,y:p.bounds.top-12,id:1}]);}
    if(kind==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    if(kind==='rotate')await applySurface(page,mobileVariants.find(v=>v.name==='393x852-portrait'));
    const after=await sample();record(`${ship}-release-${kind}`,before.keys.includes('a')&&!after.keys.length&&after.contacts===0,{before,after,source:kind==='blur'?'Browser blur event dispatched into candidate release handler':kind==='rotate'?'Actual CDP viewport rotation -> runtime safeareachange':'Actual CDP touch event'});
    await dispatch('touchCancel');
    if(kind==='rotate')await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-island-left'));
  };
  await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-island-left'));
  await page.evaluate(()=>{const g=__game;g.running=false;g.hud.show(false);g.screens.show('loading');g.screens.enableEnter();});
  await test('loading-entry',async()=>{await tap('#enterBtn');const s=await sample();record('loading-entry',s.screen==='lobby',s);});
  await test('city-touch',async()=>{
    const status=()=>page.evaluate(()=>__game.city.status);
    await tap('#toMode');await tap('#cityMode');
    await page.waitForFunction(()=>__game.running&&__game.mode==='city');
    const entry=await status();
    record('city-enter',entry.waveCount===0&&entry.secondsToImpact>0&&entry.secondsToImpact<=20,entry);
    await tap('#cityPrev');const previous=await status();
    await tap('#cityNext');const restored=await status();
    record('city-sector-touches',previous.selectedSector===(entry.selectedSector+entry.sectorCount-1)%entry.sectorCount&&restored.selectedSector===entry.selectedSector,{entry,previous,restored});
    await tap('#cityReinforce');const built=await status();
    // City operations expose separate engineering and civic ledgers. Wall
    // reinforcement consumes engineering stock, so this assertion must follow
    // the production status source rather than the retired combined balance.
    record('city-reinforce-touch',built.level===restored.level+1&&built.engineering===restored.engineering-1&&built.wallHeight>restored.wallHeight,{restored,built});
    await tap('#cityPause');const paused=await status();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const frozen=await status();
    record('city-pause-touch',await page.evaluate(()=>__game.paused)&&frozen.secondsToImpact===paused.secondsToImpact&&frozen.waveCount===paused.waveCount,{paused,frozen});
    await tap('#cityPause');
    await page.waitForFunction(t=>!__game.paused&&__game.city.status.secondsToImpact<t,paused.secondsToImpact,{timeout:5000});
    record('city-resume-touch',true,await status());
    const [look]=await canvasPoints();
    const before=await page.evaluate(()=>__game.city.yaw);
    await dispatch('touchStart',[{...look,id:1}]);
    await dispatch('touchMove',[{x:look.x+20,y:look.y+8,id:1}]);
    await dispatch('touchEnd');
    const after=await page.evaluate(()=>__game.city.yaw);
    record('city-orbit-touch',Math.abs(after-before)>.001,{before,after});
    await page.waitForFunction(n=>__game.city.status.waveCount>n,entry.waveCount,{timeout:120000});
    const hit=await status();
    record('city-live-wave',hit.waveCount>entry.waveCount&&hit.lastOutcome.length>0,hit);
    await tap('#cityExit');
    record('city-exit-to-modes',await page.evaluate(()=>__game.screens.current==='mode'&&!__game.running));
    await tap('#cityMode');const again=await status();
    record('city-reentry-resets',again.waveCount===0&&again.level===entry.level&&again.engineering===entry.engineering&&again.civic===entry.civic,again);
    await tap('#cityExit');await tap('#backLobby');
  });
  for(const ship of ships){
    await test(`${ship}-entry-flow`,async()=>{
      await page.evaluate(()=>{const g=__game;g.running=false;g.paused=false;g.showHelp=false;g.hud.show(false);g.screens.show('lobby');});
      await tap(`#shipCards [data-ship="${ship}"]`);const selected=await sample();record(`${ship}-selection`,selected.ship===ship,selected);
      await tap('#toMode');record(`${ship}-mode-screen`,(await sample()).screen==='mode',await sample());
      await tap('#openSeaMode');await tap('[data-mode="free"]');
      await page.evaluate(()=>{const g=__game;g.manualNight=false;g.screens.setNight(false,'free');});
      await tap('#nightOption');record(`${ship}-night-option`,(await sample()).night,await sample());
      await tap('#startGame');
      await page.evaluate(()=>__game._govDone=true);
      const entered=await sample();
      record(`${ship}-start-action`,entered.ship===ship&&entered.gameMode==='free'&&entered.screen===null&&!entered.paused&&entered.night,entered);
      // Night is applied by the click; lamp intensities are applied in render().
      await page.waitForFunction(()=>__game.time>0,undefined,{timeout:15000});
      const s=await sample();record(`${ship}-start`,s.ship===ship&&s.night&&s.nightValue>0&&s.lights.length>0&&s.lights.every(v=>v>0),s);
    });
    await test(`${ship}-camera-buttons`,async()=>{
      await panel('cameras');
      for(const mode of await page.evaluate(()=>[...document.querySelectorAll('#cams [data-cam]')].filter(b=>!b.hidden).map(b=>b.dataset.cam))){await tap(`[data-cam="${mode}"]`);const s=await sample();record(`${ship}-camera-${mode}`,s.mode===mode,s);}
      await tap('[data-cam="orbit"]');const before=await sample();await tap('[data-input-action="zoom-in"]');const near=await sample();await tap('[data-input-action="zoom-out"]');const far=await sample();
      record(`${ship}-zoom-buttons`,near.radius<before.radius&&far.radius>near.radius,{before:before.radius,near:near.radius,far:far.radius});
    });
    await test(`${ship}-wave-buttons`,async()=>{
      await panel('waves');for(const tier of tiers){await tap(`[data-tier="${tier}"]`);const s=await sample();record(`${ship}-wave-${tier}`,s.lastTier===tier,s);}
      await tap('#nightBtn');record(`${ship}-night-toggle-off`,!(await sample()).night,await sample());
      await tap('#nightBtn');record(`${ship}-night-toggle-on`,(await sample()).night,await sample());
      await page.evaluate(()=>__game.tsunami.reset());
    });
    await test(`${ship}-multitouch-helm-orbit`,async()=>{
      await panel('helm');const hold=await point('[data-hold-key="a"]'),[look]=await canvasPoints(),before=await sample();
      await dispatch('touchStart',[{x:hold.x,y:hold.y,id:1},{...look,id:2}]);
      await dispatch('touchMove',[{x:hold.x,y:hold.y,id:1},{x:look.x+20,y:look.y+8,id:2}]);
      await page.evaluate(()=>__game.input.update(.1));const during=await sample();await dispatch('touchEnd');const after=await sample();
      record(`${ship}-multitouch-helm-orbit`,during.keys.includes('a')&&during.rudder<0&&Math.abs(during.theta-before.theta)>.01&&!after.keys.length&&after.contacts===0,{before,during,after});
    });
    await test(`${ship}-multitouch-helm-throttle`,async()=>{
      const hold=await point('[data-hold-key="d"]'),lever=await point('#lever');
      await dispatch('touchStart',[{x:hold.x,y:hold.y,id:1},{x:lever.x,y:lever.bounds.top+lever.bounds.height*.5,id:2}]);
      const samples=[];
      for(const f of [.1,.9]){await dispatch('touchMove',[{x:hold.x,y:hold.y,id:1},{x:lever.x,y:lever.bounds.top+lever.bounds.height*f,id:2}]);samples.push({fraction:f,expected:-.35+(1-f)*1.35,...await sample()});}
      await dispatch('touchCancel');const after=await sample();
      record(`${ship}-multitouch-helm-throttle`,samples.every(s=>s.keys.includes('d')&&Math.abs(s.throttle-s.expected)<.025)&&!after.keys.length,{samples,after});
      await tap('[data-input-action="stop"]');record(`${ship}-stop-button`,(await sample()).throttle===0,await sample());
    });
    await test(`${ship}-weapons`,async()=>{
      const capability=await page.evaluate(()=>({main:__game.shipMesh.userData.weapons.hasMain,ciws:__game.shipMesh.userData.weapons.hasCIWS,salvo:__game.shipMesh.userData.weapons.hasSalvo}));
      if(capability.main||capability.ciws)await panel('weapons');
      if(capability.salvo)await page.waitForFunction(()=>__game.shipMesh.userData.weapons.mounts.filter(m=>m.spec.type!=='ciws'&&m.spec.operable!==false&&(!m.spec.side||m.spec.side===__game.shipMesh.userData.weapons.selectedSide)).every(m=>m.aligned),undefined,{timeout:20000});
      if(capability.main){
        const {index,before}=await page.evaluate(()=>{
          const mounts=__game.shipMesh.userData.weapons.mounts;
          const index=mounts.findIndex(m=>m.spec.type==='main'&&m.spec.operable!==false);
          return {index,before:mounts[index].shots};
        });
        await tap('#mainFireBtn');
        await page.waitForFunction(({index,before})=>__game.shipMesh.userData.weapons.mounts[index].shots>before,{index,before},{timeout:10000});
        const after=await page.evaluate(index=>__game.shipMesh.userData.weapons.mounts[index].shots,index);
        record(`${ship}-main-gun-touch`,after>before,{before,after});
      }
      if(capability.ciws){
        const p=await point('#ciwsFireBtn'),helm=await point('[data-hold-key="a"]');
        await dispatch('touchStart',[{x:p.x,y:p.y,id:1},{x:helm.x,y:helm.y,id:2}]);
        await page.waitForFunction(()=>__game.shipMesh.userData.weapons.mounts.some(m=>m.spec.type==='ciws'&&m.shots>0));
        const during=await sample();await dispatch('touchCancel');const after=await sample();
        record(`${ship}-ciws-helm-multitouch`,during.keys.includes('v')&&during.keys.includes('a')&&!after.keys.length,{during,after});
      }
      record(`${ship}-weapon-capabilities`,await page.evaluate(()=>document.getElementById('mainFireBtn').hidden===!__game.shipMesh.userData.weapons.hasMain&&document.getElementById('ciwsFireBtn').hidden===!__game.shipMesh.userData.weapons.hasCIWS),capability);
    });
    if(await page.evaluate(()=>__game.shipMesh.userData.weapons.hasSalvo))await test(`${ship}-broadside-controls`,async()=>{
      await panel('weapons');
      for(const side of [-1,1]){
        const before=await page.evaluate(()=>__game.shipMesh.userData.weapons.mounts.reduce((n,m)=>n+m.shots,0));
        await tap(side<0?'#portGunsBtn':'#starboardGunsBtn');await tap('#salvoBtn');
        await page.waitForFunction(n=>!__game.shipMesh.userData.weapons.salvoPending&&__game.shipMesh.userData.weapons.mounts.reduce((v,m)=>v+m.shots,0)>n,before,{timeout:25000});
        record(`${ship}-salvo-${side}`,await page.evaluate(side=>__game.shipMesh.userData.weapons.selectedSide===side,side));
      }
      const aim=await page.evaluate(()=>__game.shipMesh.userData.weapons.aimOffset),p=await point('[data-hold-key="j"]');
      await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);await page.waitForFunction(a=>__game.shipMesh.userData.weapons.aimOffset<a-.03,aim,{timeout:5000});
      await dispatch('touchCancel');record(`${ship}-turret-hold-release`,!(await sample()).keys.length);
      await panel('helm');
    });
    if(ship==='typhoon')await test('typhoon-periscope-touch',async()=>{
      await panel('helm');await tap('#periscopeBtn');await panel('cameras');await tap('[data-cam="bridge"]');
      await page.waitForFunction(()=>!document.getElementById('periscopeView').hidden);
      record('typhoon-scope',await page.evaluate(()=>__game.shipMesh.userData.periscope.mirrorView(__game.rig.mode)));
      await panel('helm');await tap('#periscopeBtn');record('typhoon-scope-retracted',await page.evaluate(()=>!__game.shipMesh.userData.periscope.raised));
    });
    await test(`${ship}-pinch`,async()=>{
      // Radius zoom belongs to orbit/chase/cinema; the submarine station
      // flow intentionally leaves the fixed bridge/periscope camera active.
      await panel('cameras');await tap('[data-cam="orbit"]');await panel('helm');
      const [a,b]=await canvasPoints(),before=await sample();await dispatch('touchStart',[{...a,id:1},{...b,id:2}]);
      await dispatch('touchMove',[{x:a.x+20,y:a.y,id:1},{x:b.x-20,y:b.y,id:2}]);const during=await sample();await dispatch('touchEnd');
      record(`${ship}-pinch`,during.radius>before.radius&&during.contacts===2,{before,during,after:await sample()});
    });
    for(const kind of ['cancel','leave','blur','rotate'])await test(`${ship}-release-${kind}`,()=>exerciseRelease(kind,ship));
    for(const kind of ['blur','rotate'])await test(`${ship}-lever-release-${kind}`,async()=>{
      await panel('helm');const p=await point('#lever');
      await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);const before=await sample();
      const pointerId=await page.evaluate(()=>__auditTouchEvents.events.filter(e=>e.type==='pointerdown').at(-1).pointerId);
      if(kind==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      else await applySurface(page,mobileVariants.find(v=>v.name==='393x852-portrait'));
      const nativeContacts=await liveTouches();let moveSource='Actual CDP touchMove';
      if(nativeContacts.length)await dispatch('touchMove',[{x:p.x,y:p.bounds.top+p.bounds.height*.1,id:1}]);
      else {
        // Rotation can terminate the browser's touch sequence. A new native
        // touchMove would be invalid protocol, so explicitly replay a stale
        // PointerEvent to prove the lever discarded its old owner as well.
        moveSource='Synthetic stale PointerEvent after observed native touch cancellation';
        await page.evaluate(({pointerId,p})=>document.getElementById('lever').dispatchEvent(new PointerEvent('pointermove',{pointerId,pointerType:'touch',clientX:p.x,clientY:p.bounds.top+p.bounds.height*.1,bubbles:true})),{pointerId,p});
      }
      const after=await sample();await dispatch('touchCancel');
      record(`${ship}-lever-release-${kind}`,Math.abs(after.throttle-before.throttle)<1e-9,{before,after,nativeContacts,moveSource});
      if(kind==='rotate')await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-island-left'));
    });
    if(await page.evaluate(()=>!document.querySelector('[data-cam="walk"]').hidden))await test(`${ship}-walk`,async()=>{
      await panel('cameras');await tap('[data-cam="walk"]');await panel('helm');
      const hold=await point('[data-hold-key="w"]'),[look]=await canvasPoints(),before=await sample();
      await dispatch('touchStart',[{x:hold.x,y:hold.y,id:1},{...look,id:2}]);await dispatch('touchMove',[{x:hold.x,y:hold.y,id:1},{x:look.x+20,y:look.y+8,id:2}]);
      await page.waitForFunction(()=>__game.rig.walkVX!==0||__game.rig.walkVZ!==0,undefined,{timeout:5000});
      const during=await sample();await dispatch('touchEnd');await tap('[data-input-action="run"]');const after=await sample();
      const alignment=await page.evaluate(()=>{const g=__game,r=g.rig,d=g.camera.getWorldDirection(g.camera.position.clone()).applyQuaternion(g.shipMesh.quaternion.clone().invert());return (d.x*r.walkVX+d.z*r.walkVZ)/(Math.hypot(d.x,d.z)*Math.hypot(r.walkVX,r.walkVZ));});
      record(`${ship}-walk`,during.keys.includes('w')&&Math.hypot(during.walkX-before.walkX,during.walkZ-before.walkZ)>.001&&Math.abs(during.walkYaw-before.walkYaw)>.01&&after.walkRun!==before.walkRun&&!after.keys.length&&alignment>.97,{before,during,after,viewMovementAlignment:alignment});
      await panel('cameras');await tap('[data-cam="orbit"]');await panel('helm');
    });
    await test(`${ship}-pause-help-reset`,async()=>{
      await tap('#utility [data-input-action="help"]');const help=await sample();record(`${ship}-help-open`,help.help,help);
      await tap('#help [data-input-action="help"]');record(`${ship}-help-close`,!(await sample()).help,await sample());
      await tap('#utility [data-input-action="pause"]');const pause=await sample();record(`${ship}-pause`,pause.paused,pause);
      await tap('#pause [data-input-action="reset"]');const reset=await sample();record(`${ship}-pause-reset`,reset.paused&&reset.throttle===0&&reset.anchor==='stowed',reset);
      await tap('#btnResume');record(`${ship}-resume`,!(await sample()).paused,await sample());
    });
    await test(`${ship}-anchor-three-seconds`,async()=>{
      await panel('helm');
      const anchorState=()=>page.evaluate(()=>{
        const g=__game,a=g.phys.anchor;
        return {phase:a.phase,elapsed:a.elapsed,time:g.time,speedKnots:g.phys.speedKnots,running:g.running,paused:g.paused,help:g.showHelp,text:document.getElementById('anchorStatus').textContent,disabled:document.getElementById('anchorBtn').disabled};
      });
      // The sea loop caps each frame's dt. Measure the three simulation
      // seconds independently of rendering speed; the actual buttons still
      // drive both transitions through Game.toggleAnchor().
      await page.evaluate(()=>__game.clock.stop());
      try {
        const before=await anchorState();
        await tap('#anchorBtn');const lowering=await anchorState();
        record(`${ship}-drop-anchor`,before.running&&!before.paused&&!before.help&&before.phase==='stowed'&&lowering.phase==='lowering'&&lowering.elapsed===0&&lowering.disabled,{before,lowering});
        const frame=1/60;
        await advance(3-frame);await flush();const near=await anchorState();
        await advance(2*frame);await flush();const done=await anchorState();
        record(`${ship}-anchor-three-seconds`,near.phase==='lowering'&&near.elapsed>=3-2*frame&&near.elapsed<3&&near.disabled&&done.phase==='set'&&done.elapsed===3&&!done.disabled&&done.text==='锚链已经到底',{lowering,near,done});
        await tap('#anchorBtn');const weighed=await anchorState();
        record(`${ship}-weigh-anchor`,weighed.phase==='stowed'&&weighed.elapsed===null&&!weighed.disabled,{done,weighed});
      } finally {
        await page.evaluate(()=>__game.clock.start());
      }
    });
    await test(`${ship}-forbidden-touch`,async()=>{
      await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-android-hole'));
      const points=await page.evaluate(()=>{const v=__viewport;return [{x:2,y:innerHeight/2},...v.surface.occlusions.map(h=>({x:(h.left+h.right)/2,y:(h.top+h.bottom)/2}))];});
      const before=await sample();
      for(const p of points){
        await dispatch('touchStart',[{...p,id:1}]);await dispatch('touchMove',[{x:p.x+5,y:p.y+5,id:1}]);const during=await sample();
        const actionKeys=['panel','mode','theta','phi','radius','walkYaw','walkRun','throttle','paused','help','anchor','tier','screen'];
        record(`${ship}-forbidden-contact`,during.contacts===0&&!during.keys.length&&actionKeys.every(key=>during[key]===before[key]),{point:p,before,during,actionKeys});await dispatch('touchEnd');
        const after=await sample();record(`${ship}-forbidden-release`,after.contacts===0&&!after.keys.length&&actionKeys.every(key=>after[key]===before[key]),{point:p,before,after,actionKeys});
      }
      await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-island-left'));
    });
    await test(`${ship}-result-and-return-flows`,async()=>{
      const result=()=>page.evaluate(()=>{const g=__game;g.running=false;g.hud.show(false);g.screens.showResult({title:'舰 体 倾 覆',sub:'大量进水导致储备浮力耗尽，舰体缓慢下沉。',roll:179.9,pitch:89.9,wave:30,time:9999});});
      await result();await tap('#againBtn');record(`${ship}-result-restart`,(await sample()).screen===null,await sample());
      await tap('#utility [data-input-action="pause"]');await tap('#btnBackLobby');record(`${ship}-pause-return-lobby`,(await sample()).screen==='lobby',await sample());
      await tap('#toMode');await tap('#backLobby');record(`${ship}-mode-back-lobby`,(await sample()).screen==='lobby',await sample());
      await result();await tap('#toLobbyBtn');record(`${ship}-result-return-lobby`,(await sample()).screen==='lobby',await sample());
    });
    await test(`${ship}-random-mode`,async()=>{
      await tap('#toMode');await tap('#openSeaMode');await tap('[data-mode="random"]');
      record(`${ship}-random-night-automatic`,await page.evaluate(()=>document.getElementById('nightOption').disabled&&document.getElementById('nightOption').textContent==='昼夜自动交替'));
      await tap('#startGame');const started=await sample();record(`${ship}-random-start`,started.gameMode==='random'&&started.screen===null,started);
      await panel('waves');const before=await sample();
      for(const tier of tiers)await tap(`[data-tier="${tier}"]`);
      const appended=await sample();record(`${ship}-random-manual-waves-appended`,appended.lastTier===tiers.at(-1)&&appended.waveRequests>=before.waveRequests+tiers.length&&await page.evaluate(()=>document.getElementById('nightBtn').hidden&&[...document.querySelectorAll('[data-tier]')].every(b=>!b.disabled)),{before,appended});
      await panel('helm');
      await page.evaluate(()=>{const g=__game,random=Math.random;g.randomSea.nightTarget=1;g.randomSea.nextEventAt=g.time;try{Math.random=()=>.5;g.advance(1/60);}finally{Math.random=random;}});
      record(`${ship}-random-meteor-warning`,await page.evaluate(()=>__game.meteors.active&&document.getElementById('alertT').textContent==='陨石来袭'));
      if(await page.evaluate(()=>__game.shipMesh.userData.weapons.hasCIWS)){await panel('weapons');}
      if(await page.evaluate(()=>__game.shipMesh.userData.weapons.hasCIWS))for(const kind of ['blur','rotate']){
        const cannon=await point('#ciwsFireBtn'),helm=await point('[data-hold-key="a"]');
        await dispatch('touchStart',[{x:cannon.x,y:cannon.y,id:1},{x:helm.x,y:helm.y,id:2}]);const held=await sample();
        if(kind==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
        else await applySurface(page,mobileVariants.find(v=>v.name==='393x852-portrait'));
        const released=await sample();record(`${ship}-random-ciws-${kind}-release`,held.keys.includes('v')&&held.keys.includes('a')&&!released.keys.length&&released.contacts===0,{held,released});
        await dispatch('touchCancel');if(kind==='rotate')await applySurface(page,mobileVariants.find(v=>v.name==='synthetic-island-left'));
      }
      await tap('#utility [data-input-action="pause"]');const paused=await sample();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const frozen=await sample();record(`${ship}-random-pause-clock`,frozen.paused&&frozen.time===paused.time,{paused,frozen});
      await tap('#pause [data-input-action="reset"]');
      record(`${ship}-random-reset-clear`,await page.evaluate(()=>!__game.meteors.active&&__game.field.packets.length===0&&__game.shipMesh.userData.weapons.tracers.bullets.length===0));
      await tap('#btnBackLobby');
    });
  }
  // Combat uses real CDP touches. Stop wall time only in this deterministic
  // input suite; advance() still executes the current game and fixed-step physics.
  for(const ship of COMBAT_FLEET.map(e=>e.spec.id))await test(ship+'-combat-touch',async()=>{
    await page.evaluate(()=>{const g=__game;g.exitToLobby();g.screens.show('lobby');g.clock.start();});
    await tap('#toMode');await tap('[data-mode="combat"]');
    record(ship+'-combat-menu',await page.evaluate(()=>__game.screens.current==='combat'&&document.getElementById('onlineCombat').disabled));
    await tap('#chooseAI');
    record(ship+'-combat-military-filter',await page.evaluate(expected=>JSON.stringify([...document.querySelectorAll('#combatShipCards [data-ship]')].map(e=>e.dataset.ship).sort())===JSON.stringify(expected.sort()),COMBAT_FLEET.map(e=>e.spec.id)));
    await tap('#combatShipCards [data-ship="'+ship+'"]');await tap('#startCombat');
    await page.evaluate(()=>{const g=__game;g.clock.stop();g._govDone=true;g.input.setPanel('helm');const s=g.combat;s.ai.nextDecision=Infinity;s.ai.command={throttle:.5,rudder:.2,main:false,ciws:false,missile:false};});
    record(ship+'-combat-start',await page.evaluate(ship=>__game.mode==='combat'&&__game.combat.player.spec.id===ship&&__game.combat.player.hp===__game.combat.player.profile.health&&__game.combat.actors.every(a=>a.entry.mesh.visible),ship));
    await panel('map');
    const initial=await page.evaluate(()=>({ammo:__game.combat.player.missiles,disabled:document.getElementById('missileBtn').disabled,lock:!!__game.combat.player.lockedTarget}));
    await tap('#mapEnemy');
    record(ship+'-map-lock-touch',await page.evaluate(()=>__game.combat.player.lockedTarget===__game.combat.enemy&&document.getElementById('mapEnemy').getAttribute('aria-pressed')==='true'));
    if(initial.ammo){
      await tap('#missileBtn');
      record(ship+'-missile-touch',initial.disabled&&!initial.lock&&await page.evaluate(ammo=>__game.combat.player.missiles===ammo-1&&__game.combat.player.shots.missile===1,initial.ammo));
    }
    if(await page.evaluate(()=>__game.combat.player.profile.mainBarrels||__game.combat.player.profile.ciwsMounts))await panel('weapons');
    if(await page.evaluate(()=>__game.combat.player.profile.mainBarrels)){
      const helm=await point('#weaponsPanel [data-hold-key="a"]');await dispatch('touchStart',[{x:helm.x,y:helm.y,id:1}]);
      await page.click('#mainFireBtn');
      record(ship+'-main-action-preserves-held-helm',await page.evaluate(()=>__game.input.keys.has('a')));
      await dispatch('touchCancel');
      await page.evaluate(()=>{const p=__game.combat.player;if(!p.profile.salvo)p.mainAuto=true;else p.salvoRequested=true;});
      await advance(3);
      record(ship+'-main-live-fire',await page.evaluate(()=>__game.combat.player.shots.shell>0));
      await page.evaluate(()=>{__game.combat.player.mainAuto=false;});
    }
    if(await page.evaluate(()=>__game.combat.player.profile.ciwsMounts)){
      const fire=await point('#ciwsFireBtn'),helm=await point('#weaponsPanel [data-hold-key="d"]');
      await dispatch('touchStart',[{x:fire.x,y:fire.y,id:1},{x:helm.x,y:helm.y,id:2}]);
      const before=await page.evaluate(()=>({heading:__game.phys.heading,shots:__game.combat.player.shots.ciws,time:__game.combat.time}));
      // Simultaneous helm/fire input must survive physical turret training.
      // A newly selected side-facing mount cannot fire before it is aligned.
      for(let elapsed=0;elapsed<2;elapsed+=.25){await advance(.25);if(await page.evaluate(shots=>__game.combat.player.shots.ciws>shots,before.shots))break;}
      const held=await page.evaluate(()=>({keys:[...__game.input.keys],rudder:__game.phys.rudderAngle,heading:__game.phys.heading,shots:__game.combat.player.shots.ciws}));
      record(ship+'-combat-move-fire',held.keys.includes('v')&&held.keys.includes('d')&&held.rudder>.6&&held.heading>before.heading&&held.shots>before.shots,{before,held});await dispatch('touchCancel');
      for(const key of ['j','l','i','k']){
        const p=await point('#ciwsAim [data-hold-key="'+key+'"]');await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);await page.evaluate(()=>__game.advance(.2));await dispatch('touchEnd');
      }
      const p=await point('#ciwsAim [data-hold-key="l"]');await dispatch('touchStart',[{x:p.x,y:p.y,id:1}]);await page.evaluate(()=>__game.advance(.2));await dispatch('touchCancel');
      record(ship+'-aim-touch',await page.evaluate(()=>__game.combat.player.aimYaw>.1&&!__game.input.keys.size));await tap('[data-input-action="aim-reset"]');
      record(ship+'-aim-reset-touch',await page.evaluate(()=>__game.combat.player.aimYaw===0&&__game.combat.player.aimPitch===0));
      // Train back to the reset aim before measuring ten actual firing seconds.
      await advance(1);
      await page.evaluate(()=>{__game.combat.player.thermal.reset();});
      // Keep the deterministic thermal window alive for the full ten-second
      // hold. A combatant can otherwise be destroyed by the live opponent
      // before its CIWS reaches the configured lock threshold.
      await page.evaluate(()=>{
        const g=__game;
        if(g.combat?.player)g.combat.player.hp=g.combat.player.profile.health;
        if(g.combat?.enemy)g.combat.enemy.hp=1e9;
      });
      const hot=await point('#ciwsFireBtn');await dispatch('touchStart',[{x:hot.x,y:hot.y,id:1}]);await advance(10.02);
      const overheated=await page.evaluate(()=>({locked:__game.combat.player.thermal.locked,heat:__game.combat.player.thermal.heat,remaining:__game.combat.player.thermal.remaining,shots:__game.combat.player.shots.ciws,keys:[...__game.input.keys],status:document.getElementById('combatCIWSStatus').textContent,HP:__game.combat.actors.map(a=>a.hp)}));
      // A touch hold is represented by the button's live action state. It
      // does not synthesize the keyboard shortcut key into Input.presses.
      record(ship+'-overheat-touch',overheated.locked&&overheated.status.includes('过热'),overheated);
      await advance(.25);
      record(ship+'-overheat-blocks-touch-fire',await page.evaluate(shots=>__game.combat.player.thermal.locked&&__game.combat.player.shots.ciws===shots,overheated.shots));await dispatch('touchCancel');
      await advance(5);record(ship+'-cooldown-recovery',await page.evaluate(()=>!__game.combat.player.thermal.locked));
    }
    const combatHelmVisible=await page.evaluate(()=>[...document.querySelectorAll('button[data-panel="helm"]')].some(el=>el.getClientRects().length));
    if(combatHelmVisible)for(const kind of ['cancel','leave','blur','rotate'])await exerciseRelease(kind,ship+'-combat');
    await tap('#utility [data-input-action="help"]');
    const frozen=await page.evaluate(()=>({time:__game.combat.time,ammo:__game.combat.player.missiles}));await page.evaluate(()=>__game.advance(1));
    record(ship+'-combat-help-freeze',await page.evaluate(old=>__game.showHelp&&__game.combat.time===old.time&&__game.combat.player.missiles===old.ammo,frozen));await tap('#help [data-input-action="help"]');
    await tap('#utility [data-input-action="pause"]');
    const at=await page.evaluate(()=>__game.combat.time);await page.evaluate(()=>__game.advance(1));record(ship+'-combat-pause-freeze',await page.evaluate(at=>__game.paused&&__game.combat.time===at,at));
    await tap('#pause [data-input-action="reset"]');
    record(ship+'-combat-reset-all',await page.evaluate(()=>{const s=__game.combat;return __game.paused&&s.time===0&&s.player.hp===s.player.profile.health&&s.player.missiles===(s.player.profile.missiles??0)&&!s.player.thermal.locked&&s.player.thermal.heat===0&&!s.player.lockedTarget&&s.projectiles.length===0;}));
    await tap('#btnResume');
    for(const outcome of ['victory','defeat','draw']){
      await page.evaluate(outcome=>{const g=__game;g.startGame('combat');if(outcome!=='victory')g.combat.player.damage(g.combat.player.hp);if(outcome!=='defeat')g.combat.enemy.damage(g.combat.enemy.hp);g.advance(1/60);},outcome);
      record(ship+'-'+outcome+'-result',await page.evaluate(outcome=>__game.screens.current==='result'&&__game.combat.outcome===outcome&&!__game.running,outcome));
      await tap('#againBtn');record(ship+'-'+outcome+'-restart',await page.evaluate(()=>__game.screens.current===null&&__game.combat.player.hp===__game.combat.player.profile.health&&__game.combat.time===0));
    }
    await tap('#utility [data-input-action="pause"]');await tap('#btnBackLobby');
    record(ship+'-combat-return-clears',await page.evaluate(()=>!__game.combat&&!__game.battleEffects.group.visible&&Object.values(__game.rivals).every(e=>!e.mesh.visible)&&!__game.input.keys.size&&document.getElementById('combatStatus').hidden));
    await page.evaluate(()=>__game.clock.start());
  });
  await page.evaluate(()=>{__game.paused=true;__game.hud.update(.16,__game.hudState());});
  const browserEvents=await page.evaluate(()=>{__auditTouchController.abort();return __auditTouchEvents.events;});
  return {checks,taps,actions,browserEvents,passed:checks.every(c=>c.pass),limitations:['Blur is an explicitly dispatched browser event, not an observed mobile OS app-switch. Physical background/foreground lifecycle remains unverified.','If native rotation cancels the old touch sequence, lever ownership is additionally checked by an explicitly labelled stale PointerEvent replay.']};
}
export async function prepareCandidate(page,url='http://127.0.0.1:8765/index.html'){
  await page.events();
  await page.cdp('Page.bringToFront');await page.cdp('Emulation.setFocusEmulationEnabled',{enabled:true});await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  // Select the same mobile renderer preset as a phone before the game boots.
  // Preserve the running Chromium engine version in the emulated UA.
  const userAgent=await page.evaluate(()=>navigator.userAgent.replace(/\([^)]*\)/,'(Linux; Android 10; K)').replace(/ (?:Mobile )?Safari\//,' Mobile Safari/'));
  await page.cdp('Emulation.setUserAgentOverride',{userAgent,platform:'Linux armv8l'});
  await applyMetrics(page,mobileVariants[0]);
  await page.goto(url,{waitUntil:'commit',timeout:120000});
  await page.waitForFunction(()=>document.getElementById('enterBtn')?.classList.contains('on'),undefined,{timeout:240000});
  return page.evaluate(()=>{
    const g=__game;g.running=false;g._govDone=true;
    window.__layoutErrors=[];
    addEventListener('error',e=>__layoutErrors.push({type:'error',message:e.message||'Resource error',source:e.filename||e.target?.src}),true);
    addEventListener('unhandledrejection',e=>__layoutErrors.push({type:'unhandledrejection',message:String(e.reason)}));
    addEventListener('webglcontextlost',()=>__layoutErrors.push({type:'webglcontextlost'}),true);
    const style=document.createElement('style');style.id='audit-timing';style.textContent='*{transition:none!important;animation:none!important}';document.head.appendChild(style);
    return {userAgent:navigator.userAgent,host:'Chromium with emulated Android mobile UA',quality:g.quality,viewportMeta:document.querySelector('meta[name=viewport]').content,devicePixelRatio,screenOrientation:{type:screen.orientation.type,angle:screen.orientation.angle},safeAreaSource:__viewport.surface,canvas:g.renderer.domElement.getBoundingClientRect().toJSON(),touchPoints:navigator.maxTouchPoints};
  });
}
export async function auditMobile(task,{pageLabel='p1',output=defaultOutput,variants=mobileVariants,capture=true,layoutOnly=false}={}){
  if(!output.endsWith('/'))output+='/';await mkdir(output,{recursive:true});
  const page=task.page(pageLabel),hashes=await sourceHashes(),provenance=await prepareCandidate(page);
  const {tiers,ships}=await page.evaluate(()=>({tiers:[...document.querySelectorAll('[data-tier]')].map(e=>e.dataset.tier),ships:[...document.querySelectorAll('#shipCards .card:not(.locked)')].map(e=>e.dataset.ship)}));
  const requiredCoverage={tiers:JSON.stringify([...tiers].sort())===JSON.stringify(Object.keys(TSUNAMI_TIERS).sort()),ships:JSON.stringify([...ships].sort())===JSON.stringify(FLEET.map(e=>e.spec.id).sort())};
  const states=['loading','loading-ready','lobby','mode','open-sea','mode-random','helm','weapons','waves','cameras','stats','walk',...tiers.map(t=>'wave:'+t),'anchor-lowering','anchor-set','grounding-stats','grounding-pause','overlapping-waves','help','pause','result','restart','night-helm','night-waves','random-helm','random-waves','meteor-helm','meteor-stats','guns-port-weapons','guns-salvo-weapons','submarine-surface-helm','submarine-scope-cameras'];
  const shotCases=new Set(['320x568-portrait:carrier:helm','320x568-portrait:tanker:lobby','320x568-portrait:carrier:result','375x812-portrait:carrier:helm','synthetic-island-left:carrier:helm','synthetic-island-right:tanker:wave:large','synthetic-island-right:carrier:grounding-stats','568x320-landscape-left:carrier:overlapping-waves','320x568-portrait:carrier:overlapping-waves','synthetic-android-hole:carrier:waves','673x841-portrait:tanker:help','568x320-landscape-left:carrier:pause','390x844-portrait:tanker:wave:broad','393x852-portrait:carrier:walk','320x568-portrait:carrier:cameras','320x568-portrait:tanker:stats']);
  for(const key of ['320x568-portrait:destroyer:helm','568x320-landscape-left:battleship:helm','393x852-portrait:pilot:helm','synthetic-android-hole:destroyer:lobby'])shotCases.add(key);
  for(const key of ['320x568-portrait:carrier:mode','320x568-portrait:carrier:open-sea','320x568-portrait:carrier:mode-random','320x568-portrait:pilot:night-waves','375x812-portrait:destroyer:night-helm','synthetic-island-left:carrier:meteor-helm','synthetic-island-right:battleship:night-helm','synthetic-android-hole:destroyer:meteor-stats','568x320-landscape-left:carrier:random-waves'])shotCases.add(key);
  for(const key of ['320x568-portrait:yamato:guns-port-weapons','568x320-landscape-left:iowa:guns-salvo-weapons','375x812-portrait:typhoon:submarine-surface-helm','synthetic-island-right:typhoon:submarine-scope-cameras','synthetic-android-hole:spirit:helm'])shotCases.add(key);
  for(const key of ['375x812-portrait:liaoning:helm','synthetic-island-right:liaoning:helm','673x841-portrait:liaoning:walk'])shotCases.add(key);
  for(const key of ['320x568-portrait:destroyer:combat-method','320x568-portrait:destroyer:combat-lobby','320x568-portrait:destroyer:combat-map','320x568-portrait:iowa:combat-weapons','375x812-portrait:carrier:combat-damaged-helm','synthetic-island-left:yamato:combat-overheated-weapons','synthetic-island-right:typhoon:combat-map','synthetic-android-hole:destroyer:combat-ammo-map','568x320-landscape-left:destroyer:combat-pause','673x841-portrait:liaoning:combat-help','393x852-portrait:iowa:combat-victory','402x874-portrait:yamato:combat-defeat'])shotCases.add(key);
  for(const key of ['320x568-portrait:icon-of-the-seas:lobby','320x568-portrait:msc-irina:stats','375x812-portrait:ever-fortune:helm','synthetic-island-left:oocl-hong-kong:waves','synthetic-island-right:symphony-of-the-seas:cameras','393x852-portrait:eisenhower:combat-lobby','synthetic-android-hole:type052d:combat-map','568x320-landscape-left:zumwalt:combat-weapons','402x874-portrait:ford:combat-damaged-helm','320x568-portrait:sejong:combat-ammo-map'])shotCases.add(key);
  const combatShips=COMBAT_FLEET.map(e=>e.spec.id);
  requiredCoverage.combatShips=await page.evaluate(expected=>JSON.stringify([...document.querySelectorAll('#combatShipCards [data-ship]')].map(e=>e.dataset.ship).sort())===JSON.stringify(expected.sort()),combatShips);
  states.push('mode-combat','combat-method','combat-lobby','combat-helm','combat-damaged-helm','combat-weapons','combat-aim-weapons','combat-overheated-weapons','combat-map','combat-ammo-map','combat-cameras','combat-stats','combat-pause','combat-help','combat-victory','combat-defeat','combat-draw');
  const plan=[];
  for(const ship of ships){
    const spec=FLEET.find(({spec})=>spec.id===ship).spec;
    for(const state of states){
      if(state.startsWith('combat-')&&!combatShips.includes(ship))continue;
      if(state.startsWith('guns-')&&!spec.battery?.broadside)continue;
      if(state.startsWith('submarine-')&&!spec.submarine)continue;
      if(state==='weapons'&&!spec.weapons.some(w=>w.type==='ciws'||w.type==='main'&&w.operable!==false))continue;
      plan.push({ship,state});
    }
  }
  const cityStates=['city-ready','city-build','city-impact','city-pause'];
  for(const state of cityStates)plan.push({ship:'city',state});
  states.push(...cityStates);
  for(const key of ['320x568-portrait:city:city-ready','568x320-landscape-left:city:city-build','synthetic-island-left:city:city-impact','synthetic-island-right:city:city-pause','synthetic-android-hole:city:city-ready','673x841-portrait:city:city-impact','synthetic-island-left:nimitz:helm','synthetic-island-right:ford:helm'])shotCases.add(key);
  const expectedShots=[...shotCases].flatMap(key=>{
    const [viewport,ship,...state]=key.split(':');
    const base=viewport+'-'+ship+'-'+state.join('-');
    return [base+'.png',base+'-debug.png'];
  });
  async function collectTouches(){
    await writeFile(output+'mobile-touch-progress.json',JSON.stringify({checks:[],taps:[],actions:[]}));
    try{return await touchAudit(page,tiers,ships,output);}
    catch(error){
      const progress=JSON.parse(await readFile(output+'mobile-touch-progress.json','utf8'));
      return {...progress,passed:false,fatalError:String(error)};
    }
  }
  const cases=[],shots=[];await writeFile(output+'mobile-layout-cases.jsonl','');
  for(let i=0;i<variants.length;i++){
    const v=variants[i];await applySurface(page,v);
    const batch=[];
    for(let first=0;first<plan.length;first+=50){
      const group=await page.evaluate(({plan,setState,measure})=>{
        const choose=(0,eval)('('+setState+')'),read=(0,eval)('('+measure+')');
        return plan.map(({ship,state})=>{choose({ship,state});return {ship,state,...read()};});
      },{plan:plan.slice(first,first+50),setState:setCandidateState.toString(),measure:measureCandidate.toString()});
      batch.push(...group);
    }
    for(const result of batch){
      const {ship,state}=result;cases.push({name:v.name,source:v.source,ship,state,failures:result.failures,line:cases.length+1});
      if(capture&&shotCases.has(`${v.name}:${ship}:${state}`)){await chooseState(page,state,ship);await captureCase(page,output,`${v.name}-${ship}-${state.replace(':','-')}`,shots);}
    }
    await appendFile(output+'mobile-layout-cases.jsonl',batch.map(result=>JSON.stringify({name:v.name,source:v.source,...result})).join('\n')+'\n');
    if((i+1)%4===0)console.log({mobileViewports:i+1,total:variants.length,cases:cases.length,failingCases:cases.filter(c=>c.failures.length).length});
    await writeFile(output+'mobile-ui-progress.json',JSON.stringify({viewports:i+1,total:variants.length,cases:cases.length,lastViewport:v.name}));
  }
  const counts={};for(const c of cases)for(const f of c.failures)counts[f.type]=(counts[f.type]||0)+1;
  const layoutReport={status:'incomplete',phase:'layout-complete-touch-pending',generatedAt:new Date().toISOString(),hashes,provenance,coverage:{deviceGroups:16,viewports:variants.map(v=>v.name),viewportCases:variants.length,stateCases:cases.length,casesPerViewport:plan.length,states,ships,tiers,requiredCoverage},shots,expectedShots,failures:counts,cases};
  await writeFile(output+'mobile-layout-audit.json',JSON.stringify(layoutReport,null,2));
  await writeFile(output+'mobile-ui-audit.json',JSON.stringify(layoutReport,null,2));
  console.log({mobilePhase:'layout-complete',cases:cases.length,failures:counts,saved:output+'mobile-layout-audit.json'});
  if(layoutOnly)return layoutReport;
  const touch=await collectTouches();
  await writeFile(output+'mobile-touch-audit.json',JSON.stringify(touch,null,2));
  const events=(await page.events()).filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&e.params?.entry?.level==='error'));
  await page.evaluate(()=>{document.getElementById('audit-timing').remove();__viewport.resetSource();});
  const finalHashes=await sourceHashes(),unchanged=sameHashes(hashes,finalHashes);
  const failed=cases.some(c=>c.failures.length)||!touch.passed||events.length>0||Object.values(requiredCoverage).some(v=>!v);
  const report={status:failed?'failed':'incomplete',automatedStatus:failed?'failed':unchanged?'passed':'incomplete',platforms:{chromiumEmulation:'pending-visual-review',iOS:'unverified',android:'unverified'},generatedAt:new Date().toISOString(),hashes,finalHashes,sourceUnchanged:unchanged,provenance,coverage:{deviceGroups:16,viewports:variants.map(v=>v.name),viewportCases:variants.length,stateCases:cases.length,casesPerViewport:plan.length,states,ships,tiers,requiredCoverage},shots,expectedShots,visualReview:null,failures:counts,cases,touch,events,limitations:auditLimitations};
  await writeFile(output+'mobile-ui-audit.json',JSON.stringify(report,null,2));
  console.log({output,status:report.status,automatedStatus:report.automatedStatus,sourceUnchanged:unchanged,coverage:report.coverage,failures:counts,touchFailures:touch.checks.filter(c=>!c.pass),events,shots});
  return report;
}
/** Reuse only an unchanged game's completed layout evidence. The old report,
 * screenshots, tool revision and failed touch log remain preserved; the new
 * touch run has its own directory and explicit source/tool provenance. */
export async function verifyMobileTouch(task,{pageLabel='p1',output=defaultOutput,reason='Touch harness corrected with unchanged game source and layout.'}={}){
  if(!output.endsWith('/'))output+='/';
  const report=JSON.parse(await readFile(output+'mobile-ui-audit.json','utf8'));
  const hashes=await sourceHashes();
  if(!sameHashes(gameHashes(report.hashes),gameHashes(hashes)))throw new Error('Game source changed after layout audit; rerun the full current-candidate audit.');
  if(!Object.values(report.coverage.requiredCoverage).every(Boolean)||report.cases.length!==report.coverage.stateCases||report.cases.some(c=>c.failures.length))throw new Error('Only completed, passing layout cases may be reused.');
  const runName='touch-recheck-'+new Date().toISOString().replace(/[:.]/g,'-'),runOutput=output+runName+'/';
  await mkdir(runOutput,{recursive:true});
  await writeFile(runOutput+'prior-mobile-ui-audit.json',JSON.stringify(report,null,2));
  await writeFile(runOutput+'mobile-touch-progress.json',JSON.stringify({checks:[],taps:[],actions:[]}));
  const page=task.page(pageLabel);
  // A saved layout-only phase keeps its browser exception stream until
  // prepareCandidate navigates this same page for isolated real touches.
  const layoutEvents=report.phase==='layout-complete-touch-pending'
    ?(await page.events()).filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&e.params?.entry?.level==='error'))
    :report.evidenceRuns?.layout?.events??[];
  if(report.phase==='layout-complete-touch-pending')layoutEvents.push(...await page.evaluate(()=>window.__layoutErrors));
  const provenance=await prepareCandidate(page);
  let touch;
  try{touch=await touchAudit(page,report.coverage.tiers,report.coverage.ships,runOutput);}
  catch(error){touch={...JSON.parse(await readFile(runOutput+'mobile-touch-progress.json','utf8')),passed:false,fatalError:String(error)};}
  await writeFile(runOutput+'mobile-touch-audit.json',JSON.stringify(touch,null,2));
  const events=(await page.events()).filter(e=>e.method==='Runtime.exceptionThrown'||(e.method==='Log.entryAdded'&&e.params?.entry?.level==='error'));
  await page.evaluate(()=>{document.getElementById('audit-timing').remove();__viewport.resetSource();});
  const finalHashes=await sourceHashes();
  report.evidenceRuns??={layout:{hashes:report.hashes,generatedAt:report.generatedAt,report:'mobile-layout-audit.json',screenshots:report.shots},touchHistory:[]};
  report.evidenceRuns.touchHistory.push({directory:runName,hashes,finalHashes,provenance,generatedAt:new Date().toISOString(),status:touch.passed?'passed':'failed'});
  report.evidenceRuns.layout.events=layoutEvents;
  report.touch=touch;report.events=[...layoutEvents,...events];report.finalHashes=finalHashes;
  report.platforms??={chromiumEmulation:'pending-visual-review',iOS:'unverified',android:'unverified'};
  report.limitations??=auditLimitations;
  delete report.phase;
  report.sourceUnchanged=sameHashes(gameHashes(report.hashes),gameHashes(finalHashes))&&sameHashes(hashes,finalHashes);
  report.automatedStatus=!touch.passed||report.events.length?'failed':report.sourceUnchanged?'passed':'incomplete';
  report.status=report.automatedStatus==='failed'?'failed':'incomplete';report.platforms.chromiumEmulation='pending-visual-review';
  report.touchRecheck={directory:runName,toolHash:hashes['tools/mobile-ui-audit.mjs'],reason};
  await writeFile(output+'mobile-ui-audit.json',JSON.stringify(report,null,2));
  console.log({status:report.status,automatedStatus:report.automatedStatus,reusedLayoutCases:report.cases.length,sourceUnchanged:report.sourceUnchanged,touchChecks:touch.checks.length,touchFailures:touch.checks.filter(c=>!c.pass),events,touchRecheck:report.touchRecheck});
  return report;
}
export async function finalizeMobileAudit(output=defaultOutput,{reviewedShots,notes}={}){
  if(!output.endsWith('/'))output+='/';
  const report=JSON.parse(await readFile(output+'mobile-ui-audit.json','utf8'));
  if(!Array.isArray(reviewedShots)||!notes)throw new Error('Provide actually opened reviewedShots and concrete visual inspection notes.');
  const saved=new Set(await readdir(output));
  const missing=report.expectedShots.filter(s=>!report.shots.includes(s)||!reviewedShots.includes(s)||!saved.has(s));
  report.visualReview={reviewedAt:new Date().toISOString(),reviewedShots,notes,missing};
  const currentHashes=await sourceHashes(),lastRunHashes=report.evidenceRuns?.touchHistory.at(-1)?.hashes??report.hashes;
  report.sourceUnchanged=report.sourceUnchanged&&sameHashes(gameHashes(report.hashes),gameHashes(currentHashes))&&sameHashes(lastRunHashes,currentHashes);
  const completeMatrix=mobileVariants.every(v=>report.coverage.viewports.includes(v.name))&&report.coverage.viewportCases===mobileVariants.length;
  const failed=report.automatedStatus==='failed',complete=report.expectedShots.length>0&&!missing.length&&report.sourceUnchanged&&report.automatedStatus==='passed'&&completeMatrix;
  report.status=failed?'failed':complete?'passed':'incomplete';
  report.platforms.chromiumEmulation=report.status;
  await writeFile(output+'mobile-ui-audit.json',JSON.stringify(report,null,2));
  const conclusion=report.status==='passed'?'通过（Chromium 尺寸模拟、合成遮挡与已列交互范围）':report.status==='failed'?'失败':'未完成';
  await writeFile(output+'README.md',`# Current-candidate mobile audit\n\nChromium：**${conclusion}**。iOS / Android 真机与官方模拟器的系统边界读取：**未完成**。\n\n${report.coverage.viewportCases} viewport variants; ${report.coverage.ships.length} fleet entries; ${report.coverage.states.length} states = ${report.coverage.stateCases} applicable layout cases (combat only military ships). ${report.touch.checks.length} actual-input checks.\n\n48 CSS px controls; 8 px action gaps; live text line bounds; unique center/edge hit tests; runtime safe-area injection; CDP multi-touch, throttle, steering, orbit, pinch, deck walking, cancellation, blur-event, viewport rotation, pause/help/reset, and 3-second anchor.\n\nVisual review: ${notes}\n\n${report.limitations.join('\n\n')}\n\nCandidate source unchanged: ${report.sourceUnchanged}. See mobile-ui-audit.json for source hashes, source measurements, failures and per-action evidence.\n`);
  console.log({status:report.status,platforms:report.platforms,sourceUnchanged:report.sourceUnchanged,missing});return report.status;
}
