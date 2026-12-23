-- What the owner of InnKI sees in Supabase's Table Editor, in the schema "admin": who uses the app
-- and how much, never what they write. The API does not expose this schema, and the roles behind
-- it (anon, authenticated, service_role) have no rights here.

create schema admin;
revoke all on schema admin from public, anon, authenticated, service_role;
comment on schema admin is 'Monitoring for the owner. Shows activity, never content.';

create table admin.activity_events (
  id bigint generated always as identity primary key,
  -- Emptied when the account is deleted.
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (
    kind in (
      'signed_up', 'document_created', 'documents_edited', 'document_deleted', 'pdf_added',
      'plan_changed', 'account_deleted'
    )
  ),
  detail text,
  happened_at timestamptz not null default now()
);

comment on table admin.activity_events is
  'Raw data behind activity_feed and daily_stats, written by triggers. Kept for a year.';
comment on column admin.activity_events.detail is
  'The service someone signed up with, or the id of their new plan.';

create index activity_events_user_id_idx on admin.activity_events (user_id, happened_at);
create index activity_events_happened_at_idx on admin.activity_events (happened_at);

alter table admin.activity_events enable row level security;

-- Recording --------------------------------------------------------------------------------------

-- Monitoring must never get in the way of what it records, so trouble here is only logged.
create function private.record_activity(
  account_id uuid, event_kind text, event_detail text default null
) returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Documents are saved every few seconds. One event per day says that someone worked on them.
  if event_kind = 'documents_edited' and exists (
    select 1 from admin.activity_events
    where user_id = account_id
      and kind = event_kind
      and happened_at >= date_trunc('day', now(), 'UTC')
  ) then
    return;
  end if;

  -- Deleting an account deletes its documents as well. By then the user no longer exists.
  insert into admin.activity_events (user_id, kind, detail)
  select id, event_kind, event_detail from auth.users where id = account_id;
exception when others then
  raise warning 'An event (%) was not recorded (%)', event_kind, sqlstate;
end;
$$;

create function private.record_sign_up() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_activity(new.id, 'signed_up', new.raw_app_meta_data ->> 'provider');
  return null;
end;
$$;

create function private.record_account_deletion() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into admin.activity_events (kind) values ('account_deleted');
  return null;
exception when others then
  raise warning 'The deletion of an account was not recorded (%)', sqlstate;
  return null;
end;
$$;

create function private.record_document_activity() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  case tg_op
    when 'INSERT' then
      perform private.record_activity(
        new.owner_id, case new.kind when 'pdf' then 'pdf_added' else 'document_created' end
      );
    when 'UPDATE' then
      perform private.record_activity(new.owner_id, 'documents_edited');
    when 'DELETE' then
      perform private.record_activity(old.owner_id, 'document_deleted');
  end case;
  return null;
end;
$$;

create function private.record_plan_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_activity(new.user_id, 'plan_changed', new.plan_id);
  return null;
end;
$$;

revoke execute on function
  private.record_activity(uuid, text, text), private.record_sign_up(),
  private.record_account_deletion(), private.record_document_activity(),
  private.record_plan_change()
from public;

create trigger record_sign_up after insert on auth.users
  for each row execute function private.record_sign_up();
create trigger record_account_deletion after delete on auth.users
  for each row execute function private.record_account_deletion();
create trigger documents_record_activity after insert or update or delete on public.documents
  for each row execute function private.record_document_activity();
create trigger subscriptions_record_plan_change after update on public.subscriptions
  for each row when (old.plan_id is distinct from new.plan_id)
  execute function private.record_plan_change();

-- Housekeeping -----------------------------------------------------------------------------------

create extension if not exists pg_cron;

create function private.tidy_records() returns void
language sql
set search_path = ''
as $$
  delete from admin.activity_events where happened_at < now() - interval '1 year';
  delete from public.ai_runs where started_at < now() - interval '1 year';

  -- A run lasts five minutes at most. These never reported back, for example because the API was
  -- restarted.
  update public.ai_runs set status = 'interrupted'
  where status = 'running' and started_at < now() - interval '1 hour';

  -- Accounts whose rows could not be created at sign-up.
  select private.ensure_account(users.id)
  from auth.users
  where not exists (select 1 from public.subscriptions where user_id = users.id)
    or not exists (select 1 from public.profiles where profiles.id = users.id);
$$;

revoke execute on function private.tidy_records() from public;

select cron.schedule('tidy-records', '17 3 * * *', 'select private.tidy_records()');

-- Views ------------------------------------------------------------------------------------------
-- `security_invoker` keeps them harmless even if this schema were exposed by mistake: they show
-- nothing to a role that cannot read the tables behind them.

create view admin.users_overview with (security_invoker = true) as
select
  users.email,
  profiles.display_name as name,
  (
    select string_agg(initcap(provider), ', ' order by provider)
    from auth.identities
    where identities.user_id = users.id
  ) as sign_in_methods,
  users.email_confirmed_at is not null as email_confirmed,
  users.created_at as signed_up_at,
  greatest(
    users.last_sign_in_at,
    (select max(updated_at) from auth.sessions where sessions.user_id = users.id),
    (select max(happened_at) from admin.activity_events where activity_events.user_id = users.id),
    (select max(started_at) from public.ai_runs where ai_runs.user_id = users.id)
  ) as last_seen_at,
  plan.name as plan,
  written.documents,
  written.pdfs,
  round(stored.bytes / 1024.0 / 1024.0, 1) as storage_used_mb,
  asked.runs as ai_runs_last_30_days,
  asked.cost_usd as ai_cost_usd_last_30_days,
  users.id as user_id
from auth.users
left join public.profiles on profiles.id = users.id
cross join lateral private.plan_of(users.id) as plan
cross join lateral private.files_of(users.id) as stored
cross join lateral (
  select count(*) as documents, count(*) filter (where kind = 'pdf') as pdfs
  from public.documents
  where owner_id = users.id
) as written
cross join lateral (
  select count(*) as runs, coalesce(sum(cost_usd), 0) as cost_usd
  from public.ai_runs
  where ai_runs.user_id = users.id and started_at >= now() - interval '30 days'
) as asked
order by last_seen_at desc nulls last;

comment on view admin.users_overview is
  'One row per user: who they are, their plan and how much they use. Most recently seen first.';
comment on column admin.users_overview.sign_in_methods is
  'Email (with a password), Google, or both.';
comment on column admin.users_overview.last_seen_at is
  'When they last signed in or used the app: the app renews their sign-in every hour.';
comment on column admin.users_overview.documents is 'All documents, PDFs included.';
comment on column admin.users_overview.ai_cost_usd_last_30_days is
  'What InnKI paid. Runs on their own AI account cost InnKI nothing.';
comment on column admin.users_overview.user_id is
  'Look for this id in public.subscriptions to change their plan.';

create view admin.activity_feed with (security_invoker = true) as
with entries as (
  select
    happened_at,
    user_id,
    false as is_guest,
    case kind
      when 'signed_up' then 'signed up' || coalesce(' with ' || initcap(detail), '')
      when 'document_created' then 'created a document'
      when 'documents_edited' then 'worked on their documents'
      when 'document_deleted' then 'deleted a document'
      when 'pdf_added' then 'added a PDF'
      when 'plan_changed' then 'is now on the ' || coalesce(plans.name, detail) || ' plan'
      when 'account_deleted' then 'deleted their account'
    end as what
  from admin.activity_events
  left join public.plans on kind = 'plan_changed' and plans.id = detail
  union all
  select
    started_at,
    user_id,
    is_guest,
    case status
      when 'running' then 'is asking the AI'
      when 'completed' then 'asked the AI' || coalesce(' (' || model || ')', '')
      when 'cancelled' then 'asked the AI and stopped it'
      when 'interrupted' then 'asked the AI, but the server was interrupted'
      when 'failed' then 'asked the AI, but it failed (' || coalesce(error_code, 'unknown') || ')'
    end
  from public.ai_runs
)
select
  entries.happened_at,
  person.who || ' ' || entries.what as activity,
  person.who as person
from entries
left join auth.users on users.id = entries.user_id
cross join lateral (
  select case
    when entries.is_guest then 'A guest'
    when entries.user_id is null then 'A former user'
    else coalesce(users.email, 'A user without an address')
  end as who
) as person
order by entries.happened_at desc;

comment on view admin.activity_feed is
  'What people did, newest first. Work on documents appears once per person and day.';

create view admin.daily_stats with (security_invoker = true) as
with days as (
  select generate_series(
    date_trunc('day', now() at time zone 'UTC') - interval '89 days',
    date_trunc('day', now() at time zone 'UTC'),
    interval '1 day'
  )::date as day
),
events as (
  select (happened_at at time zone 'UTC')::date as day, user_id, kind
  from admin.activity_events
),
runs as (
  select (started_at at time zone 'UTC')::date as day, user_id, is_guest, cost_usd
  from public.ai_runs
),
event_counts as (
  select
    day,
    count(*) filter (where kind = 'signed_up') as sign_ups,
    count(*) filter (where kind in ('document_created', 'pdf_added')) as documents
  from events
  group by day
),
run_counts as (
  select
    day,
    count(*) as runs,
    count(*) filter (where is_guest) as guest_runs,
    sum(cost_usd) as cost_usd
  from runs
  group by day
),
active_users as (
  select day, count(distinct user_id) as users
  from (select day, user_id from events union all select day, user_id from runs) as activity
  group by day
)
select
  days.day,
  coalesce(event_counts.sign_ups, 0) as sign_ups,
  coalesce(active_users.users, 0) as active_users,
  coalesce(event_counts.documents, 0) as documents_created,
  coalesce(run_counts.runs, 0) as ai_runs,
  coalesce(run_counts.guest_runs, 0) as ai_runs_by_guests,
  coalesce(run_counts.cost_usd, 0) as ai_cost_usd
from days
left join event_counts using (day)
left join run_counts using (day)
left join active_users using (day)
order by days.day desc;

comment on view admin.daily_stats is 'The last 90 days, one row per day (UTC), today first.';
comment on column admin.daily_stats.active_users is
  'Signed-in users who signed up, saved something or asked the AI. Guests cannot be counted.';
comment on column admin.daily_stats.documents_created is 'New documents, PDFs included.';
comment on column admin.daily_stats.ai_cost_usd is 'What InnKI paid for the AI that day.';

create view admin.ai_usage with (security_invoker = true) as
select
  coalesce(model, 'No model answered') as model,
  service,
  case paid_by when 'innki' then 'InnKI' else 'The user' end as paid_by,
  count(*) as runs_last_30_days,
  count(*) filter (where status = 'completed') as completed,
  count(*) filter (where status = 'failed') as failed,
  count(*) filter (where status in ('cancelled', 'interrupted')) as stopped_early,
  mode() within group (order by error_code) as most_common_error,
  sum(input_tokens) as input_tokens,
  sum(output_tokens) as output_tokens,
  sum(cost_usd) as cost_usd_last_30_days,
  round(avg(duration_ms) / 1000.0, 1) as average_seconds
from public.ai_runs
where started_at >= now() - interval '30 days'
group by ai_runs.model, service, ai_runs.paid_by
order by runs_last_30_days desc;

comment on view admin.ai_usage is
  'The AI models used in the last 30 days, the most used first.';
comment on column admin.ai_usage.service is 'The provider that ran the model.';
comment on column admin.ai_usage.input_tokens is
  'How much the model read. A token is about three quarters of a word.';
comment on column admin.ai_usage.output_tokens is 'How much the model wrote.';
comment on column admin.ai_usage.cost_usd_last_30_days is
  'What InnKI paid. Zero for free models and for runs on the user''s own AI account.';
