#!/usr/bin/env node
/**
 * PG1 City next to the final Cycles reel: screenshots of the live City from
 * each reel shot's camera (lib/showcase/reel.mjs planReelShot, the pose at
 * the frame taken from the reel), on a computer and on a Galaxy A07 profile,
 * each set beside the matching frame of the reel.
 *
 *   node scripts/reel-match.mjs --reel <dir with the per-shot MP4s> \
 *        [--out docs/screenshots/reel-match] [--shots crown-tower,...] [--t 0.66]
 *
 * The reel's MP4s are the final render (branch cycles-out/cycles-reel/
 * nov24-render); this script only reads them (ffmpeg pulls one frame each).
 * It starts no render and calls no workflow. The City runs as the live app
 * does (fixture feed, read only), at a Dublin night in rain (the reel's
 * light), with the tier chosen by hand: Cinematic on the computer, Medium (the
 * A07's own) on the phone.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCommandCentreServer } from '../tests/helpers/commandCentre.mjs';
import { fixtureFeed } from '../tests/helpers/kingdomFixtures.mjs';
import { routeReplyFont } from '../tests/helpers/replyFont.mjs';
import { planReelShot, followPose } from '../lib/showcase/reel.mjs';
import { poseAt } from '../lib/showcase/shots.mjs';
import { HERO_BEARING } from '../public/kingdom/kingdom-world.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, dflt = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
export const REEL_MATCH_SHOTS = Object.freeze(['crown-tower', 'probe-arrives', 'river-bridge', 'drone-patrol', 'dublin-weather', 'city-wide']);
const SHOTS = String(arg('shots', REEL_MATCH_SHOTS.join(','))).split(',');
const OUT = resolve(arg('out', join(ROOT, 'docs/screenshots/reel-match')));
const REEL = arg('reel', null);
const T = Number(arg('t', 0.66));
const DEVICES = String(arg('devices', 'desktop,phone')).split(',');
const PUBLIC_DIR = resolve(arg('public', join(ROOT, 'public')));
const FPS = 30;

const DESKTOP = { width: 540, height: 960, deviceScaleFactor: 2, isMobile: false, hasTouch: false, memory: 8, tier: 'cinematic', userAgent: undefined };
const A07 = { width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true, memory: 4, tier: 'phone', userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-A075F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' };
// 23 Nov 2026, 23:10 in Dublin (UTC in November): the reel's night.
const NIGHT = Date.UTC(2026, 10, 23, 23, 10);
const RAIN = { state: 'rain', source: 'open-meteo', cloud: 0.95 };

let chromium;
try { ({ chromium } = await import('playwright')); } catch (e) { console.error('playwright is not installed'); process.exit(1); }
const executablePath = existsSync(chromium.executablePath()) ? undefined : '/opt/pw-browsers/chromium';

async function openCity(browser, origin, dev) {
  const context = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, screen: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.deviceScaleFactor, isMobile: dev.isMobile, hasTouch: dev.hasTouch, colorScheme: 'dark', ...(dev.userAgent ? { userAgent: dev.userAgent } : {}) });
  await routeReplyFont(context);
  await context.addInitScript(({ at, memory, tier }) => {
    try { localStorage.setItem('pg1_theme', 'dark'); localStorage.setItem('pg1_kingdom_quality', tier); } catch (e) { /* private */ }
    try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => memory, configurable: true }); } catch (e) { /* read-only */ }
    const real = Date.now.bind(Date); const off = at - real();
    Date.now = () => real() + off;
  }, { at: NIGHT, memory: dev.memory, tier: dev.tier });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String((err && err.message) || err)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${origin}/?debug=1`, { waitUntil: 'load' });
  await page.fill('#auth-user', 'operator');
  await page.fill('#auth-pass', 'passkey');
  await page.press('#auth-pass', 'Enter');
  await page.waitForSelector('#auth-modal', { state: 'hidden' });
  await page.locator('#kingdom-mini').waitFor({ state: 'visible', timeout: 30000 });
  await page.locator('#kingdom-mini').click();
  await page.waitForFunction(() => document.getElementById('kingdom-view').dataset.renderer === 'webgl' && !!window.kingdomUi.scene() && Number(document.getElementById('kingdom-view').dataset.frames || 0) > 0, null, { timeout: 300000 });
  await page.waitForFunction(() => { const cv = document.getElementById('kingdom-globe-intro'); return cv && cv.classList.contains('is-done') && cv.hidden; }, null, { timeout: 180000, polling: 200 }).catch(() => {});
  return { context, page, errors };
}

const frames = (page) => page.evaluate(() => Number(document.getElementById('kingdom-view').dataset.frames || 0));
async function settle(page, n = 6) { const f0 = await frames(page); await page.waitForFunction((k) => Number(document.getElementById('kingdom-view').dataset.frames || 0) >= k, f0 + n, { timeout: 900000, polling: 100 }); }

function reelFrame(shot, t, file) {
  if (!REEL) return null;
  const src = join(REEL, `${shot}.mp4`);
  if (!existsSync(src)) return null;
  // The shot's frame at t (135 frames at 30 fps).
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', ((t * 134) / FPS).toFixed(3), '-i', src, '-frames:v', '1', file]);
  return file;
}

const control = {};
const feed = fixtureFeed(control);
const { server, origin } = await startCommandCentreServer({ publicDir: PUBLIC_DIR, defenseFeed: async (url) => { const f = await feed(url); if (!url.searchParams.get('since')) f.weather = RAIN; return f; } });
const browser = await chromium.launch({ executablePath, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
mkdirSync(OUT, { recursive: true });
const report = [];
try {
  for (const devName of DEVICES) {
    const dev = devName === 'phone' ? A07 : DESKTOP;
    const { context, page, errors } = await openCity(browser, origin, dev);
    await page.evaluate(() => { const s = window.kingdomUi.scene(); s.settleWeather(); });
    // The City alone: no HUD, captions, globe or debug overlay over the frame.
    await page.addStyleTag({ content: 'body *{visibility:hidden!important} #kingdom-view canvas{visibility:visible!important}' });
    const ctx = await page.evaluate(() => { const s = window.kingdomUi.scene(); return { landmarks: s.landmarks ? s.landmarks() : {}, junction: s.junction ? s.junction() : null }; });
    for (const id of SHOTS) {
      const plan = planReelShot(id, { heroBearing: HERO_BEARING, ...ctx });
      let pose = plan.still && plan.still.pose && Math.abs(T - plan.still.t) < 1e-6 && id !== 'crown-tower' && id !== 'drone-patrol' ? plan.still.pose : poseAt(plan, T);
      // The probe shot follows a real probe to the north gate; here its base pose, the gate ahead.
      if (plan.follow === 'event') pose = followPose(pose, { x: 0, y: 30, z: -150 }, T);
      await page.evaluate((p) => window.kingdomUi.scene().setShowcasePose(p), pose);
      await settle(page, 8);
      const live = join(OUT, `${id}-${devName}-live.png`);
      await page.locator('#kingdom-view canvas').first().screenshot({ path: live, timeout: 300000 });
      const ref = reelFrame(id, T, join(OUT, `${id}-reel.png`));
      const pair = join(OUT, `${id}-${devName}.jpg`);
      if (ref) {
        // Side by side at the same height: the reel left, the live City right.
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', ref, '-i', live, '-filter_complex', '[0]scale=-2:1200[a];[1]scale=-2:1200[b];[a][b]hstack=2', '-q:v', '4', pair]);
      }
      const stats = await page.evaluate(() => { const s = window.kingdomUi.scene().stats(); return { tier: s.label, calls: s.calls, triangles: s.triangles, renderScale: s.renderScale }; });
      report.push({ shot: id, device: devName, pose, live, pair: ref ? pair : null, ...stats });
      console.log(JSON.stringify(report[report.length - 1]));
    }
    if (errors.length) console.log(`${devName}: page errors: ${errors.slice(0, 5).join(' | ')}`);
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`wrote ${join(OUT, 'report.json')}`);
