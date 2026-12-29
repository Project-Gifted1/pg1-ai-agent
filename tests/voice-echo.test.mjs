// PG1 does not stop himself with his own voice (public/voice/conversation.js
// createEchoGate). A made-up room: his voice comes back into the microphone
// late and at some strength, a detector that hears any voice as a voice, and
// sometimes a person talking over him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({ console, setTimeout, clearTimeout, setImmediate, Float32Array, Uint16Array, Promise, Object, Array, Math, Number, String, Date });
vm.runInContext(readFileSync(new URL('../public/voice/conversation.js', import.meta.url), 'utf8'), ctx); const V = ctx.PG1Voice;
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const rng = (s) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };

// room: echo strength, delay in frames; person(ms) -> their level at the mic. Returns when he was stopped (ms), or null.
async function talk({ echo, delay = 6, person = () => 0, ms = 20000, gate = true, seed = 3 }) {
  const r = rng(seed); let now = 1000; const timers = []; let cb = null; let playing = true; let duck = 1; let stoppedAt = null; let ducks = 0; const heard = []; let prob = 0; const t0 = now; const past = [];
  const at = (t) => (Math.sin(t / 95) > -0.72 && (t % 2600) > 340 ? 0.05 + 0.09 * Math.abs(Math.sin(t / 210)) + 0.02 * r() : 0); // syllables, and a breath between sentences
  const deps = { now: () => now, setTimeout: (fn, d) => { const t = { fn, at: now + d }; timers.push(t); return t; }, clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); }, createRecognition: () => ({ start() {}, stop() {}, abort() {} }), openMic: async () => ({ onFrame(f) { cb = f; }, async close() { cb = null; } }), loadVad: async () => ({ name: 'fake', process: async () => prob }), isPlaying: () => playing, isBusy: () => false, stopPlayback: () => { stoppedAt = now - t0; playing = false; }, abortRequests() {}, send() {}, onError: (m) => heard.push(m) };
  if (gate) { deps.outputLevel = () => past.at(-1) || 0; deps.duck = (on) => { duck = on ? 0.25 : 1; if (on) ducks++; }; }
  const c = V.createConversation(deps, { micMode: 'exclusive' }); await c.start();
  for (let i = 0; i < ms / 32 && stoppedAt === null; i++) {
    now += 32; for (const t of timers.filter((x) => x.at <= now)) { timers.splice(timers.indexOf(t), 1); t.fn(); } await settle();
    const t = now - t0; past.push(at(t) * duck); const back = (past[past.length - 1 - delay] || 0) * echo; const p = person(t); const mic = Math.hypot(back * (0.9 + 0.2 * r()), p) + 0.0008 * r();
    prob = mic > 0.006 ? 0.93 : 0.05; if (cb) cb(new Float32Array(512).fill(mic)); await settle();
  }
  await c.stop('tap'); return { stoppedAt, ducks };
}

test('before: his own voice in the microphone stopped him within seconds', async () => {
  const { stoppedAt } = await talk({ echo: 0.4, gate: false }); assert.ok(stoppedAt !== null && stoppedAt < 4000, `${stoppedAt}`);
});
test('now he talks to the end in every kind of room, near or far, loud or faint, with the echo early or late', async () => {
  for (const echo of [0.03, 0.12, 0.4, 0.8, 1.5]) for (const delay of [2, 6, 11]) for (const seed of [1, 2]) { const { stoppedAt, ducks } = await talk({ echo, delay, seed }); assert.equal(stoppedAt, null, `echo ${echo} delay ${delay} stopped him at ${stoppedAt}`); assert.ok(ducks <= 3, `turned down ${ducks} times`); }
});
test('a person talking over him still stops him, quickly', async () => {
  for (const echo of [0.03, 0.12, 0.4]) { const { stoppedAt } = await talk({ echo, person: (t) => (t > 6000 && t < 9000 ? 0.16 : 0) }); assert.ok(stoppedAt !== null && stoppedAt >= 6000 && stoppedAt < 7500, `echo ${echo}: ${stoppedAt}`); }
});
test('a door, a cough or a word from the television does not', async () => {
  const { stoppedAt } = await talk({ echo: 0.12, person: (t) => (t % 3000 > 2800 ? 0.2 : 0) }); assert.equal(stoppedAt, null);
});
test('a room that keeps fooling it: after three false alarms he is left to finish, and can be tapped', () => {
  const g = V.createEchoGate(); g.begin(); let now = 0; const f = (mic, prob = 0.95) => g.filter({ prob, mic, level: 0.1, now: now += 32 }); for (let i = 0; i < 40; i++) f(0.02);
  for (let k = 0; k < 3; k++) { g.startProbe(now, 0.2); let v = null; while (v === null) v = g.verdict({ mic: 0.02, prob: 0.9, now: now += 32 }); assert.equal(v, 'echo'); }
  assert.equal(f(5), 0); g.begin(); assert.equal(g.falseAlarms, 0, 'the next reply starts fresh');
});
