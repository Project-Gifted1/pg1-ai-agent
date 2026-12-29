// PG1's movement in a real page: he looks down at what you type, and standing
// still he costs almost nothing (no drawing, a few looks a second).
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
test('he looks at what you type, then rests without drawing; reduced motion never loads him', { skip, timeout: 120000 }, async (t) => {
  const { server, origin } = await startCommandCentreServer({ publicDir: PUBLIC_DIR }); const browser = await chromium.launch({ executablePath });
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  for (const colorScheme of ['dark', 'light']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, colorScheme }); await routeReplyFont(ctx); const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { window.__raf = 0; const own = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => { if (f.name === 'step') window.__raf++; return own(f); }; window.__draws = 0; const d = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (...a) { if (this.canvas.closest('.pg1-avatar')) window.__draws++; return d.apply(this, a); }; });
    await page.goto(origin + '/', { waitUntil: 'load' }); await page.waitForFunction(() => document.querySelector('.pg1-avatar .pa-body.is-moving canvas'), null, { timeout: 30000 });
    await page.locator('#prompt-input').pressSequentially('hello there', { delay: 60 }); await page.waitForFunction(() => window.pg1Motion.state.pitch > 7, null, { timeout: 10000 });
    await page.waitForFunction(() => Math.abs(window.pg1Motion.state.pitch) < .05 && Math.abs(window.pg1Motion.state.vy) < .05, null, { timeout: 20000 });
    await page.evaluate(() => { const s = window.pg1Motion.state; s.lookNext = 1e12; s.lookUntil = 0; s.blinkAt = 1e12; }); await page.waitForTimeout(4000);
    const n = await page.evaluate(() => { window.__raf = 0; window.__draws = 0; return new Promise((r) => setTimeout(() => r({ raf: window.__raf, draws: window.__draws }), 3000)); });
    assert.equal(n.draws, 0, `${colorScheme}: nothing drawn while still`); assert.ok(n.raf <= 30, `${colorScheme}: ${n.raf} looks in 3 s`); assert.deepEqual(errors, []); await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, reducedMotion: 'reduce' }); await routeReplyFont(ctx); const page = await ctx.newPage(); await page.goto(origin + '/', { waitUntil: 'load' }); await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => !!window.pg1Motion), false); await ctx.close();
});
