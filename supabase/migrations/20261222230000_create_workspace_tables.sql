-- Workspace data: folders, documents and encrypted AI provider credentials.
-- See docs/ARCHITECTURE.md section 6. The browser reads and writes these tables directly, so
-- row-level security is the only thing between one user's rows and another's.

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target of the composite foreign keys below.
  unique (id, owner_id),
  -- Foreign key checks bypass row-level security. Including owner_id is what stops a row from
  -- pointing at another user's folder.
  foreign key (parent_id, owner_id) references public.folders (id, owner_id) on delete cascade
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid,
  kind text not null check (kind in ('draft', 'pdf')),
  title text not null,
  -- DocumentContent in frontend/src/services/persistence/types.ts: { scene, camera, thread }.
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  asset_id text,
  page_count integer check (page_count > 0),
  -- Files used inside the scene (pasted images, PDF pages). Kept as a column so that deleting a
  -- document can find its files, and check who else uses them, without downloading every scene.
  scene_asset_ids jsonb not null
    generated always as (jsonb_path_query_array(content, '$.scene.elements.*.assetId')) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (folder_id, owner_id) references public.folders (id, owner_id) on delete cascade
);

create table public.provider_credentials (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (provider in ('openrouter', 'anthropic')),
  -- Fernet token. Only the InnKI API holds the key that can decrypt it.
  ciphertext text not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider)
);

create index folders_owner_id_idx on public.folders (owner_id);
create index folders_parent_id_idx on public.folders (parent_id, owner_id);
create index documents_owner_id_idx on public.documents (owner_id);
create index documents_folder_id_idx on public.documents (folder_id, owner_id);

-- Triggers ---------------------------------------------------------------------------------------

create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger folders_set_updated_at before update on public.folders
  for each row execute function public.set_updated_at();
create trigger documents_set_updated_at before update on public.documents
  for each row execute function public.set_updated_at();
create trigger provider_credentials_set_updated_at before update on public.provider_credentials
  for each row execute function public.set_updated_at();

-- A folder moved into its own subtree would vanish from the explorer with everything inside it.
create function public.reject_folder_cycle() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id = new.id or exists (
    with recursive ancestors (id, parent_id) as (
      select id, parent_id from public.folders where id = new.parent_id
      union
      select parent.id, parent.parent_id
      from public.folders parent
      join ancestors on parent.id = ancestors.parent_id
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception 'A folder cannot be moved into itself' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger folders_reject_cycle before insert or update of parent_id on public.folders
  for each row when (new.parent_id is not null)
  execute function public.reject_folder_cycle();

-- Trigger functions are not meant to be called through the API.
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.reject_folder_cycle() from public, anon, authenticated;

-- Access -----------------------------------------------------------------------------------------

alter table public.folders enable row level security;
alter table public.documents enable row level security;
alter table public.provider_credentials enable row level security;

-- Signed-out visitors have no access at all; guests keep their data in the browser.
revoke all on public.folders, public.documents, public.provider_credentials
  from anon, authenticated;
grant select, insert, update, delete
  on public.folders, public.documents, public.provider_credentials to authenticated;

-- `(select auth.uid())` is evaluated once per statement instead of once per row.
create policy "Owners manage their folders" on public.folders
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners manage their documents" on public.documents
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Owners manage their credentials" on public.provider_credentials
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
