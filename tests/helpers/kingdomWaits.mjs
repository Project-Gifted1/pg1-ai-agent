// How long a City browser test may wait for something the page does on its
// own clock (a feed poll, the next frames drawing it), from the frame time
// measured on this machine (tests/browser/kingdom.browser.test.mjs).
//
// Fast frames (a GPU, or software 3D on an idle machine): the product's own
// rule applies unchanged (a live event within 10 s). Slow frames (CI draws
// 3D in software beside other browser files, 600-1700 ms a frame): every
// long frame delays the page's timers and the drawing of what arrived, so
// the wait grows with the frame time, up to a cap. The product rule itself
// ("within one poll interval plus one fetch") is asserted where it can be,
// without a renderer: tests/kingdom-poll.test.mjs.
export const FAST_FRAME_MS = 250;
export const MAX_SCALE = 6;
// A few frames can be handed over in a burst and measure 30 ms on a runner that
// really needs 600 to 1100 ms each (28 Dec 2026: "live arrival: 37 ms per
// frame" beside "1081 ms per frame"), which left the wait unscaled and failed
// a different City test each run. So in CI a frame counts as at least 1 s.
export const CI_FRAME_MS = 1000;
export function scaledWait(msPerFrame, baseMs = 10000, inCi = !!process.env.CI) {
  const measured = Number(msPerFrame);
  const ms = inCi ? Math.max(CI_FRAME_MS, Number.isFinite(measured) ? measured : 0) : measured;
  if (!Number.isFinite(ms) || ms <= FAST_FRAME_MS) return baseMs;
  return Math.round(baseMs * Math.min(MAX_SCALE, ms / FAST_FRAME_MS));
}
export const framesAreFast = (msPerFrame) => Number.isFinite(Number(msPerFrame)) && Number(msPerFrame) <= FAST_FRAME_MS;
