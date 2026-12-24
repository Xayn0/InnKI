-- Version history and Recently deleted for signed-in accounts.
-- See docs/ARCHITECTURE.md section 6. Existing tables (`documents`, `folders`) stay unchanged so
-- version 1.0 clients continue working side by side and never show deleted documents.
--
-- Limits per account (enforced in the database, thinned oldest-first before failing):
--   - document_versions: at most 60 per document, 500 per account, 25 MB compressed on disk.
--   - deleted_documents: at most 200 per account, 25 MB compressed on disk.
--   - deleted_folders: at most 200 per account.
--   - Single scene/content row: at most 16 MB, matching public.documents.
--   - Retention: 30 days, enforced nightly by private.tidy_records().

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Not a cascading FK to public.documents so a document's version history survives a soft delete
  -- into deleted_documents and comes back when the document is restored.
  document_id uuid not null,
  reason text not null check (reason in ('open', 'auto', 'before-restore')),
  -- SceneData (canvas only; conversations belong to the live document).
  scene jsonb not null check (jsonb_typeof(scene) = 'object'),
  scene_hash text not null check (char_length(scene_hash) between 1 and 64),
  -- Files used inside this snapshot, so unused-file checks never have to download every scene.
  scene_asset_ids jsonb not null
    generated always as (jsonb_path_query_array(scene, '$.elements.*.assetId')) stored,
  saved_at timestamptz not null default now(),
  unique (owner_id, document_id, scene_hash),
  constraint document_versions_scene_size check (pg_column_size(scene) <= 16 * 1024 * 1024)
);

comment on table public.document_versions is
  'Earlier canvas states of documents. Kept for 30 days, max 60 per document and 500 / 25 MB per account.';

create table public.deleted_folders (
  id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  -- Top-most folder of the deleted subtree. Equals `id` for the root folder itself.
  root_folder_id uuid not null,
  name text not null check (char_length(name) <= 500),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz not null default now(),
  primary key (owner_id, id)
);

comment on table public.deleted_folders is
  'Folders in Recently deleted. Kept for 30 days, max 200 per account.';

create table public.deleted_documents (
  id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid,
  -- Set when deleted as part of a folder; null when deleted on its own.
  root_folder_id uuid,
  kind text not null check (kind in ('draft', 'pdf')),
  title text not null check (char_length(title) <= 500),
  -- Full DocumentContent ({ scene, camera, thread }), so restored documents come back completely.
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  asset_id text check (char_length(asset_id) <= 200),
  page_count integer check (page_count > 0),
  scene_asset_ids jsonb not null
    generated always as (jsonb_path_query_array(content, '$.scene.elements.*.assetId')) stored,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz not null default now(),
  primary key (owner_id, id),
  constraint deleted_documents_content_size check (pg_column_size(content) <= 16 * 1024 * 1024)
);

comment on table public.deleted_documents is
  'Documents in Recently deleted. Kept for 30 days, max 200 / 25 MB per account.';

create index document_versions_doc_saved_idx
  on public.document_versions (owner_id, document_id, saved_at desc);
create index document_versions_owner_saved_idx
  on public.document_versions (owner_id, saved_at desc);
create index document_versions_saved_at_idx
  on public.document_versions (saved_at);
create index document_versions_scene_assets_idx
  on public.document_versions using gin (scene_asset_ids);

create index deleted_folders_owner_deleted_idx
  on public.deleted_folders (owner_id, deleted_at desc);
create index deleted_folders_deleted_at_idx
  on public.deleted_folders (deleted_at);

create index deleted_documents_owner_deleted_idx
  on public.deleted_documents (owner_id, deleted_at desc);
create index deleted_documents_deleted_at_idx
  on public.deleted_documents (deleted_at);
create index deleted_documents_scene_assets_idx
  on public.deleted_documents using gin (scene_asset_ids);

-- Limits (thin oldest-first before failing) ------------------------------------------------------

create function private.enforce_document_versions_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  versions integer;
  bytes bigint;
begin
  -- Serialize writes per account so parallel inserts cannot slip past the cap.
  perform from public.subscriptions where user_id = new.owner_id for update;

  delete from public.document_versions
  where owner_id = new.owner_id
    and saved_at < now() - interval '30 days'
    and id <> new.id;

  -- At most 60 versions per document.
  delete from public.document_versions
  where id in (
    select id from public.document_versions
    where owner_id = new.owner_id
      and document_id = new.document_id
      and id <> new.id
    order by saved_at desc, id desc
    offset 59
  );

  -- At most 500 versions per account.
  delete from public.document_versions
  where id in (
    select id from public.document_versions
    where owner_id = new.owner_id and id <> new.id
    order by saved_at desc, id desc
    offset 499
  );

  -- At most 25 MB compressed on disk per account, thinning the oldest first.
  delete from public.document_versions
  where id in (
    select id from (
      select
        id,
        sum(pg_column_size(scene)) over (
          order by (id = new.id) desc, saved_at desc, id desc
        ) as running_bytes
      from public.document_versions
      where owner_id = new.owner_id
    ) as ranked
    where running_bytes > 25 * 1024 * 1024 and id <> new.id
  );

  select count(*), coalesce(sum(pg_column_size(scene)), 0) into versions, bytes
  from public.document_versions
  where owner_id = new.owner_id;
  if versions > 500 or bytes > 25 * 1024 * 1024 then
    raise exception 'history_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create function private.enforce_deleted_documents_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  documents integer;
  bytes bigint;
begin
  perform from public.subscriptions where user_id = new.owner_id for update;

  delete from public.deleted_documents
  where owner_id = new.owner_id
    and deleted_at < now() - interval '30 days'
    and id <> new.id;

  delete from public.deleted_documents
  where owner_id = new.owner_id
    and id in (
      select id from public.deleted_documents
      where owner_id = new.owner_id and id <> new.id
      order by deleted_at desc, id desc
      offset 199
    );

  delete from public.deleted_documents
  where owner_id = new.owner_id
    and id in (
      select id from (
        select
          id,
          sum(pg_column_size(content)) over (
            order by (id = new.id) desc, deleted_at desc, id desc
          ) as running_bytes
        from public.deleted_documents
        where owner_id = new.owner_id
      ) as ranked
      where running_bytes > 25 * 1024 * 1024 and id <> new.id
    );

  select count(*), coalesce(sum(pg_column_size(content)), 0) into documents, bytes
  from public.deleted_documents
  where owner_id = new.owner_id;
  if documents > 200 or bytes > 25 * 1024 * 1024 then
    raise exception 'trash_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create function private.enforce_deleted_folders_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  folders integer;
begin
  perform from public.subscriptions where user_id = new.owner_id for update;

  delete from public.deleted_folders
  where owner_id = new.owner_id
    and deleted_at < now() - interval '30 days'
    and id <> new.id;

  delete from public.deleted_folders
  where owner_id = new.owner_id
    and id in (
      select id from public.deleted_folders
      where owner_id = new.owner_id and id <> new.id
      order by deleted_at desc, id desc
      offset 199
    );

  select count(*) into folders
  from public.deleted_folders
  where owner_id = new.owner_id;
  if folders > 200 then
    raise exception 'trash_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function
  private.enforce_document_versions_limit(),
  private.enforce_deleted_documents_limit(),
  private.enforce_deleted_folders_limit()
from public, anon, authenticated, service_role;

create trigger document_versions_enforce_limit after insert on public.document_versions
  for each row execute function private.enforce_document_versions_limit();
create trigger deleted_documents_enforce_limit after insert on public.deleted_documents
  for each row execute function private.enforce_deleted_documents_limit();
create trigger deleted_folders_enforce_limit after insert on public.deleted_folders
  for each row execute function private.enforce_deleted_folders_limit();

-- Access -----------------------------------------------------------------------------------------

alter table public.document_versions enable row level security;
alter table public.deleted_folders enable row level security;
alter table public.deleted_documents enable row level security;

revoke all on public.document_versions, public.deleted_folders, public.deleted_documents
  from anon, authenticated, service_role;

-- `owner_id`, `saved_at` and `deleted_at` come from the database, so users cannot forge ownership
-- or push expiration dates into the future. Rows are immutable once inserted (no update grant).
grant select, delete on public.document_versions to authenticated;
grant insert (id, document_id, reason, scene, scene_hash)
  on public.document_versions to authenticated;

grant select, delete on public.deleted_folders to authenticated;
grant insert (id, parent_id, root_folder_id, name, created_at, updated_at)
  on public.deleted_folders to authenticated;

grant select, delete on public.deleted_documents to authenticated;
grant insert (
  id, folder_id, root_folder_id, kind, title, content, asset_id, page_count, created_at, updated_at
) on public.deleted_documents to authenticated;

create policy "Owners read their document versions" on public.document_versions
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners create their document versions" on public.document_versions
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners delete their document versions" on public.document_versions
  for delete to authenticated using (owner_id = (select auth.uid()));

create policy "Owners read their deleted folders" on public.deleted_folders
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners create their deleted folders" on public.deleted_folders
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners delete their deleted folders" on public.deleted_folders
  for delete to authenticated using (owner_id = (select auth.uid()));

create policy "Owners read their deleted documents" on public.deleted_documents
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners create their deleted documents" on public.deleted_documents
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners delete their deleted documents" on public.deleted_documents
  for delete to authenticated using (owner_id = (select auth.uid()));

-- Protect files still used by versions or deleted documents, also from version 1.0 clients -------
-- Runs with the caller's own rights (RLS applies). Account deletion uses `service_role`, which
-- bypasses RLS and removes every file regardless.

create function private.asset_is_referenced(asset text) returns boolean
language sql stable
set search_path = ''
as $$
  select
    exists (
      select 1 from public.documents
      where owner_id = (select auth.uid())
        and (asset_id = asset or scene_asset_ids @> to_jsonb(asset))
    )
    or exists (
      select 1 from public.document_versions
      where owner_id = (select auth.uid())
        and scene_asset_ids @> to_jsonb(asset)
    )
    or exists (
      select 1 from public.deleted_documents
      where owner_id = (select auth.uid())
        and (asset_id = asset or scene_asset_ids @> to_jsonb(asset))
    );
$$;

revoke execute on function private.asset_is_referenced(text) from public, anon, service_role;
grant execute on function private.asset_is_referenced(text) to authenticated;

alter policy "Owners delete their assets" on storage.objects
  using (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.asset_is_referenced(
      substring(name from char_length((select auth.uid())::text) + 2)
    )
  );

-- Nightly housekeeping: expire versions and deleted items after 30 days --------------------------

create or replace function private.tidy_records() returns void
language sql
set search_path = ''
as $$
  delete from admin.activity_events where happened_at < now() - interval '1 year';
  delete from public.ai_runs where started_at < now() - interval '1 year';

  -- A run lasts five minutes at most. These never reported back, for example because the API was
  -- restarted.
  update public.ai_runs set status = 'interrupted'
  where status = 'running' and started_at < now() - interval '1 hour';

  -- The link in the email works for an hour. After that, signing up again is just as good.
  delete from auth.users
  where email_confirmed_at is null and last_sign_in_at is null
    and created_at < now() - interval '1 day';

  -- Earlier versions and deleted items expire after 30 days.
  delete from public.deleted_documents where deleted_at < now() - interval '30 days';
  delete from public.deleted_folders where deleted_at < now() - interval '30 days';
  delete from public.document_versions
  where saved_at < now() - interval '30 days'
    or (
      not exists (
        select 1 from public.documents
        where documents.owner_id = document_versions.owner_id
          and documents.id = document_versions.document_id
      )
      and not exists (
        select 1 from public.deleted_documents
        where deleted_documents.owner_id = document_versions.owner_id
          and deleted_documents.id = document_versions.document_id
      )
    );

  -- Accounts whose rows could not be created at sign-up.
  select private.ensure_account(users.id)
  from auth.users
  where not exists (select 1 from public.subscriptions where user_id = users.id)
    or not exists (select 1 from public.profiles where profiles.id = users.id);
$$;
