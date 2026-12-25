-- Study sessions of signed-in accounts: what somebody booked or timed, and how it went.
-- See docs/ARCHITECTURE.md section 6. Only the owner can see them. The monitoring in the schema admin
-- does not include them, and neither does the permission to read notes.

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- A top-level folder. No foreign key: the hours stay when the notebook is deleted.
  notebook_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  plan text not null check (plan in ('pomodoro', 'deep-work', 'on-and-off', 'freestyle')),
  starts_at timestamptz not null,
  -- Null for time that was not booked before.
  planned_minutes integer check (planned_minutes between 5 and 720),
  -- StudyGoal[] in frontend/src/services/persistence/types.ts
  goals jsonb not null default '[]' check (jsonb_typeof(goals) = 'array'),
  studied_seconds integer not null default 0 check (studied_seconds between 0 and 86400),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint study_sessions_goals_size check (pg_column_size(goals) <= 16 * 1024)
);

create index study_sessions_owner_id_idx on public.study_sessions (owner_id, starts_at);

-- Keeps one account from filling the database. 5000 are several a day for years.
create function private.check_study_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := (select owner_id from added limit 1);
begin
  perform from public.subscriptions where user_id = account_id for update;
  if (select count(*) from public.study_sessions where owner_id = account_id) > 5000 then
    raise exception 'study_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function private.check_study_limit() from public;

create trigger study_sessions_check_limit after insert on public.study_sessions
  referencing new table as added
  for each statement execute function private.check_study_limit();

alter table public.study_sessions enable row level security;

grant select, delete on public.study_sessions to authenticated;
grant insert (
  id, owner_id, notebook_id, title, plan, starts_at, planned_minutes, goals, studied_seconds,
  reviewed_at
) on public.study_sessions to authenticated;
grant update (
  notebook_id, title, plan, starts_at, planned_minutes, goals, studied_seconds, reviewed_at
) on public.study_sessions to authenticated;

create policy "Owners manage their study sessions" on public.study_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
