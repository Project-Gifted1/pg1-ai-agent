/**
 * The City opens on its best quality. A single slow spell drops it for that
 * visit only; the lower quality is remembered from the second drop.
 * Run with: node --test tests/kingdom-remember-drop.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/kingdom/kingdom-scene.js', import.meta.url), 'utf8');
const body = /export function rememberDrop\([^]*?\n\}\n/.exec(src)[0].replace('export ', '');
const wrote = [];
const rememberDrop = new Function('KINGDOM_DROPS_KEY', 'KINGDOM_SETTLED_KEY', 'writeProbeCache', `${body} return rememberDrop;`)('drops', 'settled', (s, k, tier) => wrote.push([k, tier]));
const store = (m = new Map()) => ({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) });

test('the first drop is only counted, the second is remembered', () => {
  const s = store();
  assert.equal(rememberDrop(s, 'phone'), false); assert.deepEqual(wrote, []);
  assert.equal(rememberDrop(s, 'phone'), true); assert.deepEqual(wrote, [['settled', 'phone']]);
});
test('with no storage to count in, the drop is remembered at once', () => {
  assert.equal(rememberDrop({ getItem() { throw new Error('private'); } }, 'legacy'), true);
});
