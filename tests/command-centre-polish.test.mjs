// The Command Centre's page: protected like the others, nothing fetched from a
// font host, the strip in plain words, and the server woken before it is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { miniLine, normalizeEvent } from '../public/kingdom/kingdom-data.js';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'); const page = read('public/index.html');
test('the main page cannot be framed, sniffed or fed a script from elsewhere, and only it may ask for the camera and microphone', () => {
  const v = JSON.parse(read('vercel.json'));
  for (const source of ['/', '/index.html']) { const h = Object.fromEntries(v.headers.find((x) => x.source === source).headers.map((k) => [k.key, k.value])); assert.match(h['Content-Security-Policy'], /frame-ancestors 'none'/); assert.match(h['Content-Security-Policy'], /object-src 'none'; base-uri 'none'/); assert.match(h['Content-Security-Policy'], /script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval';/); assert.doesNotMatch(h['Content-Security-Policy'], /'unsafe-eval'|\*(?:;|$)/); assert.equal(h['X-Frame-Options'], 'DENY'); assert.equal(h['X-Content-Type-Options'], 'nosniff'); assert.match(h['Permissions-Policy'], /camera=\(self\), microphone=\(self\).*geolocation=\(\)/); }
});
test('every font is our own: no request to a font host', () => { assert.doesNotMatch(page, /googleapis|gstatic/); for (const m of page.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)) assert.ok(existsSync(new URL(`../public${m[1]}`, import.meta.url)), m[1]); assert.match(page, /font-family: "Source Serif 4"; font-style: italic/); });
test('the strip says what happened in plain words', () => {
  const e = (o) => normalizeEvent({ id: 'abcdef0123456780', role: 'attacker', kind: 'check_verdict', gadget: 'truth_lens', check: 'check_agent_message', verdict_code: 'suspicious', reasons: ['ENCODED_BLOB'], severity: 'medium', count: 1, country_code: 'DE', time: '2026-12-29T00:23:00Z', last: '2026-12-29T00:23:00Z', ...o });
  assert.equal(miniLine(e({})), 'Flagged message from DE'); assert.equal(miniLine(e({ gadget: 'phishing_net', count: 3, country_code: null })), 'Flagged domain ×3'); assert.equal(miniLine(null), ''); assert.ok(miniLine(e({ role: 'kingdom', gadget: 'seal_forge' })).length > 5);
  assert.doesNotMatch(miniLine(e({})), /_|check/);
});
test('the wake-up is one empty request, for the signed-in operator, at most every four minutes', () => { const f = page.slice(page.indexOf('function wakeServer()'), page.indexOf('function wakeServer()') + 420); assert.match(f, /!sessionUser \|\| document\.hidden/); assert.match(f, /WAKE_EVERY_MS\) return/); assert.match(f, /method: 'OPTIONS'/); assert.doesNotMatch(f, /body|pass/); assert.match(page, /WAKE_EVERY_MS = 240000/); });
test('the globe has the real continents, and day where it is day', async () => {
  const { LAND } = await import('../public/kingdom/kingdom-land.js'); const { subsolar } = await import('../public/kingdom/kingdom-globe.js');
  assert.ok(LAND.length / 2 > 3000 && LAND.length / 2 < 4000); const near = (la, lo, d = 2.5) => { for (let i = 0; i < LAND.length; i += 2) if (Math.hypot(LAND[i] - la, (LAND[i + 1] - lo) * Math.cos(la * Math.PI / 180)) < d) return true; return false; };
  for (const [la, lo] of [[53.3, -7.5], [51, 10], [40, -100], [56, -106], [-10, -52], [47, 2], [9, 8], [-25, 134]]) assert.ok(near(la, lo), `land at ${la}, ${lo}`); for (const [la, lo] of [[40, -40], [0, -150], [-30, 80], [30, -60]]) assert.ok(!near(la, lo), `sea at ${la}, ${lo}`);
  const noon = subsolar(Date.UTC(2026, 11, 21, 12)); assert.ok(Math.abs(noon[0] + 23.4) < 0.6 && Math.abs(noon[1]) < 3, String(noon)); assert.ok(Math.abs(subsolar(Date.UTC(2026, 5, 21, 0))[0] - 23.4) < 0.6 && Math.abs(subsolar(Date.UTC(2026, 5, 21, 0))[1]) > 175);
});
test('the realistic Earth: our own small pictures, credited, and a backup when it cannot run', async () => {
  const earth = await import('../public/kingdom/kingdom-earth.js'); const { attributionsMarkdown } = await import('../lib/attributions.mjs'); const { statSync } = await import('node:fs');
  let total = 0; for (const src of earth.EARTH_IMAGES) { assert.match(src, /^\/kingdom\/[a-z-]+\.webp$/, 'same origin only'); total += statSync(new URL(`../public${src}`, import.meta.url)).size; }
  assert.ok(total < 600000, `${total} bytes: small enough for a phone on 4G`);
  assert.equal(earth.earthNow(), null, 'nothing is ready until its pictures are: the dotted globe draws'); assert.equal(await earth.loadEarth(), null, 'a place that cannot run it says so and never throws');
  const code = read('public/kingdom/kingdom-earth.js'); assert.doesNotMatch(code, /https?:|fetch\(|eval|innerHTML|new Function/); assert.match(read('public/kingdom/kingdom-globe.js'), /if \(!real\)/);
  const hit = earth.shieldHit([40, -98], [53.35, -6.26]); assert.ok(Math.abs(Math.hypot(...hit) - 1) < 1e-9); const d = earth.unit(53.35, -6.26); assert.ok(hit[0] * d[0] + hit[1] * d[1] + hit[2] * d[2] > 0.5, 'a knock lands on the outside of the shield');
  const md = attributionsMarkdown(); assert.match(md, /NASA/); assert.match(md, /Tom Patterson/); assert.match(md, /not live weather/); assert.doesNotMatch(md, /third-party models, textures/);
});
test('no flag sits on the shield over Ireland, and the shield says where it is', async () => {
  const { clearOfShield, project } = await import('../public/kingdom/kingdom-globe.js'); const { CENTRES, DUBLIN } = await import('../public/kingdom/kingdom-data.js');
  const R = 400; const at = (la, lo) => { const [x, y] = project(la, lo, 38, -30); return [x * R, y * R]; }; const d = at(DUBLIN.lat, DUBLIN.lon); const keep = 0.13 * R + 39;
  for (const cc of ['FR', 'GB', 'DE', 'NL', 'BE']) { const p = clearOfShield(at(...CENTRES[cc]), d, keep); assert.ok(Math.hypot(p[0] - d[0], p[1] - d[1]) >= keep - 1e-6, cc); }
  const us = at(...CENTRES.US); assert.deepEqual(clearOfShield(us, d, keep), us, 'a country that is clear stays put'); assert.ok(clearOfShield(at(...CENTRES.FR), d, keep)[1] > d[1], 'France stays south of Ireland');
  assert.ok(clearOfShield(d, d, keep).every(Number.isFinite)); assert.match(read('public/kingdom/kingdom-globe.js'), /fillText\('Ireland'/);
});
