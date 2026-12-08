// PG1 Agent Checks (apify/pg1-agent-checks): input parsing, the PG1 call,
// summaries, and that only checks that ran are charged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planChecks, callPg1, runChecks, summarise, MAX_CHECKS_PER_RUN } from '../apify/pg1-agent-checks/src/checks.js';

test('plan: every field becomes PG1 tool calls; bad lines become input errors', () => {
  const p = planChecks({ packages: ['npm:lodash@4.17.21', 'pypi:requests', 'npm:@types/node', 'lodash'], hostnames: ['Example.com', 'https://x.com/a'], cves: ['cve-2021-44228', 'log4j'], wallets: ['0x' + 'a'.repeat(40)], agentMessages: ['hello', '   '] });
  const byTool = (t) => p.filter((c) => c.tool === t);
  assert.deepEqual(byTool('check_package').map((c) => c.arguments), [{ ecosystem: 'npm', name: 'lodash', version: '4.17.21' }, { ecosystem: 'pypi', name: 'requests' }, { ecosystem: 'npm', name: '@types/node' }, null]);
  assert.deepEqual(byTool('check_hostname_reputation').map((c) => c.arguments), [{ hostname: 'example.com' }, null]);
  assert.deepEqual(byTool('get_cve_details').map((c) => c.arguments), [{ cve_id: 'CVE-2021-44228' }, null]);
  assert.equal(byTool('check_wallet_sanctions')[0].arguments.address.length, 42);
  assert.deepEqual(byTool('check_agent_message').map((c) => c.arguments && c.arguments.kind), ['message', null]);
  assert.equal(planChecks({ cves: Array(MAX_CHECKS_PER_RUN + 50).fill('CVE-2021-44228') }).length, MAX_CHECKS_PER_RUN);
});

test('callPg1: JSON-RPC tools/call with the key; structured result, tool errors and SSE answers', async () => {
  let sent;
  const f = async (url, o) => { sent = { url, o }; return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { verdict: 'not_listed' } } })); };
  const r = await callPg1('check_hostname_reputation', { hostname: 'example.com' }, { apiKey: 'k1', fetchImpl: f });
  assert.deepEqual(r, { ok: true, result: { verdict: 'not_listed' } });
  assert.equal(sent.o.headers['X-API-KEY'], 'k1');
  assert.deepEqual(JSON.parse(sent.o.body).params, { name: 'check_hostname_reputation', arguments: { hostname: 'example.com' } });
  const err = await callPg1('get_cve_details', {}, { fetchImpl: async () => new Response(JSON.stringify({ result: { isError: true, structuredContent: { error: 'Payment required' } } })) });
  assert.equal(err.ok, false); assert.match(err.error, /Payment required/);
  const sse = await callPg1('x', {}, { fetchImpl: async () => new Response('event: message\ndata: {"result":{"content":[{"type":"text","text":"{\\"listed\\":false}"}]}}\n\n') });
  assert.deepEqual(sse, { ok: true, result: { listed: false } });
  const down = await callPg1('x', {}, { fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.equal(down.ok, false);
});

test('runChecks: only checks that ran are charged; stops at the spending limit', async () => {
  const plan = planChecks({ hostnames: ['a.com', 'bad url', 'b.com', 'c.com'] });
  const f = async (u, o) => { const h = JSON.parse(o.body).params.arguments.hostname; return new Response(JSON.stringify(h === 'b.com' ? { error: { message: 'boom' } } : { result: { structuredContent: { verdict: 'not_listed' } } })); };
  const rows = [];
  const out = await runChecks(plan, { fetchImpl: f, concurrency: 1, onRow: async (row) => { rows.push(row); return row.ok ? { charged: true } : {}; } });
  assert.deepEqual(rows.map((r) => [r.target, r.ok]), [['a.com', true], ['bad url', false], ['b.com', false], ['c.com', true]]);
  assert.match(rows[1].error, /Input not understood/);
  assert.equal(out.charged, 2);
  let n = 0;
  const lim = await runChecks(plan, { fetchImpl: f, concurrency: 1, onRow: async (row) => (row.ok ? { charged: true, stop: ++n >= 1 } : {}) });
  assert.equal(lim.stopped, true); assert.equal(lim.done, 1);
});

test('summaries: honest wording, never "safe"', () => {
  const cases = [
    summarise('check_agent_message', { verdict: 'malicious', findings: [{ code: 'exfil_request' }, { code: 'hidden_instruction' }] }),
    summarise('check_package', { exists: true, name: 'x', reported_malicious: true, malicious_reports: [{}] }),
    summarise('check_wallet_sanctions', { listed: false }),
    summarise('check_hostname_reputation', { verdict: 'lookalike' }),
    summarise('get_cve_details', { nvd: { cvss_v3_score: 10, severity: 'CRITICAL' }, cisa_kev: { is_known_exploited: true } })
  ];
  assert.deepEqual(cases.map((c) => c.verdict), ['malicious', 'reported_malicious', 'not_listed', 'lookalike', 'known_exploited']);
  assert.match(cases[4].summary, /CVSS 10 CRITICAL, on the known exploited list/);
  for (const c of cases) assert.doesNotMatch(JSON.stringify(c), /\bsafe\b/i);
});

test('swaps: test-set cases plan as check_swap_intent; bad items are input errors; summary uses reason codes', async () => {
  const { readFileSync } = await import('node:fs');
  const set = JSON.parse(readFileSync(new URL('../public/testsets/swap-intent-v1.json', import.meta.url), 'utf8'));
  const c = set.cases[0];
  const p = planChecks({ swaps: [c, JSON.stringify(c), { transaction: 'nope', intent: c.intent }, { transaction: c.transaction, intent: { chain_id: 8453 } }, 'not json'] });
  assert.equal(p.length, 5);
  assert.ok(p.every((x) => x.tool === 'check_swap_intent'));
  assert.deepEqual(p[0].arguments, { transaction: c.transaction, intent: c.intent });
  assert.equal(p[0].target, c.id);
  assert.deepEqual(p[1].arguments, p[0].arguments);
  assert.equal(p[2].arguments, null); assert.equal(p[3].arguments, null); assert.equal(p[4].arguments, null);
  assert.deepEqual(summarise('check_swap_intent', { verdict: 'does_not_match', reasons: [{ code: 'SWAP_RECIPIENT_MISMATCH' }, { code: 'SWAP_MIN_OUT_BELOW_FLOOR' }] }), { verdict: 'does_not_match', summary: 'SWAP_RECIPIENT_MISMATCH, SWAP_MIN_OUT_BELOW_FLOOR' });
  assert.equal(summarise('check_swap_intent', { verdict: 'matches_intent' }).verdict, 'matches_intent');
  assert.doesNotMatch(summarise('check_swap_intent', { verdict: 'matches_intent' }).summary, /safe/i);
  const rows = [];
  await runChecks(p.slice(2, 3), { fetchImpl: async () => { throw new Error('should not call'); }, concurrency: 1, onRow: async (r) => { rows.push(r); return {}; } });
  assert.match(rows[0].error, /Input not understood/);
});

test('swaps: every public test-set case gives the expected verdict through the real checker', async () => {
  const { readFileSync } = await import('node:fs');
  const { checkSwapIntent } = await import('../lib/swapIntent.mjs');
  const set = JSON.parse(readFileSync(new URL('../public/testsets/swap-intent-v1.json', import.meta.url), 'utf8'));
  for (const c of set.cases) {
    const [plan] = planChecks({ swaps: [c] });
    assert.ok(plan.arguments, c.id);
    const r = checkSwapIntent(plan.arguments, { log: () => {} });
    assert.equal(summarise('check_swap_intent', r).verdict, c.expected_verdict, c.id);
  }
});

test('swaps (1.27.0): approval intents pass through with their new fields, and every v2 test-set case gives the expected verdict', async () => {
  const { readFileSync } = await import('node:fs');
  const { checkSwapIntent } = await import('../lib/swapIntent.mjs');
  const set = JSON.parse(readFileSync(new URL('../public/testsets/swap-intent-v2.json', import.meta.url), 'utf8'));
  for (const c of set.cases) {
    const [plan] = planChecks({ swaps: [c] });
    assert.ok(plan.arguments, c.id);
    assert.deepEqual(plan.arguments.intent, c.intent, `${c.id}: the intent is passed on as given`);
    const r = checkSwapIntent(plan.arguments, { log: () => {} });
    assert.equal(summarise('check_swap_intent', r).verdict, c.expected_verdict, c.id);
  }
  const approval = set.cases.find((c) => c.id === 'A12');
  assert.equal(approval.intent.allow_unlimited_approval, true);
  assert.equal(planChecks({ swaps: [approval] })[0].arguments.intent.allow_unlimited_approval, true);
  // Without an approval request, recipient and min_amount_out stay required.
  assert.equal(planChecks({ swaps: [{ transaction: approval.transaction, intent: { chain_id: 8453, approval: false, expected_spender: approval.intent.router } }] })[0].arguments, null);
  assert.ok(planChecks({ swaps: [{ transaction: approval.transaction, intent: { chain_id: 8453, expected_spender: approval.intent.router } }] })[0].arguments);
  const readme = readFileSync(new URL('../apify/pg1-agent-checks/README.md', import.meta.url), 'utf8');
  for (const f of ['approval', 'expected_spender', 'max_approval_amount', 'allow_unlimited_approval', 'swap-intent-v2.json']) assert.ok(readme.includes(f), f);
  assert.doesNotMatch(readme, new RegExp('\\bsa' + 'fe\\b', 'i'));
});
