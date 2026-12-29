/**
 * PG1 left open on a phone: coming back after 10 minutes offers a refresh
 * when the page has changed, stays silent when it has not, and never reloads
 * by itself.
 * It plays 35 minutes of a page's life on a fake clock, with PG1's avatar
 * standing still (his movement has its own test, pg1-moves).
 * Run with: node --test tests/browser/update-ready.browser.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { routeReplyFont } from '../helpers/replyFont.mjs';
import { startCommandCentreServer } from '../helpers/commandCentre.mjs';

const PUBLIC_DIR = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'public');
const executablePath = process.env.PG1_CHROMIUM || undefined;
let skip = false; try { skip = executablePath || existsSync(chromium.executablePath()) ? false : 'no Chromium'; } catch (e) { skip = 'no Chromium'; }

test('an open page offers a refresh only once the site has changed', { skip, timeout: 240000 }, async (t) => {
  const { server, origin } = await startCommandCentreServer({ publicDir: PUBLIC_DIR });
  const browser = await chromium.launch({ executablePath });
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });
  await routeReplyFont(context);
  const page = await context.newPage();
  let etag = 'W/"one"'; let heads = 0; let loads = 0;
  await page.route(origin + '/', (route) => { if (route.request().method() !== 'HEAD') { loads++; return loads > 1 ? route.fulfill({ status: 200, contentType: 'text/html', body: '<p>the new version</p>' }) : route.continue(); } heads++; return route.fulfill({ status: 200, headers: { etag } }); });
  await page.clock.install();
  await page.goto(origin + '/', { waitUntil: 'load' });
  const comeBack = async (minutes) => { await page.clock.runFor(minutes * 60000); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(300); };
  await page.clock.runFor(9000); await page.waitForTimeout(300);
  assert.equal(heads, 1, 'the version it loaded');
  await comeBack(2); assert.equal(heads, 1, 'not asked again within 10 minutes');
  await comeBack(11); assert.equal(heads, 2);
  assert.equal(await page.locator('#update-ready').count(), 0, 'unchanged: nothing shown');
  etag = '"one"'; await comeBack(11); assert.equal(await page.locator('#update-ready').count(), 0, 'the same version, compressed differently');
  etag = 'W/"two"'; await comeBack(11);
  assert.equal(await page.locator('#update-ready').textContent(), 'Update ready. Tap to refresh');
  assert.equal(loads, 1, 'never reloads by itself');
  await page.locator('#update-ready').click(); await page.waitForLoadState('load');
  assert.equal(loads, 2);
});
