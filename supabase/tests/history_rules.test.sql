-- Rules specific to version history and Recently deleted: tamper-proof timestamps, thinning caps,
-- 30-day expiration in private.tidy_records(), and asset reference protection.
--
-- Run together with access_rules.test.sql by `supabase test db` (needs Docker).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(11);

-- Server-owned timestamps and immutability -------------------------------------------------------

select is_empty(
  $$
    select table_name, column_name
    from (values
      ('document_versions', 'owner_id'),
      ('document_versions', 'saved_at'),
      ('deleted_folders', 'owner_id'),
      ('deleted_folders', 'deleted_at'),
      ('deleted_documents', 'owner_id'),
      ('deleted_documents', 'deleted_at')
    ) as protected (table_name, column_name)
    where has_column_privilege('authenticated', 'public.' || table_name, column_name, 'insert')
       or has_column_privilege('authenticated', 'public.' || table_name, column_name, 'update')
  $$,
  'Signed-in users cannot set owner_id, saved_at or deleted_at on history and trash tables'
);

select is_empty(
  $$
    select table_name
    from (values ('document_versions'), ('deleted_folders'), ('deleted_documents')) as tables (table_name)
    where has_table_privilege('authenticated', 'public.' || table_name, 'update')
       or has_any_column_privilege('authenticated', 'public.' || table_name, 'update')
  $$,
  'History and trash rows cannot be updated after creation'
);

select is_empty(
  $$
    select table_name
    from (values ('document_versions'), ('deleted_folders'), ('deleted_documents')) as tables (table_name)
    where has_table_privilege('service_role', 'public.' || table_name, 'select, insert, update, delete')
  $$,
  'The server key has no access to version history or deleted items'
);

-- Behavior with a synthetic user -----------------------------------------------------------------

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values (
  '00000000-0000-0000-0000-000000000001',
  'history-test@example.com',
  now(),
  '{"provider":"email"}'::jsonb,
  '{}'::jsonb
);

-- Live document whose versions must survive tidy_records().
insert into public.documents (id, owner_id, kind, title, content)
values (
  '00000000-0000-0000-0000-000000000100',
  '00000000-0000-0000-0000-000000000001',
  'draft',
  'Live',
  '{"scene":{"version":1,"paper":"dots","elements":{},"order":[]},"camera":null,"thread":[]}'::jsonb
);

-- Per-document cap: 65 versions, one after the other as in the app, thin down to 60 without failing.
do $$
begin
  for i in 1..65 loop
    insert into public.document_versions (owner_id, document_id, reason, scene, scene_hash, saved_at)
    values (
      '00000000-0000-0000-0000-000000000001',
      '00000000-0000-0000-0000-000000000100',
      'auto',
      '{"version":1,"paper":"dots","elements":{},"order":[]}'::jsonb,
      'hash-' || i,
      now() - ((65 - i) * interval '1 minute')
    );
  end loop;
end;
$$;

select is(
  (select count(*)::integer from public.document_versions
   where owner_id = '00000000-0000-0000-0000-000000000001'
     and document_id = '00000000-0000-0000-0000-000000000100'),
  60,
  'Per-document version history thins to at most 60 rows'
);

-- Asset protection checks documents, versions and deleted documents.
insert into public.document_versions (owner_id, document_id, reason, scene, scene_hash)
values (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000100',
  'open',
  '{"version":1,"paper":"dots","elements":{"img1":{"id":"img1","type":"image","assetId":"asset-in-version"}},"order":["img1"]}'::jsonb,
  'hash-asset'
);

insert into public.deleted_documents (
  id, owner_id, kind, title, content, asset_id, page_count, created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000102',
  '00000000-0000-0000-0000-000000000001',
  'pdf',
  'Trashed PDF',
  '{"scene":{"version":1,"paper":"dots","elements":{"p1":{"id":"p1","type":"pdf-page","assetId":"asset-in-trash","pageNumber":1}},"order":["p1"]},"camera":null,"thread":[]}'::jsonb,
  'asset-in-trash',
  1,
  now(),
  now()
);

insert into public.deleted_folders (
  id, owner_id, root_folder_id, name, created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000105',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000105',
  'Recent folder',
  now(),
  now()
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
set local role authenticated;

select is(
  private.asset_is_referenced('asset-in-version'),
  true,
  'An asset used only by a stored version counts as referenced'
);

select is(
  private.asset_is_referenced('asset-in-trash'),
  true,
  'An asset used only by a deleted document counts as referenced'
);

select is(
  private.asset_is_referenced('asset-unused'),
  false,
  'An unused asset does not count as referenced'
);

reset role;

-- Nightly housekeeping deletes expired rows (> 30 days) and orphaned versions, while keeping recent ones.
insert into public.deleted_documents (
  id, owner_id, kind, title, content, created_at, updated_at, deleted_at
) values (
  '00000000-0000-0000-0000-000000000103',
  '00000000-0000-0000-0000-000000000001',
  'draft',
  'Expired',
  '{"scene":{"version":1,"paper":"dots","elements":{},"order":[]},"camera":null,"thread":[]}'::jsonb,
  now() - interval '40 days',
  now() - interval '40 days',
  now() - interval '31 days'
);

insert into public.deleted_folders (
  id, owner_id, root_folder_id, name, created_at, updated_at, deleted_at
) values (
  '00000000-0000-0000-0000-000000000104',
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000104',
  'Old folder',
  now() - interval '40 days',
  now() - interval '40 days',
  now() - interval '31 days'
);

insert into public.document_versions (owner_id, document_id, reason, scene, scene_hash, saved_at)
values (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000103',
  'open',
  '{"version":1,"paper":"dots","elements":{},"order":[]}'::jsonb,
  'hash-orphan',
  now()
);

select private.tidy_records();

select is_empty(
  $$
    select id from public.deleted_documents where id = '00000000-0000-0000-0000-000000000103'
    union all
    select id from public.deleted_folders where id = '00000000-0000-0000-0000-000000000104'
    union all
    select id from public.document_versions where document_id = '00000000-0000-0000-0000-000000000103'
  $$,
  'Nightly tidy_records removes expired trash and versions of expired documents'
);

select isnt_empty(
  $$
    select id from public.document_versions
    where owner_id = '00000000-0000-0000-0000-000000000001'
      and document_id = '00000000-0000-0000-0000-000000000100'
  $$,
  'Nightly tidy_records keeps recent versions of live documents'
);

select isnt_empty(
  $$
    select id from public.deleted_documents where id = '00000000-0000-0000-0000-000000000102'
  $$,
  'Nightly tidy_records keeps deleted documents within the 30-day window'
);

-- Deleting the account removes all history and trash rows via cascade.
delete from auth.users where id = '00000000-0000-0000-0000-000000000001';

select is_empty(
  $$
    select id from public.document_versions where owner_id = '00000000-0000-0000-0000-000000000001'
    union all
    select id from public.deleted_documents where owner_id = '00000000-0000-0000-0000-000000000001'
    union all
    select id from public.deleted_folders where owner_id = '00000000-0000-0000-0000-000000000001'
  $$,
  'Deleting an account removes all its version history and deleted items'
);

select finish();
rollback;
