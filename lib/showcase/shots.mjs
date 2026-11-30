// PG1 Showcase: the shots and their scripted camera paths, for the offline
// render (scripts/showcase-render.mjs). Pure: no browser, no three.js, so
// the paths are tested on their own (tests/showcase.test.mjs).
//
// A pose is the viewer's own camera terms (public/sandbox/controls.js):
//   { target: [x, y, z], dist, theta, phi, fov, focus }
// the camera at target + dist * (sin phi cos theta, cos phi, sin phi sin theta),
// looking at target; focus is the distance kept sharp (depth of field), or
// null for none (deep space: nothing is out of focus at infinity).
//
// A plan is a few keyed poses over the shot (t from 0 to 1), eased so every
// move starts and ends at rest (smootherstep), with distances blended in
// log space so a descent from orbit to the ground slows as it nears it.
//
//   SHOTS                    the five shots, in cut order
//   planShot(id, ctx)        a shot's plan from what the scene holds (ctx)
//   poseAt(plan, t)          the pose at t (0..1)
//   cameraPosition(pose)     where that puts the camera (world metres)
//   frameCount(seconds, fps) frames in a shot

export const SHOWCASE_FPS = 30;

// Each 4 to 6 seconds. scene: 'city' (PG1 City, public/kingdom/) or
// 'sandbox' (the Sandbox viewer, public/sandbox/). world: which world the
// viewer shows ('first-universe' is view only: never stepped, reset or
// changed). light / weather: how the shot is lit.
export const SHOTS = Object.freeze([
  Object.freeze({ id: 'city-night', title: 'PG1 City at night', scene: 'city', seconds: 5, light: 'night', weather: { state: 'clear', cloud: 0.1 }, move: 'dolly and crane up along the river, drones overhead, lamp pools on the quays, the beacons lit by real events' }),
  Object.freeze({ id: 'city-rain', title: 'PG1 City in Dublin rain', scene: 'city', seconds: 4, light: 'night-rain', weather: { state: 'rain', cloud: 1 }, move: 'a long lens low over the wet north quay, pushing towards the tower: reflections, traffic, the river' }),
  Object.freeze({ id: 'first-universe', title: 'PG1 Universe: down to the ground', scene: 'sandbox', world: 'first-universe', seconds: 5, look: { hdri: 'by-hour' }, move: 'a low, sweeping descent over the islands to people in a town square' }),
  Object.freeze({ id: 'benin-warri', title: 'Benin–Warri c. 1610: a canoe at dawn', scene: 'sandbox', world: 'benin-warri', seconds: 4, weather: { state: 'mist', fog: 0.25, cloud: 0.3, dark: 0.1 }, look: { hdri: 'misty_dawn', hdriIntensity: 0.6, mood: 'dawn', ripple: 2.4, mist: true, hdriIntensity: 0.5, heroes: { canoe: 'canoe' } }, move: 'a low orbit round a carved canoe and its paddlers on the river at dawn, in light mist' }),
  Object.freeze({ id: 'deep-space', title: 'A planet and its star', scene: 'sandbox', world: 'space', seconds: 4, look: { mood: 'space' }, move: 'slow orbit and push-in on a planet, its star beyond' })
]);

export const shotById = (id) => SHOTS.find((s) => s.id === id) || null;
export const frameCount = (seconds, fps = SHOWCASE_FPS) => Math.max(1, Math.round(seconds * fps));

// Starts and ends at rest.
export function smootherstep(t) { const x = Math.max(0, Math.min(1, t)); return x * x * x * (x * (x * 6 - 15) + 10); }
const lerp = (a, b, t) => a + (b - a) * t;
const logLerp = (a, b, t) => Math.exp(lerp(Math.log(Math.max(1e-6, a)), Math.log(Math.max(1e-6, b)), t));

export function cameraPosition(p) {
  const s = Math.sin(p.phi);
  return [p.target[0] + s * Math.cos(p.theta) * p.dist, p.target[1] + Math.cos(p.phi) * p.dist, p.target[2] + s * Math.sin(p.theta) * p.dist];
}

// The pose at t (0..1): between the two keys either side, eased over the
// whole shot (one smooth move, never a stop at a middle key).
export function poseAt(plan, t) {
  const keys = plan.keys;
  const u = smootherstep(t);
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1].t) i++;
  const a = keys[i]; const b = keys[i + 1] || a;
  const k = b.t > a.t ? Math.max(0, Math.min(1, (u - a.t) / (b.t - a.t))) : 0;
  const A = a.pose; const B = b.pose;
  const dist = logLerp(A.dist, B.dist, k);
  // Focus keeps its proportion to the distance (the hero stays sharp as the camera moves).
  const focus = A.focus === null || B.focus === null ? null : dist * lerp((A.focus ?? A.dist) / A.dist, (B.focus ?? B.dist) / B.dist, k);
  return {
    target: [0, 1, 2].map((j) => lerp(A.target[j], B.target[j], k)),
    dist,
    theta: lerp(A.theta, B.theta, k),
    phi: lerp(A.phi, B.phi, k),
    fov: lerp(A.fov || 45, B.fov || 45, k),
    focus,
    ...(A.free && B.free ? { free: true } : {})
  };
}

const key = (t, pose) => ({ t, pose });

// A shot's plan from what the scene holds. ctx (all optional, scene metres):
//   city:  { heroBearing, junction: { x, z } }
//   first-universe: { spaceAlt, ground: [x, y, z] }   (a town square)
//   benin-warri: { canoe: [x, y, z], walls: [x, y, z] }
//   deep-space: { planet: [x, y, z], planetSize, star: [x, y, z] }
export function planShot(id, ctx = {}) {
  const shot = shotById(id);
  if (!shot) throw new Error(`unknown shot ${id}`);
  const base = { id, seconds: shot.seconds, frames: frameCount(shot.seconds) };
  if (id === 'city-night') {
    // Low over the river from the east, rising a little as it pushes in on the tower.
    const th = ctx.heroBearing ?? 0.16;
    return { ...base, keys: [
      key(0, { target: [0, 110, 60], dist: 980, theta: th + 0.05, phi: 1.47, fov: 40, focus: 980 }),
      key(1, { target: [0, 150, 0], dist: 600, theta: th - 0.04, phi: 1.36, fov: 36, focus: 600 })
    ] };
  }
  if (id === 'city-rain') {
    // Low over the river in the rain, pushing towards the PG1 Tower: the wet
    // quays on both sides mirroring the lit facades and lamps, traffic with
    // its headlight cones, the bridges ahead.
    return { ...base, keys: [
      key(0, { target: [-40, 70, 55], dist: 520, theta: Math.PI - 0.11, phi: 1.555, fov: 40, focus: 520 }),
      key(1, { target: [-20, 78, 52], dist: 400, theta: Math.PI - 0.135, phi: 1.545, fov: 38, focus: 400 })
    ] };
  }
  if (id === 'first-universe') {
    // Never top-down: a low, oblique sweep in from high over the islands,
    // turning as it descends, to people in a town square (depth of field on them).
    const alt = ctx.spaceAlt || 2000; const g = ctx.ground || [0, 0, 0];
    return { ...base, keys: [
      key(0, { target: [g[0], g[1] + 20, g[2]], dist: alt * 1.5, theta: (ctx.endTheta ?? 1.05) - 0.85, phi: 0.95, fov: 42, focus: alt * 1.5 }),
      key(0.55, { target: [g[0], g[1] + 6, g[2]], dist: 260, theta: (ctx.endTheta ?? 1.05) - 0.3, phi: 1.25, fov: 40, focus: 260 }),
      key(1, { target: [g[0], g[1] + 1.0, g[2]], dist: 30, theta: ctx.endTheta ?? 1.05, phi: 1.3, fov: 34, focus: 30 })
    ] };
  }
  if (id === 'benin-warri') {
    // A carved canoe and its paddlers on the river at dawn, in light mist: a
    // low orbit round them that rises a little, the landing's thatched
    // pavilion beyond. (The walls of Benin stand some 700 m inland: too far
    // to read in the same frame as the canoe.)
    const c = ctx.canoe || [0, 0, 0]; const w = ctx.walls || [c[0] + 670, 0, c[2] - 340];
    const away = Math.atan2(c[2] - w[2], c[0] - w[0]);
    return { ...base, keys: [
      key(0, { target: [c[0], c[1] + 1.0, c[2]], dist: 22, theta: away - 0.55, phi: 1.46, fov: 38, focus: 22 }),
      key(1, { target: [c[0], c[1] + 1.2, c[2]], dist: 17, theta: away + 0.35, phi: 1.36, fov: 36, focus: 17 })
    ] };
  }
  if (id === 'deep-space') {
    // The planet in front, its star beyond and to one side (never behind it).
    const p = ctx.planet || [0, 3000, 0]; const s = ctx.star || [p[0] + 4000, p[1], p[2]]; const r = ctx.planetSize || 80;
    const fromStar = Math.atan2(p[2] - s[2], p[0] - s[0]);
    return { ...base, keys: [
      key(0, { target: p, dist: r * 7, theta: fromStar + 0.45, phi: 1.98, fov: 45, focus: null }),
      key(1, { target: p, dist: r * 5.6, theta: fromStar + 0.52, phi: 2.02, fov: 42, focus: null })
    ] };
  }
  throw new Error(`no plan for ${id}`);
}

// STILLS: single frames at full resolution (scripts/showcase-render.mjs
// --stills), for the post visuals and the trade-centre screenshots. Each is
// a scene, a light and either a fixed pose, a moment of a shot's plan, or a
// pose round an entity found in the world (trade centres: markets, landings,
// anchorages, ports).
const RAIN = Object.freeze({ scene: 'city', light: 'night-rain', weather: { state: 'rain', cloud: 1 } });
export const STILLS = Object.freeze([
  Object.freeze({ id: 'cover', ...RAIN, shot: 'city-rain', t: 0.7, title: 'Low over the river in the rain, the tower ahead' }),
  Object.freeze({ id: 'tower-cluster', ...RAIN, pose: { target: [-200, 18, 40], dist: 300, theta: -2.9, phi: 1.47, fov: 34 }, title: 'The tower cluster in the rain' }),
  Object.freeze({ id: 'promenade', ...RAIN, pose: { target: [-250, 12, 66], dist: 260, theta: 3.02, phi: 1.46, fov: 36 }, title: 'The riverside promenade and its lamp pools' }),
  Object.freeze({ id: 'city-strip', ...RAIN, pose: { target: [-150, 22, 58], dist: 420, theta: Math.PI, phi: 1.5, fov: 30 }, title: 'The city along the river, the bridge ahead' }),
  Object.freeze({ id: 'aerial-rain', ...RAIN, weather: { state: 'drizzle', cloud: 1 }, pose: { target: [0, 95, 80], dist: 520, theta: 0.78, phi: 1.43, fov: 42 }, title: 'Over the river in the rain, the shield on the tower' }),
  Object.freeze({ id: 'city-night', scene: 'city', light: 'night', weather: { state: 'clear', cloud: 0.1 }, shot: 'city-night', t: 0.66, title: 'PG1 City at night' }),
  Object.freeze({ id: 'deep-space', scene: 'sandbox', world: 'space', look: { mood: 'space' }, shot: 'deep-space', t: 0.25, title: 'A planet and its star' }),
  // Trade centres, each of its own time (Benin–Warri c. 1610 from its sourced template; the Universe today).
  Object.freeze({ id: 'trade-benin-market', scene: 'sandbox', world: 'benin-warri', weather: { state: 'mist', fog: 0.25, cloud: 0.3, dark: 0.1 }, look: { hdri: 'misty_dawn', hdriIntensity: 0.5, mood: 'dawn', heroes: { canoe: 'canoe' } }, entity: 'market-benin-1', dist: 48, phi: 1.22, theta: 0.6, title: 'Benin City c. 1610: a street market near the palace (M1)' }),
  Object.freeze({ id: 'trade-ughoton', scene: 'sandbox', world: 'benin-warri', weather: { state: 'mist', fog: 0.25, cloud: 0.3, dark: 0.1 }, look: { hdri: 'misty_dawn', hdriIntensity: 0.5, mood: 'dawn', ripple: 2.4, heroes: { canoe: 'canoe' } }, entity: 'landing-ughoton', dist: 60, phi: 1.2, theta: 2.4, title: 'Ughoton, Benin\'s river port (B5), with canoes' }),
  Object.freeze({ id: 'trade-anchorage', scene: 'sandbox', world: 'benin-warri', weather: { state: 'mist', fog: 0.25, cloud: 0.3, dark: 0.1 }, look: { hdri: 'misty_dawn', hdriIntensity: 0.5, mood: 'dawn', ripple: 2.4, heroes: { canoe: 'canoe' } }, entity: 'carrack-1', dist: 95, phi: 1.3, theta: 1.0, title: 'A Portuguese merchant ship bound for the anchorage off Warri (W12)' }),
  Object.freeze({ id: 'trade-warri-landing', scene: 'sandbox', world: 'benin-warri', weather: { state: 'mist', fog: 0.25, cloud: 0.3, dark: 0.1 }, look: { hdri: 'misty_dawn', hdriIntensity: 0.5, mood: 'dawn', ripple: 2.4, heroes: { canoe: 'canoe' } }, entity: 'landing-warri-east', dist: 70, phi: 1.2, theta: 0.8, title: 'Warri: the canoe trade between the Urhobo landing and the coast (W14, W15)' }),
  Object.freeze({ id: 'trade-universe-port', scene: 'sandbox', world: 'first-universe', look: { hdri: 'by-hour' }, entity: 'port-aurelia', dist: 160, phi: 1.2, theta: 0.7, title: 'PG1 Universe today: a port' })
]);
export const stillById = (id) => STILLS.find((s) => s.id === id) || null;

// Smooth recorded camera paths (the reel's smooth_camera, scripts/blender/
// city_cycles.py): a camera that follows a moving subject is sampled frame by
// frame, so its steps are uneven: it judders and lurches as it locks on.
// Each frame's camera position, target and field of view become a Gaussian
// average over the frames round it (sigma in frames, 3 sigma each side);
// frames before `first` hold the first settled one (the follow eases in over
// them). Poses in, poses out (target, dist, theta, phi from the smoothed
// position and target), the rest of each pose kept.
export const CAM_SMOOTH = Object.freeze({ 'probe-arrives': 4 });
export const CAM_SMOOTH_FIRST = 9;
export function smoothCamera(poses, sigma, first = CAM_SMOOTH_FIRST) {
  const n = poses.length;
  if (!(sigma > 0) || n < 3) return poses.map((p) => ({ ...p }));
  const P = poses.map(cameraPosition); const T = poses.map((p) => p.target); const F = poses.map((p) => p.fov || 45);
  const lo = Math.min(Math.max(0, first), n - 1);
  const r = Math.ceil(3 * sigma);
  const w = []; let ws = 0; for (let k = -r; k <= r; k++) { const v = Math.exp(-0.5 * (k / sigma) ** 2); w.push(v); ws += v; }
  return poses.map((pose, i) => {
    const c = Math.max(i, lo);
    const pos = [0, 0, 0]; const tgt = [0, 0, 0]; let fov = 0;
    for (let k = -r; k <= r; k++) {
      const j = Math.min(n - 1, Math.max(lo, c + k)); const wk = w[k + r] / ws;
      for (let a = 0; a < 3; a++) { pos[a] += P[j][a] * wk; tgt[a] += T[j][a] * wk; }
      fov += F[j] * wk;
    }
    const d = [pos[0] - tgt[0], pos[1] - tgt[1], pos[2] - tgt[2]]; const dist = Math.hypot(...d) || pose.dist;
    const phi = Math.acos(Math.max(-1, Math.min(1, d[1] / dist))); const theta = Math.atan2(d[2], d[0]);
    const focus = pose.focus === null ? null : dist;
    return { ...pose, target: tgt, dist, theta, phi, fov, focus };
  });
}
// A path's judder: the largest frame-to-frame change of the camera's motion
// (the second difference of its position, metres), relative to its median
// step. A smooth path stays well under 1; a judder or a lurch spikes.
export function pathJerk(poses) {
  const P = poses.map(cameraPosition);
  const steps = []; for (let i = 1; i < P.length; i++) steps.push(Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]));
  let worst = 0; for (let i = 1; i < P.length - 1; i++) worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((a) => P[i + 1][a] - 2 * P[i][a] + P[i - 1][a])));
  const med = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)] || 0;
  return worst / Math.max(med, 1e-3);
}
