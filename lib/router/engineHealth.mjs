// FASTER CHAT: which engines have been answering lately.
//
// The breaker (lib/aiRouter.mjs) lives in one server's memory for a minute to
// a day, so a fresh server asked the same failing engine first every time (30
// days to 28 Dec: the first engine failed 16 of 16 chat calls, the last in
// line answered 14 of 14). This reads the last week of chat calls from the
// usage table, and an engine whose last three or more calls all failed goes
// to the back of the free engines. It is never dropped: it is still tried
// when the others can't answer, one answer brings it back, and after a week
// without a call it gets its place back.
//
// Only provider, ok and time are read. If the table can't be read in time,
// the order is the usual one.
import { USAGE_TABLE, isPaidProvider, onRouterReset } from '../aiRouter.mjs';

export const HEALTH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const HEALTH_REFRESH_MS = 10 * 60 * 1000;
export const FAILS_TO_DEMOTE = 3;

let streaks = new Map(); // provider -> { fails, at } (failures since its last answer)
let loadedAt = -Infinity;
let loading = null;

export function noteEngine(provider, ok, now = Date.now()) {
  if (!provider) return;
  const s = streaks.get(provider);
  streaks.set(provider, ok ? { fails: 0, at: now } : { fails: (s ? s.fails : 0) + 1, at: now });
}

export function isFailing(provider, now = Date.now()) {
  const s = streaks.get(provider);
  return !!s && s.fails >= FAILS_TO_DEMOTE && now - s.at < HEALTH_WINDOW_MS;
}

// Failing free engines behind the other free ones; paid engines never move
// (a paid engine must not jump ahead of a free one).
export function orderByHealth(plan, now = Date.now()) {
  const free = plan.filter((c) => !isPaidProvider(c.provider) || c.freeOnly);
  if (free.length < 2) return plan;
  const sorted = free.filter((c) => !isFailing(c.provider, now)).concat(free.filter((c) => isFailing(c.provider, now)));
  let k = 0;
  return plan.map((c) => (free.includes(c) ? sorted[k++] : c));
}

// Newest first: failures up to the first answer, per provider.
export function streaksFrom(rows) {
  const out = new Map();
  const closed = new Set();
  for (const r of rows) {
    if (!r || !r.provider || closed.has(r.provider)) continue;
    const at = Date.parse(r.at) || 0;
    const s = out.get(r.provider) || { fails: 0, at };
    if (r.ok) closed.add(r.provider); else s.fails++;
    out.set(r.provider, s);
  }
  return out;
}

export async function loadEngineHealth({ supUrl, supKey, fetchImpl = globalThis.fetch, timeoutMs = 700, now = Date.now() } = {}) {
  if (!supUrl || !supKey || now - loadedAt < HEALTH_REFRESH_MS) return;
  if (!loading) {
    loading = (async () => {
      try {
        const since = new Date(now - HEALTH_WINDOW_MS).toISOString();
        const res = await fetchImpl(`${supUrl}/rest/v1/${USAGE_TABLE}?select=provider,ok,at&task=in.(light,heavy)&cached=is.false&at=gte.${encodeURIComponent(since)}&order=at.desc&limit=100`, { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` }, cache: 'no-store', signal: AbortSignal.timeout(3000) });
        const rows = res && res.ok ? await res.json() : null;
        if (Array.isArray(rows)) { streaks = streaksFrom(rows); loadedAt = now; }
      } catch (e) { /* the usual order stands */ } finally { loading = null; }
    })();
  }
  let timer;
  await Promise.race([loading, new Promise((r) => { timer = setTimeout(r, timeoutMs); })]);
  clearTimeout(timer);
}

onRouterReset(() => { streaks = new Map(); loadedAt = -Infinity; loading = null; });
