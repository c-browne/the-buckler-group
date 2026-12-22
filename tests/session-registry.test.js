// Session registry and multi-jurisdiction registration regression tests. All data is synthetic;
// Airtable, Turnstile and email providers are mocked, so no records or emails are created.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.AIRTABLE_TOKEN = 'test-token';
process.env.AIRTABLE_BASE_ID = 'appLvJsO1Q8w5lLnP';
process.env.AIRTABLE_APPLICATIONS_TABLE = 'Executive Applications';
process.env.AIRTABLE_ORGANIZATIONS_TABLE = 'Organizations';
process.env.TURNSTILE_SECRET_KEY = 'test-turnstile';

const registry = require('../shared/session-registry.js');
const { handler } = require('../netlify/functions/_shared/application-handler.cjs');

const ROOT = path.join(__dirname, '..');
const CANADA_ID = 'recVD7yMAap2T3Cu7';
const HOST = 'thebucklergroup.com';

function form(overrides = {}, headers = {}) {
  const values = {
    full_name: 'Synthetic Applicant', email_address: 'synthetic.applicant@example.test', title_position: 'Director',
    organization_company: 'Synthetic Holdings', country_jurisdiction: 'Canada',
    stakeholder_category: 'Institutional Investor', primary_area_of_interest: 'Investment & Capital Markets',
    interest: ['Strategic Sessions'], code_of_conduct_accepted: 'yes', code_of_conduct_version: '2026-09-16.1',
    confirmation: 'yes', form_started_at: String(Date.now() - 5000), session_client: '1', 'cf-turnstile-response':'test-token', ...overrides
  };
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) body.append(key === 'interest' ? 'interest[]' : key, item);
  }
  return { httpMethod: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', host: HOST, ...headers }, body: body.toString() };
}
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function mockAirtable() {
  const state = { created: null, posts: 0 };
  global.fetch = async (url, options = {}) => {
    if (String(url).includes('challenges.cloudflare.com')) return reply({ success: true,hostname:'thebucklergroup.com',action:'strategic_session_application' });
    if (options.method === 'POST') { state.posts++; state.created = JSON.parse(options.body).records[0].fields; return reply({ records: [{ id: 'recSynthetic' }] }); }
    return reply({ records: [] });
  };
  return state;
}
const noFetch = () => { global.fetch = async () => { throw new Error('fetch must not be called'); }; };

function homepageSlugs() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  return [...html.matchAll(/participation\?jurisdiction=([a-z0-9-]+)/g)].map(m => m[1]);
}

test('every homepage calendar link resolves to an open session, and every open session is linked', () => {
  const slugs = homepageSlugs();
  assert.ok(slugs.length === 8);
  for (const slug of slugs) {
    const session = registry.find(slug);
    assert.ok(session, `unknown homepage session ${slug}`);
    assert.equal(session.status, 'open', `${slug} is linked but not open`);
  }
  for (const session of registry.offered()) assert.ok(slugs.includes(session.slug), `${session.slug} is open but not linked`);
});

test('Curaçao stays withdrawn and historical session names still resolve', () => {
  assert.equal(registry.find('Curaçao').status, 'withdrawn');
  assert.equal(registry.resolveAccepting('curacao'), null);
  assert.equal(registry.resolveAccepting('Turks & Caicos Islands').name, 'Turks and Caicos Islands');
  assert.equal(registry.resolveAccepting('turks-caicos').name, 'Turks and Caicos Islands');
  for (const name of ['Guyana', 'Grenada', 'Turks and Caicos Islands', 'Dominican Republic']) assert.equal(registry.find(name).name, name);
});

for (const session of registry.offered()) {
  test(`offered session ${session.label}: Canada applicant is accepted with separate country and session`, async () => {
    for (const field of [{ session_jurisdiction: session.name }, { session_jurisdiction: session.label }, { session_slug: session.slug }]) {
      const state = mockAirtable();
      const result = await handler(form(field));
      assert.equal(result.statusCode, 302, JSON.stringify(field) + ' ' + result.body);
      assert.equal(state.created['Session Jurisdiction'], session.name);
      assert.equal(state.created['Campaign'], 'strategic-sessions-2027');
      assert.deepEqual(state.created['Country / Jurisdiction'], [CANADA_ID]);
      assert.equal(state.posts, 1);
    }
  });
}

test('reported case: Jamaica November 19 2027 session with Canada applicant via the enhanced form', async () => {
  const state = mockAirtable();
  const result = await handler(form({ session_jurisdiction: 'Jamaica', session_slug: 'jamaica' }, { accept: 'application/json', 'x-tbg-submit': 'fetch' }));
  assert.equal(result.statusCode, 200);
  assert.deepEqual(JSON.parse(result.body), { ok: true, redirect: '/thank-you/' });
  assert.equal(state.created['Session Jurisdiction'], 'Jamaica');
  assert.deepEqual(state.created['Country / Jurisdiction'], [CANADA_ID]);
  assert.equal(registry.find('jamaica').dateLabel, 'November 19, 2027');
});

test('missing session submits a general application without a Session Jurisdiction', async () => {
  const state = mockAirtable();
  const result = await handler(form({ session_jurisdiction: '' }));
  assert.equal(result.statusCode, 302);
  assert.equal('Session Jurisdiction' in state.created, false);
});

test('invalid and withdrawn sessions are rejected before any Airtable call', async () => {
  for (const value of ['Atlantis', 'Curaçao', 'curacao']) {
    noFetch();
    const result = await handler(form({ session_jurisdiction: value }));
    assert.equal(result.statusCode, 400);
    assert.equal(JSON.parse(result.body).field, 'session_jurisdiction');
  }
});

test('native no-JS submission takes the session from the same-origin participation URL', async () => {
  const state = mockAirtable();
  const noJs = { session_client: undefined, form_started_at: undefined };
  const result = await handler(form(noJs, { referer: `https://${HOST}/participation?jurisdiction=jamaica` }));
  assert.equal(result.statusCode, 302);
  assert.equal(state.created['Session Jurisdiction'], 'Jamaica');

  mockAirtable();
  const foreign = mockAirtable();
  await handler(form(noJs, { referer: 'https://elsewhere.example/participation?jurisdiction=jamaica' }));
  assert.equal('Session Jurisdiction' in foreign.created, false);

  noFetch();
  const withdrawn = await handler(form(noJs, { referer: `https://${HOST}/participation?jurisdiction=curacao`, accept: 'text/html,application/xhtml+xml' }));
  assert.equal(withdrawn.statusCode, 400);
  assert.match(withdrawn.headers['Content-Type'], /text\/html/);
});

test('page script submissions skip the referer fallback (general application after a withdrawn link)', async () => {
  const state = mockAirtable();
  const result = await handler(form({ session_jurisdiction: '' }, { referer: `https://${HOST}/participation?jurisdiction=curacao` }));
  assert.equal(result.statusCode, 302);
  assert.equal('Session Jurisdiction' in state.created, false);
});

test('native browser errors render an HTML page, never raw JSON', async () => {
  noFetch();
  const result = await handler(form({ session_jurisdiction: 'Atlantis<script>' }, { accept: 'text/html,*/*', referer: `https://${HOST}/participation?jurisdiction=jamaica` }));
  assert.equal(result.statusCode, 400);
  assert.match(result.headers['Content-Type'], /text\/html/);
  assert.doesNotMatch(result.body, /^\s*\{/);
  assert.doesNotMatch(result.body, /<script>/);
  assert.match(result.body, /href="\/participation\?jurisdiction=jamaica"/);
});

test('enhanced form receives JSON errors with the field for inline display', async () => {
  noFetch();
  const result = await handler(form({ email_address: 'not-an-email' }, { accept: 'application/json', 'x-tbg-submit': 'fetch' }));
  assert.equal(result.statusCode, 400);
  assert.equal(JSON.parse(result.body).field, 'email_address');
});

test('TCI given by display label still requires Turnstile', async () => {
  process.env.TURNSTILE_SECRET_KEY = 'test-turnstile';
  noFetch();
  const result = await handler(form({ session_jurisdiction: 'Turks & Caicos Islands', 'cf-turnstile-response':'' }));
  assert.equal(result.statusCode, 400);
  assert.match(JSON.parse(result.body).error, /security verification/i);
  process.env.TURNSTILE_SECRET_KEY='test-turnstile';
});

test('Airtable quota exhaustion returns a graceful 502 without logging personal data', async () => {
  const lines = []; const original = console.error;
  console.error = (...args) => lines.push(JSON.stringify(args));
  global.fetch = async (url, options = {}) => String(url).includes('challenges.cloudflare.com')
    ? reply({success:true,hostname:'thebucklergroup.com',action:'strategic_session_application'}) : options.method === 'POST'
    ? reply({ errors: [{ error: 'PUBLIC_API_BILLING_LIMIT_EXCEEDED' }] }, 429)
    : reply({ errors: [{ error: 'PUBLIC_API_BILLING_LIMIT_EXCEEDED' }] }, 429);
  try {
    const result = await handler(form({ session_jurisdiction: 'Jamaica' }, { accept: 'application/json', 'x-tbg-submit': 'fetch' }));
    assert.equal(result.statusCode, 502);
    assert.match(JSON.parse(result.body).error, /could not save/i);
    assert.ok(!lines.join('\n').includes('synthetic.applicant@example.test'));
  } finally { console.error = original; }
});

test('participation page uses the shared registry and its fields match the backend', () => {
  const html = fs.readFileSync(path.join(ROOT, 'participation.html'), 'utf8');
  assert.match(html, /<script src="\/shared\/session-registry\.js"><\/script>/);
  assert.doesNotMatch(html, /const sessions=\{/);
  for (const name of ['session_jurisdiction', 'session_slug', 'session_client', 'country_jurisdiction', 'full_name', 'email_address', 'title_position', 'organization_company', 'stakeholder_category', 'primary_area_of_interest', 'interest[]', 'code_of_conduct_accepted', 'code_of_conduct_version', 'confirmation', 'form_started_at']) {
    assert.ok(html.includes(`name="${name}"`), `missing form field ${name}`);
  }
  // Every applicant country option must map to an Airtable Jurisdictions record.
  const select = html.slice(html.indexOf('name="country_jurisdiction"'), html.indexOf('</select>', html.indexOf('name="country_jurisdiction"')));
  const options = [...select.matchAll(/<option>([^<]+)<\/option>/g)].map(m => m[1].replace(/&amp;/g, '&'));
  assert.ok(options.length > 5);
  for (const option of options) {
    const { validate } = require('../netlify/functions/_shared/application-handler.cjs')._test;
    const error = validate({ full_name: 'a', email_address: 'a@b.co', title_position: 'a', organization_company: 'a', country_jurisdiction: option, stakeholder_category: 'Institutional Investor', primary_area_of_interest: 'Hospitality & Tourism', interest: 'Strategic Sessions' });
    assert.equal(error, null, `country option ${option} is rejected`);
  }
});

test('The eight retained or newly approved session dates match the chronological website calendar', () => {
  const expected = [
    ['st-vincent','2027-02-19'],['belize','2027-03-12'],
    ['suriname','2027-04-16'],['saint-lucia','2027-05-21'],
    ['barbados','2027-08-27'],['dominican-republic','2027-09-17'],
    ['bahamas','2027-10-15'],['jamaica','2027-11-19']
  ];
  assert.deepEqual(registry.offered().map(s=>[s.slug,s.date]),expected);
  assert.deepEqual(homepageSlugs(),expected.map(([slug])=>slug));
  const html = fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
  const calendar = html.slice(html.indexOf('2027 Jurisdiction Calendar'),html.indexOf('id="exodus"'));
  assert.deepEqual([...calendar.matchAll(/datetime="(2027-\d{2}-\d{2})"/g)].map(m=>m[1]),expected.map(([,date])=>date));
  assert.doesNotMatch(calendar,/inward mission|January|\bJan\b/i);
});
test('duplicate prevention is scoped to the selected session, not all requests by that email', async () => {
  let formula = '';
  global.fetch = async (url,options={}) => {
    if(String(url).includes('challenges.cloudflare.com'))return reply({success:true,hostname:'thebucklergroup.com',action:'strategic_session_application'});
    if(options.method==='POST') return reply({records:[{id:'recSynthetic'}]});
    if(String(url).includes('Executive%20Applications')) formula = new URL(url).searchParams.get('filterByFormula');
    return reply({records:[]});
  };
  const result = await handler(form({session_slug:'belize'}));
  assert.equal(result.statusCode,302);
  assert.ok(formula.includes("({Session Jurisdiction}&'')='Belize'"));
});
