// PG1 City: what flies and floats. One merged geometry each, so an airliner,
// the helicopter or a whole crowd of drones is one draw call, blades and lamps
// included. Built in metres (the drone in its crowd's own unit), +z forward,
// y up.
//
//   droneGeometry(THREE, o)      a quadcopter: shell, canopy, camera, tapered
//                                arms, motors, spinning two-blade props, skids
//   airlinerGeometry(THREE)      a twin jet: tapered fuselage, swept wings with
//                                winglets, engines, fin, lit cabin windows
//   helicopterGeometry(THREE)    a light twin: glass nose, boom, fin, skids,
//                                spinning main and tail rotors
//   hullGeometry(THREE, w, h, l) a boat's hull with a pointed, flared bow
//   cabinGeometry(THREE, w, h, l) a wheelhouse with a raked windscreen
//   boatGeometry(THREE, o)       a whole boat or a small cargo ship in one
//   fleetMaterial(THREE, u, o)   their material: vertex colour, a light of its
//                                own per vertex (aGlow), and blades turned in
//                                the shader (aSpin), so nothing is re-uploaded
//   tilt(prev, now, dt)          how far a drone leans for its speed and turn
//
// Nothing here is counted or captioned: it is scenery and the look of the
// actors, never a number.

const cat = (THREE, parts) => {
  const gs = parts.map((p) => ({ ...p, g: p.g.index ? p.g.toNonIndexed() : p.g }));
  const n = gs.reduce((k, p) => k + p.g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3); const nor = new Float32Array(n * 3); const col = new Float32Array(n * 3); const glo = new Float32Array(n * 3); const spi = new Float32Array(n * 4); let o = 0;
  for (const { g, col: c, glow = 0, spin = null } of gs) {
    const m = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < m; i++) { const j = o + i; col.set(c, j * 3); glo.set([c[0] * glow, c[1] * glow, c[2] * glow], j * 3); if (spin) spi.set(spin, j * 4); }
    o += m; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a, size] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aGlow', glo, 3], ['aSpin', spi, 4]]) out.setAttribute(name, new THREE.BufferAttribute(a, size));
  out.computeBoundingSphere();
  return out;
};
const rgb = (THREE, hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
const box = (THREE, w, h, d, x = 0, y = 0, z = 0) => at(new THREE.BoxGeometry(w, h, d), x, y, z);
const ball = (THREE, r, sx, sy, sz, x, y, z, a = 8, b = 5) => { const g = new THREE.SphereGeometry(r, a, b); g.scale(sx, sy, sz); return at(g, x, y, z); };
const lamp = (THREE, r, x, y, z) => at(new THREE.OctahedronGeometry(r, 0), x, y, z);
// A side outline [[z, y], ...] made `w` wide, centred on x.
const side = (THREE, pts, w) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: w, bevelEnabled: false, curveSegments: 1 }); g.translate(0, 0, -w / 2); g.rotateY(-Math.PI / 2); return g; };
// A flat outline [[x, z], ...] seen from above, `t` thick, its top at y.
const slab = (THREE, pts, t, y, dihedral = 0) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), { depth: t, bevelEnabled: false, curveSegments: 1 }); g.rotateX(Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + y + Math.abs(p.getX(i)) * dihedral); g.computeVertexNormals(); return g; };
// Turned about y at (x, z), or about x at (y, z); radians a second.
const spinY = (x, z, rate) => [x, z, 1, rate]; const spinX = (y, z, rate) => [y, z, 2, rate];

export function droneGeometry(THREE, { body, arms = body, light, selfLight = 0.22, navRed, navWhite, lampBoost = 2.5, lampScale = 0.3, fine = false, low = false } = {}) {
  const B = rgb(THREE, body); const A = rgb(THREE, arms); const DARK = [0.02, 0.021, 0.024]; const HUB = 0.78; const L = 1.6 * lampBoost;
  const parts = [
    { g: ball(THREE, 0.5, 0.84, 0.32, 1.12, 0, 0, 0, fine ? 14 : 8, fine ? 8 : 5), col: B, glow: selfLight },
    { g: ball(THREE, 0.3, 0.95, 0.5, 1.25, 0, 0.1, 0.16, fine ? 12 : 7, fine ? 6 : 4), col: [0.03, 0.035, 0.045] },
    { g: ball(THREE, 0.13, 1, 1, 1, 0, -0.2, 0.4, 6, 4), col: DARK },
    { g: lamp(THREE, 0.2 * lampScale, 0, -0.2, 0.53), col: rgb(THREE, light), glow: L },
    { g: lamp(THREE, 0.34 * lampScale, 0, -0.06, 0.57), col: rgb(THREE, light), glow: L },
    { g: lamp(THREE, 0.4 * lampScale, HUB, 0.02, HUB), col: rgb(THREE, navRed), glow: L },
    { g: lamp(THREE, 0.4 * lampScale, -HUB, 0.02, HUB), col: rgb(THREE, navWhite), glow: L }
  ];
  if (!low) for (const x of [-0.26, 0.26]) parts.push({ g: box(THREE, 0.04, 0.04, 0.85, x, -0.36, 0), col: DARK }, { g: box(THREE, 0.035, 0.24, 0.05, x, -0.25, 0), col: DARK });
  for (const [x, z] of [[HUB, HUB], [-HUB, HUB], [HUB, -HUB], [-HUB, -HUB]]) {
    const arm = new THREE.CylinderGeometry(0.04, 0.075, 0.85, 5, 1, true); arm.rotateZ(-Math.PI / 2); arm.translate(0.66, 0.02, 0); arm.rotateY(-Math.atan2(z, x));
    const dir = x * z > 0 ? 1 : -1;
    parts.push({ g: arm, col: A, glow: selfLight }, { g: at(new THREE.CylinderGeometry(0.085, 0.1, 0.16, 5, 1), x, 0.08, z), col: DARK },
      { g: box(THREE, 0.98, 0.014, 0.085, x, 0.18, z), col: [0.05, 0.052, 0.058], spin: spinY(x, z, dir * 21) });
  }
  return cat(THREE, parts);
}

export function airlinerGeometry(THREE, { fine = false } = {}) {
  const WHITE = [0.86, 0.88, 0.9]; const GREY = [0.5, 0.53, 0.57]; const BLUE = [0.03, 0.13, 0.55]; const GOLD = [0.9, 0.58, 0.05]; const DARK = [0.02, 0.022, 0.028]; const S = 0.16;
  const tube = new THREE.LatheGeometry([[0.02, -20], [0.55, -19], [1.5, -13.5], [2, -8], [2, 13], [1.72, 16.4], [1.05, 18.5], [0.02, 19.5]].map(([x, y]) => new THREE.Vector2(x, y)), fine ? 18 : 10); tube.rotateX(Math.PI / 2);
  const parts = [
    { g: tube, col: WHITE, glow: S },
    { g: box(THREE, 3.93, 0.42, 21, 0, 0.55, 2.4), col: [1, 0.83, 0.55], glow: 0.95 },      // the cabin windows
    { g: box(THREE, 2.1, 0.5, 0.9, 0, 0.85, 17.1), col: DARK },                            // the flight deck
    { g: side(THREE, [[-12.8, 1.5], [-17.4, 8.2], [-19.8, 8.2], [-18.7, 0.9]], 0.42), col: BLUE, glow: S * 1.6 },
    { g: side(THREE, [[-14.6, 3.9], [-15.5, 5.2], [-19.35, 5.2], [-19.15, 3.9]], 0.5), col: GOLD, glow: S * 1.6 }
  ];
  for (const s of [-1, 1]) {
    const f = (pts) => (s > 0 ? pts : pts.slice().reverse()).map(([x, z]) => [x * s, z]);
    parts.push({ g: slab(THREE, f([[1.6, 5.4], [18, -4.6], [18, -6.8], [6.6, -2.6], [1.6, -2.4]]), 0.42, -0.9, 0.07), col: GREY, glow: S },
      { g: slab(THREE, f([[0.5, -14.6], [6.6, -17.8], [6.6, -19.2], [0.5, -18]]), 0.3, 0.9, 0.04), col: GREY, glow: S },
      { g: side(THREE, [[-4.7, 0.3], [-6.2, 2.5], [-7.3, 2.5], [-6.9, 0.3]], 0.2).translate(s * 18, 0, 0), col: BLUE, glow: S });
    const eng = new THREE.CylinderGeometry(1.15, 0.85, 4.4, fine ? 14 : 8, 1); eng.rotateX(Math.PI / 2); parts.push({ g: at(eng, s * 6.4, -1.95, 2.6), col: WHITE, glow: S });
    const fan = new THREE.CylinderGeometry(0.98, 0.98, 0.1, fine ? 14 : 8, 1); fan.rotateX(Math.PI / 2); parts.push({ g: at(fan, s * 6.4, -1.95, 4.83), col: DARK });
  }
  return cat(THREE, parts);
}

export function helicopterGeometry(THREE, { fine = false } = {}) {
  const NAVY = [0.03, 0.09, 0.24]; const GOLD = [0.9, 0.58, 0.05]; const GLASS = [0.03, 0.045, 0.06]; const DARK = [0.03, 0.032, 0.036]; const S = 0.35; const a = fine ? 18 : 10; const b = fine ? 12 : 7;
  const boom = new THREE.CylinderGeometry(0.26, 0.72, 9, fine ? 12 : 6, 1, true); boom.rotateX(-Math.PI / 2);
  const parts = [
    { g: ball(THREE, 1.75, 1, 1, 2, 0, 0, 0.6, a, b), col: NAVY, glow: S },
    { g: ball(THREE, 1.62, 1, 0.92, 1.15, 0, 0.2, 2.75, a, b), col: GLASS },
    { g: box(THREE, 3.56, 0.24, 4.4, 0, -0.35, 0.2), col: GOLD, glow: 0.3 },
    { g: box(THREE, 1.5, 0.95, 3.8, 0, 1.75, -0.3), col: NAVY, glow: S },
    { g: at(boom, 0, 0.55, -6.6), col: NAVY, glow: S },
    { g: side(THREE, [[-10, 0.6], [-11.6, 3.2], [-12.6, 3.2], [-11.3, 0.2]], 0.24), col: GOLD, glow: 0.3 },
    { g: box(THREE, 3.4, 0.14, 0.9, 0, 0.6, -9.4), col: NAVY, glow: S },
    { g: box(THREE, 0.3, 1.1, 0.3, 0, 2.5, 0), col: DARK },
    { g: box(THREE, 17, 0.07, 0.5, 0, 3.05, 0), col: DARK, glow: 0.4, spin: spinY(0, 0, 23) }, { g: box(THREE, 0.5, 0.07, 17, 0, 3.05, 0), col: DARK, glow: 0.4, spin: spinY(0, 0, 23) },
    { g: box(THREE, 0.08, 2.5, 0.24, 0.42, 1.4, -11.3), col: GOLD, spin: spinX(1.4, -11.3, 37) }, { g: box(THREE, 0.08, 0.24, 2.5, 0.42, 1.4, -11.3), col: GOLD, spin: spinX(1.4, -11.3, 37) },
    { g: lamp(THREE, 0.28, 1.95, 0.6, -0.4), col: [1, 0.12, 0.08], glow: 4 }, { g: lamp(THREE, 0.28, -1.95, 0.6, -0.4), col: [0.1, 1, 0.35], glow: 4 }, { g: lamp(THREE, 0.3, 0, -1.5, 3.6), col: [1, 0.95, 0.8], glow: 5 }
  ];
  for (const s of [-1, 1]) { parts.push({ g: box(THREE, 0.14, 0.14, 6.4, s * 1.35, -2.35, 0.5), col: DARK }); for (const z of [-1.1, 2]) { const leg = new THREE.BoxGeometry(0.1, 1.2, 0.14); leg.rotateZ(s * 0.35); parts.push({ g: at(leg, s * 1.15, -1.8, z), col: DARK }); } }
  return cat(THREE, parts);
}

// A hull centred on its middle: the deck wider than the keel, a pointed bow.
export function hullGeometry(THREE, w, h, l) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.14], [0.34, 0.36], [0, 0.5], [-0.34, 0.36], [-0.5, 0.14]].map(([x, z]) => new THREE.Vector2(x, z))), { depth: 1, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(Math.PI / 2); g.translate(0, 0.5, 0); // y -0.5 .. 0.5, bow at +z
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const low = p.getY(i) < 0; p.setXYZ(i, p.getX(i) * w * (low ? 0.72 : 1), p.getY(i) * h + (low ? 0 : Math.max(0, p.getZ(i)) * h * 0.7), p.getZ(i) * l * (low ? 0.9 : 1)); }
  g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
export function cabinGeometry(THREE, w, h, l) { const g = side(THREE, [[-l / 2, -h / 2], [l / 2, -h / 2], [l * 0.34, h / 2], [-l * 0.44, h / 2]], w); g.computeBoundingSphere(); return g; }

// A water taxi's cabin in the unit space its boat is scaled from (1 wide, 2
// high, 1 long): a navy wheelhouse, a lit window band, a white roof.
export function taxiCabinGeometry(THREE) {
  return cat(THREE, [
    { g: cabinGeometry(THREE, 1, 2, 1), col: [0.03, 0.08, 0.17], glow: 0.1 },
    { g: box(THREE, 1.02, 0.62, 0.66, 0, 0.12, -0.05), col: [1, 0.78, 0.48], glow: 0.9 },
    ...[-0.2, 0.02].map((z) => ({ g: box(THREE, 1.04, 0.64, 0.035, 0, 0.12, z), col: [0.03, 0.08, 0.17], glow: 0.1 })),
    { g: box(THREE, 1.12, 0.14, 0.94, 0, 1.05, -0.05), col: [0.88, 0.9, 0.92], glow: 0.05 }
  ]);
}

// A whole boat, its waterline at y -h/2 .. : hull, a dark bottom, deck, a
// wheelhouse with a lit window band, a mast and its lamps. cargo: boxes on
// the deck and the wheelhouse aft.
// lit: a boat a real event brought. A strip of its light along both sides, a
// brighter lamp on the mast and one at the bow, so it reads from high up at night.
export function boatGeometry(THREE, { w, h, l, hull, cabin, light, cargo = false, lit = false }) {
  const H = rgb(THREE, hull); const C = rgb(THREE, cabin); const Lc = rgb(THREE, light); const top = h / 2;
  const cl = cargo ? l * 0.13 : l * 0.34; const ch = cargo ? h * 1.5 : h; const cz = cargo ? -l * 0.38 : -l * 0.1; const cw = w * 0.74;
  const parts = [
    { g: hullGeometry(THREE, w, h, l), col: H, glow: 0.06 },
    { g: hullGeometry(THREE, w * 1.01, h * 0.3, l * 0.985).translate(0, -h * 0.36, 0), col: [0.1, 0.02, 0.015] },
    { g: box(THREE, w * 0.86, 0.1, l * 0.62, 0, top + 0.02, -l * 0.17), col: [0.24, 0.15, 0.08] },
    { g: at(cabinGeometry(THREE, cw, ch, cl), 0, top + ch / 2, cz), col: C, glow: 0.08 },
    { g: box(THREE, cw * 1.02, ch * 0.3, cl * 0.72, 0, top + ch * 0.62, cz - cl * 0.05), col: [1, 0.8, 0.5], glow: 0.9 },
    { g: box(THREE, cw * 1.12, 0.12, cl * 0.9, 0, top + ch, cz - cl * 0.05), col: H, glow: 0.06 },
    { g: box(THREE, 0.12, h * 1.1, 0.12, 0, top + ch + h * 0.55, cz), col: [0.3, 0.31, 0.33] },
    { g: lamp(THREE, lit ? 0.62 : 0.24, 0, top + ch + h * 1.15, cz), col: Lc, glow: 4 },
    { g: lamp(THREE, 0.17, w * 0.4, top + 0.35, l * 0.22), col: [1, 0.1, 0.06], glow: 4 }, { g: lamp(THREE, 0.17, -w * 0.4, top + 0.35, l * 0.22), col: [0.1, 1, 0.35], glow: 4 }
  ];
  if (lit) { for (const s of [-1, 1]) parts.push({ g: box(THREE, 0.2, 0.3, l * 0.66, s * w * 0.49, top + 0.08, -l * 0.16), col: Lc, glow: 2.6 }); parts.push({ g: box(THREE, w * 0.86, 0.3, 0.2, 0, top + 0.08, -l * 0.49), col: Lc, glow: 2.6 }, { g: lamp(THREE, 0.4, 0, top + 0.7, l * 0.4), col: Lc, glow: 4 }); }
  if (cargo) { const cols = [[0.55, 0.12, 0.06], [0.05, 0.2, 0.45], [0.6, 0.38, 0.05], [0.12, 0.32, 0.2]]; for (let i = 0; i < 6; i++) parts.push({ g: box(THREE, w * 0.37, 1.7 + (i % 3 === 1 ? 1.7 : 0), l * 0.17, (i % 2 ? 1 : -1) * w * 0.195, top + 0.85 + (i % 3 === 1 ? 0.85 : 0), -l * 0.23 + Math.floor(i / 2) * l * 0.18), col: cols[i % 4], glow: 0.05 }); }
  return cat(THREE, parts);
}

// u: { uTime, uLit } shared uniforms ({ value }). uLit: how strongly the
// lights show (low by day).
export function fleetMaterial(THREE, u, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.36, metalness: 0.1, ...o });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFleetT = u.uTime; sh.uniforms.uFleetLit = u.uLit;
    const turn = (v) => `if (aSpin.z > 0.5) { float pgA = mod(uFleetT * aSpin.w, 6.2831853); float pgC = cos(pgA); float pgS = sin(pgA); ${v} }`;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGlow;\nattribute vec4 aSpin;\nuniform float uFleetT;\nvarying vec3 vFleetGlow;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvFleetGlow = aGlow;\n${turn('if (aSpin.z < 1.5) { vec2 q = transformed.xz - aSpin.xy; transformed.xz = aSpin.xy + vec2(q.x * pgC - q.y * pgS, q.x * pgS + q.y * pgC); } else { vec2 q = transformed.yz - aSpin.xy; transformed.yz = aSpin.xy + vec2(q.x * pgC - q.y * pgS, q.x * pgS + q.y * pgC); }')}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFleetGlow;\nuniform float uFleetLit;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vFleetGlow * uFleetLit;');
  };
  m.customProgramCacheKey = () => 'pg1-fleet';
  return m;
}

export const MAX_TILT = 0.42;
const clamp = (v, k) => Math.max(-k, Math.min(k, v));
// A drone leans into its speed (nose down) and into a turn. prev and now:
// { x, z, heading, pitch, roll }; eased, so it never snaps. y up, +z forward.
export function tilt(prev, now, dt) {
  if (!prev || !(dt > 0)) return { pitch: 0, roll: 0 };
  const vx = (now.x - prev.x) / dt; const vz = (now.z - prev.z) / dt; const s = Math.sin(now.heading); const c = Math.cos(now.heading);
  // A jump (a cut, a respawn) is not a speed.
  if (Math.hypot(vx, vz) > 160) return { pitch: 0, roll: 0 };
  const ahead = vx * s + vz * c; const across = vx * c - vz * s;
  let d = now.heading - prev.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
  const k = Math.min(1, dt * 3.5);
  const pitch = clamp(ahead * 0.012, MAX_TILT); const roll = -clamp(across * 0.012 + (d / dt) * 0.22, MAX_TILT);
  return { pitch: (prev.pitch || 0) + (pitch - (prev.pitch || 0)) * k, roll: (prev.roll || 0) + (roll - (prev.roll || 0)) * k };
}
