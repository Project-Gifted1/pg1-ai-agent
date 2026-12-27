// Who may run the five jobs that run more than once a day. Vercel's free
// plan runs a job once a day at most, so PG1's own database calls these on
// their real schedule (supabase/migrations/20261227100000_pg1_job_schedule.sql).
//
// Two ways in, both fail closed:
//   1. Vercel's own daily call, with CRON_SECRET (lib/cronAuth.mjs);
//   2. the database's call, with a random key the database made for itself
//      and never shows. The app does not hold that key: it hashes what it
//      was given and asks the database whether the hash is right, with the
//      service-role key it already has.
//
// Wrong keys are limited per instance, so guessing cannot flood the database.

import crypto from 'node:crypto';
import { checkCronAuth } from './cronAuth.mjs';
import { getSupabaseCreds } from './supabase.mjs';

export const SCHEDULE_KEY_HEADER = 'x-pg1-schedule-key';
export const MAX_WRONG_KEYS = 10;
const WINDOW_MS = 60 * 1000;
let wrong = { since: 0, n: 0 };
export function __resetScheduleAuth() { wrong = { since: 0, n: 0 }; }

export async function checkScheduleAuth(req, { env = process.env, fetchImpl = (u, o) => globalThis.fetch(u, o), now = Date.now } = {}) {
  const cron = checkCronAuth(req, env);
  if (cron.ok) return cron;
  const key = req && req.headers ? req.headers[SCHEDULE_KEY_HEADER] : undefined;
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return cron;
  const t = now();
  if (t - wrong.since > WINDOW_MS) wrong = { since: t, n: 0 };
  if (wrong.n >= MAX_WRONG_KEYS) return { ok: false, status: 429, error: 'Too many wrong keys.' };
  const refused = () => { wrong.n += 1; return { ok: false, status: 401, error: 'Unauthorized' }; };
  try {
    const { supUrl, supKey } = getSupabaseCreds();
    const r = await fetchImpl(`${supUrl}/rest/v1/rpc/pg1_schedule_key_ok`, {
      method: 'POST',
      headers: { apikey: supKey, Authorization: `Bearer ${supKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key_hash: crypto.createHash('sha256').update(key, 'utf8').digest('hex') }),
      signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return refused();
    return (await r.json()) === true ? { ok: true } : refused();
  } catch (e) {
    return refused();
  }
}
