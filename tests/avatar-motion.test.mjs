// PG1's head movement (public/avatar-motion.js): he looks where he should, for
// the right reason, never past his rendered angles, and without overshooting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
const src = readFileSync(new URL('../public/avatar-motion.js', import.meta.url), 'utf8');
const win = {}; new Function('window', src)(win); const { intent, between, spring, YAW, PITCH } = win.pg1Motion;
const s = (o = {}) => ({ mood: 'idle', nodUntil: 0, stripUntil: 0, typedAt: -1e9, touch: null, lookUntil: 0, lookYaw: 0, lookPitch: 0, ...o });
test('he looks down at typing, up at the City strip, at you when it is serious, and towards a finger', () => {
  assert.ok(intent(5000, s({ typedAt: 4500 })).pitch > 8); assert.equal(intent(9000, s({ typedAt: 4500 })).pitch, 0, 'and back up when the typing stops');
  assert.ok(intent(5000, s({ stripUntil: 6000 })).pitch < -6);
  assert.equal(intent(5000, s({ mood: 'alert', typedAt: 4900, stripUntil: 6000 })).yaw, 0);
  assert.ok(intent(5000, s({ touch: { dx: 1, dy: 0, at: 4900 } })).yaw > 20 && intent(5000, s({ touch: { dx: -1, dy: 0, at: 4900 } })).yaw < -20);
});
test('every pose stays inside the rendered angles, in every mood', () => {
  for (const mood of ['idle', 'thinking', 'working', 'speaking', 'alert']) for (let t = 0; t < 60000; t += 37) for (const touch of [null, { dx: 1, dy: 1, at: t }, { dx: -1, dy: -1, at: t }]) { const p = intent(t, s({ mood, touch })); assert.ok(p.yaw >= YAW[0] && p.yaw <= YAW.at(-1) && p.pitch >= PITCH[0] && p.pitch <= PITCH.at(-1)); }
  for (const v of [-99, -28, -3, 0, 28, 99]) { const b = between(YAW, v); assert.ok(b.i >= 0 && b.i + 1 < YAW.length && b.k >= 0 && b.k <= 1); }
});
test('the turn lands softly: it gets there and never overshoots, even on slow frames', () => {
  for (const dt of [1 / 60, 1 / 30, .1]) { let x = -28; let v = 0; for (let t = 0; t < 3; t += dt) { [x, v] = spring(x, v, 24, 7, dt); assert.ok(x <= 24 + 1e-6); } assert.ok(Math.abs(x - 24) < .05); }
});
test('it only reads the page, and his pictures stay light', () => {
  assert.doesNotMatch(src, /fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|innerHTML|eval\(|\.value/);
  const kb = (f) => statSync(new URL(`../public/brand/avatar/${f}.webp`, import.meta.url)).size / 1024; assert.ok(kb('head') < 750); assert.ok(kb('head') + kb('eyes-idle') + kb('eyes-blink') + kb('eyes-thinking') < 950);
});
