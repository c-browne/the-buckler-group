// All providers are mocked. No applicant records or emails are created.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const registry=require('../shared/session-registry.js');
const security=require('../netlify/functions/_shared/application-security.cjs');
const {handler}=require('../netlify/functions/_shared/application-handler.cjs');
const root=path.join(__dirname,'..');
const originalFetch=global.fetch;
const originalEnv={...process.env};
const validCheck={success:true,hostname:'thebucklergroup.com',action:security.TURNSTILE_ACTION};
const reply=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
function form(overrides={}){
  return {httpMethod:'POST',headers:{'content-type':'application/json',accept:'application/json',host:'thebucklergroup.com'},body:JSON.stringify({
    full_name:'Synthetic Executive',email_address:'synthetic@example.test',title_position:'Director',
    organization_company:'Synthetic Holdings',country_jurisdiction:'Canada',stakeholder_category:'Institutional Investor',
    primary_area_of_interest:'Investment & Capital Markets',interest:['Strategic Sessions'],
    code_of_conduct_accepted:'yes',code_of_conduct_version:'2026-09-16.1',confirmation:'yes',
    form_started_at:String(Date.now()-5000),session_client:'1',session_slug:'jamaica',...overrides
  })};
}
test.beforeEach(()=>{
  process.env.AIRTABLE_TOKEN='synthetic';process.env.AIRTABLE_BASE_ID='appLvJsO1Q8w5lLnP';
  process.env.TURNSTILE_SECRET_KEY='synthetic-secret';process.env.TURNSTILE_SITE_KEY='synthetic-site-key';
  process.env.CONTEXT='production';delete global.Netlify;
});
test.afterEach(()=>{global.fetch=originalFetch;delete global.Netlify;for(const key of Object.keys(process.env))if(!(key in originalEnv))delete process.env[key];Object.assign(process.env,originalEnv);});

for(const slug of [...registry.offered().map(s=>s.slug),'']){
  test(`${slug||'general'} application rejects missing verification without any provider call`,async()=>{
    let calls=0;global.fetch=async()=>{calls++;throw Error('Unexpected provider call');};
    const result=await handler(form({session_slug:slug}));
    assert.equal(result.statusCode,400);assert.equal(calls,0);
    assert.equal(JSON.parse(result.body).field,'cf-turnstile-response');
  });
}
test('malformed, repeated and oversized challenge tokens never reach a provider',async()=>{
  let calls=0;global.fetch=async()=>{calls++;throw Error('Unexpected provider call');};
  for(const token of ['',null,['one','two'],{},'a'.repeat(2049)]){
    const result=await handler(form({'cf-turnstile-response':token}));assert.equal(result.statusCode,400);
  }
  assert.equal(calls,0);
});
test('failed, expired, replayed, wrong-action and wrong-hostname challenges never reach Airtable',async()=>{
  for(const check of [{success:false,'error-codes':['invalid-input-response']},{success:false,'error-codes':['timeout-or-duplicate']},
    {...validCheck,success:'true'},{...validCheck,action:'unrelated'},{...validCheck,hostname:'untrusted.example'}, {...validCheck,hostname:''}]){
    const urls=[];global.fetch=async url=>{urls.push(String(url));return reply(check);};
    const result=await handler(form({'cf-turnstile-response':'synthetic-token'}));
    assert.equal(result.statusCode,403);assert.equal(urls.length,1);assert.match(urls[0],/cloudflare/);
  }
});
test('provider outage, malformed JSON and missing configuration fail closed',async()=>{
  for(const mock of [async()=>reply({},500),async()=>{throw Error('network unavailable');},async()=>({ok:true,json:async()=>{throw Error('bad JSON');}})]){
    let calls=0;global.fetch=async(...args)=>{calls++;return mock(...args);};
    assert.equal((await handler(form({'cf-turnstile-response':'synthetic-token'}))).statusCode,503);assert.equal(calls,1);
  }
  delete process.env.TURNSTILE_SECRET_KEY;let calls=0;global.fetch=async()=>{calls++;};
  assert.equal((await handler(form({'cf-turnstile-response':'synthetic-token'}))).statusCode,503);assert.equal(calls,0);
});
test('honeypots, impossible timing and invalid fields stop before verification or storage',async()=>{
  let calls=0;global.fetch=async()=>{calls++;throw Error('Unexpected provider call');};
  for(const bait of [{'bot-field':'filled'}, {company_fax:'filled'}])assert.equal((await handler(form(bait))).statusCode,200);
  assert.equal((await handler(form({form_started_at:String(Date.now())}))).statusCode,429);
  assert.equal((await handler(form({email_address:'invalid'}))).statusCode,400);
  assert.equal(calls,0);
});
test('legitimate Unicode names and multiple interests survive verified submission',async()=>{
  let created;const urls=[];
  global.fetch=async(url,options={})=>{
    urls.push(String(url));if(String(url).includes('cloudflare'))return reply(validCheck);
    if(options.method==='POST'){created=JSON.parse(options.body).records[0].fields;return reply({records:[{id:'recSynthetic'}]});}
    return reply({records:[]});
  };
  const result=await handler(form({full_name:'José van der Meer',interest:['Strategic Sessions','Advisory Opportunities','Investment Opportunities'],'cf-turnstile-response':'synthetic-token'}));
  assert.equal(result.statusCode,200);assert.match(urls[0],/cloudflare/);
  assert.equal(created['Full Name'],'José van der Meer');assert.equal(created['Participation Interest'].length,3);
  assert.equal('cf-turnstile-response' in created,false);
});
test('only valid trusted IPs are forwarded to Siteverify',async()=>{
  for(const ip of ['198.51.100.10','2001:db8::1','spoofed, 198.51.100.1','']){
    let sent;global.fetch=async(url,options)=>{sent=new URLSearchParams(options.body);return reply(validCheck);};
    assert.equal(await security.verifyApplicationChallenge({'cf-turnstile-response':'token'},ip),null);
    assert.equal(sent.get('remoteip'),ip&&!ip.includes(',')?ip:null);
  }
});
test('production rejects Cloudflare dummy keys and only trusts configured HTTPS origins',()=>{
  assert.equal(security.productionTestKey('1x0000000000000000000000000000000AA'),true);
  process.env.TBG_REGISTRATION_ORIGIN='http://untrusted.example';process.env.DEPLOY_PRIME_URL='https://preview.example';
  assert.equal(security.allowedHostnames().has('untrusted.example'),false);assert.equal(security.allowedHostnames().has('preview.example'),false);
  process.env.CONTEXT='deploy-preview';assert.equal(security.allowedHostnames().has('preview.example'),true);
});
test('modern function retains its URL and declares platform-level request throttling',async()=>{
  const {default:application,config}=await import(pathToFileURL(path.join(root,'netlify/functions/airtable.mjs')));
  assert.deepEqual(config,{path:'/.netlify/functions/airtable',rateLimit:{action:'rate_limit',aggregateBy:['ip','domain'],windowLimit:30,windowSize:60}});
  assert.equal(fs.existsSync(path.join(root,'netlify/functions/airtable.js')),false);
  const response=await application(new Request('https://thebucklergroup.com/.netlify/functions/airtable'));
  assert.equal(response.status,405);assert.equal(response.headers.get('cache-control'),'no-store');
});
test('modern function overwrites spoofed IP headers and enforces body limits',async()=>{
  const {default:application}=await import(pathToFileURL(path.join(root,'netlify/functions/airtable.mjs')));
  const incoming=form({'cf-turnstile-response':'synthetic-token'});let remoteIp;
  global.fetch=async(url,options)=>{remoteIp=new URLSearchParams(options.body).get('remoteip');return reply({success:false});};
  const request=()=>new Request('https://thebucklergroup.com/.netlify/functions/airtable',{method:'POST',headers:{...incoming.headers,'x-nf-client-connection-ip':'203.0.113.7','x-forwarded-for':'203.0.113.8'},body:incoming.body});
  assert.equal((await application(request(),{ip:'198.51.100.10'})).status,403);assert.equal(remoteIp,'198.51.100.10');
  assert.equal((await application(request())).status,403);assert.equal(remoteIp,null);
  let calls=0;global.fetch=async()=>{calls++;};
  const oversized=new Request('https://thebucklergroup.com/.netlify/functions/airtable',{method:'POST',headers:{'content-length':'30001'},body:'x'});
  assert.equal((await application(oversized)).status,413);assert.equal(calls,0);
  const actualOversized=new Request('https://thebucklergroup.com/.netlify/functions/airtable',{method:'POST',body:'x'.repeat(30001)});
  assert.equal((await application(actualOversized)).status,413);assert.equal(calls,0);
});
test('public config exposes the site key and action only, supports HEAD and fails closed',async()=>{
  const {default:config}=await import(pathToFileURL(path.join(root,'netlify/functions/application-config.mjs')));
  const request=method=>new Request('https://thebucklergroup.com/.netlify/functions/application-config',{method});
  let result=await config(request('GET'));assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{siteKey:'synthetic-site-key',action:security.TURNSTILE_ACTION});
  result=await config(request('HEAD'));assert.equal(result.status,200);assert.equal(await result.text(),'');
  assert.equal((await config(request('POST'))).status,405);
  delete process.env.TURNSTILE_SECRET_KEY;assert.equal((await config(request('GET'))).status,503);
  process.env.TURNSTILE_SECRET_KEY='1x0000000000000000000000000000000AA';assert.equal((await config(request('GET'))).status,503);
});
test('all inline form scripts parse and the challenge is not limited to one jurisdiction',()=>{
  const html=fs.readFileSync(path.join(root,'participation.html'),'utf8');
  for(const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))if(script[1].trim())new vm.Script(script[1]);
  assert.ok(html.includes('/assets/application-verification.js'));
  assert.ok(html.includes("payload.set('cf-turnstile-response',token)"));
  assert.doesNotMatch(html,/tci-turnstile|functions\/tci-config/);
});
