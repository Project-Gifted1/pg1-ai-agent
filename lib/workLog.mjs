// What we are doing: PG1's work log (public.pg1_work_log), for his chat with
// the signed-in operator only.
//
// Claude writes a row when something ships, starts, is decided or waits on
// Gift. Every operator turn gets the short version (the newest few and what is
// waiting); a question about our work gets the full one. Read with a short
// time limit and kept for a minute, so a slow database never slows a reply; if
// it cannot be read PG1 is told so rather than left to guess.

export const WORK_CACHE_MS = 60000;
export const WORK_TIMEOUT_MS = 900;
export const WORK_ROWS = 40;
const LABELS = Object.freeze({ waiting_on_gift: 'Waiting on Gift', in_progress: 'In progress', live: 'Live', decided: 'Decided', planned: 'Planned' });
const SHORT = Object.freeze({ waiting_on_gift: 3, in_progress: 3, live: 4 });
const FULL = Object.freeze({ waiting_on_gift: 8, in_progress: 8, live: 12, decided: 6, planned: 8 });
const ABOUT_WORK_RE = /\bwe(?:'?re|'?ve)?\b|\bour\b|\bworking\s+on\b|\blatest\b|\brecent|\bupdat|\bnew\b|\bships?\b|\bshipped|\breleas|\blive\b|\bprogress|\bwaiting\b|\bpending|\bnext\b|\bplan(?:s|ned|ning)?\b|\bproject|\broad\s*map|\bbuil[dt]|\bchanged?\b|\bfix(?:ed|es)?\b|\btoday\b|\byesterday\b|\bclaude\b|\bmuse\b|\bgrok\b|\btransit\b|\bgarage\b|\brent\s*check|\bscam\s*check|\bcity\b|\bavatar\b|\breel|\bvideo\b|what'?s\s+(?:up|happening|going\s+on)/i;
export const asksAboutWork = (text) => ABOUT_WORK_RE.test(String(text || ''));

let cache = { at: 0, rows: null, ok: false };
export function __resetWorkLog() { cache = { at: 0, rows: null, ok: false }; }

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f[\]<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export async function readWorkLog({ supUrl, supKey, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  if (!supUrl || !supKey) return { ok: false, rows: [] };
  if (cache.rows && now - cache.at < WORK_CACHE_MS) return { ok: cache.ok, rows: cache.rows };
  try {
    const res = await fetchImpl(`${supUrl}/rest/v1/pg1_work_log?select=project,title,detail,status,updated_at&status=neq.dropped&order=updated_at.desc&limit=${WORK_ROWS}`, { headers: { apikey: supKey, Authorization: `Bearer ${supKey}` }, signal: AbortSignal.timeout(WORK_TIMEOUT_MS) });
    if (!res || !res.ok) throw new Error('unreadable');
    const data = await res.json();
    cache = { at: now, ok: true, rows: (Array.isArray(data) ? data : []).filter((r) => r && LABELS[r.status]) };
  } catch (e) {
    // The last list we had still stands for this minute, or none.
    cache = { at: now, ok: !!(cache.rows && cache.rows.length), rows: cache.rows || [] };
  }
  return { ok: cache.ok, rows: cache.rows };
}

const day = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', timeZone: 'Europe/Dublin' }); };

export function workLogBlock({ ok, rows } = {}, text = '') {
  const full = asksAboutWork(text);
  if (!ok || !rows || !rows.length) return full ? '\n\n[OUR WORK]: The work log could not be read just now. If asked what we are working on, say so; do not guess.' : '';
  const caps = full ? FULL : SHORT; const out = [];
  for (const status of Object.keys(LABELS)) {
    const list = rows.filter((r) => r.status === status).slice(0, caps[status] || 0); if (!list.length) continue;
    out.push(`${LABELS[status]}:`);
    for (const r of list) { const d = full ? clean(r.detail, 240) : ''; out.push(`- ${clean(r.project, 40)}: ${clean(r.title, 140)}${day(r.updated_at) ? ` (${day(r.updated_at)})` : ''}${d ? `. ${d}` : ''}`); }
  }
  return `\n\n[OUR WORK (the log kept by Claude, who builds with Gift; Muse and Grok handle social posts)]:\n${out.join('\n')}\nThis is what you know of our work beyond this chat${full ? '' : ' (shortened; ask-by-topic gets more)'}. Speak of it as ours. Never add to it or say something is live unless it is listed as live.`;
}
