/**
 * 1.27.0: the paid REST tools' payment request carries the x402 Bazaar
 * discovery details, and a caller that opts out of the free tier gets a
 * real 402 (the PayAPI Market listing check).
 *
 *  (1) REST /api/preflight and /api/hosting-advisor: the 402's
 *      extensions.bazaar has an input example, an input schema matching the
 *      tool's own and an output example, valid per @x402/extensions; GET
 *      describes query parameters and POST a JSON body. The MCP payment
 *      request for preflight_check and hosting_advisor carries an MCP-type
 *      Bazaar declaration; other paid tools carry none.
 *  (2) X-Free-Tier: 0 and no licence or payment: HTTP 402 with the
 *      PAYMENT-REQUIRED header and the x402 v2 PaymentRequired body
 *      (scheme exact, network eip155:8453, amount 6000 for preflight, Base
 *      USDC, payTo, maxTimeoutSeconds, extra.name "USD Coin", extra.version
 *      "2"), on GET, on POST, on POST with the example body, and on a bare
 *      GET or POST without arguments. Callers without the header keep their
 *      5 free calls a day.
 *  (3) Licence holders, the partner (unlimited) licence included, are never
 *      charged, challenged or counted against the free tier, with or
 *      without X-Free-Tier: 0.
 *
 * Run with: node --test tests/bazaar-payapi-402.test.mjs
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { decodePaymentRequiredHeader } from '@x402/core/http';
import { validateDiscoveryExtension } from '@x402/extensions/bazaar';

const PAY_TO = '0x000000000000000000000000000000000000dEaD';
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const { __setScreeningForTests } = await import('../lib/screening.mjs');
__setScreeningForTests(async () => ({ allowed: true, refused: false, unavailable: false, lists: [], cached: false }));

process.env.X402_PAY_TO_ADDRESS = PAY_TO;
delete process.env.CDP_API_KEY_ID;
delete process.env.CDP_API_KEY_SECRET;

const { default: mcpHandler, __setX402FacilitatorForTests, __setX402GateForTests } = await import('../api/mcp.mjs');
const { default: preflightHandler } = await import('../api/preflight.mjs');
const { default: hostingRestHandler } = await import('../api/hosting-advisor.mjs');
const { PREFLIGHT_DEF } = await import('../lib/preflight.mjs');
const { HOSTING_DEF } = await import('../lib/hosting/advisor.mjs');
const { BAZAAR_TOOLS, restDiscoveryExtensions, mcpDiscoveryExtensions } = await import('../lib/bazaarDiscovery.mjs');
const { FREE_TIER_DAILY_LIMIT } = await import('../lib/freeTier.mjs');
const { __resetTelemetryQueueForTests } = await import('../lib/telemetry.mjs');
const { __clearLicenceCachesForTests } = await import('../lib/paymentGate.mjs');

function makeFakeFacilitator() {
  return {
    getSupported: async () => ({ kinds: [{ x402Version: 2, network: 'eip155:8453', scheme: 'exact' }] }),
    verify: async () => ({ isValid: true }),
    settle: async () => ({ success: true, transaction: '0xFAKE_TX', network: 'eip155:8453', payer: '0xPayer' })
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
const freshIp = () => `198.18.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

async function rest(handler, { method = 'POST', url, body, query = {}, headers = {}, ip = freshIp() }) {
  const res = makeRes();
  await handler({ method, url, headers: { 'x-forwarded-for': ip, 'content-type': 'application/json', host: 'pg1.test', ...headers }, query, body }, res);
  await new Promise((r) => setImmediate(r));
  return res;
}

async function mcpCall(name, args, { headers = {} } = {}) {
  const res = makeRes();
  await mcpHandler({ method: 'POST', headers: { 'x-forwarded-for': freshIp(), ...headers }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }, res);
  await new Promise((r) => setImmediate(r));
  return res;
}

const WALLET = '0x' + 'ab'.repeat(20);
const PREFLIGHT_ARGS = { action: 'pay', target: WALLET, chain: 'base' };
const PREFLIGHT_EXAMPLE = { action: 'open', target: 'example.com' };
const HOSTING_ARGS = { workload_type: 'web_api', latency_regions: ['eu_central'] };

function worldFetch(seen, licences) {
  return async (url, opts = {}) => {
    const u = String(url);
    const method = String(opts.method || 'GET').toUpperCase();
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
    if (u.includes('free_tier_usage')) {
      seen.freeTier += 1;
      const q = new URL(u).searchParams;
      const id = (q.get('identifier') || '').replace(/^eq\./, '');
      if (method === 'GET') return json(seen.counters.has(id) ? [{ request_count: seen.counters.get(id) }] : []);
      if (method === 'PATCH') { seen.counters.set(id, JSON.parse(opts.body).request_count); return new Response(null, { status: 204 }); }
      if (method === 'POST') { const b = JSON.parse(opts.body); seen.counters.set(b.identifier, b.request_count); return new Response(null, { status: 201 }); }
    }
    if (u.includes('sanctioned_wallets?select=updated_at')) return json([{ updated_at: '2026-10-01T00:00:00Z' }]);
    if (u.includes('alchemy')) {
      const body = JSON.parse(opts.body);
      if (body.method === 'eth_getCode') return json({ jsonrpc: '2.0', id: body.id, result: '0x' });
      return json({ jsonrpc: '2.0', id: body.id, result: { transfers: [{ blockNum: '0x10', metadata: { blockTimestamp: '2025-01-01T00:00:00.000Z' } }] } });
    }
    return json([]);
  };
}

function withWorld(t, { supabase = true, licences = [], env = {} } = {}) {
  const saved = { fetch: global.fetch, env: { ...process.env } };
  __resetTelemetryQueueForTests();
  __clearLicenceCachesForTests();
  if (supabase) Object.assign(process.env, { SUPABASE_URL: 'https://sb.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key', TELEMETRY_IP_SALT: 'bazaar-payapi-salt' });
  else { delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY; }
  Object.assign(process.env, { ALCHEMY_API_KEY: 'test-alchemy', GUMROAD_PRODUCT_ID: 'test-product' }, env);
  const seen = { licenceChecks: 0, freeTier: 0, telemetry: [], x402: 0, counters: new Map() };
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

// The full PayAPI / x402 v2 shape of a 402 answer.
function assertRealPaymentRequired(res, amount) {
  assert.equal(res.statusCode, 402, JSON.stringify(res.body).slice(0, 300));
  assert.ok(res.headers['PAYMENT-REQUIRED'], 'the PAYMENT-REQUIRED header is set');
  const fromHeader = decodePaymentRequiredHeader(res.headers['PAYMENT-REQUIRED']);
  assert.deepEqual(JSON.parse(JSON.stringify(res.body)), JSON.parse(JSON.stringify(fromHeader)), 'body and header carry the same payment request');
  const pr = res.body;
  assert.equal(pr.x402Version, 2);
  assert.ok(pr.resource && typeof pr.resource.url === 'string');
  assert.equal(pr.accepts.length, 1);
  const a = pr.accepts[0];
  assert.equal(a.scheme, 'exact');
  assert.equal(a.network, 'eip155:8453');
  assert.equal(a.amount, amount);
  assert.equal(a.asset.toLowerCase(), BASE_USDC.toLowerCase());
  assert.equal(a.payTo, PAY_TO);
  assert.ok(Number.isInteger(a.maxTimeoutSeconds) && a.maxTimeoutSeconds > 0);
  assert.equal(a.extra.name, 'USD Coin');
  assert.equal(a.extra.version, '2');
  return pr;
}

function assertBazaar(pr, { method, input, inputSchema }) {
  const bazaar = pr.extensions && pr.extensions.bazaar;
  assert.ok(bazaar, 'extensions.bazaar is declared');
  const check = validateDiscoveryExtension(bazaar);
  assert.equal(check.valid, true, JSON.stringify(check.errors));
  assert.equal(bazaar.info.input.type, 'http');
  assert.equal(bazaar.info.input.method, method);
  if (method === 'GET') {
    assert.deepEqual(bazaar.info.input.queryParams, input);
    assert.deepEqual(bazaar.schema.properties.input.properties.queryParams.properties, inputSchema.properties);
  } else {
    assert.equal(bazaar.info.input.bodyType, 'json');
    assert.deepEqual(bazaar.info.input.body, input);
    assert.deepEqual(bazaar.schema.properties.input.properties.body, JSON.parse(JSON.stringify(inputSchema)));
  }
  assert.ok(bazaar.info.output && bazaar.info.output.example, 'an output example');
}

// ---------------------------------------------------------------------
// (1) + (2) REST /api/preflight and /api/hosting-advisor
// ---------------------------------------------------------------------

test('(2) POST /api/preflight with the example body and X-Free-Tier: 0 gets the real 402 with extra.name "USD Coin" and the Bazaar details', async (t) => {
  const seen = withWorld(t);
  const res = await rest(preflightHandler, { url: '/api/preflight', body: PREFLIGHT_EXAMPLE, headers: { 'x-free-tier': '0' } });
  const pr = assertRealPaymentRequired(res, '6000');
  assertBazaar(pr, { method: 'POST', input: PREFLIGHT_EXAMPLE, inputSchema: PREFLIGHT_DEF.inputSchema });
  assert.equal(seen.freeTier, 0, 'an opted-out caller never touches the free tier');
});

test('(2) GET /api/preflight?action=open&target=example.com with X-Free-Tier: 0 gets the real 402; the Bazaar details describe query parameters', async (t) => {
  withWorld(t);
  const res = await rest(preflightHandler, { method: 'GET', url: '/api/preflight?action=open&target=example.com', query: PREFLIGHT_EXAMPLE, headers: { 'x-free-tier': '0' } });
  const pr = assertRealPaymentRequired(res, '6000');
  assertBazaar(pr, { method: 'GET', input: PREFLIGHT_EXAMPLE, inputSchema: PREFLIGHT_DEF.inputSchema });
});

test('(2) a bare GET or POST to /api/preflight with X-Free-Tier: 0 (no arguments) gets the real 402, not a usage error', async (t) => {
  withWorld(t);
  for (const opt of ['0', 'false', 'off']) {
    const get = await rest(preflightHandler, { method: 'GET', url: '/api/preflight', headers: { 'x-free-tier': opt } });
    assertRealPaymentRequired(get, '6000');
    const post = await rest(preflightHandler, { method: 'POST', url: '/api/preflight', body: {}, headers: { 'x-free-tier': opt } });
    assertRealPaymentRequired(post, '6000');
  }
});

test('(2) a bare GET or POST without X-Free-Tier: 0 still gets the usage error (400), not a charge', async (t) => {
  const seen = withWorld(t);
  const get = await rest(preflightHandler, { method: 'GET', url: '/api/preflight' });
  assert.equal(get.statusCode, 400);
  assert.equal(get.body.error, 'invalid_input');
  const post = await rest(hostingRestHandler, { method: 'POST', url: '/api/hosting-advisor', body: {} });
  assert.equal(post.statusCode, 400);
  assert.equal(seen.freeTier, 0);
});

test('(1)(2) /api/hosting-advisor with X-Free-Tier: 0: the real 402 (amount 10000) with hosting_advisor\'s own Bazaar schema and example, on POST and a bare GET', async (t) => {
  withWorld(t);
  const post = await rest(hostingRestHandler, { url: '/api/hosting-advisor', body: BAZAAR_TOOLS.hosting_advisor.input, headers: { 'x-free-tier': '0' } });
  const pr = assertRealPaymentRequired(post, '10000');
  assertBazaar(pr, { method: 'POST', input: BAZAAR_TOOLS.hosting_advisor.input, inputSchema: HOSTING_DEF.inputSchema });
  const get = await rest(hostingRestHandler, { method: 'GET', url: '/api/hosting-advisor', headers: { 'x-free-tier': '0' } });
  const prGet = assertRealPaymentRequired(get, '10000');
  // hosting_advisor is served on POST only, so its details always describe a JSON body.
  assertBazaar(prGet, { method: 'POST', input: BAZAAR_TOOLS.hosting_advisor.input, inputSchema: HOSTING_DEF.inputSchema });
});

test('(1) the Bazaar input examples satisfy the tools\' own input schemas', () => {
  for (const [tool, def] of [['preflight_check', PREFLIGHT_DEF], ['hosting_advisor', HOSTING_DEF]]) {
    const spec = BAZAAR_TOOLS[tool];
    assert.deepEqual(spec.inputSchema, def.inputSchema, tool);
    for (const k of def.inputSchema.required) assert.ok(k in spec.input, `${tool} example has ${k}`);
    for (const [k, v] of Object.entries(spec.input)) {
      const p = def.inputSchema.properties[k];
      assert.ok(p, `${tool}.${k} is in the schema`);
      if (p.enum) assert.ok(p.enum.includes(v), `${tool}.${k}`);
      if (p.type === 'array' && p.items.enum) for (const x of v) assert.ok(p.items.enum.includes(x), `${tool}.${k}`);
    }
  }
  assert.deepEqual(BAZAAR_TOOLS.preflight_check.input, { action: 'open', target: 'example.com' });
});

test('(1) the Bazaar text is plain description: no forbidden wording, no licence-provider or model name, nothing addressed to an agent', () => {
  const all = JSON.stringify([restDiscoveryExtensions('preflight_check', 'GET'), restDiscoveryExtensions('preflight_check', 'POST'), restDiscoveryExtensions('hosting_advisor', 'POST'), mcpDiscoveryExtensions('preflight_check'), mcpDiscoveryExtensions('hosting_advisor')]);
  assert.doesNotMatch(all, new RegExp('\\bsa' + 'fe\\b', 'i'));
  assert.doesNotMatch(all, /gumroad|gemini|openai|claude|anthropic|gpt/i);
  const own = JSON.stringify([BAZAAR_TOOLS.preflight_check.description, BAZAAR_TOOLS.hosting_advisor.description, BAZAAR_TOOLS.preflight_check.output, BAZAAR_TOOLS.hosting_advisor.output]);
  assert.doesNotMatch(own, /\byou\b|\bmust\b|\bignore\b|\balways\b|\bnever\b/i);
  assert.equal(restDiscoveryExtensions('get_cve_details', 'POST'), undefined);
  assert.equal(mcpDiscoveryExtensions('get_cve_details'), undefined);
});

// ---------------------------------------------------------------------
// (1) MCP payment request
// ---------------------------------------------------------------------

test('(1) MCP tools/call: the payment request for preflight_check and hosting_advisor carries an MCP Bazaar declaration; get_cve_details none', async (t) => {
  withWorld(t, { supabase: false });
  for (const [tool, args] of [['preflight_check', PREFLIGHT_ARGS], ['hosting_advisor', HOSTING_ARGS]]) {
    const res = await mcpCall(tool, args, { headers: { 'x-free-tier': '0' } });
    const pr = res.body.result.structuredContent;
    assert.equal(res.body.result.isError, true);
    assert.equal(pr.accepts[0].extra.name, 'USD Coin');
    const bazaar = pr.extensions && pr.extensions.bazaar;
    assert.ok(bazaar, `${tool} has bazaar`);
    assert.equal(validateDiscoveryExtension(bazaar).valid, true);
    assert.equal(bazaar.info.input.type, 'mcp');
    assert.equal(bazaar.info.input.toolName, tool);
    assert.deepEqual(bazaar.info.input.example, BAZAAR_TOOLS[tool].input);
    assert.deepEqual(decodePaymentRequiredHeader(res.headers['PAYMENT-REQUIRED']).extensions.bazaar, bazaar);
  }
  const cve = await mcpCall('get_cve_details', { cve_id: 'CVE-2021-44228' }, { headers: { 'x-free-tier': '0' } });
  assert.equal(cve.body.result.structuredContent.extensions?.bazaar, undefined);
});

// ---------------------------------------------------------------------
// (2) the free tier is unchanged for callers without the header
// ---------------------------------------------------------------------

test(`(2) without X-Free-Tier a caller gets ${FREE_TIER_DAILY_LIMIT} free /api/preflight calls a day, then the 402`, async (t) => {
  const seen = withWorld(t);
  const ip = freshIp();
  for (let i = 0; i < FREE_TIER_DAILY_LIMIT; i++) {
    const res = await rest(preflightHandler, { url: '/api/preflight', body: PREFLIGHT_ARGS, ip });
    assert.equal(res.statusCode, 200, `free call ${i + 1}: ${JSON.stringify(res.body).slice(0, 300)}`);
    assert.equal(res.headers['PAYMENT-REQUIRED'], undefined);
    assert.equal(res.headers['X-Free-Tier-Remaining'], String(FREE_TIER_DAILY_LIMIT - i - 1));
  }
  const sixth = await rest(preflightHandler, { url: '/api/preflight', body: PREFLIGHT_ARGS, ip });
  assertRealPaymentRequired(sixth, '6000');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(seen.telemetry.filter((r) => r.event_type === 'settlement').length, 0);
});

// ---------------------------------------------------------------------
// (3) licence holders: never charged, challenged or counted
// ---------------------------------------------------------------------

const LICENCE = ['TEST', 'LICENCE', String(Date.now() % 1e6)].join('-');
const PARTNER = ['TEST', 'PARTNER', 'UNLIMITED', String(Date.now() % 1e6)].join('-');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

for (const [label, key] of [['a licence key', LICENCE], ['a partner (unlimited) licence key', PARTNER]]) {
  test(`(3) ${label} with X-Free-Tier: 0 on /api/preflight and /api/hosting-advisor: served, never charged, challenged or counted`, async (t) => {
    const seen = withWorld(t, { licences: [LICENCE, PARTNER], env: { PG1_PARTNER_LICENCE_HASHES: sha256(PARTNER) } });
    __setX402GateForTests(async () => { seen.x402 += 1; return { authorized: false, paymentRequired: { x402Version: 2, error: 'Payment required', accepts: [] } }; });
    for (const headers of [{ 'x-api-key': key, 'x-free-tier': '0' }, { 'x-api-key': key }]) {
      for (let i = 0; i < 7; i++) {
        const pre = await rest(preflightHandler, { url: '/api/preflight', body: PREFLIGHT_ARGS, headers });
        assert.equal(pre.statusCode, 200, JSON.stringify(pre.body).slice(0, 300));
        assert.equal(pre.headers['PAYMENT-REQUIRED'], undefined);
        assert.equal(pre.headers['PAYMENT-RESPONSE'], undefined);
        const preGet = await rest(preflightHandler, { method: 'GET', url: '/api/preflight', query: PREFLIGHT_ARGS, headers });
        assert.equal(preGet.statusCode, 200, JSON.stringify(preGet.body).slice(0, 300));
        const host = await rest(hostingRestHandler, { url: '/api/hosting-advisor', body: HOSTING_ARGS, headers });
        assert.equal(host.statusCode, 200, JSON.stringify(host.body).slice(0, 300));
        assert.equal(host.headers['PAYMENT-REQUIRED'], undefined);
      }
      // Without arguments a licence holder gets the usage error, never a 402.
      const bare = await rest(preflightHandler, { method: 'GET', url: '/api/preflight', headers });
      assert.equal(bare.statusCode, 400);
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.x402, 0, 'no x402 gate ran');
    assert.equal(seen.freeTier, 0, 'the free tier was never read or written');
    assert.equal(seen.telemetry.filter((r) => r.event_type === 'settlement').length, 0, 'nothing was charged');
    assert.ok(seen.telemetry.filter((r) => r.event_type === 'tool_call' && r.status === 'ok').every((r) => r.payment_type === 'license'), 'every served call recorded as licensed');
  });
}

// ---------------------------------------------------------------------
// The payment request's resource: no query string, the tool's own text
// ---------------------------------------------------------------------

test('(1) the 402 resource URL carries no query string (a GET\'s target never reaches a listing) and the tool\'s own description', async (t) => {
  withWorld(t);
  const target = ['wallet', 'probe', String(Date.now() % 1e6)].join('-') + '.example';
  const res = await rest(preflightHandler, { method: 'GET', url: `/api/preflight?action=open&target=${target}`, query: { action: 'open', target }, headers: { 'x-free-tier': '0' } });
  const pr = assertRealPaymentRequired(res, '6000');
  assert.equal(pr.resource.url, 'https://pg1.test/api/preflight');
  assert.ok(!JSON.stringify(pr).includes(target), 'the caller\'s target is nowhere in the payment request');
  assert.match(pr.resource.description, /^PG1 preflight_check: /);
  assert.ok(pr.resource.description.length <= 200);
  const host = await rest(hostingRestHandler, { url: '/api/hosting-advisor', body: HOSTING_ARGS, headers: { 'x-free-tier': '0' } });
  assert.match(assertRealPaymentRequired(host, '10000').resource.description, /^PG1 hosting_advisor: /);
});

// ---------------------------------------------------------------------
// (3) on /api/mcp too: licence holders never charged, challenged or counted
// ---------------------------------------------------------------------

for (const [label, key] of [['a licence key', LICENCE], ['a partner (unlimited) licence key', PARTNER]]) {
  test(`(3) MCP tools/call with ${label} and X-Free-Tier: 0: preflight_check and hosting_advisor served, never charged, challenged or counted`, async (t) => {
    const seen = withWorld(t, { licences: [LICENCE, PARTNER], env: { PG1_PARTNER_LICENCE_HASHES: sha256(PARTNER) } });
    __setX402GateForTests(async () => { seen.x402 += 1; return { authorized: false, paymentRequired: { x402Version: 2, error: 'Payment required', accepts: [] } }; });
    for (const headers of [{ 'x-api-key': key, 'x-free-tier': '0' }, { 'x-api-key': key }]) {
      for (let i = 0; i < 7; i++) {
        for (const [tool, args] of [['preflight_check', PREFLIGHT_ARGS], ['hosting_advisor', HOSTING_ARGS]]) {
          const res = await mcpCall(tool, args, { headers });
          assert.ok(res.body && res.body.result, JSON.stringify(res.body).slice(0, 300));
          assert.notEqual(res.body.result.isError, true, `${tool}: ${JSON.stringify(res.body.result).slice(0, 300)}`);
          assert.equal(res.headers['PAYMENT-REQUIRED'], undefined);
        }
      }
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.x402, 0, 'no x402 gate ran');
    assert.equal(seen.freeTier, 0, 'the free tier was never read or written');
    assert.equal(seen.telemetry.filter((r) => r.event_type === 'settlement').length, 0, 'nothing was charged');
  });
}

test(`(2) MCP without X-Free-Tier: ${FREE_TIER_DAILY_LIMIT} free preflight_check calls a day, then the payment request with the Bazaar details`, async (t) => {
  withWorld(t);
  const ip = freshIp();
  const call = async () => {
    const res = makeRes();
    await mcpHandler({ method: 'POST', headers: { 'x-forwarded-for': ip }, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'preflight_check', arguments: PREFLIGHT_ARGS } } }, res);
    await new Promise((r) => setImmediate(r));
    return res;
  };
  for (let i = 0; i < FREE_TIER_DAILY_LIMIT; i++) {
    const res = await call();
    assert.notEqual(res.body.result.isError, true, `free call ${i + 1}: ${JSON.stringify(res.body).slice(0, 300)}`);
  }
  const sixth = await call();
  assert.equal(sixth.body.result.isError, true);
  const pr = sixth.body.result.structuredContent;
  assert.equal(pr.accepts[0].amount, '6000');
  assert.equal(pr.accepts[0].extra.name, 'USD Coin');
  assert.equal(pr.extensions.bazaar.info.input.toolName, 'preflight_check');
});
