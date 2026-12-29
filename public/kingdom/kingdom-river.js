// PG1 City: the river's rules of the road for the boats real events bring.
// Pure (no three.js); tests/kingdom-river.test.mjs runs it for hours.
//
// The river is five strips, so nothing has to cross another boat's path:
//   the city's own boats    a lane each way, CITY_LANE from the middle
//   event boats, in         IN_Z, towards the city (from either end)
//   event boats, out        OUT_Z, away again
//   PG1's pilots            small loops of their own beside the pier
// An event boat follows the one ahead at a distance and turns round on the
// spot between the two middle strips. Every step is checked against every
// other event boat first: if it would touch one, the boat waits.

export const RIVER_MID = 120;
export const CITY_LANE = 13;
export const IN_Z = RIVER_MID - 3;
export const OUT_Z = RIVER_MID + 3;
export const PIER = Object.freeze({ x: 205, end: 100 });
export const BOAT_GAP = 6;      // metres kept to the boat ahead
export const TURN_S = 4;        // seconds to turn round
export const SPAWN_X = 1300;

// Do two hulls ({ x, z, heading, len, wid }) touch? Oriented boxes.
export function touching(a, b, pad = 0) {
  const ax = [[Math.sin(a.heading), Math.cos(a.heading)], [Math.cos(a.heading), -Math.sin(a.heading)]];
  const bx = [[Math.sin(b.heading), Math.cos(b.heading)], [Math.cos(b.heading), -Math.sin(b.heading)]];
  const dx = b.x - a.x; const dz = b.z - a.z; const ha = [a.len / 2 + pad, a.wid / 2 + pad]; const hb = [b.len / 2, b.wid / 2];
  for (const [ux, uz] of [...ax, ...bx]) {
    const reach = ha[0] * Math.abs(ux * ax[0][0] + uz * ax[0][1]) + ha[1] * Math.abs(ux * ax[1][0] + uz * ax[1][1]) + hb[0] * Math.abs(ux * bx[0][0] + uz * bx[0][1]) + hb[1] * Math.abs(ux * bx[1][0] + uz * bx[1][1]);
    if (Math.abs(dx * ux + dz * uz) >= reach) return false;
  }
  return true;
}
const afloat = (b) => !(b.fade <= 0.05);
const free = (a, next, hulls) => { const p = { len: a.len, wid: a.wid, ...next }; return !hulls.some((h) => h !== a && afloat(h) && touching(p, h, 0.2)); };

// A free place to come in from: behind everything already queued on that side.
export function spawnBoat(side, hulls, { len, wid, goalX }) {
  let x = SPAWN_X;
  for (const h of hulls) if (Math.sign(h.x) === side && Math.abs(h.x) + (h.len + len) / 2 + BOAT_GAP > x) x = Math.abs(h.x) + (h.len + len) / 2 + BOAT_GAP;
  return { x: side * x, y: -3.4, z: IN_Z, heading: -side * Math.PI / 2, len, wid, side, goalX, v: 0, turn: 0, still: 0 };
}

function along(a, dir, z, top, stopX, hulls, dt) {
  // The clear water ahead: to the next hull on this strip, and to the goal.
  let room = stopX === null ? Infinity : (stopX - a.x) * dir + 0.01;
  for (const h of hulls) {
    if (h === a || !afloat(h) || Math.abs(h.z - z) > (h.wid + a.wid) / 2 + (Math.abs(Math.cos(h.heading)) * h.len) / 2) continue;
    const d = (h.x - a.x) * dir; if (d > 0) room = Math.min(room, d - (h.len + a.len) / 2 - BOAT_GAP);
  }
  const want = Math.min(top, Math.sqrt(Math.max(0, 2 * 9 * room)));
  a.v = Math.max(0, Math.min(want, a.v + 14 * dt));
  const next = { x: a.x + dir * Math.min(a.v * dt, Math.max(0, room)), z, heading: dir * Math.PI / 2 };
  if (a.v > 0 && free(a, next, hulls)) Object.assign(a, next); else a.v = 0;
  a.still = a.v < 0.3 ? a.still + dt : 0;
}
// Towards the city. True once it is there, or waiting behind boats close to it.
export function sailIn(a, hulls, dt, top) {
  along(a, -a.side, IN_Z, top, a.goalX, hulls, dt);
  return Math.abs(a.goalX - a.x) < 3 || (a.still > 1.5 && Math.abs(a.goalX - a.x) < 260);
}
// Turned round, and away. True once it is far enough out to fade.
export function sailOut(a, hulls, dt, top, farX) {
  if (a.turn < 1) {
    const k = Math.min(1, a.turn + dt / TURN_S); const e = k * k * (3 - 2 * k); const ang = e * Math.PI;
    const next = { x: a.x, z: RIVER_MID - 3 * Math.cos(ang), heading: -a.side * Math.PI / 2 + ang };
    if (free(a, next, hulls)) { Object.assign(a, next); a.turn = k; a.v = 0; }
    return false;
  }
  along(a, a.side, OUT_Z, top, null, hulls, dt);
  return Math.abs(a.x) > farX;
}
