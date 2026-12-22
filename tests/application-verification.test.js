// Browser controller tests use a fake DOM, provider and clock; no live challenge is bypassed.
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../assets/application-verification.js');
function setup(overrides={}){
  const state={renders:[],executions:[],resets:[],removed:[],timers:new Map(),nextTimer:0,scripts:[],fetches:[],updates:0};
  const status={textContent:''},retry={hidden:true,addEventListener(event,listener){this[event]=listener;}},widget={clientWidth:overrides.width||620};
  const provider={
    render(element,config){state.renders.push(config);return 'widget-'+state.renders.length;},
    execute(id){state.executions.push(id);},reset(id){state.resets.push(id);},remove(id){state.removed.push(id);}
  };
  const win={turnstile:provider,
    fetch:async(url,options)=>{state.fetches.push({url,options});return {ok:true,json:async()=>({siteKey:'synthetic-site-key',action:'strategic_session_application'})};},
    setTimeout(fn,ms){const id=++state.nextTimer;state.timers.set(id,{fn,ms});return id;},clearTimeout(id){state.timers.delete(id);},...overrides.window
  };
  const document={createElement:()=>({}),head:{appendChild(script){state.scripts.push(script);}}};
  const controller=create({window:win,document,widget,status,retry,onStateChange(){state.updates++;}});
  return {controller,state,win,provider,status,retry,widget};
}
test('initialization fetches public config and renders without automatically executing a challenge',async()=>{
  const {controller,state}=setup();await controller.loading;
  assert.equal(controller.ready,true);assert.equal(state.executions.length,0);assert.equal(state.timers.size,0);
  assert.equal(state.fetches[0].url,'/.netlify/functions/application-config');
  assert.equal(state.fetches[0].options.cache,'no-store');
  const settings=state.renders[0];assert.equal(settings.execution,'execute');assert.equal(settings.appearance,'interaction-only');
  assert.equal(settings.retry,'never');assert.equal(settings.size,'flexible');
});
test('small screens use a compact challenge when interaction is required',async()=>{
  const {controller,state}=setup({width:266});await controller.loading;assert.equal(state.renders[0].size,'compact');
});
test('submission runs a single challenge, coalesces double clicks and resolves only on provider callback',async()=>{
  const {controller,state,status}=setup();await controller.loading;
  const pending=controller.verify();assert.equal(controller.verify(),pending);assert.equal(state.executions.length,1);
  state.renders[0].callback('synthetic-token');assert.equal(await pending,'synthetic-token');assert.equal(state.timers.size,0);
  assert.equal(status.textContent,'Security verification complete.');
  const second=controller.verify();assert.equal(state.executions.length,2);
  state.renders[0].callback('fresh-token');assert.equal(await second,'fresh-token');
});
test('challenge failure allows a fresh user-initiated attempt and never loops automatically',async()=>{
  const {controller,state,retry}=setup();await controller.loading;
  const pending=controller.verify();const failed=assert.rejects(pending,{name:'TBGVerificationError'});
  state.renders[0]['error-callback']();await failed;assert.equal(retry.hidden,false);assert.equal(state.executions.length,1);
  retry.click();assert.equal(retry.hidden,true);assert.equal(state.executions.length,1);
  const second=controller.verify();state.renders[0].callback('fresh-token');assert.equal(await second,'fresh-token');
});
test('a challenge timeout rejects safely and clears its timer',async()=>{
  const {controller,state}=setup();await controller.loading;
  const pending=controller.verify();const failed=assert.rejects(pending,/timed out/);
  const timer=[...state.timers.values()].find(t=>t.ms===240000);timer.fn();await failed;
  assert.equal(state.executions.length,1);assert.equal(state.timers.size,0);
});
test('configuration failure disables submission and retry recovers without clearing form state',async()=>{
  const {controller,win,state,retry}=setup({window:{fetch:async()=>({ok:false})}});await controller.loading;
  assert.equal(controller.ready,false);assert.equal(retry.hidden,false);await assert.rejects(controller.verify(),/loading/);
  win.fetch=async()=>({ok:true,json:async()=>({siteKey:'synthetic-site-key',action:'strategic_session_application'})});
  retry.click();await controller.loading;assert.equal(controller.ready,true);assert.equal(state.executions.length,0);
});
test('an initial provider error blocks readiness and retry replaces the failed widget',async()=>{
  const {controller,state,retry}=setup();await controller.loading;
  state.renders[0]['error-callback']();assert.equal(controller.ready,false);assert.equal(retry.hidden,false);
  retry.click();await controller.loading;assert.equal(controller.ready,true);assert.equal(state.renders.length,2);
  assert.deepEqual(state.removed,['widget-1']);
  state.renders[0]['error-callback']();assert.equal(controller.ready,true);
});
test('script is loaded from the official provider and a load failure is recoverable',async()=>{
  const {controller,state,retry}=setup({window:{turnstile:null}});
  for(let i=0;i<10;i++)await Promise.resolve();
  assert.equal(state.scripts.length,1);assert.equal(state.scripts[0].src,'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  state.scripts[0].onerror();await controller.loading;assert.equal(controller.ready,false);assert.equal(retry.hidden,false);
});
test('configuration timeout ignores a late response after the user retries',async()=>{
  let resolveFetch;const delayed=new Promise(resolve=>{resolveFetch=resolve;});
  const {controller,state,win,retry}=setup({window:{fetch:()=>delayed}});
  for(let i=0;i<3;i++)await Promise.resolve();
  [...state.timers.values()].find(t=>t.ms===15000).fn();await controller.loading;assert.equal(controller.ready,false);
  win.fetch=async()=>({ok:true,json:async()=>({siteKey:'synthetic-site-key',action:'strategic_session_application'})});
  retry.click();await controller.loading;assert.equal(controller.ready,true);
  resolveFetch({ok:true,json:async()=>({siteKey:'stale-key',action:'strategic_session_application'})});
  for(let i=0;i<10;i++)await Promise.resolve();
  assert.equal(state.renders.length,1);assert.equal(state.renders[0].sitekey,'synthetic-site-key');
});
test('reset cancels the pending challenge, preserving a usable controller',async()=>{
  const {controller,state}=setup();await controller.loading;
  const pending=controller.verify();const failed=assert.rejects(pending,/reset/);controller.reset();await failed;
  assert.equal(controller.ready,true);assert.equal(state.timers.size,0);
});
