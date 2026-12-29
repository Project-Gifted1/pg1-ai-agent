// PG1 City's people and places: whole, on their feet, a real mix, never
// through each other or a building, and close-ups all over the city.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parsePeople, walkerLook, skeleton, clipPose, apply, CLIP_NAMES, HERITAGE, WALKER_CAP } from '../public/kingdom/kingdom-people.js';
import { PLACES, SHOTS, personAt, placeBoxes, flightAt, inPlace, AIRPORT, STANDS, RUNWAY_Z } from '../public/kingdom/kingdom-places.js';
import { PHONE_WALKERS } from '../public/kingdom/kingdom-life.js';
const at = (p) => new URL(`../public/kingdom/${p}`, import.meta.url);
const load = (p) => { const b = readFileSync(at(p)); return parsePeople(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

test('three whole people in each file, the phone\'s light enough, their licence beside them', () => {
  assert.ok(existsSync(at('PEOPLE-LICENSE.txt')));
  for (const [file, most, kb] of [['people.bin', 6000, 400], ['people-lite.bin', 2300, 180]]) {
    assert.ok(readFileSync(at(file)).length < kb * 1024); const ppl = load(file); assert.equal(ppl.length, 3);
    ppl.forEach((p, k) => {
      const n = p.position.length / 4; assert.ok(p.index.length / 3 <= most, `${p.index.length / 3} triangles`); assert.ok(p.index.every((i) => i < n));
      let top = 0; let low = 9; for (let i = 0; i < n; i++) { if (p.info[i * 4] === 11 || p.info[i * 4] === 6) continue; const y = p.position[i * 4 + 1] / 8192; top = Math.max(top, y); low = Math.min(low, y); assert.ok(p.info[i * 4 + 1] < 14 && p.info[i * 4 + 2] < 14); }
      assert.ok(Math.abs(low) < 0.03, `feet at ${low}`); assert.ok(k === 2 ? top > 1.1 && top < 1.4 : top > 1.6 && top < 1.95, `height ${top}`);
      // Both sides alike: nothing missing or pulled out of shape.
      let l = 0; let r = 0; for (let i = 0; i < n; i++) if (p.info[i * 4] < 5) { l = Math.max(l, p.position[i * 4]); r = Math.min(r, p.position[i * 4]); } assert.ok(Math.abs(l + r) / 8192 < 0.04, `${l} ${r}`);
    });
  }
  assert.ok(PHONE_WALKERS * 2300 < 70000, 'the phone\'s whole near crowd'); assert.ok(WALKER_CAP.balanced >= 100);
});

test('every movement keeps a body in one piece: feet on the ground, limbs their own length, joints inside a person\'s range', () => {
  for (const { joints: J } of load('people.bin')) for (const name of CLIP_NAMES) for (let f = 0; f < 32; f++) {
    const p = clipPose(name, f / 32); const M = skeleton(J, p); const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const [bone, a, b] of [[3, 3, 5], [4, 4, 6], [5, 5, 7], [6, 6, 8], [9, 9, 11], [10, 10, 12]]) assert.ok(Math.abs(len(apply(M[bone], J[a]), apply(M[bone], J[b])) - len(J[a], J[b])) < 1e-6);
    for (const [up, dn, j] of [[3, 5, 5], [5, 7, 7], [9, 11, 11], [0, 1, 1], [1, 2, 2], [0, 3, 3], [1, 9, 9]]) assert.ok(len(apply(M[up], J[j]), apply(M[dn], J[j])) < 1e-6, `${name}: joint ${j} apart`);
    let low = 9; for (const k of [0, 1]) for (const z of [-0.07, 0.17]) low = Math.min(low, apply(M[7 + k], [J[7 + k][0], 0, J[7 + k][2] + z])[1]);
    assert.ok(Math.abs(low - p.hop) < 1e-6, `${name}: feet at ${low}`);
    for (const l of [p.legL, p.legR]) assert.ok(l[1] >= 0 && l[1] < 2.3 && l[0] > -0.8 && l[0] < 1.7, `${name} knee ${l}`); for (const a of [p.armL, p.armR]) assert.ok(a[2] >= 0 && a[2] < 2.5, `${name} elbow ${a[2]}`);
  }
});

test('the crowd is a real mix of heritages, women, men and children, in clothes of every kind', () => {
  const her = {}; const kind = {}; const fit = {}; const N = 3000; for (let i = 0; i < N; i++) { const l = walkerLook(i); her[l.heritage] = (her[l.heritage] || 0) + 1; kind[l.kind] = (kind[l.kind] || 0) + 1; fit[l.fit] = (fit[l.fit] || 0) + 1; assert.ok(HERITAGE[l.heritage].skin.includes(l.skin)); assert.deepEqual(walkerLook(i), l, 'the same person every time'); }
  for (let h = 0; h < HERITAGE.length; h++) assert.ok(her[h] / N > 0.07 && her[h] / N < 0.36, `heritage ${h}: ${her[h]}`); assert.ok(kind[2] / N > 0.08 && kind[0] / N > 0.35 && kind[1] / N > 0.35); assert.ok(Object.keys(fit).length >= 6);
  assert.ok(PLACES.every((p) => p.people.some((q) => q.kind === 2)), 'children in every place');
});

test('in the restaurants, shops, park and airport nobody walks through anybody or a building', () => {
  const boxes = placeBoxes(); const clips = new Set();
  for (const pl of PLACES) { pl.people.forEach((p) => clips.add(p.clip)); assert.ok(pl.people.length >= 20, pl.id);
    for (let t = 0; t < 300; t += 0.5) { const a = pl.people.map((p) => personAt(p, t));
      for (let i = 0; i < a.length; i++) { assert.ok(Number.isFinite(a[i].x + a[i].z + a[i].ry)); assert.ok(!boxes.some((b) => Math.abs(a[i].x - b.x) < b.hw && Math.abs(a[i].z - b.z) < b.hd), `${pl.id} ${i} in a wall`); for (let j = i + 1; j < a.length; j++) assert.ok(Math.hypot(a[i].x - a[j].x, a[i].z - a[j].z) > 0.42, `${pl.id}: ${i} (${pl.people[i].clip}) and ${j} (${pl.people[j].clip}) at ${t} s, ${a[i].x.toFixed(1)}, ${a[i].z.toFixed(1)}`); } } }
  for (const c of clips) assert.ok(CLIP_NAMES.includes(c), c); assert.ok(clips.size >= 12, 'people doing different things');
});

test('close-ups go all over the city, never the tower\'s foot, and start clear of the walls', () => {
  assert.ok(SHOTS.length >= 10); const boxes = placeBoxes();
  for (const s of SHOTS) { assert.ok(Math.hypot(s.at[0], s.at[2]) > 150, s.id); for (const u of [0, 15]) for (const d of [14, 17]) { const D = d * (s.dist || 1); const x = s.at[0] + s.drift[0] * u + D * Math.sin(s.phi) * Math.cos(s.theta); const z = s.at[2] + s.drift[1] * u + D * Math.sin(s.phi) * Math.sin(s.theta); assert.ok(!boxes.some((b) => Math.abs(x - b.x) < b.hw + 0.5 && Math.abs(z - b.z) < b.hd + 0.5), `${s.id} in a wall`); } }
});

test('aircraft land and take off on the runway, clear of each other and of the parked ones', () => {
  for (let t = 0; t < 160; t += 0.25) { const a = flightAt(0, t); const b = flightAt(1, t); for (const f of [a, b]) { assert.equal(f.z, RUNWAY_Z); assert.ok(f.y >= 0); if (f.on && f.y === 0) assert.ok(Math.abs(f.x - AIRPORT.x) < AIRPORT.hw + 60, `on the ground at ${f.x}`); } if (a.on && b.on) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 80, `${t} s: ${a.x} ${b.x}`); }
  assert.ok(STANDS.every((s, i) => i === 0 || s - STANDS[i - 1] > 40)); assert.equal(inPlace(0, 0), null);
});
