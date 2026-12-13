// Server logs must not carry respondent personal data. All values below are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');

const SYNTHETIC = {
  email: 'synthetic.respondent@example.test',
  name: 'Synthetic Respondent',
  organization: 'Synthetic Holdings',
};

function captureConsole() {
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  for (const level of Object.keys(original)) {
    console[level] = (...args) => lines.push(args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' '));
  }
  return { lines, restore: () => Object.assign(console, original) };
}

function assertNoPersonalData(lines) {
  const output = lines.join('\n');
  for (const value of Object.values(SYNTHETIC)) assert.ok(!output.includes(value), `log contains "${value}"`);
  assert.ok(!/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(output), 'log contains an email address');
}

function withFetch(impl, fn) {
  const original = global.fetch;
  global.fetch = impl;
  return fn().finally(() => { global.fetch = original; });
}

const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

process.env.AIRTABLE_TOKEN = 'test-token';
process.env.AIRTABLE_BASE_ID = 'appLvJsO1Q8w5lLnP';

const assessment = require('../netlify/functions/assessment');

function debriefEvent() {
  return {
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      full_name: SYNTHETIC.name,
      email_address: SYNTHETIC.email,
      organization: SYNTHETIC.organization,
      attendance_status: 'Attended live',
      permission_to_follow_up: 'Yes',
    }),
  };
}

test('Executive Debrief success log omits respondent email and name', async () => {
  const c = captureConsole();
  try {
    const res = await withFetch(async () => reply({ records: [{ id: 'recSynthetic001' }] }), () => assessment.handler(debriefEvent()));
    assert.equal(res.statusCode, 200);
    assert.equal(JSON.parse(res.body).recordId, 'recSynthetic001');
  } finally { c.restore(); }
  assert.ok(c.lines.some((l) => l.includes('Executive Debrief submitted successfully') && l.includes('recSynthetic001')));
  assertNoPersonalData(c.lines);
});

test('Executive Debrief Airtable failure log keeps only the error code', async () => {
  const c = captureConsole();
  try {
    const providerError = { error: { type: 'INVALID_VALUE_FOR_COLUMN', message: `Field "Email Address" cannot accept "${SYNTHETIC.email}" from ${SYNTHETIC.name}` } };
    const res = await withFetch(async () => reply(providerError, 422), () => assessment.handler(debriefEvent()));
    assert.equal(res.statusCode, 422);
  } finally { c.restore(); }
  assert.ok(c.lines.some((l) => l.includes('INVALID_VALUE_FOR_COLUMN')));
  assertNoPersonalData(c.lines);
});

test('Executive Debrief unexpected error log is redacted', async () => {
  const c = captureConsole();
  try {
    const res = await withFetch(async () => { throw new Error(`Socket closed while sending "${SYNTHETIC.name}" <${SYNTHETIC.email}>`); }, () => assessment.handler(debriefEvent()));
    assert.equal(res.statusCode, 500);
  } finally { c.restore(); }
  assert.ok(c.lines.some((l) => l.includes('Executive Debrief function error')));
  assertNoPersonalData(c.lines);
});

test('redaction helpers', () => {
  const { redactPersonalData, safeAirtableErrorType } = assessment._test;
  assert.equal(redactPersonalData(`x ${SYNTHETIC.email} y`), 'x [email] y');
  assert.equal(safeAirtableErrorType({ error: { type: 'ROW_DOES_NOT_EXIST' } }), 'ROW_DOES_NOT_EXIST');
  assert.equal(safeAirtableErrorType({ error: 'NOT_FOUND' }), 'NOT_FOUND');
  assert.equal(safeAirtableErrorType({ error: { type: SYNTHETIC.email } }), 'UNKNOWN');
});

const grenada = require('../netlify/functions/grenada-survey');

function surveyEvent() {
  const body = new URLSearchParams({
    full_name: SYNTHETIC.name, email_address: SYNTHETIC.email, organization: SYNTHETIC.organization,
    title_position: 'Synthetic Director', current_objective: 'Synthetic objective',
    defined_opportunity: 'Yes — early-stage', action_horizon: '3–6 months', decision_authority: 'Yes',
    ces_interest: 'Not at this time', session_relevance: 'Relevant', permission_follow_up: 'yes',
    form_started_at: String(Date.now() - 10000),
  });
  return { httpMethod: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() };
}

test('Grenada survey Airtable failure log omits provider detail', async () => {
  const c = captureConsole();
  try {
    const res = await withFetch(async (url, opts) => {
      if (!opts || opts.method !== 'POST') return reply({ records: [] });
      return reply({ error: { type: 'INVALID_MULTIPLE_CHOICE_OPTIONS', message: `Insufficient permissions to create "${SYNTHETIC.organization}" for ${SYNTHETIC.email}` } }, 422);
    }, () => grenada.handler(surveyEvent()));
    assert.equal(res.statusCode, 502);
  } finally { c.restore(); }
  assert.ok(c.lines.some((l) => l.includes('INVALID_MULTIPLE_CHOICE_OPTIONS')));
  assertNoPersonalData(c.lines);
});

test('Grenada survey network failure log omits error message', async () => {
  const c = captureConsole();
  try {
    const res = await withFetch(async (url, opts) => {
      if (!opts || opts.method !== 'POST') return reply({ records: [] });
      throw new Error(`failed for ${SYNTHETIC.email}`);
    }, () => grenada.handler(surveyEvent()));
    assert.equal(res.statusCode, 502);
  } finally { c.restore(); }
  assertNoPersonalData(c.lines);
});

test('Checkout error log keeps Stripe identifiers only', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  class FakeStripe {
    constructor() {
      this.checkout = { sessions: { create: async () => {
        const err = new Error(`Invalid email address: ${SYNTHETIC.email}`);
        Object.assign(err, { type: 'StripeInvalidRequestError', code: 'email_invalid', param: 'customer_email', statusCode: 400, requestId: 'req_synthetic', raw: { message: SYNTHETIC.name } });
        throw err;
      } } };
    }
  }
  Module._load = function (request, ...args) {
    return request === 'stripe' ? FakeStripe : originalLoad.call(this, request, ...args);
  };
  const checkoutPath = require.resolve('../netlify/functions/create-executive-session-checkout');
  delete require.cache[checkoutPath];
  process.env.STRIPE_SECRET_KEY = 'sk_test_synthetic';
  process.env.STRIPE_PRICE_EXECUTIVE_SESSION = 'price_synthetic';
  const c = captureConsole();
  try {
    const { handler } = require(checkoutPath);
    const res = await handler({ httpMethod: 'POST', body: JSON.stringify({ jurisdiction: 'grenada' }) });
    assert.equal(res.statusCode, 500);
  } finally {
    c.restore();
    delete require.cache[checkoutPath];
    Module._load = originalLoad;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_PRICE_EXECUTIVE_SESSION;
  }
  assert.ok(c.lines.some((l) => l.includes('req_synthetic') && l.includes('email_invalid')));
  assertNoPersonalData(c.lines);
});
