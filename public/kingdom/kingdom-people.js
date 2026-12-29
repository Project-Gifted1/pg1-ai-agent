// PG1 City: the people near the camera. Three modelled people (a woman, a
// man, a child) from the MakeHuman base mesh (CC0 1.0: no licence fee, no
// real person's likeness), dressed and simplified by us and packed in
// people.bin (people-lite.bin on a phone). Farther off, the light figures of
// kingdom-life.js.
//
// One instanced mesh each, so three draw calls for the whole near crowd.
// Fourteen bones; every movement (CLIPS) is worked out here once from joint
// angles and kept in a small texture that the vertex shader reads, so nobody
// is animated on the processor. Heritage morphs the head between three
// ancestries (and any mix of them); skin and hair follow it. Brows, lips,
// lashes, the hairline and the clothes' details (jacket, shirt, hoodie,
// stripes, suit, apron, work vest) are painted per pixel.
//
//   CLIPS, clipPose(name, t)         what people do (pure, for tests)
//   walkerLook(i, o)                 the i-th person's look (pure, for tests)
//   parsePeople(buffer)              people.bin -> plain arrays (pure)
//   createPeople(THREE, root, o)     the meshes: begin, put, end
//   WALKER_RANGE                     metres from the camera drawn detailed

export const WALKER_RANGE = 150;
export const WALKER_CAP = { balanced: 180, cinematic: 260, showcase: 360 };
export const FRAMES = 32;
const TAU = Math.PI * 2;

// Varied clothing, never the enemy red (kingdom-life.js LIFE_COLOURS rule).
export const TOPS = [0x2b3340, 0x4a3a6a, 0x44506a, 0xc8b89a, 0x5a4a3a, 0x2f5d8a, 0x36454f, 0xb8902c, 0x6b6f7a, 0x55703f, 0x3d5a4a, 0x2f6d6a, 0x8a6a3a, 0xd9d4c7, 0x1d2430, 0x7a5c8e, 0xa8734a, 0x5b7f9e, 0xe0c060, 0x3f6f4f];
export const TROUSERS = [[0.05, 0.055, 0.07], [0.07, 0.11, 0.21], [0.03, 0.03, 0.035], [0.3, 0.24, 0.16], [0.12, 0.125, 0.14], [0.1, 0.15, 0.27], [0.18, 0.13, 0.09], [0.16, 0.19, 0.24]];
export const HAIR = [[0.018, 0.013, 0.011], [0.03, 0.019, 0.013], [0.09, 0.05, 0.027], [0.3, 0.19, 0.09], [0.32, 0.32, 0.33], [0.17, 0.07, 0.03]];
// Linear colours, deep to fair.
export const SKIN = [[0.075, 0.036, 0.022], [0.13, 0.066, 0.039], [0.21, 0.112, 0.066], [0.33, 0.19, 0.118], [0.45, 0.28, 0.185], [0.56, 0.36, 0.26], [0.64, 0.42, 0.32]];
// Heritage: how much African and Asian (the rest European), the skins and the hair that go with it.
export const HERITAGE = [
  { a: 1, b: 0, skin: [0, 1, 1, 2], hair: [0, 0, 1] },
  { a: 0, b: 1, skin: [3, 4, 5], hair: [0, 0, 1] },
  { a: 0, b: 0, skin: [5, 6, 6], hair: [1, 2, 3, 5, 2] },
  { a: 0.5, b: 0, skin: [2, 3], hair: [0, 1] },
  { a: 0.15, b: 0.45, skin: [2, 3, 3], hair: [0, 1] },
  { a: 0.1, b: 0.1, skin: [4, 5], hair: [1, 2, 0] }
];
const HERITAGE_SHARE = [0.2, 0.17, 0.3, 0.1, 0.13, 0.1];
export const FITS = { plain: 0, jacket: 1, stripes: 2, shirt: 3, vest: 4, hoodie: 5, suit: 6, waiter: 7 };
export const FLAGS = { bag: 1, coat: 2, hairA: 4, hairB: 8, beanie: 16, case: 32 };
const hash = (i, k) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const pick = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];

// The i-th person's look: stable for a person, varied across the crowd.
// o.kind (0 woman, 1 man, 2 child) and o.fit fix what a place needs.
export function walkerLook(i, o = {}) {
  const kind = o.kind === undefined ? (hash(i, 9) < 0.13 ? 2 : hash(i, 10) < 0.5 ? 0 : 1) : o.kind;
  let u = hash(i, 11); let h = 0; while (h < HERITAGE.length - 1 && u >= HERITAGE_SHARE[h]) { u -= HERITAGE_SHARE[h]; h++; }
  const her = HERITAGE[h]; const grey = kind !== 2 && hash(i, 12) < 0.1;
  const fit = o.fit === undefined ? (kind === 2 ? pick([0, 2, 5, 5], hash(i, 13)) : pick(kind === 1 ? [0, 1, 1, 2, 3, 3, 5, 5, 6] : [0, 0, 1, 1, 2, 3, 5], hash(i, 13))) : o.fit;
  const coat = o.fit === undefined && kind === 0 && fit === 0 && hash(i, 6) < 0.75; // a dress, with tights
  const long = kind === 1 ? hash(i, 14) < 0.4 : hash(i, 14) < (kind === 2 ? 0.5 : 0.72);
  const beanie = o.fit === undefined && hash(i, 15) < 0.12;
  return {
    kind, heritage: h, a: her.a, b: her.b, fit,
    top: fit === FITS.suit ? pick([0x1d2430, 0x2b3340, 0x36454f], hash(i, 1)) : fit === FITS.waiter ? 0xd9d4c7 : fit === FITS.vest ? 0x2b3340 : pick(TOPS, hash(i, 1)),
    trousers: coat || fit >= FITS.suit ? 2 : Math.floor(hash(i, 2) * TROUSERS.length),
    skin: pick(her.skin, hash(i, 4)), hair: grey ? 4 : pick(her.hair, hash(i, 3)),
    flags: (kind !== 2 && hash(i, 5) < 0.25 ? FLAGS.bag : 0) | (coat ? FLAGS.coat : 0) | (beanie ? (long && kind !== 1 ? FLAGS.beanie | FLAGS.hairB : FLAGS.beanie) : long ? FLAGS.hairB : FLAGS.hairA),
    height: 0.95 + hash(i, 7) * 0.1, build: 0.95 + hash(i, 8) * 0.12
  };
}

// --- what people do ---
// A pose: joint angles in radians. leg [hip, knee, ankle] forward and bent
// positive; arm [forward, out, elbow, turned in]; spine and head [nod, turn, lean].
const rest = () => ({ hipYaw: 0, hipRoll: 0, spine: [0, 0, 0], head: [0, 0, 0], legL: [0, 0, 0], legR: [0, 0, 0], armL: [0.04, 0.06, 0.22, 0.2], armR: [0.04, 0.06, 0.22, 0.2], sit: 0, hop: 0, lie: 0 });
const bump = (x, c, w) => { let d = Math.abs(x - c); d = Math.min(d, TAU - d); return Math.exp(-(d / w) * (d / w)); };
function gait(p, f, run) {
  const leg = (x) => run
    ? [0.28 + 0.72 * Math.cos(x + 0.25), 0.35 + 0.35 * bump(x, 0.6, 0.6) + 1.45 * bump(x, 4.3, 1.05), 0.05 - 0.35 * bump(x, 2.4, 0.6)]
    : [0.1 + 0.42 * Math.cos(x), 0.06 + 0.2 * bump(x, 0.85, 0.5) + 1.02 * bump(x, 4.55, 0.85), 0.03 - 0.36 * bump(x, 3.75, 0.55) + 0.1 * bump(x, 2.4, 0.8)];
  const L = f; const R = (f + Math.PI) % TAU;
  p.legL = leg(L); p.legR = leg(R);
  const k = run ? 0.62 : 0.34; const e = run ? 1.45 : 0.32;
  p.armL = [0.03 + k * Math.cos(R), 0.07, e + 0.18 * Math.cos(R), run ? 0.45 : 0.25]; p.armR = [0.03 + k * Math.cos(L), 0.07, e + 0.18 * Math.cos(L), run ? 0.45 : 0.25];
  p.hipYaw = -0.07 * Math.cos(L); p.hipRoll = 0.035 * Math.sin(L); p.spine = [run ? 0.16 : 0.035, 0.13 * Math.cos(L), -0.03 * Math.sin(L)]; p.head = [run ? -0.1 : 0, -0.06 * Math.cos(L), 0];
  if (run) p.hop = 0.05 * Math.max(0, Math.sin(2 * f - 0.4));
  return p;
}
const seat = (p) => { p.sit = 1; p.legL = [1.5, 1.5, 0]; p.legR = [1.45, 1.38, 0]; p.legL.out = 0.1; p.legR.out = 0.1; p.spine = [0.04, 0, 0]; p.armL = [0.5, 0.08, 1.0, 0.45]; p.armR = [0.5, 0.08, 1.0, 0.45]; return p; };
export const CLIPS = Object.freeze({
  walk: (p, f) => gait(p, f, false),
  run: (p, f) => gait(p, f, true),
  stand: (p, f) => { p.hipRoll = 0.05; p.legL = [0.02, 0.02, 0]; p.legR = [0.1, 0.24, 0.1]; p.spine = [0.02, 0.05 * Math.sin(f), -0.05]; p.head = [0.03 * Math.sin(2 * f), 0.5 * Math.sin(f), 0]; return p; },
  phone: (p, f) => { p.hipRoll = 0.05; p.legR = [0.08, 0.2, 0.08]; p.armR = [0.55, 0.04, 1.75 + 0.03 * Math.sin(3 * f), 0.6]; p.spine = [0.06, 0, -0.04]; p.head = [0.42 + 0.04 * Math.sin(f), -0.1, 0]; return p; },
  chat: (p, f) => { p.hipRoll = -0.04; p.legL = [0.08, 0.2, 0.08]; const g = Math.max(0, Math.sin(f)); p.armR = [0.4 + 0.3 * g, 0.12 + 0.12 * Math.sin(2 * f), 1.15 + 0.45 * Math.sin(3 * f) * g, 0.25]; p.armL = [0.25 + 0.2 * Math.max(0, -Math.sin(f)), 0.1, 0.9 + 0.3 * Math.sin(3 * f + 1), 0.4]; p.spine = [0.03 + 0.03 * Math.sin(2 * f), 0.08 * Math.sin(f), 0.03]; p.head = [0.09 * Math.sin(3 * f), 0.12 * Math.sin(f), 0.05]; return p; },
  listen: (p, f) => { p.hipRoll = 0.05; p.legR = [0.1, 0.22, 0.08]; p.armL = [0.42, 0.02, 1.5, 0.95]; p.armR = [0.5, 0.02, 1.42, 0.95]; p.head = [0.1 * Math.max(0, Math.sin(4 * f)) + 0.03, 0.08 * Math.sin(f), 0.06]; return p; },
  sit: (p, f) => { seat(p); p.head = [0.05, 0.45 * Math.sin(f), 0]; return p; },
  eat: (p, f) => { seat(p); const u = Math.pow(Math.max(0, Math.sin(f)), 0.6); p.spine = [0.16, 0, 0]; p.armR = [0.55 + 0.45 * u, 0.1, 1.15 + 1.05 * u, 0.45]; p.armL = [0.6, 0.08, 1.1, 0.5]; p.head = [0.26 - 0.14 * u, 0.1 * Math.sin(2 * f), 0]; return p; },
  sitTalk: (p, f) => { seat(p); p.spine = [0.08 + 0.05 * Math.sin(f), 0.1 * Math.sin(f), 0]; p.armR = [0.6 + 0.2 * Math.sin(2 * f), 0.14, 1.3 + 0.35 * Math.sin(3 * f), 0.2]; p.armL = [0.55, 0.1, 1.15 + 0.2 * Math.sin(3 * f + 2), 0.35]; p.head = [0.07 * Math.sin(3 * f), 0.2 * Math.sin(f), 0.04]; return p; },
  photo: (p, f) => { p.legL = [0.12, 0.08, 0]; p.armL = [1.12, 0.02, 0.85, 0.35]; p.armR = [1.12, 0.02, 0.85, 0.35]; p.spine = [-0.03, 0.05 * Math.sin(f), 0]; p.head = [0.02, 0, 0]; return p; },
  wave: (p, f) => { p.legR = [0.06, 0.12, 0.05]; p.armR = [0.25, 1.95, 0.85 + 0.35 * Math.sin(4 * f), -0.3]; p.head = [-0.05, 0.06 * Math.sin(f), 0.04]; return p; },
  pull: (p, f) => { gait(p, f, false); p.armR = [-0.5, 0.05, 0.12, 0]; return p; },
  umbrella: (p, f) => { gait(p, f, false); p.armR = [0.5, 0.03, 1.85, 0.25]; return p; },
  umbrellaStand: (p, f) => { CLIPS.stand(p, f); p.armR = [0.5, 0.03, 1.85, 0.25]; return p; },
  hold: (p, f) => { gait(p, f, false); p.armL = [0.1, 0.55, 0.12, 0]; return p; },
  play: (p, f) => { const j = Math.max(0, Math.sin(2 * f)); p.hop = 0.2 * j; const c = 0.55 * (1 - j); p.legL = [c * 1.1, c * 2, c * 0.9]; p.legR = [c * 1.1, c * 2, c * 0.9]; p.armL = [0.4 + 0.5 * j, 0.5 + 1.2 * j, 0.7, 0]; p.armR = [0.4 + 0.5 * j, 0.5 + 1.2 * j, 0.7, 0]; p.spine = [0.2 * (1 - j), 0, 0]; p.head = [-0.15 * j, 0.2 * Math.sin(f), 0]; return p; },
  serve: (p, f) => { gait(p, f, false); p.armL = [0.45, 0.12, 1.55, 0.05]; p.armR = [0.02, 0.05, 0.2, 0.2]; return p; }
});
export const CLIP_NAMES = Object.freeze(Object.keys(CLIPS));
export const CLIP = Object.freeze(Object.fromEntries(CLIP_NAMES.map((n, i) => [n, i])));
// Seconds a clip takes (the walking ones follow the distance covered instead).
const CLIP_S = { stand: 11, phone: 9, chat: 6.5, listen: 8, sit: 12, eat: 5.5, sitTalk: 7, photo: 6, wave: 3.4, umbrellaStand: 11, play: 1.9 };
export const STRIDE_M = { walk: 1.45, run: 2.3 };
export const clipPose = (name, t) => CLIPS[name](rest(), (((t % 1) + 1) % 1) * TAU);

// 3 x 4 matrices as arrays [r00..r22, tx, ty, tz].
const mul = (A, B) => { const o = new Array(12); for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; o[9 + r] = A[r * 3] * B[9] + A[r * 3 + 1] * B[10] + A[r * 3 + 2] * B[11] + A[9 + r]; } return o; };
const rx = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c, 0, 0, 0]; };
const ry = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c, 0, 0, 0]; };
const rz = (a) => { const c = Math.cos(a); const s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1, 0, 0, 0]; };
const tr = (x, y, z) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
const about = (j, ...R) => mul(mul(tr(...j), R.reduce(mul)), tr(-j[0], -j[1], -j[2]));
export const apply = (M, p) => [0, 1, 2].map((r) => M[r * 3] * p[0] + M[r * 3 + 1] * p[1] + M[r * 3 + 2] * p[2] + M[9 + r]);
export const BONES = 14; // pelvis, spine, head, thighs, shins, feet, upper arms, forearms, the ground (a suitcase)
// The bones' matrices for a pose, for one person's joints. +x is their left.
export function skeleton(J, p) {
  const M = new Array(BONES);
  M[0] = about(J[0], ry(p.hipYaw), rz(p.hipRoll));
  M[1] = mul(M[0], about(J[1], ry(p.spine[1] - p.hipYaw), rz(p.spine[2] - p.hipRoll), rx(p.spine[0])));
  M[2] = mul(M[1], about(J[2], ry(p.head[1]), rz(p.head[2]), rx(p.head[0])));
  for (const [k, sg, leg, arm] of [[0, 1, p.legL, p.armL], [1, -1, p.legR, p.armR]]) {
    M[3 + k] = mul(M[0], about(J[3 + k], rz(-p.hipRoll + sg * (leg.out || 0)), rx(-leg[0])));
    M[5 + k] = mul(M[3 + k], about(J[5 + k], rx(leg[1])));
    M[7 + k] = mul(M[5 + k], about(J[7 + k], rx(leg[0] - leg[1] - leg[2] + (leg[2] < 0 ? 0 : leg[2]))));
    if (leg[2] < 0) M[7 + k] = mul(M[5 + k], about(J[7 + k], rx((leg[0] - leg[1]) * 0.35 - leg[2])));
    M[9 + k] = mul(M[1], about(J[9 + k], rz(sg * arm[1]), rx(-arm[0])));
    M[11 + k] = mul(M[9 + k], about(J[11 + k], ry(-sg * arm[3]), rx(-arm[2])));
  }
  // The lower foot is on the ground (heel or ball), whatever the legs do.
  let low = Infinity;
  for (const k of [0, 1]) { const a = J[7 + k]; for (const z of [-0.07, 0.17]) low = Math.min(low, apply(M[7 + k], [a[0], 0.0, a[2] + z])[1]); }
  const T = tr(0, p.hop - low, 0); for (let b = 0; b < 13; b++) M[b] = mul(T, M[b]);
  M[13] = tr(0, 0, 0);
  return M;
}
export function clipTexels(J) {
  const out = new Float32Array(CLIP_NAMES.length * FRAMES * BONES * 3 * 4); let o = 0;
  for (const n of CLIP_NAMES) for (let f = 0; f < FRAMES; f++) for (const m of skeleton(J, clipPose(n, f / FRAMES))) for (let r = 0; r < 3; r++) { out[o++] = m[r * 3]; out[o++] = m[r * 3 + 1]; out[o++] = m[r * 3 + 2]; out[o++] = m[9 + r]; }
  return out;
}

// people.bin: a length, a JSON head, then for each person positions (int16),
// normals (int8), part and bones (uint8), tone (uint8), two head morphs
// (int8) and the triangles (uint16).
export function parsePeople(buf) {
  const n = new DataView(buf).getUint32(0, true); const at0 = 4 + n;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  if (head.format !== 1) throw new Error('people.bin: unknown format');
  return head.people.map((p) => {
    let o = at0 + p.at; const take = (T, k) => { const a = new T(buf, o, k); o += k * T.BYTES_PER_ELEMENT; return a; };
    return { joints: p.joints, marks: p.marks, position: take(Int16Array, p.v * 4), normal: take(Int8Array, p.v * 4), info: take(Uint8Array, p.v * 4), tone: take(Uint8Array, p.v * 4), morphA: take(Int8Array, p.v * 4), morphB: take(Int8Array, p.v * 4), index: take(Uint16Array, p.i) };
  });
}

const vertexHead = `
attribute vec4 aInfo; attribute vec4 aTone; attribute vec4 aMorphA; attribute vec4 aMorphB; attribute vec4 aDo; attribute vec4 aLook;
uniform highp sampler2D uClips; uniform vec3 uSkin[${SKIN.length}]; uniform vec3 uHair[${HAIR.length}]; uniform vec3 uLegs[${TROUSERS.length}];
varying vec3 vRest; varying vec3 vTop; varying vec3 vSkinC; varying vec3 vHairC; varying vec3 vLegsC; varying vec3 vTone; varying vec2 vPart;
mat4 pg1Bone(float b, float row) { int x = int(b + 0.5) * 3; int y = int(row + 0.5); vec4 a = texelFetch(uClips, ivec2(x, y), 0); vec4 c = texelFetch(uClips, ivec2(x + 1, y), 0); vec4 d = texelFetch(uClips, ivec2(x + 2, y), 0); return transpose(mat4(a, c, d, vec4(0.0, 0.0, 0.0, 1.0))); }
bool pg1Has(float flags, float bit) { return mod(floor(flags / bit), 2.0) > 0.5; }
mat4 pg1Skin() { float f = aDo.x * ${FRAMES}.0; float f0 = mod(floor(f), ${FRAMES}.0); float f1 = mod(f0 + 1.0, ${FRAMES}.0); float r = aDo.y * ${FRAMES}.0; float w = aInfo.w; float k = fract(f);
  return (pg1Bone(aInfo.y, r + f0) * w + pg1Bone(aInfo.z, r + f0) * (1.0 - w)) * (1.0 - k) + (pg1Bone(aInfo.y, r + f1) * w + pg1Bone(aInfo.z, r + f1) * (1.0 - w)) * k; }`;
const vertexMove = `
{ float part = aInfo.x; float fl = aDo.z;
  vRest = transformed;
  transformed += aMorphA.xyz * (127.0 / 2540.0) * aLook.z + aMorphB.xyz * (127.0 / 2540.0) * aLook.w;
  bool off = (part > 5.5 && part < 6.5 && !pg1Has(fl, 1.0)) || (part > 6.5 && part < 7.5 && !pg1Has(fl, 2.0)) || (part > 4.5 && part < 5.5 && !pg1Has(fl, 4.0)) || (part > 7.5 && part < 8.5 && !pg1Has(fl, 8.0)) || (part > 9.5 && part < 10.5 && !pg1Has(fl, 16.0)) || (part > 10.5 && !pg1Has(fl, 32.0));
  transformed = off ? vec3(0.0, 1.0, 0.0) : (pg1Skin() * vec4(transformed, 1.0)).xyz; }`;

function peopleMaterial(THREE, person, clips, lamp) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
  const vec = (l) => l.map((c) => new THREE.Vector3(...c)); const e = person.marks; const v3 = (n) => n.toFixed(4);
  const uniforms = { uClips: { value: clips }, uSkin: { value: vec(SKIN) }, uHair: { value: vec(HAIR) }, uLegs: { value: vec(TROUSERS) }, uLampOn: lamp || { value: 0 } };
  const S = e[5] * 10; // the head's size, against a grown-up's 1.0
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>' + vertexHead)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3(pg1Skin()) * normal;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position * 4.0;' + vertexMove)
      .replace('#include <color_vertex>', `vTop = vec3(1.0);
#ifdef USE_INSTANCING_COLOR
vTop = instanceColor.xyz;
#endif
vPart = vec2(aInfo.x, aDo.w); vTone = aTone.xyz * 3.0; { float sk = floor(aLook.x / 16.0); vSkinC = uSkin[int(sk + 0.5)]; vHairC = uHair[int(aLook.x - sk * 16.0 + 0.5)]; } vLegsC = uLegs[int(aLook.y + 0.5)];`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uLampOn; varying vec3 vRest; varying vec3 vTop; varying vec3 vSkinC; varying vec3 vHairC; varying vec3 vLegsC; varying vec3 vTone; varying vec2 vPart;
float pg1N(vec3 p) { return sin(p.x * 1.7 + sin(p.y * 1.3)) * sin(p.y * 2.1 + sin(p.z * 1.9)) * sin(p.z * 1.5 + p.x); }
float pg1In(float a, float b, float x) { return smoothstep(a - 0.004, a + 0.004, x) * (1.0 - smoothstep(b - 0.004, b + 0.004, x)); }`)
      .replace('#include <color_fragment>', `{
  float part = floor(vPart.x + 0.5); float fit = floor(vPart.y + 0.5); vec3 q = vRest; float ax = abs(q.x); vec3 c = vTop; bool front = q.z > 0.02;
  const float EY = ${v3(e[1])}; const float EX = ${v3(e[0])}; const float MY = ${v3(e[3])}; const float HIP = ${v3(e[6])}; const float SH = ${v3(e[7])}; const float NK = ${v3(e[8])};
  float fold = 1.0 + 0.10 * pg1N(q * vec3(16.0, 9.0, 16.0)) + 0.05 * pg1N(q * 41.0);
  if (part < 1.5 || (part > 6.5 && part < 7.5)) {
    bool torso = ax < ${v3(e[7] * 0.13)}; float seam = 0.0;
    if (fit > 1.5 && fit < 2.5) c = mix(c, vec3(0.62, 0.6, 0.56), step(0.5, fract(q.y * 13.0)));
    else if (fit > 3.5 && fit < 4.5) { c = vec3(0.80, 0.62, 0.02); float b = max(pg1In(HIP + 0.10, HIP + 0.15, q.y), pg1In(HIP + 0.25, HIP + 0.30, q.y)); if (!torso) c = vTop; else c = mix(c, vec3(0.75), b); }
    else if (torso && front && part < 1.5) {
      float open = fit > 0.5 && fit < 1.5 ? 0.030 + 0.035 * smoothstep(HIP, SH, q.y) : fit > 5.5 && fit < 6.5 ? 0.012 + 0.075 * smoothstep(SH - 0.30, SH + 0.02, q.y) : 0.0;
      if (open > 0.0) { float in_ = 1.0 - smoothstep(open - 0.004, open + 0.004, ax); vec3 under = vec3(0.68, 0.67, 0.64); if (fit > 5.5) under = mix(under, vec3(0.05, 0.08, 0.16), 1.0 - smoothstep(0.014, 0.020, ax)); c = mix(c * (1.0 - 0.35 * pg1In(open, open + 0.012, ax)), under, in_); }
      if (fit > 2.5 && fit < 3.5) { seam = pg1In(0.012, 0.016, ax); c *= 1.0 - 0.3 * seam; float bt = length(vec2(q.x, fract(q.y * 11.0) / 11.0 - 0.045)); c = mix(c, vec3(0.7), 1.0 - smoothstep(0.004, 0.006, bt)); }
      if (fit > 4.5 && fit < 5.5) { float pk = pg1In(HIP + 0.05, HIP + 0.20, q.y) * (1.0 - smoothstep(0.115, 0.12, ax + (q.y - HIP - 0.05) * 0.35)); c *= 1.0 - 0.14 * pk; float st = pg1In(0.022, 0.028, ax) * step(SH - 0.16, q.y); c = mix(c, vec3(0.6), st); }
      if (fit > 6.5) { c = mix(c, vec3(0.02), step(q.y, SH - 0.16)); }
    }
    c *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.012, abs(q.y - HIP - 0.05))) * step(ax, 0.2);
    c *= fold;
  } else if (part < 2.5) {
    c = vSkinC;
    if (q.y > NK) {
      vec3 h = vec3(ax, q.y, q.z); float s = ${v3(S)};
      float brow = (1.0 - smoothstep(0.0018 * s, 0.0062 * s, abs(h.y - EY - (0.0225 + 0.0045 * sin((ax / s - 0.012) * 58.0)) * s))) * smoothstep(0.010 * s, 0.016 * s, ax) * (1.0 - smoothstep(0.046 * s, 0.058 * s, ax)) * step(0.06 * s, q.z);
      c = mix(c, vHairC * 0.8 + vSkinC * 0.12, brow * 0.62);
      float lip = 1.0 - smoothstep(0.75, 1.05, length(vec2(ax / (0.026 * s), (h.y - MY) / (0.0105 * s)))); c = mix(c, c * vec3(1.0, 0.60, 0.58), lip * step(0.08 * s, q.z)); c *= 1.0 - 0.45 * lip * (1.0 - smoothstep(0.0, 0.0022 * s, abs(h.y - MY)));
      float eye = length(vec2((ax - EX) / (0.021 * s), (h.y - EY) / (0.012 * s))); c *= 1.0 - 0.42 * (1.0 - smoothstep(0.75, 1.35, eye)) * step(0.07 * s, q.z);
      float cheek = 1.0 - smoothstep(0.0, 0.028 * s, length(vec2(ax - 0.040 * s, h.y - EY + 0.040 * s))); c = mix(c, c * vec3(1.10, 0.90, 0.88), cheek * 0.6);
      float line = EY + (q.z > 0.06 * s ? 0.052 : 0.012) * s; c = mix(c, vHairC, 0.85 * smoothstep(line, line + 0.012 * s, h.y) * step(q.z, 0.2));
    }
  } else if (part < 3.5) { c = vLegsC * fold * (1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.006, abs(q.z))) * step(0.1, ax)); }
  else if (part < 4.5) c = vec3(0.04, 0.036, 0.035) * vTone + vec3(0.16) * step(fit, 5.5) * step(0.12, vLegsC.b) * vTone;
  else if (part < 5.5 || (part > 7.5 && part < 8.5)) c = vHairC * vTone * (0.85 + 0.4 * pg1N(vec3(q.x * 190.0, q.y * 14.0, q.z * 120.0)));
  else if (part < 6.5) c = (vTop * 0.45 + vec3(0.09, 0.06, 0.035)) * vTone;
  else if (part < 9.5) c = vTone * vec3(0.66, 0.64, 0.62) * (1.0 - 0.75 * smoothstep(EY + 0.0035, EY + 0.0075, q.y));
  else if (part < 10.5) c = mix(vTop, vec3(0.32, 0.22, 0.05), 0.5) * vTone * (0.9 + 0.2 * step(0.5, fract(q.x * 60.0)));
  else c = (vLegsC + vec3(0.05, 0.07, 0.09)) * vTone * (0.85 + 0.15 * step(0.4, fract(q.x * 14.0)));
  diffuseColor.rgb *= max(c, vec3(0.0));
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (diffuseColor.rgb * 0.8 + 0.012) * vec3(1.0, 0.84, 0.62) * uLampOn;');
  };
  m.customProgramCacheKey = () => 'pg1-people-' + e.join();
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, uniforms); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + vertexHead).replace('#include <begin_vertex>', 'vec3 transformed = position * 4.0;' + vertexMove); };
  depth.customProgramCacheKey = () => 'pg1-people-depth';
  return { m, depth };
}

// The near crowd: begin(), put(...) for each person, end(). Until people.bin
// has arrived `ready` is false and the light figures stand in.
export function createPeople(THREE, root, { cap, lite = false, lamp = null, shadows = false, url = lite ? '/kingdom/people-lite.bin' : '/kingdom/people.bin', name = (o, n) => { o.name = n; return o; }, buffer = null } = {}) {
  const kinds = []; const api = { ready: false, count: 0, error: null };
  const share = [0.62, 0.62, 0.36].map((s) => Math.max(4, Math.ceil(cap * s)));
  const m4 = new THREE.Matrix4(); const quat = new THREE.Quaternion(); const up = new THREE.Vector3(0, 1, 0); const pos = new THREE.Vector3(); const scl = new THREE.Vector3(); const col = new THREE.Color();
  const build = (buf) => {
    parsePeople(buf).forEach((p, k) => {
      const g = new THREE.BufferGeometry(); const n = share[k]; const at = (a, norm) => new THREE.BufferAttribute(a, 4, norm);
      g.setAttribute('position', at(p.position, true)); g.setAttribute('normal', at(p.normal, true)); g.setAttribute('aTone', at(p.tone, true)); g.setAttribute('aMorphA', at(p.morphA, true)); g.setAttribute('aMorphB', at(p.morphB, true));
      const info = new Float32Array(p.info); for (let i = 3; i < info.length; i += 4) info[i] /= 255; g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
      g.setIndex(new THREE.BufferAttribute(p.index, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
      const act = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); const look = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      act.setUsage(THREE.DynamicDrawUsage); look.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aDo', act); g.setAttribute('aLook', look);
      const tex = new THREE.DataTexture(clipTexels(p.joints), BONES * 3, CLIP_NAMES.length * FRAMES, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
      const { m, depth } = peopleMaterial(THREE, p, tex, lamp);
      const mesh = name(new THREE.InstancedMesh(g, m, n), 'pedestrians-near'); mesh.customDepthMaterial = depth; mesh.castShadow = shadows; mesh.frustumCulled = false; mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, col.setHex(0xffffff)); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); root.add(mesh); kinds.push({ mesh, act, look, n: 0, cap: n, tex });
    });
    api.ready = true;
  };
  if (buffer) build(buffer);
  else new THREE.FileLoader().setResponseType('arraybuffer').load(url, (buf) => { try { build(buf); } catch (e) { api.error = String(e && e.message); } }, undefined, () => { api.error = 'people.bin did not load'; });
  Object.assign(api, {
    begin() { api.count = 0; for (const k of kinds) k.n = 0; },
    // One person: where, facing, look, what they do and how far through it. False when full.
    put(x, y, z, heading, look, clip, phase, scale = 1, extra = 0, drop = 0) {
      const k = kinds[look.kind]; if (!k || k.n >= k.cap || api.count >= cap) return false;
      const i = k.n++; api.count++; quat.setFromAxisAngle(up, heading); const w = look.build * scale;
      m4.compose(pos.set(x, y, z), quat, scl.set(w, look.height * scale, w)); k.mesh.setMatrixAt(i, m4);
      const c = 1 - look.a - look.b; k.act.setXYZW(i, ((phase % 1) + 1) % 1, clip, (look.flags | extra) & ~drop, look.fit); k.look.setXYZW(i, look.skin * 16 + look.hair, look.trousers, look.a - c, look.b - c);
      k.mesh.setColorAt(i, col.setHex(look.top)); return true;
    },
    end() { for (const k of kinds) { k.mesh.count = k.n; if (!k.n) continue; k.mesh.instanceMatrix.needsUpdate = true; k.mesh.instanceColor.needsUpdate = true; k.act.needsUpdate = true; k.look.needsUpdate = true; } },
    dispose() { for (const k of kinds) k.tex.dispose(); }
  });
  return api;
}
// Seconds through a clip, as a share of it (walking: from the metres covered).
export const clipPhase = (name, t, metres, seed) => (CLIP_S[name] ? t / CLIP_S[name] : metres / (name === 'run' ? STRIDE_M.run : STRIDE_M.walk)) + (seed * 0.618) % 1;
