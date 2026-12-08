/**
 * The public swap-intent test set (public/testsets/swap-intent-v1.json):
 * the published file is exactly what scripts/swap-intent-testset.mjs builds
 * today, and PG1's verdict matches the expected verdict on every case.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTestset, TESTSET_PATH } from '../scripts/swap-intent-testset.mjs';

const published = JSON.parse(readFileSync(new URL(`../${TESTSET_PATH}`, import.meta.url), 'utf8'));

test('the published test set is what the script builds (run node scripts/swap-intent-testset.mjs after changing either)', () => {
  assert.deepEqual(published, JSON.parse(JSON.stringify(buildTestset())));
});

test('PG1 gives the expected verdict on every case, and every verdict kind is covered', () => {
  for (const k of published.cases) assert.equal(k.pg1_result.verdict, k.expected_verdict, k.id);
  assert.deepEqual([...new Set(published.cases.map((k) => k.expected_verdict))].sort(), ['does_not_match', 'matches_intent', 'not_evaluated', 'review']);
  assert.ok(published.cases.length >= 15);
});

test('only made-up addresses, and never "safe"', () => {
  const real = ['833589fcd6edb6e08f4c7c32d4f71b54bda02913', '4200000000000000000000000000000000000006', '6ff5693b99212da76ad316178a184ab56d299b43', 'cf77a3ba9a5ca399b7c97c74d54e5b1beb874e43'];
  const text = JSON.stringify(published).toLowerCase();
  for (const a of real) assert.ok(!text.includes(a), a);
  assert.doesNotMatch(JSON.stringify(published), /\bsafe\b/i);
});

// ---- v2 (1.27.0): the v1 cases plus token approvals ----
const { buildTestsetV2, TESTSET_V2_PATH, V1_RULES_VERSION } = await import('../scripts/swap-intent-testset.mjs');
const { checkSwapIntent, SWAP_INTENT_RULES_VERSION } = await import('../lib/swapIntent.mjs');
const v2 = JSON.parse(readFileSync(new URL(`../${TESTSET_V2_PATH}`, import.meta.url), 'utf8'));

test('v1 stays as published: its rules version is the one it was published under, and its cases are unchanged', () => {
  assert.equal(published.rules_version, V1_RULES_VERSION);
  assert.equal(published.cases.length, 20);
  assert.notEqual(SWAP_INTENT_RULES_VERSION, V1_RULES_VERSION);
});

test('v2: the published file is what the script builds', () => {
  assert.deepEqual(v2, JSON.parse(JSON.stringify(buildTestsetV2())));
  assert.equal(v2.version, 2);
  assert.equal(v2.rules_version, SWAP_INTENT_RULES_VERSION);
});

test('v2 holds the 20 v1 cases exactly as published, verdicts and PG1 results included', () => {
  assert.deepEqual(v2.cases.slice(0, 20), published.cases);
});

test('v2: every case run through check_swap_intent now gives its expected verdict and the published PG1 result', () => {
  for (const k of v2.cases) {
    const r = checkSwapIntent({ transaction: k.transaction, intent: k.intent }, { log: () => {} });
    assert.equal(r.verdict, k.expected_verdict, k.id);
    assert.deepEqual({ verdict: r.verdict, status: r.status, reason_codes: r.reasons.map((x) => x.code) }, k.pg1_result, k.id);
  }
});

test('v2 covers the approval cases: good, wrong spender, unlimited, hidden in a multicall, unknown token, approval for all, unsupported inner call', () => {
  const byId = Object.fromEntries(v2.cases.map((k) => [k.id, k]));
  const codesOf = (id) => byId[id].pg1_result.reason_codes;
  assert.equal(byId.A01.pg1_result.verdict, 'matches_intent');
  assert.deepEqual(codesOf('A02'), ['APPROVAL_SPENDER_MISMATCH']);
  assert.deepEqual(codesOf('A03'), ['APPROVAL_UNLIMITED']);
  assert.deepEqual(codesOf('A04'), ['APPROVAL_NOT_REQUESTED']);
  assert.ok(byId.A04.transaction.includes('5ae401dc'), 'A04 is a multicall');
  assert.deepEqual(codesOf('A05'), ['SWAP_TOKEN_MISMATCH']);
  assert.ok(codesOf('A06').includes('APPROVAL_FOR_ALL_UNEXPECTED_OPERATOR'));
  assert.equal(byId.A07.pg1_result.verdict, 'not_evaluated');
  assert.ok(codesOf('A10').includes('APPROVAL_EXCEEDS_INTENT'));
  assert.deepEqual([...new Set(v2.cases.map((k) => k.expected_verdict))].sort(), ['does_not_match', 'matches_intent', 'not_evaluated', 'review']);
});

test('v2: only made-up addresses, and no forbidden wording', () => {
  const real = ['833589fcd6edb6e08f4c7c32d4f71b54bda02913', '4200000000000000000000000000000000000006', '6ff5693b99212da76ad316178a184ab56d299b43', 'cf77a3ba9a5ca399b7c97c74d54e5b1beb874e43', '000000000022d473030f116ddee9f6b43ac78ba3'];
  const text = JSON.stringify(v2).toLowerCase();
  for (const a of real) assert.ok(!text.includes(a), a);
  assert.doesNotMatch(JSON.stringify(v2), new RegExp('\\bsa' + 'fe\\b', 'i'));
});
