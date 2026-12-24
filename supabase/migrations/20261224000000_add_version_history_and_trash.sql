-- Version history and Recently deleted for signed-in accounts. See docs/ARCHITECTURE.md section 6.
-- Deleted documents move to tables of their own, so that version 1.0, which knows nothing of them,
-- never shows one. Everything here is kept for 30 days, see private.tidy_records() below.

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- No foreign key: the versions stay while their document is in Recently deleted.
  document_id uuid not null,
  reason text not null check (reason in ('open', 'auto', 'before-restore')),
  -- SceneData in frontend/src/features/canvas/model/types.ts. Conversations have no versions.
  scene jsonb not null check (jsonb_typeof(scene) = 'object'),
  scene_hash text not null check (char_length(scene_hash) between 1 and 64),
  -- The files it uses, as in public.documents.
  scene_asset_ids jsonb not null
    generated always as (jsonb_path_query_array(scene, '$.elements.*.assetId')) stored,
  saved_at timestamptz not null default now(),
  unique (owner_id, document_id, scene_hash),
  constraint document_versions_scene_size check (pg_column_size(scene) <= 16 * 1024 * 1024)
);

create table public.deleted_folders (
  id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  -- The folder that the user deleted: this one, or one that it was in.
  root_folder_id uuid not null,
  name text not null check (char_length(name) <= 500),
  deleted_at timestamptz not null default now(),
  primary key (owner_id, id)
);

create table public.deleted_documents (
  id uuid not null,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid,
  -- The folder that the user deleted. Null if it was the document itself.
  root_folder_id uuid,
  kind text not null check (kind in ('draft', 'pdf')),
  title text not null check (char_length(title) <= 500),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  asset_id text check (char_length(asset_id) <= 200),
  page_count integer check (page_count > 0),
  scene_asset_ids jsonb not null
    generated always as (jsonb_path_query_array(content, '$.scene.elements.*.assetId')) stored,
  deleted_at timestamptz not null default now(),
  primary key (owner_id, id),
  constraint deleted_documents_content_size check (pg_column_size(content) <= 16 * 1024 * 1024)
);

-- Limits -----------------------------------------------------------------------------------------
-- They keep one account from filling the database, which has 500 MB for everyone together. Sizes are
-- the compressed ones on disk. Users can add only rows of their own, so all rows of a statement have
-- the same owner. Locking the subscription makes parallel requests take turns.

-- The app decides which versions are worth keeping. If they are still too many, the oldest make room.
create function private.thin_document_versions() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := (select owner_id from added limit 1);
begin
  perform from public.subscriptions where user_id = account_id for update;
  delete from public.document_versions
  where id in (
    select id
    from (
      select
        id,
        row_number() over newest_first as place,
        sum(pg_column_size(scene)) over newest_first as bytes
      from public.document_versions
      where owner_id = account_id
      window newest_first as (order by saved_at desc, id desc)
    ) as ranked
    where place > 500 or bytes > 25 * 1024 * 1024
  );
  return null;
end;
$$;

-- In Recently deleted, nothing makes room, because the app promises 30 days. What does not fit is
-- refused, and the app asks before it deletes that for good.
create function private.check_trash_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := (select owner_id from added limit 1);
  folders integer;
  documents integer;
  bytes bigint;
begin
  perform from public.subscriptions where user_id = account_id for update;
  select count(*) into folders from public.deleted_folders where owner_id = account_id;
  select count(*), sum(pg_column_size(content)) into documents, bytes
  from public.deleted_documents
  where owner_id = account_id;
  if folders > 2000 or documents > 2000 or bytes > 50 * 1024 * 1024 then
    raise exception 'trash_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function private.thin_document_versions(), private.check_trash_limit()
from public;

create trigger document_versions_thin after insert on public.document_versions
  referencing new table as added
  for each statement execute function private.thin_document_versions();
create trigger deleted_folders_check_limit after insert on public.deleted_folders
  referencing new table as added
  for each statement execute function private.check_trash_limit();
create trigger deleted_documents_check_limit after insert on public.deleted_documents
  referencing new table as added
  for each statement execute function private.check_trash_limit();

-- Access -----------------------------------------------------------------------------------------
-- The times come from the database and no row can be changed, so nobody can keep one for longer.

alter table public.document_versions enable row level security;
alter table public.deleted_folders enable row level security;
alter table public.deleted_documents enable row level security;

grant select, delete
  on public.document_versions, public.deleted_folders, public.deleted_documents to authenticated;
grant insert (owner_id, document_id, reason, scene, scene_hash)
  on public.document_versions to authenticated;
grant insert (id, parent_id, root_folder_id, name)
  on public.deleted_folders to authenticated;
grant insert (id, folder_id, root_folder_id, kind, title, content, asset_id, page_count)
  on public.deleted_documents to authenticated;

create policy "Owners manage their document versions" on public.document_versions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners manage their deleted folders" on public.deleted_folders
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners manage their deleted documents" on public.deleted_documents
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Recently deleted -------------------------------------------------------------------------------
-- `item` is the id of a document, or of a folder with everything in it. These functions run with the
-- rights of the caller. Each of them does all of its work or nothing.

create function public.move_to_trash(item uuid) returns void
language plpgsql
set search_path = ''
as $$
declare
  -- The folder and all folders below it. Empty for a document.
  subtree uuid[] := array(
    with recursive below as (
      select id from public.folders where id = item
      union
      select child.id from public.folders as child join below on child.parent_id = below.id
    )
    select id from below
  );
begin
  -- From here on, nothing can be put into these folders.
  perform from public.folders where id = any (subtree) for update;

  -- An import can bring back what was deleted before. Its older state makes way for this one.
  delete from public.deleted_folders where id = any (subtree);
  delete from public.deleted_documents
  where id in (select id from public.documents where id = item or folder_id = any (subtree));

  with gone as (
    delete from public.documents where id = item or folder_id = any (subtree) returning *
  )
  insert into public.deleted_documents
    (id, folder_id, root_folder_id, kind, title, content, asset_id, page_count)
  select id, folder_id, nullif(item, id), kind, title, content, asset_id, page_count
  from gone;
  if not found and cardinality(subtree) = 0 then
    raise exception 'item_not_found';
  end if;

  with gone as (
    delete from public.folders where id = any (subtree) returning *
  )
  insert into public.deleted_folders (id, parent_id, root_folder_id, name)
  select id, parent_id, item, name
  from gone;
end;
$$;

-- Puts everything back into its folder, or on the top level if that is gone. Returns the ids of the
-- documents. If one is taken again, for example after an import, its document gets a new one.
create function public.restore_from_trash(item uuid) returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  restored uuid[];
begin
  if not exists (select from public.deleted_documents where id = item)
    and not exists (select from public.deleted_folders where root_folder_id = item)
  then
    raise exception 'item_not_found';
  end if;

  with gone as (
    delete from public.deleted_folders where root_folder_id = item returning *
  ), parents as (
    select id from gone union select id from public.folders
  )
  insert into public.folders (id, parent_id, name)
  select id, (select id from parents where id = gone.parent_id), name
  from gone
  on conflict (id) do nothing;

  with gone as (
    delete from public.deleted_documents where item in (id, root_folder_id) returning *
  ), back as (
    insert into public.documents (id, folder_id, kind, title, content, asset_id, page_count)
    select
      case
        when exists (select from public.documents where id = gone.id) then gen_random_uuid()
        else id
      end,
      (select id from public.folders where id = gone.folder_id),
      kind, title, content, asset_id, page_count
    from gone
    returning id
  )
  select array_agg(id) into restored from back;
  return coalesce(restored, '{}');
end;
$$;

-- Deletes for good, along with the versions. Null stands for everything in Recently deleted. Returns
-- the files that were in use, so that the app can delete those that nothing else needs.
create function public.delete_from_trash(item uuid) returns text[]
language plpgsql
set search_path = ''
as $$
declare
  files text[];
begin
  with gone as (
    delete from public.deleted_documents
    where owner_id = (select auth.uid()) and (item is null or item in (id, root_folder_id))
    returning id, asset_id, scene_asset_ids
  ), gone_versions as (
    delete from public.document_versions
    where document_id in (select id from gone)
      and not exists (select from public.documents where id = document_id)
    returning scene_asset_ids
  )
  select array_agg(distinct file) into files
  from (
    select asset_id from gone where asset_id is not null
    union all
    select jsonb_array_elements_text(scene_asset_ids) from gone
    union all
    select jsonb_array_elements_text(scene_asset_ids) from gone_versions
  ) as used (file);

  delete from public.deleted_folders
  where owner_id = (select auth.uid()) and (item is null or root_folder_id = item);
  return coalesce(files, '{}');
end;
$$;

revoke execute on function
  public.move_to_trash(uuid), public.restore_from_trash(uuid), public.delete_from_trash(uuid)
from public, anon, service_role;
grant execute on function
  public.move_to_trash(uuid), public.restore_from_trash(uuid), public.delete_from_trash(uuid)
to authenticated;

-- Files ------------------------------------------------------------------------------------------
-- A file stays for as long as anything uses it, whatever a client asks for: version 1.0 only looks at
-- documents. Deleting an account still removes all files, because no policy binds the server key.

create function private.is_asset_used(asset text) returns boolean
language sql stable
set search_path = ''
as $$
  select
    exists (
      select from public.documents
      where owner_id = (select auth.uid()) and (asset_id = asset or scene_asset_ids ? asset)
    )
    or exists (
      select from public.document_versions
      where owner_id = (select auth.uid()) and scene_asset_ids ? asset
    )
    or exists (
      select from public.deleted_documents
      where owner_id = (select auth.uid()) and (asset_id = asset or scene_asset_ids ? asset)
    );
$$;

revoke execute on function private.is_asset_used(text) from public;
grant execute on function private.is_asset_used(text) to authenticated;

alter policy "Owners delete their assets" on storage.objects
  using (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    -- The id of a file is what follows the user id and a slash.
    and not private.is_asset_used(substring(name from 38))
  );

-- Every night ------------------------------------------------------------------------------------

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

  -- What the app promises: 30 days, and no versions of a document that is gone for good.
  delete from public.deleted_documents where deleted_at < now() - interval '30 days';
  delete from public.deleted_folders where deleted_at < now() - interval '30 days';
  delete from public.document_versions
  where saved_at < now() - interval '30 days'
    or document_id not in (
      select id from public.documents
      union all
      select id from public.deleted_documents
    );

  -- Accounts whose rows could not be created at sign-up.
  select private.ensure_account(users.id)
  from auth.users
  where not exists (select 1 from public.subscriptions where user_id = users.id)
    or not exists (select 1 from public.profiles where profiles.id = users.id);
$$;
