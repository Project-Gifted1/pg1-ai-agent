// The Cycles reel's look on the live City (cycles-reel/nov24-render):
// the rules shared by the live shader and the reel, checked on their own.
//   - night occupancy: lit-window share within 10-40%, the reel's dark and busy floors and dark buildings;
//   - the same seeds as the reel (Python's random.Random, bit for bit);
//   - no stacked tiers: one slender setback on ~30% of tall glass/metal towers;
//   - crown LED bands on ~22% of towers over 70 m at most, one each;
//   - the lane paint: dashed centre line (3 m on, 6 m off), solid edge lines, one mesh;
//   - the airliner: straight, level, constant speed, 60 m clear of the tower;
//   - the camera: smoothed recorded paths (no judder);
//   - the phone tiers keep render scale >= 0.8.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three/three.module.min.js';
import { pyRandom, reelSetback, reelCrown, SETBACK, CROWN, OCCUPANCY, buildingOccupancy, floorFactor, litShare, hash3, pgHash, WINDOW_STYLE, NIGHT_SKY, minRenderScale, PHONE_MIN_SCALE } from '../public/kingdom/kingdom-look.js';
import { lanePaintGeometry, lanePaintRoads, LANE_PAINT, farTrafficCars, FAR_TRAFFIC } from '../public/kingdom/kingdom-world.js';
import { AIRLINER, airlinerLine, airlinerAt, airlinerStep, airlinerThrough } from '../public/kingdom/kingdom-flight.js';
import { smoothCamera, pathJerk, poseAt, cameraPosition, CAM_SMOOTH } from '../lib/showcase/shots.mjs';
import { planReelShot, followPose } from '../lib/showcase/reel.mjs';
import { kingdomSettings } from '../public/kingdom/kingdom-scene.js';

test('the same seeds as the reel: CPython random.Random, bit for bit', () => {
  const a = pyRandom(42); assert.equal(a.random(), 0.6394267984578837); assert.equal(a.random(), 0.025010755222666936);
  assert.equal(pyRandom(0).random(), 0.8444218515250481);
  assert.equal(pyRandom(2 ** 40 + 5).random(), 0.5043802970418443, 'seeds over 32 bits');
  // pg1_buildings.build and _crown draws for building records (seed, x, z), from Python.
  const ref = [[12, 101.37, -245.81, 0.18294469872082386, 0.2891420707204777], [500, -33.2, 77.77, 0.9018838300673018, 0.33254322353937094], [996, 1234.5, -987.65, 0.17587207112172243, 0.9497895997552064], [321, -640.01, 15.5, 0.34772542275679974, 0.35203550070832335]];
  for (const [s, x, z, build, crown] of ref) {
    assert.equal(pyRandom(Math.trunc(s * 1000) + Math.trunc(x * 7) + Math.trunc(z * 13)).random(), build);
    assert.equal(pyRandom(Math.trunc(s * 7919) + Math.trunc(x * 3) + Math.trunc(z * 5) + 17).random(), crown);
  }
  // A glass tower over 80 m with the first draw under 0.3 takes the setback; over, it rises straight.
  assert.equal(reelSetback({ x: 101.37, z: -245.81, h: 120, seed: 12, style: 0 }), true);
  assert.equal(reelSetback({ x: -33.2, z: 77.77, h: 120, seed: 500, style: 0 }), false);
  assert.equal(reelSetback({ x: 101.37, z: -245.81, h: 79, seed: 12, style: 0 }), false, 'not under 80 m');
  assert.equal(reelSetback({ x: 101.37, z: -245.81, h: 120, seed: 12, style: 1 }), false, 'never on stone');
});

test('the hash the facade shader uses (lowbias32): whole numbers to [0, 1), well spread', () => {
  assert.equal(pgHash(0), 0); assert.equal(pgHash(1), pgHash(1));
  let sum = 0; const n = 20000; for (let i = 0; i < n; i++) { const v = hash3(i, 7, 13); assert.ok(v >= 0 && v < 1); sum += v; }
  assert.ok(Math.abs(sum / n - 0.5) < 0.01, `mean ${sum / n}`);
});

test('windows at night: 10-40% lit, the reel\'s occupancy (dark buildings, dark and busy floors)', () => {
  let lit = 0; let all = 0; let dark = 0; const shares = [];
  for (let seed = 0; seed < 997; seed++) {
    const style = seed % 6 === 5 ? 1 : seed % 6;
    const cols = Math.round(24 / WINDOW_STYLE.cell[style]) * 4; const floors = 20;
    const sh = litShare(seed, style, cols, floors);
    shares.push(sh); lit += sh * cols * floors; all += cols * floors;
    if (buildingOccupancy(seed) < OCCUPANCY.min) dark++;
  }
  const share = lit / all;
  assert.ok(share >= 0.1 && share <= 0.4, `lit share ${share.toFixed(3)}`);
  assert.ok(dark / 997 > 0.1 && dark / 997 < 0.2, `nearly dark buildings ${(dark / 997).toFixed(3)} (about 15%)`);
  // Each lit building's own occupancy is 10-38%.
  for (let seed = 0; seed < 997; seed++) { const o = buildingOccupancy(seed); assert.ok(o <= 0.38 + 1e-9, `${seed}: ${o}`); if (o >= 0.1) assert.ok(o >= 0.1); }
  let darkF = 0; let busyF = 0; const N = 50000;
  for (let i = 0; i < N; i++) { const f = floorFactor(i % 997, Math.floor(i / 997)); if (f < 1) darkF++; if (f > 1) busyF++; }
  assert.ok(Math.abs(darkF / N - 0.22) < 0.02, `dark floors ${(darkF / N).toFixed(3)}`);
  assert.ok(Math.abs(busyF / N - 0.14) < 0.02, `busy floors ${(busyF / N).toFixed(3)}`);
  // Offices light in runs along a floor (glass: 6 panes), homes window by window.
  assert.equal(WINDOW_STYLE.run[0], 6); assert.equal(WINDOW_STYLE.run[1], 1);
});

test('no stacked tiers: one slender setback on ~30% of glass and metal towers over 80 m only', () => {
  let tall = 0; let set = 0;
  for (let i = 0; i < 4000; i++) {
    const rec = { x: (i * 37.31) % 900 - 450, z: (i * 91.17) % 900 - 450, h: 81 + (i % 80), seed: i % 997, style: i % 2 ? 0 : 3 };
    tall++; if (reelSetback(rec)) set++;
    assert.equal(reelSetback({ ...rec, h: 60 }), false);
    assert.equal(reelSetback({ ...rec, kind: 'round' }), false);
  }
  assert.ok(Math.abs(set / tall - SETBACK.share) < 0.03, `${(set / tall).toFixed(3)} with a setback`);
  assert.equal(SETBACK.topFrac, 0.16); assert.equal(SETBACK.inset, 0.07);
});

test('crown LED bands: at most ~22% of towers over 70 m, one band each, never on a twisted tower', () => {
  let n = 0; let banded = 0;
  for (let i = 0; i < 4000; i++) {
    const kind = ['box', 'round', 'taper'][i % 3];
    const rec = { kind, x: (i * 13.7) % 800 - 400, z: (i * 7.9) % 800 - 400, h: 70 + (i % 90), seed: i % 997, style: 1 + (i % 2) };
    n++; const c = reelCrown(rec); if (c) banded++;
    assert.ok(c >= 0 && c <= 7);
    assert.equal(reelCrown({ ...rec, h: 60 }), 0, 'not under 70 m');
    assert.equal(reelCrown({ ...rec, kind: 'twist' }), 0);
  }
  assert.ok(banded / n > 0.17 && banded / n < 0.27, `${(banded / n).toFixed(3)} banded`);
  assert.equal(CROWN.minH, 70);
});

test('the lane paint: dashed centre lines (3 m on, 6 m off) and solid edge lines, one merged mesh', () => {
  assert.equal(LANE_PAINT.dash, 3); assert.equal(LANE_PAINT.gap, 6);
  const g = lanePaintGeometry(THREE, { radius: 900 });
  const pos = g.attributes.position.array; const tris = pos.length / 9;
  assert.ok(tris > 2000, `${tris} triangles`);
  // Every quad lies flat a hair over the asphalt and faces up.
  for (let i = 1; i < pos.length; i += 3) assert.ok(Math.abs(pos[i] - LANE_PAINT.y) < 1e-6);
  for (let i = 0; i < pos.length; i += 9) { const ux = pos[i + 3] - pos[i]; const uz = pos[i + 5] - pos[i + 2]; const vx = pos[i + 6] - pos[i]; const vz = pos[i + 8] - pos[i + 2]; assert.ok(uz * vx - ux * vz > 0, 'faces up'); }
  // Along one east-west road: dashes 3 m long every 9 m, and two solid edge lines nearly its whole length.
  const road = lanePaintRoads({ radius: 900 }).find((r) => r.axis === 'x');
  const quads = []; for (let i = 0; i < pos.length; i += 18) { const xs = [pos[i], pos[i + 3], pos[i + 6]]; const zs = [pos[i + 2], pos[i + 5], pos[i + 8]]; quads.push({ x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }); }
  const on = quads.filter((q) => Math.abs((q.z0 + q.z1) / 2 - road.c) < 0.01 && q.z1 - q.z0 < 0.2);
  const dashes = on.filter((q) => q.x1 - q.x0 < 3.01).sort((a, b) => a.x0 - b.x0);
  assert.ok(dashes.length > 100, `${dashes.length} dashes`);
  for (let i = 1; i < dashes.length; i++) assert.ok(Math.abs(dashes[i].x0 - dashes[i - 1].x0 - 9) < 1e-6, 'every 9 m');
  for (const q of dashes) assert.ok(Math.abs(q.x1 - q.x0 - 3) < 1e-6, '3 m dashes');
  const edges = quads.filter((q) => Math.abs(Math.abs((q.z0 + q.z1) / 2 - road.c) - (8 - LANE_PAINT.edgeIn)) < 0.01 && q.x1 - q.x0 > 1000);
  assert.ok(edges.length >= 2, 'two solid edge lines');
});

test('far traffic: gaps of 22-70 m, steady speeds, beyond the simulated network', () => {
  const hide = [6 * 160 + 16, -(4 * 160 + 56), 165 + 4 * 160 + 16];
  const cars = farTrafficCars({ radius: 1600, hide });
  assert.ok(cars.length > 1000, `${cars.length} cars`);
  for (const c of cars) assert.ok(c.v >= FAR_TRAFFIC.vMin && c.v <= FAR_TRAFFIC.vMax);
  const byLane = new Map(); for (const c of cars) { const k = `${c.axis}|${c.c}|${c.dir}|${c.from}`; if (!byLane.has(k)) byLane.set(k, []); byLane.get(k).push(c.s0); }
  for (const list of byLane.values()) for (let i = 1; i < list.length; i++) { const gap = list[i] - list[i - 1]; assert.ok(gap >= FAR_TRAFFIC.gapMin - 1e-9 && gap <= FAR_TRAFFIC.gapMax + 1e-9, `gap ${gap}`); }
});

test('the airliner: a straight line at a constant speed and a steady height, 60 m clear of the tower', () => {
  const routes = [{ from: [3200, 700, -1500], to: [-3200, 260, 700], v: 72 }, { from: [-300, 400, 10], to: [300, 400, -10], v: 80 }];
  for (const rt of routes) {
    const p = airlinerLine(rt);
    const pts = []; for (let i = 0; i < 600; i++) { airlinerStep(p, 1 / 30); pts.push(airlinerAt(p)); }
    const y0 = pts[0].y; let minR = Infinity;
    for (let i = 1; i < pts.length; i++) {
      assert.equal(pts[i].y, y0, 'steady height');
      assert.equal(pts[i].pitch, 0);
      const step = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      if (step < 100) assert.ok(Math.abs(step - rt.v / 30) < 1e-6, `constant speed ${step}`);
    }
    // Straight: every point on one line.
    const d = [pts[599].x - pts[0].x, pts[599].z - pts[0].z]; const L = Math.hypot(...d);
    for (const q of pts) { const cross = Math.abs((q.x - pts[0].x) * d[1] - (q.z - pts[0].z) * d[0]) / L; assert.ok(cross < 1e-6, 'straight'); }
    // The whole line keeps 60 m from the tower.
    for (let s = 0; s <= p.len; s += 5) { const q = airlinerAt(p, s); minR = Math.min(minR, Math.hypot(q.x, q.z)); }
    assert.ok(minR >= AIRLINER.towerClear - 1e-6, `closest ${minR.toFixed(1)} m`);
    // It starts and ends its line deep in the haze, never in the city.
    assert.ok(Math.hypot(airlinerAt(p, 0).x, airlinerAt(p, 0).z) > 8000);
  }
  // Aimed once through a point beside the tower (the showcase): still level, straight and 60 m clear.
  const p = airlinerThrough(airlinerLine(routes[0]), [10, 300, 5], 2);
  assert.equal(airlinerAt(p).y, 300); for (let s = 0; s <= p.len; s += 5) { const q = airlinerAt(p, s); assert.ok(Math.hypot(q.x, q.z) >= 60 - 1e-6); }
});

test('the camera: recorded follow paths are smoothed (no judder or lurch)', () => {
  assert.equal(CAM_SMOOTH['probe-arrives'], 4);
  const plan = planReelShot('probe-arrives', {});
  const raw = []; for (let i = 0; i < 135; i++) { const t = i / 134; raw.push(followPose(poseAt(plan, t), { x: -300 + 600 * t + (i % 2 ? 2.5 : -2.5), y: 30 + (i % 3) * 1.2, z: -200 + 100 * t }, t)); }
  const sm = smoothCamera(raw, 4);
  assert.equal(sm.length, raw.length);
  // The judder (frame-to-frame wobble) after the lock-on is gone.
  const wobble = (ps, a, b) => { const P = ps.map(cameraPosition); let w = 0; for (let i = a; i < b; i++) w = Math.max(w, Math.hypot(...[0, 1, 2].map((k) => P[i + 1][k] - 2 * P[i][k] + P[i - 1][k]))); return w; };
  assert.ok(wobble(sm, 40, 120) < wobble(raw, 40, 120) * 0.15, `${wobble(sm, 40, 120).toFixed(3)} vs ${wobble(raw, 40, 120).toFixed(3)}`);
  assert.ok(pathJerk(sm) < pathJerk(raw));
  // The first frames hold still while the follow settles; the poses stay valid.
  const p0 = cameraPosition(sm[0]); const p8 = cameraPosition(sm[8]); assert.ok(Math.hypot(p0[0] - p8[0], p0[1] - p8[1], p0[2] - p8[2]) < 1e-9);
  for (const p of sm) { assert.ok(p.dist > 0 && Number.isFinite(p.theta) && p.phi > 0 && p.phi < Math.PI && p.fov > 0); }
  // A path that never changes stays where it is.
  const still = smoothCamera(Array.from({ length: 20 }, () => ({ ...raw[0] })), 4); for (const p of still) assert.ok(Math.abs(p.dist - raw[0].dist) < 1e-9);
});

test('the phone tiers keep the render scale at 0.8 or more', () => {
  assert.equal(PHONE_MIN_SCALE, 0.8); assert.equal(minRenderScale({ coarse: true }), 0.8);
  for (const tier of ['phone', 'balanced', 'cinematic']) {
    const s = kingdomSettings(tier, { coarse: true, memory: 4 });
    assert.ok(s.pixelRatio / (s.outputPixelRatio || 2) >= 0.8 - 1e-9, `${tier}: ${s.pixelRatio} of ${s.outputPixelRatio}`);
    // The desktop-only look stays off a phone: film grain and fringing.
    if (s.post && s.post.finish) assert.equal(s.post.finish.film, false, `${tier}: no grain on a phone`);
  }
  assert.equal(kingdomSettings('cinematic', { coarse: false }).post.finish.film, true);
  assert.equal(kingdomSettings('cinematic', { coarse: false }).post.dof, false, 'no depth of field');
});

test('the night grade: the reel\'s sky from horizon to zenith', () => {
  assert.deepEqual(NIGHT_SKY.horizon, [0.035, 0.045, 0.085]);
  assert.deepEqual(NIGHT_SKY.zenith, [0.004, 0.01, 0.04]);
});
