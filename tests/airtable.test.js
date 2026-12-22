const test = require('node:test');
const assert = require('node:assert/strict');

process.env.AIRTABLE_TOKEN = 'test-token';
process.env.AIRTABLE_BASE_ID = 'appLvJsO1Q8w5lLnP';
process.env.AIRTABLE_APPLICATIONS_TABLE = 'Executive Applications';
process.env.AIRTABLE_ORGANIZATIONS_TABLE = 'Organizations';
process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-key';

const { handler } = require('../netlify/functions/_shared/application-handler.cjs');

function form(overrides = {}) {
  const values = {
    full_name:'Test Executive',email_address:'executive@example.com',title_position:'Managing Director',
    organization_company:'Example Capital',country_jurisdiction:'United States',
    stakeholder_category:'Institutional Investor',primary_area_of_interest:'Investment & Capital Markets',
    interest:['Strategic Sessions','Investment Opportunities'],applicant_persona:'Institutional Investor',
    deployable_capital_range:'$25M-$100M',session_jurisdiction:'Grenada',
    code_of_conduct_accepted:'yes',code_of_conduct_version:'2026-09-16.1',confirmation:'yes',
    form_started_at:String(Date.now()-5000),'cf-turnstile-response':'test-valid-challenge',...overrides
  };
  const body = new URLSearchParams();
  for (const [key,value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : [value]) body.append(key === 'interest' ? 'interest[]' : key,item);
  }
  return {httpMethod:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:body.toString()};
}

function jsonResponse(body,status=200) {
  if(body?.success===true)body={hostname:'thebucklergroup.com',action:'strategic_session_application',...body};
  return {ok:status>=200&&status<300,status,json:async()=>body};
}

test('creates a v4.5 application with normalized migration fields', async () => {
  let created;
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return jsonResponse({success:true});
    if (options.method === 'POST') {
      created = JSON.parse(options.body).records[0].fields;
      return jsonResponse({records:[{id:'recCreated'}]});
    }
    return jsonResponse({records:[]});
  };
  const result = await handler(form());
  assert.equal(result.statusCode,302);
  assert.equal(created['Applicant Persona'],'Institutional Investor');
  assert.equal(created['Deployable Capital Range'],'$25M-$100M');
  assert.equal(created['Investment Capacity'],'Institutional Investor');
  assert.equal(created['Data Quality Status'],'Unreviewed');
  assert.equal(created['Email Verification Status'],'Not Verified');
  assert.match(created['Submission Request ID'],/^[0-9a-f-]{36}$/);
});

test('accepts a first-time TCI application but withholds meeting access until approval', async () => {
  process.env.TURNSTILE_SECRET_KEY='test-turnstile-key';
  let created;
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return jsonResponse({success:true});
    if (options.method === 'POST') {
      created = JSON.parse(options.body).records[0].fields;
      return jsonResponse({records:[{id:'recTurksCaicos'}]});
    }
    return jsonResponse({records:[]});
  };
  const result = await handler(form({
    country_jurisdiction:'Turks and Caicos Islands',
    session_jurisdiction:'Turks and Caicos Islands','cf-turnstile-response':'test-valid-challenge'
  }));
  assert.equal(result.statusCode,302);
  assert.deepEqual(created['Country / Jurisdiction'],['recrp3wFxbbDu2Xdd']);
  assert.equal(created['Session Jurisdiction'],'Turks and Caicos Islands');
  assert.equal(created['Submission Source'],'participation');
  assert.match(result.headers.Location,/status=pending/);
});

test('blocks a recent duplicate email before creating a record', async () => {
  let posts = 0;
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return jsonResponse({success:true});
    if (options.method === 'POST') { posts++; return jsonResponse({records:[]}); }
    if (String(url).includes('Executive%20Applications')) return jsonResponse({records:[{id:'recDuplicate'}]});
    return jsonResponse({records:[]});
  };
  const result = await handler(form());
  assert.equal(result.statusCode,429);
  assert.equal(posts,0);
});

test('accepts the prior form during the transition and dual-writes its persona', async () => {
  let created;
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return jsonResponse({success:true});
    if (options.method === 'POST') {
      created = JSON.parse(options.body).records[0].fields;
      return jsonResponse({records:[{id:'recLegacy'}]});
    }
    return jsonResponse({records:[]});
  };
  const result = await handler(form({
    applicant_persona:'',deployable_capital_range:'',investment_capacity:'Advisor / Consultant',
    code_of_conduct_version:'2026-09-08.1',form_started_at:''
  }));
  assert.equal(result.statusCode,302);
  assert.equal(created['Applicant Persona'],'Advisor / Consultant');
  assert.equal(created['Investment Capacity'],'Advisor / Consultant');
  assert.equal(created['Code of Conduct Version'],'2026-09-08.1');
  assert.equal(created['Data Quality Status'],'Needs Review');
});

test('rejects invented select values', async () => {
  global.fetch = async () => { throw new Error('fetch should not be called'); };
  const result = await handler(form({stakeholder_category:'Invented Category'}));
  assert.equal(result.statusCode,400);
});

test('silently diverts honeypot submissions', async () => {
  global.fetch = async () => { throw new Error('fetch should not be called'); };
  const result = await handler(form({company_fax:'555-0100'}));
  assert.equal(result.statusCode,302);
});


test('silently discards high-confidence randomized bot submissions before Airtable', async () => {
  global.fetch = async () => { throw new Error('fetch should not be called'); };
  const result = await handler(form({
    full_name:'MHqulkvoInEUuvFPyRCIB',
    title_position:'TEpYfSFNmYcYcXAQTVGM',
    organization_company:'Phpujbir LLC',
    country_jurisdiction:'Antigua & Barbuda',
    interest:['Strategic Sessions','Partnerships / Collaborations','Advisory Opportunities','EXODUS Membership','Investment Opportunities','Other']
  }));
  assert.equal(result.statusCode,302);
});

test('does not block a legitimate applicant who selects every participation option', async () => {
  let posts=0;
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return jsonResponse({success:true});
    if (options.method === 'POST') { posts++; return jsonResponse({records:[{id:'recLegit'}]}); }
    return jsonResponse({records:[]});
  };
  const result = await handler(form({
    full_name:'Jane Executive',
    title_position:'Managing Director',
    organization_company:'Caribbean Development Partners',
    country_jurisdiction:'Antigua & Barbuda',
    interest:['Strategic Sessions','Partnerships / Collaborations','Advisory Opportunities','EXODUS Membership','Investment Opportunities','Other']
  }));
  assert.equal(result.statusCode,302);
  assert.equal(posts,1);
});

test('TCI blocks missing Turnstile response before Airtable',async()=>{
 process.env.TURNSTILE_SECRET_KEY='test-turnstile-key';
 global.fetch=async()=>{throw Error('should not fetch')};
 const r=await handler(form({session_jurisdiction:'Turks and Caicos Islands','cf-turnstile-response':''}));
 assert.equal(r.statusCode,400);
});
test('TCI blocks missing bot protection configuration closed',async()=>{
 delete process.env.TURNSTILE_SECRET_KEY;
 global.fetch=async()=>{throw Error('should not fetch')};
 const r=await handler(form({session_jurisdiction:'Turks and Caicos Islands'}));
 assert.equal(r.statusCode,503);
});

test('returning TCI verification links stay on the preview deployment',async()=>{
 process.env.TURNSTILE_SECRET_KEY='test-turnstile';
 process.env.TBG_REGISTRATION_SIGNING_SECRET='test-signing-secret';
 process.env.RESEND_API_KEY='test-email-key';
 process.env.TBG_VERIFICATION_FROM='Test <test@example.com>';
 process.env.CONTEXT='deploy-preview';
 process.env.URL='https://production.example.com';
 process.env.DEPLOY_PRIME_URL='https://preview.example.com';
 let email;
 global.fetch=async(url,options={})=>{
   const u=String(url);
   if(u.includes('challenges.cloudflare.com'))return jsonResponse({success:true});
   if(u.includes('api.resend.com')){email=JSON.parse(options.body);return jsonResponse({id:'test-send'});}
   if(options.method==='POST')return jsonResponse({records:[{id:'recTest'}]});
   if(u.includes('Executive%20Applications')&&!decodeURIComponent(u).includes('DATETIME_DIFF'))return jsonResponse({records:[{fields:{Registered:true}}]});
   return jsonResponse({records:[]});
 };
 try{
  const r=await handler(form({session_jurisdiction:'Turks and Caicos Islands','cf-turnstile-response':'test-token'}));
  assert.match(r.headers.Location,/status=verify-email/);
  assert.match(email.html,/https:\/\/preview\.example\.com\/\.netlify\/functions\/tci-verify/);
  assert.doesNotMatch(email.html,/production\.example\.com/);
 }finally{delete process.env.CONTEXT;delete process.env.DEPLOY_PRIME_URL;delete process.env.URL;}
});
