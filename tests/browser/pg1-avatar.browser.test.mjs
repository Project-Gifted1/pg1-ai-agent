/**
 * PG1's avatar (public/index.html, PG1 AVATAR): his mood follows what PG1 is
 * really doing, the City strip and the four starting points keep their place,
 * all of it fits a phone, and he keeps still with reduced motion on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCommandCentreServer } from '../helpers/commandCentre.mjs';
import { fixtureFeed } from '../helpers/kingdomFixtures.mjs';
import { routeReplyFont } from '../helpers/replyFont.mjs';

let chromium = null; try { ({ chromium } = await import('playwright')); } catch (e) { /* not installed */ }
const skip = !chromium || !existsSync(chromium.executablePath()) ? 'Chromium is not installed' : false;
const CARDS = [['See what PG1 did overnight', '/autonomy', 'i-eye'], ["Read this week's report", '/report week', 'i-file'], ['Run a threat radar', '/threat-radar', 'i-radar'], ['See all commands', '/help', 'i-help']].map(([label, command, icon]) => ({ label, command, icon }));

test('PG1 stands on the home screen, shows what he is really doing, and fits', { skip }, async () => {
  const { server, origin } = await startCommandCentreServer({ publicDir: join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public'), defenseFeed: fixtureFeed({}) }); const browser = await chromium.launch();
  try {
    for (const colorScheme of ['dark', 'light']) {
      const context = await browser.newContext({ viewport: { width: 360, height: 748 }, isMobile: true, hasTouch: true, colorScheme }); await routeReplyFont(context);
      const page = await context.newPage(); const bad = []; page.on('pageerror', (e) => bad.push(e.message));
      let state = 'quiet';
      await page.route('**/api/home-context', (r) => r.fulfill({ json: { home: { state, subtitle: 'Quiet so far: no errors for real callers, nothing waiting.', cards: CARDS } } }));
      await page.goto(`${origin}/`); await page.fill('#auth-user', 'operator'); await page.fill('#auth-pass', 'passkey'); await page.press('#auth-pass', 'Enter'); await page.waitForSelector('#auth-modal', { state: 'hidden' });
      await page.locator('#kingdom-mini').waitFor({ state: 'visible', timeout: 60000 });
      const him = page.locator('.welcome .pg1-avatar'); const mood = (m) => page.waitForFunction((x) => document.querySelector('.welcome .pg1-avatar').dataset.mood === x, m, { timeout: 10000 });
      await page.waitForFunction(() => { const i = document.querySelector('.welcome .pa-body img.is-on'); return i && i.naturalWidth > 0; });
      // The real threat level drives the alert mood; set each real source in turn.
      await page.evaluate(() => { document.getElementById('kingdom-mini').dataset.level = 'calm'; }); await mood('idle');
      const box = await page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const last = [...document.querySelectorAll('.suggestion')].at(-1).getBoundingClientRect(); return { strip: r('#kingdom-mini').bottom, him: r('.welcome .pg1-avatar').top, cards: document.querySelectorAll('.suggestion').length, lastBottom: last.bottom, composer: r('.composer').top, wide: document.documentElement.scrollWidth > innerWidth, brand: r('.brand').width }; });
      assert.ok(box.him >= box.strip, 'below the City strip'); assert.equal(box.cards, 4); assert.ok(box.lastBottom <= box.composer, `the starting points fit above the message box: ${JSON.stringify(box)}`); assert.equal(box.wide, false); assert.ok(box.brand > 40, 'the wordmark is in the header');
      await page.evaluate(() => { document.getElementById('kingdom-mini').dataset.level = 'storm'; }); await mood('alert');
      await him.click(); assert.match(await page.locator('#pa-say').innerText(), /threat level is high/); await him.click(); assert.equal(await page.locator('#pa-say').textContent(), '');
      await page.evaluate(() => { document.getElementById('kingdom-mini').dataset.level = 'calm'; }); state = 'experiments'; await page.evaluate(() => loadHomeContext()); await mood('working');
      await page.evaluate(() => { window.stopIt = () => {}; inFlightDirectives.add(window.stopIt); }); await mood('thinking'); await page.evaluate(() => inFlightDirectives.delete(window.stopIt)); await mood('working');
      assert.deepEqual(bad, []); await context.close();
    }
    const still = await browser.newContext({ viewport: { width: 360, height: 748 }, reducedMotion: 'reduce' }); await routeReplyFont(still); const p = await still.newPage(); await p.goto(`${origin}/`);
    await p.waitForSelector('.welcome .pg1-avatar', { state: 'attached' }); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.welcome .pa-body')).animationName), 'none'); await still.close();
  } finally { await browser.close(); server.close(); }
});
