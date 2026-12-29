-- PG1's work log: what is live, in progress, decided or waiting on Gift, so
-- PG1's chat knows what we are doing (lib/workLog.mjs). Additive and safe to
-- run again. Server only: no browser or public key can read or write it.
create table if not exists public.pg1_work_log (
  id          text primary key check (id ~ '^[a-z0-9-]{3,60}$'),
  project     text not null check (char_length(project) between 2 and 40),
  title       text not null check (char_length(title) between 3 and 140),
  detail      text not null default '' check (char_length(detail) <= 400),
  status      text not null check (status in ('live', 'in_progress', 'waiting_on_gift', 'planned', 'decided', 'dropped')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pg1_work_log_updated_idx on public.pg1_work_log (updated_at desc);
alter table public.pg1_work_log enable row level security;
revoke all on table public.pg1_work_log from anon, authenticated;
grant select, insert, update, delete on table public.pg1_work_log to service_role;
