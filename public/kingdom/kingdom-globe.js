// PG1 City: the globe: the realistic Earth of kingdom-earth.js once its two
// pictures are here, and until then (or on a device that can't run it) a
// graticule and the land as points of light, drawn in code. On top, arcs
// from the countries hostile traffic really came from, converging on PG1
// in Dublin. Flags only here, on arcs and in the HUD, never on a model.
//
//   createGlobe(canvas, { flagPx }) -> { draw({ origins, arcs, lon, lat, t }), flagPx }
//   origins: [[cc, count]] (the feed's 24 h origins); arcs: [{ cc, age }] live arcs (age 0..1)
//
// Used twice: the opening shot (full stage, turning to Dublin, then the
// dive into the city) and the picture-in-picture mini-globe in the city.

import { CENTRES, DUBLIN, flagOf } from './kingdom-data.js';
import { LAND } from './kingdom-land.js';
import { SHIELD_RADIUS, earthNow, loadEarth, shieldHit } from './kingdom-earth.js';

const RAD = Math.PI / 180;

// Orthographic projection: [x, y, visible] on a unit disc, centred on lat0/lon0.
export function project(lat, lon, lat0, lon0) {
  const p = lat * RAD; const l = (lon - lon0) * RAD; const p0 = lat0 * RAD;
  const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
  const x = Math.cos(p) * Math.sin(l);
  const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l);
  return [x, -y, cosc >= 0];
}

// Points along the great circle from a to b (lat/lon degrees).
export function greatCircle(a, b, n = 32) {
  const toV = ([la, lo]) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.cos(la * RAD) * Math.sin(lo * RAD), Math.sin(la * RAD)];
  const va = toV(a); const vb = toV(b);
  const d = Math.acos(Math.min(1, Math.max(-1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]))) || 1e-6;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; const s1 = Math.sin((1 - t) * d) / Math.sin(d); const s2 = Math.sin(t * d) / Math.sin(d);
    const v = [va[0] * s1 + vb[0] * s2, va[1] * s1 + vb[1] * s2, va[2] * s1 + vb[2] * s2];
    out.push([Math.asin(v[2]) / RAD, Math.atan2(v[1], v[0]) / RAD]);
  }
  return out;
}

// Where the flags (and country codes) go: one per country (a live arc's
// first), none overlapping another, none cut by the canvas's edge. A label
// that would collide is left out (its arc still shows). Pure (the tests).
export function labelLayout(shown, { flagPx, codePx = 0, w, h }) {
  const seen = new Set(); const out = []; const boxes = [];
  const order = shown.filter((s) => s[2]).concat(shown.filter((s) => !s[2]));
  for (const [cc, [x, y], live] of order) {
    if (seen.has(cc)) continue;
    const bw = Math.max(flagPx * 1.3, codePx * 1.6); const top = y - flagPx * 1.15; const bottom = y + (codePx ? 9 * (codePx / 11) + codePx * 0.6 : 0);
    const box = { x0: x - bw / 2, x1: x + bw / 2, y0: top, y1: Math.max(bottom, y) };
    if (box.x0 < 0 || box.x1 > w || box.y0 < 0 || box.y1 > h) continue;
    if (boxes.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) continue;
    seen.add(cc); boxes.push(box); out.push({ cc, x, y, live });
  }
  return out;
}

// Where a country's flag goes when it would land on PG1's shield (France and
// Britain do): straight out from Dublin, clear of the shield, so nobody reads
// Ireland as part of somewhere else. The same point back if it is clear
// already. Pure (the tests).
export function clearOfShield([x, y], [sx, sy], keep, lift = 0) {
  const vx = x - sx; const vy = y - sy; const d = Math.hypot(vx, vy);
  if (d >= keep) return [x, y];
  const u = d > 0.5 ? [vx / d, vy / d] : [0.7, 0.7];
  return [sx + u[0] * keep, sy + u[1] * keep + lift];
}

// Where the sun is overhead now: [lat, lon]. The lit half of the globe is the real one.
export function subsolar(ms) {
  const d = new Date(ms); const day = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000; const b = 2 * Math.PI * (day - 81) / 365;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); let lon = -15 * (d.getUTCHours() + d.getUTCMinutes() / 60 + eot / 60 - 12); if (lon > 180) lon -= 360; if (lon < -180) lon += 360;
  return [23.44 * Math.sin(b), lon];
}

export { loadEarth };

export function createGlobe(canvas, { flagPx = 24, labels = true, codes = true } = {}) {
  const g = canvas.getContext('2d');
  const mark = new Image(); mark.src = '/brand/pg1-shield.svg'; loadEarth();
  return {
    flagPx,
    draw({ origins = [], arcs = [], lon = DUBLIN.lon, lat = 38, t = 0, zoom = 1, haze = 0, at = Date.now(), dpr = Math.min(2, globalThis.devicePixelRatio || 1) } = {}) {
      if (!g) return;
      const w = canvas.width; const h = canvas.height;
      const R = Math.min(w, h) * 0.44 * zoom; const cx = w / 2; const cy = h / 2;
      g.clearRect(0, 0, w, h);
      const earth = earthNow(); let real = false;
      if (earth) {
        // Never more pixels than a phone can fill: the arcs and flags stay sharp on top.
        const q = Math.min(1, 900 / Math.max(w, h)); const hits = arcs.filter((a) => CENTRES[a.cc] && a.age >= 0.375 && a.age < 0.9).map((a) => ({ dir: shieldHit(CENTRES[a.cc], [DUBLIN.lat, DUBLIN.lon]), age: (a.age - 0.375) * 1.9 }));
        const pic = earth.render({ w: Math.round(w * q), h: Math.round(h * q), R: R * q, cx: cx * q, cy: cy * q, lat, lon, sun: subsolar(at), at: [DUBLIN.lat, DUBLIN.lon], hits, haze, shield: Math.max(0, Math.min(1, 2.4 - zoom)) });
        if (pic) { g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, w, h); real = true; }
      }
      if (!real) {
      // The air round it, then the sea.
      const air = g.createRadialGradient(cx, cy, R * 0.97, cx, cy, R * 1.12);
      air.addColorStop(0, 'rgba(88,170,255,0.42)'); air.addColorStop(0.35, 'rgba(70,140,255,0.16)'); air.addColorStop(1, 'rgba(70,140,255,0)');
      g.fillStyle = air; g.beginPath(); g.arc(cx, cy, R * 1.12, 0, Math.PI * 2); g.fill();
      const sea = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R);
      sea.addColorStop(0, '#1c3f68'); sea.addColorStop(0.6, '#0d2140'); sea.addColorStop(1, '#050c1a');
      g.fillStyle = sea; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(111,216,255,0.35)'; g.lineWidth = Math.max(1, dpr * 0.8); g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
      // Graticule.
      g.strokeStyle = 'rgba(159,230,255,0.12)';
      for (let la = -60; la <= 60; la += 30) { g.beginPath(); let first = true; for (let lo = -180; lo <= 180; lo += 6) { const [x, y, v] = project(la, lo, lat, lon); if (!v) { first = true; continue; } if (first) g.moveTo(cx + x * R, cy + y * R); else g.lineTo(cx + x * R, cy + y * R); first = false; } g.stroke(); }
      for (let lo = -180; lo < 180; lo += 30) { g.beginPath(); let first = true; for (let la = -85; la <= 85; la += 5) { const [x, y, v] = project(la, lo, lat, lon); if (!v) { first = true; continue; } if (first) g.moveTo(cx + x * R, cy + y * R); else g.lineTo(cx + x * R, cy + y * R); first = false; } g.stroke(); }
      // The land: ice blue where it is day, city gold where it is night (now, for real).
      const [sla, slo] = subsolar(at); const sp0 = Math.sin(lat * RAD); const cp0 = Math.cos(lat * RAD); const ss = Math.sin(sla * RAD); const cs = Math.cos(sla * RAD);
      const small = R < 110 * dpr; const dot = Math.max(small ? 0.7 * dpr : 0.9 * dpr, R * 0.0066); const paths = [[], [], [], []];
      for (let i = 0; i < LAND.length; i += small ? 6 : 2) {
        const p = LAND[i] * RAD; const l = (LAND[i + 1] - lon) * RAD; const sp = Math.sin(p); const cp = Math.cos(p); const cl = Math.cos(l); const z = sp0 * sp + cp0 * cp * cl; if (z < 0.04) continue;
        const day = ss * sp + cs * cp * Math.cos((LAND[i + 1] - slo) * RAD) > -0.05; paths[(day ? 0 : 2) + (z < 0.34 ? 1 : 0)].push(cx + cp * Math.sin(l) * R, cy - (cp0 * sp - sp0 * cp * cl) * R, dot * (0.45 + 0.55 * z));
      }
      ['rgba(150,214,255,0.85)', 'rgba(150,214,255,0.4)', 'rgba(255,196,92,0.88)', 'rgba(255,196,92,0.4)'].forEach((c, k) => { const q = paths[k]; if (!q.length) return; g.fillStyle = c; g.beginPath(); for (let i = 0; i < q.length; i += 3) { g.moveTo(q[i] + q[i + 2], q[i + 1]); g.arc(q[i], q[i + 1], q[i + 2], 0, Math.PI * 2); } g.fill(); });
      }
      // PG1, in Dublin.
      const [dx, dy] = project(DUBLIN.lat, DUBLIN.lon, lat, lon);
      const pulse = 0.6 + 0.4 * Math.sin(t * 3); const over = Math.max(0, 1 - haze * 2) * Math.max(0, Math.min(1, 2.4 - zoom)); g.globalAlpha = real ? over : 1;
      const mh = SHIELD_RADIUS * R * 1.05; const logo = real && mh > 22 * dpr && mark.naturalWidth > 0;
      if (logo) g.drawImage(mark, cx + dx * R - (mh * mark.naturalWidth) / mark.naturalHeight / 2, cy + dy * R - mh * 0.55, (mh * mark.naturalWidth) / mark.naturalHeight, mh);
      else {
      g.fillStyle = `rgba(243,198,35,${0.35 * pulse})`; g.beginPath(); g.arc(cx + dx * R, cy + dy * R, 9 * dpr, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f3c623'; g.beginPath(); g.arc(cx + dx * R, cy + dy * R, 4 * dpr, 0, Math.PI * 2); g.fill();
      }
      // Arcs: every 24 h origin faintly, live ones bright (red: hostile traffic).
      const drawArc = (cc, strength, head = 1) => {
        const c = CENTRES[cc]; if (!c) return null;
        const pts = greatCircle(c, [DUBLIN.lat, DUBLIN.lon]);
        g.strokeStyle = `rgba(255,90,74,${strength})`; g.lineWidth = (1 + strength * 2) * dpr;
        g.beginPath(); let first = true;
        const stop = real ? Math.max(2, Math.round(pts.length * Math.max(0.5, 1 - SHIELD_RADIUS / (Math.acos(Math.min(1, Math.max(-1, Math.sin(c[0] * RAD) * Math.sin(DUBLIN.lat * RAD) + Math.cos(c[0] * RAD) * Math.cos(DUBLIN.lat * RAD) * Math.cos((c[1] - DUBLIN.lon) * RAD)))) || 1)))) : pts.length;
        const last = Math.max(1, Math.round(stop * head)); let tip = null;
        for (let i = 0; i < last; i++) {
          const [la, lo] = pts[i]; const [x, y, v] = project(la, lo, lat, lon);
          const lift = 1 + Math.sin((i / (pts.length - 1)) * Math.PI) * 0.12;
          if (!v) { first = true; continue; }
          if (first) g.moveTo(cx + x * R * lift, cy + y * R * lift); else g.lineTo(cx + x * R * lift, cy + y * R * lift);
          first = false; tip = [cx + x * R * lift, cy + y * R * lift];
        }
        if (strength > 0.4) { g.save(); g.globalAlpha = 0.25; g.lineWidth *= 3.2; g.stroke(); g.restore(); }
        g.stroke();
        if (real && strength > 0.4 && head < 1 && tip) { const f = g.createRadialGradient(tip[0], tip[1], 0, tip[0], tip[1], 9 * dpr); f.addColorStop(0, 'rgba(255,235,215,1)'); f.addColorStop(0.25, 'rgba(255,120,90,0.9)'); f.addColorStop(1, 'rgba(255,60,40,0)'); g.fillStyle = f; g.beginPath(); g.arc(tip[0], tip[1], 9 * dpr, 0, Math.PI * 2); g.fill(); }
        const [ox, oy, ov] = project(c[0], c[1], lat, lon);
        return ov ? [cx + ox * R, cy + oy * R] : null;
      };
      const shown = [];
      for (const [cc] of origins.slice(0, 12)) { const p = drawArc(cc, 0.28); if (p) shown.push([cc, p, false]); }
      for (const a of arcs) { const p = drawArc(a.cc, 0.95 * (1 - a.age * 0.6), Math.min(1, 0.25 + a.age * 2)); if (p) shown.push([a.cc, p, true]); }
      // Flags at the origins (at least flagPx CSS pixels).
      if (labels) {
        g.textAlign = 'center'; g.textBaseline = 'middle';
        const spots = shown.map(([cc, p, live]) => [cc, clearOfShield(p, [cx + dx * R, cy + dy * R], (real ? SHIELD_RADIUS * R : 9 * dpr) + flagPx * dpr * 1.5, flagPx * dpr * 0.6), live]);
        const from = new Map(shown.map(([cc, p]) => [cc, p]));
        const placed = labelLayout(spots, { flagPx: flagPx * dpr, codePx: codes ? 11 * dpr : 0, w: canvas.width, h: canvas.height });
        for (const { cc, x, y, live } of placed) {
          // A flag moved off the shield keeps a line and a dot to its own country.
          const p = from.get(cc);
          if (p && Math.hypot(p[0] - x, p[1] - y) > 1) { g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = Math.max(1, dpr); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(x, y - flagPx * dpr * 0.6); g.stroke(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(p[0], p[1], 2.2 * dpr, 0, Math.PI * 2); g.fill(); }
          g.font = `${Math.round(flagPx * dpr)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          g.fillStyle = '#ffffff'; g.fillText(flagOf(cc), x, y - flagPx * dpr * 0.6);
          if (codes) {
            g.font = `600 ${Math.round(11 * dpr)}px Inter, system-ui, sans-serif`;
            g.fillStyle = live ? '#ffffff' : 'rgba(255,255,255,0.75)'; g.fillText(cc, x, y + 9 * dpr); g.fillStyle = 'rgba(216,221,227,0.35)';
          }
        }
      }
      // The shield's own name, so the map says whose it is.
      if (logo && labels && codes) { g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(12 * dpr)}px Inter, system-ui, sans-serif`; g.lineWidth = 3 * dpr; g.strokeStyle = 'rgba(4,8,16,0.75)'; const ly = cy + dy * R - SHIELD_RADIUS * R - 10 * dpr; g.strokeText('Ireland', cx + dx * R, ly); g.fillStyle = '#ffd166'; g.fillText('Ireland', cx + dx * R, ly); }
      g.globalAlpha = 1;
      return { shown: shown.map(([cc]) => cc), real };
    }
  };
}
