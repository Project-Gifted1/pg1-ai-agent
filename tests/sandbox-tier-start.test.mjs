/**
 * How the Sandbox viewer chooses its starting tier (sandbox-scene.js
 * chooseStart): the caller's tier (a test, a recording), then ?quality= in
 * the address (the operator, this visit only), then a tier kept by hand from
 * the Quality menu, then the last probe's pick on this device; otherwise Low
 * on a phone (Medium on a computer) and a probe (tier-probe.js).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSlowWatch } from '../public/sandbox/quality.js';
import { chooseStart } from '../public/sandbox/sandbox-scene.js';

const A07 = { coarse: true, memory: 4 };

test('the viewer\'s start: caller, then ?quality=, then a tier kept by hand, then the kept probe, else probe', () => {
  assert.deepEqual(chooseStart({ tier: 'high', search: '?quality=low' }), { tier: 'high', source: 'caller', probe: false, auto: false });
  assert.deepEqual(chooseStart({ search: '?quality=low', saved: 'ultra' }), { tier: 'low', source: 'address', probe: false, auto: false });
  assert.equal(chooseStart({ search: '?quality=cinematic' }).tier, 'cinematic', 'the operator may ask for any tier');
  assert.deepEqual(chooseStart({ saved: 'ultra', cached: 'low' }), { tier: 'ultra', source: 'manual', probe: false, auto: false });
  assert.deepEqual(chooseStart({ saved: 'auto', cached: 'medium' }), { tier: 'cinematic', source: 'best', probe: false, auto: true }, 'an old automatic pick no longer holds the view down');
  // Best first: every world opens on Cinematic, stepping down only when it runs slow.
  assert.deepEqual(chooseStart({ ...A07 }), { tier: 'cinematic', source: 'best', probe: false, auto: true }, 'the A07 starts on the best tier');
  assert.deepEqual(chooseStart({ memory: 16 }), { tier: 'cinematic', source: 'best', probe: false, auto: true });
  assert.deepEqual(chooseStart({ ...A07, settled: 'high' }), { tier: 'high', source: 'settled (kept)', probe: false, auto: true }, 'where it settled is kept');
  // A phone with 2 GB, or one the best tier ended last time, starts low and probes.
  assert.deepEqual(chooseStart({ coarse: true, memory: 2 }), { tier: 'low', source: 'probe', probe: true, auto: true });
  assert.deepEqual(chooseStart({ ...A07, fell: true, settled: 'ultra' }), { tier: 'low', source: 'probe', probe: true, auto: true });
  assert.deepEqual(chooseStart({ ...A07, fell: true, cached: 'medium' }), { tier: 'medium', source: 'probe (kept)', probe: false, auto: true });
});


test('far too slow for four seconds: fires once; hitches, loading and good frames never do', () => {
  const w = createSlowWatch();
  const run = (ms, n) => { let hit = 0; for (let i = 0; i < n; i++) if (w.sample(ms)) hit++; return hit; };
  assert.equal(run(1000, 3), 0, 'loading does not count');
  assert.equal(run(33, 60), 0, '30 fps is fine');
  assert.equal(run(900, 3), 0, 'a few hitches are not a slow device');
  assert.equal(run(33, 1), 0); assert.equal(run(50, 400), 0, '20 fps is left to the gentler steps');
  assert.equal(run(100, 39), 0); assert.equal(run(100, 1), 1, '10 fps held for four seconds'); assert.equal(run(100, 100), 0, 'once');
  w.reset(); assert.equal(run(1500, 9), 1, 'a very slow device too');
});
