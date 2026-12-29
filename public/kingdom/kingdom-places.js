// PG1 City: the places people go. A restaurant square with shops and a
// market, the shopping centre's entrance, a park with a playground, and an
// airport with aircraft coming and going. Each place is one merged mesh (and
// one for its signs), drawn only when the camera is near, with its own
// people doing what people do there (kingdom-people.js CLIPS). Generic trades
// only: no real brand. Scenery: never an event, never counted.
//
//   SQUARE, MALL, PARK, AIRPORT      where they are (metres; north is -z)
//   PLACES                           their people (pure: personAt(p, t))
//   SHOTS                            where the director's close-ups look
//   placeBoxes()                     their buildings, for the camera and the city
//   inPlace(x, z, m)                 ground the city keeps free for them
//   createPlaces(THREE, root, o)     the meshes; update(cam, t, dark)
import { airlinerGeometry, fleetMaterial } from './kingdom-vehicles.js';
import { FITS, FLAGS } from './kingdom-people.js';

export const SQUARE = Object.freeze({ x: 240, z: -280, hw: 68, hd: 68 });
export const MALL = Object.freeze({ x: 240, z: -120, front: -88, hw: 50, z1: -50 });
export const PARK = Object.freeze({ x: -240, z: -118, hw: 21, hd: 17 });
export const AIRPORT = Object.freeze({ x: 2150, z: -560, hw: 460, hd: 215 });
const A = AIRPORT;
export const NEAR_M = 420; export const NEAR_AIRPORT_M = 1300;

export function inPlace(x, z, m = 0) {
  if (Math.abs(x - SQUARE.x) < SQUARE.hw + m && Math.abs(z - SQUARE.z) < SQUARE.hd + m) return 'square';
  if (Math.abs(x - MALL.x) < MALL.hw + m && z > MALL.front - m && z < MALL.z1 + m) return 'mall';
  if (Math.abs(x - PARK.x) < PARK.hw + m && Math.abs(z - PARK.z) < PARK.hd + m) return 'park';
  if (Math.abs(x - A.x) < A.hw + m && Math.abs(z - A.z) < A.hd + m) return 'airport';
  return null;
}
// Buildings: centre, half sizes, height. front: which way the doors face.
const RESTAURANTS = ['Restaurant', 'Pizzeria', 'Café', 'Seafood'].map((name, i) => ({ x: 192 + i * 32, z: -340, hw: 15.6, hd: 7.5, h: [11, 9, 12.4, 10][i], front: 's', name, brick: i }));
const SHOPS = [-1, 1].flatMap((s) => ['Bakery', 'Books', 'Flowers', 'Shoes', 'Toys'].map((n, i) => ({ x: SQUARE.x + s * 61, z: -314 + i * 20, hw: 7, hd: 9.7, h: [9, 10.5, 8.6, 10, 9.4][(i + (s > 0 ? 2 : 0)) % 5], front: s < 0 ? 'e' : 'w', name: s < 0 ? n : ['Pharmacy', 'Records', 'Tailor', 'Deli', 'Gallery'][i], brick: i + (s > 0 ? 3 : 1) })));
const TERMINAL = { x: A.x, z: -412, hw: 130, hd: 20, h: 17 };
const TOWER = { x: A.x + 190, z: -420, hw: 6, hd: 6, h: 46 };
export const placeBoxes = () => [...RESTAURANTS, ...SHOPS, TERMINAL, TOWER].map((b) => ({ x: b.x, z: b.z, hw: b.hw, hd: b.hd, top: b.h }));

// --- the people ---
// { x, z, ry, clip } stays put; { path, v, clip } walks a closed path.
const seatAt = (tx, tz, a, clip, o = {}) => ({ x: tx + Math.sin(a) * 0.78, z: tz + Math.cos(a) * 0.78, ry: a + Math.PI, clip, ...o });
const talk = (x, z, n, r, turn = 0, o = {}) => Array.from({ length: n }, (_, i) => { const a = turn + (i / n) * Math.PI * 2; return { x: x + Math.sin(a) * r, z: z + Math.cos(a) * r, ry: a + Math.PI, clip: i % 2 ? 'listen' : 'chat', ...o }; });
const TABLES = []; for (let i = 0; i < 4; i++) for (const [dx, dz] of [[-9.5, 5.2], [-4.9, 5.2], [4.9, 5.2], [9.5, 5.2], [-7.2, 9], [7.2, 9]]) { const x = RESTAURANTS[i].x + dx; if (Math.abs(x - SQUARE.x) < 51) TABLES.push({ x, z: -332.5 + dz }); }
const BENCHES = [[SQUARE.x - 8.5, -262, Math.PI / 2], [SQUARE.x + 8.5, -262, -Math.PI / 2], [SQUARE.x - 26, -250, 0], [SQUARE.x + 26, -250, 0]];
const STALLS = [[222, -291, 'fruit'], [231, -291, 'flowers'], [249, -291, 'bread'], [258, -291, 'fruit']];
const square = () => {
  const out = [];
  TABLES.forEach((t, i) => {
    const n = [2, 4, 2, 3, 2, 4][i % 6]; const turn = i * 0.7;
    for (let k = 0; k < n; k++) { const kid = n === 4 && k === 3; out.push(seatAt(t.x, t.z, turn + (k / n) * Math.PI * 2, ['eat', 'sitTalk', 'sit', 'eat'][(i + k) % 4], kid ? { kind: 2, y: 0.12, kid: true } : { grown: true })); }
  });
  RESTAURANTS.forEach((r) => { out.push({ path: [[r.x, -330.6], [r.x, -321.6], [r.x - 2, -321.6], [r.x - 2, -330.6]], v: 0.8, clip: 'serve', fit: FITS.waiter, grown: true }); });
  STALLS.forEach(([x, z], i) => { out.push({ x, z: z - 1.5, ry: 0, clip: 'chat', fit: FITS.waiter, grown: true }, { x: x - 0.6, z: z + 1.45, ry: Math.PI, clip: 'stand', flags: FLAGS.bag, grown: true }); if (i % 2) out.push({ x: x + 0.55, z: z + 1.5, ry: Math.PI + 0.2, clip: 'listen', kind: 2, kid: true }); });
  BENCHES.forEach(([x, z, ry], i) => { const c = Math.cos(ry); const s = Math.sin(ry); out.push({ x: x + c * 0.45 + s * 0.05, z: z - s * 0.45 + c * 0.05, ry, clip: 'sitTalk', grown: true }, { x: x - c * 0.45 + s * 0.05, z: z + s * 0.45 + c * 0.05, ry, clip: i % 2 ? 'sit' : 'eat', grown: true }); });
  out.push(...talk(231, -272, 3, 0.75, 0.4, { grown: true }), ...talk(251, -276, 2, 0.6, 1, { grown: true }), ...talk(200, -264, 2, 0.6, 0.2, { grown: true }), ...talk(280, -272, 3, 0.75, 1, { grown: true }));
  out.push({ x: 240, z: -255.5, ry: Math.PI, clip: 'photo', grown: true }, { x: 239.4, z: -261.2, ry: 0, clip: 'wave', kind: 0 }, { x: 240.4, z: -261.2, ry: 0, clip: 'wave', kind: 2, kid: true });
  // Window shoppers, and walkers along the shops, through the market and home.
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) out.push({ x: SQUARE.x + s * 52.2, z: -315.5 + i * 20 + s, ry: s > 0 ? Math.PI / 2 : -Math.PI / 2, clip: i % 2 ? 'phone' : 'stand', flags: i % 2 ? 0 : FLAGS.bag, grown: true });
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) out.push({ path: [[SQUARE.x + s * 49.5, -312.5], [SQUARE.x + s * 49.5, -222], [SQUARE.x + s * 47.6, -222], [SQUARE.x + s * 47.6, -312.5]], v: 1.1, at: i / 9, clip: i === 4 ? 'phone' : 'walk', flags: i % 3 === 0 ? FLAGS.bag : 0, walk: true, grown: i % 4 !== 1, kind: i % 4 === 1 ? 2 : undefined, kid: i % 4 === 1 });
  for (let i = 0; i < 12; i++) out.push({ path: [[204, -314.5], [276, -314.5], [276, -286.5], [204, -286.5]], v: 1.05, at: i / 12, clip: 'walk', flags: i % 3 === 1 ? FLAGS.bag : 0, walk: true, grown: true });
  for (let i = 0; i < 6; i++) out.push({ path: [[214, -245], [266, -245], [266, -234], [214, -234]], v: i === 3 ? 1.2 : 1.2, at: i / 6, clip: 'walk', walk: true, grown: i % 3 !== 2, kind: i % 3 === 2 ? 2 : undefined, kid: i % 3 === 2 });
  return out;
};
const mall = () => {
  const out = []; const X = MALL.x;
  // In and out of the doors, with their shopping.
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) out.push({ path: [[X + s * 2.2, -89.5], [X + s * 2.2, -66], [X + s * (18 + 1), -60], [X + s * 19, -58.4], [X + s * 3.8, -64.6], [X + s * 3.8, -89.5]], v: 1.05, at: i / 7, clip: 'walk', flags: i % 2 ? FLAGS.bag : 0, walk: true, grown: i % 3 !== 1, kind: i % 3 === 1 ? 2 : undefined, kid: i % 3 === 1 });
  out.push(...talk(X - 7.5, -75, 3, 0.75, 0.3, { flags: FLAGS.bag, grown: true }), ...talk(X + 7.8, -73, 2, 0.6, 1.1, { grown: true }), { x: X + 6.2, z: -83, ry: 0.3, clip: 'phone', grown: true }, { x: X - 6.4, z: -82.5, ry: -0.4, clip: 'stand', flags: FLAGS.bag, grown: true }, { x: X - 5.5, z: -86, ry: 0, clip: 'listen', fit: FITS.suit, kind: 1 });
  for (const s of [-1, 1]) out.push({ x: X + s * 12 - 0.45, z: -78, ry: 0, clip: 'sitTalk', grown: true }, { x: X + s * 12 + 0.45, z: -78, ry: 0, clip: s > 0 ? 'eat' : 'sit', kind: s > 0 ? 2 : undefined, kid: s > 0, y: s > 0 ? 0.1 : 0 });
  out.push({ x: X, z: -69.5, ry: Math.PI, clip: 'photo', grown: true }, { x: X - 0.5, z: -74.6, ry: 0, clip: 'wave', kind: 2, kid: true }, { x: X + 0.4, z: -74.8, ry: 0, clip: 'stand', kind: 0 });
  return out;
};
const park = () => {
  const { x: X, z: Z } = PARK; const out = [];
  out.push({ x: X - 7, z: Z - 3, ry: 0.4, clip: 'play', kind: 2, kid: true }, { x: X - 5.6, z: Z - 1.6, ry: -0.9, clip: 'play', kind: 2, kid: true }, { x: X - 7.6, z: Z - 1, ry: 1.6, clip: 'play', kind: 2, kid: true });
  for (let i = 0; i < 4; i++) out.push({ circle: [X + 6.5, Z + 1.5, 4.2], v: 2.1, at: i * 0.07 + (i === 3 ? 0.03 : 0), clip: 'run', kind: 2, kid: true, walk: true });
  out.push({ x: X + 6.5, z: Z + 1.5, ry: 0.5, clip: 'wave', kind: 2, kid: true });
  for (const [bx, bz, ry] of PARK_BENCHES) out.push({ x: bx - 0.45, z: bz + 0.05, ry, clip: 'sitTalk', grown: true }, { x: bx + 0.45, z: bz + 0.05, ry, clip: 'sit', grown: true });
  out.push(...talk(X - 0.5, Z + 5.5, 3, 0.75, 0.2, { grown: true }), { x: X - 11, z: Z + 3.2, ry: 0.9, clip: 'photo', grown: true });
  for (let i = 0; i < 5; i++) out.push({ path: [[X - 19, Z + 10], [X + 19, Z + 10], [X + 19, Z + 11.6], [X - 19, Z + 11.6]], v: 1.15, at: i / 5 + 0.04, clip: i === 2 ? 'phone' : 'walk', walk: true, grown: true });
  for (let i = 0; i < 2; i++) out.push({ path: [[X - 19, Z + 13], [X + 19, Z + 13], [X + 19, Z + 14.4], [X - 19, Z + 14.4]], v: 2.8, at: i / 2, clip: 'run', walk: true, grown: true, fit: FITS.plain });
  return out;
};
const PARK_BENCHES = [[PARK.x - 13, PARK.z - 8, 0], [PARK.x + 0.5, PARK.z - 8, 0], [PARK.x + 13.5, PARK.z - 8, 0]];
const CARS = [-46, -30, -14, 12, 28, 44]; // taxis and cars at the kerb
const airport = () => {
  const out = []; const X = A.x; const K = -385;
  for (let i = 0; i < 20; i++) out.push({ path: [[X - 50, K], [X + 50, K], [X + 50, K - 1.7], [X - 50, K - 1.7]], v: 1.2, at: i / 20, clip: i % 5 === 3 ? 'walk' : 'pull', flags: i % 5 === 3 ? 0 : FLAGS.case, walk: true, grown: i % 5 !== 3, kind: i % 5 === 3 ? 2 : undefined, kid: i % 5 === 3 });
  for (const d of [-24, 0, 24]) for (let i = 0; i < 3; i++) out.push({ path: [[X + d - 1.2, K - 5.2], [X + d - 1.2, K - 6.3], [X + d + 1.2, K - 6.3], [X + d + 1.2, K - 5.2]], v: 0.7, at: i / 3, clip: 'pull', flags: FLAGS.case, walk: true, grown: true });
  CARS.forEach((c, i) => { out.push(...talk(X + c + 4.6, K + 2.4, 2, 0.62, 0.6 + i, { grown: true })); out.push(i % 2 ? { x: X + c, z: K + 2.3, ry: Math.PI, clip: 'wave', grown: true } : { x: X + c - 1.6, z: K + 2.4, ry: Math.PI + 0.4, clip: 'phone', flags: FLAGS.case, grown: true }, { x: X + c + 7.4, z: K + 2.4, ry: 2.6, clip: i % 2 ? 'stand' : 'listen', kind: 2, kid: true }); });
  out.push({ x: X + 8.6, z: K - 4.2, ry: 0, clip: 'stand', fit: FITS.suit, kind: 1 }, { x: X - 9.4, z: K - 4.2, ry: 0.3, clip: 'listen', fit: FITS.suit, kind: 0 });
  // The crew by the aircraft.
  STANDS.forEach((s, i) => { out.push({ x: X + s + 9, z: -446, ry: -1.8, clip: 'wave', fit: FITS.vest, kind: 1 }, { x: X + s - 9, z: -452, ry: 1.2, clip: 'chat', fit: FITS.vest, kind: i % 2 }, { x: X + s - 8, z: -451.4, ry: -2.1, clip: 'listen', fit: FITS.vest, kind: 1 }, { path: [[X + s + 13, -444], [X + s + 13, -470], [X + s + 15, -470], [X + s + 15, -444]], v: 1.3, at: i * 0.2, clip: 'walk', fit: FITS.vest, walk: true, grown: true }); });
  return out;
};
export const STANDS = [-96, -48, 0, 48, 96].map((d) => d + 4);
export const PLACES = Object.freeze([
  { id: 'square', x: SQUARE.x, z: SQUARE.z, near: NEAR_M, people: square() },
  { id: 'mall', x: MALL.x, z: -72, near: NEAR_M, people: mall() },
  { id: 'park', x: PARK.x, z: PARK.z, near: NEAR_M, people: park() },
  { id: 'airport', x: A.x, z: -400, near: NEAR_AIRPORT_M, people: airport() }
]);
for (const p of PLACES) for (const q of p.people) if (q.path) { q.len = 0; q.legs = q.path.map((a, i) => { const b = q.path[(i + 1) % q.path.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); const leg = { a, b, l, from: q.len, ry: Math.atan2(b[0] - a[0], b[1] - a[1]) }; q.len += l; return leg; }); }
const turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
// Where someone is, which way they face and how far they have walked: pure.
export function personAt(p, t) {
  if (p.circle) { const [cx, cz, r] = p.circle; const m = t * p.v; const a = (p.at || 0) * Math.PI * 2 + m / r; return { x: cx + Math.sin(a) * r, z: cz + Math.cos(a) * r, ry: a + Math.PI / 2, metres: m, moving: true }; }
  if (!p.path) return { x: p.x, z: p.z, ry: p.ry, metres: 0, moving: false };
  const gone = t * p.v + (p.at || 0) * p.len; const s = ((gone % p.len) + p.len) % p.len; const n = p.legs.length; let i = 0; while (i < n - 1 && s >= p.legs[i + 1].from) i++;
  const l = p.legs[i]; const u = s - l.from; const k = u / l.l; let ry = l.ry;
  if (u < 0.5) ry = turnTo(p.legs[(i + n - 1) % n].ry, l.ry, 0.5 + u); else if (l.l - u < 0.5) ry = turnTo(l.ry, p.legs[(i + 1) % n].ry, 0.5 - (l.l - u));
  return { x: l.a[0] + (l.b[0] - l.a[0]) * k, z: l.a[1] + (l.b[1] - l.a[1]) * k, ry, metres: gone, moving: true };
}

// The director's close-ups, in places all over the city. theta: from +x
// towards +z; drift: how the shot slides, metres a second.
export const SHOTS = Object.freeze([
  { id: 'restaurant', at: [212, 1.75, -325.5], theta: 1.3, phi: 1.43, dist: 0.8, drift: [0.55, 0] },
  { id: 'airport', at: [A.x - 5, 2.0, -387], theta: 1.4, phi: 1.44, dist: 0.85, drift: [0.9, 0] },
  { id: 'park', at: [PARK.x - 5, 1.3, PARK.z], theta: 1.35, phi: 1.40, drift: [0.7, 0] },
  { id: 'crossing', at: [160, 1.8, -50], theta: 1.57, phi: 1.36, dist: 1.2, drift: [0, 0.1] },
  { id: 'mall', at: [MALL.x - 4, 2.1, -77.5], theta: 1.5, phi: 1.44, dist: 0.9, drift: [0.5, 0] },
  { id: 'quay-west', at: [-338, 1.9, 72], theta: 1.32, phi: 1.44, dist: 1.25, drift: [1, 0] },
  { id: 'market', at: [246.5, 1.6, -290], theta: 1.7, phi: 1.42, dist: 0.85, drift: [0.6, 0] },
  { id: 'runway', at: [A.x + 22, 4, -462], theta: -0.95, phi: 1.40, dist: 4.4, drift: [1.4, 0] },
  { id: 'shops', at: [190.5, 1.9, -284], theta: 0.35, phi: 1.44, drift: [0, 0.9] },
  { id: 'fountain', at: [240, 1.5, -264], theta: 1.25, phi: 1.38, dist: 1.1, drift: [0.25, 0] },
  { id: 'quay-east', at: [322, 1.9, 72], theta: 1.7, phi: 1.44, dist: 1.25, drift: [-1, 0] }
]);

// --- the aircraft that come and go: one lands, one takes off, every 80 s ---
export const RUNWAY_Z = -700;
export function flightAt(i, t) {
  const c = (((t + i * 40) % 80) + 80) % 80; const x0 = A.x;
  if (i === 0) { // landing, from the east
    if (c < 26) { const u = 26 - c; const y = Math.max(0, u * 72 * 0.052 - 14); return { x: x0 + 250 + u * 72, y, z: RUNWAY_Z, ry: -Math.PI / 2, pitch: y > 0 ? -0.05 : -0.02, on: true }; }
    const u = Math.min(16, c - 26); return { x: x0 + 250 - (72 * u - 1.9 * u * u), y: 0, z: RUNWAY_Z, ry: -Math.PI / 2, pitch: 0, on: c < 46 };
  }
  if (c < 6) return { x: x0 + 400, y: 0, z: RUNWAY_Z, ry: -Math.PI / 2, pitch: 0, on: true };
  const u = c - 6; const d = u < 22 ? 1.8 * u * u : 1.8 * 484 + (u - 22) * 79.2; const up = Math.max(0, d - 620); return { x: x0 + 400 - d, y: up * 0.16, z: RUNWAY_Z, ry: -Math.PI / 2, pitch: 0.2 * Math.min(1, Math.max(0, d - 520) / 140), on: u < 44 };
}

// --- the meshes ---
function maker(THREE) {
  const pos = []; const nor = []; const col = []; const glo = [];
  const quad = (a, b, c, d, n, k, g, kind = 0) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(...n); col.push(...k); glo.push(...g, kind); } };
  const api = {
    // A box on the ground plan: centre x, z; bottom y; glow: light of its own at night; kind 1: shop glass.
    box(x, y, z, w, h, d, k, { glow = 0, ry = 0, faces = 'nsewt', kind = 0 } = {}) {
      const c = Math.cos(ry); const s = Math.sin(ry); const g = k.map((v) => v * glow);
      const P = (u, v, q) => [x + u * c + q * s, y + v, z - u * s + q * c]; const N = (u, v, q) => [u * c + q * s, v, -u * s + q * c]; const a = w / 2; const b = d / 2;
      if (faces.includes('s')) quad(P(-a, 0, b), P(a, 0, b), P(a, h, b), P(-a, h, b), N(0, 0, 1), k, g, kind);
      if (faces.includes('n')) quad(P(a, 0, -b), P(-a, 0, -b), P(-a, h, -b), P(a, h, -b), N(0, 0, -1), k, g, kind);
      if (faces.includes('e')) quad(P(a, 0, b), P(a, 0, -b), P(a, h, -b), P(a, h, b), N(1, 0, 0), k, g, kind);
      if (faces.includes('w')) quad(P(-a, 0, -b), P(-a, 0, b), P(-a, h, b), P(-a, h, -b), N(-1, 0, 0), k, g, kind);
      if (faces.includes('t')) quad(P(-a, h, b), P(a, h, b), P(a, h, -b), P(-a, h, -b), [0, 1, 0], k, g, kind);
      if (faces.includes('b')) quad(P(-a, 0, -b), P(a, 0, -b), P(a, 0, b), P(-a, 0, b), [0, -1, 0], k, g, kind);
    },
    // A sloping canopy (an awning), striped.
    awning(x, y, z, w, out, drop, k, ry = 0) { const n = Math.max(4, Math.round(w / 0.9)); const c = Math.cos(ry); const s = Math.sin(ry); const P = (u, v, q) => [x + u * c + q * s, y + v, z - u * s + q * c]; const N = [s * 0.4, 0.9, c * 0.4]; for (let i = 0; i < n; i++) { const a = -w / 2 + (i / n) * w; const b = a + w / n; const kk = i % 2 ? [0.72, 0.7, 0.66] : k; quad(P(a, -drop, out), P(b, -drop, out), P(b, 0, 0), P(a, 0, 0), N, kk, [0, 0, 0]); quad(P(a, -drop - 0.22, out), P(b, -drop - 0.22, out), P(b, -drop, out), P(a, -drop, out), [s, 0, c], kk, [0, 0, 0]); quad(P(b, -drop, out), P(a, -drop, out), P(a, 0, 0), P(b, 0, 0), [-N[0], -0.9, -N[2]], kk.map((v) => v * 0.6), kk.map((v) => v * 0.25)); } },
    geo(g, x, y, z, k, glow = 0) { const n = g.index ? g.toNonIndexed() : g; const p = n.attributes.position.array; const q = n.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { pos.push(p[i] + x, p[i + 1] + y, p[i + 2] + z); nor.push(q[i], q[i + 1], q[i + 2]); col.push(...k); glo.push(k[0] * glow, k[1] * glow, k[2] * glow, 0); } g.dispose(); if (n !== g) n.dispose(); },
    build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glo, 4)); g.computeBoundingSphere(); return g; }
  };
  return api;
}
const BRICK = [[0.27, 0.12, 0.085], [0.42, 0.37, 0.3], [0.2, 0.1, 0.08], [0.33, 0.29, 0.25], [0.3, 0.16, 0.1]];
const PAVE = [0.42, 0.4, 0.37]; const WOOD = [0.23, 0.13, 0.07]; const IRON = [0.03, 0.032, 0.036]; const WHITE = [0.7, 0.69, 0.66]; const GLASS = [0.05, 0.065, 0.08]; const WARM = [1, 0.74, 0.42]; const LEAF = [0.06, 0.16, 0.045];
const AWN = [[0.05, 0.16, 0.12], [0.06, 0.1, 0.24], [0.3, 0.2, 0.05], [0.2, 0.07, 0.16], [0.1, 0.2, 0.2]];
const FLOWERS = [[0.75, 0.55, 0.06], [0.5, 0.16, 0.42], [0.72, 0.7, 0.64], [0.6, 0.28, 0.08]];

// A street-front building: a lit ground floor in glass, windows above, a cornice.
function shopfront(m, b, signs, i) {
  const brick = BRICK[b.brick % BRICK.length]; const trim = [0.5, 0.47, 0.42]; const ns = b.front === 's'; const ry = ns ? 0 : b.front === 'e' ? Math.PI / 2 : -Math.PI / 2; const w = (ns ? b.hw : b.hd) * 2; const d = (ns ? b.hd : b.hw) * 2; const c = Math.cos(ry); const s = Math.sin(ry);
  const F = (u, q) => [b.x + u * c + (d / 2 + q) * s, b.z - u * s + (d / 2 + q) * c];
  const on = (u, q, y, ww, h, dd, k, o = {}) => { const [x, z] = F(u, q); m.box(x, y, z, ww, h, dd, k, { ry, ...o }); };
  m.box(b.x, 0, b.z, w, b.h, d, brick, { ry });
  on(0, 0.03, 0.45, w - 1.2, 2.75, 0.1, GLASS, { kind: ns ? 5 : 1, faces: 's' }); on(0, 0.12, 0, w - 0.8, 0.45, 0.3, IRON);
  const bays = Math.max(2, Math.round(w / 3.4)); for (let k = 0; k <= bays; k++) on(-w / 2 + 0.4 + (k / bays) * (w - 0.8), 0.14, 0, 0.32, 3.3, 0.32, trim);
  on(0, 0.2, 3.25, w - 0.2, 0.75, 0.4, AWN[i % AWN.length]); on(0, 0.3, 4.0, w, 0.14, 0.6, trim);
  { const [x, z] = F(0, 0.42); signs.push({ x, y: 3.63, z, ry, w: Math.min(w * 0.6, 7), h: 0.62, text: b.name }); }
  { const [x, z] = F(0, 0.4); m.awning(x, 3.2, z, w - 1.4, ns ? 2.6 : 1.5, 0.55, AWN[i % AWN.length], ry); }
  for (let y = 4.7; y + 1.9 < b.h; y += 2.9) for (let k = 0; k < bays; k++) { const u = -w / 2 + ((k + 0.5) / bays) * w; const lit = (k * 7 + i * 3 + Math.round(y)) % 3 !== 0; on(u, 0.03, y, 1.25, 1.75, 0.08, lit ? [0.12, 0.1, 0.08] : GLASS, { faces: 's', kind: lit ? 2 : 0 }); on(u, 0.1, y - 0.12, 1.5, 0.12, 0.24, trim); on(u, 0.06, y + 1.75, 1.45, 0.16, 0.14, trim); on(u, 0.09, y, 0.06, 1.75, 0.06, WHITE, { faces: 'sew' }); }
  on(0, 0.1, b.h - 0.35, w + 0.2, 0.35, 0.5, trim); m.box(b.x, b.h, b.z, w, 0.5, d, brick, { ry });
}
function lampPost(m, THREE, x, z) { m.geo(new THREE.CylinderGeometry(0.05, 0.09, 3.6, 6), x, 1.8, z, IRON); m.geo(new THREE.SphereGeometry(0.2, 8, 6), x, 3.7, z, WARM, 2.2); }
function bench(m, x, z, ry) { const c = Math.cos(ry); const s = Math.sin(ry); for (const q of [-0.16, 0, 0.16]) m.box(x + q * s, 0.42, z + q * c, 1.9, 0.05, 0.13, WOOD, { ry }); for (const y of [0.62, 0.8]) m.box(x - 0.3 * s, y, z - 0.3 * c, 1.9, 0.12, 0.05, WOOD, { ry, faces: 'nsewt' }); for (const u of [-0.8, 0.8]) m.box(x + u * c, 0, z - u * s, 0.07, 0.42, 0.5, IRON, { ry }); }
function planter(m, THREE, x, z, k, w = 1.6) { m.box(x, 0, z, w, 0.55, 0.7, [0.16, 0.15, 0.14]); for (let i = 0; i < 4; i++) { const u = (i - 1.5) * w * 0.24; m.geo(new THREE.IcosahedronGeometry(0.3, 0), x + u, 0.68, z, LEAF, 0.1); m.geo(new THREE.IcosahedronGeometry(0.13, 0), x + u, 0.95, z + (i % 2 ? 0.1 : -0.1), k, 0.25); } }
function tree(m, THREE, x, z, h = 6) { m.geo(new THREE.CylinderGeometry(0.1, 0.17, h * 0.5, 6), x, h * 0.25, z, [0.13, 0.09, 0.06]); for (const [dx, y, dz, r] of [[0, 0.66, 0, 0.24], [0.17, 0.56, 0.1, 0.17], [-0.16, 0.58, -0.09, 0.18], [0.02, 0.84, 0.05, 0.16]]) m.geo(new THREE.IcosahedronGeometry(h * r, 1), x + dx * h, y * h, z + dz * h, LEAF.map((v) => v * (0.85 + r)), 0.05); }

function squareSet(THREE, m, signs, lean) {
  const S = SQUARE; m.box(S.x, 0, S.z, S.hw * 2, 0.13, S.hd * 2, PAVE, { faces: 't', kind: 3 });
  RESTAURANTS.forEach((b, i) => shopfront(m, b, signs, i)); SHOPS.forEach((b, i) => shopfront(m, b, signs, i + 1));
  const chair = (x, z, ry) => { m.box(x, 0.43, z, 0.42, 0.04, 0.42, WOOD, { ry }); m.box(x - 0.2 * Math.sin(ry), 0.47, z - 0.2 * Math.cos(ry), 0.42, 0.42, 0.035, WOOD, { ry, faces: 'nst' }); for (const u of [-0.17, 0.17]) m.box(x + u * Math.cos(ry), 0, z - u * Math.sin(ry), 0.035, 0.43, 0.38, IRON, { ry, faces: 'nsew' }); };
  TABLES.forEach((t, i) => {
    m.geo(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 14), t.x, 0.74, t.z, WHITE); m.geo(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 5), t.x, 0.37, t.z, IRON); m.geo(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 8), t.x, 0.02, t.z, IRON);
    m.geo(new THREE.CylinderGeometry(0.035, 0.04, 0.09, 6), t.x, 0.8, t.z, WARM, 2.6); // a candle
    const n = [2, 4, 2, 3, 2, 4][i % 6]; const turn = i * 0.7; for (let k = 0; k < n; k++) { const a = turn + (k / n) * Math.PI * 2; chair(t.x + Math.sin(a) * 0.72, t.z + Math.cos(a) * 0.72, a + Math.PI); m.geo(new THREE.CylinderGeometry(0.12, 0.09, 0.02, lean ? 6 : 9, 1, true), t.x + Math.sin(a) * 0.29, 0.77, t.z + Math.cos(a) * 0.29, WHITE); m.geo(lean ? new THREE.OctahedronGeometry(0.06, 0) : new THREE.SphereGeometry(0.05, 6, 4), t.x + Math.sin(a) * 0.29, 0.79, t.z + Math.cos(a) * 0.29, FLOWERS[(i + k) % 4]); if (!lean) m.geo(new THREE.CylinderGeometry(0.03, 0.022, 0.11, 6), t.x + Math.sin(a + 0.6) * 0.34, 0.815, t.z + Math.cos(a + 0.6) * 0.34, [0.45, 0.3, 0.12], 0.3); }
  });
  RESTAURANTS.forEach((r, i) => { for (const s of [-1, 1]) { planter(m, THREE, r.x + s * 12.4, -321.4, FLOWERS[i], 3); m.box(r.x + s * 5.6, 0, -321.4, 7.4, 0.42, 0.42, [0.12, 0.1, 0.085], { faces: 'nsew' }); m.box(r.x + s * 5.6, 0.42, -321.4, 7.3, 0.4, 0.36, LEAF.map((v) => v * 1.2)); } });
  // Strings of lights over the terraces.
  for (let k = 0; k < 4; k++) { const z = -329 + k * 3; for (let i = 0; i <= 40; i += lean ? 2 : 1) { const x = 178 + i * 3.1; const y = 4.6 - 0.5 * Math.sin((i % 10) / 10 * Math.PI); m.geo(new THREE.OctahedronGeometry(0.075, 0), x, y, z, WARM, 3); } } for (const x of [178, 209, 240, 271, 302]) for (const z of [-329.5, -319.6]) m.geo(new THREE.CylinderGeometry(0.05, 0.06, 4.7, 5), x, 2.35, z, IRON);
  // The fountain.
  m.geo(new THREE.CylinderGeometry(4.4, 4.6, 0.55, 28, 1), S.x, 0.27, -268, [0.42, 0.4, 0.37]); m.geo(new THREE.CylinderGeometry(4.05, 4.05, 0.02, 28), S.x, 0.56, -268, [0.05, 0.16, 0.2], 0.9); m.geo(new THREE.CylinderGeometry(0.35, 0.6, 1.6, 10), S.x, 0.9, -268, [0.42, 0.4, 0.37]); m.geo(new THREE.CylinderGeometry(1.5, 0.5, 0.35, 16), S.x, 1.75, -268, [0.42, 0.4, 0.37]); m.geo(new THREE.ConeGeometry(0.16, 1.5, 8), S.x, 2.6, -268, [0.6, 0.72, 0.78], 0.7);
  // The market stalls.
  STALLS.forEach(([x, z, what], i) => { m.box(x, 0, z, 3.4, 0.85, 1.3, WOOD); for (const s of [-1, 1]) for (const q of [-0.75, 0.75]) m.box(x + s * 1.75, 0, z + q, 0.07, 2.7, 0.07, WHITE); m.awning(x, 2.95, z, 3.9, 1.3, 0.45, AWN[i], 0); m.awning(x, 2.95, z, 3.9, 1.3, 0.45, AWN[i], Math.PI); m.geo(new THREE.SphereGeometry(0.1, 6, 5), x, 2.5, z, WARM, 3); for (let k = 0; k < 24; k++) { const kk = what === 'bread' ? [0.45, 0.25, 0.09] : FLOWERS[(k + i) % 4]; m.geo(new THREE.IcosahedronGeometry(what === 'flowers' ? 0.13 : 0.1, 0), x - 1.45 + (k % 8) * 0.41, 0.93 + (what === 'flowers' ? 0.08 : 0), z - 0.4 + Math.floor(k / 8) * 0.4, kk, 0.15); } });
  BENCHES.forEach(([x, z, ry]) => bench(m, x, z, ry));
  for (const [x, z] of [[208, -300], [272, -300], [208, -256], [272, -256], [208, -226], [272, -226]]) tree(m, THREE, x, z, 6.5);
  for (const [x, z] of [[216, -262], [264, -262], [216, -304], [264, -304], [240, -240]]) lampPost(m, THREE, x, z);
}
function mallSet(THREE, m, signs) {
  const X = MALL.x; const f = MALL.front; m.box(X, 0, (f + MALL.z1) / 2, MALL.hw * 2, 0.13, MALL.z1 - f, PAVE, { faces: 't', kind: 3 });
  m.box(X, 0, f + 0.6, 26, 12.5, 1.2, [0.5, 0.49, 0.47]); m.box(X, 0.05, f + 1.24, 22, 9.6, 0.06, GLASS, { faces: 's', kind: 4 });
  for (let i = 0; i <= 11; i++) m.box(X - 11 + i * 2, 0, f + 1.34, 0.12, 9.7, 0.16, IRON); for (const y of [2.7, 6]) m.box(X, y, f + 1.34, 22, 0.12, 0.16, IRON);
  for (const s of [-1, 1]) { m.box(X + s * 3, 0.05, f + 1.42, 3.7, 2.62, 0.04, GLASS, { faces: 's', kind: 5 }); for (const u of [-1.85, 0, 1.85]) m.box(X + s * 3 + u, 0.05, f + 1.46, 0.09, 2.7, 0.1, [0.5, 0.51, 0.53]); m.box(X + s * 3, 2.7, f + 1.46, 3.8, 0.16, 0.1, [0.5, 0.51, 0.53]); }
  m.box(X, 4.1, f + 3.2, 17, 0.35, 4.2, [0.12, 0.13, 0.15], { faces: 'nsewtb' }); m.box(X, 4.04, f + 3.2, 15.5, 0.06, 3.4, WARM, { faces: 'b', glow: 1.4 }); for (const s of [-1, 1]) m.geo(new THREE.CylinderGeometry(0.14, 0.14, 4.1, 8), X + s * 7.6, 2.05, f + 4.9, [0.4, 0.41, 0.43]);
  signs.push({ x: X, y: 11, z: f + 1.3, ry: 0, w: 15, h: 1.5, text: 'Shopping Centre' }, { x: X, y: 4.28, z: f + 5.33, ry: 0, w: 4, h: 0.34, text: 'Welcome' });
  // Shop windows either side of the doors.
  ['Fashion', 'Beauty', 'Toys', 'Sports'].forEach((n, i) => { const x = X + [-31, -19.4, 19.4, 31][i]; m.box(x, 0.4, f + 0.35, 10.6, 3.1, 0.1, GLASS, { faces: 's', kind: 1 }); m.box(x, 0, f + 0.4, 11, 0.4, 0.4, IRON); m.box(x, 3.5, f + 0.45, 11, 0.8, 0.5, AWN[(i + 2) % 5]); signs.push({ x, y: 3.9, z: f + 0.73, ry: 0, w: 5.6, h: 0.6, text: n }); for (const s of [-1, 1]) m.box(x + s * 5.45, 0, f + 0.45, 0.3, 4.3, 0.4, [0.5, 0.47, 0.42]); });
  for (const s of [-1, 1]) { bench(m, X + s * 12, -78, 0); planter(m, THREE, X + s * 9.2, -84.6, FLOWERS[s > 0 ? 0 : 1], 2.4); planter(m, THREE, X + s * 15.5, -78, FLOWERS[2], 2); tree(m, THREE, X + s * 24, -70, 6); tree(m, THREE, X + s * 36, -70, 6.5); lampPost(m, THREE, X + s * 9.8, -68); }
}
function parkSet(THREE, m) {
  const { x: X, z: Z } = PARK; m.box(X, 0, Z + 12.2, 44, 0.12, 6.4, [0.33, 0.3, 0.25], { faces: 't', kind: 3 }); m.geo(new THREE.CylinderGeometry(6.2, 6.2, 0.1, 30), X - 7, 0.08, Z - 2, [0.42, 0.33, 0.2]);
  // A slide and a set of swings.
  m.box(X - 10, 0, Z - 4.4, 1.3, 1.8, 1.3, [0.72, 0.48, 0.05], { faces: 't' }); for (const [a, b] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) m.box(X - 10 + a, 0, Z - 4.4 + b, 0.1, 3, 0.1, [0.06, 0.2, 0.42]); m.box(X - 10, 2.95, Z - 4.4, 1.6, 0.12, 1.6, [0.06, 0.2, 0.42]);
  { const g = new THREE.BoxGeometry(0.62, 0.06, 3.1); g.rotateX(0.62); m.geo(g, X - 10, 0.95, Z - 2.5, [0.72, 0.48, 0.05]); }
  for (const s of [-1, 1]) for (const q of [-1, 1]) { const g = new THREE.CylinderGeometry(0.05, 0.05, 2.7, 6); g.rotateX(q * 0.3); m.geo(g, X - 4.4 + s * 1.7, 1.3, Z - 5.2 + q * 0.4, [0.06, 0.2, 0.42]); } m.box(X - 4.4, 2.55, Z - 5.2, 3.6, 0.09, 0.09, [0.06, 0.2, 0.42]); for (const s of [-1, 1]) { m.box(X - 4.4 + s * 0.8, 0.5, Z - 5.2, 0.5, 0.05, 0.22, IRON); for (const u of [-0.22, 0.22]) m.box(X - 4.4 + s * 0.8 + u, 0.5, Z - 5.2, 0.02, 2.05, 0.02, [0.3, 0.31, 0.33]); }
  PARK_BENCHES.forEach(([x, z, ry]) => bench(m, x, z, ry)); for (const x of [-16, -5, 6, 17]) lampPost(m, THREE, X + x, Z + 8.6); for (const [x, z] of [[-19, -13], [-7, -14], [6, -13.5], [19, -13], [19.5, 3]]) tree(m, THREE, X + x, Z + z, 7.5);
  for (const [x, z] of [[12.6, -4.5], [-14.6, 6.6], [15, 6.6]]) planter(m, THREE, X + x, Z + z, FLOWERS[1], 2.6);
}
function airportSet(THREE, m, signs, lean) {
  const X = A.x; const TAR = [0.075, 0.078, 0.084]; const APRON = [0.2, 0.2, 0.195]; const LINE = [0.62, 0.6, 0.52]; const YEL = [0.62, 0.42, 0.03];
  m.box(X, 0, A.z, A.hw * 2, 0.3, A.hd * 2, [0.075, 0.12, 0.05]); m.box(X, 0.3, -495, 520, 0.04, 126, APRON, { faces: 't', kind: 3 }); m.box(X, 0.3, -372, 900, 0.05, 14, TAR, { faces: 't' }); m.box(X, 0.3, -385.5, 280, 0.06, 13, PAVE, { faces: 't', kind: 3 });
  m.box(X, 0.3, -590, 900, 0.05, 26, TAR, { faces: 't' }); m.box(X, 0.36, -590, 900, 0.02, 0.4, YEL, { faces: 't', glow: 0.15 }); m.box(X, 0.3, RUNWAY_Z, 910, 0.06, 46, TAR, { faces: 't' }); for (const s of [-1, 1]) { m.box(X + s * 330, 0.3, -640, 24, 0.05, 90, TAR, { faces: 't' }); for (let i = 0; i < 8; i++) m.box(X + s * 425, 0.37, RUNWAY_Z - 17.5 + i * 5, 30, 0.02, 2, LINE, { faces: 't' }); }
  for (let i = -8; i <= 8; i++) m.box(X + i * 46, 0.37, RUNWAY_Z, 26, 0.02, 0.9, LINE, { faces: 't' }); for (let i = -15; i <= 15; i++) for (const s of [-1, 1]) m.box(X + i * 30, 0.36, RUNWAY_Z + s * 23.5, 0.4, 0.35, 0.4, WARM, { glow: 3 }); for (let i = -22; i <= 22; i++) m.box(X + i * 20, 0.36, -576.5, 0.3, 0.3, 0.3, [0.1, 0.3, 1], { glow: 3 });
  // The terminal: glass on both sides, a deep roof, the drop-off canopy.
  const T = TERMINAL; m.box(X, 0.3, T.z, T.hw * 2, T.h - 1.3, T.hd * 2, [0.42, 0.43, 0.44]); for (const s of [-1, 1]) m.box(X, 0.6, T.z + s * (T.hd + 0.05), T.hw * 2 - 4, T.h - 4, 0.08, GLASS, { faces: s > 0 ? 's' : 'n', kind: 4 }); for (let i = 0; i <= (lean ? 26 : 52); i++) { const x = X - T.hw + 2 + i * ((T.hw * 2 - 4) / (lean ? 26 : 52)); m.box(x, 0.3, T.z + T.hd + 0.16, 0.18, T.h - 3.6, 0.24, [0.5, 0.51, 0.53], { faces: 'sew' }); }
  m.box(X, T.h - 1, T.z, T.hw * 2 + 10, 1, T.hd * 2 + 12, [0.6, 0.61, 0.62], { faces: 'nsewtb' }); m.box(X, 5.2, -388, 150, 0.4, 8, [0.5, 0.51, 0.53], { faces: 'nsewtb' }); m.box(X, 5.12, -388, 144, 0.07, 5, [1, 0.9, 0.72], { faces: 'b', glow: 1.3 }); for (let i = -4; i <= 4; i++) m.geo(new THREE.CylinderGeometry(0.16, 0.16, 5, 8), X + i * 17 + 5, 2.7, -384.6 + 0.2, [0.5, 0.51, 0.53]);
  for (const d of [-24, 0, 24]) { m.box(X + d, 0.35, T.z + T.hd + 0.3, 5.4, 3, 0.1, GLASS, { faces: 's', kind: 5 }); for (const u of [-2.7, -0.9, 0.9, 2.7]) m.box(X + d + u, 0.35, T.z + T.hd + 0.34, 0.09, 3, 0.12, IRON); m.box(X + d, 3.35, T.z + T.hd + 0.35, 5.8, 0.18, 0.4, IRON); }
  signs.push({ x: X, y: 13.6, z: T.z + T.hd + 0.4, ry: 0, w: 22, h: 2.4, text: 'Airport' }, { x: X - 24, y: 4.1, z: T.z + T.hd + 0.4, ry: 0, w: 5.4, h: 0.62, text: 'Departures' }, { x: X, y: 4.1, z: T.z + T.hd + 0.4, ry: 0, w: 5.4, h: 0.62, text: 'Check-in' }, { x: X + 24, y: 4.1, z: T.z + T.hd + 0.4, ry: 0, w: 5.4, h: 0.62, text: 'Arrivals' });
  // Cars and taxis at the kerb (the kerb side of the road).
  CARS.forEach((c, i) => { const k = [[0.62, 0.42, 0.04], [0.06, 0.09, 0.16], [0.5, 0.5, 0.5], [0.62, 0.42, 0.04], [0.04, 0.04, 0.045], [0.1, 0.2, 0.17]][i]; const z = -376.4; const x = X + c + 2; m.box(x, 0.62, z, 4.5, 0.62, 1.8, k); m.box(x - 0.2, 1.24, z, 2.5, 0.56, 1.6, GLASS); m.box(x - 0.2, 1.8, z, 2.2, 0.06, 1.5, k); for (const s of [-1.4, 1.4]) for (const q of [-0.82, 0.82]) { const g = new THREE.CylinderGeometry(0.33, 0.33, 0.2, 12); g.rotateX(Math.PI / 2); m.geo(g, x + s, 0.66, z + q, IRON); } m.box(x + 2.26, 0.82, z, 0.05, 0.16, 1.5, [1, 0.95, 0.8], { faces: 'e', glow: 1.5 }); m.box(x - 2.26, 0.82, z, 0.05, 0.14, 1.5, [0.9, 0.4, 0.05], { faces: 'w', glow: 0.8 }); if (k[0] > 0.6) m.box(x - 0.2, 1.86, z, 0.8, 0.18, 0.3, WARM, { glow: 2 }); });
  // Air bridges, service trucks, the control tower.
  STANDS.forEach((s, i) => { m.box(X + s - 6, 4, -437, 3, 2.8, 14, [0.5, 0.51, 0.53], { faces: 'nsewtb' }); m.box(X + s - 6, 0.3, -441, 0.7, 3.8, 0.7, IRON); m.box(X + s - 4, 4, -444, 4, 2.8, 3, [0.4, 0.41, 0.43], { faces: 'nsewtb' }); m.box(X + s + 17, 0.8, -458, 2.4, 1.9, 6, i % 2 ? WHITE : [0.62, 0.42, 0.04]); m.box(X + s + 17, 0.8, -453.6, 2.3, 1.5, 2, [0.06, 0.09, 0.16]); m.box(X + s, 0.36, -460, 0.3, 0.02, 44, YEL, { faces: 't' }); });
  const W = TOWER; m.geo(new THREE.CylinderGeometry(3, 3.8, 38, 14), W.x, 19, W.z, [0.5, 0.5, 0.49]); m.geo(new THREE.CylinderGeometry(6.4, 4.6, 4.4, 14), W.x, 40, W.z, [0.35, 0.42, 0.46], 0.9); m.geo(new THREE.CylinderGeometry(6.8, 6.8, 0.7, 14), W.x, 42.6, W.z, WHITE); m.geo(new THREE.CylinderGeometry(0.1, 0.1, 6, 5), W.x, 45.6, W.z, IRON); m.geo(new THREE.SphereGeometry(0.4, 6, 5), W.x, 48.6, W.z, [1, 0.42, 0.1], 3);
  for (let i = -5; i <= 5; i++) lampPost(m, THREE, X + i * 22 + 11, -379.4);
}

// Vertex colours; at night each vertex's own light, and lit shop windows with goods behind the glass.
function setMaterial(THREE, uDark) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDark = uDark;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aGlow; varying vec4 vGlow; varying vec3 vAt; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow; vAt = (modelMatrix * vec4(position, 1.0)).xyz; vFace = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uDark; varying vec4 vGlow; varying vec3 vAt; varying vec3 vFace; vec3 pg1Lit = vec3(0.0);
float pg1H(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float kind = floor(vGlow.w + 0.5); float u = abs(vFace.x) > 0.5 ? vAt.z : vAt.x; float on = 0.26 + 0.85 * uDark; pg1Lit = vGlow.rgb * (0.25 + uDark);
  if (kind > 0.5 && kind < 1.5) { // a shop window: a lit room, shelves of goods, a few taller things
    vec2 q = vec2(u, vAt.y); vec3 back = mix(vec3(0.42, 0.27, 0.13), vec3(0.95, 0.72, 0.42), smoothstep(0.3, 3.2, q.y)); float row = floor(q.y / 0.62); float cell = floor(u / 0.34); float r = pg1H(vec2(cell, row)); float item = step(fract(q.y / 0.62), 0.25 + 0.6 * r) * step(0.12, fract(u / 0.34)) * step(q.y, 2.45); vec3 hue = 0.36 + 0.22 * cos(6.283 * (r + vec3(0.0, 0.36, 0.62))); back = mix(back, hue * 0.55, item * 0.8); back *= 1.0 - 0.5 * step(fract(q.y / 0.62), 0.06) * step(q.y, 2.5); float fr = fract(u / 1.7); back *= 0.25 + 0.75 * smoothstep(0.012, 0.03, min(fr, 1.0 - fr)); pg1Lit = back * on * 0.85; diffuseColor.rgb = back * 0.22 + vec3(0.02); }
  else if (kind > 1.5 && kind < 2.5) { float g = 0.75 + 0.35 * pg1H(floor(vec2(u / 1.6, vAt.y / 2.9))); pg1Lit = vec3(1.0, 0.72, 0.4) * g * on * 0.6; }
  else if (kind > 2.5 && kind < 3.5) { vec2 s = abs(fract(vAt.xz / 1.2) - 0.5); float d = distance(cameraPosition, vAt); float line = smoothstep(0.482, 0.492, max(s.x, s.y)) * (1.0 - smoothstep(25.0, 70.0, d)); diffuseColor.rgb *= (0.9 + 0.2 * pg1H(floor(vAt.xz / 1.2))) * (1.0 - 0.35 * line); }
  else if (kind > 4.5) { // a dining room: lamps over the tables, people sitting at them, a bar at the back
    vec2 q = vec2(u, vAt.y); vec3 c = mix(vec3(0.34, 0.17, 0.07), vec3(0.62, 0.38, 0.18), smoothstep(0.4, 3.0, q.y)); float cell = floor(u / 1.55); float cx = (fract(u / 1.55) - 0.5) * 1.55 + (pg1H(vec2(cell, 3.0)) - 0.5) * 0.3; float lampD = length(vec2(cx, (q.y - 2.35) * 1.3)); c += vec3(1.0, 0.7, 0.32) * (0.9 * exp(-lampD * 9.0) + 0.35 * exp(-lampD * 2.2)); c = mix(c, vec3(0.05, 0.035, 0.03), step(abs(cx), 0.012) * step(2.4, q.y));
    float who = pg1H(vec2(cell, 7.0)); for (int k = 0; k < 2; k++) { float sx = cx - (k == 0 ? -0.42 : 0.42); float there = step(0.22, fract(who * (k == 0 ? 3.7 : 5.3))); float bodyS = 1.0 - smoothstep(0.13, 0.25, length(vec2(sx * (1.0 + 0.5 * smoothstep(1.15, 1.35, q.y)), max(0.0, abs(q.y - 0.94) - 0.24)))); float headS = 1.0 - smoothstep(0.085, 0.125, length(vec2(sx, (q.y - 1.5) * 0.86))); vec3 cloth = 0.10 + 0.05 * cos(6.283 * (fract(who * 9.0 + float(k) * 0.37) + vec3(0.0, 0.36, 0.62))); c = mix(c, cloth, bodyS * there * 0.62); c = mix(c, mix(vec3(0.16, 0.08, 0.05), vec3(0.6, 0.4, 0.29), fract(who * 13.0 + float(k) * 0.41)), headS * there * 0.62); c = mix(c, vec3(0.05, 0.035, 0.03), headS * there * step(1.545, q.y)); }
    c = mix(c, vec3(0.6, 0.56, 0.5), step(abs(cx), 0.36) * step(abs(q.y - 0.92), 0.02)); float fr = fract(u / 3.1); c *= 0.25 + 0.75 * smoothstep(0.008, 0.018, min(fr, 1.0 - fr)); pg1Lit = c * on * 0.8; diffuseColor.rgb = c * 0.25 + vec3(0.015); }
  else if (kind > 3.5) { float fl = floor(vAt.y / 4.6); float f = fract(vAt.y / 4.6); vec3 c = mix(vec3(0.5, 0.42, 0.3), vec3(1.0, 0.9, 0.7), f); float col = step(0.93, fract(u / 7.0)); float r = pg1H(vec2(floor(u / 1.1), fl)); c *= 1.0 - 0.55 * col; c *= 0.92 + 0.12 * r; c += vec3(0.5, 0.45, 0.36) * step(0.80, f) * step(f, 0.86) * step(0.3, fract(u / 3.5)); c *= 1.0 - 0.7 * step(0.94, f); pg1Lit = c * on * 0.62; vec3 sky = mix(vec3(0.10, 0.13, 0.16), vec3(0.34, 0.44, 0.55), smoothstep(0.0, 14.0, vAt.y + 2.0 * sin(u * 0.21))); diffuseColor.rgb = mix(sky, vec3(0.03, 0.035, 0.04), 0.35 + 0.65 * uDark); } }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pg1Lit;');
  };
  m.customProgramCacheKey = () => 'pg1-places';
  return m;
}
function signMesh(THREE, signs, doc) {
  const texts = [...new Set(signs.map((s) => s.text))]; const rows = 16; const cols = Math.ceil(texts.length / rows); const cv = doc.createElement('canvas'); cv.width = 512 * Math.min(2, cols); cv.height = 1024; const c = cv.getContext('2d'); const cw = cv.width / cols; const ch = cv.height / rows;
  c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#ffe9c4'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const slot = {}; texts.forEach((t, i) => { const x = Math.floor(i / rows) * cw; const y = (i % rows) * ch; let f = 46; c.font = `600 ${f}px Georgia, serif`; const w = c.measureText(t).width; if (w > cw * 0.94) { f = f * cw * 0.94 / w; c.font = `600 ${f}px Georgia, serif`; } c.fillText(t, x + cw / 2, y + ch / 2 + 2); slot[t] = { x, y, w: Math.min(w, cw * 0.94) + 16 }; });
  const pos = []; const uv = []; for (const s of signs) { const q = slot[s.text]; const w = Math.min(s.w, s.h * (q.w / ch) * 1.15); const cs = Math.cos(s.ry); const sn = Math.sin(s.ry); const P = (u, v) => [s.x + u * cs, s.y + v, s.z - u * sn]; const u0 = (q.x + (cw - q.w) / 2) / cv.width; const u1 = (q.x + (cw + q.w) / 2) / cv.width; const v1 = 1 - q.y / cv.height; const v0 = 1 - (q.y + ch) / cv.height; const a = P(-w / 2, -s.h / 2); const b = P(w / 2, -s.h / 2); const d = P(w / 2, s.h / 2); const e = P(-w / 2, s.h / 2); pos.push(...a, ...b, ...d, ...a, ...d, ...e); uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeBoundingSphere();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
}

export function createPlaces(THREE, root, { lean = false, shadows = false, doc = typeof document === 'undefined' ? null : document } = {}) {
  const uDark = { value: 0 }; const mat = setMaterial(THREE, uDark); const sets = {};
  for (const [id, fn] of [['square', squareSet], ['mall', mallSet], ['park', parkSet], ['airport', airportSet]]) {
    const m = maker(THREE); const signs = []; fn(THREE, m, signs, lean); const g = new THREE.Group(); g.name = `place-${id}`;
    const mesh = new THREE.Mesh(m.build(), mat); mesh.name = `place-${id}-set`; mesh.receiveShadow = shadows; mesh.castShadow = shadows; g.add(mesh); if (signs.length && doc) { const s = signMesh(THREE, signs, doc); s.name = `place-${id}-signs`; g.add(s); }
    g.visible = false; root.add(g); sets[id] = g;
  }
  const fleet = { uTime: { value: 0 }, uLit: { value: 0.3 } }; const N = STANDS.length + 2;
  const jets = new THREE.InstancedMesh(airlinerGeometry(THREE, { fine: !lean }), fleetMaterial(THREE, fleet), N); jets.name = 'airport-aircraft'; jets.instanceMatrix.setUsage(THREE.DynamicDrawUsage); jets.frustumCulled = false; jets.castShadow = shadows; sets.airport.add(jets);
  const o3 = new THREE.Object3D(); o3.rotation.order = 'YXZ'; const place = (i, x, y, z, ry, pitch = 0, s = 1) => { o3.position.set(x, y, z); o3.rotation.set(-pitch, ry, 0); o3.scale.setScalar(s); o3.updateMatrix(); jets.setMatrixAt(i, o3.matrix); };
  STANDS.forEach((s, i) => place(i, A.x + s, 3.9, -464, 0));
  return {
    sets,
    visible: () => Object.keys(sets).filter((k) => sets[k].visible),
    update(cam, t, dark) {
      uDark.value = dark; if (!cam) return; for (const p of PLACES) sets[p.id].visible = Math.hypot(cam.x - p.x, cam.z - p.z) < p.near;
      if (sets.airport.visible) { fleet.uTime.value = t; fleet.uLit.value = 0.25 + dark * 0.75; for (let i = 0; i < 2; i++) { const f = flightAt(i, t); place(STANDS.length + i, f.x, f.y + 3.9, f.z, f.ry, f.pitch, f.on ? 1 : 0.0001); } jets.instanceMatrix.needsUpdate = true; }
    }
  };
}
