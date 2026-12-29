// PG1 City: no boat goes through another boat, or through the pier; no drone
// through another drone (public/kingdom/kingdom-river.js, kingdom-flight.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { touching, spawnBoat, sailIn, sailOut, CITY_LANE, RIVER_MID, PIER } from '../public/kingdom/kingdom-river.js';
import { keepApart, tooClose } from '../public/kingdom/kingdom-flight.js';
import { createTraffic } from '../public/kingdom/kingdom-traffic.js';
const rng = (s) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };

test('two hours of a busy river: event boats, cargo ships and the city\'s own boats never touch, and nobody is stuck', () => {
  const r = rng(5); const traffic = createTraffic({ density: 0.05, pedestrians: 0 }); let boats = []; let hits = 0; let left = 0; let sent = 0; let worst = 0; const dt = 1 / 15;
  const pier = { x: PIER.x, z: (75 + PIER.end) / 2, heading: 0, len: PIER.end - 75, wid: 14 };
  for (let i = 0; i < 7200 * 15; i++) {
    if (i % 300 === 0 && boats.length < 20) { const n = 1 + Math.floor(r() * 3); const ally = r() < 0.3; const side = ally || r() < 0.6 ? 1 : -1; for (let k = 0; k < (ally ? 1 : n); k++) { boats.push({ ...spawnBoat(side, boats, ally && r() < 0.5 ? { len: 30, wid: 7, goalX: 213 } : { len: 15, wid: 4.2, goalX: ally ? 213 : side * (55 + k * 21) }), ally, fade: 1, t: 0, phase: 'in' }); sent++; } }
    for (const b of boats) {
      b.t += dt; if (b.phase === 'in') { if (sailIn(b, boats, dt, 30)) { b.phase = 'hold'; b.hold = b.ally ? 18 : 2.4; } }
      else if (b.phase === 'hold') { b.hold -= dt; if (b.hold <= 0) b.phase = b.ally ? 'fade' : 'out'; } else if (b.phase === 'fade') b.fade -= dt * 0.3; else if (sailOut(b, boats, dt, 30, 700)) b.fade -= dt * 0.6;
    }
    left += boats.filter((b) => b.fade <= 0).length; boats = boats.filter((b) => b.fade > 0);
    traffic.step(dt, []); if (i % 3) continue;
    const all = [...boats.filter((b) => b.fade > 0.05), ...traffic.boats, pier];
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) if (touching(all[a], all[b])) hits++;
    worst = Math.max(worst, ...boats.map((b) => b.t));
  }
  assert.equal(hits, 0); assert.ok(sent > 300 && left > sent - 25, `${left} of ${sent} left again`); assert.ok(worst < 300, `the longest stay was ${worst.toFixed(0)} s`);
  assert.ok(CITY_LANE < 20 && RIVER_MID === 120);
});

test('drones sent through one another keep apart, climb smoothly and never sink under a roof they had cleared', () => {
  const r = rng(9); const fly = Array.from({ length: 90 }, (_, i) => ({ x: r() * 300 - 150, y: 60 + r() * 60, z: r() * 300 - 150, scale: i % 3 ? 2.6 : 5.2, g: null, s: 20 + r() * 40 })); let hits = 0; let jump = 0; const dt = 1 / 30;
  for (let i = 0; i < 1; i++) keepApart(fly, dt);
  for (let n = 0; n < 30 * 240; n++) {
    for (const a of fly) { if (!a.g || Math.hypot(a.g.x - a.x, a.g.z - a.z) < 3) a.g = { x: r() * 300 - 150, y: 60 + r() * 60, z: r() * 300 - 150 }; const d = Math.hypot(a.g.x - a.x, a.g.y - a.y, a.g.z - a.z) || 1; const k = Math.min(1, a.s * dt / d); a.was = a.y; a.x += (a.g.x - a.x) * k; a.y += (a.g.y - a.y) * k; a.z += (a.g.z - a.z) * k; }
    const y = fly.map((a) => a.y); keepApart(fly, dt); fly.forEach((a, i) => { assert.ok(a.y >= y[i] - 1e-9); if (a.y - a.was > 6) jump++; });
    for (let a = 0; a < fly.length; a++) for (let b = a + 1; b < fly.length; b++) if (tooClose(fly[a], fly[b])) hits++;
  }
  assert.equal(hits, 0); assert.ok(jump / (30 * 240 * 90) < 0.002, `${jump} sudden climbs`);
});
