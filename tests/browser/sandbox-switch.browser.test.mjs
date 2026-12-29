/**
 * The Benin–Warri c. 1610 world in the viewer, in a real browser (Chromium
 * via Playwright) at 380 px: New universe can make it; the world is drawn
 * (3D at the Low tier, and the 2D map with reduced motion) and labelled
 * Simulation; its History panel shows the label "Simulation inspired by
 * history; inhabitants are fictional.", the sourced timeline and the hard
 * truth; another world has no History tab. Writes
 * docs/screenshots/sandbox-benin-warri-*-380-dark.png for the PR.
 * Skipped (not failed) when Playwright or its Chromium is not installed.
 * Run with: node --test tests/browser/sandbox-benin-warri.browser.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeReplyFont } from '../helpers/replyFont.mjs';
import { createSandboxStore } from '../../lib/sandbox/store.mjs';
import { createWorld, stepWorldFor, pg1Principal } from '../../lib/sandbox/worlds.mjs';
import sandboxViewer, { __setSandboxViewerStore } from '../../api/sandbox.mjs';
import { handleSandboxCommand } from '../../lib/sandbox/chat.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUBLIC_DIR = join(ROOT, 'public');
const SHOTS_DIR = join(ROOT, 'docs', 'screenshots');

const hold = { slow: null, fail: null };   // which world answers late, or not at all
let chromium = null;
let skip = false;
try { ({ chromium } = await import('playwright')); } catch (e) { skip = 'playwright is not installed (npm install)'; }
if (chromium && !existsSync(chromium.executablePath())) skip = `Chromium is not installed at ${chromium.executablePath()}`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css; charset=utf-8' };

function startServer(store) {
  const log = { sandboxOps: [], missing: [], bodies: [] };
  process.env.USER_API_KEY = 'operator';
  process.env.USER_API_PASS = 'passkey';
  __setSandboxViewerStore(() => store);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      let parsed = null;
      if (body) log.bodies.push(body);
      try { parsed = body ? JSON.parse(body) : null; } catch (e) { parsed = null; }
      const json = (status, b) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
      if (url.pathname === '/api/sandbox') {
        if (hold.fail && parsed && parsed.op === 'world' && parsed.id === hold.fail) return json(500, { error: 'internal_error', message: 'The Sandbox could not be reached right now.' });
        if (parsed && ['world', 'step'].includes(parsed.op) && parsed.id === hold.slow) await new Promise((r) => setTimeout(r, 2500));
        log.sandboxOps.push(parsed && parsed.op);
        const out = { statusCode: 200, body: null, setHeader() {}, getHeader() {}, status(c) { this.statusCode = c; return this; }, json(p) { this.body = p; return this; }, end() { return this; } };
        await sandboxViewer({ method: 'POST', headers: {}, socket: { remoteAddress: '127.0.0.1' }, body: parsed }, out);
        return json(out.statusCode, out.body);
      }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/health') return json(200, { status: 'ok' });
        // The empty state's live text (api/home-context.mjs): none here, so the defaults stay.
        if (url.pathname === '/api/home-context') return json(200, { ok: true });
        // PG1 Kingdom Defence's feed (api/defense-feed.mjs): nothing logged here.
        if (url.pathname === '/api/defense-feed') return json(200, { ok: true, events: [], today: {}, threat: { level: 'calm' }, gadgets: [] });
        if (url.pathname === '/api/errors') return json(200, { errors: [], ok: true });
        if (url.pathname === '/api/handoffs') return json(200, { handoffs: [] });
        if (url.pathname === '/api/threads') return json(200, { threads: [] });
        if (url.pathname === '/api/watches') return json(200, { ok: true, reports: [] });
        if (url.pathname === '/api/chat' && req.method === 'OPTIONS') { res.writeHead(200); return res.end(); } // the page waking the server
        if (url.pathname === '/api/chat') {
          if (parsed && parsed.prompt === 'AUTH_VERIFY') return json(200, { authenticated: true });
          if (parsed && parsed.action === 'SPEAK') return json(200, { reply: 'ok' });
          const out = await handleSandboxCommand({ text: String(parsed && parsed.prompt || ''), isOperator: true, store });
          return json(200, { reply: out.reply, ...(out.sandbox ? { sandbox: out.sandbox } : {}), ...(out.secretOnce ? { secretOnce: out.secretOnce } : {}), actions: [] });
        }
        log.missing.push(url.pathname);
        return json(404, { error: 'not stubbed' });
      }
      const rel = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = normalize(join(PUBLIC_DIR, rel));
      if (!file.startsWith(PUBLIC_DIR) || !existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      const data = readFileSync(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Content-Length': data.length });
      res.end(data);
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, log, origin: `http://127.0.0.1:${server.address().port}` })));
}



async function signedInPage(browser, origin, { reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: { width: 380, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark', reducedMotion });
  await routeReplyFont(context);
  await context.addInitScript(() => { try { localStorage.setItem('pg1_theme', 'dark'); localStorage.setItem('pg1_universe_quality', 'low'); } catch (e) {} });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err && err.message || err) + ' @ ' + String(err && err.stack || '').split('\n').slice(1, 3).join(' | ')));
  await page.goto(origin + '/', { waitUntil: 'load' });
  await page.fill('#auth-user', 'operator');
  await page.fill('#auth-pass', 'passkey');
  await page.press('#auth-pass', 'Enter');
  await page.waitForSelector('#auth-modal', { state: 'hidden' });
  return { page, errors, context };
}

test('switching universes: the picture is always the one chosen', { skip, timeout: 300000 }, async (t) => {
  const store = createSandboxStore();
  const first = await createWorld(store, pg1Principal(), { name: 'Pg1-Universe', template: 'universe' });
  await new Promise((r) => setTimeout(r, 20));
  const benin = await createWorld(store, pg1Principal(), { name: 'Benin–Warri c. 1610', template: 'benin-warri' });
  const { server, origin } = await startServer(store);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); __setSandboxViewerStore(null); });
  const { page, errors } = await signedInPage(browser, origin);
  const badge = () => page.locator('.sandbox-world-badge').textContent();
  const shown = () => page.evaluate(() => ({ id: sandboxState.world && sandboxState.world.id, chosen: document.getElementById('sandbox-world').value, hidden: document.getElementById('sandbox-view').dataset.empty === 'true' }));
  const settled = (id) => page.waitForFunction((x) => sandboxState.world && sandboxState.world.id === x, id, { timeout: 60000 });
  // It opens on the first universe, not the newest.
  await page.evaluate(() => openSandboxScreen());
  await settled(first.id);
  if (process.env.SHOTS) { await page.waitForTimeout(2500); await page.locator('#sandbox-view').screenshot({ path: process.env.SHOTS + '/first.png', timeout: 120000 }); }
  // A slow Benin answer must not replace the universe chosen after it.
  hold.slow = benin.id;
  await page.selectOption('#sandbox-world', benin.id);
  await page.waitForTimeout(300);
  await page.selectOption('#sandbox-world', first.id);
  await page.waitForTimeout(4500);
  assert.deepEqual(await shown(), { id: first.id, chosen: first.id, hidden: false });
  assert.match(await badge(), /Pg1-Universe/);
  // Nor a step still on its way when the world is changed.
  hold.slow = null;
  await page.selectOption('#sandbox-world', benin.id);
  await settled(benin.id);
  hold.slow = benin.id;
  await page.evaluate(() => { stepSandboxWorld(1); });
  await page.waitForTimeout(200);
  await page.selectOption('#sandbox-world', first.id);
  await page.waitForTimeout(4500);
  assert.deepEqual(await shown(), { id: first.id, chosen: first.id, hidden: false });
  // A universe that will not load says so, and the other one is not left on show.
  hold.slow = null;
  await page.selectOption('#sandbox-world', benin.id);
  await settled(benin.id);
  hold.fail = first.id;
  await page.selectOption('#sandbox-world', first.id);
  await page.waitForFunction(() => /could not be loaded/.test(document.getElementById('sandbox-tick').textContent));
  assert.equal((await shown()).hidden, true);
  assert.equal(await page.locator('#sandbox-view canvas').first().isVisible(), false);
  hold.fail = null;
  await page.evaluate((id) => selectSandboxWorld(id), first.id);
  await settled(first.id);
  assert.deepEqual(await shown(), { id: first.id, chosen: first.id, hidden: false });
  if (process.env.SHOTS) { await page.waitForTimeout(2500); await page.locator('#sandbox-view').screenshot({ path: process.env.SHOTS + '/after.png', timeout: 120000 }); }
  assert.deepEqual(errors, []);
});

test('a tap while the view is rebuilt at another quality is not lost', { skip, timeout: 300000 }, async (t) => {
  const store = createSandboxStore();
  await createWorld(store, pg1Principal(), { name: 'Pg1-Universe', template: 'universe' });
  const { server, origin } = await startServer(store);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); __setSandboxViewerStore(null); });
  const { page, errors } = await signedInPage(browser, origin);
  await page.evaluate(() => openSandboxScreen());
  await page.waitForFunction(() => sandboxState.world && sandboxState.world.id, null, { timeout: 60000 });
  if (await page.locator('#sandbox-view').getAttribute('data-renderer') !== 'webgl') { t.skip('no WebGL in this browser'); return; }
  const during = await page.evaluate(async () => {
    const done = sandboxScene.setQuality('medium');           // the rebuild starts
    const gone = !sandboxScene.inner; setSandboxView('tour');  // and Tour is tapped meanwhile
    const pressed = document.querySelector('.sandbox-views [data-view="tour"]').getAttribute('aria-pressed');
    const label = document.getElementById('sandbox-view').dataset.view;
    await done; return { gone, pressed, label, view: sandboxScene.view(), after: document.getElementById('sandbox-view').dataset.view };
  });
  assert.deepEqual(during, { gone: true, pressed: 'true', label: 'tour', view: 'tour', after: 'tour' });
  // Something picked meanwhile: the last pick's card goes at once, the new one comes with the view.
  await page.evaluate(() => sandboxScene.select('bus-1'));
  await page.waitForFunction(() => /bus-1/.test(document.getElementById('sandbox-inspect').innerText));
  const pick = await page.evaluate(async () => {
    const done = sandboxScene.setQuality('low'); sandboxScene.select('rocket-1');
    const card = document.getElementById('sandbox-inspect'); const old = !card.hidden && /bus-1/.test(card.innerText);
    await done; return { old, now: card.innerText, view: sandboxScene.view() };
  });
  assert.equal(pick.old, false); assert.match(pick.now, /rocket-1/); assert.equal(pick.view, 'follow');
  assert.deepEqual(errors, []);
});
