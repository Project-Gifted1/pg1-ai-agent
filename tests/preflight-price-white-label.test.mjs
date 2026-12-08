/**
 * preflight_check has its own x402 price, and client-visible text names no
 * payment provider.
 *
 *  (a) No tool description, inputSchema text, A2A intro/info text, licence
 *      error, or public discovery/page file (public/**\/*.json,
 *      public/**\/*.html, public/llms.txt) contains "gumroad".
 *  (b) The x402 requirement for preflight_check asks for 6000 (0.006 USDC,
 *      6 decimals) on /api/mcp, /api/a2a and REST /api/preflight, while the
 *      other paid tools (get_cve_details, hosting_advisor, ...) still ask
 *      for 10000; a settled preflight_check records amount_usd 0.006.
 *  (c) A caller with a valid licence key, a partner (unlimited) licence
 *      included, is served preflight_check and the other paid tools with no
 *      x402 challenge, no free-tier use and no charge, exactly as before.
 *
 * Run with: node --test tests/preflight-price-white-label.test.mjs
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

// ---------------------------------------------------------------------
// (a) no provider name in anything a client can see
// ---------------------------------------------------------------------

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

test('(a) no MCP tool description or inputSchema text names the payment provider', () => {
  const tools = [...TOOLS, PREFLIGHT_DEF, HOSTING_DEF];
  assert.ok(tools.length >= 20);
  for (const tool of tools) {
    assert.doesNotMatch(JSON.stringify(tool), /gumroad/i, `${tool.name} names the payment provider`);
  }
});

test('(a) tools/list served by /api/mcp names no payment provider', async () => {
  const res = makeRes();
  await mcpHandler({ method: 'POST', headers: {}, query: {}, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } }, res);
  assert.ok(Array.isArray(res.body.result.tools) && res.body.result.tools.length > 0);
  assert.doesNotMatch(JSON.stringify(res.body.result.tools), /gumroad/i);
});

test('(a) public discovery files and pages name no payment provider', () => {
  const files = walk(path.join(ROOT, 'public')).filter((f) => /\.(json|html)$/i.test(f) || /[\\/]\.well-known[\\/]/.test(f) || f.endsWith(`${path.sep}llms.txt`));
  assert.ok(files.some((f) => f.endsWith('openapi.json')));
  assert.ok(files.some((f) => f.endsWith('agent-card.json')));
  assert.ok(files.some((f) => f.endsWith(`public${path.sep}index.html`)));
  assert.ok(files.some((f) => f.endsWith('llms.txt')));
  const offenders = files.filter((f) => /gumroad/i.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(offenders.map((f) => path.relative(ROOT, f)), []);
});

test('(a) the A2A intro text and the licence-only and payment-required messages name no payment provider', async (t) => {
  assert.doesNotMatch(introText(), /gumroad/i);
  assert.match(introText(), /PG1 licence key in the X-API-KEY header/);
  withWorld(t, { supabase: false });
  const res = await mcpCall('submit_indicator', { value: 'example.com', type: 'domain' });
  assert.equal(res.statusCode, 402);
  assert.doesNotMatch(res.body.error.message, /gumroad/i);
  assert.match(res.body.error.message, /PG1 license key in X-API-KEY/);
  assert.match(res.body.error.message, /\/pricing/);

  const a2a = await a2aCall('get_cve_details', ARGS.get_cve_details, { headers: { 'x-free-tier': '0' } });
  assert.doesNotMatch(JSON.stringify(a2a.body), /gumroad/i);
});

test('(a) withPlanLinks still drops a fallback error that points to a licence key, and keeps a verification failure', () => {
  const { withPlanLinks } = mcp;
  const fallback = withPlanLinks({ error: 'x402 payment path temporarily unavailable. Retry, or use a PG1 license key (X-API-KEY header): https://pg1-ai-agent.vercel.app/pricing.' });
  assert.match(fallback.error, /^Pay per check/);
  const plain = withPlanLinks({ error: 'Payment required' });
  assert.match(plain.error, /^Pay per check/);
  const failure = withPlanLinks({ error: 'No matching payment requirements' });
  assert.match(failure.error, /^No matching payment requirements\. Pay per check/);
});

// ---------------------------------------------------------------------
// (b) preflight_check asks for 6000 (0.006 USDC), the rest for 10000
// ---------------------------------------------------------------------

test('(b) the preflight price constants: $0.006, its own, still at least 1.5x the worst-case cost', () => {
  assert.equal(PREFLIGHT_PRICE, '$0.006');
  assert.equal(PREFLIGHT_PRICE_USD, 0.006);
  assert.equal(X402_PRICE, '$0.01', 'the shared price of the other paid tools is unchanged');
  assert.ok(priceCoversCost(PREFLIGHT_PRICE_USD, PREFLIGHT_WORST_CASE_COST_USD));
  assert.equal(x402PriceForTool('preflight_check'), '$0.006');
  for (const tool of ['hosting_advisor', 'get_cve_details', 'get_cve_batch', 'get_cve_by_product', 'get_threat_actor_profile', 'get_ioc_context', 'get_ioc_batch']) {
    assert.equal(x402PriceForTool(tool), '$0.01', tool);
  }
  assert.match(PREFLIGHT_DEF.description, /Payment: \$0\.006 via x402/);
});

const EXPECTED_AMOUNT = { preflight_check: '6000', get_cve_details: '10000', hosting_advisor: '10000', get_threat_actor_profile: '10000' };

for (const [tool, amount] of Object.entries(EXPECTED_AMOUNT)) {
  test(`(b) /api/mcp ${tool}: the x402 requirement amount is ${amount}`, async (t) => {
    withWorld(t, { supabase: false });
    const res = await mcpCall(tool, ARGS[tool], { headers: { 'x-free-tier': '0' } });
    assert.equal(res.body.result.isError, true, JSON.stringify(res.body).slice(0, 300));
    const accepts = res.body.result.structuredContent.accepts;
    assert.ok(accepts.length > 0);
    for (const a of accepts) assert.equal(a.amount, amount);
  });

  test(`(b) /api/a2a ${tool}: the x402 requirement amount is ${amount}`, async (t) => {
    withWorld(t, { supabase: false });
    const res = await a2aCall(tool, ARGS[tool], { headers: { 'x-free-tier': '0' } });
    const required = res.body.result.status.message.metadata['x402.payment.required'];
    assert.ok(required.accepts.length > 0);
    for (const a of required.accepts) assert.equal(a.amount, amount);
  });
}

test('(b) REST /api/preflight asks for 6000; REST /api/hosting-advisor still asks for 10000', async (t) => {
  withWorld(t, { supabase: false });
  const pre = await restCall(preflightHandler, '/api/preflight', PREFLIGHT_ARGS, { 'x-free-tier': '0' });
  assert.equal(pre.statusCode, 402);
  assert.equal(pre.body.accepts[0].amount, '6000');
  const host = await restCall(hostingRestHandler, '/api/hosting-advisor', HOSTING_ARGS, { 'x-free-tier': '0' });
  assert.equal(host.statusCode, 402);
  assert.equal(host.body.accepts[0].amount, '10000');
});

test('(b) A2A info lists the per-skill price: preflight_check 0.006, the rest 0.01', () => {
  assert.match(introText(), /preflight_check 0\.006 USD/);
  for (const skill of A2A_PAID_SKILL_NAMES) assert.equal(x402PriceUsd(x402PriceForTool(skill)), skill === 'preflight_check' ? 0.006 : 0.01);
});

test('(b) a settled preflight_check on /api/mcp records amount_usd 0.006; a settled get_threat_actor_profile still 0.01', async (t) => {
  const seen = withWorld(t);
  const payFor = async (tool) => {
    const unpaid = await mcpCall(tool, ARGS[tool], { headers: { 'x-free-tier': '0' } });
    const accepted = unpaid.body.result.structuredContent.accepts[0];
    return { x402Version: 2, accepted, payload: { signature: '0xsig', authorization: { from: '0x' + '11'.repeat(20), to: accepted.payTo, value: accepted.amount } } };
  };
  for (const [tool, usd] of [['preflight_check', 0.006], ['get_threat_actor_profile', 0.01]]) {
    const payment = await payFor(tool);
    assert.equal(payment.accepted.amount, tool === 'preflight_check' ? '6000' : '10000');
    seen.telemetry.length = 0;
    const res = await mcpCall(tool, ARGS[tool], { meta: { 'x402/payment': payment } });
    assert.equal(res.body.result.isError, undefined, JSON.stringify(res.body).slice(0, 300));
    assert.equal(res.body.result._meta['x402/payment-response'].transaction, '0xFAKE_TX');
    await new Promise((r) => setTimeout(r, 20));
    const settlement = seen.telemetry.find((r) => r.event_type === 'settlement' && r.tool_name === tool);
    assert.ok(settlement, `a settlement row for ${tool}`);
    assert.equal(settlement.status, 'settled');
    assert.equal(Number(settlement.amount_usd), usd);
  }
});

// ---------------------------------------------------------------------
// (c) licence holders, partner (unlimited) included: served, never charged
// ---------------------------------------------------------------------

// Built at runtime so secret scanners do not flag a key-shaped literal.
const LICENCE = ['TEST', 'LICENCE', String(Date.now() % 1e6)].join('-');
const PARTNER = ['TEST', 'PARTNER', 'UNLIMITED', String(Date.now() % 1e6)].join('-');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

for (const [label, key] of [['a licence key', LICENCE], ['a partner (unlimited) licence key', PARTNER]]) {
  test(`(c) ${label}: preflight_check and the other paid tools are served on /api/mcp, /api/a2a and REST with no x402 challenge, no free tier and no charge`, async (t) => {
    const seen = withWorld(t, { licences: [LICENCE, PARTNER], env: { PG1_PARTNER_LICENCE_HASHES: sha256(PARTNER) } });
    __setX402GateForTests(async () => { seen.x402 += 1; return { authorized: false, paymentRequired: { x402Version: 2, error: 'Payment required', accepts: [] } }; });
    const headers = { 'x-api-key': key };
    for (const tool of Object.keys(ARGS)) {
      for (let i = 0; i < 7; i++) {
        const m = await mcpCall(tool, ARGS[tool], { headers });
        assert.equal(m.statusCode, 200, `mcp ${tool}: ${JSON.stringify(m.body).slice(0, 300)}`);
        assert.ok(m.body.result && !m.body.result.isError, `mcp ${tool} served: ${JSON.stringify(m.body).slice(0, 300)}`);
        assert.equal(m.headers['PAYMENT-REQUIRED'], undefined);
        assert.equal(m.headers['PAYMENT-RESPONSE'], undefined);
        assert.equal(m.body.result._meta, undefined, 'no payment response on a licensed call');

        const a = await a2aCall(tool, ARGS[tool], { headers });
        assert.ok(['completed', 'TASK_STATE_COMPLETED'].includes(a.body?.result?.status?.state), `a2a ${tool}: ${JSON.stringify(a.body).slice(0, 300)}`);
      }
    }
    for (let i = 0; i < 7; i++) {
      const pre = await restCall(preflightHandler, '/api/preflight', PREFLIGHT_ARGS, headers);
      assert.equal(pre.statusCode, 200, JSON.stringify(pre.body).slice(0, 300));
      assert.equal(pre.headers['PAYMENT-REQUIRED'], undefined);
      const host = await restCall(hostingRestHandler, '/api/hosting-advisor', HOSTING_ARGS, headers);
      assert.equal(host.statusCode, 200, JSON.stringify(host.body).slice(0, 300));
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(seen.x402, 0, 'no x402 gate ran');
    assert.equal(seen.freeTier, 0, 'the free tier was never read or written');
    assert.equal(seen.telemetry.filter((r) => r.event_type === 'settlement').length, 0, 'nothing was charged');
    assert.ok(seen.telemetry.filter((r) => r.event_type === 'tool_call').every((r) => r.payment_type === 'license'), 'every call recorded as licensed');
  });
}

test('(c) control: the same calls with an unknown key are refused with a licence error, not served', async (t) => {
  withWorld(t, { licences: [LICENCE] });
  const res = await mcpCall('preflight_check', PREFLIGHT_ARGS, { headers: { 'x-api-key': ['NOT', 'A', 'REAL', 'KEY', String(Date.now() % 1e6)].join('-') } });
  assert.equal(res.statusCode, 402);
  assert.match(res.body.error.message, /^Payment Required: Invalid, expired, or refunded license key\.$/);
});
