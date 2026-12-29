/**
 * FASTER CHAT (lib/router/race.mjs, lib/router/engineHealth.mjs, api/chat.mjs):
 * a quiet engine doesn't hold up the reply, words appear as they are written,
 * failing engines go last, and two engines' words never mix.
 * Run with: node --test tests/chat-faster.test.mjs
 */
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import chatHandler, { __clearAuthRateLimitState } from '../api/chat.mjs';
import { raceEngines, MAX_BESIDE } from '../lib/router/race.mjs';
import { orderByHealth, streaksFrom, noteEngine, isFailing, loadEngineHealth, HEALTH_WINDOW_MS } from '../lib/router/engineHealth.mjs';
import { __resetRouterState } from '../lib/aiRouter.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const untilStopped = (signal) => new Promise((r) => signal.addEventListener('abort', () => r({ text: '', aborted: true }), { once: true }));

test('race: a quiet first engine is joined by the second, which wins; the loser is stopped and its late words are never shown', async () => {
  const shown = []; const slow = []; let late;
  const out = await raceEngines({
    items: ['quiet', 'quick'], hedgeMs: 30, mayHedge: () => true, onText: (t) => shown.push(t), onSlow: (i, ms) => slow.push([i, ms >= 25]),
    run: async (name, i, { signal, onText }) => {
      if (name === 'quiet') { late = onText; return untilStopped(signal); }
      onText('Hel'); await wait(5); late('WRONG'); onText('lo'); return { text: 'Hello' };
    }
  });
  assert.equal(out.index, 1); assert.deepEqual(shown, ['Hel', 'lo']); assert.deepEqual(slow, [[0, true]]);
});

test('race: the first engine can still win after a second started; a third never needs to', async () => {
  const shown = []; const started = [];
  const out = await raceEngines({
    items: [0, 1, 2], hedgeMs: 20, mayHedge: () => true, onText: (t) => shown.push(t), onStart: (i) => started.push(i),
    run: async (n, i, { signal, onText }) => { if (n !== 0) return untilStopped(signal); await wait(30); onText('first'); return { text: 'first' }; }
  });
  assert.equal(out.index, 0); assert.deepEqual(shown, ['first']); assert.deepEqual(started, [0, 1]);
});

test('race: one engine at a time when the round does not allow two (checks, or a paid engine next)', async () => {
  const started = [];
  const out = await raceEngines({ items: [0, 1], hedgeMs: 5, onStart: (i) => started.push([i, Date.now()]), run: async (n, i, { onText }) => { await wait(40); if (!n) return { text: null }; onText('b'); return { text: 'b' }; } });
  assert.equal(out.index, 1); assert.ok(started[1][1] - started[0][1] >= 38);
});

test('race: a failure moves on at once; all failing gives the last failure; a refusal stops the round and the others', async () => {
  const t0 = Date.now();
  assert.equal((await raceEngines({ items: [0, 1], hedgeMs: 5000, mayHedge: () => true, run: async (n) => (n ? { text: 'ok' } : { text: null }) })).index, 1);
  assert.ok(Date.now() - t0 < 500);
  const seen = [];
  const all = await raceEngines({ items: [0, 1, 2], onFail: (i) => { seen.push(i); }, run: async (n) => { if (n === 1) throw new Error('boom'); return { text: null, error: `e${n}` }; } });
  assert.deepEqual(seen, [0, 1, 2]); assert.equal(all.result.error, 'e2');
  const started = [];
  const refused = await raceEngines({ items: [0, 1, 2], hedgeMs: 10, mayHedge: () => true, onStart: (i) => started.push(i), onFail: () => true, run: async (n, i, { signal }) => { if (n === 0) { await wait(15); return { text: null, refused: true }; } return untilStopped(signal); } });
  assert.equal(refused.result.refused, true); assert.deepEqual(started, [0, 1]);
  assert.equal(await raceEngines({ items: [], run: async () => ({}) }), null);
});

test('race: never more than three at once, and a client who leaves stops everything', async () => {
  let running = 0; let most = 0; const left = new AbortController();
  setTimeout(() => left.abort(), 120);
  const out = await raceEngines({ items: [0, 1, 2, 3, 4], signal: left.signal, hedgeMs: 5, mayHedge: () => true, run: async (n, i, { signal }) => { running++; most = Math.max(most, running); const r = await untilStopped(signal); running--; return r; } });
  assert.equal(most, MAX_BESIDE); assert.equal(out.result.aborted, true);
  await wait(5); assert.equal(running, 0);
});

test('health: three failures in a row go behind the other free engines, one answer brings it back, paid engines never move', () => {
  __resetRouterState();
  const now = Date.now();
  const plan = [{ provider: 'gemini_free' }, { provider: 'groq' }, { provider: 'cloudflare' }, { provider: 'anthropic' }];
  const order = () => orderByHealth(plan, now).map((c) => c.provider);
  noteEngine('gemini_free', false, now); noteEngine('gemini_free', false, now);
  assert.deepEqual(order(), ['gemini_free', 'groq', 'cloudflare', 'anthropic']);
  noteEngine('gemini_free', false, now);
  for (let i = 0; i < 4; i++) noteEngine('anthropic', false, now);
  assert.deepEqual(order(), ['groq', 'cloudflare', 'gemini_free', 'anthropic']);
  assert.equal(isFailing('gemini_free', now + HEALTH_WINDOW_MS + 1), false, 'a week later it gets its place back');
  noteEngine('gemini_free', true, now);
  assert.deepEqual(order(), ['gemini_free', 'groq', 'cloudflare', 'anthropic']);
});

test('health: read from the usage table (provider, ok, time only); a slow or broken table changes nothing', async () => {
  const at = new Date().toISOString();
  assert.deepEqual(Object.fromEntries([...streaksFrom([{ provider: 'a', ok: false, at }, { provider: 'b', ok: true, at }, { provider: 'a', ok: false, at }, { provider: 'a', ok: true, at }, { provider: 'a', ok: false, at }])].map(([k, v]) => [k, v.fails])), { a: 2, b: 0 });
  __resetRouterState();
  let url = '';
  await loadEngineHealth({ supUrl: 'https://db.test', supKey: 'k', fetchImpl: async (u) => { url = u; return new Response(JSON.stringify([1, 2, 3].map(() => ({ provider: 'groq', ok: false, at })))); } });
  assert.match(url, /select=provider,ok,at&/); assert.equal(isFailing('groq'), true);
  for (const fetchImpl of [async () => { throw new Error('down'); }, async () => new Response('no', { status: 500 }), () => new Promise(() => {})]) {
    __resetRouterState(); const t0 = Date.now();
    await loadEngineHealth({ supUrl: 'https://db.test', supKey: 'k', timeoutMs: 40, fetchImpl });
    assert.ok(Date.now() - t0 < 400); assert.equal(isFailing('groq'), false);
  }
});

// --- through the chat itself -----------------------------------------------------------
const ORIGINAL_ENV = { ...process.env }; const ORIGINAL_FETCH = globalThis.fetch;
let calls; let usageRows; let posted;
beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, USER_API_KEY: 'op', USER_API_PASS: 'op-pass-123', GEMINI_API_KEY_FREE: 'stub-g', CLOUDFLARE_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', CLOUDFLARE_AI_TOKEN: 'stub-c', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'sr', PG1_CHAT_ENGINE_HEDGE_MS: '150', ANTHROPIC_API_KEY: 'stub-paid', PG1_DAILY_SPEND_CAP_USD: '0' };
  for (const k of ['GEMINI_API_KEY', 'GEMINI_API_KEY_PAID', 'GEMINI_API_KEY1', 'GEMINI_API_KEY2', 'GROQ_API_KEY', 'MISTRAL_API_KEY', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'GITHUB_MODELS_TOKEN', 'AI_GATEWAY_API_KEY']) delete process.env[k];
  __clearAuthRateLimitState(); __resetRouterState(); calls = []; usageRows = []; posted = [];
  globalThis.fetch = async (url, o) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com') && u.includes('GenerateContent')) { calls.push('gemini'); return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted')), { once: true })); }
    if (u.includes('api.anthropic.com')) { calls.push('paid'); return new Response('{}', { status: 500 }); }
    if (u.includes('api.cloudflare.com') && u.includes('chat/completions')) {
      calls.push('cloudflare');
      const enc = new TextEncoder();
      return new Response(new ReadableStream({ async start(c) { for (const w of ['It has rained over the whole city since noon today. '.repeat(8), 'The river is high and the buses are running late. '.repeat(8), 'It should ease by eight.']) { c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`)); await wait(120); } c.enqueue(enc.encode('data: [DONE]\n\n')); c.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (u.includes('/pg1_ai_usage')) { if (o && o.method === 'POST') { posted.push(JSON.parse(o.body)); return new Response('', { status: 201 }); } return new Response(JSON.stringify(usageRows)); }
    return new Response('[]', { headers: { 'Content-Type': 'application/json' } });
  };
});
after(() => { process.env = { ...ORIGINAL_ENV }; globalThis.fetch = ORIGINAL_FETCH; });

async function stream(prompt) {
  const t0 = Date.now(); const events = [];
  const res = { headers: {}, writableEnded: false, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, status() { return this; }, writeHead() { return this; }, flushHeaders() {}, on() { return this; }, once() { return this; }, off() { return this; }, removeListener() { return this; }, json(b) { events.push({ json: b }); return this; }, end(x) { if (x) this.write(x); this.writableEnded = true; return this; }, write(x) { events.push({ ms: Date.now() - t0, raw: String(x) }); return true; } };
  await chatHandler({ method: 'POST', url: '/api/chat', headers: { accept: 'text/event-stream' }, on() { return this; }, once() { return this; }, socket: { remoteAddress: '10.9.0.7', on() {} }, body: { prompt, stream: true, user: 'op', pass: 'op-pass-123' } }, res);
  return { events, all: events.map((e) => e.raw || JSON.stringify(e.json)).join('') };
}

test('chat: a stalled engine costs the hedge, not its whole share; words arrive in pieces; no paid engine is asked', async () => {
  const { events, all } = await stream('Write one line about rain in Dublin');
  assert.deepEqual(calls, ['gemini', 'cloudflare'], all.slice(0, 600));
  const words = events.filter((e) => /It has rained|river is high|ease by eight/.test(e.raw || '') && !/"type":"done"|event: done/.test(e.raw));
  assert.ok(words.length >= 2, 'more than one piece'); assert.ok(words.at(-1).ms - words[0].ms >= 80, 'spread over time');
  assert.doesNotMatch(all, /gemini|cloudflare|llama/i, 'no engine is named');
  assert.equal(posted.filter((r) => r.provider === 'gemini_free' && r.ok === false).length, 1, 'the quiet engine is remembered');
  assert.equal(posted.filter((r) => r.provider === 'cloudflare' && r.ok).length, 1);
});

test('chat: an engine that has only been failing is not asked first by a fresh server', async () => {
  usageRows = [1, 2, 3].map(() => ({ provider: 'gemini_free', ok: false, at: new Date().toISOString() }));
  await stream('Write one line about rain in Dublin');
  assert.deepEqual(calls, ['cloudflare']);
});
