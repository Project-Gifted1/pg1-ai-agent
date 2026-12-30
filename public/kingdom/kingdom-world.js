// PG1 City: the world, a near-future city at dusk built entirely in code
// (no downloaded models or textures; an original skyline, never a copy of
// a real building).
//
//   the PG1 Tower   a tall six-sided glass spire with a gold accent line, a
//                   lit crown, PG1's shield near the top, the Command Centre
//                   deck, the emblem ring and the beacon at the tip (PG1's
//                   real production state: setState)
//   the skyline     procedural architecture: glass curtain-wall towers with
//                   mullions and spandrels, stone and brick mid-rises,
//                   low-rise blocks along the river; podiums at street
//                   level, setbacks, tapered and twisted towers, angled
//                   crowns, rooftop plant, antennas, helipads and red
//                   aircraft lights. All instanced, one facade shader: lit
//                   windows with depth (a parallax interior), warm and cool,
//                   a few switching over time, anti-aliased (the pattern
//                   fades to its average where a pane gets smaller than a
//                   pixel, so it never shimmers)
//   the river       water with reflections (a mirror on Cinematic, the water
//                   shader on Balanced), light streaks from the banks, stone
//                   embankments with railings and lamps; a solid arched
//                   bridge (toll gantry and light barrier) and a second
//                   smaller bridge downstream; the harbour pier with moored
//                   boats
//   the streets     lane markings, street and traffic lights, car light
//                   trails, pedestrians as light dots, trees, parks, the
//                   plaza at the tower's foot
//   the sky         a dusk gradient from a warm horizon to deep blue, clouds
//                   catching the sunset; blue-hour height fog (kingdom-scene)
//   the shield      invisible until a gadget fires
//
// Coordinates: metres; north is -z, east is +x; the tower at the origin.
// Every mesh is named (the browser tests check there is no unnamed block and
// no island, wall or moat); `obstacles` holds every building's box, so the
// camera never goes inside one.

export const RIVER = Object.freeze({ z: 120, half: 45 });
export const PLAZA_R = 52;
export const CITY_R = 420;
// Half the ground's (and the river's) length: past the camera's far plane (12 km).
export const GROUND_HALF = 15000;
export const SPIRE_H = 210;
export const PODIUM_H = 8;
export const DECK_Y = PODIUM_H + 150;
export const TOWER_TOP = PODIUM_H + SPIRE_H + 22;
export const GATE_BEARINGS = Object.freeze({ north: 0, east: Math.PI / 2, south: Math.PI, west: Math.PI * 1.5 });
export const STYLES = Object.freeze({ glass: 0, stone: 1, brick: 2, metal: 3, georgian: 4, podium: 5 });
// The hero shot looks at the tower from this bearing (radians from +x towards
// +z), along the river. No building stands in that sightline.
export const HERO_BEARING = 0.16;
export function inHeroCorridor(x, z, margin = 0) {
  const dx = Math.cos(HERO_BEARING); const dz = Math.sin(HERO_BEARING);
  const along = x * dx + z * dz; const across = Math.abs(-x * dz + z * dx);
  return along > 30 && along < 1100 && across < 34 + along * 0.03 + margin;
}

export const at = (bearing, r, y = 0) => ({ x: Math.sin(bearing) * r, y, z: -Math.cos(bearing) * r });
export const inRiver = (z) => Math.abs(z - RIVER.z) < RIVER.half;

const GOLD = 0xf3c623;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

// The buildings' boxes, for the camera: hit(x, y, z, margin) -> the box or
// null. A grid of 100 m cells keeps it cheap.
// Overcast or rain over a colour of the sky: towards its own grey (lower
// contrast), dimmed a little by day and more at night: a grey day stays day.
export function greyed(c, storm, light) {
  const g = (c.r + c.g + c.b) / 3;
  c.r += (g - c.r) * storm * 0.7; c.g += (g - c.g) * storm * 0.7; c.b += (g - c.b) * storm * 0.7;
  return c.multiplyScalar(1 - storm * (0.45 - 0.25 * light));
}

export function makeObstacleIndex(boxes, cell = 100) {
  const grid = new Map();
  const key = (i, j) => `${i},${j}`;
  for (const b of boxes) {
    const i0 = Math.floor((b.x - b.hw) / cell); const i1 = Math.floor((b.x + b.hw) / cell);
    const j0 = Math.floor((b.z - b.hd) / cell); const j1 = Math.floor((b.z + b.hd) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); }
  }
  return {
    boxes,
    hit(x, y, z, margin = 0) {
      const i = Math.floor(x / cell); const j = Math.floor(z / cell);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        for (const b of grid.get(key(i + di, j + dj)) || []) {
          if (Math.abs(x - b.x) <= b.hw + margin && Math.abs(z - b.z) <= b.hd + margin && y <= b.top + margin && y >= -5) return b;
        }
      }
      return null;
    },
    // The highest roof under (x, z), padded by margin; 0 when nothing is
    // there. PG1's own tower (pg1: true) is left out: its drones dock on it.
    topAt(x, z, margin = 0) {
      const i = Math.floor(x / cell); const j = Math.floor(z / cell); let top = 0;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const b of grid.get(key(i + di, j + dj)) || []) {
        if (!b.pg1 && Math.abs(x - b.x) <= b.hw + margin && Math.abs(z - b.z) <= b.hd + margin && b.top > top) top = b.top;
      }
      return top;
    }
  };
}

// The facade shader, added to a standard (PBR) material so glass keeps its
// reflections: the Cycles reel's facade (scripts/blender/city_cycles.py
// facade_material) on the live City. Per building (instance attributes):
// aSeed (0..996) picks lit floors and windows and the building's own shade;
// aStyle the facade (0 glass, 1 stone, 2 brick, 3 metal, 4 Georgian, 5
// podium); aCrown its crown LED band (0 none). The window grid is the
// reel's (WINDOW_STYLE, 3.6 m storeys), measured along each wall from its
// world position, so windows line up with the reel's.
//   - night occupancy as the reel (kingdom-look.js OCCUPANCY): 10-38% of a
//     building's windows lit, whole floors dark, the odd floor working late,
//     some buildings nearly dark; offices light in runs, homes one by one;
//   - window frames: a mullion on wider windows, a transom near the top, a
//     thin dark frame; a light stone sill under each window on stone, brick
//     and Georgian fronts; the glass set back from the wall (a tilt of the
//     normal at the reveals, no geometry);
//   - rooms behind the lit windows (roomsFor): 'full' (a computer, and a phone
//     on Cinematic) traces a real room per pixel; 'panes' (a phone on High)
//     draws a ceiling light, furniture and blinds on the glass; 'flat' (Medium
//     and Low) one soft colour;
//   - each building its own shade of its material (+-35%), floor bands every
//     six storeys on masonry, a cornice, roof membrane with skylights;
//   - warm street light on the lower walls, fading up the first ~15 m.
// Anti-aliasing: with fwidth, where a cell or a line gets near a pixel it
// blends to its average, so it never turns to noise.
export const roomsFor = ({ tier, coarse } = {}) => (tier === 'legacy' ? 'flat' : !coarse || tier === 'cinematic' ? 'full' : tier === 'balanced' ? 'panes' : 'flat');
function facadeMaterial(THREE, { reflective, envMap = null, detail = null, rooms = 'flat' }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: reflective ? 0.12 : 0.5, metalness: reflective ? 0.7 : 0.15 });
  // Without the scene's sky light (the phone tiers), a small baked sky still
  // gives the glass something to reflect.
  if (envMap) { m.envMap = envMap; m.envMapIntensity = 0.9; }
  const uniforms = { tDetail: { value: detail }, uNight: { value: 0.6 }, uDark: { value: 0 }, uTime: { value: 0 }, uOffice: { value: 0.4 }, uHome: { value: 0.4 }, uShops: { value: 1 }, uSkyTop: { value: new THREE.Color(0x4a6a9a) }, uSkyHor: { value: new THREE.Color(0xc8ccd2) }, uGround: { value: new THREE.Color(0x2a2c30) }, uReflBoost: { value: envMap ? 2.1 : 1 } };
  m.userData.windows = uniforms;
  const W = WINDOW_STYLE; const arr = (a) => `float[6](${a.map((v) => Number(v).toFixed(4)).join(', ')})`;
  const pal = CROWN_PALETTE.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`).join(', ');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = 'attribute float aSeed;\nattribute float aStyle;\nattribute float aCrown;\nvarying float vSeed;\nvarying float vStyle;\nvarying float vCrown;\nvarying vec2 vCtr;\nvarying float vBase;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      vec3 n0 = objectNormal;
      mat4 pgM = modelMatrix;
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
        n0 = mat3(instanceMatrix) * n0;
        pgM = modelMatrix * instanceMatrix;
      #endif
      wp4 = modelMatrix * wp4;
      // The geometry runs from 0 to 1 up its height: the base and the top in world metres.
      vCtr = pgM[3].xz; vBase = pgM[3].y; vTop = pgM[3].y + pgM[1].y;
      vWPos = wp4.xyz; vSeed = aSeed; vStyle = aStyle; vCrown = aCrown;
      vWNorm = normalize(mat3(modelMatrix) * n0);`);
    sh.fragmentShader = (detail ? '#define PG1_DETAIL\nuniform sampler2D tDetail;\n' : '') + (rooms === 'full' ? '#define PG1_ROOMS\n' : rooms === 'panes' ? '#define PG1_PANES\n' : '')
      + 'uniform float uNight;\nuniform float uDark;\nuniform float uTime;\nuniform float uOffice;\nuniform float uHome;\nuniform float uShops;\nuniform vec3 uSkyTop;\nuniform vec3 uSkyHor;\nuniform vec3 uGround;\nuniform float uReflBoost;\nvarying float vSeed;\nvarying float vStyle;\nvarying float vCrown;\nvarying vec2 vCtr;\nvarying float vBase;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n'
      + HASH_GLSL + '\n'
      + 'float box(vec2 f, vec2 lo, vec2 hi, vec2 aa){ vec2 a = smoothstep(lo - aa, lo + aa, f) * (1.0 - smoothstep(hi - aa, hi + aa, f)); return a.x * a.y; }\n'
      + 'float pgLine(float d, float w, float aw){ return 1.0 - smoothstep(w - aw, w + aw, d); }\n'
      + `const float PG_CELL[6] = ${arr(W.cell)}; const float PG_ULO[6] = ${arr(W.u.map((x) => x[0]))}; const float PG_UHI[6] = ${arr(W.u.map((x) => x[1]))}; const float PG_VLO[6] = ${arr(W.v.map((x) => x[0]))}; const float PG_VHI[6] = ${arr(W.v.map((x) => x[1]))}; const float PG_RUN[6] = ${arr(W.run)};\n`
      + `const vec3 PG_WALL[6] = vec3[6](${W.wall.map((c) => `vec3(${c.join(', ')})`).join(', ')});\nconst vec3 PG_CROWN[7] = vec3[7](${pal});\n`
      // The reel's window light colours: warm to cool, by window.
      + 'vec3 pgLamp(float k){ vec3 c = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.62, 0.3), smoothstep(0.0, 0.3, k)); c = mix(c, vec3(1.0, 0.84, 0.6), smoothstep(0.3, 0.5, k)); c = mix(c, vec3(0.92, 0.95, 1.0), smoothstep(0.5, 0.66, k)); c = mix(c, vec3(0.6, 0.78, 1.0), smoothstep(0.66, 0.86, k)); c = mix(c, vec3(0.3, 0.5, 1.0), smoothstep(0.86, 0.96, k)); return mix(c, vec3(0.45, 0.68, 1.0), smoothstep(0.96, 1.0, k)); }\n'
      + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
      // Seeds and styles are whole numbers: rounded, so interpolation error can never reach the hash (no speckle).
      float style = floor(vStyle + 0.5);
      int si = int(clamp(style, 0.0, 5.0));
      float sd = mod(floor(vSeed + 0.5), 997.0);
      bool glass = si == 0 || si == 3;
      bool georgian = si == 4;
      bool podium = si == 5;
      bool masonry = si == 1 || si == 2 || si == 4;
      bool wall = abs(vWNorm.y) < 0.5;
      bool roof = vWNorm.y > 0.5;
      // Along the wall: the horizontal direction across its normal (any wall angle), as the reel measures it.
      // On a round or tapered tower the normal turns across the wall: each facet
      // is measured from the tower's own axis, or its windows shrink to static.
      vec3 gN = cross(dFdx(vWPos), dFdy(vWPos)); if (dot(gN, vWNorm) < 0.0) gN = -gN;
      bool curved = wall && dot(fwidth(vWNorm), vec3(1.0)) > 1e-4;
      vec2 aN = curved ? normalize(gN.xz + vec2(1e-6, 0.0)) : vWNorm.xz; vec2 aP = curved ? vWPos.xz - vCtr : vWPos.xz;
      float along = aP.y * aN.x - aP.x * aN.y;
      float cw = PG_CELL[si];
      vec2 lo = vec2(PG_ULO[si], PG_VLO[si]); vec2 hi = vec2(PG_UHI[si], PG_VHI[si]);
      vec2 cell = vec2(along / cw, vWPos.y / ${STOREY.toFixed(1)});
      vec2 f = fract(cell); vec2 id = floor(cell); if (curved) id.x += 37.0 * floor(atan(aN.y, aN.x) * 7.6394373 + 0.5);
      vec2 aa = fwidth(cell) * 0.75;
      float tiny = smoothstep(0.25, 0.6, max(aa.x, aa.y));
      // Metres per pixel: thin lines (frames, sills, bands) fade where they get under a pixel.
      float mpp = max(fwidth(along), fwidth(vWPos.y)) * 0.5;
      float fine = (1.0 - smoothstep(0.04, 0.1, mpp)) * (wall ? 1.0 : 0.0);
      float pane = wall ? mix(box(f, lo, hi, aa), (hi.x - lo.x) * (hi.y - lo.y), tiny) : 0.0;
      // The ground floor: shop fronts (wide glass, lit late) on buildings standing on the street or a podium.
      float rel = vWPos.y - vBase;
      float shop = (wall && vBase < 10.0 && rel < 4.4 && rel > -0.5) ? 1.0 : 0.0;
      float shopwin = wall ? box(vec2(fract(along / 6.0), rel), vec2(0.06, 0.35), vec2(0.94, 3.5), vec2(fwidth(along / 6.0), fwidth(rel)) * 0.75) : 0.0;
      float win = mix(pane, shopwin, shop);
      // Window frames: a mullion down the middle of wider windows, a transom near
      // the top (not on curtain walls), a thin dark frame; the frame never glows.
      float ww = (hi.x - lo.x) * cw;
      float mull = pgLine(abs(f.x - (lo.x + hi.x) * 0.5) * cw, 0.045, mpp) * step(1.3, ww);
      float tran = pgLine(abs(f.y - (lo.y + (hi.y - lo.y) * 0.74)) * ${STOREY.toFixed(1)}, 0.04, mpp) * (si != 0 ? 1.0 : 0.0);
      float dEdge = min(min((f.x - lo.x) * cw, (hi.x - f.x) * cw), min((f.y - lo.y) * ${STOREY.toFixed(1)}, (hi.y - f.y) * ${STOREY.toFixed(1)}));
      float edge = pgLine(dEdge, 0.05, mpp);
      float frm = pane * clamp(mull + tran + edge, 0.0, 1.0) * (1.0 - shop) * fine;
      float glazing = clamp(win - frm, 0.0, 1.0);
      // A stone sill under each window on stone, brick and Georgian fronts.
      float sill = masonry ? box(f, vec2(lo.x - 0.02, lo.y - 0.045), vec2(hi.x + 0.02, lo.y), aa) * (1.0 - shop) * fine : 0.0;
      // Each building its own shade of its material (+-35%), the reel's wall colours.
      vec3 wallc = PG_WALL[si] * (0.65 + 0.7 * h3(sd, 577.0, 13.0));
      // Stone fronts in render and stone of several colours (cream, sandstone, white, sage, rose), brick from red to brown.
      if (si == 1) { float hu = h3(sd, 611.0, 17.0); wallc *= hu < 0.25 ? vec3(1.25, 1.12, 0.86) : hu < 0.45 ? vec3(1.1, 0.88, 0.62) : hu < 0.65 ? vec3(1.45, 1.5, 1.55) : hu < 0.8 ? vec3(0.82, 0.98, 0.84) : vec3(1.2, 0.86, 0.78); }
      else if (si == 2 || si == 4) { float hu = h3(sd, 613.0, 17.0); wallc *= hu < 0.4 ? vec3(0.95, 1.3, 1.35) : hu < 0.7 ? vec3(0.85, 1.35, 1.45) : vec3(1.2, 1.9, 1.8); }
      vec3 col = wallc;
      // Floor bands every six storeys on masonry (thin trim), a cornice at the top; a cap on the rest.
      float top = vTop - vWPos.y;
      if (wall && masonry) {
        float bands = pgLine(abs(mod(rel + 10.8, 21.6) - 10.8), 0.125, mpp) * step(1.0, rel) * step(2.0, top);
        float cornice = 1.0 - smoothstep(0.8 - mpp, 0.8 + mpp, top);
        col = mix(col, vec3(0.16, 0.155, 0.15), clamp(bands * fine + cornice, 0.0, 1.0));
      } else if (wall && !podium) col = mix(col, vec3(0.16, 0.155, 0.15), 1.0 - smoothstep(0.6 - mpp, 0.6 + mpp, top));
      // Georgian fronts keep their coloured doors with fanlights on the ground floor.
      if (wall && georgian && id.y < 0.5 && vBase < 1.0) { float door = box(f, vec2(0.36, 0.0), vec2(0.64, 0.62), aa) * step(0.5, h3(sd, id.x + 32768.0, 5.0));
        vec3 dc = h3(sd, id.x + 32768.0, 8.0) < 0.33 ? vec3(0.08, 0.2, 0.12) : h3(sd, id.x + 32768.0, 8.0) < 0.66 ? vec3(0.62, 0.48, 0.12) : vec3(0.1, 0.16, 0.34);
        col = mix(col, dc, door * (1.0 - glazing)); }
      col = mix(col, vec3(0.004, 0.006, 0.01), glazing);
      col = mix(col, vec3(0.025, 0.025, 0.028), frm);
      col = mix(col, vec3(0.42, 0.4, 0.37), sill);
      // Roofs: a light membrane and gravel in patches, weathered.
      if (roof) { col = mix(vec3(0.07, 0.07, 0.075), vec3(0.24, 0.23, 0.22), h3(floor(vWPos.x / 9.0) + 4096.0, floor(vWPos.z / 9.0) + 4096.0, sd)) * mix(0.8, 1.1, h3(floor(vWPos.x / 2.0) + 4096.0, floor(vWPos.z / 2.0) + 4096.0, 7.0));
        // Each roof its own covering: slate, clay tile, pale membrane, copper green or gravel.
        float rk = h3(sd, 619.0, 19.0); vec3 rc = masonry ? (rk < 0.34 ? vec3(0.1, 0.105, 0.12) : rk < 0.62 ? vec3(0.25, 0.145, 0.095) : rk < 0.74 ? vec3(0.13, 0.24, 0.19) : vec3(0.3, 0.27, 0.22)) : (rk < 0.5 ? vec3(0.4, 0.4, 0.39) : rk < 0.75 ? vec3(0.22, 0.21, 0.2) : vec3(0.11, 0.115, 0.125));
        float grain = 0.88 + 0.24 * h3(floor(vWPos.x / 1.5) + 4096.0, floor(vWPos.z / 1.5) + 4096.0, 11.0); col = mix(rc * mix(grain, 1.0, smoothstep(0.4, 1.5, fwidth(vWPos.x))), col, 0.22); }
      diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(glass ? 0.15 : 0.7, 0.04, glazing);
      if (!wall) roughnessFactor = 0.85;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = glass ? mix(0.3, 0.6, glazing) : glazing * 0.4;
      if (!wall) metalnessFactor = 0.0;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (wall) {
        // The glass set back from the wall: the normal tilts at the reveals
        // (12 cm inside the opening), as a recessed window catches light.
        vec3 tW = vec3(-vWNorm.z, 0.0, vWNorm.x);
        float rv = 0.12;
        float dl = (f.x - lo.x) * cw; float dr = (hi.x - f.x) * cw; float db = (f.y - lo.y) * ${STOREY.toFixed(1)}; float dt = (hi.y - f.y) * ${STOREY.toFixed(1)};
        vec3 tilt = tW * (step(dl, rv) - step(dr, rv)) + vec3(0.0, 1.0, 0.0) * (step(db, rv) - step(dt, rv));
        // Every curtain-wall pane at a very slightly different angle (reflections break up pane by pane).
        if (glass) tilt += (vec3(h3(sd, id.y, id.x + 32771.0), 0.0, h3(id.x + 32775.0, sd, id.y)) - 0.5) * 0.07;
        vec3 wn = normalize(vWNorm + tilt * 0.5 * pane * (1.0 - shop) * fine);
        #ifdef PG1_DETAIL
        // Real masonry relief (a CC0 normal map in world metres) on stone, brick
        // and podiums: near buildings only (it fades out from 250 to 520 m).
        float pg1Near = 1.0 - smoothstep(250.0, 520.0, distance(vWPos, cameraPosition));
        if (!glass && pg1Near > 0.01) {
          vec3 dn = texture2D(tDetail, vec2(along, vWPos.y) * 0.22).xyz * 2.0 - 1.0;
          wn = normalize(wn + (tW * dn.x + vec3(0.0, 1.0, 0.0) * dn.y) * 0.55 * pg1Near * (1.0 - tiny) * (1.0 - glazing));
        }
        #endif
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (wall) {
        // Each window: lit or not from (its run along the floor, the floor, the building).
        float colId = id.x + 32768.0; float fl = max(id.y, 0.0);
        float run = floor(colId / PG_RUN[si]);
        float wnoise = h3(run, fl, sd);
        // Night occupancy (the reel): the building's own share, nearly dark buildings,
        // dark floors and floors working late; by day and dusk the hour's share in Dublin.
        float occ = ${OCCUPANCY.min.toFixed(2)} + ${OCCUPANCY.span.toFixed(2)} * h3(sd, 1.0, 101.0);
        if (h3(sd, 2.0, 102.0) < ${OCCUPANCY.darkBuildings.toFixed(2)}) occ *= ${OCCUPANCY.dim.toFixed(2)};
        float fn = h3(fl, sd, 103.0);
        occ *= fn < ${OCCUPANCY.darkFloors.toFixed(2)} ? ${OCCUPANCY.dim.toFixed(2)} : fn > ${(1 - OCCUPANCY.litFloors).toFixed(2)} ? ${OCCUPANCY.busy.toFixed(2)} : 1.0;
        float ratio = glass ? uOffice : uHome;
        occ = mix(ratio, occ, uDark);
        float lit = step(wnoise, occ + shop * ${OCCUPANCY.shopBonus.toFixed(2)});
        // A few windows switch on or off over time.
        lit = abs(lit - step(0.993, h3(colId, fl, floor(uTime / 7.0 + h3(sd, colId, fl) * 7.0))));
        lit = mix(lit, occ, tiny * (1.0 - shop));
        // Most rooms are dim and a few are bright. Rooms on one office floor share a lamp
        // colour (homes each have their own), warm to neutral, now and then a cool one.
        float wv = h3(colId, fl, sd + 997.0);
        float wvar = 0.20 + 0.95 * wv * wv;
        float lk = glass ? h3(sd + 1994.0, run + 71.0, fl) : h3(sd + 1994.0, colId, fl);
        vec3 lamp = pgLamp(clamp((lk > 0.94 ? 0.62 : 0.10 + 0.44 * lk) + 0.07 * (h3(colId, fl, sd + 1201.0) - 0.5), 0.0, 1.0));
        float room = 0.85;
        vec3 rtint = vec3(1.0);
        #if defined(PG1_ROOMS)
        // A real room behind the glass, traced per pixel: an office floor runs behind a whole
        // run of panes, a home has a room per window. Ceiling light panels, walls with shelves,
        // doors and pictures, desks and screens, plants, people, blinds and curtains.
        {
          vec3 tW = vec3(-vWNorm.z, 0.0, vWNorm.x); if (curved) tW = normalize(vec3(-aN.y, 0.0, aN.x));
          vec3 vdir = normalize(vWPos - cameraPosition); vec3 nIn = curved ? vec3(aN.x, 0.0, aN.y) : vec3(vWNorm.x, 0.0, vWNorm.z);
          float rx = dot(vdir, tW) * sign(dFdx(along) * dot(dFdx(vWPos), tW) + dFdy(along) * dot(dFdy(vWPos), tW)); float ry = vdir.y; float rz = max(-dot(vdir, normalize(nIn)), 0.05);
          // Offices: one open floor behind a whole run of panes. Homes: a room per window.
          float rn = PG_RUN[si]; float W2 = rn * cw * 0.5; float px = (mod(colId, rn) + f.x) * cw - W2; float py = (f.y - 0.5) * 3.6;
          float D = glass ? 7.0 : 4.2; float yC = 1.38; float yF = -1.42;
          float r1 = h3(run, fl, sd + 1301.0); float r2 = h3(run, fl, sd + 1409.0); float r3 = h3(run, fl, sd + 1511.0);
          float tx = ((rx > 0.0 ? W2 : -W2) - px) / (abs(rx) < 1e-3 ? 1e-3 : rx); float ty = ((ry > 0.0 ? yC : yF) - py) / (abs(ry) < 1e-3 ? 1e-3 * (ry > 0.0 ? 1.0 : -1.0) : ry); float tz = D / rz;
          tx = max(tx, 0.0); ty = max(ty, 0.0); float t0 = min(min(tx, ty), tz); vec3 h = vec3(px + rx * t0, py + ry * t0, rz * t0);
          vec3 wcol = r1 < 0.45 ? vec3(0.78, 0.74, 0.68) : r1 < 0.7 ? vec3(0.62, 0.66, 0.68) : r1 < 0.85 ? vec3(0.80, 0.62, 0.46) : vec3(0.50, 0.56, 0.50);
          float drop = 1.0 - 0.55 * h.z / D; float ao = smoothstep(0.0, 0.7, yC - h.y + 0.12) * smoothstep(-0.1, 0.9, h.y - yF);
          float px1 = mpp * 1.2 + 0.012; vec3 c;
          // the pools of light: panels along the ceiling (offices), one lamp (homes)
          float lz = glass ? abs(fract(h.z / 2.3) - 0.5) * 2.3 : abs(h.z - 1.9); float lxx = glass ? abs(fract((h.x + W2) / 2.4) - 0.5) * 2.4 : abs(h.x - (r2 - 0.5) * W2);
          float pool = glass ? 0.62 + 0.30 * exp(-lxx * lxx * 1.6) : 0.30 + 0.85 * exp(-dot(vec3(h.x - (r2 - 0.5) * W2, h.y - 0.7, h.z - 1.9), vec3(h.x - (r2 - 0.5) * W2, h.y - 0.7, h.z - 1.9)) * 0.42);
          if (tz <= tx && tz <= ty) { // back wall: shelves, a door, pictures
            c = wcol * (0.55 + 0.45 * smoothstep(yF, yC, h.y)) * pool;
            float q = floor((h.x + W2) / 1.5); float qx = fract((h.x + W2) / 1.5) - 0.5; float qk = h3(q + 40.0 * run, fl, sd + 1601.0);
            if (qk < 0.30) { float sh2 = step(abs(qx), 0.40) * step(h.y, 0.75); float book = 0.25 + 0.75 * h3(floor(h.x * 9.0) + 900.0, floor((h.y + 1.5) / 0.42), sd); c = mix(c, vec3(0.42, 0.26, 0.16) * book * pool * smoothstep(0.02, 0.10, fract((h.y + 1.5) / 0.42)), sh2 * 0.85); }
            else if (qk < 0.48) c = mix(c, vec3(0.16, 0.12, 0.09) * pool, step(abs(qx), 0.30) * step(h.y, 0.72));
            else if (qk < 0.72) c = mix(c, mix(vec3(0.20, 0.30, 0.42), vec3(0.50, 0.36, 0.26), h3(q, fl, 19.0)) * pool, step(abs(qx), 0.26) * step(abs(h.y - 0.25), 0.28));
          } else if (tx <= ty) c = wcol * 0.62 * (0.5 + 0.5 * smoothstep(yF, yC, h.y)) * pool * (0.75 + 0.25 * drop);
          else if (ry > 0.0) { // ceiling with its lights
            c = vec3(0.66, 0.66, 0.64) * 0.62; float on = glass ? (1.0 - smoothstep(0.16 - px1, 0.16 + px1, lz)) * (1.0 - smoothstep(0.62 - px1, 0.62 + px1, lxx)) : 1.0 - smoothstep(0.22, 0.30, length(vec2(h.x - (r2 - 0.5) * W2, h.z - 1.9)));
            c = mix(c, vec3(4.2, 4.0, 3.7), on);
          } else c = vec3(0.30, 0.27, 0.25) * pool * 0.75;
          c *= mix(0.72, 1.0, clamp(ao, 0.0, 1.0));
          // things standing in the room, on two planes: desks with screens, plants, people
          for (int k = 1; k >= 0; k--) {
            float zd = (k == 0 ? 1.15 : 3.3) + 0.5 * r3; float td = zd / rz; if (td > t0 || zd > D) continue;
            float ox = px + rx * td; float oy = py + ry * td; if (abs(ox) > W2) continue;
            float uw = glass ? 1.65 : 1.9; float u = (ox + W2) / uw + float(k) * 0.37; float ui = floor(u); float ux = (fract(u) - 0.5) * uw; float hk = h3(ui + 50.0 * run + 7.0 * float(k), fl, sd + 1709.0); float hm = h3(ui + 50.0 * run + 7.0 * float(k), fl, sd + 1801.0);
            float lk2 = k == 0 ? 0.30 : 0.55;
            if (glass || hk < 0.5) { // desk or table, a screen on it
              float dsk = (1.0 - smoothstep(-0.70 - px1, -0.70 + px1, oy)) * step(abs(ux), 0.72);
              c = mix(c, vec3(0.34, 0.27, 0.21) * lk2 * (oy > -0.76 ? 1.6 : 0.55), dsk);
              if (hm < 0.62) { float mon = (1.0 - smoothstep(0.27 - px1, 0.27 + px1, abs(ux + 0.12))) * (1.0 - smoothstep(0.17 - px1, 0.17 + px1, abs(oy + 0.42))); vec3 mc = hm < 0.26 ? mix(vec3(0.35, 0.62, 1.05), vec3(0.85, 0.92, 1.0), step(0.0, sin(oy * 70.0))) * 0.95 : vec3(0.03); c = mix(c, mc, mon); }
            }
            if (hk > 0.66 && uDark > 0.2) { float cx = ux - 0.30 + 0.6 * (hm - 0.5) * 0.4; float stand = hm > 0.7 ? 0.42 : 0.0; // somebody, sitting or standing
              float hd = length(vec2(cx, (oy + 0.12 - stand) * 0.86)) - 0.115; vec2 bq = vec2(abs(cx), oy + 0.62 - stand); float bd = max(bq.x - 0.235 + 0.10 * smoothstep(0.1, 0.36, bq.y), abs(bq.y + stand * 0.5) - 0.36 - stand * 0.5);
              float pp = 1.0 - smoothstep(-px1, px1, min(hd, bd)); vec3 cl = hm < 0.33 ? vec3(0.10, 0.14, 0.24) : hm < 0.66 ? vec3(0.30, 0.28, 0.27) : vec3(0.24, 0.17, 0.15); c = mix(c, (hd < bd ? vec3(0.36, 0.22, 0.15) : cl) * (lk2 + 0.25), pp); }
            else if (hk > 0.56) { float pl = (1.0 - smoothstep(0.30, 0.42, length(vec2(ux + 0.4, (oy + 0.45) * 0.8)) + 0.10 * sin(ux * 40.0) * sin(oy * 33.0))); c = mix(c, vec3(0.10, 0.17, 0.09) * (lk2 + 0.35), pl); }
          }
          // blinds and curtains in the window itself
          vec2 pv = clamp((f - lo) / max(hi - lo, vec2(1e-3)), 0.0, 1.0); float k4 = h3(colId, fl, sd + 2991.0); float bdn = k4 > 0.66 ? (k4 - 0.66) * 2.6 : 0.0;
          float slat = 0.42 + 0.22 * smoothstep(-0.4, 0.8, sin(pv.y * 3.6 * (hi.y - lo.y) * 60.0)) * (1.0 - smoothstep(0.02, 0.05, mpp)); if (bdn > 0.0) c = mix(c, vec3(1.0, 0.95, 0.86) * slat * 0.62, smoothstep(1.0 - bdn - 0.01, 1.0 - bdn + 0.01, pv.y) * 0.90);
          if (!glass) { float cw2 = 0.12 + 0.24 * h3(colId, fl, sd + 2707.0); float fold = 0.75 + 0.25 * sin(pv.x * 70.0); c = mix(c, vec3(0.86, 0.68, 0.48) * 0.46 * fold, smoothstep(0.5 - cw2 - 0.02, 0.5 - cw2 + 0.02, abs(pv.x - 0.5)) * 0.92); }
          float far2 = clamp(tiny + smoothstep(0.10, 0.30, mpp), 0.0, 1.0); c = mix(c, vec3(0.62, 0.59, 0.55), far2);
          rtint = c * 1.95; room = 1.0; wvar = mix(0.55 + 0.62 * h3(run, fl, sd + 997.0), wvar, glass ? 0.12 : 0.5);
        }
        #elif defined(PG1_PANES)
        {
          // A phone's room, drawn on the pane: a ceiling light with its pool, light falling off
          // to the floor, a dark shape of furniture or someone at a desk, blinds and curtains.
          vec2 pv = clamp((f - lo) / max(hi - lo, vec2(1e-3)), 0.0, 1.0);
          float k1 = h3(colId, fl, sd + 1501.0); float k2 = h3(colId, fl, sd + 2203.0); float k3 = h3(colId, fl, sd + 2707.0); float k4 = h3(colId, fl, sd + 2991.0);
          vec2 lp = vec2((pv.x - 0.25 - 0.5 * k1) * 2.4, (pv.y - 0.84) * 5.0);
          float inR = 0.26 + 0.62 * pv.y * pv.y + 1.35 * exp(-dot(lp, lp) * 2.2);
          vec2 fp = fwidth(pv) * 0.75 + 1e-3;
          float shape = (1.0 - smoothstep(0.18 + 0.30 * k2 - fp.y, 0.18 + 0.30 * k2 + fp.y, pv.y)) * (1.0 - smoothstep(0.24 - fp.x, 0.24 + fp.x, abs(pv.x - 0.2 - 0.6 * k3)));
          inR *= 1.0 - 0.68 * shape;
          float drop = k4 > 0.60 ? (k4 - 0.60) * 2.3 : 0.0;
          inR = mix(inR, 0.46 + 0.10 * sin(pv.y * 60.0) * (1.0 - smoothstep(0.02, 0.06, fp.y)), smoothstep(1.0 - drop - fp.y, 1.0 - drop + fp.y, pv.y) * step(0.001, drop));
          float cur = k4 < 0.24 && !glass ? 0.26 : 0.0;
          inR = mix(inR, 0.38, step(0.001, cur) * smoothstep(0.5 - cur - fp.x, 0.5 - cur + fp.x, abs(pv.x - 0.5)));
          room = mix(inR * 1.12, 0.72, clamp(tiny + smoothstep(0.35, 1.1, max(fp.x, fp.y)), 0.0, 1.0));
        }
        #endif
        // The reel's window light: emission 1.4 at its exposure, warm to cool, no solid lit stripes.
        float strength = glazing * lit * wvar * (room + shop * 1.6) * uNight;
        #ifdef PG1_ROOMS
        totalEmissiveRadiance += mix(vec3(1.0), lamp, 0.80) * rtint * strength * (1.0 - frm);
        // Light spilling on the frames and the slab around a lit room.
        totalEmissiveRadiance += lamp * lit * uNight * wvar * (1.0 - tiny) * (0.10 * frm + 0.030 * (1.0 - win) * (1.0 - shop));
        #else
        totalEmissiveRadiance += lamp * strength * (1.0 - frm);
        #endif
        // Street light on the lower walls (sodium and LED from the lamps below),
        // fading up the first floors; a little bounce of the city glow above.
        totalEmissiveRadiance += wallc * vec3(1.0, 0.66, 0.38) * (0.5 * exp2(-max(vWPos.y, 0.0) / 7.0) + 0.03) * 1.6 * uDark * (1.0 - glazing);
        // By day the rooms behind the glass are dim, not black.
        totalEmissiveRadiance += vec3(0.05, 0.055, 0.06) * glazing * (1.0 - uDark);
        // The sky in the glass: a Fresnel reflection of the sky gradient, per pane, fading at night.
        if (glass) {
          vec3 vd = normalize(cameraPosition - vWPos);
          vec3 nW = normalize(vWNorm + (vec3(h3(sd, id.y, id.x + 32771.0), 0.0, h3(id.x + 32775.0, sd, id.y)) - 0.5) * 0.04 * (1.0 - tiny));
          vec3 rf = reflect(-vd, nW);
          vec3 skyC = rf.y > 0.0 ? mix(uSkyHor, uSkyTop, smoothstep(0.0, 0.55, rf.y)) : mix(uSkyHor * 0.55, uGround, smoothstep(0.0, 0.25, -rf.y));
          float fres = 0.05 + 0.95 * pow(1.0 - clamp(dot(vd, nW), 0.0, 1.0), 5.0);
          totalEmissiveRadiance += skyC * (glazing + (1.0 - win) * 0.5) * mix(0.24, 1.0, fres) * (1.0 - 0.62 * uDark) * uReflBoost * 0.6 * (0.72 + 0.56 * h3(id.x + 32790.0, id.y, sd + 5.0));
        }
        // Podiums carry a lit sign band over their shop fronts (off late at night).
        if (podium && rel > 4.7 && rel < 5.9) { float sg = step(0.35, h3(sd, floor(along / 7.0) + 32768.0, 4.0)) * box(vec2(fract(along / 7.0), (rel - 4.7) / 1.2), vec2(0.12, 0.15), vec2(0.88, 0.85), vec2(0.02));
          vec3 sc = h3(sd, floor(along / 7.0) + 32768.0, 6.0) < 0.5 ? vec3(1.0, 0.86, 0.6) : vec3(0.6, 0.85, 1.0);
          totalEmissiveRadiance += sc * sg * uShops * (0.6 + 0.9 * uDark); }
        // Shops close late at night: their windows dim with the hour.
        totalEmissiveRadiance *= 1.0 - shop * (1.0 - (0.35 + 0.65 * uShops)) * glazing;
        // The crown LED band (kingdom-look.js reelCrown): one band 1.6 m under the top, its colour from the seed.
        if (vCrown > 0.5) { float band = pgLine(abs(top - ${(CROWN.below - CROWN.height / 2).toFixed(3)}), ${(CROWN.height / 2).toFixed(3)}, fwidth(top) * 0.75 + 1e-4);
          totalEmissiveRadiance += PG_CROWN[int(clamp(vCrown - 1.0, 0.0, 6.0))] * band * mix(0.6, 4.5, uDark); }
      } else if (roof) {
        // Skylights and roof lights glowing here and there (seen from above, bare dark roofs read as empty).
        vec2 rc = floor(vWPos.xz / 7.0); vec2 rl = (fract(vWPos.xz / 7.0) - 0.5) * 7.0;
        float aaR = fwidth(vWPos.x) * 0.75;
        float sk = (1.0 - smoothstep(0.77 - aaR, 0.77 + aaR, length(rl))) * step(h3(rc.x + 8192.0, rc.y + 8192.0, sd), 0.3);
        totalEmissiveRadiance += vec3(1.0, 0.84, 0.6) * sk * 2.2 * uDark * (1.0 - smoothstep(0.3, 1.2, aaR));
      }`);
  };
  m.customProgramCacheKey = () => `pg1-facade-v4-${reflective ? 1 : 0}${detail ? '-d' : ''}-${rooms}`;
  return m;
}

// A box tower twisted round its height (for the twisted towers).
function twistedBox(THREE, turns = 0.35) {
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 24, 1);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i); const a = y * turns * Math.PI;
    const x = p.getX(i); const z = p.getZ(i);
    p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a));
  }
  g.computeVertexNormals();
  return g;
}

// An angled crown: a wedge whose top slopes.
function wedge(THREE) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.5 && p.getZ(i) < 0) p.setY(i, 0.15);
  g.computeVertexNormals();
  return g;
}

// A soft light streak texture (reflections on the water, glows).
function streakTexture(THREE) {
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128);
  const gx = g.getImageData(0, 0, 32, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) { const k = 1 - Math.abs(x - 15.5) / 16; gx.data[(y * 32 + x) * 4 + 3] *= k * k; }
  g.putImageData(gx, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

import { inPlace, placeBoxes, MALL, AIRPORT } from './kingdom-places.js';
import { footprint } from './kingdom-flight.js';
import { PIER } from './kingdom-river.js';
import { buildEmblem, buildHologram, brandCanvas } from './kingdom-emblem.js';
import { billboardLines } from './kingdom-data.js';
import { WINDOW_STYLE, STOREY, OCCUPANCY, CROWN, CROWN_PALETTE, HASH_GLSL, reelSetback, reelCrown, SETBACK, NIGHT_SKY } from './kingdom-look.js';

// The road paint's quads (pg1_filler.lane_markings): for each straight road
// within `radius` of the tower, solid edge lines and a dashed centre line,
// clipped to the radius. Pure geometry: one BufferGeometry, y = LANE_Y.
export const LANE_PAINT = Object.freeze({ dash: 3, gap: 6, line: 0.15, edgeIn: 0.7, y: 0.055 });
export function lanePaintRoads({ radius = 1600, grid = 160, roadW = 16 } = {}) {
  const roads = [];
  for (let k = -12; k <= 12; k++) {
    const x = k * grid;
    if (Math.abs(x) <= radius) {
      roads.push({ axis: 'z', c: x, from: Math.max(-4500, -radius), to: Math.min(RIVER.z - RIVER.half, radius), w: roadW });
      roads.push({ axis: 'z', c: x, from: Math.max(RIVER.z + RIVER.half, -radius), to: Math.min(4500, radius), w: roadW });
    }
    const z = k * grid - 40;
    if (!inRiver(z) && Math.abs(z) <= radius) roads.push({ axis: 'x', c: z, from: -radius, to: radius, w: roadW });
  }
  return roads.filter((r) => r.to - r.from >= 20);
}
export function lanePaintGeometry(THREE, opts = {}) {
  const P = LANE_PAINT; const pos = [];
  const quad = (axis, c0, c1, a0, a1) => {
    // axis 'x': along x from a0 to a1, across z from c0 to c1; 'z' the other way.
    const pts = axis === 'x' ? [[a0, c0], [a0, c1], [a1, c1], [a1, c0]] : [[c0, a0], [c1, a0], [c1, a1], [c0, a1]];
    // Two triangles facing up (+y).
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(pts[i][0], P.y, pts[i][1]);
  };
  for (const r of lanePaintRoads(opts)) {
    const e = r.w / 2 - P.edgeIn;
    for (const off of [-e, e]) quad(r.axis, r.c + off - P.line / 2, r.c + off + P.line / 2, r.from + 4, r.to - 4);
    for (let t = r.from + 6; t + P.dash < r.to - 6; t += P.dash + P.gap) quad(r.axis, r.c - P.line / 2, r.c + P.line / 2, t, t + P.dash);
  }
  const g = new THREE.BufferGeometry();
  const arr = new Float32Array(pos);
  // Wind each triangle so it faces up whichever axis it runs along.
  for (let i = 0; i < arr.length; i += 9) {
    const ux = arr[i + 3] - arr[i]; const uz = arr[i + 5] - arr[i + 2]; const vx = arr[i + 6] - arr[i]; const vz = arr[i + 8] - arr[i + 2];
    if (uz * vx - ux * vz < 0) { for (let k = 0; k < 3; k++) { const t = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = t; } }
  }
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const nor = new Float32Array(arr.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}

// Far traffic (the reel's pg1_filler.Traffic): cars on the roads beyond the
// simulated network (kingdom-traffic.js), left-hand traffic as in Ireland,
// each at its own steady speed (9-15 m/s), gaps of 22-70 m, headlights white
// and tail lights red. One instanced mesh moved in its vertex shader by the
// clock: no work on the CPU per frame. Cars inside `hide` (the simulated
// network) or within 120 m of the camera are folded away.
export const FAR_TRAFFIC = Object.freeze({ gapMin: 22, gapMax: 70, vMin: 9, vMax: 15, lane: 3.2, camClear: 120 });
// hide: [halfX, z0, z1] of the simulated network: a road's stretch inside
// it is left to the simulation (each car runs and wraps on its own stretch).
export function farTrafficCars({ radius = 1800, grid = 160, roadW = 16, seed = 23, hide = null, spread = 1 } = {}) {
  const r = rng(seed); const cars = [];
  const runs = [];
  for (const road of lanePaintRoads({ radius, grid, roadW })) {
    const inside = hide && (road.axis === 'x' ? road.c > hide[1] && road.c < hide[2] : Math.abs(road.c) < hide[0]);
    if (!inside) { runs.push(road); continue; }
    const [a0, a1] = road.axis === 'x' ? [-hide[0], hide[0]] : [hide[1], hide[2]];
    if (a0 - road.from >= 60) runs.push({ ...road, to: Math.min(road.to, a0) });
    if (road.to - a1 >= 60) runs.push({ ...road, from: Math.max(road.from, a1) });
  }
  for (const road of runs) {
    const len = road.to - road.from;
    for (const dir of [1, -1]) {
      let s0 = r() * 60;
      while (s0 < len) { cars.push({ axis: road.axis, from: road.from, len, c: road.c, dir, s0, v: FAR_TRAFFIC.vMin + r() * (FAR_TRAFFIC.vMax - FAR_TRAFFIC.vMin), paint: r() }); s0 += (FAR_TRAFFIC.gapMin + r() * (FAR_TRAFFIC.gapMax - FAR_TRAFFIC.gapMin)) * spread; }
    }
  }
  return cars;
}
function farTrafficMesh(THREE, cars, { lean = false, hide = [0, 0, 0, 0] } = {}) {
  // One car along +x: body and cabin (paint), headlights (white), tail lights (red); lean: one bar each end.
  const parts = [];
  const bx = (cx, cy, cz, w, h, d, kind) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(cx, cy, cz); parts.push([g, kind]); };
  bx(0, 0.42, 0, 4.4, 0.75, 1.8, 0); if (!lean) bx(-0.2, 1.07, 0, 2.4, 0.55, 1.6, 0);
  // The lamps as one bar each end (at this distance a pair reads as one light).
  bx(2.22, 0.6, 0, 0.08, 0.2, 1.55, 1); bx(-2.22, 0.7, 0, 0.08, 0.16, 1.55, 2);
  const n = parts.reduce((k, [g]) => k + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3); const nor = new Float32Array(n * 3); const glow = new Float32Array(n * 3); const col = new Float32Array(n * 3); let o = 0;
  for (const [g, kind] of parts) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    const gc = kind === 1 ? [1.0, 0.92, 0.8] : kind === 2 ? [1.0, 0.05, 0.02] : [0, 0, 0];
    const cc = kind === 0 ? [1, 1, 1] : [0.05, 0.05, 0.05];
    for (let i = 0; i < g.attributes.position.count; i++) { glow.set(gc, (o + i) * 3); col.set(cc, (o + i) * 3); }
    o += g.attributes.position.count; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 3));
  const a = new Float32Array(cars.length * 4); const b = new Float32Array(cars.length * 4);
  cars.forEach((c, i) => { a.set([c.from, c.len, c.s0, c.v * c.dir], i * 4); b.set([c.axis === 'x' ? 0 : 1, c.c - c.dir * FAR_TRAFFIC.lane * (c.axis === 'x' ? 1 : -1), 0, 0], i * 4); });
  geo.setAttribute('aRun', new THREE.InstancedBufferAttribute(a, 4)); geo.setAttribute('aLane', new THREE.InstancedBufferAttribute(b, 4));
  const uniforms = { uTime: { value: 0 }, uGlow: { value: 0.3 }, uHide: { value: new THREE.Vector4(...hide) } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRun;\nattribute vec4 aLane;\nattribute vec3 aGlow;\nvarying vec3 vGlow;\nuniform float uTime;\nuniform vec4 uHide;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = aGlow;
        float sgn = aRun.w < 0.0 ? -1.0 : 1.0;
        float along = aRun.x + mod(aRun.z + abs(aRun.w) * uTime, aRun.y);
        if (sgn < 0.0) along = aRun.x + aRun.y - (along - aRun.x);
        vec2 fwd = aLane.x < 0.5 ? vec2(sgn, 0.0) : vec2(0.0, sgn);
        vec2 at = aLane.x < 0.5 ? vec2(along, aLane.y) : vec2(aLane.y, along);
        vec2 p2 = at + fwd * transformed.x + vec2(-fwd.y, fwd.x) * transformed.z;
        float gone = (abs(at.x) < uHide.x && at.y > uHide.y && at.y < uHide.z) || distance(at, cameraPosition.xz) < ${FAR_TRAFFIC.camClear.toFixed(1)} ? 1.0 : 0.0;
        transformed = vec3(p2.x, transformed.y - gone * 400.0, p2.y);
        objectNormal = vec3(objectNormal.x * fwd.x - objectNormal.z * fwd.y, objectNormal.y, objectNormal.x * fwd.y + objectNormal.z * fwd.x);`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlow;\nuniform float uGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * uGlow;');
    sh.uniforms.uGlow = uniforms.uGlow;
  };
  mat.customProgramCacheKey = () => 'pg1-far-traffic';
  const mesh = new THREE.InstancedMesh(geo, mat, cars.length);
  // Each instance's own place comes from the shader: the instance matrices stay identity; per-car paint colour.
  const palette = [[0.02, 0.02, 0.022], [0.6, 0.6, 0.62], [0.75, 0.75, 0.78], [0.12, 0.13, 0.16], [0.35, 0.03, 0.03], [0.03, 0.08, 0.25], [0.25, 0.25, 0.27], [0.5, 0.45, 0.38], [0.9, 0.9, 0.9]];
  const c3 = new THREE.Color();
  cars.forEach((c, i) => { const p = palette[Math.floor(c.paint * palette.length)]; mesh.setColorAt(i, c3.setRGB(p[0], p[1], p[2])); });
  mesh.frustumCulled = false; mesh.name = 'far-traffic';
  mesh.userData.uniforms = uniforms;
  return mesh;
}

// The city's own glow on the night haze and the low sky (linear, warm).
export const CITY_GLOW = 0.055;
// Street light on the ground after dark, without real lights: a soft warm
// pool under a lamp every 32 m on both kerbs of every road (the 160 m grid
// below), on whatever the ground is made of. suburbs: past the modelled city
// the same streets and house lights go on to the horizon. Everything is
// widened to the pixel's own footprint and fades to its average when smaller
// than a pixel, so the far city is a glow, never crawling dashes.
const STREET_LIGHT_GLSL = `
varying vec3 vPgG;
uniform float uDark;
uniform float uSnow;
float pgAcross(float d, float aw){ float w = sqrt(49.0 + aw * aw); float k = (d - 10.0) / w; return mix(exp(-0.5 * k * k) * 7.0 / w, 0.2, smoothstep(20.0, 60.0, aw)); }
float pgAlong(float s, float aw){ float a = (fract(s / 32.0) - 0.5) * 32.0; return mix(exp(-a * a / 128.0), 0.62, smoothstep(4.0, 14.0, aw)); }
float pgStreets(vec2 q, float aw){
  float dx = abs(mod(q.x + 80.0, 160.0) - 80.0); float dz = abs(mod(q.y + 120.0, 160.0) - 80.0);
  return pgAcross(dx, aw) * pgAlong(q.y, aw) + pgAcross(dz, aw) * pgAlong(q.x, aw);
}`;
// What each surface is made of, drawn in the shader (no texture to load) and
// faded out before it is finer than a pixel: paving slabs with joints, worn
// asphalt with its grain and patches, and mown grass in clumps and blades.
const SURFACE_GLSL = `
uniform sampler2D tNoise;
uniform float uReach;
float pgV(vec2 p){ vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f); return texture2D(tNoise, (i + f + 0.5) / 256.0).r; }`;
// The noise those use: one small random tile read once a sample (a phone's
// GPU reads a texture far faster than it hashes), averaged far away by its mipmaps.
export function noiseTile(THREE) {
  const r = rng(4242); const d = new Uint8Array(256 * 256 * 4); for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = d[i + 2] = Math.floor(r() * 256); d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, 256, 256); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const SURFACES = {
  paving: `vec2 sl = q / vec2(1.8, 1.2); sl.x += 0.5 * mod(floor(sl.y), 2.0); vec2 sf = abs(fract(sl) - 0.5); float near = 1.0 - smoothstep(0.12, 0.6, aw);
    float tone = h3(floor(sl.x) + 40000.0, floor(sl.y) + 40000.0, 6.0) - 0.5; float joint = smoothstep(0.485, 0.497, max(sf.x, sf.y));
    diffuseColor.rgb *= (1.0 + (pgV(q / 11.0) - 0.5) * 0.28 + (pgV(q / 47.0) - 0.5) * 0.22) * (1.0 + near * (tone * 0.2 - joint * 0.42));`,
  asphalt: `float near = 1.0 - smoothstep(0.03, 0.2, aw);
    diffuseColor.rgb *= 1.0 + (pgV(q / 6.0) - 0.5) * 0.3 + (pgV(q / 31.0) - 0.5) * 0.25 + near * (pgV(q * 14.0) - 0.5) * 0.45;`,
  grass: `float near = 1.0 - smoothstep(0.05, 0.35, aw); float mid = 1.0 - smoothstep(0.6, 3.0, aw);
    float clump = pgV(q / 1.7) * 0.6 + pgV(q / 0.55) * 0.4; float stripe = smoothstep(-0.2, 0.2, sin(q.x * 0.9));
    diffuseColor.rgb *= vec3(0.78, 0.72, 0.62) * (0.92 + 0.16 * stripe * mid + (pgV(q / 23.0) - 0.5) * 0.5 + mid * (clump - 0.5) * 0.55 + near * (pgV(vec2(q.x * 26.0, q.y * 9.0)) - 0.5) * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.05, 0.6), smoothstep(0.55, 0.85, pgV(q / 8.0 + 7.0)) * 0.6);`
};
// What a block is made of inside its pavements (createBlocks and the ground's
// shader use this same arithmetic): 0 garden court, 1 paved court, 2 car park.
export const blockKind = (i, j) => { const a = i + 64; const b = j + 64; return [0, 1, 0, 2, 0, 1, 0][(a * 3 + b * 5 + a * b) % 7]; };
const BLOCKS_GLSL = `{
  // Each 160 m block, from its kerb inwards: a granite kerb, a light pavement,
  // the plots' own paving, and a court behind the buildings. Fades out where
  // the modelled blocks end.
  vec2 b = q + vec2(0.0, 40.0); vec2 c = floor(b / 160.0); vec2 f = b - c * 160.0; vec2 e = min(f, 160.0 - f); float d = min(e.x, e.y);
  float city = 1.0 - smoothstep(1500.0, 2300.0, length(q)); vec2 h = c + 64.0;
  float k = mod(h.x * 3.0 + h.y * 5.0 + h.x * h.y, 7.0);
  vec3 plot = mix(vec3(0.27, 0.235, 0.195), vec3(0.2, 0.19, 0.175), h3(h.x, h.y, 21.0));
  vec3 lawn = vec3(0.05, 0.105, 0.028) * (0.8 + 0.45 * pgV(q / 9.0));
  // Four garden plans, turned and mirrored from block to block: winding walks,
  // a paved round with four walks, a walk round a pond, and a diagonal walk
  // with a small square; planting beds along them.
  vec2 m = f - 80.0; float gp = floor(h3(h.x, h.y, 33.0) * 4.0); if (length(q) < 420.0) gp = mod(h.x + h.y * 2.0, 3.0) * 1.5; if (gp > 1.4 && gp < 1.6) gp = 1.0; if (h3(h.x, h.y, 35.0) < 0.5) m = m.yx; if (h3(h.x, h.y, 37.0) < 0.5) m.x = -m.x;
  float r0 = length(m); float path; float stone = 9.0; float pond = 9.0;
  if (gp < 1.0) path = min(abs(m.y - 24.0 * sin(m.x / 21.0)) * 0.72, abs(m.x + 9.0 - 16.0 * sin(m.y / 26.0)) * 0.85);
  else if (gp < 2.0) { path = min(abs(m.x - 6.0), abs(m.y + 4.0)); stone = length(m - vec2(6.0, -4.0)) - 11.0; }
  else if (gp < 3.0) { vec2 w = (m - vec2(4.0, 3.0)) / vec2(1.45, 1.0); float wob = length(w) + 2.4 * sin(atan(w.y, w.x) * 3.0 + h.x); pond = wob - 17.0; path = min(abs(wob - 23.0), max(abs(m.x - 4.0), 23.0 - abs(m.y))); }
  else { path = abs(m.x * 0.8 + m.y * 0.6); stone = max(abs(m.x * 0.8 + m.y * 0.6), abs(m.y * 0.8 - m.x * 0.6)) - 10.0; }
  float bed = smoothstep(0.56, 0.66, pgV(q / 7.0 + 3.0)) * smoothstep(2.4, 3.4, path) * (1.0 - smoothstep(9.0, 13.0, path));
  vec3 court = mix(lawn, mix(vec3(0.022, 0.06, 0.014), vec3(0.16, 0.05, 0.06), step(0.72, pgV(q / 1.3)) * 0.6), bed);
  court = mix(court, vec3(0.3, 0.25, 0.18), 1.0 - smoothstep(1.3 - aw, 1.3 + aw, path));
  court = mix(court, vec3(0.33, 0.3, 0.25), 1.0 - smoothstep(-aw, aw, stone));
  court = mix(court, vec3(0.025, 0.05, 0.06), 1.0 - smoothstep(-aw, aw, pond));
  if (k == 1.0 || k == 5.0) { vec2 t = abs(fract(q / 9.0) - 0.5); court = mix(vec3(0.4, 0.27, 0.2), vec3(0.5, 0.46, 0.4), smoothstep(0.42 - aw / 9.0, 0.42 + aw / 9.0, max(t.x, t.y))); }
  if (k == 3.0) { float row = mod(f.y, 17.0); float bay = abs(fract(f.x / 2.7) - 0.5) * 2.7; float line = (1.0 - smoothstep(0.08, 0.08 + aw, 1.35 - bay)) * step(row, 10.0) * (1.0 - smoothstep(0.3, 1.2, aw));
    court = mix(vec3(0.06, 0.062, 0.066), vec3(0.6), line); }
  float inner = k == 1.0 || k == 5.0 || k == 3.0 ? 33.0 : 15.5; vec3 g = mix(plot, court, smoothstep(inner - aw, inner + aw, d));
  g = mix(vec3(0.5, 0.465, 0.405), g, smoothstep(12.0 - aw, 12.0 + aw, d));
  g = mix(vec3(0.62, 0.61, 0.58), g, smoothstep(8.5 - aw, 8.5 + aw, d));
  // Past the modelled blocks the same terraces go on as roofs drawn on the
  // ground, so the city never ends in an empty grid.
  float out1 = smoothstep(uReach - 60.0, uReach + 60.0, length(c * 160.0 + vec2(80.0, 40.0)));
  if (out1 > 0.0) {
    float al = (e.x < e.y ? q.y : q.x) / 17.0; float un = floor(al) + 4096.0; float rk = h3(un, h.x * 3.0 + h.y, 41.0);
    vec3 roofc = rk < 0.34 ? vec3(0.09, 0.095, 0.11) : rk < 0.62 ? vec3(0.23, 0.135, 0.09) : rk < 0.74 ? vec3(0.12, 0.2, 0.16) : vec3(0.26, 0.235, 0.2);
    float ga = smoothstep(0.03, 0.03 + aw / 17.0, 0.5 - abs(fract(al) - 0.5));
    g = mix(g, roofc * (0.55 + 0.45 * ga), out1 * smoothstep(13.0 - aw, 13.0 + aw, d) * (1.0 - smoothstep(30.0 - aw, 30.0 + aw, d)));
    g = mix(g, g * 0.6, out1 * (1.0 - smoothstep(12.0 - aw, 12.0 + aw, d)));
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, g, city);
}`;
export function streetLit(m, uniforms, { suburbs = false, surface = 'paving' } = {}) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPgG;').replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 pgP = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        pgP = instanceMatrix * pgP;
      #endif
      vPgG = (modelMatrix * pgP).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + HASH_GLSL + SURFACE_GLSL + STREET_LIGHT_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ vec2 q = vPgG.xz; float aw = max(max(fwidth(q.x), fwidth(q.y)), 0.001);\n${suburbs ? BLOCKS_GLSL : ''}\n${SURFACES[surface]}\n if (uSnow > 0.01) { float lie = smoothstep(0.15, 0.75, pgV(q / 5.0) * 0.6 + pgV(q / 1.1) * 0.25 + uSnow * ${surface === 'asphalt' ? '0.18' : surface === 'grass' ? '0.75' : '0.5'}); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), lie * uSnow); } }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (uDark > 0.01) {
        vec2 q = vPgG.xz; float aw = max(max(fwidth(q.x), fwidth(q.y)), 0.01);
        float s = pgStreets(q, aw);
        totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.62, 0.3) * s * ${suburbs ? '(2.1 - 1.2 * smoothstep(500.0, 1300.0, length(q)))' : surface === 'asphalt' ? '6.0' : '2.1'} + vec3(0.05, 0.055, 0.075)${surface === 'asphalt' ? ' * 3.0' : ''}) * uDark;
        ${suburbs ? `float far = smoothstep(700.0, 1500.0, length(q));
        if (far > 0.0) {
          // Side streets every 80 m, thinner, and house lights in lit districts.
          vec2 e = abs(fract(q / 80.0) - 0.5) * 80.0; float lw = max(3.0, aw);
          float side = (exp(-pow((40.0 - e.x) / lw, 2.0)) + exp(-pow((40.0 - e.y) / lw, 2.0))) * 3.0 / lw;
          side = mix(side, 0.13, smoothstep(12.0, 35.0, aw));
          float town = mix(0.35, 1.0, h3(floor(q.x / 800.0) + 512.0, floor(q.y / 800.0) + 512.0, 9.0));
          vec2 c = floor(q / 20.0); vec2 l = (fract(q / 20.0) - 0.5) * 20.0;
          float lit = step(h3(c.x + 65536.0, c.y + 65536.0, 7.0), 0.4); float r = max(1.4, aw * 0.75);
          float pt = mix(lit * exp(-dot(l, l) / (r * r)) * 1.96 / (r * r), 0.006, smoothstep(5.0, 11.0, aw));
          vec3 warm = mix(vec3(1.0, 0.58, 0.28), vec3(1.0, 0.86, 0.68), h3(c.x + 65536.0, c.y + 65536.0, 3.0));
          totalEmissiveRadiance += (vec3(1.0, 0.6, 0.3) * (s * 0.05 + side * 0.03) + warm * pt * 5.0) * town * far * uDark;
        }` : ''}
      }`);
  };
  m.customProgramCacheKey = () => `pg1-street-lit-${suburbs ? 'suburbs' : 'near'}-${surface}`;
  return m;
}

// The river's surface, day and night, on every live tier in one draw call and
// with no second drawing of the city: for each point of the water the view is
// mirrored in moving ripples and followed to the bank it would hit. By day the
// water shows the sky, the sun's glitter and the banks' buildings; by night
// the lamps and lit windows, drawn out into columns. Rain roughens it.
export function riverLights(THREE, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uTime: { value: 0 }, uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uDensity: { value: 0 }, uLight: { value: 1 }, uRain: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Color() } },
    fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uDark; uniform float uTime; uniform vec3 uHor; uniform vec3 uZen; uniform vec3 uFog; uniform float uDensity; uniform float uLight; uniform float uRain; uniform vec3 uSunDir; uniform vec3 uSun; varying vec3 vP;
      ${HASH_GLSL}
      uniform sampler2D tNoise;
      float nz(vec2 p){ vec2 i = floor(p); vec2 f = p - i; f = f * f * (3.0 - 2.0 * f); return texture2D(tNoise, (i + f + 0.5) / 256.0).r - 0.5; }
      void main(){
        vec3 V = vP - cameraPosition; float dist = length(V); V /= dist;
        float calm = 1.0 / (1.0 + dist / 900.0);
        vec2 p = vP.xz;
        vec2 rip = vec2(nz(p / 5.0 + vec2(uTime * 0.35, 0.0)), nz(p / 5.0 + vec2(17.0, uTime * 0.3))) * 0.09
                 + vec2(nz(p / 19.0 - vec2(uTime * 0.1, 3.0)), nz(p / 19.0 + vec2(5.0, uTime * 0.12))) * 0.05;
        rip *= 1.0 + 0.8 * uRain;
        vec3 N = normalize(vec3(rip.x * calm, 1.0, rip.y * calm));
        vec3 R = reflect(V, N); R.y = abs(R.y) + 0.002;
        float fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 5.0);
        vec3 col = mix(uHor, uZen, smoothstep(0.0, 0.6, R.y));
        // The sun's glitter: broken by the ripples, never a flat white sheet.
        col += uSun * (pow(max(dot(R, uSunDir), 0.0), 240.0) * 14.0 + pow(max(dot(R, uSunDir), 0.0), 24.0) * 0.35) * (1.0 - uRain);
        // Rough water stretches a light into a column towards the eye: walk from
        // here, away from the camera and wavering with the ripples, to the bank.
        vec2 d = normalize(V.xz + rip.yx * 0.5); float side = d.y < 0.0 ? -1.0 : 1.0;
        float run = (${RIVER.z.toFixed(1)} + side * ${RIVER.half.toFixed(1)} - p.y) / (side * max(abs(d.y), 0.02));
        float x = p.x + d.x * run; float aw = max(abs(dFdx(x)) + abs(dFdy(x)), 0.01);
        float glint = 0.35 + 1.5 * smoothstep(-0.2, 0.35, nz(vec2(p.x / 2.2 + uTime * 0.5, p.y / 6.0)));
        // The bank's lamps, one every 32 m.
        float lx = (fract(x / 32.0) - 0.5) * 32.0; float lw = max(2.4, aw * 0.8);
        float lamp = mix(exp(-lx * lx / (lw * lw)) * 2.4 / lw, 0.13, smoothstep(8.0, 24.0, aw)) * exp(-run / 170.0);
        // The buildings behind: longer, fainter columns, each its own colour and strength.
        float c = floor(x / 19.0) + 32768.0; float bx = (fract(x / 19.0) - 0.5) * 19.0; float h = h3(c, side + 3.0, 5.0);
        float bld = mix(exp(-bx * bx / 30.0) * step(0.45, h) * (h - 0.2), 0.12, smoothstep(6.0, 16.0, aw)) * exp(-run / 420.0);
        vec3 bc = mix(vec3(1.0, 0.7, 0.42), vec3(0.62, 0.8, 1.0), step(0.8, h3(c, side + 3.0, 2.0)));
        // The banks themselves, upside down: the quay wall, then each building up to its height.
        float up = run * R.y / max(length(R.xz), 0.05); float w = floor(x / 24.0) + 32768.0; float hb = h3(w, side + 3.0, 21.0);
        float top = 15.0 + 12.0 * hb + 45.0 * step(0.86, hb); float soft = 1.5 + run * 0.05;
        // A light is mirrored only where the ray meets it: long columns seen low
        // along the river, short ones by the bank seen from above.
        lamp *= 1.0 - 0.8 * smoothstep(9.0, 26.0 + run * 0.1, up); bld *= 1.0 - 0.85 * smoothstep(top * 0.8, top * 1.5 + run * 0.1, up);
        vec3 wall = mix(mix(vec3(0.42, 0.36, 0.28), vec3(0.34, 0.17, 0.12), step(0.35, hb)), vec3(0.17, 0.22, 0.28), step(0.7, hb));
        wall *= 0.8 + 0.2 * step(0.5, fract(up / 3.6)) ;
        wall = mix(vec3(0.3, 0.29, 0.27), wall, smoothstep(3.0, 5.0, up)) * (0.03 + 0.8 * uLight);
        col = mix(col, wall, (1.0 - smoothstep(top - soft, top + soft, up)) * 0.85 * smoothstep(60.0, 18.0, aw));
        // The water's own colour under the reflections.
        // Seen from above, a river: slow currents drawn along it, darker in the
        // channel, browner in the shallows by the quays; never one flat blue.
        float flow = nz(vec2(p.x / 46.0 - uTime * 0.03, p.y / 13.0)) + 0.6 * nz(vec2(p.x / 19.0 - uTime * 0.06, p.y / 6.0)); float bankD = ${RIVER.half.toFixed(1)} - abs(p.y - ${RIVER.z.toFixed(1)});
        vec3 body = mix(vec3(0.004, 0.009, 0.018), mix(vec3(0.05, 0.052, 0.034), vec3(0.018, 0.042, 0.044), smoothstep(0.0, 26.0, bankD)) * (1.0 + 0.7 * flow), uLight);
        col = mix(body, col, clamp(fres * 1.15 + 0.06, 0.0, 1.0));
        col += (vec3(1.0, 0.66, 0.34) * lamp * 0.7 + bc * bld * 0.34) * glint * uDark;
        // Rings where drops land, close to the eye.
        if (uRain > 0.05) { vec2 rc = p / 1.6; vec2 ri = floor(rc) + 40000.0; float ph = fract(uTime * 1.3 + h3(ri.x, ri.y, 3.0)); float rr = length(fract(rc) - 0.5); col += (uHor * 0.5 + 0.02) * uRain * (1.0 - smoothstep(0.0, 0.05, abs(rr - ph * 0.42))) * (1.0 - ph) * exp(-dist / 160.0); }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // The haze last, as three's own materials do (after the tone curve), so it meets theirs on every tier.
        float fd = max(dist - 400.0 * (1.0 - smoothstep(0.0011, 0.0018, uDensity)), 0.0); gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(uFog, 1.0)).rgb, 1.0 - exp(-uDensity * uDensity * fd * fd * 1.3));
      }`
  });
}

export function buildWorld(THREE, scene, settings, { waterMaterial = null, Reflector = null, brand = null, detail: facadeDetail = null } = {}) {
  const legacy = !!settings.legacy;
  const phone = settings.tier === 'phone' || legacy;
  const cinematic = settings.tier === 'cinematic';
  const reflective = !phone;
  const named = (o, name) => { o.name = name; return o; };
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
  const mats = {
    concrete: std(0x575b62, { roughness: 0.9 }),
    stone: std(0x8a8378, { roughness: 0.92 }),
    plaza: std(0x8f9298, { roughness: 0.8 }),
    asphalt: std(0x40413f, { roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    // Pavements along every road: light, warm concrete with a kerb edge.
    sidewalk: std(0xd6d0c4, { roughness: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    grass: std(0x4c7a3a, { roughness: 1 }),
    // Grass verges along the river banks: a little lighter, mown.
    verge: std(0x5a8a44, { roughness: 1 }),
    leaf: std(0x2f5a32, { roughness: 0.9 }),
    trunk: std(0x4a3a2c, { roughness: 1 }),
    steel: std(0xd8dde3, { roughness: 0.3, metalness: phone ? 0.3 : 0.85 }),
    steelDark: std(0x2b2f36, { roughness: 0.4, metalness: phone ? 0.2 : 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x3a5a78, roughness: reflective ? 0.06 : 0.3, metalness: reflective ? 0.9 : 0.15, emissive: 0x0b2236, emissiveIntensity: 0.5 }),
    gold: std(GOLD, { roughness: 0.3, metalness: 0.9, emissive: GOLD, emissiveIntensity: 0.4 }),
    goldGlow: new THREE.MeshBasicMaterial({ color: 0xffd34d }),
    led: new THREE.MeshBasicMaterial({ color: 0x9fe6ff }),
    white: new THREE.MeshBasicMaterial({ color: 0xf5f7fa }),
    warmLamp: new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
    aircraft: new THREE.MeshBasicMaterial({ color: 0xff6a1a }),
    marking: new THREE.MeshBasicMaterial({ color: 0xcfcab8 }),
    // Road paint (the reel's: a light, matt paint lit by the street lights).
    lanePaint: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.55, 0.54, 0.5), roughness: 0.55, emissive: new THREE.Color().setRGB(0.55, 0.54, 0.5), emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    barrier: new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  };
  // The phone tiers have no sky-light pass: a small baked sky for the glass.
  let bakedSky = null;
  if (!settings.post) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#2a3f6a'); gr.addColorStop(0.42, '#8fa6c8'); gr.addColorStop(0.5, '#d9c7b0'); gr.addColorStop(0.53, '#4a4c52'); gr.addColorStop(1, '#202226');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    bakedSky = new THREE.CanvasTexture(cv); bakedSky.mapping = THREE.EquirectangularReflectionMapping; bakedSky.colorSpace = THREE.SRGBColorSpace;
  }
  const facade = facadeMaterial(THREE, { reflective, envMap: bakedSky, detail: facadeDetail, rooms: roomsFor(settings) });
  const leafWind = { uTime: { value: 0 }, uWind: { value: 0 }, uSnow: { value: 0 } };
  const root = named(new THREE.Group(), 'pg1-city');
  scene.add(root);
  const shadowed = (o) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = !!settings.shadows; m.receiveShadow = !!settings.shadows; } }); return o; };
  const dummy = new THREE.Object3D();
  const set = (mesh, i, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0) => { dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, 0); dummy.scale.set(sx, sy, sz); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); };
  const obstacles = []; let blockCount = 0;

  // --- ground: both banks, the river between ---
  // Past the modelled city (the reel's asphalt): the suburbs go on to the
  // horizon at night, a street grid every 90 m with a lamp every 24 m and
  // windows as small warm points, fading in from 700 to 1500 m out.
  // The blocks between the streets: warm paving, lighter than the asphalt and
  // nothing like the river's blue, so streets never read as flooded.
  const groundMat = mats.concrete.clone();
  groundMat.color.set(0x87827a);
  const BLOCK_REACH = legacy ? 380 : settings.leanCity ? 680 : settings.coarse ? 1300 : 2200;
  const groundU = { tNoise: { value: noiseTile(THREE) }, uReach: { value: BLOCK_REACH }, uDark: { value: 0 }, uSnow: leafWind.uSnow };
  streetLit(groundMat, groundU, { suburbs: true });
  streetLit(mats.asphalt, groundU, { surface: 'asphalt' }); streetLit(mats.sidewalk, groundU);
  streetLit(mats.verge, groundU, { surface: 'grass' }); streetLit(mats.grass, groundU, { surface: 'grass' });
  // The ground (and the river) reach past the camera's far plane, so their
  // edge is never on screen (as the reel's render, cycles-reel/nov24-render).
  const north = GROUND_HALF + RIVER.z - RIVER.half; const south = GROUND_HALF - RIVER.z - RIVER.half;
  for (const [depth, cz] of [[north, (RIVER.z - RIVER.half - GROUND_HALF) / 2], [south, (RIVER.z + RIVER.half + GROUND_HALF) / 2]]) {
    const ground = named(new THREE.Mesh(new THREE.PlaneGeometry(GROUND_HALF * 2, depth), groundMat), 'ground');
    ground.rotation.x = -Math.PI / 2; ground.position.z = cz; ground.receiveShadow = !!settings.shadows; root.add(ground);
  }
  const plaza = named(new THREE.Mesh(new THREE.CircleGeometry(PLAZA_R, 64), mats.plaza), 'plaza');
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.05; plaza.receiveShadow = !!settings.shadows; root.add(plaza);
  const fountain = named(new THREE.Mesh(new THREE.RingGeometry(36, 38, 64), mats.led), 'plaza-light-ring'); fountain.rotation.x = -Math.PI / 2; fountain.position.y = 0.12; root.add(fountain);
  // The shield inlaid in the plaza paving at the tower's foot, lit.
  let inlay = null;
  if (brand) {
    // Lit gold lines set into the stone, flat: the shield's outline and its "1".
    const tex = new THREE.CanvasTexture(brandCanvas(brand, 512, { outline: true })); tex.colorSpace = THREE.SRGBColorSpace;
    inlay = named(new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false })), 'pg1-emblem-plaza');
    inlay.rotation.x = -Math.PI / 2; inlay.position.set(0, 0.14, 41); root.add(inlay);
  }

  // --- the river: a mirror on Cinematic, the water shader on Balanced, plain on Phone ---
  let riverMat = waterMaterial;
  let mirror = null;
  if (cinematic && Reflector) {
    // The mirror takes the scene's fog like everything else (three's own
    // Reflector shader ignores fog, which left the far river as an unfogged
    // red-and-blue strip rising out of the haze).
    const base = Reflector.ReflectorShader;
    const foggedShader = {
      name: 'PG1FoggedReflector',
      uniforms: THREE.UniformsUtils.merge([base.uniforms, THREE.UniformsLib.fog]),
      vertexShader: base.vertexShader.replace('#include <logdepthbuf_pars_vertex>', '#include <logdepthbuf_pars_vertex>\n#include <fog_pars_vertex>').replace('gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );', 'vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );\n\t\t\tgl_Position = projectionMatrix * mvPosition;\n\t\t\t#include <fog_vertex>'),
      fragmentShader: base.fragmentShader.replace('#include <logdepthbuf_pars_fragment>', '#include <logdepthbuf_pars_fragment>\n#include <fog_pars_fragment>').replace('#include <colorspace_fragment>', '#include <colorspace_fragment>\n\t\t\t#include <fog_fragment>')
    };
    mirror = named(new Reflector(new THREE.PlaneGeometry(GROUND_HALF * 2, RIVER.half * 2), { textureWidth: 1024, textureHeight: 512, color: 0x46546a, shader: foggedShader }), 'river-mirror');
    mirror.material.fog = true;
    mirror.rotation.x = -Math.PI / 2; mirror.position.set(0, -3.3, RIVER.z); root.add(mirror);
  }
  if (!riverMat) riverMat = new THREE.MeshStandardMaterial({ color: 0x2c4c6c, roughness: 0.25, metalness: 0.1, emissive: 0x16243a, emissiveIntensity: 0.6 });
  if (waterMaterial && waterMaterial.uniforms) { waterMaterial.uniforms.uIslandCount.value = 0; waterMaterial.uniforms.uFoam.value = 0; waterMaterial.uniforms.uDeep.value.set(0x0b1f33); waterMaterial.uniforms.uShallow.value.set(0x173e57); }
  const river = named(new THREE.Mesh(new THREE.PlaneGeometry(GROUND_HALF * 2, RIVER.half * 2), riverMat), 'river');
  river.rotation.x = -Math.PI / 2; river.position.set(0, -3.2, RIVER.z);
  if (mirror) { river.material = riverMat.clone ? riverMat.clone() : riverMat; river.material.transparent = true; river.material.opacity = 0.45; river.material.depthWrite = false; if (river.material.uniforms) river.visible = false; }
  root.add(river);
  const riverGlow = named(new THREE.Mesh(new THREE.PlaneGeometry(GROUND_HALF * 2, RIVER.half * 2), riverLights(THREE, groundU)), 'river-lights');
  riverGlow.rotation.x = -Math.PI / 2; riverGlow.position.set(0, -3.1, RIVER.z);
  if (!mirror) { root.add(riverGlow); river.visible = false; }
  // Stone embankments with railings and lamps.
  for (const side of [-1, 1]) {
    const bank = named(new THREE.Mesh(new THREE.BoxGeometry(GROUND_HALF * 2, 4.4, 2.4), mats.stone), 'embankment');
    bank.position.set(0, -2, RIVER.z + side * RIVER.half); root.add(bank);
    const rail = named(new THREE.Mesh(new THREE.BoxGeometry(GROUND_HALF * 2, 0.12, 0.12), mats.steel), 'embankment-railing'); rail.position.set(0, 1.1, RIVER.z + side * (RIVER.half - 0.6)); root.add(rail);
  }
  const postN = phone ? 200 : 600;
  const posts = named(new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), mats.steel, postN), 'embankment-railing');
  for (let i = 0; i < postN; i++) set(posts, i, -1500 + (i >> 1) * (3000 / (postN / 2)), 0.55, RIVER.z + (i % 2 ? 1 : -1) * (RIVER.half - 0.6));
  root.add(posts);
  // Light streaks on the water: the banks' lights, stretched by the ripples.
  const streakTex = streakTexture(THREE);
  const streakN = phone ? 60 : 180;
  const streakMat = new THREE.MeshBasicMaterial({ map: streakTex, color: 0xffc888, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const streaks = named(new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 1), streakMat, streakN), 'river-light-streaks');
  const streakSeeds = [];
  { const r = rng(91); for (let i = 0; i < streakN; i++) { const side = r() < 0.5 ? -1 : 1; const x = (r() - 0.5) * 2400; const len = 12 + r() * 26; streakSeeds.push({ x, side, len, ph: r() * 6 }); set(streaks, i, x, -3.0, RIVER.z + side * (RIVER.half - len / 2 - 1), 1 + r(), len, 1, 0, -Math.PI / 2); if (r() < 0.25) streaks.setColorAt(i, new THREE.Color(0x9fd2ff)); else streaks.setColorAt(i, new THREE.Color(0xffc888)); } }
  root.add(streaks);

  // --- roads: an avenue grid, lane markings, car light trails ---
  const GRID = 160; const ROAD_W = 16;
  for (let k = -12; k <= 12; k++) {
    // North-south avenues stop at the river (only the bridges cross it).
    for (const [len, cz] of [[4500 + RIVER.z - RIVER.half, (RIVER.z - RIVER.half - 4500) / 2], [4500 - RIVER.z - RIVER.half, (RIVER.z + RIVER.half + 4500) / 2]]) {
      const ns = named(new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, len, 1, 10), mats.asphalt), 'road');
      ns.rotation.x = -Math.PI / 2; ns.position.set(k * GRID, 0.03, cz); root.add(ns);
    }
    const z = k * GRID - 40;
    // In lengths, not one 9 km quad (kingdom-wet.js says why).
    if (!inRiver(z)) { const ew = named(new THREE.Mesh(new THREE.PlaneGeometry(9000, ROAD_W, 20, 1), mats.asphalt), 'road'); ew.rotation.x = -Math.PI / 2; ew.position.set(0, 0.03, z); root.add(ew); }
  }
  // Pavements: a 4 m strip of light concrete on both sides of every road,
  // 15 cm high (the kerb reads in the low sun), one instanced mesh (one draw
  // call). Under the asphalt at crossings, so junctions stay road.
  {
    const SW = 4; const strips = [];
    for (let k = -12; k <= 12; k++) {
      for (const [len, cz] of [[4500 + RIVER.z - RIVER.half, (RIVER.z - RIVER.half - 4500) / 2], [4500 - RIVER.z - RIVER.half, (RIVER.z + RIVER.half + 4500) / 2]]) {
        for (const side of [-1, 1]) strips.push([k * GRID + side * (ROAD_W / 2 + SW / 2), cz, SW, len]);
      }
      const z = k * GRID - 40;
      if (!inRiver(z)) for (const side of [-1, 1]) { const zz = z + side * (ROAD_W / 2 + SW / 2); if (!inRiver(zz)) strips.push([0, zz, 9000, SW]); }
    }
    const walks = named(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.15, 1), mats.sidewalk, strips.length), 'sidewalks');
    strips.forEach(([x, z, w, d], i) => set(walks, i, x, -0.05, z, w, 1, d));
    walks.instanceMatrix.needsUpdate = true;
    walks.receiveShadow = !!settings.shadows;
    root.add(walks);
  }
  // Road paint as the reel's (pg1_filler.lane_markings): on every road a
  // dashed centre line (3 m on, 6 m off) and solid edge lines 0.7 m in from
  // the kerb, 15 cm wide, a hair above the asphalt; one merged mesh (one draw
  // call), out to LANE_PAINT_R (less on a phone, where the fog takes it).
  const lanePaint = named(new THREE.Mesh(lanePaintGeometry(THREE, { radius: legacy ? 700 : phone ? 900 : 1600, grid: GRID, roadW: ROAD_W }), mats.lanePaint), 'lane-markings');
  lanePaint.receiveShadow = !!settings.shadows;
  root.add(lanePaint);
  // Far traffic on the roads beyond the simulated network (desktop: out to
  // 1.6 km; a phone's Medium: 1 km, no cabins, gaps 1.4x; Low: none).
  // The simulated network (kingdom-life.js createTraffic): 6 columns and 4 rows
  // each side of the river on a computer, 4 and 3 on a phone.
  const simCols = phone ? 4 : 6; const simRows = phone ? 3 : 4;
  const simRect = [simCols * GRID + ROAD_W, -(simRows * GRID + 40 + ROAD_W), RIVER.z + RIVER.half + simRows * GRID + ROAD_W];
  const farTraffic = legacy ? null : farTrafficMesh(THREE, farTrafficCars({ radius: phone ? 1000 : 1600, grid: GRID, roadW: ROAD_W, hide: simRect, spread: phone ? 1.4 : 1 }), { lean: phone || !!settings.leanTrees, hide: [...simRect, 0] });
  if (farTraffic) root.add(farTraffic);
  // --- the skyline ---
  const r = rng(7);
  const lots = [];
  const nearN = legacy ? 110 : phone ? 140 : 240; const midN = legacy ? 60 : phone ? 90 : 200; const farN = legacy ? 160 : phone ? 380 : 1300;
  const offRoad = (v, w, shift = 0) => { const m = ((((v + shift) % GRID) + GRID) % GRID); return m > ROAD_W / 2 + w / 2 + 2 && m < GRID - ROAD_W / 2 - w / 2 - 2; };
  // Parks and green squares (centre x, z, radius in m): the four first ones,
  // and more across the blocks so the city reads green from above.
  const parks = [[-240, -200, 60], [300, -360, 70], [-420, 260, 60], [480, 300, 55],
    [-80, -440, 58], [560, -120, 56], [-560, -120, 58], [-240, 440, 62], [240, 440, 58], [-400, -440, 60], [560, -440, 56], [-720, 280, 60], [720, 280, 58]];
  const inPark = (x, z, w) => parks.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < pr + w);
  const tryLot = (l) => {
    const big = Math.max(l.w, l.d);
    if (Math.hypot(l.x, l.z) < PLAZA_R + big * 0.8 + 8) return false;
    if (Math.abs(l.z - RIVER.z) < RIVER.half + big * 0.6 + 8) return false;
    if (!offRoad(l.x, l.w) || !offRoad(l.z, l.d, 40)) return false;
    if (l.x > 150 && l.x < 270 && l.z > 10 && l.z < RIVER.z) return false;
    if (inPark(l.x, l.z, big)) return false;
    if (inHeroCorridor(l.x, l.z, big * 0.6)) return false;
    // Never into the shopping centre or the retail parade (reserved first).
    if (reserved.some((q) => Math.abs(l.x - q.x) < (l.w + q.w) / 2 + 6 && Math.abs(l.z - q.z) < (l.d + q.d) / 2 + 6)) return false;
    lots.push({ seed: r() * 1000, ...l });
    if (l.kind) reserved.push(l);
    return true;
  };
  const reserved = [];
  // Street-level retail: a shopping centre (a broad, low block of shop
  // fronts with lit sign bands, awnings and a glass atrium on the roof) and
  // a parade of two-storey shop units along the next street. Same materials
  // as the rest of the skyline, so no new draw calls on a phone.
  let mall = null;
  for (const [mx, mz] of [[240, -120], [240, -280], [-400, -120], [400, -280]]) if (tryLot({ ring: 'near', kind: 'mall', x: mx, z: mz, w: 96, d: 64, h: 18, shape: 'box', style: STYLES.podium })) { mall = lots[lots.length - 1]; break; }
  const parade = [];
  for (let x = 340; x <= 452; x += 22) if (tryLot({ ring: 'near', kind: 'shop', x, z: -122, w: 18, d: 14, h: 8, shape: 'box', style: STYLES.podium })) parade.push(lots[lots.length - 1]);
  const pickShape = () => { const k = r(); return k < 0.32 ? 'box' : k < 0.48 ? 'round' : k < 0.62 ? 'taper' : k < 0.76 ? 'twist' : 'setback'; };
  for (let i = 0; i < nearN * 8 && lots.filter((l) => l.ring === 'near').length < nearN; i++) {
    const a = r() * Math.PI * 2; const d = 75 + Math.pow(r(), 0.8) * 430;
    const tall = Math.max(0.2, 1 - d / 600);
    tryLot({ ring: 'near', x: Math.sin(a) * d, z: -Math.cos(a) * d, w: 16 + r() * 16, d: 16 + r() * 16, h: Math.min(165, 40 + r() * 120 * tall), shape: pickShape(), style: r() < 0.82 ? STYLES.glass : STYLES.metal });
  }
  for (let i = 0; i < midN * 8 && lots.filter((l) => l.ring === 'mid').length < midN; i++) {
    const a = r() * Math.PI * 2; const d = 120 + r() * 700;
    tryLot({ ring: 'mid', x: Math.sin(a) * d, z: -Math.cos(a) * d, w: 18 + r() * 22, d: 18 + r() * 22, h: 20 + r() * 26, shape: 'box', style: r() < 0.5 ? STYLES.stone : STYLES.brick });
  }
  // Low-rise blocks along the river.
  for (let x = -1400; x <= 1400; x += 28) for (const side of [-1, 1]) {
    if (r() < 0.2 || Math.abs(x) < 40) continue;
    // Dublin's quays: Georgian brick terraces (four storeys, parapet) and stone mid-rises.
    const georgian = r() < 0.62;
    tryLot({ ring: 'river', x: x + (r() - 0.5) * 3, z: RIVER.z + side * (RIVER.half + 24 + r() * 4), w: georgian ? 22 + r() * 5 : 18 + r() * 6, d: 14 + r() * 4, h: georgian ? 14.4 + (r() < 0.3 ? 3.6 : 0) : 16 + r() * 10, shape: 'box', style: georgian ? STYLES.georgian : STYLES.stone });
  }
  for (let i = 0; i < farN * 4 && lots.filter((l) => l.ring === 'far').length < farN; i++) {
    const a = r() * Math.PI * 2; const d = 600 + Math.pow(r(), 0.7) * 2400;
    tryLot({ ring: 'far', x: Math.sin(a) * d, z: -Math.cos(a) * d, w: 18 + r() * 26, d: 18 + r() * 26, h: 12 + r() * (d < 1200 ? 70 : 40), shape: r() < 0.85 ? 'box' : 'round', style: r() < 0.6 ? STYLES.glass : r() < 0.5 ? STYLES.stone : STYLES.brick });
  }
  // Never into another tower: a near or mid-rise lot that overlaps an
  // earlier one is dropped (a twisted tower's corners swing out to half its
  // diagonal, so every lot is taken at that radius, podiums included; the
  // shops are placed by the reserve). Done after placement so the rest of the
  // skyline keeps its layout (the reel's skyline, cycles-reel/nov24-render).
  {
    const rad = (q) => Math.hypot(q.w, q.d) * (q.ring === 'near' && q.h > 70 ? 1.35 : 1) / 2;
    const tower = (q) => (q.ring === 'near' || q.ring === 'mid') && !q.kind;
    const kept = [];
    for (const l of lots) if (!tower(l) || !kept.some((q) => tower(q) && Math.hypot(l.x - q.x, l.z - q.z) < rad(l) + rad(q) + 4)) kept.push(l);
    lots.length = 0; lots.push(...kept.filter((l) => legacy || !inPlace(l.x, l.z, Math.hypot(l.w, l.d) * 0.7 + 3) || l.kind === 'mall'));
  }
  const geos = {
    box: (() => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })(),
    round: (() => { const g = new THREE.CylinderGeometry(0.5, 0.5, 1, legacy ? 8 : phone ? 12 : 24, 1, legacy); g.translate(0, 0.5, 0); return g; })(),
    taper: (() => { const g = new THREE.CylinderGeometry(0.4, 0.62, 1, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, 0.5, 0); return g; })(),
    twist: twistedBox(THREE),
    crown: wedge(THREE)
  };
  const parts = { box: [], round: [], taper: [], twist: [], crown: [] };
  // Each part's facade seed counts its kind's parts as the reel's skyline
  // did (a former stacked "setback" lot took three box seeds), so every
  // building keeps the seed, and so the look, it has in the reel.
  const seq = { box: 0, round: 0, taper: 0, twist: 0, crown: 0 };
  const detail = { podiums: [], lots: [] };
  const roofSpots = [];
  for (const l of lots) {
    const ry = l.kind === 'mall' && !legacy ? 0 : (l.seed % 1) * 0.3; // the shopping centre squarely behind its doors
    const add = (kind, x, y, z, w, h, d, extra = {}, skip = 0) => { const part = { x, y, z, w, h, d, ry, seed: l.seed + seq[kind] * 0.01, style: l.style, ...extra }; part.aSeed = Math.floor(part.seed * 100) % 997; parts[kind].push(part); seq[kind] += 1 + skip; const f = footprint(w, d, ry, kind); obstacles.push({ x, z, hw: f.hw, hd: f.hd, top: y + h }); return part; };
    // A podium at street level under the tall ones.
    let base = 0;
    if (l.ring === 'near' && l.h > 70) { add('box', l.x, 0, l.z, l.w * 1.35, 9, l.d * 1.35, { style: STYLES.podium }); base = 9; detail.podiums.push({ x: l.x, z: l.z, w: l.w * 1.35, d: l.d * 1.35, ry }); }
    // The shopping centre and the shop units: shop fronts all round, awnings, and the centre's glass atrium.
    if (l.kind) { detail.podiums.push({ x: l.x, z: l.z, w: l.w, d: l.d, ry, kind: l.kind }); if (l.kind === 'mall') add('box', l.x, l.h, l.z, l.w * 0.45, 7, l.d * 0.4, { style: STYLES.glass }); }
    if (l.ring === 'near' || l.ring === 'mid' || l.ring === 'river') detail.lots.push(l);
    const h = l.h - base;
    // No stacked tiers: a "setback" lot rises straight as one box (it keeps
    // the three seeds its tiers had). A glass or metal box tower over 80 m
    // takes one slender setback on 30% of them, as the reel (kingdom-look.js
    // reelSetback): its top 16%, inset 7% each side.
    let inset = 1;
    if (l.shape === 'setback' || l.shape === 'box') {
      const b = add('box', l.x, base, l.z, l.w, h, l.d, {}, l.shape === 'setback' ? 2 : 0);
      if (reelSetback({ kind: 'box', x: b.x, z: b.z, h: b.h, seed: b.aSeed, style: b.style })) {
        inset = 1 - 2 * SETBACK.inset; b.h = h * (1 - SETBACK.topFrac);
        const tp = { ...b, y: base + b.h, h: h * SETBACK.topFrac, w: l.w * inset, d: l.d * inset, setbackTop: true };
        parts.box.push(tp); l.setback = true;
      }
    } else if (l.shape === 'twist') {
      // Twisted on a square plan: scaled unevenly, a twist shears into broken-looking slabs.
      const side = Math.min(l.w, l.d); add('twist', l.x, base, l.z, side, h, side);
    } else add(l.shape, l.x, base, l.z, l.w, h, l.d);
    const top = l.h;
    if (l.ring === 'near' && (l.shape === 'box' || l.shape === 'setback') && r() < 0.35) { const cw = l.w * inset; const cr = { x: l.x, y: top, z: l.z, w: cw, h: 10 + r() * 10, d: l.d * inset, ry, seed: l.seed + 9, style: STYLES.glass }; cr.aSeed = Math.floor(cr.seed * 100) % 997; parts.crown.push(cr); const f = footprint(cr.w, cr.d, ry); obstacles.push({ x: cr.x, z: cr.z, hw: f.hw, hd: f.hd, top: cr.y + cr.h }); }
    if (top > 55 || l.ring === 'mid') roofSpots.push({ x: l.x, y: top, z: l.z, h: top, w: Math.min(l.w, l.d) * inset * (l.shape === 'taper' ? 0.5 : 0.8), ring: l.ring });
  }
  for (const [kind, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const geo = geos[kind].clone();
    const seeds = new Float32Array(list.length); const styles = new Float32Array(list.length); const crowns = new Float32Array(list.length);
    const mesh = named(new THREE.InstancedMesh(geo, facade, list.length), `skyline-${kind}`);
    list.forEach((b, i) => {
      set(mesh, i, b.x, b.y, b.z, b.w, b.h, b.d, b.ry); seeds[i] = b.aSeed; styles[i] = b.style;
      // The crown LED band (the reel's _crown), from the whole tower's height;
      // on a setback tower it rings the top tier.
      if (kind === 'crown' || b.setbackTop) return;
      const topTier = list[i + 1] && list[i + 1].setbackTop ? list[i + 1] : null;
      const band = reelCrown({ kind, x: b.x, z: b.z, h: b.h + (topTier ? topTier.h : 0), seed: b.aSeed, style: b.style });
      if (topTier) crowns[i + 1] = band; else crowns[i] = band;
    });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(styles, 1));
    geo.setAttribute('aCrown', new THREE.InstancedBufferAttribute(crowns, 1));
    mesh.castShadow = !!settings.shadows; mesh.receiveShadow = !!settings.shadows;
    root.add(mesh);
  }
  // Rooftops: plant, antennas, helipads, red aircraft lights on the tallest.
  roofSpots.sort((a, b) => b.h - a.h);
  const tall = roofSpots.filter((s) => s.ring !== 'mid').slice(0, phone ? 40 : 90);
  const plantSpots = roofSpots.slice(0, phone ? 120 : 320);
  const plant = named(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.steelDark, plantSpots.length * 2), 'rooftop-plant');
  plantSpots.forEach((t, i) => { set(plant, i * 2, t.x - t.w * 0.18, t.y + 1.6, t.z + t.w * 0.12, t.w * 0.3, 3.2, t.w * 0.22); set(plant, i * 2 + 1, t.x + t.w * 0.2, t.y + 1, t.z - t.w * 0.15, t.w * 0.18, 2, t.w * 0.3); });
  root.add(plant);
  const antennas = named(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 14, 6), mats.steel, tall.length), 'rooftop-antennas');
  const roofLights = named(new THREE.InstancedMesh(new THREE.SphereGeometry(0.8, 8, 6), mats.aircraft, tall.length), 'aircraft-lights');
  tall.forEach((t, i) => { set(antennas, i, t.x + t.w * 0.25, t.y + 7, t.z); set(roofLights, i, t.x + t.w * 0.25, t.y + 14.6, t.z); });
  const pads = tall.filter((_, i) => i % 3 === 1);
  const padMesh = named(new THREE.InstancedMesh(new THREE.RingGeometry(4, 4.6, 32), mats.led, Math.max(1, pads.length)), 'helipads');
  padMesh.count = pads.length;
  pads.forEach((t, i) => set(padMesh, i, t.x - t.w * 0.15, t.y + 0.25, t.z, 1, 1, 1, 0, -Math.PI / 2));
  root.add(antennas); root.add(roofLights); root.add(padMesh);
  if (brand && pads[0]) {
    const tex = new THREE.CanvasTexture(brandCanvas(brand, 128)); tex.colorSpace = THREE.SRGBColorSpace;
    const hp = named(new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })), 'pg1-emblem-helipad');
    hp.rotation.x = -Math.PI / 2; hp.position.set(pads[0].x - pads[0].w * 0.15, pads[0].y + 0.3, pads[0].z); root.add(hp);
  }

  // --- facade and roof detail, all instanced (not on Legacy phone) ---
  if (!legacy) {
    const dr = rng(23);
    // A point given relative to a lot's centre, turned with the building.
    const turn = (l, lx, lz, ry) => ({ x: l.x + lx * Math.cos(ry) + lz * Math.sin(ry), z: l.z - lx * Math.sin(ry) + lz * Math.cos(ry), ry });
    const awnings = []; const canopies = []; const fins = []; const balconies = []; const tanks = []; const gardens = []; const rails = [];
    for (const p of detail.podiums) {
      // Awnings over the shop fronts on two sides, an entrance canopy in front.
      for (const side of [-1, 1]) for (let k = -1; k <= 1; k++) awnings.push({ ...turn(p, k * p.w * 0.3, side * (p.d / 2 + 1.2), p.ry), side, w: p.w * 0.24, c: dr() });
      canopies.push({ ...turn(p, 0, p.d / 2 + 2.6, p.ry), w: Math.min(10, p.w * 0.4) });
    }
    for (const l of detail.lots) {
      const lry = (l.seed % 1) * 0.3;
      const glassTower = l.style === STYLES.glass && l.ring === 'near' && l.shape !== 'round' && l.shape !== 'twist';
      if (glassTower && dr() < 0.45) {
        // Vertical fins on the street faces, every 3 m.
        const n = Math.floor(l.w / 3);
        for (let i = 0; i <= n; i++) for (const side of [-1, 1]) fins.push({ ...turn(l, -l.w / 2 + i * (l.w / n), side * (l.d / 2 + 0.25), lry), h: Math.min(l.h, 160) * (l.setback ? 1 - SETBACK.topFrac : 1) });
      }
      if ((l.style === STYLES.brick || l.style === STYLES.stone || (l.style === STYLES.glass && l.ring === 'mid')) && l.ring !== 'river' && dr() < 0.55) {
        // Balconies on the residential blocks: a slab and a glass rail per bay and floor.
        const floors = Math.min(10, Math.floor(l.h / 3.4) - 1); const bays = Math.max(1, Math.floor(l.w / 6.4));
        for (let f = 1; f <= floors; f++) for (let b = 0; b < bays; b++) if (dr() < 0.8) balconies.push({ ...turn(l, -l.w / 2 + (b + 0.5) * (l.w / bays), l.d / 2 + 0.65, lry), y: f * 3.4 });
      }
      if (l.ring !== 'far') {
        if ((l.style === STYLES.brick || l.style === STYLES.stone || l.style === STYLES.georgian) && dr() < 0.45) tanks.push({ ...turn(l, (dr() - 0.5) * l.w * 0.5, (dr() - 0.5) * l.d * 0.5, lry), y: l.h });
        if (dr() < 0.22 && l.h < 60) { gardens.push({ x: l.x, y: l.h, z: l.z, w: l.w * 0.7, d: l.d * 0.6, ry: lry }); rails.push({ x: l.x, y: l.h, z: l.z, w: l.w, d: l.d, ry: lry }); }
      }
    }
    const awnMat = std(0xffffff, { roughness: 0.85 });
    const awnGeo = new THREE.BoxGeometry(1, 0.12, 2.2); awnGeo.rotateX(0.32); awnGeo.translate(0, 4.2, 0);
    const awn = named(new THREE.InstancedMesh(awnGeo, awnMat, Math.max(1, awnings.length)), 'shop-awnings');
    const awnCols = [0x1c3b2f, 0x2f4a6b, 0x6b3a2a, 0x3a3f46, 0xe8dcc0];
    awnings.forEach((a, i) => { set(awn, i, a.x, 0, a.z, a.w, 1, 1, a.ry + (a.side > 0 ? 0 : Math.PI)); awn.setColorAt(i, new THREE.Color(awnCols[Math.floor(a.c * awnCols.length)])); });
    awn.count = awnings.length;
    const canGeo = new THREE.BoxGeometry(1, 0.3, 3.5); canGeo.translate(0, 4.6, 0);
    const can = named(new THREE.InstancedMesh(canGeo, mats.steel, Math.max(1, canopies.length)), 'entrance-canopies');
    canopies.forEach((c, i) => set(can, i, c.x, 0, c.z, c.w, 1, 1, c.ry)); can.count = canopies.length;
    const finGeo = new THREE.BoxGeometry(0.18, 1, 0.5); finGeo.translate(0, 0.5, 0);
    const fin = named(new THREE.InstancedMesh(finGeo, mats.steel, Math.max(1, fins.length)), 'facade-fins');
    fins.forEach((f, i) => set(fin, i, f.x, 9, f.z, 1, f.h - 9, 1, f.ry)); fin.count = fins.length;
    const balGeo = new THREE.BoxGeometry(2.6, 0.18, 1.3);
    const bal = named(new THREE.InstancedMesh(balGeo, mats.concrete, Math.max(1, balconies.length)), 'balconies');
    const balRailGeo = new THREE.BoxGeometry(2.6, 1.0, 0.05); balRailGeo.translate(0, 0.55, 0.62);
    const balRail = named(new THREE.InstancedMesh(balRailGeo, mats.glass, Math.max(1, balconies.length)), 'balcony-rails');
    balconies.forEach((b, i) => { set(bal, i, b.x, b.y, b.z, 1, 1, 1, b.ry); set(balRail, i, b.x, b.y, b.z, 1, 1, 1, b.ry); }); bal.count = balRail.count = balconies.length;
    const tankGeo = new THREE.CylinderGeometry(1.6, 1.6, 3, 10); tankGeo.translate(0, 1.5 + 2.2, 0);
    const tankLegGeo = new THREE.BoxGeometry(2.6, 2.2, 2.6); tankLegGeo.translate(0, 1.1, 0);
    const tank = named(new THREE.InstancedMesh(tankGeo, std(0x6b5a45, { roughness: 0.9 }), Math.max(1, tanks.length)), 'rooftop-water-tanks');
    const tankLeg = named(new THREE.InstancedMesh(tankLegGeo, mats.steelDark, Math.max(1, tanks.length)), 'rooftop-water-tank-stands');
    tanks.forEach((t, i) => { set(tank, i, t.x, t.y, t.z); set(tankLeg, i, t.x, t.y, t.z, 0.4, 1, 0.4); }); tank.count = tankLeg.count = tanks.length;
    const gardenGeo = new THREE.BoxGeometry(1, 0.6, 1); gardenGeo.translate(0, 0.3, 0);
    const garden = named(new THREE.InstancedMesh(gardenGeo, mats.grass, Math.max(1, gardens.length)), 'roof-gardens');
    gardens.forEach((g, i) => set(garden, i, g.x, g.y, g.z, g.w, 1, g.d, g.ry)); garden.count = gardens.length;
    const railGeo = new THREE.BoxGeometry(1, 1.1, 1); railGeo.translate(0, 0.55, 0); { const ix = Array.from(railGeo.index.array); ix.splice(12, 12); railGeo.setIndex(ix); railGeo.clearGroups(); } // four glass sides: a floor pane lay exactly on the roof and flickered across it
    const railMat = new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.BackSide });
    const rail = named(new THREE.InstancedMesh(railGeo, railMat, Math.max(1, rails.length)), 'roof-terrace-rails');
    rails.forEach((g, i) => set(rail, i, g.x, g.y, g.z, g.w, 1, g.d, g.ry)); rail.count = rails.length;
    for (const m of [awn, can, fin, bal, balRail, tank, tankLeg, garden, rail]) { m.castShadow = !!settings.shadows && m !== rail; m.receiveShadow = !!settings.shadows; root.add(m); }
  }

  // --- parks and trees ---
  // All the parks in one instanced mesh (one draw call however many there are).
  // Each fills its own block between the pavements, as a city square does.
  const greens = [];
  for (const [px, pz] of parks) { const i = Math.floor(px / GRID); const j = Math.floor((pz + 40) / GRID); if (greens.some((g) => g.i === i && g.j === j)) continue;
    let z0 = j * GRID - 40 + 12; let z1 = (j + 1) * GRID - 40 - 12; if (z0 < RIVER.z && z1 > RIVER.z - RIVER.half - 16) z1 = RIVER.z - RIVER.half - 16; if (z0 >= RIVER.z - RIVER.half - 16 && z0 < RIVER.z + RIVER.half + 16) z0 = RIVER.z + RIVER.half + 16;
    greens.push({ i, j, x: (i + 0.5) * GRID, z: (z0 + z1) / 2, w: GRID - 24, d: z1 - z0 }); }
  { const g = named(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mats.grass, greens.length), 'parks');
    greens.forEach((q, i) => set(g, i, q.x, 0.05, q.z, q.w, 1, q.d)); g.instanceMatrix.needsUpdate = true;
    const paths = named(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mats.sidewalk, greens.length * 2 + 1), 'park-paths');
    set(paths, greens.length * 2, 0, 0.09, RIVER.z - RIVER.half - 11, 560, 1, 4.6); // the rovers' lane, so they never drive on the grass
    greens.forEach((q, i) => { const L = Math.hypot(q.w, q.d); const a = Math.atan2(q.d, q.w); set(paths, i * 2, q.x, 0.09, q.z, L, 1, 3.2, a); set(paths, i * 2 + 1, q.x, 0.09, q.z, L, 1, 3.2, -a); });
    paths.instanceMatrix.needsUpdate = true; paths.receiveShadow = !!settings.shadows; root.add(paths); g.receiveShadow = !!settings.shadows; root.add(g); }
  // Green verges on both river banks, 16 m wide, under the roads that meet the
  // embankment (one instanced mesh, one draw call).
  { const v = named(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mats.verge, 2), 'river-verges');
    [-1, 1].forEach((side, i) => set(v, i, 0, 0.02, RIVER.z + side * (RIVER.half + 8), 3000, 1, 16)); v.instanceMatrix.needsUpdate = true; v.receiveShadow = !!settings.shadows; root.add(v); }
  // The squares, the airport and the shopping centre's front (kingdom-places.js): their buildings, and no trees or blocks on their ground.
  if (!legacy) for (const b of placeBoxes()) obstacles.push(b);
  const treeSpots = [];
  { const tr = rng(17); const clear = (x, z) => !obstacles.some((o) => Math.abs(x - o.x) < o.hw + 3 && Math.abs(z - o.z) < o.hd + 3);
    for (const q of greens) for (let i = 0; i < (phone ? 16 : 32); i++) { const x = q.x + (tr() - 0.5) * (q.w - 8); const z = q.z + (tr() - 0.5) * (q.d - 8); const onPath = Math.abs(Math.abs((x - q.x) / q.w) - Math.abs((z - q.z) / q.d)) * Math.min(q.w, q.d) < 4; if (!onPath && clear(x, z)) treeSpots.push([x, z]); }
    // Trees in the courts behind the buildings.
    if (!legacy) for (let i = -5; i < 5; i++) for (let j = -4; j < 5; j++) { if (greens.some((g) => g.i === i && g.j === j) || blockKind(i, j) === 2) continue;
      for (let k = 0; k < (phone ? 5 : 9); k++) { const x = (i + 0.5) * GRID + (tr() - 0.5) * 80; const z = (j + 0.5) * GRID - 40 + (tr() - 0.5) * 80; if (Math.abs(z - RIVER.z) < RIVER.half + 20 || Math.hypot(x, z) < PLAZA_R + 14 || !clear(x, z)) continue; treeSpots.push([x, z]); } }
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; treeSpots.push([Math.cos(a) * (PLAZA_R - 6), Math.sin(a) * (PLAZA_R - 6)]); }
    for (let x = -600; x <= 600; x += 22) for (const side of [-1, 1]) if (tr() < 0.8) treeSpots.push([x, RIVER.z + side * (RIVER.half + 6)]);
    // Street trees on the pavements of the avenues and streets around the
    // tower (none at junctions or on the plaza), fewer on the phone tiers.
    const step = legacy ? 0 : phone ? 30 : 20; const reach = 720;
    const nearJunction = (v, off) => { const m = ((((v + off) % GRID) + GRID) % GRID); return m < ROAD_W / 2 + 6 || m > GRID - ROAD_W / 2 - 6; };
    if (step) {
      for (const ax of [-320, -160, 160, 320]) for (let z = -reach; z <= reach; z += step) for (const side of [-1, 1]) {
        if (Math.abs(z - RIVER.z) < RIVER.half + 4 || nearJunction(z, 40)) continue;
        if (tr() < 0.85) treeSpots.push([ax + side * 9.5, z]);
      }
      for (const sz of [-200, -40, 280, 440]) for (let x = -reach; x <= reach; x += step) for (const side of [-1, 1]) {
        const z = sz + side * 9.5;
        if (Math.abs(z - RIVER.z) < RIVER.half + 4 || nearJunction(x, 0) || Math.hypot(x, z) < PLAZA_R + 12) continue;
        if (tr() < 0.85) treeSpots.push([x, z]);
      }
    } }
  if (!legacy) { const keep = treeSpots.filter(([x, z]) => !inPlace(x, z, 2.5)); treeSpots.length = 0; treeSpots.push(...keep); }
  const trunks = named(new THREE.InstancedMesh(settings.leanCity ? new THREE.CylinderGeometry(0.25, 0.35, 3, 5, 1, true) : new THREE.CylinderGeometry(0.25, 0.35, 3, 6), mats.trunk, treeSpots.length), 'tree-trunks');
  // The crowns sway with the real wind (a vertex offset, no extra draw call).
  mats.leaf.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, leafWind);
    // Leaves: light and dark tufts, and a ragged edge instead of a cut gem.
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uSnow;\nvarying vec3 vPgL;
float pgL(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 n = vec4(0.0, 1.0, 57.0, 58.0) + dot(i, vec3(1.0, 57.0, 113.0));
  vec4 a = fract(sin(n) * 43758.5453); vec4 b = fract(sin(n + 113.0) * 43758.5453); vec4 c = mix(a, b, f.z); vec2 d = mix(c.xz, c.yw, f.x); return mix(d.x, d.y, f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float aw = fwidth(vPgL.x) + fwidth(vPgL.y); float near = 1.0 - smoothstep(0.35, 1.4, aw); float n = pgL(vPgL * 2.4) * 0.65 + mix(0.5, pgL(vPgL * 8.0), 1.0 - smoothstep(0.12, 0.4, aw)) * 0.35;
        float rim = abs(dot(normalize(vNormal), normalize(vViewPosition))); ${phone || settings.coarse ? '' : 'if (near > 0.3 && n > 0.35 + rim * 1.4) discard;'}
        diffuseColor.rgb *= mix(1.0, 0.45 + 1.15 * n, near) * (0.78 + 0.2 * clamp(vPgL.y, -2.0, 2.0)) * vec3(1.15, 1.25, 0.95);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), uSnow * smoothstep(0.1, 1.4, vPgL.y + n)); }`);
    sh.vertexShader = 'uniform float uTime;\nuniform float uWind;\nvarying vec3 vPgL;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vPgL = position;
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
        float sway = (0.08 + uWind * 0.9) * (position.y + 2.2) * 0.25;
        transformed.x += sin(uTime * (1.3 + uWind * 1.6) + ph) * sway;
        transformed.z += cos(uTime * (1.1 + uWind * 1.4) + ph * 1.3) * sway * 0.6;
      #endif`);
  };
  mats.leaf.customProgramCacheKey = () => 'pg1-leaf-wind';
  // Crowns: on the desktop tiers, a clump of three rounded masses (an oval
  // canopy, not a gem); on the phone tiers the single low crown. Each tree
  // takes its own shade of green and size, so a row never looks stamped out.
  const richTrees = !phone && !settings.leanCity && !settings.leanTrees;
  const crownGeo = (() => {
    if (legacy) return new THREE.IcosahedronGeometry(2.2, 0);
    if (!richTrees) { // One rounded, uneven crown (80 triangles), smooth-shaded.
      const g = new THREE.IcosahedronGeometry(2.2, 1); const p = g.attributes.position; const n = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 2.2; const y = p.getY(i) / 2.2; const z = p.getZ(i) / 2.2; // Six boughs push the crown out, with hollows between: a canopy, never a ball.
        let bough = 0; for (const [bx, by, bz] of [[0.2, 0.97, 0.1], [0.92, 0.2, 0.33], [-0.55, 0.35, 0.76], [-0.8, 0.1, -0.6], [0.35, 0.3, -0.89], [0.1, -0.35, 0.93]]) bough = Math.max(bough, x * bx + y * by + z * bz);
        const k = 0.5 + 0.62 * bough * bough + 0.08 * Math.sin(x * 9.1 + y * 7.3 + 1) * Math.cos(z * 8.7); p.setXYZ(i, x * 2.35 * k, y * (y < 0 ? 1.7 : 2.6) * k, z * 2.35 * k); n.set([x, y * 0.9 + 0.1, z], i * 3); }
      g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); return g;
    }
    const lumps = [[0, 0.2, 0, 1.9], [-0.95, -0.35, 0.45, 1.45], [0.9, -0.25, -0.4, 1.5], [0.15, -0.4, 0.95, 1.3]].map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return g.toNonIndexed(); });
    const total = lumps.reduce((a, g) => a + g.attributes.position.count, 0); const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) { const arr = new Float32Array(total * 3); let o = 0; for (const g of lumps) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; } out.setAttribute(name, new THREE.BufferAttribute(arr, 3)); }
    lumps.forEach((g) => g.dispose()); out.computeBoundingSphere(); return out;
  })();
  const crowns = named(new THREE.InstancedMesh(crownGeo, mats.leaf, treeSpots.length), 'tree-crowns');
  { const tc = rng(29); const shade = new THREE.Color();
    treeSpots.forEach(([x, z], i) => { const s = 0.82 + tc() * 0.4; set(trunks, i, x, 1.5 * s, z, 1, s, 1, 0); set(crowns, i, x, 4.4 * s, z, s, s * (1.05 + tc() * 0.2), s, i);
      if (!legacy) crowns.setColorAt(i, shade.setRGB(0.78 + tc() * 0.4, 0.85 + tc() * 0.3, 0.7 + tc() * 0.35)); }); }
  crowns.castShadow = !!settings.shadows; root.add(trunks); root.add(crowns);

  // --- the PG1 Tower ---
  const keep = named(new THREE.Group(), 'pg1-tower');
  // The podium: on the desktop tiers a lit glass lobby between stone bands
  // (at eye level the plain dark steel read as a black wall); the phone tiers
  // keep one plain material (one draw call).
  const podiumMats = (() => {
    if (phone) return mats.steelDark;
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 64; const g = cv.getContext('2d');
    g.fillStyle = '#8f949b'; g.fillRect(0, 0, 1024, 64); g.fillStyle = '#1e2933'; g.fillRect(0, 12, 1024, 44);
    g.fillStyle = '#c9ccd1'; for (let x = 0; x < 1024; x += 32) g.fillRect(x, 12, 3, 44); g.fillRect(0, 12, 1024, 2); g.fillRect(0, 54, 1024, 2);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    const ecv = document.createElement('canvas'); ecv.width = 1024; ecv.height = 64; const e = ecv.getContext('2d'); e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 64);
    e.fillStyle = '#6b5a3c'; for (let x = 3; x < 1024; x += 32) e.fillRect(x, 16, 29, 38);
    const emissiveMap = new THREE.CanvasTexture(ecv); emissiveMap.colorSpace = THREE.SRGBColorSpace;
    const side = new THREE.MeshStandardMaterial({ color: 0xffffff, map, emissive: 0xffffff, emissiveMap, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.2 });
    const top = std(0x7d838b, { roughness: 0.6, metalness: 0.15 });
    return [side, top, top];
  })();
  const podium = named(new THREE.Mesh(new THREE.CylinderGeometry(30, 32, PODIUM_H, 6), podiumMats), 'tower-podium'); podium.position.y = PODIUM_H / 2; podium.rotation.y = Math.PI / 6; keep.add(podium);
  const spireGeo = new THREE.CylinderGeometry(2.2, 24, SPIRE_H, 6, 1, true); spireGeo.translate(0, SPIRE_H / 2, 0);
  spireGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array([777]), 1));
  spireGeo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(new Float32Array([STYLES.glass]), 1));
  const spire = named(new THREE.InstancedMesh(spireGeo, facade, 1), 'tower-spire');
  set(spire, 0, 0, PODIUM_H, 0, 1, 1, 1, Math.PI / 6);
  keep.add(spire);
  obstacles.push({ x: 0, z: 0, hw: 30, hd: 30, top: PODIUM_H + 60, pg1: true }, { x: 0, z: 0, hw: 20, hd: 20, top: PODIUM_H + 120, pg1: true }, { x: 0, z: 0, hw: 12, hd: 12, top: TOWER_TOP, pg1: true });
  const radiusAt = (y) => 24 - (24 - 2.2) * ((y - PODIUM_H) / SPIRE_H);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a) * 24, PODIUM_H, Math.sin(a) * 24); const p1 = new THREE.Vector3(Math.cos(a) * 2.2, PODIUM_H + SPIRE_H, Math.sin(a) * 2.2);
    // One edge is PG1's gold accent line, lit.
    const edge = named(new THREE.Mesh(new THREE.CylinderGeometry(k === 1 ? 0.4 : 0.3, k === 1 ? 0.55 : 0.45, p0.distanceTo(p1), 6), k === 1 ? mats.goldGlow : mats.steel), k === 1 ? 'tower-gold-accent' : 'tower-edge');
    edge.position.copy(p0).add(p1).multiplyScalar(0.5); edge.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
    keep.add(edge);
  }
  // The lit crown: rings of light near the top.
  for (const [y, rr] of [[PODIUM_H + SPIRE_H - 18, 1], [PODIUM_H + SPIRE_H - 10, 0.8], [PODIUM_H + SPIRE_H - 3, 0.6]]) {
    const ring = named(new THREE.Mesh(new THREE.TorusGeometry(radiusAt(y) * rr + 0.5, 0.22, 6, 36), mats.goldGlow), 'tower-crown-lights'); ring.rotation.x = Math.PI / 2; ring.position.y = y; keep.add(ring);
  }
  const tipY = PODIUM_H + SPIRE_H + 12;
  const mast = named(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.6, 22, 6), mats.steel), 'tower-mast'); mast.position.y = tipY - 11; keep.add(mast);
  const beaconMat = new THREE.MeshBasicMaterial({ color: GOLD });
  // The beacon at the tip: a lamp (the reel's 0.45 of the old 4.4 m ball, which read as a white ball close up).
  const tip = named(new THREE.Mesh(new THREE.SphereGeometry(1.0, 16, 12), beaconMat), 'tower-beacon'); tip.position.y = tipY; keep.add(tip);
  const tipHalo = named(new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })), 'tower-beacon-halo'); tipHalo.position.y = tipY; keep.add(tipHalo);
  // PG1's emblem, from the brand asset (kingdom-emblem.js): a large 3D
  // shield on the crown facing east (the hero shot) and south, a hologram
  // above the beacon at night, and the shield projected softly on the glass.
  const emblemY = PODIUM_H + SPIRE_H - 36;
  const emblems3d = [];
  let hologram = null; let emblemGlow = null;
  const brandTex = brand ? new THREE.CanvasTexture(brandCanvas(brand, 256)) : null;
  if (brandTex) brandTex.colorSpace = THREE.SRGBColorSpace;
  if (brand) {
    // One emblem, high on the crown, facing the hero camera (HERO_BEARING).
    const e = buildEmblem(THREE, brand, { height: 28, phone });
    e.group.name = 'pg1-emblem-crown';
    const dx = Math.cos(HERO_BEARING); const dz = Math.sin(HERO_BEARING);
    const off = radiusAt(emblemY) + 1.6;
    e.group.position.set(dx * off, emblemY, dz * off);
    e.group.rotation.y = Math.atan2(dx, dz);
    keep.add(e.group);
    emblems3d.push(e);
    // A soft glow behind it (seen as bloom on Balanced and Cinematic, and on Phone too).
    const glowTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,214,90,0.9)'); gr.addColorStop(1, 'rgba(255,214,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    emblemGlow = named(new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false })), 'pg1-emblem-glow');
    emblemGlow.scale.setScalar(52); emblemGlow.position.set(dx * (off - 1), emblemY, dz * (off - 1));
    keep.add(emblemGlow);
    hologram = buildHologram(THREE, brand, { height: 24 });
    hologram.mesh.position.y = PODIUM_H + SPIRE_H + 40;
    hologram.mesh.visible = false; // shown only while an event pulses it: at rest it read as a second shield
    keep.add(hologram.mesh);
  }
  const deckR = radiusAt(DECK_Y) + 5;
  const deck = named(new THREE.Mesh(new THREE.CylinderGeometry(deckR, deckR - 1.5, 3, 6), new THREE.MeshStandardMaterial({ color: 0x2a4a68, roughness: 0.08, metalness: 0.6, emissive: 0x6fd8ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.88 })), 'command-deck');
  deck.position.y = DECK_Y; deck.rotation.y = Math.PI / 6; keep.add(deck);
  const deckRing = named(new THREE.Mesh(new THREE.TorusGeometry(deckR + 0.2, 0.2, 6, 60), mats.led), 'command-deck-ring'); deckRing.rotation.x = Math.PI / 2; deckRing.position.y = DECK_Y + 1.6; keep.add(deckRing);
  const ringY = DECK_Y - 9; const er = radiusAt(ringY) + 1.4;
  const emblems = named(new THREE.Group(), 'emblem-ring'); emblems.position.y = ringY; keep.add(emblems);
  const sealColors = { bronze: 0xcd7f32, silver: 0xd8dde3, gold: GOLD, platinum: 0xe5f4ff };
  const sealMedal = named(new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.4, 28), new THREE.MeshStandardMaterial({ color: 0xcd7f32, metalness: 0.9, roughness: 0.3, emissive: 0xcd7f32, emissiveIntensity: 0.35 })), 'emblem-seal-tier');
  sealMedal.rotation.x = Math.PI / 2; sealMedal.position.set(0, 0, er); sealMedal.visible = false; emblems.add(sealMedal);
  const keyMat = new THREE.MeshBasicMaterial({ color: 0x6fd8ff });
  const key = named(new THREE.Group(), 'emblem-passkey');
  key.add(named(new THREE.Mesh(new THREE.TorusGeometry(1, 0.26, 8, 20), keyMat), 'emblem-passkey-bow'));
  const shaft = named(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.4, 0.3), keyMat), 'emblem-passkey-shaft'); shaft.position.x = 2.2; key.add(shaft);
  const bit = named(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.3), keyMat), 'emblem-passkey-bit'); bit.position.set(3.2, -0.6, 0); key.add(bit);
  key.position.set(er * 0.72, 0, er * 0.72); key.rotation.y = Math.PI / 4; key.visible = false; emblems.add(key);
  const edSeal = named(new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.26, 8, 36), new THREE.MeshBasicMaterial({ color: 0xf5f7fa })), 'emblem-ed25519'); edSeal.position.set(-er * 0.72, 0, er * 0.72); edSeal.rotation.y = -Math.PI / 4; edSeal.visible = false; emblems.add(edSeal);
  const vaultDoors = [];
  for (let k = 0; k < 2; k++) {
    const d = named(new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 6), k ? mats.steelDark : mats.steel), k ? 'vault-second-door' : 'vault-door');
    d.position.set(k ? 26.2 : 27.4, 3.5, 0);
    d.userData = k ? { axis: 'x', up: 26.2, down: 28.4, goal: 26.2 } : { up: 3.5, down: 3.5, goal: 3.5 };
    d.visible = false;
    keep.add(d); vaultDoors.push(d);
  }
  root.add(shadowed(keep));

  // --- the plaza: the Seal Forge and the Preflight Array ---
  const forge = named(new THREE.Group(), 'seal-forge');
  forge.add(named(new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 2, 16), mats.steelDark), 'seal-forge-base'));
  const sealMat = new THREE.MeshStandardMaterial({ color: 0x1b2b3a, emissive: 0x7cc4ff, emissiveIntensity: 0.25, roughness: 0.3, metalness: 0.6 });
  const sealRing = named(new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.2, 10, 48), sealMat), 'seal-forge-ring'); sealRing.rotation.x = -Math.PI / 2; sealRing.position.y = 2.4; forge.add(sealRing);
  forge.position.set(-40, 0, 24);
  root.add(shadowed(forge));
  const preflight = [];
  for (let k = 0; k < 6; k++) {
    const p = at((k / 6) * Math.PI * 2 + Math.PI / 6, 44);
    const pyl = named(new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 6, 8), mats.steelDark), 'preflight-pylon'); pyl.position.set(p.x, 3, p.z); root.add(pyl);
    const capMat = new THREE.MeshBasicMaterial({ color: 0x3a3f46 });
    const capOrb = named(new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), capMat), 'preflight-light'); capOrb.position.set(p.x, 6.8, p.z); root.add(capOrb);
    preflight.push({ mat: capMat, until: 0 });
  }

  // --- the main bridge: solid arches, hangers, deck lights ---
  const bridge = named(new THREE.Group(), 'bridge');
  const deckLen = RIVER.half * 2 + 30;
  const archR = deckLen / 2 - 4;
  const bdeck = named(new THREE.Mesh(new THREE.BoxGeometry(20, 2.2, deckLen), mats.concrete), 'bridge-deck'); bdeck.position.set(0, 9, RIVER.z); bridge.add(bdeck);
  const blane = named(new THREE.Mesh(new THREE.PlaneGeometry(0.3, deckLen), mats.marking), 'bridge-lane'); blane.rotation.x = -Math.PI / 2; blane.position.set(0, 10.15, RIVER.z); bridge.add(blane);
  for (const sx of [-9.2, 9.2]) {
    const arch = named(new THREE.Mesh(new THREE.TorusGeometry(archR, 1.5, 14, 48, Math.PI), mats.steel), 'bridge-arch');
    arch.rotation.y = Math.PI / 2; arch.position.set(sx, 10, RIVER.z); arch.scale.set(1, 0.55, 1); bridge.add(arch);
    for (let k = 1; k < 14; k++) {
      const zz = RIVER.z - archR + k * ((archR * 2) / 14);
      const tt = (zz - RIVER.z) / archR;
      const hgt = Math.sqrt(Math.max(0, 1 - tt * tt)) * archR * 0.55;
      if (hgt < 2) continue;
      const cable = named(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, hgt, 5), mats.steel), 'bridge-hanger'); cable.position.set(sx, 10 + hgt / 2, zz); bridge.add(cable);
    }
    const rail = named(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.2, deckLen), mats.glass), 'bridge-rail'); rail.position.set(sx, 10.8, RIVER.z); bridge.add(rail);
    const strip = named(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, deckLen), mats.warmLamp), 'bridge-deck-lights'); strip.position.set(sx * 1.1, 8, RIVER.z); bridge.add(strip);
  }
  for (const zz of [RIVER.z - RIVER.half - 4, RIVER.z + RIVER.half + 4]) { const ab = named(new THREE.Mesh(new THREE.BoxGeometry(16, 14, 6), mats.stone), 'bridge-abutment'); ab.position.set(0, 2, zz); bridge.add(ab); }
  root.add(shadowed(bridge));
  // The road bridge downstream (west), on the x = -480 avenue: the only
  // crossing for traffic (kingdom-traffic.js BRIDGE_X); the main bridge is
  // the tower's pedestrian approach. Ramps climb to the deck on both banks.
  const RB_X = -480; const RB_TOP = 7.9; const RB_RAMP = 40;
  const bridge2 = named(new THREE.Group(), 'bridge-west');
  const d2 = named(new THREE.Mesh(new THREE.BoxGeometry(18, 1.8, deckLen), mats.concrete), 'bridge-west-deck'); d2.position.set(RB_X, RB_TOP - 0.9, RIVER.z); bridge2.add(d2);
  const road2 = named(new THREE.Mesh(new THREE.PlaneGeometry(16, deckLen), mats.asphalt), 'bridge-west-road'); road2.rotation.x = -Math.PI / 2; road2.position.set(RB_X, RB_TOP + 0.02, RIVER.z); bridge2.add(road2);
  for (const side of [-1, 1]) {
    // A ramp: a sloped slab from the bank up to the deck, and its retaining sides.
    const len = Math.hypot(RB_RAMP, RB_TOP); const ang = Math.atan2(RB_TOP, RB_RAMP);
    const ramp = named(new THREE.Mesh(new THREE.BoxGeometry(16, 0.6, len), mats.asphalt), 'bridge-west-ramp');
    ramp.position.set(RB_X, RB_TOP / 2 - 0.3, RIVER.z + side * (deckLen / 2 + RB_RAMP / 2)); ramp.rotation.x = side * ang; bridge2.add(ramp);
    const fill = named(new THREE.Mesh(new THREE.BoxGeometry(17, RB_TOP, RB_RAMP), mats.stone), 'bridge-west-ramp-fill');
    fill.geometry.translate(0, RB_TOP / 2, 0);
    const pf = fill.geometry.attributes.position; for (let i = 0; i < pf.count; i++) if (pf.getY(i) > RB_TOP / 2) { const zz = pf.getZ(i) * side; pf.setY(i, Math.max(0.05, RB_TOP * (0.5 - zz / RB_RAMP))); }
    fill.geometry.computeVertexNormals();
    fill.position.set(RB_X, -0.4, RIVER.z + side * (deckLen / 2 + RB_RAMP / 2)); bridge2.add(fill);
  }
  for (const zz of [RIVER.z - 22, RIVER.z + 22]) { const pier = named(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3, 10, 12), mats.stone), 'bridge-west-pier'); pier.position.set(RB_X, 1, zz); bridge2.add(pier); }
  for (const sx of [-8.6, 8.6]) {
    const l = named(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, deckLen), mats.warmLamp), 'bridge-west-lights'); l.position.set(RB_X + sx, RB_TOP - 1.1, RIVER.z); bridge2.add(l);
    const rail = named(new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.1, deckLen), mats.steel), 'bridge-west-rail'); rail.position.set(RB_X + sx, RB_TOP + 0.55, RIVER.z); bridge2.add(rail);
  }
  root.add(shadowed(bridge2));
  obstacles.push({ x: RB_X, z: RIVER.z, hw: 9, hd: deckLen / 2 + RB_RAMP, top: RB_TOP + 1.2 }, { x: 0, z: RIVER.z, hw: 11, hd: deckLen / 2, top: 10 + archR * 0.55 + 2 });
  // The toll gantry (x402), lanterns on the bridge.
  const gantryZ = RIVER.z + RIVER.half + 10;
  const toll = named(new THREE.Group(), 'toll-gantry');
  for (const sx of [-10.5, 10.5]) { const leg = named(new THREE.Mesh(new THREE.BoxGeometry(0.8, 9, 0.8), mats.steel), 'toll-gantry-leg'); leg.position.set(sx, 4.5, 0); toll.add(leg); }
  const beam = named(new THREE.Mesh(new THREE.BoxGeometry(22, 1.2, 1.4), mats.steel), 'toll-gantry-beam'); beam.position.y = 9.2; toll.add(beam);
  const barrier = named(new THREE.Mesh(new THREE.BoxGeometry(17, 0.35, 0.35), new THREE.MeshStandardMaterial({ color: 0xf5f7fa, emissive: 0xffb300, emissiveIntensity: 0.25, roughness: 0.4 })), 'toll-barrier'); barrier.position.set(0, 1.6, 0); toll.add(barrier);
  toll.position.set(0, 0, gantryZ);
  root.add(shadowed(toll));
  const lanterns = [];
  const lanternGeo = new THREE.CylinderGeometry(0.22, 0.22, 1.4, 10);
  let lanternMat = null;
  for (let k = 0; k < 12; k++) for (const sx of [-8.2, 8.2]) {
    // One material for every lantern (they are always lit together), so the Legacy tier can merge them.
    const m = named(new THREE.Mesh(lanternGeo, lanternMat || (lanternMat = new THREE.MeshStandardMaterial({ color: 0x22262c, emissive: GOLD, emissiveIntensity: 0, roughness: 0.4, metalness: 0.6 }))), 'bridge-lantern');
    m.position.set(sx, 11, RIVER.z - deckLen / 2 + 8 + k * ((deckLen - 16) / 11));
    root.add(m); lanterns.push(m);
  }

  // --- checkpoints and the light barriers (Sanctions Gate) ---
  const gates = {};
  const portcullis = {};
  const barrierGate = (name, pos, w, h, rotY) => {
    const g = named(new THREE.Group(), 'light-barrier');
    g.add(named(new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats.barrier), 'light-barrier-sheet'));
    const edge = named(new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, 0.3), mats.led), 'light-barrier-edge'); edge.position.y = -h / 2; g.add(edge);
    g.rotation.y = rotY; g.position.set(pos.x, pos.y + h + 40, pos.z);
    g.userData = { up: pos.y + h + 40, down: pos.y + h / 2, goal: pos.y + h + 40, name };
    g.visible = false;
    root.add(g); portcullis[name] = g;
  };
  for (const name of ['north', 'east', 'west']) {
    const b = GATE_BEARINGS[name];
    gates[name] = { bearing: b, inside: at(b, PLAZA_R + 20, 60), mouth: at(b, 150, 75) };
    barrierGate(name, { ...at(b, 140), y: 50 }, 60, 50, -b);
  }
  gates.south = { bearing: Math.PI, inside: { x: 0, y: 14, z: 40 }, mouth: { x: 0, y: 10, z: gantryZ + 8 } };
  barrierGate('south', { x: 0, y: -4, z: RIVER.z }, RIVER.half * 2, 13, Math.PI / 2);

  // --- the harbour pier, its cargo scanner and moored boats ---
  // The pier ends short of the city boats' lane (kingdom-river.js).
  const pierX = PIER.x; const pierLen = PIER.end - (RIVER.z - RIVER.half - 2); const pierZ = PIER.end - pierLen / 2;
  const harbourGroup = named(new THREE.Group(), 'harbour-pier');
  const pierDeck = named(new THREE.Mesh(new THREE.BoxGeometry(14, 1.4, pierLen), mats.stone), 'pier-deck'); pierDeck.position.set(pierX, -0.6, pierZ); harbourGroup.add(pierDeck);
  const pierLights = named(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, pierLen), mats.warmLamp), 'pier-lights'); pierLights.position.set(pierX + 7.2, 0.3, pierZ); harbourGroup.add(pierLights);
  const crane = named(new THREE.Group(), 'cargo-scanner');
  const craneMast = named(new THREE.Mesh(new THREE.BoxGeometry(0.9, 20, 0.9), mats.steel), 'cargo-scanner-mast'); craneMast.position.y = 10; crane.add(craneMast);
  const jib = named(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 26), mats.steel), 'cargo-scanner-arm'); jib.position.set(0, 20, 8); crane.add(jib);
  const counter = named(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2, 3), mats.steelDark), 'cargo-scanner-counterweight'); counter.position.set(0, 19.5, -6); crane.add(counter);
  const scanHead = named(new THREE.Mesh(new THREE.BoxGeometry(2, 0.6, 2), mats.goldGlow), 'cargo-scanner-head'); scanHead.position.set(0, 19.2, 20); crane.add(scanHead);
  crane.position.set(pierX + 4, 0, RIVER.z - RIVER.half + 6);
  harbourGroup.add(crane);
  const xray = named(new THREE.Mesh(new THREE.PlaneGeometry(10, 18), new THREE.MeshBasicMaterial({ color: 0x9be7ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })), 'cargo-scanner-xray');
  xray.position.set(0, 10, 20); crane.add(xray);
  root.add(shadowed(harbourGroup));
  obstacles.push({ x: pierX + 4, z: RIVER.z - RIVER.half + 14, hw: 6, hd: 16, top: 22 });
  const harbourPoint = { x: pierX, y: -3, z: RIVER.z - RIVER.half + 48 };

  // --- street lights along the embankments ---
  const lampN = phone ? 90 : 220;
  const lampPoles = named(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.2, 8, 6), mats.steelDark, lampN), 'street-light-poles');
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x6a6252 });
  const lampHeads = named(new THREE.InstancedMesh(legacy || settings.leanCity ? new THREE.SphereGeometry(0.55, 5, 3) : new THREE.SphereGeometry(0.55, 8, 6), lampMat, lampN), 'street-lights'); // Low and a phone's Medium: 20-triangle lamp heads (the same glow at a phone's distance), keeping its night view under 150k triangles
  for (let i = 0; i < lampN; i++) {
    const side = i % 2 ? 1 : -1; const x = -1600 + Math.floor(i / 2) * (3200 / (lampN / 2));
    set(lampPoles, i, x, 4, RIVER.z + side * (RIVER.half + 3)); set(lampHeads, i, x, 8.2, RIVER.z + side * (RIVER.half + 3));
  }
  root.add(lampPoles); root.add(lampHeads);
  // Warm pools of light on the pavement under each lamp at night (one
  // instanced, additive draw call; no real lights, so every tier has them).
  const poolTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,214,150,0.85)'); gr.addColorStop(0.45, 'rgba(255,190,120,0.32)'); gr.addColorStop(1, 'rgba(255,170,100,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; return tx; })();
  const poolGeo = new THREE.PlaneGeometry(14, 14); poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const lampPools = named(new THREE.InstancedMesh(poolGeo, poolMat, lampN), 'lamp-pools');
  for (let i = 0; i < lampN; i++) { const side = i % 2 ? 1 : -1; const x = -1600 + Math.floor(i / 2) * (3200 / (lampN / 2)); set(lampPools, i, x, 0.08, RIVER.z + side * (RIVER.half + 4.5)); }
  lampPools.renderOrder = 2; lampPools.visible = false;
  root.add(lampPools);

  // --- rooftop beacons (reports and approvals) on the twelve tallest towers ---
  const beacons = [];
  // (Legacy phone: six, the most approvals that usually wait.)
  // Six on Low and on a phone's Medium (settings.leanCity), twelve elsewhere.
  for (const spot of tall.slice(0, legacy || settings.leanCity ? 6 : 12)) {
    const fire = named(new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xffb300, emissiveIntensity: 0, roughness: 1 })), 'rooftop-beacon');
    fire.position.set(spot.x - spot.w * 0.2, spot.y + 3, spot.z + spot.w * 0.2);
    root.add(fire);
    beacons.push({ fire, bearing: Math.atan2(spot.x, -spot.z), lit: 0, goal: 0 });
  }

  // --- two digital billboards: real PG1 numbers from the feed, and the emblem ---
  const billboards = [];
  for (const [nm, x, y, z, ry] of [['east', 230, 34, 40, Math.PI / 2], ['river', 120, 26, RIVER.z - RIVER.half - 26, Math.PI / 2]]) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const frame = named(new THREE.Group(), `billboard-${nm}`);
    const screen = named(new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshBasicMaterial({ map: tex })), 'billboard-screen');
    const back = named(new THREE.Mesh(new THREE.BoxGeometry(25, 13, 0.6), mats.steelDark), 'billboard-frame'); back.position.z = -0.4;
    const pole = named(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, y, 8), mats.steelDark), 'billboard-pole'); pole.position.y = -y / 2;
    frame.add(screen); frame.add(back); frame.add(pole);
    frame.position.set(x, y, z); frame.rotation.y = ry;
    root.add(frame);
    obstacles.push({ x, z, hw: 13, hd: 13, top: y + 7 });
    billboards.push({ cv, tex, text: [] });
  }
  const drawBillboards = (stats) => {
    // Showcase renders (brandOnly): the mark and title only, no figures.
    const lines = stats && stats.brandOnly ? [] : billboardLines(stats || {});
    for (const b of billboards) {
      const g = b.cv.getContext('2d');
      g.fillStyle = '#05080d'; g.fillRect(0, 0, 512, 256);
      if (brand) g.drawImage(brandCanvas(brand, 200), 16, 28);
      g.fillStyle = '#f3c623'; g.font = '700 30px Inter, system-ui, sans-serif'; g.fillText('PG1 · real defence events', 228, 52);
      g.fillStyle = '#ffffff'; g.font = '600 26px Inter, system-ui, sans-serif';
      lines.forEach((l, i) => g.fillText(l, 228, 104 + i * 48));
      b.tex.needsUpdate = true; b.text = lines;
    }
  };
  drawBillboards({});

  // --- the blocks: terraces, shops and offices along every pavement ---
  // The towers alone left most of each block bare. Every block between them is
  // now built up along its four pavements (about 14 m deep, three to ten
  // storeys, a lane here and there) round a court, as European city blocks
  // are. One instanced mesh, 10 triangles a building (no underside). Nothing
  // stands on a road, a tower, a square, the plaza, the quays or in the
  // hero shot's sightline.
  {
    const br = rng(311); const units = []; const taken = obstacles.map((o) => ({ x: o.x, z: o.z, hw: o.hw + 2.5, hd: o.hd + 2.5 }));
    if (!legacy) taken.push({ x: MALL.x, z: -64, hw: MALL.hw, hd: 24 }, { x: AIRPORT.x, z: AIRPORT.z, hw: AIRPORT.hw + 6, hd: AIRPORT.hd + 6 });
    const cellOf = (v) => Math.floor(v / 100); const grid = new Map();
    const put = (o) => { for (let i = cellOf(o.x - o.hw); i <= cellOf(o.x + o.hw); i++) for (let j = cellOf(o.z - o.hd); j <= cellOf(o.z + o.hd); j++) { const k = i * 4096 + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); } };
    taken.forEach(put);
    const free = (x, z, hw, hd) => { for (let i = cellOf(x - hw); i <= cellOf(x + hw); i++) for (let j = cellOf(z - hd); j <= cellOf(z + hd); j++) for (const o of grid.get(i * 4096 + j) || []) if (Math.abs(x - o.x) < hw + o.hw && Math.abs(z - o.z) < hd + o.hd) return false; return true; };
    const place = (x, z, w, d, h, style) => {
      if (Math.abs(z - RIVER.z) < RIVER.half + 17 + d / 2 || Math.hypot(Math.max(0, Math.abs(x) - w / 2), Math.max(0, Math.abs(z) - d / 2)) < PLAZA_R + 6) return;
      const dx = Math.cos(HERO_BEARING); const dz = Math.sin(HERO_BEARING); const along = x * dx + z * dz;
      if (inHeroCorridor(x, z, 6)) { if (along < 260) return; h = Math.min(h, 10.8); }
      if (!free(x, z, w / 2, d / 2)) return;
      const o = { x, z, hw: w / 2, hd: d / 2 }; put(o); units.push({ x, z, w, d, h, style, seed: Math.floor(br() * 997) }); obstacles.push({ ...o, top: h });
    };
    const reach = BLOCK_REACH; const N = Math.ceil(reach / GRID); const edge = ROAD_W / 2 + 4.4;
    for (let i = -N; i < N; i++) for (let j = -N; j <= N; j++) {
      const cx = (i + 0.5) * GRID; const cz = (j + 0.5) * GRID - 40; const far = Math.hypot(cx, cz); if (far > reach || greens.some((g) => g.i === i && g.j === j)) continue;
      const coarse = far > (phone ? 620 : 1100); const homes = far > 420 || br() < 0.45; const L = GRID / 2 - edge;
      for (const [ax, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
        const end = ax ? L - 15.5 : L; const base = 3 + Math.floor(br() * (homes ? 3 : 5));
        for (let u = -end; u < end - 6;) {
          let w = (coarse ? 26 : 11) + br() * (coarse ? 18 : 13); if (end - (u + w) < 8) w = end - u;
          const d = 12 + br() * 3; const st = Math.max(2, base + Math.floor(br() * 3) - 1 + (br() < 0.08 ? 4 : 0)); const h = st * 3.6 + 0.9;
          const k = br(); const style = homes ? (k < 0.4 ? STYLES.georgian : k < 0.62 ? STYLES.brick : STYLES.stone) : (k < 0.45 ? STYLES.stone : k < 0.7 ? STYLES.brick : k < 0.85 ? STYLES.podium : STYLES.glass);
          const mid = u + w / 2; const off = side * (L - d / 2);
          if (ax) place(cx + off, cz + mid, d, w - 0.05, h, style); else place(cx + mid, cz + off, w - 0.05, d, h, style);
          u += w + (br() < 0.14 ? 5 : 0);
        }
      }
    }
    // Further out, one long terrace a side, so the city goes on to the haze.
    if (!legacy) { const outer = settings.leanCity ? 1600 : 2200; const M = Math.ceil(outer / GRID);
      for (let i = -M; i < M; i++) for (let j = -M; j <= M; j++) { const cx = (i + 0.5) * GRID; const cz = (j + 0.5) * GRID - 40; const far = Math.hypot(cx, cz); if (far <= reach || far > outer) continue; const L = GRID / 2 - edge;
        for (const [ax, side] of [[0, -1], [0, 1], [1, -1], [1, 1]]) { const len = (ax ? L - 15.5 : L) * 2 * (0.62 + 0.38 * br()); const sh = (br() - 0.5) * ((ax ? L - 15.5 : L) * 2 - len); const d = 13 + br() * 5; const h = (3 + Math.floor(br() * 5)) * 3.6 + 0.9; const off = side * (L - d / 2); const style = br() < 0.6 ? STYLES.stone : STYLES.brick;
          if (ax) place(cx + off, cz + sh, d, len, h, style); else place(cx + sh, cz + off, len, d, h, style); } } }
    const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); { const ix = Array.from(g.index.array); ix.splice(18, 6); g.setIndex(ix); g.clearGroups(); }
    const m = named(new THREE.InstancedMesh(g, facade, Math.max(1, units.length)), 'city-blocks'); m.count = units.length;
    units.forEach((b, i) => set(m, i, b.x, 0, b.z, b.w, b.h, b.d));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from(units.length ? units : [{ seed: 0 }], (b) => b.seed), 1));
    g.setAttribute('aStyle', new THREE.InstancedBufferAttribute(Float32Array.from(units.length ? units : [{ style: 0 }], (b) => b.style), 1));
    g.setAttribute('aCrown', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, units.length)), 1));
    m.castShadow = !!settings.shadows; m.receiveShadow = !!settings.shadows; root.add(m); blockCount = units.length;
  }

  // --- the Rate Shield: invisible until a gadget fires ---
  // Only its rim and a ripple where it was hit, faded out towards the ground:
  // a tint over the whole shell coloured the streets and roofs behind it, with
  // a hard edge wherever it cut through them.
  const domeUniforms = { uThick: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(0x9fe6ff) }, uHit: { value: new THREE.Vector3(1, 0, 0) }, uHitT: { value: 99 } };
  const dome = named(new THREE.Mesh(new THREE.SphereGeometry(CITY_R * 0.62, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: domeUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform float uThick; uniform float uTime; uniform vec3 uColor; uniform vec3 uHit; uniform float uHitT; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 4.0); float hex = 0.5 + 0.5 * sin(vP.x * 0.25 + uTime * 0.6) * sin(vP.y * 0.25) * sin(vP.z * 0.25 - uTime * 0.4); float d = acos(clamp(dot(normalize(vP), normalize(uHit)), -1.0, 1.0)) * 260.0; float ring = exp(-pow(d - uHitT * 45.0, 2.0) / 220.0) * exp(-d / 70.0) * max(0.0, 1.0 - uHitT / 2.8); float low = smoothstep(8.0, 90.0, vP.y); float a = low * (uThick * 0.22 * f * (0.8 + 0.2 * hex) + ring * 0.45 * (0.6 + 0.4 * hex)); gl_FragColor = vec4(uColor, a); }'
  })), 'rate-shield');
  dome.visible = false; dome.renderOrder = 5;
  root.add(dome);

  // --- the fog bank: where callers with no country come from ---
  const fogBearing = Math.PI * 1.62;
  const fogTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fog = named(new THREE.Group(), 'fog-bank');
  // Not on a phone's Medium (settings.ambientSprites false): eight sprites,
  // eight draw calls, for a haze the capped fog already gives.
  for (let k = 0; k < (legacy || settings.ambientSprites === false ? 0 : phone ? 8 : 18); k++) {
    const s = named(new THREE.Sprite(new THREE.SpriteMaterial({ map: fogTex, color: 0x8c96aa, transparent: true, opacity: 0.3, depthWrite: false })), 'fog-puff');
    const p = at(fogBearing + (k / 18 - 0.5) * 0.5, 700 + (k % 3) * 60, 40 + (k % 4) * 14);
    s.position.set(p.x, p.y, p.z); s.scale.setScalar(140 + (k % 5) * 30);
    fog.add(s);
  }
  root.add(fog);

  // --- light ---
  // Sky light: a little less blue, and the bounce from the ground warmer and
  // greener (paving and parks), so a grey day does not wash the city blue.
  const hemi = new THREE.HemisphereLight(0x9fb0cf, 0x3a3a2a, 0.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffc890, 2.2);
  if (settings.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(settings.shadows, settings.shadows);
    const cam = sun.shadow.camera; cam.left = -420; cam.right = 420; cam.top = 420; cam.bottom = -420; cam.near = 10; cam.far = 2200;
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 1.2; sun.shadow.radius = 3;
  }
  scene.add(sun); scene.add(sun.target);
  // Night (kingdom-look.js moon): a moonlit fill from the side opposite the
  // sun, cool and soft, no shadows, so the city reads at night instead of
  // going grey. Off by day.
  const moonFill = new THREE.DirectionalLight(0xa9bfe8, 0);
  moonFill.name = 'moon-fill';
  moonFill.position.set(-500, 700, 400);
  scene.add(moonFill);
  const lookFlags = { moon: false, glow: false };

  // --- the sky: a dusk gradient (warm horizon to deep blue) with a sun glow ---
  const gradU = { uFog: { value: new THREE.Color(0x2a3550) }, uTop: { value: new THREE.Color(0x0e1a36) }, uMid: { value: new THREE.Color(0x3a4f86) }, uHorizon: { value: new THREE.Color(0xf09a5a) }, uSunDir: { value: new THREE.Vector3(-1, 0.05, 0) }, uGlow: { value: new THREE.Color(0xffc27a) }, uCity: { value: 0 } };
  const sky = named(new THREE.Mesh(new THREE.SphereGeometry(7000, 32, 16), new THREE.ShaderMaterial({
    uniforms: gradU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize((modelMatrix*vec4(position,1.0)).xyz - cameraPosition); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: 'uniform float uCity; uniform vec3 uFog; uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uGlow; varying vec3 vD; void main(){ float h = clamp(vD.y, 0.0, 1.0); float s = max(dot(vD, normalize(uSunDir)), 0.0); vec3 hor = mix(uMid, uHorizon, pow(max(dot(normalize(vD.xz), normalize(uSunDir.xz)) * 0.5 + 0.5, 0.0), 2.5)); vec3 c = mix(hor, uMid, smoothstep(0.0, 0.18, h)); c = mix(c, uTop, smoothstep(0.15, 0.7, h)); c += uGlow * (pow(s, 12.0) * 0.35 + pow(s, 260.0) * 1.4) * (1.0 - h); c = mix(uFog, c, smoothstep(-0.01, 0.07, vD.y)); c += vec3(1.0, 0.62, 0.36) * uCity * smoothstep(-0.01, 0.07, vD.y) * exp(-max(vD.y, 0.0) * 9.0); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n }'
  })), 'sky');
  scene.add(sky);

  // --- clouds: layered, catching the sunset on the side towards the sun ---
  const cloudLayers = [];
  for (const [y, scale, speed] of (phone ? [[520, 520, 1]] : [[520, 520, 1], [780, 950, 0.6]])) {
    const cu = { uTime: { value: 0 }, uCover: { value: 0.32 }, uDark: { value: 0 }, uLight: { value: 1 }, uWarm: { value: new THREE.Color(0xff9a5a) }, uSunXZ: { value: new THREE.Vector2(-1, 0) }, uScale: { value: scale }, uSpeed: { value: speed } };
    const c = named(new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShaderMaterial({
      uniforms: cu, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vU; varying vec3 vCW; void main(){ vU = position.xy; vCW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform float uCover; uniform float uDark; uniform float uLight; uniform vec3 uWarm; uniform vec2 uSunXZ; uniform float uScale; uniform float uSpeed; varying vec2 vU; varying vec3 vCW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float t = 0.0; float a = 0.5; for (int i = 0; i < 5; i++){ t += a*n(p); p *= 2.03; a *= 0.5; } return t; }
        void main(){ vec2 p = vU / uScale + vec2(uTime*0.004, uTime*0.0025) * uSpeed; float d = fbm(p); float c = smoothstep(1.0 - uCover, 1.0 - uCover + 0.3, d); float edge = 1.0 - smoothstep(2500.0, 4200.0, length(vU));
          vec2 w = vec2(vU.x, -vU.y); float toward = smoothstep(-0.2, 0.9, dot(normalize(w + 1e-3), normalize(uSunXZ)));
          vec3 lit = mix(vec3(0.26, 0.28, 0.38), uWarm, toward * (1.0 - uDark) * (0.5 + 0.5 * (1.0 - d)));
          vec3 col = mix(lit, vec3(0.13, 0.14, 0.17), uDark) * (0.3 + 0.7 * uLight); // Seen at a grazing angle the layer fades into the sky (no hard seam where it meets the horizon).
          float graze = smoothstep(0.04, 0.32, abs(normalize(vCW - cameraPosition).y));
          gl_FragColor = vec4(col, c * edge * graze * 0.85); }`
    })), 'clouds');
    c.rotation.x = Math.PI / 2; c.position.y = y; c.renderOrder = 2;
    scene.add(c); cloudLayers.push(cu);
  }

  const tmp = new THREE.Vector3();
  const cool = new THREE.Color(0x9fb8ff);
  const nightC = new THREE.Color(); const fogPuffNight = new THREE.Color().setRGB(0.045, 0.058, 0.1); const riverNight = new THREE.Color().setRGB(0.006, 0.012, 0.022);
  const env = { night: 0 };
  let emblemPulse = 0; let emblemLit = 1;
  let cloudLag = 0;
  let wetNow = 0;
  let cloudClock = 0;
  // The shopping centre's sign over its entrance (desktop tiers: one more
  // draw call; the phone tiers keep the lit sign bands of the shop fronts).
  if (mall && !phone && !legacy) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const g = cv.getContext('2d');
    g.fillStyle = '#0c0e12'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#ffe7b8'; g.font = '600 74px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SHOPPING CENTRE', 512, 68);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = named(new THREE.Mesh(new THREE.PlaneGeometry(36, 4.5), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })), 'shopping-centre-sign');
    const ry = (mall.seed % 1) * 0.3;
    sign.position.set(mall.x + Math.sin(ry) * (mall.d / 2 + 0.3), 12.5, mall.z + Math.cos(ry) * (mall.d / 2 + 0.3)); sign.rotation.y = ry;
    root.add(sign);
  }
  return {
    mall: mall ? { x: mall.x, z: mall.z, w: mall.w, d: mall.d, h: mall.h, ry: (mall.seed % 1) * 0.3 } : null,
    root, gates, portcullis, vaultDoors, beacons, lanterns, forge: { group: forge, seal: sealMat }, harbour: { bearing: Math.atan2(harbourPoint.x, -harbourPoint.z), point: harbourPoint },
    tollBarrier: barrier, toll, dome: domeUniforms, domeMesh: dome, preflight, crane, xray, deckY: DECK_Y, tip: tip.position, roofSpots,
    fogBearing, keep, sun, hemi, sky, windows: facade.userData.windows, env, buildingCount: lots.length, blockCount,
    // Street-level retail podiums (the shopping centre, the shop units, the towers' podiums): kingdom-shops.js.
    retail: detail.podiums.map((p) => ({ ...p })),
    obstacles: makeObstacleIndex(obstacles), mirror, brandTex, emblemY,
    emblemMeshes: emblems3d.map((e) => e.group),
    setBillboards(stats) { drawBillboards(stats); },
    // Windows follow the hour in Dublin (kingdom-data.js windowRatios).
    // The look's night features (kingdom-look.js): { moon, glow }.
    setLook(f = {}) { lookFlags.moon = !!f.moon; lookFlags.glow = !!f.glow; },
    // Facade detail arriving after the city is built (loaded lazily).
    setFacadeDetail(tex) { if (facade.userData.windows.tDetail) facade.userData.windows.tDetail.value = tex; },
    setWindowRatios({ office, home }) { facade.userData.windows.uOffice.value = office; facade.userData.windows.uHome.value = home; },
    // Shop fronts and their signs: lit while the shops are open, off late at night.
    setShopLights(v) { facade.userData.windows.uShops.value = Math.max(0, Math.min(1, Number(v) || 0)); },
    // Wet roads after rain: smoother, so they mirror the lights.
    // 0 dry .. 1 soaked: the roughness drops (no screen-space reflections needed).
    setWet(wet) { const w = Math.max(0, Math.min(1, Number(wet) || 0)); mats.asphalt.roughness = 0.95 - 0.7 * w; mats.asphalt.metalness = 0.35 * w; mats.asphalt.color.setRGB(0.052 - 0.016 * w, 0.054 - 0.016 * w, 0.058 - 0.016 * w); wetNow = w; },
    // Snow settles on the ground and the trees, thinner where cars pass.
    setSnow(s) { leafWind.uSnow.value = Math.max(0, Math.min(1, Number(s) || 0)); },
    get wet() { return wetNow; },
    settleClouds(look) { for (const cu of cloudLayers) { cu.uCover.value = look.cover; cu.uDark.value = look.dark; } cloudLag = 0; },
    get billboardText() { return billboards[0] ? billboards[0].text : []; },
    // A gadget fired: the emblem pulses once in gold; on a high-severity
    // event it brightens and the shield's ripple starts from it.
    // The Showcase: the emblem's own glow (1 live; lower so a still keeps the shield's shape).
    setEmblemGlow(k) { emblemLit = Math.max(0, Math.min(1, Number(k) || 0)); },
    pulseEmblem(high = false) {
      emblemPulse = high ? 1.6 : 1;
      if (high) { const p = new THREE.Vector3(0, emblemY, radiusAt(emblemY)).normalize(); domeUniforms.uHit.value.copy(p); domeUniforms.uHitT.value = 0; }
    },
    get emblemPulse() { return emblemPulse; },
    // How far the clouds still are from the storm level they ease toward.
    get cloudLag() { return cloudLag; },
    state: null,
    setState(st) {
      this.state = st;
      sealMedal.visible = !!st.seal; if (st.seal) { sealMedal.material.color.setHex(sealColors[st.seal]); sealMedal.material.emissive.setHex(sealColors[st.seal]); }
      key.visible = !!st.passkeys;
      edSeal.visible = !!st.signing;
      for (const d of vaultDoors) d.visible = !!st.passkeys;
      const n = Math.min(beacons.length, st.approvals || 0);
      beacons.forEach((b, i) => { b.approval = i < n; if (!b.until) b.goal = b.approval ? 1 : 0; });
      return n;
    },
    // lamps / night (kingdom-data.js skyState): the lights, and the moonlit night
    // look, which only starts below about -6 deg; both default to the old rule.
    update(dt, t, { sunDir, light, storm, cover = 0.3 + storm * 0.5, wind = 0, sunny = 0.5, dusk = 0, lamps = null, night = null, fogColor = null }) {
      if (fogColor) gradU.uFog.value.copy(fogColor);
      env.night = 1 - light;
      const mode = this.state ? this.state.beacon : 'unknown';
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      beaconMat.color.setHex(mode === 'gold' ? 0xffd84d : mode === 'amber' ? 0xffb300 : mode === 'dim' ? 0x5a5f66 : 0xd8dde3);
      tipHalo.material.color.copy(beaconMat.color);
      tipHalo.material.opacity = mode === 'gold' ? 0.5 : mode === 'amber' ? 0.15 + 0.35 * pulse : mode === 'dim' ? 0.03 : 0.12;
      tmp.copy(sunDir);
      // A Dublin winter sun stays below 14 degrees: at its real height it hardly touches a
      // street and every shadow runs for blocks. The light (not the sun in the sky) keeps
      // to 20 degrees or more, so a December morning has lit streets and readable shadows.
      sun.position.copy(tmp); const up = Math.max(tmp.y, 0.34 * light); const flat = Math.hypot(tmp.x, tmp.z) || 1; const out = Math.sqrt(1 - up * up) / flat;
      sun.position.set(tmp.x * out, up, tmp.z * out).multiplyScalar(900); if (sun.position.y < 70) sun.position.y = 70;
      sun.target.position.set(0, 0, 0);
      const moon = night === null ? 1 - light : night;
      const lit = lamps === null ? Math.max(dusk, moon) : lamps;
      sun.intensity = 2.3 * light * (1 - storm * 0.55) * (0.85 + 0.55 * sunny) + 0.12 * moon;
      // Crisp shadows under a clear sky, soft under cloud.
      if (sun.shadow) sun.shadow.radius = 1.5 + 5 * (1 - sunny);
      sun.color.setRGB(1, 0.6 + 0.32 * (1 - dusk) * light, 0.36 + 0.52 * (1 - dusk) * light).lerp(cool, moon * 0.8);
      // A night that still reads on a phone: moonlit blue fill, not black.
      // Kept low: enough to separate the buildings from the sky, still night.
      // Overcast and rain: softer, a little dimmer light (still day), never night.
      // At night: a real moonlit fill, so walls, streets and trees keep their shape in the dark.
      hemi.intensity = 0.1 + 0.2 * light + 0.35 * light * (1 - storm * 0.2) + (lookFlags.moon ? 0.45 * moon : 0);
      // Under a low sun a camera opens up: more sky light while it is day and the sun is below about 25 degrees.
      hemi.intensity += 0.9 * light * (1 - Math.min(1, Math.max(0, tmp.y) / 0.42)) * (scene.environment ? 0.35 : 1);
      moonFill.intensity = lookFlags.moon ? 0.6 * moon * (1 - storm * 0.35) : 0;
      moonFill.visible = moonFill.intensity > 0.001;
      gradU.uSunDir.value.copy(tmp);
      // A clear day is blue, with strong sun; a grey one keeps its softer light.
      const clearDay = light * light * sunny * (1 - storm) * (1 - dusk);
      gradU.uTop.value.setRGB(0.04 + 0.16 * light * (1 - 0.5 * dusk), 0.07 + 0.3 * light * (1 - 0.5 * dusk), 0.17 + 0.55 * light * (1 - 0.5 * dusk)); gradU.uTop.value.lerp(nightC.setRGB(0.09, 0.24, 0.66), clearDay); greyed(gradU.uTop.value, storm, light);
      gradU.uMid.value.setRGB(0.18 + 0.4 * light * (1 - 0.5 * dusk), 0.25 + 0.45 * light * (1 - 0.5 * dusk), 0.45 + 0.4 * light * (1 - 0.5 * dusk)); gradU.uMid.value.lerp(nightC.setRGB(0.24, 0.46, 0.84), clearDay); greyed(gradU.uMid.value, storm, light);
      // Golden hour, not red: the horizon stays amber-peach (red is the enemy's colour).
      gradU.uHorizon.value.setRGB(0.95, 0.74 + 0.16 * (1 - dusk), 0.52 + 0.36 * (1 - dusk)).multiplyScalar(0.25 + 0.75 * light); gradU.uHorizon.value.lerp(nightC.setRGB(0.52, 0.68, 0.9), clearDay * 0.8); greyed(gradU.uHorizon.value, storm, light);
      gradU.uGlow.value.setRGB(1, 0.84, 0.62).multiplyScalar(Math.max(0.08, dusk) * (1 - storm));
      // Night (the reel's grade): a darker sky with real contrast, from the
      // horizon (0.035, 0.045, 0.085) to the zenith (0.004, 0.01, 0.04).
      if (moon > 0) {
        nightC.setRGB(...NIGHT_SKY.zenith); gradU.uTop.value.lerp(nightC, moon);
        nightC.setRGB(...NIGHT_SKY.horizon); gradU.uMid.value.lerp(nightC, moon); gradU.uHorizon.value.lerp(nightC, moon);
      }
      if (riverMat.uniforms) {
        riverMat.uniforms.uTime.value = t;
        riverMat.uniforms.uSunDir.value.copy(tmp);
        riverMat.uniforms.uSunColor.value.setRGB(1, 0.7, 0.45).multiplyScalar(Math.max(0.1, light) * (1 - storm * 0.6));
        riverMat.uniforms.uZenith.value.copy(gradU.uMid.value);
        riverMat.uniforms.uHorizon.value.copy(gradU.uHorizon.value);
      }
      cloudLag = 0;
      // Clouds drift faster in the wind; trees sway with it.
      cloudClock += dt * (1 + wind * 5);
      leafWind.uTime.value = t; leafWind.uWind.value += (wind - leafWind.uWind.value) * Math.min(1, dt);
      for (const cu of cloudLayers) {
        cu.uTime.value = cloudClock;
        cu.uCover.value += (cover - cu.uCover.value) * Math.min(1, dt * 0.3);
        cu.uDark.value += (storm - cu.uDark.value) * Math.min(1, dt * 0.3);
        cloudLag = Math.max(cloudLag, Math.abs(cover - cu.uCover.value), Math.abs(storm - cu.uDark.value));
        cu.uLight.value = 0.2 + 0.8 * Math.max(light, dusk * 0.8);
        cu.uSunXZ.value.set(tmp.x, tmp.z);
        cu.uWarm.value.setRGB(1, 0.74 + 0.22 * (1 - dusk), 0.52 + 0.44 * (1 - dusk));
      }
      // Window glow: stronger at night with the look's glow (kingdom-look.js).
      // The reel's window emission (1.4 at its exposure 0.55): about 1.1 here.
      facade.userData.windows.uNight.value = 0.04 + 1.1 * lit * (lookFlags.glow ? 1 + 0.15 * moon : 1);
      facade.userData.windows.uDark.value = lit;
      // At night glass mirrors a dark sky (the reel's), never a bright environment: grazing walls read pale otherwise.
      facade.envMapIntensity = (facade.envMap ? 0.9 : 1) * (1 - 0.85 * lit);
      facade.userData.windows.uSkyTop.value.copy(gradU.uTop.value).lerp(gradU.uMid.value, 0.5).multiplyScalar(1.15);
      facade.userData.windows.uSkyHor.value.copy(gradU.uMid.value).lerp(gradU.uHorizon.value, 0.45);
      facade.userData.windows.uGround.value.setRGB(0.1, 0.105, 0.115).multiplyScalar(0.4 + 0.6 * light);
      facade.userData.windows.uTime.value = t;
      lampMat.color.setHex(lit > 0.3 ? 0xffd9a0 : 0x6a6252);
      // The paint catches the street light after dark (no real lights: a little emission).
      mats.lanePaint.emissiveIntensity = 0.03 + 0.1 * lit;
      groundU.uDark.value = lit;
      { const u = riverGlow.material.uniforms; u.uTime.value = t % 4096; u.uLight.value = light * (1 - 0.45 * storm); u.uRain.value = wetNow; u.uSunDir.value.copy(tmp).normalize();
        u.uSun.value.setRGB(1, 0.86 - 0.2 * dusk, 0.68 - 0.3 * dusk).multiplyScalar(light * sunny * (1 - storm));
        u.uHor.value.copy(gradU.uMid.value).lerp(gradU.uHorizon.value, 0.35 * light); u.uZen.value.copy(gradU.uTop.value); if (fogColor) u.uFog.value.copy(fogColor); if (scene.fog) u.uDensity.value = scene.fog.density; }
      gradU.uCity.value = CITY_GLOW * moon;   // the haze carries the same glow (kingdom-scene.js), so there is no seam at the horizon
      // The fog bank at night: the night haze's own blue, faint (pale grey puffs read as ghost towers).
      for (const f of fog.children) { f.material.color.setRGB(0.27, 0.29, 0.34).lerp(fogPuffNight, lit); f.material.opacity = 0.3 * (1 - 0.45 * lit); }
      // The plain river (no water shader, the phone tiers) goes near black at night, as the reel's.
      if (!riverMat.uniforms && riverMat.isMeshStandardMaterial) { riverMat.emissiveIntensity = 0.6 * (1 - 0.85 * lit); riverMat.envMapIntensity = 1 - 0.96 * lit; riverMat.roughness = 0.25 + 0.7 * lit; riverMat.metalness = 0.1 * (1 - lit); riverMat.color.setRGB(0.024 + 0.0 * lit, 0.07, 0.14).lerp(riverNight, lit); }
      if (farTraffic) { farTraffic.userData.uniforms.uTime.value = t; farTraffic.userData.uniforms.uGlow.value = 0.15 + 2.6 * lit; }
      poolMat.opacity = Math.max(0, lit * (1 - 0.6 * light) - 0.25) * 0.9; lampPools.visible = poolMat.opacity > 0.01;
      streaks.visible = !!mirror; streakMat.opacity = 0.25; // by day and night the water shows the banks themselves (riverLights)
      // Streaks shimmer with the ripples.
      for (let i = 0; i < streakSeeds.length; i++) { const s = streakSeeds[i]; const w = 1 + 0.35 * Math.sin(t * 2.2 + s.ph); set(streaks, i, s.x + Math.sin(t * 0.8 + s.ph) * 0.6, -3.0, RIVER.z + s.side * (RIVER.half - s.len / 2 - 1), w * 1.2, s.len, 1, 0, -Math.PI / 2); }
      streaks.instanceMatrix.needsUpdate = true;
      // Rooftop lights blink, warm (red is the enemy's).
      // Obstruction lights: a red-orange beyond the enemy palette's reds.
      mats.aircraft.color.setHex((t % 1.6) < 0.25 ? 0xff6a1a : 0x4a2410);
      domeUniforms.uTime.value = t;
      domeUniforms.uHitT.value += dt;
      dome.visible = domeUniforms.uHitT.value < 2.8 || domeUniforms.uThick.value > 0.03;
      if (this.flashUntil && t < this.flashUntil) { beaconMat.color.setHex(this.flashColor); tipHalo.material.opacity = 0.5; }
      for (const p of preflight) { if (p.until && performance.now() > p.until) { p.until = 0; p.mat.color.setHex(0x3a3f46); } }
      xray.material.opacity = Math.max(0, xray.material.opacity - dt * 0.4);
      for (const pc of Object.values(portcullis)) { pc.position.y += (pc.userData.goal - pc.position.y) * Math.min(1, dt * (pc.userData.goal === pc.userData.down ? 6 : 1.2)); pc.visible = pc.position.y < pc.userData.up - 0.5; }
      for (const d of vaultDoors) { const ax = d.userData.axis || 'y'; d.position[ax] += (d.userData.goal - d.position[ax]) * Math.min(1, dt * (d.userData.goal === d.userData.down ? 8 : 1.2)); }
      for (const b of beacons) { b.lit += (b.goal - b.lit) * Math.min(1, dt * 1.5); b.fire.material.emissiveIntensity = b.lit * (2.6 + 0.25 * Math.sin(t * 5 + b.bearing * 3)); }
      sealMat.emissiveIntensity += (0.25 - sealMat.emissiveIntensity) * Math.min(1, dt * 1.2);
      // The emblem: its gold edge glows at dusk and night; a pulse when a gadget fires.
      emblemPulse = Math.max(0, emblemPulse - dt * 0.9);
      const dark = lit;
      for (const e of emblems3d) { e.gold.emissiveIntensity = (0.12 + 0.35 * dark + 1.4 * emblemPulse) * emblemLit; e.edge.opacity = Math.min(1, 0.35 + 0.65 * dark + emblemPulse) * (0.5 + 0.5 * emblemLit); }
      if (hologram) { hologram.uniforms.uTime.value = t; hologram.uniforms.uAlpha.value = emblemPulse * Math.max(0, moon - 0.35) * 0.9; hologram.mesh.visible = hologram.uniforms.uAlpha.value > 0.02; hologram.mesh.rotation.y = t * 0.15; hologram.mesh.visible = hologram.uniforms.uAlpha.value > 0.01; }
      // A soft halo only (the reel has none: a wide one hazed the skyline behind the shield).
      if (emblemGlow) emblemGlow.material.opacity = (0.04 + 0.06 * dark + 0.4 * emblemPulse) * emblemLit * emblemLit;
      if (inlay) inlay.material.opacity = 0.55 + 0.4 * dark;
    }
  };
}
