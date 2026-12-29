// PG1 City: nothing that flies goes through a building. Pure (no three.js),
// shared by the live City and the Showcase render (the same actors), and
// tested on its own (tests/kingdom-flight.test.mjs) and against the drawn
// city (tests/browser/kingdom-flight.browser.test.mjs).
//
//   footprint(w, d, ry, shape)         a building's axis-aligned half extents
//                                      (exact for a box turned by ry)
//   flightFloor(obstacles, x, z, o)    the lowest height a drone may fly at
//                                      over (x, z): the highest roof within
//                                      its radius plus the clearance; 0 over
//                                      open ground
//   ringAltitude(obstacles, ring, alt) a patrol ring's height, raised over
//                                      every roof the whole ring passes
//   aheadFloor(obstacles, a, vx, vz)   the floor along the next few seconds
//                                      of a straight flight (climbs start
//                                      before a building, never at its wall)
//   insideBox(boxes, x, y, z, pad)     the box a point is inside, or null

// A drone's half span (the scale-5.2 quad with its rotors) plus a gap, and
// the height kept over a roof (above the bob and the nav lights).
export const DRONE_RADIUS = 9;
export const DRONE_CLEARANCE = 12;
// Climb rate (m/s) towards a building ahead, and how far ahead (s) it looks.
export const CLIMB_RATE = 45;
export const LOOK_AHEAD_S = [0.5, 1, 1.5, 2, 3, 4];

export function footprint(w, d, ry = 0, shape = 'box') {
  // A twisted tower turns through its height: its widest reach is the diagonal.
  if (shape === 'twist') { const r = Math.hypot(w, d) / 2; return { hw: r, hd: r }; }
  const c = Math.abs(Math.cos(ry)); const s = Math.abs(Math.sin(ry));
  return { hw: (c * w + s * d) / 2, hd: (s * w + c * d) / 2 };
}

export function flightFloor(obstacles, x, z, { radius = DRONE_RADIUS, clearance = DRONE_CLEARANCE } = {}) {
  if (!obstacles || !obstacles.topAt) return 0;
  const top = obstacles.topAt(x, z, radius);
  return top > 0 ? top + clearance : 0;
}

export function ringAltitude(obstacles, ring, alt, { samples = 720, ...o } = {}) {
  let y = alt;
  for (let k = 0; k < samples; k++) {
    const a = (k / samples) * Math.PI * 2;
    y = Math.max(y, flightFloor(obstacles, Math.sin(a) * ring, -Math.cos(a) * ring, o));
  }
  return y;
}

export function aheadFloor(obstacles, a, vx, vz, o = {}) {
  let y = flightFloor(obstacles, a.x, a.z, o);
  if (!Number.isFinite(vx) || !Number.isFinite(vz) || Math.hypot(vx, vz) < 0.5) return y;
  for (const s of LOOK_AHEAD_S) y = Math.max(y, flightFloor(obstacles, a.x + vx * s, a.z + vz * s, o));
  return y;
}

// One step of the rule for a flying agent: never below the floor here
// (hard), and climbing early towards the floor ahead (eased, so no pop).
export function keepClear(obstacles, a, dt, o = {}) {
  const vx = a.lx === undefined ? 0 : (a.x - a.lx) / Math.max(dt, 1e-3);
  const vz = a.lz === undefined ? 0 : (a.z - a.lz) / Math.max(dt, 1e-3);
  const here = flightFloor(obstacles, a.x, a.z, o);
  const ahead = aheadFloor(obstacles, a, vx, vz, o);
  if (a.y < ahead) a.y = Math.min(ahead, a.y + CLIMB_RATE * dt);
  if (a.y < here) a.y = here;
  a.lx = a.x; a.lz = a.z;
  return a.y;
}

export function insideBox(boxes, x, y, z, pad = 0) {
  for (const b of boxes) {
    if (x > b.min[0] - pad && x < b.max[0] + pad && y > b.min[1] - pad && y < b.max[1] + pad && z > b.min[2] - pad && z < b.max[2] + pad) return b;
  }
  return null;
}

// --- drones keep out of each other's way ------------------------------------------------
// A drone's reach in its own scale: its half diagonal, and how far it reaches
// above and below (leaning included); a slung crate hangs lower (a.sling).
export const DRONE_REACH = Object.freeze({ r: 1.55, up: 0.8, down: 0.9, bob: 1.3 });
const over = (hi, lo) => (hi.sling ? 2.3 : DRONE_REACH.down) * hi.scale + DRONE_REACH.up * lo.scale + DRONE_REACH.bob;
export function tooClose(a, b, pad = 0) {
  const R = (a.scale + b.scale) * DRONE_REACH.r + pad; const dx = a.x - b.x; if (Math.abs(dx) >= R) return false; const dz = a.z - b.z; if (Math.abs(dz) >= R || dx * dx + dz * dz >= R * R) return false;
  const hi = a.y >= b.y ? a : b; return hi.y - (hi === a ? b : a).y < over(hi, hi === a ? b : a) - 1e-6;
}
// One step for every flyer, in order of right of way: a later one climbs over
// an earlier one, early when they are closing (eased), and at once if they
// would touch. Only ever upwards, so no roof is met on the way.
export function keepApart(list, dt) {
  for (let i = 0; i < list.length; i++) {
    const a = list[i]; const vx = a.ax === undefined ? 0 : (a.x - a.ax) / Math.max(dt, 1e-3); const vz = a.az === undefined ? 0 : (a.z - a.az) / Math.max(dt, 1e-3);
    a.svx = Math.hypot(vx, vz) > 160 ? 0 : vx; a.svz = Math.hypot(vx, vz) > 160 ? 0 : vz; a.ax = a.x; a.az = a.z;
    let ease = a.y;
    for (let j = 0; j < i; j++) {
      const b = list[j]; const R = (a.scale + b.scale) * DRONE_REACH.r; const dx = a.x - b.x; const dz = a.z - b.z;
      if (Math.abs(dx) > R + 120 || Math.abs(dz) > R + 120) continue;
      const need = over(a, b); if (a.y >= b.y + need || a.y < b.y - over(b, a)) continue;
      // Their closest point in the next 1.6 s.
      const wx = a.svx - (b.svx || 0); const wz = a.svz - (b.svz || 0); const w2 = wx * wx + wz * wz; const s = w2 > 0.01 ? Math.max(0, Math.min(1.6, -(dx * wx + dz * wz) / w2)) : 0;
      if (Math.hypot(dx + wx * s, dz + wz * s) < R + 1) ease = Math.max(ease, b.y + need);
    }
    if (ease > a.y) a.y = Math.min(ease, a.y + CLIMB_RATE * dt);
    for (let n = 0; n < i; n++) { let up = false; for (let j = 0; j < i; j++) if (tooClose(a, list[j])) { a.y = list[j].y + over(a, list[j]); up = true; } if (!up) break; }
  }
}

// --- airliners (the reel's: one straight, steady line each) ---------------------------
// An airliner flies one straight line at a constant speed and a steady
// height: no loop in view, no re-aiming, no stutter, no height change, no
// pause. Its line passes at least AIRLINER.towerClear (horizontally) from
// the PG1 Tower at the origin, and so far out past the city (AIRLINER.reach
// each way from the closest point) that it starts and ends deep in the haze;
// only there, out of sight, does it begin its line again.
export const AIRLINER = Object.freeze({ towerClear: 60, reach: 9000 });
// route: { from: [x, y, z], to: [x, y, z], v } (metres, m/s); the height is
// the route's mean, raised by `lift` (to clear every roof under it).
export function airlinerLine(route, { lift = 0 } = {}) {
  const dx = route.to[0] - route.from[0]; const dz = route.to[2] - route.from[2]; const L = Math.hypot(dx, dz) || 1;
  const dir = [dx / L, dz / L];
  const y = (route.from[1] + route.to[1]) / 2 + lift;
  // The line's closest point to the tower, pushed out to towerClear.
  const mid = [(route.from[0] + route.to[0]) / 2, (route.from[2] + route.to[2]) / 2];
  return keepLineClear({ o: [0, 0], dir, y, v: route.v, len: 2 * AIRLINER.reach, s: 0 }, mid);
}
// The line through `through` [x, z] along p.dir, at least towerClear from the
// tower; its start AIRLINER.reach before the closest point to the tower.
export function keepLineClear(p, through) {
  const n = [-p.dir[1], p.dir[0]];
  let off = through[0] * n[0] + through[1] * n[1];
  if (Math.abs(off) < AIRLINER.towerClear) off = (off < 0 ? -1 : 1) * AIRLINER.towerClear;
  const c = [n[0] * off, n[1] * off];
  return { ...p, o: [c[0] - p.dir[0] * AIRLINER.reach, c[1] - p.dir[1] * AIRLINER.reach], len: 2 * AIRLINER.reach };
}
// Where it is after s metres along the line, level (no pitch).
export function airlinerAt(p, s = p.s) {
  return { x: p.o[0] + p.dir[0] * s, y: p.y, z: p.o[1] + p.dir[1] * s, heading: Math.atan2(p.dir[0], p.dir[1]), pitch: 0 };
}
// One step: on at its steady speed; past the far end (deep in the haze) it starts its line again.
export function airlinerStep(p, dt) { p.s += p.v * dt; if (p.s > p.len) p.s -= p.len; return p; }
// The showcase's "an airliner crosses the view": its line through `point`
// ([x, y, z]), reaching it in `inSeconds`, same heading and speed, level at
// the point's height (raised to clear roofs) and clear of the tower.
export function airlinerThrough(p, point, inSeconds = 2, { minY = 0 } = {}) {
  const q = keepLineClear({ ...p, y: Math.max(point[1], minY) }, [point[0], point[2]]);
  // The point's distance along the new line, minus what it flies in inSeconds.
  const along = (point[0] - q.o[0]) * q.dir[0] + (point[2] - q.o[1]) * q.dir[1];
  q.s = Math.max(0, along - p.v * inSeconds);
  return q;
}
