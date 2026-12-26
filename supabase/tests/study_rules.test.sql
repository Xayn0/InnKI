-- What study sessions promise: users see and change only their own, the server key has no access,
-- hours outlive a deleted notebook, the row limit holds, and account deletion removes everything.
--
-- Run together with access_rules.test.sql by `supabase test db` (needs Docker).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(17);

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-00000000000a', 'ada@example.com', now(), '{}', '{}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com', now(), '{}', '{}');

insert into folders (id, owner_id, parent_id, name) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', null, 'Math');

insert into study_sessions (id, owner_id, notebook_id, title, plan, starts_at, planned_minutes)
values
  (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-0000000000f1',
    'Ada session', 'pomodoro', now(), 60
  ),
  (
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-00000000000b',
    null,
    'Bob session', 'deep-work', now(), 90
  );

-- Grants -----------------------------------------------------------------------------------------

select is_empty(
  $$
    select name
    from unnest(array['created_at']) as name
    where has_column_privilege('authenticated', 'public.study_sessions', name, 'insert')
  $$,
  'Users cannot say when a study session was created'
);

select is_empty(
  $$
    select name
    from unnest(array['id', 'owner_id', 'created_at']) as name
    where has_column_privilege('authenticated', 'public.study_sessions', name, 'update')
  $$,
  'Users cannot change id, owner_id, or created_at on a study session'
);

select is_empty(
  $$
    select privilege
    from unnest(array['select', 'insert', 'update', 'delete']) as privilege
    where case privilege
      when 'delete' then has_table_privilege('service_role', 'public.study_sessions', privilege)
      else has_any_column_privilege('service_role', 'public.study_sessions', privilege)
    end
  $$,
  'The server key has no access to study sessions'
);

-- Row-level security -----------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000a"}';

select results_eq(
  'select title from study_sessions order by title',
  $$ values ('Ada session') $$,
  'Users see only their own study sessions'
);

select throws_ok(
  $$
    insert into study_sessions (owner_id, title, plan, starts_at)
    values ('00000000-0000-0000-0000-00000000000b', 'Forged', 'pomodoro', now())
  $$,
  '42501',
  null,
  'Users cannot insert study sessions for others'
);

update study_sessions set title = 'Hacked'
where id = '00000000-0000-0000-0000-000000000002';

delete from study_sessions
where id = '00000000-0000-0000-0000-000000000002';

reset role;

select results_eq(
  $$ select title from study_sessions where owner_id = '00000000-0000-0000-0000-00000000000b' $$,
  $$ values ('Bob session') $$,
  'Users cannot change or delete the study sessions of others'
);

-- Deleting a notebook keeps study hours ----------------------------------------------------------

delete from folders where id = '00000000-0000-0000-0000-0000000000f1';

select results_eq(
  $$
    select title, notebook_id
    from study_sessions
    where owner_id = '00000000-0000-0000-0000-00000000000a'
  $$,
  $$ values ('Ada session', '00000000-0000-0000-0000-0000000000f1'::uuid) $$,
  'Deleting a notebook leaves its study sessions intact'
);

-- Row limit --------------------------------------------------------------------------------------

insert into study_sessions (owner_id, title, plan, starts_at)
select '00000000-0000-0000-0000-00000000000a', 'Session ' || i, 'freestyle', now()
from generate_series(1, 4999) as i;

select throws_ok(
  $$
    insert into study_sessions (owner_id, title, plan, starts_at)
    values ('00000000-0000-0000-0000-00000000000a', 'One too many', 'freestyle', now())
  $$,
  'study_limit',
  'More than 5000 study sessions for one account are refused'
);

select is(
  (select count(*) from study_sessions where owner_id = '00000000-0000-0000-0000-00000000000a'),
  5000::bigint,
  'The refused insert leaves 5000 study sessions'
);

-- Account deletion -------------------------------------------------------------------------------

delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';

select is_empty(
  $$ select id from study_sessions where owner_id = '00000000-0000-0000-0000-00000000000a' $$,
  'Deleting an account removes its study sessions'
);

select is(
  (select count(*) from study_sessions where owner_id = '00000000-0000-0000-0000-00000000000b'),
  1::bigint,
  'Deleting one account leaves the study sessions of others alone'
);

-- Study breaks -----------------------------------------------------------------------------------

insert into study_breaks (id, owner_id, kind, starts_at, target_seconds, duration_seconds)
values
  (
    '00000000-0000-0000-0000-0000000000b2',
    '00000000-0000-0000-0000-00000000000b',
    'standalone', now(), 300, 120
  );

select is_empty(
  $$
    select name
    from unnest(array['created_at']) as name
    where has_column_privilege('authenticated', 'public.study_breaks', name, 'insert')
  $$,
  'Users cannot say when a study break was created'
);

select is_empty(
  $$
    select name
    from unnest(array['id', 'owner_id', 'created_at']) as name
    where has_column_privilege('authenticated', 'public.study_breaks', name, 'update')
  $$,
  'Users cannot change id, owner_id, or created_at on a study break'
);

select is_empty(
  $$
    select privilege
    from unnest(array['select', 'insert', 'update', 'delete']) as privilege
    where case privilege
      when 'delete' then has_table_privilege('service_role', 'public.study_breaks', privilege)
      else has_any_column_privilege('service_role', 'public.study_breaks', privilege)
    end
  $$,
  'The server key has no access to study breaks'
);

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values ('00000000-0000-0000-0000-00000000000c', 'carl@example.com', now(), '{}', '{}');

insert into study_breaks (id, owner_id, kind, starts_at, target_seconds, duration_seconds)
values (
  '00000000-0000-0000-0000-0000000000c1',
  '00000000-0000-0000-0000-00000000000c',
  'planned', now(), 300, 300
);

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-0000-0000-00000000000c"}';

select results_eq(
  'select id from study_breaks order by id',
  $$ values ('00000000-0000-0000-0000-0000000000c1'::uuid) $$,
  'Users see only their own study breaks'
);

select throws_ok(
  $$
    insert into study_breaks (owner_id, kind, starts_at)
    values ('00000000-0000-0000-0000-00000000000b', 'standalone', now())
  $$,
  '42501',
  null,
  'Users cannot insert study breaks for others'
);

reset role;

delete from auth.users where id = '00000000-0000-0000-0000-00000000000c';

select is_empty(
  $$ select id from study_breaks where owner_id = '00000000-0000-0000-0000-00000000000c' $$,
  'Deleting an account removes its study breaks'
);

select finish();
rollback;
