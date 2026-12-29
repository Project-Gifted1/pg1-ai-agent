/**
 * The scientist's report card (public/index.html reportCardHtml): it shows the
 * right scene, escapes what it is given, fits a small phone, moves only for
 * the newest report, and stands still with reduced motion on.
 * Run with: node --test tests/browser/report-card.browser.test.mjs
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { composeReport } from '../../lib/watches/report.mjs';

let chromium = null; try { ({ chromium } = await import('playwright')); } catch (e) { /* not installed */ }
const exe = process.env.PG1_CHROMIUM || (chromium && (() => { try { return chromium.executablePath(); } catch (e) { return ''; } })());
const skip = !chromium || !exe || !existsSync(exe) ? 'Chromium is not installed' : false;
const R = 'Project-Gifted1/pg1-ai-agent';
const make = (type, id, state, info, n) => ({ id: `r${n}`, created_at: '2026-12-28T16:35:00Z', target_type: type, ...composeReport({ target_type: type, target_id: id }, { state, info }) });
const REPORTS = [
  make('pr', `${R}#487`, 'ci_success', { title: '[lab e2fd20c0] Prototype: check_mcp_server_security', ci: { passed: ['npm test', 'browser tests', '3D browser tests (city)', '3D browser tests (life)', 'GitGuardian Security Checks', 'project tests'] } }, 1),
  make('pr', `${R}#9`, 'ci_failure', { title: `<img src=x onerror="window.hacked=1"> ${'a_very_long_name_'.repeat(6)}`, ci: { failing: ['npm test'] } }, 2),
  make('lab', 'b436c2d7-dbfc-4c2c-86dd-370be7832439', 'failed', { exp: { kind: 'code', goal: 'Prototype: check_mcp_server_security. Before', spent_usd: 0, budget_usd: 2, error: 'test: the lab test run failed', result: { stages: { build: { ok: true }, test: { ok: false } }, code: { tests: { passed: false, summary: 'the exam: 11 of 16 right, 0 false alarms (needs every practice case, 13 in all' } } } } }, 3),
  make('lab', 'b436c2d7-dbfc-4c2c-86dd-370be7832430', 'failed', { exp: { kind: 'code', goal: 'Prototype: check_x. Before', spent_usd: 0, budget_usd: 2, error: 'stopped' } }, 4),
  { id: 'old', created_at: '2026-12-28T16:35:00Z', target_type: 'pr', title: 'x', body: 'x', actions: [{ kind: 'report_card', card: { tone: 'good', kicker: 'k', heading: 'An older report', chip: 'Checks passed', text: 't', next: 'n' } }] }
];
let server; let browser;
before(async () => {
  if (skip) return;
  const html = readFileSync(new URL('../../public/index.html', import.meta.url));
  server = http.createServer((q, r) => { if (q.url.split('?')[0] === '/') { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); } else { r.writeHead(404); r.end(); } });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); browser = await chromium.launch({ ...(process.env.PG1_CHROMIUM ? { executablePath: exe } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { if (browser) await browser.close(); if (server) server.close(); });
async function open(reducedMotion) {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 }, reducedMotion });
  await page.route('**/*', (route) => (route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort()));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate((list) => { const c = document.getElementById('chat-container'); document.body.append(c); c.style.cssText = 'display:block;position:fixed;inset:0;z-index:99999;overflow:auto'; list.forEach((r) => window.appendReport(r)); }, REPORTS);
  return page;
}
test('the scientist presents each report: scene, words, stages; safe text; fits 320 px; only the newest moves', { skip }, async () => {
  const page = await open('no-preference');
  const seen = await page.evaluate(() => [...document.querySelectorAll('.report-card')].map((c) => ({ tone: c.dataset.tone, live: c.classList.contains('is-live'), heading: c.querySelector('.report-card-heading').textContent, board: [...c.querySelectorAll('.ps-row')].map((x) => `${x.querySelector('.ps-yes') ? '+' : '-'}${x.querySelector('text').textContent}`), flask: c.querySelectorAll('.ps-loop').length, fits: [...c.querySelectorAll('.ps-word')].every((x) => { const b = x.getBoundingClientRect(); const o = c.querySelector('.ps-board').getBoundingClientRect(); return b.left > o.left && b.right < o.right && b.top > o.top && b.bottom < o.bottom; }), points: c.querySelectorAll('.report-points li').length, wide: c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > innerWidth, img: c.querySelectorAll('img').length, stages: c.querySelectorAll('.lab-track li').length, moving: getComputedStyle(c.querySelector('.ps-arm')).animationName })));
  // Real words beside every tick and cross: no blank lines, none made up.
  assert.deepEqual(seen.map((s) => s.board), [['+Main tests', '+Browser tests', '+3D City tests', '+Scan for keys'], ['-Main tests'], ['+Built', '-Tested', '-Exam: 11 of 16'], [], ['+Checks passed']]);
  assert.deepEqual(seen.map((s) => s.flask), [0, 0, 0, 1, 0]); assert.deepEqual(seen.map((s) => s.points), [4, 1, 3, 0, 0]); assert.ok(seen.every((s) => s.fits), 'the words stay on the board');
  assert.deepEqual(seen.map((s) => s.live), [false, false, false, false, true]); assert.deepEqual(seen.map((s) => s.moving), ['none', 'none', 'none', 'none', 'ps-work']);
  assert.equal(seen[0].heading, 'Check MCP server security'); assert.ok(seen.every((s) => !s.wide && s.img === 0)); assert.equal(await page.evaluate(() => window.hacked), undefined); assert.ok(seen[2].stages >= 3);
  assert.equal(await page.locator('.lab-card').count(), 0, 'one card a report, not two');
  await page.close();
});
test('Listen: PG1 reads the report in the chosen voice, on a tap only; his mouth moves; a second tap stops; Copy still has the words', { skip }, async () => {
  const page = await open('no-preference'); const asked = [];
  // One second of quiet sound, long enough to see it play.
  const wav = Buffer.alloc(44 + 48000); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 48000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(48000, 40);
  await page.route('**/api/chat', (route) => { asked.push(route.request().postDataJSON()); return route.fulfill({ json: { audio: wav.toString('base64'), audioMimeType: 'audio/wav', audioStatus: 'SUCCESS' } }); });
  const card = page.locator('.report-card').first(); const btn = card.locator('.report-listen'); await page.waitForTimeout(200); assert.equal(asked.length, 0);
  await btn.click(); await page.waitForFunction(() => document.querySelector('.report-card').classList.contains('is-speaking'));
  assert.equal(asked[0].action, 'SPEAK'); assert.equal(asked[0].prompt, 'Check MCP server security. Every check that counts has passed. Passed: main tests, browser tests, 3d city tests, scan for keys. Next: Nothing yet. PG1 asks you on a card before it merges.');
  assert.equal((await btn.innerText()).trim(), 'Stop'); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.ps-smile')).animationName), 'ps-talk'); assert.equal(await page.locator('.report-card.is-speaking').count(), 1);
  await btn.click(); await page.waitForFunction(() => !document.querySelector('.is-speaking')); assert.equal((await btn.innerText()).trim(), 'Listen'); assert.equal(asked.length, 1);
  await btn.click(); await page.waitForFunction(() => document.querySelector('.is-speaking')); await page.waitForFunction(() => !document.querySelector('.is-speaking'), null, { timeout: 8000 }); assert.equal((await btn.innerText()).trim(), 'Listen', 'back to Listen when it ends');
  assert.match(await page.evaluate(() => document.querySelector('.report-card .message-text').innerText), /Every check that counts has passed/);
  await page.close();
});
test('he points at each line while it is read: in order, board and list together, and stops when the voice does', { skip }, async () => {
  const page = await open('no-preference');
  // Ten seconds of quiet sound: long enough to see him go down the list.
  const n = 480000; const wav = Buffer.alloc(44 + n); wav.write('RIFF', 0); wav.writeUInt32LE(36 + n, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n, 40);
  await page.route('**/api/chat', (route) => route.fulfill({ json: { audio: wav.toString('base64'), audioMimeType: 'audio/wav', audioStatus: 'SUCCESS' } }));
  await page.evaluate(() => { window.seen = []; const card = document.querySelector('.report-card'); setInterval(() => { const rows = [...card.querySelectorAll('.ps-row')].findIndex((r) => r.classList.contains('is-read')); const li = [...card.querySelectorAll('.report-points li')].findIndex((r) => r.classList.contains('is-read')); const last = window.seen.at(-1); if (rows >= 0 && (!last || last.row !== rows)) window.seen.push({ row: rows, li, card }); const cur = window.seen.at(-1);
    if (rows >= 0 && cur) { const d = card.querySelector('.ps-dot').getBoundingClientRect(); const b = card.querySelectorAll('.ps-box')[rows].getBoundingClientRect(); cur.off = Math.hypot(d.x + d.width / 2 - b.x, d.y + d.height / 2 - (b.y + b.height / 2)) / b.width; } }, 40); });
  await page.locator('.report-card').first().locator('.report-listen').click();
  await page.waitForFunction(() => window.seen.length === 4, null, { timeout: 12000 }); await page.waitForTimeout(500);
  const seen = await page.evaluate(() => window.seen.map(({ row, li, off }) => ({ row, li, off })));
  assert.deepEqual(seen.map((s) => [s.row, s.li]), [[0, 0], [1, 1], [2, 2], [3, 3]]); assert.ok(seen.every((s) => s.off < 1), `the pointer's tip reaches the line: ${JSON.stringify(seen)}`);
  await page.locator('.report-card').first().locator('.report-listen').click(); await page.waitForFunction(() => !document.querySelector('.is-read, .is-pointing'));
  await page.close();
});
test('reduced motion: he stands still and the result is all there', { skip }, async () => {
  const page = await open('reduce');
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.report-card, .report-card *')].filter((e) => getComputedStyle(e).animationName.startsWith('ps-')).length), 0);
  await page.close();
});
