-- Allows 'before-ai' snapshots in document_versions and stores study breaks (planned, mid-session,
-- and standalone) alongside study_sessions. Only the owner can see or change their rows.

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.document_versions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%reason%'
  loop
    execute format(
      'alter table public.document_versions drop constraint %I',
      constraint_row.conname
    );
  end loop;
end;
$$;

alter table public.document_versions
  add constraint document_versions_reason_check
  check (reason in ('open', 'auto', 'before-restore', 'before-ai'));

create table if not exists public.study_breaks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id uuid,
  notebook_id uuid,
  kind text not null check (kind in ('planned', 'mid-session', 'standalone')),
  starts_at timestamptz not null,
  target_seconds integer check (target_seconds between 30 and 14400),
  duration_seconds integer not null default 0 check (duration_seconds between 0 and 86400),
  created_at timestamptz not null default now()
);

create index if not exists study_breaks_owner_id_idx on public.study_breaks (owner_id, starts_at);

create or replace function private.check_study_break_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := (select owner_id from added limit 1);
begin
  perform from public.subscriptions where user_id = account_id for update;
  if (select count(*) from public.study_breaks where owner_id = account_id) > 10000 then
    raise exception 'study_break_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function private.check_study_break_limit() from public;

drop trigger if exists study_breaks_check_limit on public.study_breaks;
create trigger study_breaks_check_limit after insert on public.study_breaks
  referencing new table as added
  for each statement execute function private.check_study_break_limit();

alter table public.study_breaks enable row level security;

revoke all on public.study_breaks from public, anon, service_role;
grant select, delete on public.study_breaks to authenticated;
grant insert (
  id, owner_id, session_id, notebook_id, kind, starts_at, target_seconds, duration_seconds
) on public.study_breaks to authenticated;
grant update (duration_seconds, target_seconds) on public.study_breaks to authenticated;

drop policy if exists "Owners manage their study breaks" on public.study_breaks;
create policy "Owners manage their study breaks" on public.study_breaks
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
