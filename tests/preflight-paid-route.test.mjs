/**
 * REST /api/preflight/paid: the paid-only preflight route (1.27.1).
 *
 *  - An unpaid caller always gets the 402 payment request (6000 = 0.006
 *    USDC) on its first call, with or without arguments, and the free tier
 *    is never read or used on this route.
 *  - The payment request names /api/preflight/paid as its resource.
 *  - A licence key, partner (unlimited) included, is served with no x402
 *    challenge, no free tier and no charge.
 *  - /api/preflight keeps its free tier: the same unpaid call is served.
 *
 * Run with: node --test tests/preflight-paid-route.test.mjs
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAY_TO = '0x000000000000000000000000000000000000dEaD';

// x402 payer screening is covered by tests/screening.test.mjs.
const { __setScreeningForTests } = await import('../lib/screening.mjs');
__setScreeningForTests(async () => ({ allowed: true, refused: false, unavailable: false, lists: [], cached: false }));

// api/mcp.mjs reads X402_PAY_TO_ADDRESS at load time.
process.env.X402_PAY_TO_ADDRESS = PAY_TO;
delete process.env.CDP_API_KEY_ID;
delete process.env.CDP_API_KEY_SECRET;

const mcp = await import('../api/mcp.mjs');
const { default: mcpHandler, TOOLS, __setX402FacilitatorForTests, __setX402GateForTests, x402PriceForTool } = mcp;
const { default: a2aHandler, introText, A2A_PAID_SKILL_NAMES } = await import('../api/a2a.mjs');
const { default: preflightHandler } = await import('../api/preflight.mjs');
const { default: paidHandler } = await import('../api/preflight/paid.mjs');
const { default: hostingRestHandler } = await import('../api/hosting-advisor.mjs');
const { PREFLIGHT_DEF, PREFLIGHT_PRICE, PREFLIGHT_PRICE_USD, PREFLIGHT_WORST_CASE_COST_USD } = await import('../lib/preflight.mjs');
const { HOSTING_DEF } = await import('../lib/hosting/advisor.mjs');
const { X402_PRICE, x402PriceUsd } = await import('../lib/x402Config.mjs');
const { priceCoversCost } = await import('../lib/pricing.mjs');
const { __resetTelemetryQueueForTests } = await import('../lib/telemetry.mjs');
const { __clearLicenceCachesForTests } = await import('../lib/paymentGate.mjs');

function makeFakeFacilitator({ settle } = {}) {
  return {
    getSupported: async () => ({ kinds: [{ x402Version: 2, network: 'eip155:8453', scheme: 'exact' }] }),
    verify: async () => ({ isValid: true }),
    settle: settle || (async () => ({ success: true, transaction: '0xFAKE_TX', network: 'eip155:8453', payer: '0xPayer' }))
  };
}

beforeEach(() => {
  __setX402FacilitatorForTests(() => makeFakeFacilitator());
  __setX402GateForTests(null);
});

function makeRes() {
  return {
    statusCode: null, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    getHeader(k) { return this.headers[k]; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; },
    send(p) { this.body = p; return this; },
    end(p) { if (p !== undefined) this.body = p; return this; }
  };
}

let ipCounter = 0;
const freshIp = () => `198.19.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

async function mcpCall(name, args, { headers = {}, meta } = {}) {
  const params = { name, arguments: args };
  if (meta) params._meta = meta;
  const res = makeRes();
  await mcpHandler({ method: 'POST', headers: { 'x-forwarded-for': freshIp(), ...headers }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params } }, res);
  await new Promise((r) => setImmediate(r));
  return res;
}

async function a2aCall(skill, args, { headers = {} } = {}) {
  const res = makeRes();
  await a2aHandler({ method: 'POST', headers: { 'x-forwarded-for': freshIp(), ...headers }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'message/send', params: { message: { role: 'user', messageId: 'm-1', parts: [{ kind: 'data', data: { skill, arguments: args } }] } } } }, res);
  return res;
}

async function restCall(handler, url, body, headers = {}) {
  const res = makeRes();
  await handler({ method: 'POST', url, headers: { 'x-forwarded-for': freshIp(), 'content-type': 'application/json', ...headers }, query: {}, body }, res);
  return res;
}

const WALLET = '0x' + 'ab'.repeat(20);
const PREFLIGHT_ARGS = { action: 'pay', target: WALLET, chain: 'base' };
const HOSTING_ARGS = { workload_type: 'web_api', latency_regions: ['eu_central'] };
const ARGS = {
  preflight_check: PREFLIGHT_ARGS,
  hosting_advisor: HOSTING_ARGS,
  get_cve_details: { cve_id: 'CVE-2021-44228' },
  get_threat_actor_profile: { actor_name: 'APT29' }
};

// Offline answers for every upstream the paid tools above can reach.
function worldFetch(seen, licences) {
  return async (url, opts = {}) => {
    const u = String(url);
    const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (u.includes('api.gumroad.com/v2/licenses/verify')) {
      seen.licenceChecks += 1;
      const key = new URLSearchParams(String(opts.body)).get('license_key');
      return json(licences.includes(key) ? { success: true, purchase: {} } : { success: false });
    }
    if (u.includes('agent_telemetry')) {
      seen.telemetry.push(...[].concat(JSON.parse(opts.body)));
      return json(null, 201);
    }
    if (u.includes('free_tier_usage')) { seen.freeTier += 1; return json([]); }
    if (u.includes('sanctioned_wallets?select=updated_at')) return json([{ updated_at: '2026-10-01T00:00:00Z' }]);
    if (u.includes('alchemy')) {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_getCode') return json({ jsonrpc: '2.0', id: body.id, result: '0x' });
      return json({ jsonrpc: '2.0', id: body.id, result: { transfers: [{ blockNum: '0x10', metadata: { blockTimestamp: '2025-01-01T00:00:00.000Z' } }] } });
    }
    if (u.includes('services.nvd.nist.gov')) {
      return json({ vulnerabilities: [{ cve: { id: 'CVE-2021-44228', published: '2021-12-10T10:15:09.143', lastModified: '2024-01-01T00:00:00.000', descriptions: [{ lang: 'en', value: 'Log4Shell.' }], metrics: { cvssMetricV31: [{ cvssData: { baseScore: 10, baseSeverity: 'CRITICAL', vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H' } }] } } }] });
    }
    if (u.includes('mitre/cti')) {
      return json({ objects: [{ type: 'intrusion-set', id: 'intrusion-set--1', name: 'APT29', aliases: ['Cozy Bear'], external_references: [{ source_name: 'mitre-attack', external_id: 'G0016' }] }] });
    }
    return json([]);
  };
}

function withWorld(t, { supabase = true, licences = [], env = {} } = {}) {
  const saved = { fetch: global.fetch, env: { ...process.env } };
  __resetTelemetryQueueForTests();
  __clearLicenceCachesForTests();
  if (supabase) Object.assign(process.env, { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key' });
  else { delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY; }
  Object.assign(process.env, { ALCHEMY_API_KEY: 'test-alchemy', GUMROAD_PRODUCT_ID: 'test-product' }, env);
  const seen = { licenceChecks: 0, freeTier: 0, telemetry: [], x402: 0 };
  global.fetch = worldFetch(seen, licences);
  t.after(() => {
    global.fetch = saved.fetch;
    for (const k of Object.keys(process.env)) if (!(k in saved.env)) delete process.env[k];
    Object.assign(process.env, saved.env);
    __setX402GateForTests(null);
    __clearLicenceCachesForTests();
  });
  return seen;
}


const LICENCE = ['TEST', 'LICENCE', String(Date.now() % 1e6)].join('-');
const PARTNER = ['TEST', 'PARTNER', 'UNLIMITED', String(Date.now() % 1e6)].join('-');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('paid route: an unpaid call with arguments gets 402 for 6000 and never touches the free tier', async (t) => {
  const seen = withWorld(t);
  const res = await restCall(paidHandler, '/api/preflight/paid', PREFLIGHT_ARGS);
  assert.equal(res.statusCode, 402, JSON.stringify(res.body).slice(0, 300));
  assert.ok(res.headers['PAYMENT-REQUIRED'], 'PAYMENT-REQUIRED header set');
  assert.equal(res.body.accepts[0].amount, '6000');
  assert.equal(res.body.accepts[0].payTo, PAY_TO);
  assert.match(String(res.body.resource && res.body.resource.url), /\/api\/preflight\/paid$/);
  assert.equal(seen.freeTier, 0, 'the free tier was never read or written');
});

test('paid route: an unpaid call with no body and a GET with no query also get the 402', async (t) => {
  const seen = withWorld(t);
  const post = await restCall(paidHandler, '/api/preflight/paid', undefined);
  assert.equal(post.statusCode, 402);
  const res = makeRes();
  await paidHandler({ method: 'GET', url: '/api/preflight/paid', headers: { 'x-forwarded-for': freshIp() }, query: {} }, res);
  assert.equal(res.statusCode, 402);
  assert.equal(seen.freeTier, 0);
});

test('paid route: a caller sending X-Free-Tier: 1 still gets the 402', async (t) => {
  const seen = withWorld(t);
  const res = await restCall(paidHandler, '/api/preflight/paid', PREFLIGHT_ARGS, { 'x-free-tier': '1' });
  assert.equal(res.statusCode, 402);
  assert.equal(seen.freeTier, 0);
});

for (const [label, key] of [['a licence key', LICENCE], ['a partner (unlimited) licence key', PARTNER]]) {
  test(`paid route: ${label} is served with no x402 challenge, no free tier and no charge`, async (t) => {
    const seen = withWorld(t, { licences: [LICENCE, PARTNER], env: { PG1_PARTNER_LICENCE_HASHES: sha256(PARTNER) } });
    __setX402GateForTests(async () => { seen.x402 += 1; return { authorized: false, paymentRequired: { x402Version: 2, error: 'Payment required', accepts: [] } }; });
    for (let i = 0; i < 7; i++) {
      const res = await restCall(paidHandler, '/api/preflight/paid', PREFLIGHT_ARGS, { 'x-api-key': key });
      assert.equal(res.statusCode, 200, JSON.stringify(res.body).slice(0, 300));
      assert.equal(res.headers['PAYMENT-REQUIRED'], undefined);
      assert.equal(res.headers['PAYMENT-RESPONSE'], undefined);
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.x402, 0, 'no x402 gate ran');
    assert.equal(seen.freeTier, 0, 'the free tier was never read or written');
    assert.equal(seen.telemetry.filter((r) => r.event_type === 'settlement').length, 0, 'nothing was charged');
  });
}

test('paid route: a paid call settles 0.006 and returns the signed result', async (t) => {
  const seen = withWorld(t);
  const unpaid = await restCall(paidHandler, '/api/preflight/paid', PREFLIGHT_ARGS);
  const accepted = unpaid.body.accepts[0];
  const payment = { x402Version: 2, accepted, payload: { signature: '0xsig', authorization: { from: '0x' + '11'.repeat(20), to: accepted.payTo, value: accepted.amount } } };
  const sig = Buffer.from(JSON.stringify(payment)).toString('base64');
  const paid = await restCall(paidHandler, '/api/preflight/paid', PREFLIGHT_ARGS, { 'payment-signature': sig });
  assert.equal(paid.statusCode, 200, JSON.stringify(paid.body).slice(0, 300));
  assert.ok(paid.headers['PAYMENT-RESPONSE'], 'payment response header set');
  await new Promise((r) => setTimeout(r, 20));
  const settlement = seen.telemetry.find((r) => r.event_type === 'settlement');
  assert.ok(settlement, 'a settlement row');
  assert.equal(settlement.status, 'settled');
  assert.equal(Number(settlement.amount_usd), 0.006);
  assert.equal(seen.freeTier, 0);
});

test('control: /api/preflight keeps its free tier, so the same unpaid call is served there', async (t) => {
  const seen = withWorld(t);
  const res = await restCall(preflightHandler, '/api/preflight', PREFLIGHT_ARGS);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body).slice(0, 300));
  assert.ok(seen.freeTier > 0, 'the free tier was used');
});
