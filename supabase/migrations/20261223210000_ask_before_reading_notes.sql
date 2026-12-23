-- What users allow the owner of InnKI, and who wants to hear about the Pro plan.
-- See docs/ARCHITECTURE.md section 6. Users read and change only their own rows.

-- May the developer read my notes? ----------------------------------------------------------------

create table public.reading_permissions (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  is_granted boolean not null,
  -- Which wording the user answered, see READING_TEXT_VERSION in the frontend.
  text_version integer not null check (text_version > 0),
  answered_at timestamptz not null default now(),
  -- Stands for the user in admin.shared_notes. Random, so it cannot be worked out from the account,
  -- and it stays the same when they change their mind.
  pseudonym text not null default 'Person ' || left(md5(gen_random_uuid()::text), 8)
);

comment on table public.reading_permissions is
  'Whether the developer may read someone''s notes. No row: they have not answered, which means no.';

create function private.set_answered_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.answered_at := now();
  return new;
end;
$$;

revoke execute on function private.set_answered_at() from public;

create trigger reading_permissions_set_answered_at before update on public.reading_permissions
  for each row execute function private.set_answered_at();

alter table public.reading_permissions enable row level security;
revoke all on public.reading_permissions from anon, authenticated, service_role;

-- Nobody can set the time, the pseudonym or the user: the database fills them in.
grant select on public.reading_permissions to authenticated;
grant insert (is_granted, text_version), update (is_granted, text_version)
  on public.reading_permissions to authenticated;

create policy "Users see their answer" on public.reading_permissions
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Users answer for themselves" on public.reading_permissions
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "Users change their answer" on public.reading_permissions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Who wants to know when Pro is available? ---------------------------------------------------------

create table public.pro_waitlist (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now()
);

comment on table public.pro_waitlist is
  'Users who asked for one email when the Pro plan is available. See admin.pro_waitlist.';

alter table public.pro_waitlist enable row level security;
revoke all on public.pro_waitlist from anon, authenticated, service_role;
grant select, insert (user_id), delete on public.pro_waitlist to authenticated;

create policy "Users see whether they are on the waitlist" on public.pro_waitlist
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Users join the waitlist" on public.pro_waitlist
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "Users leave the waitlist" on public.pro_waitlist
  for delete to authenticated using (user_id = (select auth.uid()));

-- For the owner ------------------------------------------------------------------------------------

comment on schema admin is
  'For the owner. Shows activity, never content, except shared_notes: the notes of people who agreed.';

create view admin.shared_notes with (security_invoker = true) as
select
  reading_permissions.pseudonym as person,
  documents.title,
  documents.kind,
  documents.created_at,
  documents.updated_at as last_changed_at,
  documents.content,
  documents.id as document_id
from public.reading_permissions
join public.documents on documents.owner_id = reading_permissions.user_id
where reading_permissions.is_granted
  -- An answer covers the wording that was shown. Raise the number together with
  -- READING_TEXT_VERSION, and older answers no longer count.
  and reading_permissions.text_version = 1
order by documents.updated_at desc;

comment on view admin.shared_notes is
  'Documents and conversations of people who allow it right now. To read handwriting, run "npm run shared-notes" in frontend/.';
comment on column admin.shared_notes.person is 'Stands for a user. The same for all of their documents.';
comment on column admin.shared_notes.content is
  'Drawing, text and conversations. PDFs and pictures are not part of it.';

create view admin.pro_waitlist with (security_invoker = true) as
select users.email, pro_waitlist.joined_at
from public.pro_waitlist
join auth.users on users.id = pro_waitlist.user_id
order by pro_waitlist.joined_at;

comment on view admin.pro_waitlist is
  'Who asked for one email when Pro is available. It is the only thing these addresses are for.';
