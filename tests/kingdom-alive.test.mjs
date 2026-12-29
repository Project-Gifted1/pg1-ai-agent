// PG1 City: what moves, and what must not flicker. The vehicle shapes and how
// a drone leans (kingdom-vehicles.js), the people round the place looked at
// (kingdom-life.js) and the effect ladder that no longer blinks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../public/vendor/three/three.module.min.js';
import { droneGeometry, airlinerGeometry, helicopterGeometry, boatGeometry, taxiCabinGeometry, hullGeometry, tilt, MAX_TILT } from '../public/kingdom/kingdom-vehicles.js';
import { DRONE_LOOK, GRAPHITE } from '../public/kingdom/kingdom-actors.js';
import { citizen, citizenAt, peopleOut, WINDOW_M } from '../public/kingdom/kingdom-life.js';
import { createEffectLadder } from '../public/kingdom/kingdom-look.js';

const drone = (o = {}) => droneGeometry(THREE, { ...DRONE_LOOK, body: GRAPHITE, light: 0xff3d3d, ...o });
const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

test('every vehicle is one sound mesh, inside a phone\'s budget', () => {
  const list = { drone: [drone(), 420], low: [drone({ low: true }), 345], airliner: [airlinerGeometry(THREE), 450], helicopter: [helicopterGeometry(THREE), 500], boat: [boatGeometry(THREE, { w: 4.2, h: 1.8, l: 15, hull: 0xffffff, cabin: 0x2a4a68, light: 0x3ddc84 }), 160], cargo: [boatGeometry(THREE, { w: 7, h: 2.6, l: 30, hull: 0x8a2f22, cabin: 0xffffff, light: 0x3ddc84, cargo: true }), 230], cabin: [taxiCabinGeometry(THREE), 80], hull: [hullGeometry(THREE, 1, 2, 1), 30] };
  for (const [name, [g, max]] of Object.entries(list)) {
    assert.ok(tris(g) > 10 && tris(g) <= max, `${name}: ${tris(g)} triangles, at most ${max}`);
    for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite), `${name} has no broken numbers`);
  }
});

test('blades turn, and only blades', () => {
  for (const [g, y] of [[drone(), 0.1], [helicopterGeometry(THREE), -0.2]]) {
    const s = g.attributes.aSpin; let turning = 0;
    for (let i = 0; i < s.count; i++) if (s.getZ(i) > 0) { turning++; assert.ok(g.attributes.position.getY(i) > y, 'nothing low down turns'); assert.ok(Math.abs(s.getW(i)) > 5); }
    assert.ok(turning > 0 && turning < s.count / 2);
  }
  assert.ok(airlinerGeometry(THREE).attributes.aSpin.array.every((v) => v === 0));
});

test('a drone leans into its speed and its turns, level when it hovers, and never past its limit', () => {
  const fly = (v, turn, n = 120) => { let was = { x: 0, z: 0, heading: 0, pitch: 0, roll: 0 }; for (let i = 0; i < n; i++) { const h = was.heading + turn / 60; const now = { x: was.x + Math.sin(h) * v / 60, z: was.z + Math.cos(h) * v / 60, heading: h }; was = { ...now, ...tilt(was, now, 1 / 60) }; } return was; };
  const hover = fly(0, 0); assert.ok(Math.abs(hover.pitch) < 1e-6 && Math.abs(hover.roll) < 1e-6);
  assert.ok(fly(20, 0).pitch > 0.15, 'nose down going forward');
  assert.ok(fly(20, 0.8).roll < -0.05 && fly(20, -0.8).roll > 0.05, 'banks the way it turns');
  const mad = fly(150, 6); assert.ok(Math.abs(mad.pitch) <= MAX_TILT && Math.abs(mad.roll) <= MAX_TILT);
  assert.deepEqual(tilt(null, { x: 1, z: 1, heading: 0 }, 0.1), { pitch: 0, roll: 0 });
  assert.deepEqual(tilt({ x: 0, z: 0, heading: 0, pitch: 0.2, roll: 0.2 }, { x: 900, z: 0, heading: 0 }, 0.016), { pitch: 0, roll: 0 }, 'a jump is not a speed');
});

test('people keep round the place looked at, closer on a phone, and evenings are not empty', () => {
  let s = 7; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (const near of [false, true]) {
    const win = near ? 85 : WINDOW_M;
    for (let i = 0; i < 200; i++) { const p = citizen(r, i % 2 === 0, near); const q = citizenAt(p, 1000 + i * 7, 21, 300, -260); assert.ok(Math.abs(p.alongX ? q.x - 300 : q.z + 260) <= win + 1e-6); }
  }
  assert.ok(peopleOut(21) > 0.7 && peopleOut(23) >= 0.55 && peopleOut(3) < 0.6 && peopleOut(3) > 0.3);
  const life = readFileSync(new URL('../public/kingdom/kingdom-life.js', import.meta.url), 'utf8');
  assert.match(life, /const here = look \|\| cam;/);
  assert.doesNotMatch(life, /'pavements'/, 'one pavement layer: a second fought with it and flickered');
});

test('an effect that comes back and has to go again is not switched on and off for ever', () => {
  let flips = 0; const l = createEffectLadder({ budgetMs: 33, window: 1, onStep: () => { flips++; } });
  // Fast without the effect, slow with it: the worst case.
  for (let i = 0; i < 2000; i++) l.sample(l.level > 0 ? 10 : 50);
  assert.ok(flips < 80, `${flips} changes in 2,000 windows (it was one every window)`);
});

test('the night light fades in and out, and a sky refresh never swaps it for a frame', () => {
  const scene = readFileSync(new URL('../public/kingdom/kingdom-scene.js', import.meta.url), 'utf8');
  assert.match(scene, /if \(!nightEnvOn\(\)\) scene\.environment = rt\.texture/);
  assert.match(scene, /if \(rung === 'hdri' && !on\) nightGone = true;/);
  assert.equal((scene.match(/scene\.environmentIntensity = 0\.18/g) || []).length, 0, 'no sudden jump to the night light');
});
