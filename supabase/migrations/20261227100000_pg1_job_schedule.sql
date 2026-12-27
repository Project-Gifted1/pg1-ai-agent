-- PG1's five frequent jobs, run by the database's own scheduler (pg_cron and
-- pg_net, both already on) because Vercel's free plan allows daily jobs only.
-- Additive and safe to run again.

create schema if not exists private;

-- One random key, made here and never shown. Nobody but the owner can read it.
create table if not exists private.pg1_schedule_key (
  id integer primary key default 1 check (id = 1),
  key text not null check (key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table private.pg1_schedule_key enable row level security;
revoke all on table private.pg1_schedule_key from public, anon, authenticated, service_role;
insert into private.pg1_schedule_key (id, key)
values (1, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

-- The app asks "is this the key's fingerprint?" and gets only yes or no.
create or replace function public.pg1_schedule_key_ok(p_key_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.pg1_schedule_key k
    where pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(k.key, 'UTF8')), 'hex') = p_key_hash
  );
$$;
revoke all on function public.pg1_schedule_key_ok(text) from public, anon, authenticated;
grant execute on function public.pg1_schedule_key_ok(text) to service_role;

-- Calls one named job on PG1's own address. No other job or address can be asked for.
create or replace function private.pg1_run_job(p_job text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text := case p_job
    when 'heartbeat' then '/api/heartbeat/pulse'
    when 'flags' then '/api/flags/monitor'
    when 'watchlists' then '/api/watchlists/recheck'
    when 'watches' then '/api/watches/sync'
    when 'autonomous' then '/api/autonomous/tick'
  end;
begin
  if v_path is null then raise exception 'unknown job'; end if;
  perform net.http_get(
    url := 'https://pg1-ai-agent.vercel.app' || v_path,
    headers := pg_catalog.jsonb_build_object(
      'User-Agent', 'pg1-scheduler',
      'x-pg1-schedule-key', (select k.key from private.pg1_schedule_key k where k.id = 1)
    ),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function private.pg1_run_job(text) from public, anon, authenticated, service_role;

-- The same times as before. Scheduling a name again replaces it.
select cron.schedule('pg1-heartbeat', '0 * * * *', $$select private.pg1_run_job('heartbeat')$$);
select cron.schedule('pg1-flags', '17 * * * *', $$select private.pg1_run_job('flags')$$);
select cron.schedule('pg1-watchlists', '23 */6 * * *', $$select private.pg1_run_job('watchlists')$$);
select cron.schedule('pg1-watches', '*/5 * * * *', $$select private.pg1_run_job('watches')$$);
select cron.schedule('pg1-autonomous', '*/10 * * * *', $$select private.pg1_run_job('autonomous')$$);
