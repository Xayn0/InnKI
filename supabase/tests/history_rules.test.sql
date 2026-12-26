-- What version history and Recently deleted promise: nothing gets lost on the way there and back, what does
-- not fit is refused, and everything is gone after 30 days.
--
-- Run together with access_rules.test.sql by `supabase test db` (needs Docker).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(21);

-- Two accounts. Ada has a folder in a folder and a PDF in it, Bob has a draft.
insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-00000000000a', 'ada@example.com', now(), '{}', '{}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com', now(), '{}', '{}');

insert into folders (id, owner_id, parent_id, name) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', null, 'Math'),
  (
    '00000000-0000-0000-0000-0000000000f2',
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-0000000000f1',
    'Proofs'
  );

insert into documents (id, owner_id, folder_id, kind, title, asset_id, page_count, content) values
  (
    '00000000-0000-0000-0000-0000000000d1',
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-0000000000f2',
    'pdf', 'Induction', 'sheet', 2,
    '{"scene": {"elements": {"i": {"assetId": "picture"}}}, "thread": [{"text": "Why?"}]}'
  ),
  (
    '00000000-0000-0000-0000-0000000000d2',
    '00000000-0000-0000-0000-00000000000b',
    null, 'draft', 'Of Bob', null, null, '{"scene": {}}'
  );

insert into document_versions (owner_id, document_id, reason, scene, scene_hash) values (
  '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000d1',
  'open', '{"elements": {"i": {"assetId": "erased-picture"}}}', 'first'
);

insert into document_versions (owner_id, document_id, reason, scene, scene_hash) values (
  '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-0000000000d1',
  'before-ai', '{"elements": {}}', 'before-ai-test'
);

select is(
  (select count(*) from document_versions where reason = 'before-ai'),
  1::bigint,
  'before-ai is an allowed version reason'
);

-- Access -----------------------------------------------------------------------------------------

select is_empty(
  $$
    select relation, name
    from (values
      ('document_versions', 'saved_at'),
      ('deleted_folders', 'deleted_at'),
      ('deleted_documents', 'deleted_at')
    ) as times (relation, name)
    where has_column_privilege('authenticated', relation, name, 'insert')
  $$,
  'Users cannot say when something was saved or deleted'
);

select is_empty(
  $$
    select role, relation
    from unnest(array['document_versions', 'deleted_folders', 'deleted_documents']) as relation
    cross join (values ('authenticated', 'update'), ('service_role', 'select, insert, update'))
      as rights (role, privilege)
    where has_any_column_privilege(role, relation, privilege)
  $$,
  'Users cannot change what is stored, and the server key has no access'
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a"}';

select throws_ok(
  $$ select move_to_trash('00000000-0000-0000-0000-0000000000d2') $$,
  'item_not_found',
  'Nobody can delete the documents of others'
);

-- There and back ---------------------------------------------------------------------------------

select move_to_trash('00000000-0000-0000-0000-0000000000f1');

select is_empty(
  'select id from folders union all select id from documents',
  'A deleted folder takes everything in it along'
);

select results_eq(
  'select name, root_folder_id from deleted_folders order by name',
  $$
    values
      ('Math', '00000000-0000-0000-0000-0000000000f1'::uuid),
      ('Proofs', '00000000-0000-0000-0000-0000000000f1'::uuid)
  $$,
  'All of it belongs to the folder that was deleted'
);

select ok(private.is_asset_used('sheet'), 'A deleted document still needs its PDF');
select ok(private.is_asset_used('picture'), 'A deleted document still needs its pictures');
select ok(private.is_asset_used('erased-picture'), 'An earlier version still needs its pictures');
select ok(not private.is_asset_used('unknown'), 'Any other file can be deleted');

select is(
  restore_from_trash('00000000-0000-0000-0000-0000000000f1'),
  array['00000000-0000-0000-0000-0000000000d1'::uuid],
  'A folder can be restored'
);

select results_eq(
  $$
    select documents.title, page_count, content #>> '{thread,0,text}', folders.name, parent.name
    from documents
    join folders on folders.id = folder_id
    join folders as parent on parent.id = folders.parent_id
  $$,
  $$ values ('Induction', 2, 'Why?', 'Proofs', 'Math') $$,
  'Everything is back where it was'
);

select move_to_trash('00000000-0000-0000-0000-0000000000f2');
select restore_from_trash('00000000-0000-0000-0000-0000000000d1');

select results_eq(
  'select title, folder_id from documents',
  $$ values ('Induction', null::uuid) $$,
  'A document whose folder is gone comes back on the top level'
);

-- An import has brought the document back while an older state of it is still in Recently deleted.
insert into deleted_documents (id, kind, title, content)
values ('00000000-0000-0000-0000-0000000000d1', 'draft', 'Induction, older', '{}');
select restore_from_trash('00000000-0000-0000-0000-0000000000d1');

select results_eq(
  'select title from documents order by title',
  $$ values ('Induction'), ('Induction, older') $$,
  'Restoring never replaces a document'
);
delete from documents where title = 'Induction, older';

-- Deleting for good ------------------------------------------------------------------------------

select move_to_trash('00000000-0000-0000-0000-0000000000d1');

select is(
  (select array_agg(file order by file) from unnest(delete_from_trash(null)) as file),
  array['erased-picture', 'picture', 'sheet'],
  'Emptying Recently deleted names the files, those of earlier versions included'
);

select is_empty(
  $$
    select id from deleted_documents
    union all select id from deleted_folders
    union all select id from document_versions
  $$,
  'Afterwards nothing is left'
);

-- Limits -----------------------------------------------------------------------------------------

insert into document_versions (document_id, reason, scene, scene_hash)
select gen_random_uuid(), 'auto', '{}', 'hash' from generate_series(1, 505);

select is(
  (select count(*) from document_versions), 500::bigint,
  'The oldest of too many versions make room'
);

insert into documents (id, kind, title, content)
values ('00000000-0000-0000-0000-0000000000d3', 'draft', 'One too many', '{}');
insert into deleted_documents (id, kind, title, content)
select gen_random_uuid(), 'draft', 'Deleted', '{}' from generate_series(1, 2000);

select throws_ok(
  $$ select move_to_trash('00000000-0000-0000-0000-0000000000d3') $$,
  'trash_limit',
  'What does not fit into Recently deleted is refused'
);

select results_eq(
  'select (select count(*) from documents), (select count(*) from deleted_documents)',
  'values (1::bigint, 2000::bigint)',
  'Then nothing has changed'
);

-- Every night ------------------------------------------------------------------------------------
-- What is left is a document with a version, both of today, and the same of a month ago.

reset role;
delete from deleted_documents;
delete from document_versions;
insert into deleted_folders (id, owner_id, root_folder_id, name, deleted_at)
select id, '00000000-0000-0000-0000-00000000000a', id, name, now() - age
from (values
  ('00000000-0000-0000-0000-0000000000f3'::uuid, 'new', interval '29 days'),
  ('00000000-0000-0000-0000-0000000000f4'::uuid, 'old', interval '31 days')
) as folders (id, name, age);
insert into deleted_documents (id, owner_id, kind, title, content, deleted_at)
select id, '00000000-0000-0000-0000-00000000000a', 'draft', title, '{}', now() - age
from (values
  ('00000000-0000-0000-0000-0000000000d4'::uuid, 'new', interval '29 days'),
  ('00000000-0000-0000-0000-0000000000d5'::uuid, 'old', interval '31 days')
) as documents (id, title, age);
insert into document_versions (owner_id, document_id, reason, scene, scene_hash, saved_at)
select '00000000-0000-0000-0000-00000000000a', document_id, 'auto', '{}', hash, now() - age
from (values
  ('00000000-0000-0000-0000-0000000000d3'::uuid, 'new, of a document', interval '29 days'),
  ('00000000-0000-0000-0000-0000000000d3'::uuid, 'old, of a document', interval '31 days'),
  ('00000000-0000-0000-0000-0000000000d4'::uuid, 'new, of a deleted document', interval '1 day'),
  ('00000000-0000-0000-0000-0000000000d5'::uuid, 'of an expired document', interval '1 day')
) as versions (document_id, hash, age);

select private.tidy_records();

select results_eq(
  $$
    select name from deleted_folders
    union all select title from deleted_documents
    union all (select scene_hash from document_versions order by scene_hash)
  $$,
  $$ values ('new'), ('new'), ('new, of a deleted document'), ('new, of a document') $$,
  'After 30 days everything expires, and the versions of a document go with it'
);

delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';

select is_empty(
  $$
    select id from deleted_documents
    union all select id from deleted_folders
    union all select id from document_versions
  $$,
  'Nothing is left of a deleted account'
);

select finish();
rollback;
