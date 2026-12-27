/**
 * The five frequent jobs, run by the database (Vercel's free plan runs a job
 * once a day at most).
 *   - checkScheduleAuth: CRON_SECRET still works; a database key passes only
 *     when the database says its fingerprint is right; everything else is
 *     refused, a broken or missing database included; wrong keys are limited;
 *   - the key itself never leaves in a request, only its SHA-256;
 *   - the migration runs twice without harm, keeps its key, hides it from
 *     every API role, and can only call PG1's five job addresses.
 * Run with: node --test tests/schedule-auth.test.mjs
 */
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { checkScheduleAuth, SCHEDULE_KEY_HEADER, MAX_WRONG_KEYS, __resetScheduleAuth } from '../lib/scheduleAuth.mjs';

const ENV = { ...process.env };
const KEY = 'ab'.repeat(32);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
beforeEach(() => { process.env = { ...ENV, SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', CRON_SECRET: 'cron-test' }; delete process.env.SUPABASEAPI_KEY; __resetScheduleAuth(); });
after(() => { process.env = ENV; });
const req = (headers) => ({ method: 'GET', headers });
const db = (answer, calls = []) => async (url, o) => { calls.push({ url, body: o.body, auth: o.headers.Authorization }); if (answer instanceof Error) throw answer; return new Response(JSON.stringify(typeof answer === 'function' ? answer(JSON.parse(o.body)) : answer.body), { status: answer.status || 200 }); };
const right = (b) => b.p_key_hash === sha(KEY);

test('CRON_SECRET passes without asking the database', async () => {
  const calls = [];
  assert.deepEqual(await checkScheduleAuth(req({ authorization: 'Bearer cron-test' }), { fetchImpl: db(right, calls) }), { ok: true });
  assert.equal(calls.length, 0);
});

test('the database key passes on its fingerprint; the key itself is never sent on', async () => {
  const calls = [];
  assert.deepEqual(await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), { fetchImpl: db(right, calls) }), { ok: true });
  assert.equal(calls[0].url, 'https://supabase.test/rest/v1/rpc/pg1_schedule_key_ok');
  assert.ok(!JSON.stringify(calls).includes(KEY));
});

test('refused: no key, a malformed one, a wrong one, and any database trouble', async () => {
  const calls = [];
  for (const h of [{}, { authorization: 'Bearer wrong' }, { [SCHEDULE_KEY_HEADER]: 'x' }, { [SCHEDULE_KEY_HEADER]: KEY.toUpperCase() }, { [SCHEDULE_KEY_HEADER]: KEY + '0' }, { [SCHEDULE_KEY_HEADER]: [KEY] }]) {
    assert.equal((await checkScheduleAuth(req(h), { fetchImpl: db(right, calls) })).status, 401);
  }
  assert.equal(calls.length, 0, 'a malformed key never reaches the database');
  for (const a of [{ body: false }, { body: 'true' }, { body: 1 }, { body: null }, { status: 500, body: true }, new Error('down')]) {
    assert.equal((await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), { fetchImpl: db(a) })).ok, false);
  }
  delete process.env.SUPABASE_URL;
  assert.equal((await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), { fetchImpl: db(right) })).ok, false);
});

test('wrong keys are limited each minute; CRON_SECRET still works meanwhile', async () => {
  const calls = []; let t = 1e6; const o = { fetchImpl: db({ body: false }, calls), now: () => t };
  for (let i = 0; i < MAX_WRONG_KEYS + 5; i++) await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), o);
  assert.equal(calls.length, MAX_WRONG_KEYS);
  assert.equal((await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), o)).status, 429);
  assert.equal((await checkScheduleAuth(req({ authorization: 'Bearer cron-test' }), o)).ok, true);
  t += 61000;
  assert.equal((await checkScheduleAuth(req({ [SCHEDULE_KEY_HEADER]: KEY }), { ...o, fetchImpl: db(right) })).ok, true);
});

test('the five job routes use it', () => {
  for (const f of ['heartbeat/pulse.js', 'flags/monitor.mjs', 'watchlists/recheck.mjs', 'watches/sync.mjs', 'autonomous/tick.mjs']) {
    assert.match(readFileSync(new URL(`../api/${f}`, import.meta.url), 'utf8'), /= await checkScheduleAuth\(req\);/, f);
  }
});

test('the migration: safe to run twice, one hidden key, only PG1\'s five jobs', async () => {
  const pg = new PGlite();
  await pg.exec(`create role anon; create role authenticated; create role service_role;
    create schema extensions; create schema net; create schema cron;
    create function extensions.gen_random_bytes(n int) returns bytea language sql as $$ select decode(md5(random()::text) || md5(random()::text), 'hex') $$;
    create table net.sent(url text, headers jsonb);
    create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.sent values (url, headers); select 1::bigint $$;
    create table cron.job(jobname text primary key, schedule text, command text);
    create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.job values (a, b, c) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command; select 1::bigint $$;`);
  const sql = readFileSync(new URL('../supabase/migrations/20261227100000_pg1_job_schedule.sql', import.meta.url), 'utf8');
  await pg.exec(sql);
  const key = (await pg.query('select key from private.pg1_schedule_key')).rows[0].key;
  await pg.exec(sql);
  assert.deepEqual((await pg.query('select key from private.pg1_schedule_key')).rows, [{ key }], 'the key stays');
  const jobs = (await pg.query('select * from cron.job order by jobname')).rows;
  assert.equal(jobs.length, 5);
  assert.ok(!JSON.stringify(jobs).includes(key), 'the schedule never holds the key');
  for (const j of jobs) await pg.exec(j.command);
  const sent = (await pg.query('select * from net.sent')).rows;
  assert.deepEqual(sent.map((s) => s.url).sort(), ['autonomous/tick', 'flags/monitor', 'heartbeat/pulse', 'watches/sync', 'watchlists/recheck'].map((p) => `https://pg1-ai-agent.vercel.app/api/${p}`));
  assert.ok(sent.every((s) => s.headers['x-pg1-schedule-key'] === key));
  await assert.rejects(pg.exec("select private.pg1_run_job('https://evil.test')"), /unknown job/);
  const ok = async (h) => (await pg.query('select public.pg1_schedule_key_ok($1) v', [h])).rows[0].v;
  assert.deepEqual([await ok(sha(key)), await ok(sha('x')), await ok(key), await ok(null)], [true, false, false, false]);
  for (const role of ['anon', 'authenticated']) { const r = (await pg.query(`select has_function_privilege('${role}', 'public.pg1_schedule_key_ok(text)', 'execute') a, has_function_privilege('${role}', 'private.pg1_run_job(text)', 'execute') b, has_table_privilege('${role}', 'private.pg1_schedule_key', 'select') c`)).rows[0]; assert.deepEqual(r, { a: false, b: false, c: false }, role); }
  const s = (await pg.query("select has_function_privilege('service_role', 'public.pg1_schedule_key_ok(text)', 'execute') a, has_function_privilege('service_role', 'private.pg1_run_job(text)', 'execute') b, has_table_privilege('service_role', 'private.pg1_schedule_key', 'select') c")).rows[0];
  assert.deepEqual(s, { a: true, b: false, c: false });
  await pg.close();
});
