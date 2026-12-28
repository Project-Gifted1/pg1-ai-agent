// PG1 City: how the live view looks on each tier, in one place.
//
// The Showcase stills (scripts/showcase-render.mjs) look premium; the live
// City on a budget phone (a Galaxy A07: 4 GB, a Mali-class GPU) looked
// blurry, grey-hazed and flat at night. On the A07, halving the resolution
// did not raise the frame rate: it is held back by effects, draw calls and
// geometry, not pixels. So the rules here are:
//   - sharpness first: on a phone the render scale never goes below
//     PHONE_MIN_SCALE (0.8); when frames run slow, effects are dropped
//     first (EFFECT_LADDER) and resolution last; a contrast-adaptive
//     sharpen runs after any upscale;
//   - Auto picks the tier that holds 30 fps at scale 1.0, and on a phone
//     never Cinematic (autoAllowed); the menu says Cinematic "may look
//     softer on this phone";
//   - the fog follows the real weather but the first FOG_CLEAR_M metres
//     stay clear: fog only builds in the distance (the Showcase fogScale
//     idea, liveFog);
//   - cheap Showcase features (LOOK_TABLE): the night colour grade, a
//     moonlit fill and stronger window glow, a small night HDRI, a
//     mirror-free wet street, facade normal detail on near buildings, each
//     with a switch per tier and its measured cost on the A07 profile
//     (docs/perf/city-a07-after.json, scripts/city-measure.mjs).
// None of this changes WHAT the City shows: the same real events, the same
// counts, payments hidden. Only how it looks.

export const PHONE_MIN_SCALE = 0.8;
export const FOG_CLEAR_M = 400;
// Fog never thicker than this (exp2 density per metre): the far city fades,
// it never disappears into a grey wall.
export const FOG_MAX_DENSITY = 0.001;
// The live fog's share of the real weather's fog (the Showcase used 0.45).
export const LIVE_FOG_SCALE = 0.6;

// The features, by tier (the city's tier ids: legacy = Low, phone = Medium,
// balanced = High, cinematic). Phone values apply on a coarse pointer
// (a phone or tablet); computer values otherwise.
//   grade      the Showcase colour grade (tone, night teal and orange) as a
//              final pass
//   sharpen    contrast-adaptive sharpening while upscaling to the screen
//   moon       a moonlit fill light at night (no shadows)
//   glow       stronger window glow at night (a uniform; free)
//   hdri       the night HDRI as the environment map, small, loaded lazily
//   wet        wet streets in rain: a rough, normal-mapped ground layer and
//              light streaks under lamps and headlights (no mirror)
//   facade     facade normal detail on near buildings only
// costMs: the measured cost of each on the A07 profile (Cinematic, night,
// rain, switched off on its own; SwiftShader milliseconds compare costs,
// they are not A07 frame times). Filled from docs/perf/city-a07-after.json.
export const LOOK_TABLE = Object.freeze({
  grade: Object.freeze({ phone: { legacy: false, phone: true, balanced: true, cinematic: true }, computer: { legacy: false, phone: true, balanced: true, cinematic: true } }),
  sharpen: Object.freeze({ phone: { legacy: false, phone: true, balanced: true, cinematic: true }, computer: { legacy: false, phone: true, balanced: true, cinematic: true } }),
  moon: Object.freeze({ phone: { legacy: true, phone: true, balanced: true, cinematic: true }, computer: { legacy: true, phone: true, balanced: true, cinematic: true } }),
  glow: Object.freeze({ phone: { legacy: true, phone: true, balanced: true, cinematic: true }, computer: { legacy: true, phone: true, balanced: true, cinematic: true } }),
  hdri: Object.freeze({ phone: { legacy: false, phone: true, balanced: true, cinematic: true }, computer: { legacy: false, phone: true, balanced: true, cinematic: true } }),
  wet: Object.freeze({ phone: { legacy: false, phone: true, balanced: true, cinematic: true }, computer: { legacy: false, phone: true, balanced: true, cinematic: true } }),
  facade: Object.freeze({ phone: { legacy: false, phone: false, balanced: true, cinematic: true }, computer: { legacy: false, phone: true, balanced: true, cinematic: true } })
});
export const LOOK_FEATURES = Object.freeze(Object.keys(LOOK_TABLE));

export function lookFor(tier, { coarse = false } = {}) {
  const side = coarse ? 'phone' : 'computer';
  const out = {};
  for (const f of LOOK_FEATURES) out[f] = !!(LOOK_TABLE[f][side][tier]);
  return Object.freeze(out);
}

// ?fx=-name,+name (only with ?debug=1): switch one feature or effect off or
// on, to measure what it costs (scripts/city-measure.mjs --fx). Names: the
// LOOK_FEATURES and gtao, shadows, bloom, water, fog, crowds, drones.
export const FX_NAMES = Object.freeze([...LOOK_FEATURES, 'gtao', 'shadows', 'bloom', 'water', 'fog', 'crowds', 'drones']);
export function parseFx(search) {
  let p = null;
  try { p = new URLSearchParams(search || ''); } catch (e) { return {}; }
  if (p.get('debug') !== '1') return {};
  const out = {};
  // Read raw: URLSearchParams would turn a '+' into a space.
  const raw = /[?&]fx=([^&]*)/.exec(String(search || ''));
  let list = '';
  try { list = raw ? decodeURIComponent(raw[1]) : ''; } catch (e) { list = ''; }
  for (const part of list.split(',')) {
    const m = /^([+-])([a-z]+)$/.exec(part.trim());
    if (m && FX_NAMES.includes(m[2])) out[m[2]] = m[1] === '+';
  }
  return out;
}
// The settings with ?fx= applied (a copy).
export function applyFx(settings, look, fx) {
  if (!fx || !Object.keys(fx).length) return { settings, look };
  const s = { ...settings, post: settings.post ? { ...settings.post } : null };
  const l = { ...look };
  for (const [k, on] of Object.entries(fx)) {
    if (k in l) l[k] = on;
    else if (k === 'gtao' && s.post) s.post.gtao = on;
    else if (k === 'bloom' && s.post) s.post.bloom = on;
    else if (k === 'shadows') s.shadows = on ? (s.shadows || 1024) : 0;
    else if (k === 'water') s.water = on;
    else if (k === 'fog') s.noFog = !on;
    else if (k === 'crowds') s.crowdCap = on ? s.crowdCap : 0;
    else if (k === 'drones') s.leanDrones = !on; // off: the lean drone (body, arms, light), to measure the full drone's cost
  }
  return { settings: s, look: l };
}

// --- fog: clear foreground, haze only in the distance ----------------------------------

// The fog factor (0 clear .. 1 all fog) at distance d (metres) for an exp2
// density, with the first `start` metres clear: the same formula as the
// city's shader (kingdom-scene.js patchHeightFog, PG1_FOG_START).
export function fogFactorAt(d, density, start = FOG_CLEAR_M) {
  const x = Math.max(0, d - start) * density;
  return 1 - Math.exp(-x * x);
}

// The live fog density: the real weather's fog (and the storm's greyness),
// scaled and capped. fogBase: the tier's clear-air haze.
export function liveFog({ fogBase = 0.00055, storm = 0, fog = 0, scale = LIVE_FOG_SCALE } = {}) {
  const raw = fogBase + storm * 0.0005 + fog * 0.0024;
  return Math.min(FOG_MAX_DENSITY, raw * scale);
}

// --- sharpness and frame time -----------------------------------------------------------

// The render scale's lowest value: 0.8 on a phone (sharpness first), 0.5 on
// a computer as before.
export function minRenderScale({ coarse = false } = {}) {
  return coarse ? PHONE_MIN_SCALE : 0.5;
}

// Auto (the probe and the governor) may only choose a tier that holds 30 fps
// at scale 1.0. Phone Cinematic cannot on a budget phone (27 fps at scale
// 0.52 on a Galaxy A07), so on a phone Auto never picks it: it stays a
// choice by hand, marked in the menu.
export function autoAllowed(tier, { coarse = false } = {}) {
  return ['legacy', 'phone', 'balanced', 'cinematic'].includes(tier);
}
export const CINEMATIC_PHONE_NOTE = 'may look softer on this phone';
// The menu's own words for it on a phone: short enough to show whole in the
// quality menu at 360 px ("Cinematic (manual)", never cut off); the note
// above is the option's title.
export const CINEMATIC_PHONE_LABEL = 'Cinematic (manual)';

// When frames run slow, what is given up, in order: effects first, then
// detail, resolution last (and never below minRenderScale on a phone).
export const EFFECT_LADDER = Object.freeze(['gtao', 'shadows', 'crowds', 'drones', 'far', 'hdri', 'scale']);

// Steps down EFFECT_LADDER while frames run over budget for a window of
// frames, and back up while they run well under it. Each step is one call
// to onStep(rung, on): on false = given up, true = restored. 'scale' is
// the last rung: the render scale takes over from there (createRenderScale,
// with min = minRenderScale).
export function createEffectLadder({ budgetMs = 1000 / 30, window = 30, rungs = EFFECT_LADDER, available = () => true, onStep = () => {} } = {}) {
  let level = 0; let n = 0; let sum = 0;
  // A step restored and then given up again is not tried again so soon: each
  // time it takes four times as many good windows, so nothing keeps blinking.
  let need = 1; let good = 0; let restored = false;
  const usable = () => rungs.filter((r) => r === 'scale' || available(r));
  return {
    get level() { return level; },
    get rung() { return usable()[level] || null; },
    get atScale() { return usable()[level] === 'scale'; },
    sample(ms) {
      if (!(ms > 0)) return level;
      // A frame over a second still counts, as one second: a very slow
      // device must step down too (dropping such frames left it stuck), and
      // a single stall cannot outweigh the window.
      n++; sum += Math.min(ms, 1000);
      if (n < window) return level;
      const avg = sum / n; n = 0; sum = 0;
      const list = usable();
      if (avg > budgetMs && list[level] !== 'scale') { onStep(list[level], false); level++; good = 0; if (restored) { need = Math.min(64, need * 4); restored = false; } }
      else if (avg < budgetMs * 0.6 && level > 0 && list[level] !== 'scale') { if (++good >= need) { good = 0; restored = true; level--; onStep(list[level], true); } }
      else good = 0;
      return level;
    },
    // The render scale is back at 1: effects may come back.
    release() { if (usable()[level] === 'scale' && level > 0) { level--; onStep(usable()[level], true); } }
  };
}

// --- the final pass: grade and sharpen ---------------------------------------------------

// The Showcase grades (sandbox/showcase-look.js GRADES), without the grain
// on a phone (grain costs a hash per pixel and reads as noise when upscaled).
export const LIVE_GRADES = Object.freeze({
  // Night: contrast in the lights, blue lifted into the darks (the grade
  // never crushes them to black: finishShader's floor), a soft vignette.
  night: Object.freeze({ shadows: [0.008, 0.014, 0.03], highlights: [1.06, 0.99, 0.9], contrast: 1.1, saturation: 1.1, vignette: 0.3 }),
  rain: Object.freeze({ shadows: [0.008, 0.015, 0.032], highlights: [1.07, 0.98, 0.89], contrast: 1.1, saturation: 1.06, vignette: 0.32 }),
  dusk: Object.freeze({ shadows: [0.02, 0.02, 0.045], highlights: [1.1, 1.0, 0.86], contrast: 1.08, saturation: 1.08, vignette: 0.3 }),
  day: Object.freeze({ shadows: [0.0, 0.012, 0.03], highlights: [1.05, 1.01, 0.94], contrast: 1.08, saturation: 1.1, vignette: 0.24 })
});
// night (kingdom-data.js skyState): the night grades only below about -6
// deg (night > 0.5); in civil twilight and the golden hour, the dusk grade;
// rain by day keeps a day grade (rain greys the sky, it does not make night).
export function liveMood({ light = 1, dusk = 0, rain = 0, night = null } = {}) {
  const isNight = night === null ? light < 0.35 : night > 0.5;
  if (isNight) return rain > 0.3 ? 'rain' : 'night';
  if (dusk > 0.5) return 'dusk';
  return 'day';
}

// One full-screen pass after tone mapping: the grade (split toning,
// contrast, saturation, vignette) and contrast-adaptive sharpening (CAS,
// after AMD FidelityFX: a cross of 5 taps, its strength set per pixel by the
// local contrast so edges sharpen and flat areas and noise do not). It reads
// the lower-resolution frame and writes the full-resolution canvas, so the
// sharpening happens after the upscale.
//
// film (a computer only, never a phone): a light film grain and slight
// colour fringing towards the edges, as the reel's lens (city_cycles.py
// Lensdist dispersion 0.012). No depth of field: it makes the city read as
// a toy model.
export const FILM = Object.freeze({ grain: 0.022, fringe: 0.0006 });
export function finishShader({ film = false } = {}) {
  const g = LIVE_GRADES.night;
  return {
    name: 'PG1CityFinish',
    defines: film ? { PG1_FILM: 1 } : {},
    uniforms: {
      uTime: { value: 0 }, uGrain: { value: FILM.grain }, uFringe: { value: FILM.fringe },
      tDiffuse: { value: null }, uTexel: { value: [1 / 720, 1 / 1600] }, uSharp: { value: 0.0 }, uGrade: { value: 1.0 },
      uLift: { value: g.shadows.slice() }, uGain: { value: g.highlights.slice() }, uContrast: { value: g.contrast }, uSaturation: { value: g.saturation }, uVignette: { value: g.vignette }, uAspect: { value: 0.45 }
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float uGrain; uniform float uFringe; uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSharp; uniform float uGrade; uniform vec3 uLift; uniform vec3 uGain; uniform float uContrast; uniform float uSaturation; uniform float uVignette; uniform float uAspect; varying vec2 vUv;
      void main(){
        vec3 e = texture2D(tDiffuse, vUv).rgb;
        #ifdef PG1_FILM
        // Slight colour fringing, growing towards the edges (red out, blue in).
        vec2 fd = (vUv - 0.5) * dot(vUv - 0.5, vUv - 0.5) * 4.0 * uFringe / 0.25;
        e = vec3(texture2D(tDiffuse, vUv + fd).r, e.g, texture2D(tDiffuse, vUv - fd).b);
        #endif
        vec3 x = e;
        if (uSharp > 0.0) {
          vec3 b = texture2D(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb;
          vec3 d = texture2D(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;
          vec3 f = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
          vec3 h = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
          vec3 mn = min(min(min(d, e), min(f, b)), h);
          vec3 mx = max(max(max(d, e), max(f, b)), h);
          vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
          vec3 w = amp * (-1.0 / mix(8.0, 5.0, uSharp));
          x = clamp((b * w + d * w + f * w + h * w + e) / (1.0 + 4.0 * w), 0.0, 1.0);
        }
        if (uGrade > 0.0) {
          vec3 c = x;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c += uLift * (1.0 - smoothstep(0.0, 0.55, l));
          c *= mix(vec3(1.0), uGain, smoothstep(0.35, 1.0, l));
          // Contrast, but dark detail is only darkened a little, never cut to black.
          c = max((c - 0.5) * uContrast + 0.5, c * 0.82);
          float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l2), c, uSaturation);
          vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0);
          c *= 1.0 - uVignette * smoothstep(0.25, 0.85, length(q) * 1.35);
          x = mix(x, clamp(c, 0.0, 1.0), uGrade);
        }
        #ifdef PG1_FILM
        // Light film grain, stronger in the shadows, a new pattern each frame.
        float gr = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 517.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        x = clamp(x + gr * uGrain * (1.0 - 0.6 * dot(x, vec3(0.2126, 0.7152, 0.0722))), 0.0, 1.0);
        #endif
        gl_FragColor = vec4(x, 1.0);
      }`
  };
}

// --- the Cycles reel's look, live (the reel: scripts/blender/city_cycles.py
// and pg1_buildings.py on cycles-reel/nov24-render) ---------------------------------------
//
// The same building looks the same in the reel and here: the reel builds
// each skyline building from its record (kind, place, size, the facade seed
// aSeed and style) with Python's random.Random seeded from those, so the
// live City runs the same generator (MT19937, seeded as CPython seeds an
// int) for the same choices: which glass towers get a setback, which towers
// carry a crown LED band and in which colour.

// CPython's random.Random(n) for an int n: MT19937 seeded by init_by_array
// with the 32-bit words of |n|; random() takes 53 bits from two outputs.
export function pyRandom(n) {
  const mt = new Uint32Array(624); let mti = 625;
  const init = (s) => { mt[0] = s >>> 0; for (mti = 1; mti < 624; mti++) { const p = mt[mti - 1] ^ (mt[mti - 1] >>> 30); mt[mti] = (Math.imul(p, 1812433253) + mti) >>> 0; } };
  let v = Math.abs(Math.trunc(Number(n) || 0)); const key = [];
  do { key.push(v % 4294967296 >>> 0); v = Math.floor(v / 4294967296); } while (v > 0);
  init(19650218);
  let i = 1; let j = 0;
  for (let k = Math.max(624, key.length); k > 0; k--) {
    const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
    mt[i] = ((mt[i] ^ Math.imul(p, 1664525)) + key[j] + j) >>> 0; i++; j++;
    if (i >= 624) { mt[0] = mt[623]; i = 1; }
    if (j >= key.length) j = 0;
  }
  for (let k = 623; k > 0; k--) {
    const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
    mt[i] = ((mt[i] ^ Math.imul(p, 1566083941)) - i) >>> 0; i++;
    if (i >= 624) { mt[0] = mt[623]; i = 1; }
  }
  mt[0] = 0x80000000;
  const next = () => {
    if (mti >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
        mt[k] = mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      mti = 0;
    }
    let y = mt[mti++];
    y ^= y >>> 11; y = (y ^ ((y << 7) & 0x9d2c5680)) >>> 0; y = (y ^ ((y << 15) & 0xefc60000)) >>> 0; y ^= y >>> 18;
    return y >>> 0;
  };
  return { random() { const a = next() >>> 5; const b = next() >>> 6; return (a * 67108864 + b) / 9007199254740992; }, next };
}

// A building record as the reel's export wrote it (scripts/city-export.mjs):
// place to 2 decimals, the seed (aSeed, 0..996) and style as drawn.
const fix2 = (v) => Number(Number(v).toFixed(2));
export const REEL_STYLES = Object.freeze({ glass: 0, stone: 1, brick: 2, metal: 3, georgian: 4, podium: 5 });
// pg1_buildings.build: a box glass or metal tower over 80 m takes one
// slender setback on 30% (its top 16%, inset 7% each side). Every other
// building rises straight: no stacked tiers.
export const SETBACK = Object.freeze({ minH: 80, share: 0.3, topFrac: 0.16, inset: 0.07 });
export function reelSetback({ kind = 'box', x, z, h, seed, style }) {
  if (kind !== 'box' || !(h > SETBACK.minH) || !(style === REEL_STYLES.glass || style === REEL_STYLES.metal)) return false;
  const rnd = pyRandom(Math.trunc(seed * 1000) + Math.trunc(fix2(x) * 7) + Math.trunc(fix2(z) * 13));
  return rnd.random() < SETBACK.share;
}
// pg1_buildings._crown: one LED band 1.6 m under the top on 22% of towers
// over 70 m (never a twisted one; glass and metal box towers keep plain
// tops). The palette is the reel's; the colour comes from the seed.
export const CROWN_PALETTE = Object.freeze([[0.85, 0.92, 1.0], [1.0, 0.55, 0.16], [0.1, 0.85, 0.8], [0.95, 0.25, 0.65], [1.0, 0.82, 0.55], [0.25, 0.5, 1.0], [0.85, 0.92, 1.0]]);
export const CROWN = Object.freeze({ minH: 70, share: 0.22, below: 1.6, height: 0.45 });
// 0 for none, else 1 + the palette index.
export function reelCrown({ kind = 'box', x, z, h, seed, style }) {
  const cr = pyRandom(Math.trunc(seed * 7919) + Math.trunc(fix2(x) * 3) + Math.trunc(fix2(z) * 5) + 17);
  if (!(h >= CROWN.minH) || cr.random() > CROWN.share || kind === 'twist') return 0;
  if (kind === 'box' && h > 55 && (style === REEL_STYLES.glass || style === REEL_STYLES.metal)) return 0;
  return 1 + Math.min(CROWN_PALETTE.length - 1, Math.floor(hash3(seed, 613, 11) * CROWN_PALETTE.length));
}

// The facade shader's hash (exactly the same integer hash in GLSL, so the
// tests can count lit windows here): lowbias32 of three whole numbers.
export function pgHash(x) {
  x >>>= 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16; return x >>> 0;
}
export function hash3(a, b, c) { return pgHash((a >>> 0) ^ pgHash((b >>> 0) ^ pgHash(c >>> 0))) / 4294967296; }
export const HASH_GLSL = `uint pgH(uint x){ x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float h3(float a, float b, float c){ return float(pgH(uint(max(a, 0.0)) ^ pgH(uint(max(b, 0.0)) ^ pgH(uint(max(c, 0.0)))))) / 4294967296.0; }`;

// Night occupancy (city_cycles.py facade_material): each building 10 to 38%
// of its windows lit; about 15% of buildings nearly dark; about 22% of
// floors dark and about 14% of floors working late (2.4x); offices light in
// runs along a floor (WINDOW_STYLE.run panes), homes window by window.
export const OCCUPANCY = Object.freeze({ min: 0.1, span: 0.28, darkBuildings: 0.15, darkFloors: 0.22, litFloors: 0.14, dim: 0.15, busy: 2.4, shopBonus: 0.45 });
// Per style (glass, stone, brick, metal, georgian, podium): the window cell
// width (m), the window's share of the cell across and up, the run of an
// office's lit panes, and the wall colour (linear). Storeys are 3.6 m.
export const STOREY = 3.6;
export const WINDOW_STYLE = Object.freeze({
  cell: [1.5, 2.8, 2.4, 2.0, 2.2, 5.0],
  u: [[0.04, 0.96], [0.22, 0.78], [0.2, 0.8], [0.08, 0.92], [0.25, 0.75], [0.05, 0.95]],
  v: [[0.12, 0.9], [0.28, 0.8], [0.25, 0.78], [0.15, 0.88], [0.22, 0.82], [0.1, 0.85]],
  run: [6, 1, 1, 4, 1, 3],
  wall: [[0.035, 0.045, 0.06], [0.36, 0.33, 0.28], [0.26, 0.11, 0.07], [0.14, 0.15, 0.17], [0.24, 0.1, 0.06], [0.1, 0.1, 0.11]]
});
// The building's own night occupancy (0..1) and whether floor `fl` is
// dark (0.15x), normal or busy (2.4x): the shader's same arithmetic.
export function buildingOccupancy(seed) {
  const occ = OCCUPANCY.min + OCCUPANCY.span * hash3(seed, 1, 101);
  return hash3(seed, 2, 102) < OCCUPANCY.darkBuildings ? occ * OCCUPANCY.dim : occ;
}
export function floorFactor(seed, fl) {
  const f = hash3(fl, seed, 103);
  return f < OCCUPANCY.darkFloors ? OCCUPANCY.dim : f > 1 - OCCUPANCY.litFloors ? OCCUPANCY.busy : 1;
}
// Is the window in column `col` (whole cells along the wall, from 0) on
// floor `fl` lit at night? (Not the ground-floor shops.)
export function windowLitAtNight(seed, style, col, fl) {
  const run = Math.floor(col / WINDOW_STYLE.run[style]);
  return hash3(run, fl, seed) < buildingOccupancy(seed) * floorFactor(seed, fl);
}
// The share of a building's windows lit at night (cols x floors).
export function litShare(seed, style, cols, floors) {
  let lit = 0; let n = 0;
  for (let fl = 0; fl < floors; fl++) for (let c = 0; c < cols; c++) { n++; if (windowLitAtNight(seed, style, c + 32768, fl)) lit++; }
  return n ? lit / n : 0;
}

// The grade (city_cycles.py world and mist): the night sky from the horizon
// to the zenith, and distance haze in the same blue (linear RGB).
export const NIGHT_SKY = Object.freeze({ horizon: [0.035, 0.045, 0.085], zenith: [0.004, 0.01, 0.04] });
