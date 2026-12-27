/**
 * server/index.mjs: PG1 without Vercel. Which routes each role answers, that
 * a caller cannot choose its own address, and that files outside public/ (or
 * outside the role) are never served. Nothing here reaches a network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHandler, apiAllowed, listRoutes, parseBody, roleOf, clientAddress, sourceToRegExp, loadHostConfig, PUBLIC_API, MAX_BODY_BYTES } from '../server/index.mjs';
import { resolveSiteUrl, DEFAULT_SITE_URL } from '../lib/siteUrl.mjs';

async function withServer(opts, fn) {
  const s = http.createServer(createHandler({ log: () => {}, ...opts }));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  // http.request, not fetch: fetch would tidy "/../" before sending it.
  const get = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(c).toString('utf8') })); });
    r.on('error', reject); r.end(body);
  });
  try { await fn(get); } finally { s.closeAllConnections(); s.close(); }
}

test('an unset or unknown PG1_ROLE is "public", never the operator side', () => {
  for (const v of [undefined, '', 'admin', 'ALLL']) assert.equal(roleOf({ PG1_ROLE: v }), 'public');
  assert.equal(roleOf({ PG1_ROLE: ' All ' }), 'all');
});

test('public role: every api file not on the public list is refused, the operator ones by name', () => {
  const routes = [...listRoutes().keys()];
  for (const p of PUBLIC_API) assert.ok(routes.includes(p), `${p} exists`);
  assert.deepEqual(routes.filter((r) => apiAllowed('public', r)).sort(), [...PUBLIC_API].sort());
  for (const r of ['/api/chat', '/api/ioc', '/api/feeds/ioc', '/api/security', '/api/operator/daily', '/api/autonomous/tick', '/api/video-render', '/api/sandbox', '/api/threads', '/api/handoffs', '/api/watches', '/api/defense-feed']) assert.equal(apiAllowed('public', r), false, r);
  for (const role of ['public', 'command', 'all']) for (const r of ['/api/hooks/github', '/api/lib/github-tools', '/api/deployment/production-merge']) assert.equal(apiAllowed(role, r), false, `${role} ${r}`);
});

test('public role over HTTP: checks and pages answer; chat, the app page and odd paths do not', async () => {
  await withServer({ role: 'public', env: {} }, async (get) => {
    assert.equal((await get('/about')).status, 200);
    assert.equal((await get('/pricing')).status, 200);
    assert.equal((await get('/')).headers.location, '/about');
    const list = await get('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    assert.equal(list.status, 200);
    assert.ok(list.text.includes('check_swap_intent'));
    for (const p of ['/api/chat', '/api/chat/', '/api//chat', '/api/../api/chat', '/api/%63hat', '/API/chat', '/index.html', '/commands.json', '/lab/', '/kingdom/', '/sandbox/', '/../package.json', '/docs/../../package.json', '/docs/%2e%2e/%2e%2e/package.json', '/docs/%2e%2e/index.html', '/docs/..%2findex.html', '/about/..%5c..%5cpackage.json', '/%00', '/%E0%A4%A']) {
      const r = await get(p, { method: 'GET' });
      assert.equal(r.status, 404, `${p} -> ${r.status}`);
    }
    for (const p of ['/api/chat', '/api/%63hat']) assert.equal((await get(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 200, false, p);
  });
});

test('command role: the app page and chat answer (chat asks for sign-in); paid routes are refused', async () => {
  await withServer({ role: 'command', env: {} }, async (get) => {
    assert.equal((await get('/')).status, 200);
    assert.equal((await get('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"hi"}' })).status, 401);
    assert.equal((await get('/api/mcp', { method: 'POST', body: '{}' })).status, 404);
  });
});

test('client address: a caller cannot pick its own', () => {
  const req = (headers) => ({ headers, socket: { remoteAddress: '10.0.0.9' } });
  assert.equal(clientAddress(req({ 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' }), {}), '10.0.0.9');
  assert.equal(clientAddress(req({ 'x-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '5.6.7.8' }), { RENDER: 'true' }), '5.6.7.8');
  assert.equal(clientAddress(req({ 'x-forwarded-for': '1.2.3.4' }), { RENDER: 'true' }), '10.0.0.9');
});

test('bodies: JSON, invalid JSON, forms, text and the size limit', async () => {
  assert.deepEqual(parseBody(Buffer.from('{"a":1}'), 'application/json; charset=utf-8'), { a: 1 });
  assert.throws(() => parseBody(Buffer.from('{'), 'application/json'), (e) => e.status === 400);
  assert.deepEqual({ ...parseBody(Buffer.from('a=1&b=2'), 'application/x-www-form-urlencoded') }, { a: '1', b: '2' });
  assert.equal(parseBody(Buffer.from('hi'), 'text/plain'), 'hi');
  await withServer({ role: 'public', env: {} }, async (get) => {
    assert.equal((await get('/api/swap-intent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400);
    assert.equal((await get('/api/swap-intent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(MAX_BODY_BYTES + 1) }).catch(() => ({ status: 413 }))).status, 413);
  });
});

test('vercel.json headers and rewrites apply here too', async () => {
  const cfg = loadHostConfig();
  assert.ok(sourceToRegExp('/docs/(.*)').test('/docs/agents'));
  assert.ok(!sourceToRegExp('/llms.txt').test('/llmsxtxt'));
  const src = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers.map((h) => h.source).find((s) => s.startsWith('/api/:path'));
  assert.ok(sourceToRegExp(src).test('/api/ioc/context'));
  assert.ok(!sourceToRegExp(src).test('/api/mcp'));
  assert.equal(cfg.rewrites.get('/.well-known/jwks.json'), '/api/signing-key');
  await withServer({ role: 'public', env: {} }, async (get) => {
    assert.match((await get('/keys')).headers['content-security-policy'], /default-src 'self'/);
    assert.equal((await get('/.well-known/jwks.json')).status, 200);
  });
});

test('PG1_PUBLIC_URL: only a plain https origin is taken; signed answers and the JWKS link follow it', () => {
  assert.equal(resolveSiteUrl('https://pg1-checks.onrender.com/'), 'https://pg1-checks.onrender.com');
  for (const v of ['', 'http://x.example', 'https://x.example/path', 'https://u:p@x.example', 'javascript:alert(1)', 'nonsense']) assert.equal(resolveSiteUrl(v), DEFAULT_SITE_URL, v);
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "const s=await import('./lib/signing.mjs');const p=await import('./lib/plans.mjs');console.log(s.JWKS_URL, p.PRICING_URL)"], { cwd: new URL('..', import.meta.url), env: { ...process.env, PG1_PUBLIC_URL: 'https://pg1-checks.onrender.com' }, encoding: 'utf8' });
  assert.match(r.stdout, /https:\/\/pg1-checks\.onrender\.com\/\.well-known\/pg1-signing-key https:\/\/pg1-checks\.onrender\.com\/pricing/);
});
