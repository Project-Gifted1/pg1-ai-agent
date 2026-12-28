// FASTER CHAT: a round's engines, in order, without waiting on a quiet one.
//
// The first engine starts. When it fails, the next starts at once (as
// before). When it is still quiet after `hedgeMs` and the round allows it, a
// second starts beside it. The first engine to write a word (or to finish
// with an answer) has the reply: the others are stopped, and nothing they
// write is ever shown, so two engines' words never mix.
//
//   items       the round's candidates, in order
//   run(item, i, { signal, onText })   one engine's whole call; resolves to
//               its result ({ text, calls?, aborted?, partial?, ... })
//   mayStart(i) may engine i start (time left, client still there)
//   mayHedge(i) may engine i start beside a quiet one (free engines only)
//   onStart(i, { beside })   engine i is starting
//   onFail(i, result)        engine i gave nothing; true stops the round
//   onSlow(i, ms)            engine i was still quiet when another won
//   onText(chunk)            the winner's words, as they arrive
//
// Resolves to { index, result } (the winner, or the last failure), or null
// when nothing started.
export const HEDGE_AFTER_MS = 4000;
export const MAX_BESIDE = 3;

const hasAnswer = (r) => !!(r && (r.text || (r.calls && r.calls.length) || r.aborted || r.partial));

export async function raceEngines({ items, run, onText = () => {}, mayStart = () => true, mayHedge = () => false, onStart = () => {}, onFail = () => false, onSlow = () => {}, hedgeMs = HEDGE_AFTER_MS, signal = null, now = () => Date.now() }) {
  const active = new Map();
  let next = 0;
  let owner = null;
  let last = null;
  let wake = () => {};
  let waiting = null;
  const poke = () => { wake(); };

  const start = (beside) => {
    const i = next++;
    const ctrl = new AbortController();
    const a = { i, ctrl, at: now(), result: undefined, done: false };
    active.set(i, a);
    onStart(i, { beside });
    a.promise = Promise.resolve()
      .then(() => run(items[i], i, {
        signal: signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal,
        onText: (chunk) => {
          if (!chunk || ctrl.signal.aborted || (owner !== null && owner !== i)) return;
          if (owner === null) { owner = i; stopOthers(); poke(); }
          onText(chunk);
        }
      }))
      .catch((e) => ({ text: null, status: null, error: String((e && e.message) || e) }))
      .then((r) => { a.result = r || { text: null, error: 'no answer' }; a.done = true; poke(); });
    return a;
  };
  const stopOthers = () => {
    for (const a of active.values()) {
      if (a.i === owner || a.done) continue;
      active.delete(a.i);
      try { onSlow(a.i, now() - a.at); } catch (e) { /* a record never breaks a reply */ }
      a.ctrl.abort();
    }
  };

  for (;;) {
    if (owner === null && !active.size) {
      if (next >= items.length || !mayStart(next)) return last;
      start(false);
    }
    const finished = [...active.values()].find((a) => a.done && (owner === null || a.i === owner));
    if (finished) {
      const { i, result } = finished;
      active.delete(i);
      last = { index: i, result };
      if (owner === i || hasAnswer(result)) { owner = i; stopOthers(); return last; }
      if (onFail(i, result) === true) { owner = i; stopOthers(); return last; }
      continue;
    }
    waiting = new Promise((resolve) => { wake = resolve; });
    let timer = null;
    const canHedge = owner === null && next < items.length && active.size < MAX_BESIDE && mayStart(next) && mayHedge(next);
    if (canHedge) {
      const newest = Math.max(...[...active.values()].map((a) => a.at));
      timer = setTimeout(() => { if (owner === null && ![...active.values()].some((a) => a.done)) { start(true); } poke(); }, Math.max(0, hedgeMs - (now() - newest)));
    }
    await waiting;
    if (timer) clearTimeout(timer);
  }
}
