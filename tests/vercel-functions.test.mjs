/**
 * What Vercel's free plan accepts: at most 12 server functions, jobs once a
 * day at most, 300 s a function. And the grouped routes: every api/ file with
 * a handler is reachable, internal helpers are not.
 * Run with: node --test tests/vercel-functions.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler, { ROUTES, routeOf, config } from '../server/vercel-entry.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const files = (function walk(d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.m?js$/.test(f) ? [relative(ROOT, p).split('\\').join('/')] : []; }); })(join(ROOT, 'api'));
const own = vercel.builds.filter((b) => b.use === '@vercel/node' && b.src.startsWith('api/')).map((b) => b.src);
const route = (f) => '/' + f.replace(/\.m?js$/, '');

test('10 functions or fewer of ours are built (Next.js adds two of its own; the plan allows 12)', () => {
  assert.ok(vercel.builds.every((b) => !b.src.includes('*')), 'no pattern that could grow by itself');
  assert.ok(vercel.builds.filter((b) => b.use === '@vercel/node').length <= 10);
});

test('no job more than once a day, no function over 300 s', () => {
  for (const c of vercel.crons) { const [m, h] = c.schedule.split(' '); assert.match(m, /^\d+$/, c.path); assert.match(h, /^\d+$/, c.path); assert.ok(ROUTES[c.path], c.path); }
  assert.equal(config.maxDuration, 300);
  for (const f of files) for (const m of readFileSync(join(ROOT, f), 'utf8').matchAll(/maxDuration: (\d+)/g)) assert.ok(Number(m[1]) <= 300, f);
});

test('every api file with a handler is served, once; helpers and dead modules are not', () => {
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    const live = !f.startsWith('api/lib/') && /export default|export const POST/.test(src);
    const n = Number(own.includes(f)) + Number(Object.hasOwn(ROUTES, route(f)));
    assert.equal(n, live ? 1 : 0, `${f}: ${live ? 'must be served once' : 'must not be served'}`);
  }
  const to = new Map(vercel.rewrites.map((r) => [r.source, r.destination]));
  for (const f of own) assert.equal(to.get(route(f)), '/' + f);
  const last = vercel.rewrites.at(-1);
  assert.deepEqual(last, { source: '/api/:path*', destination: '/server/vercel-entry.mjs' }, 'the group comes last, after the routes of their own');
});

test('only exact route names pass', () => {
  assert.equal(routeOf('/api/health?x=1'), '/api/health');
  assert.equal(routeOf('/api/health/'), '/api/health');
  assert.equal(routeOf('/api/health.mjs'), '/api/health');
  assert.equal(routeOf('/status'), '/api/status');
  assert.equal(routeOf('/.well-known/jwks.json'), '/api/signing-key');
  for (const u of ['/api/lib/github-tools', '/api/../lib/secretGuard', '/api/%2e%2e/lib/x', '/api/health%00', '//evil.test/api/nope', '/server/vercel-entry.mjs', '/__proto__', '/constructor', '/api/', '', null]) assert.equal(routeOf(u), null, String(u));
});

test('an unknown route is a 404; a known one reaches its own handler', async () => {
  const res = () => ({ code: null, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, end() { return this; } });
  let r = res(); await handler({ url: '/api/nope', method: 'GET', headers: {} }, r); assert.equal(r.code, 404);
  r = res(); await handler({ url: '/api/status-audit', method: 'GET', headers: {} }, r); assert.equal(r.code, 200);
  r = res(); await handler({ url: '/api/heartbeat/pulse', method: 'GET', headers: {} }, r); assert.ok([401, 403].includes(r.code), 'the job routes still ask for their key');
});

test('every grouped route loads', async () => {
  for (const [k, load] of Object.entries(ROUTES)) assert.equal(typeof (await load()).default, 'function', k);
});
