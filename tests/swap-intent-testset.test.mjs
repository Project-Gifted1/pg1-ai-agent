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
