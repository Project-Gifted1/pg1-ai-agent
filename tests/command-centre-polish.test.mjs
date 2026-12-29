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
