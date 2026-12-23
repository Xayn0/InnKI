-- Rules that every table, view and function has to follow, those of later migrations included. Each
-- test asks the catalog of the database for exceptions and prints them. What the rules achieve is
-- tested from the outside by backend/scripts/check_access.py.
--
-- Run by .github/workflows/access-rules.yml, or with `supabase test db` (needs Docker).

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

-- Our tables and views, and the table behind the files. Extensions bring some of their own.
create temporary view our_relations as
select pg_class.oid, relnamespace::regnamespace::text as schema, relkind, relrowsecurity, reloptions
from pg_class
where (relnamespace::regnamespace::text in ('public', 'admin') or oid = 'storage.objects'::regclass)
  and relkind in ('r', 'p', 'v', 'm', 'f')
  and not exists (select from pg_depend where objid = pg_class.oid and deptype = 'e');

create temporary view our_policies as
select
  policies.*,
  pg_get_expr(polqual, polrelid) as readable,
  pg_get_expr(polwithcheck, polrelid) as writable
from pg_policy as policies
where polrelid in (select oid from our_relations);

create temporary view our_functions as
select oid, pronamespace::regnamespace::text as schema, prosecdef, proconfig
from pg_proc
where pronamespace::regnamespace::text in ('public', 'private', 'admin')
  and not exists (select from pg_depend where objid = pg_proc.oid and deptype = 'e');

-- Without this, most tests below would also pass on an empty database.
select isnt_empty('select polname from our_policies', 'The migrations were applied');

-- Tables -----------------------------------------------------------------------------------------

select is_empty(
  $$ select oid::regclass from our_relations where relkind in ('r', 'p') and not relrowsecurity $$,
  'Every table has row-level security'
);

-- This is how a policy that was removed by mistake shows: users still have the right, but no policy
-- lets them use it.
select is_empty(
  $$
    select our_relations.oid::regclass, command
    from our_relations
    cross join (values ('select', 'r'), ('insert', 'a'), ('update', 'w'), ('delete', 'd'))
      as commands (command, code)
    where relkind in ('r', 'p')
      and case command
        when 'delete' then has_table_privilege('authenticated', our_relations.oid, command)
        else has_any_column_privilege('authenticated', our_relations.oid, command)
      end
      and not exists (
        select from our_policies
        where polrelid = our_relations.oid
          and polpermissive
          and polcmd in (code::"char", '*')
          and 'authenticated'::regrole = any (polroles)
      )
  $$,
  'There is a policy for everything that signed-in users have a right to'
);

select is_empty(
  $$
    select polrelid::regclass, polname
    from our_policies
    where polroles <> array['authenticated'::regrole::oid]
  $$,
  'Policies are for signed-in users only'
);

-- Only the plans are the same for everyone. Think twice before you add a table here.
select is_empty(
  $$
    select polrelid::regclass, polname
    from our_policies
    where polrelid <> 'public.plans'::regclass
      and (
        coalesce(readable, writable) not like '%auth.uid()%'
        or coalesce(writable, readable) not like '%auth.uid()%'
      )
  $$,
  'Every policy compares with the signed-in user'
);

select is_empty(
  $$
    select oid::regclass
    from our_relations
    where schema in ('public', 'admin')
      and (
        has_table_privilege('anon', oid, 'select, insert, update, delete, truncate')
        or has_any_column_privilege('anon', oid, 'select, insert, update')
      )
  $$,
  'Visitors without an account have no rights to any table or view'
);

select is_empty(
  $$
    select oid::regclass
    from our_relations
    where schema = 'public' and has_table_privilege('authenticated', oid, 'truncate')
  $$,
  'Signed-in users cannot empty a table, which row-level security would not prevent'
);

-- Views and functions ----------------------------------------------------------------------------

select is_empty(
  $$
    select oid::regclass
    from our_relations
    where relkind in ('v', 'm')
      and not coalesce(reloptions && array['security_invoker=true', 'security_invoker=on'], false)
  $$,
  'Views do not get around row-level security'
);

select is_empty(
  $$
    select oid::regprocedure
    from our_functions
    where schema = 'public' and has_function_privilege('anon', oid, 'execute')
  $$,
  'Visitors without an account can call no function'
);

select is_empty(
  $$
    select role, oid::regprocedure
    from our_functions
    cross join unnest(array['anon', 'authenticated', 'service_role']) as role
    where prosecdef and has_function_privilege(role, oid, 'execute')
  $$,
  'Nobody can call a function that runs with the rights of its owner'
);

-- Everything else --------------------------------------------------------------------------------

select is_empty(
  $$
    select role
    from unnest(array['anon', 'authenticated', 'service_role']) as role
    where has_schema_privilege(role, 'admin', 'usage')
  $$,
  'The monitoring is for the owner only'
);

select is_empty('select id from storage.buckets where public', 'Files are private');

select finish();
rollback;
