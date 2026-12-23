-- Every request to the AI, and the limits of the plans. The API writes the runs with its server
-- key; users cannot. Nothing here says what a run was about.

create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  -- Emptied when the account is deleted: the run no longer points to a person, but its cost still
  -- counts in the statistics.
  user_id uuid references auth.users (id) on delete set null,
  is_guest boolean not null default false,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed', 'cancelled', 'interrupted')),
  error_code text,
  service text,
  model text,
  paid_by text not null default 'innki' check (paid_by in ('innki', 'user')),
  counts_toward_plan boolean not null default true,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  duration_ms integer,
  started_at timestamptz not null default now()
);

comment on table public.ai_runs is
  'One row per request to the AI, without any content. Kept for a year.';
comment on column public.ai_runs.error_code is
  'Why it failed, in the words of the API, for example rate_limited.';
comment on column public.ai_runs.service is 'The provider that ran the model.';
comment on column public.ai_runs.model is 'Empty when no model answered.';
comment on column public.ai_runs.paid_by is 'Whose AI account was used.';
comment on column public.ai_runs.counts_toward_plan is
  'Whether it uses up the monthly allowance. Runs on the user''s own AI account do not, and neither do runs that reached no model.';
comment on column public.ai_runs.cost_usd is
  'What InnKI paid. Zero for free models and for runs on the user''s own AI account.';

create index ai_runs_user_id_idx on public.ai_runs (user_id, started_at)
  where user_id is not null;
create index ai_runs_started_at_idx on public.ai_runs (started_at);

alter table public.ai_runs enable row level security;
revoke all on public.ai_runs from anon, authenticated, service_role;
grant select, insert, update on public.ai_runs to service_role;
-- Only what public.account_usage() needs for counting.
grant select (user_id, counts_toward_plan, started_at) on public.ai_runs to authenticated;

create policy "Users see their runs" on public.ai_runs
  for select to authenticated using (user_id = (select auth.uid()));

-- Limits -----------------------------------------------------------------------------------------
-- The functions below run with the rights of their caller, so users get answers only about
-- themselves, whatever id they pass.

create function private.plan_of(account_id uuid) returns public.plans
language sql stable
set search_path = ''
as $$
  select plans.*
  from public.plans
  where plans.id = coalesce(
    (
      select plan_id from public.subscriptions
      where user_id = account_id and status in ('active', 'trialing', 'past_due')
    ),
    'free'
  );
$$;

-- The allowance renews with the calendar month (UTC), however often someone pays.
create function private.month_start() returns timestamptz
language sql stable
set search_path = ''
as $$
  select date_trunc('month', now(), 'UTC');
$$;

create function private.next_month_start() returns timestamptz
language sql stable
set search_path = ''
as $$
  select date_add(private.month_start(), interval '1 month', 'UTC');
$$;

create function private.ai_runs_used(account_id uuid) returns integer
language sql stable
set search_path = ''
as $$
  select count(*)::integer
  from public.ai_runs
  where user_id = account_id and counts_toward_plan and started_at >= private.month_start();
$$;

create function private.files_of(account_id uuid, out files integer, out bytes bigint)
language sql stable
set search_path = ''
as $$
  -- A range rather than a pattern, because it uses the index. '0' is the character after '/'.
  select count(*)::integer, coalesce(sum((metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects
  where bucket_id = 'assets'
    and name collate "C" >= account_id::text || '/'
    and name collate "C" < account_id::text || '0';
$$;

revoke execute on function
  private.plan_of(uuid), private.month_start(), private.next_month_start(),
  private.ai_runs_used(uuid), private.files_of(uuid)
from public;
grant execute on function
  private.plan_of(uuid), private.month_start(), private.next_month_start(),
  private.ai_runs_used(uuid), private.files_of(uuid)
to authenticated;

grant usage on schema private to service_role;
grant execute on function
  private.plan_of(uuid), private.month_start(), private.next_month_start(),
  private.ai_runs_used(uuid)
to service_role;

-- Whether the caller may store another file. The size of a new file is unknown while the upload is
-- being checked, so the last one can go over the limit by the 50 MB that a file may have.
-- A deleted account has no subscription, so a token that is still valid cannot leave files behind.
create or replace function private.has_room_for_files() returns boolean
language sql stable
set search_path = ''
as $$
  select exists (select 1 from public.subscriptions where user_id = auth.uid())
    and stored.files < 1000
    and (
      plan.storage_limit_mb is null
      or stored.bytes < plan.storage_limit_mb::bigint * 1024 * 1024
    )
  from private.files_of(auth.uid()) as stored, private.plan_of(auth.uid()) as plan;
$$;

-- For the API: books a run before it starts, unless the allowance is used up. Locking the
-- subscription makes parallel requests of one user wait for each other, so each of them sees the
-- runs of the others. Fails with a foreign key violation when the account was deleted.
create function public.reserve_ai_run(run_id uuid, account_id uuid)
returns table (is_allowed boolean, run_limit integer, plan_name text, renews_at timestamptz)
language plpgsql
set search_path = ''
as $$
declare
  plan public.plans;
begin
  insert into public.subscriptions (user_id) values (account_id) on conflict do nothing;
  perform from public.subscriptions where user_id = account_id for update;

  plan := private.plan_of(account_id);
  is_allowed := plan.ai_runs_per_month is null
    or private.ai_runs_used(account_id) < plan.ai_runs_per_month;
  if is_allowed then
    insert into public.ai_runs (id, user_id) values (run_id, account_id);
  end if;

  run_limit := plan.ai_runs_per_month;
  plan_name := plan.name;
  renews_at := private.next_month_start();
  return next;
end;
$$;

revoke execute on function public.reserve_ai_run(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_run(uuid, uuid) to service_role;

-- What the caller has used, and how much their plan allows. A limit of null means unlimited.
create function public.account_usage()
returns table (
  plan_id text,
  plan_name text,
  period_start timestamptz,
  period_end timestamptz,
  ai_runs_used integer,
  ai_runs_limit integer,
  storage_used_bytes bigint,
  storage_limit_bytes bigint
)
language sql stable
set search_path = ''
as $$
  select
    plan.id,
    plan.name,
    private.month_start(),
    private.next_month_start(),
    private.ai_runs_used(auth.uid()),
    plan.ai_runs_per_month,
    stored.bytes,
    plan.storage_limit_mb::bigint * 1024 * 1024
  from private.plan_of(auth.uid()) as plan, private.files_of(auth.uid()) as stored;
$$;

revoke execute on function public.account_usage() from public, anon, service_role;
grant execute on function public.account_usage() to authenticated;
