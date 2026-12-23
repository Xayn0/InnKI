-- The limits per account from the migrations before, without the ways around them. Accounts are free,
-- so without this a single one could fill the database or the storage, and nobody could save any more.

-- Files ------------------------------------------------------------------------------------------
-- The policies ask private.has_room_for_files() before an upload, when its size is unknown. Many
-- uploads at once all get a yes, and so do upload links that are used only later. This looks again
-- when the file has arrived. Storage discards the file if it is refused.

create function private.check_files_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := split_part(new.name, '/', 1)::uuid;
  stored record;
  plan public.plans;
begin
  if tg_op = 'UPDATE' and new.name = old.name
    and coalesce((new.metadata ->> 'size')::bigint, 0)
      <= coalesce((old.metadata ->> 'size')::bigint, 0)
  then
    return null;
  end if;

  -- The lock makes uploads of one user wait for each other here, so each of them sees the others.
  perform from public.subscriptions where user_id = account_id for update;
  if not found then
    raise exception 'This account does not exist' using errcode = 'insufficient_privilege';
  end if;

  select * into stored from private.files_of(account_id);
  plan := private.plan_of(account_id);
  if stored.files > 1000 or stored.bytes > plan.storage_limit_mb::bigint * 1024 * 1024 then
    raise exception 'The storage of this account is full' using errcode = 'insufficient_privilege';
  end if;
  return null;
end;
$$;

create trigger check_files_limit after insert or update of name, metadata on storage.objects
  for each row when (new.bucket_id = 'assets')
  execute function private.check_files_limit();

-- Documents and folders --------------------------------------------------------------------------
-- These limits are far above normal use and the same for every plan. The size is the compressed one
-- on disk.

create function private.check_documents_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  documents integer;
  bytes bigint;
begin
  -- A full account can still shrink its documents.
  if tg_op = 'UPDATE' and pg_column_size(new.content) <= pg_column_size(old.content) then
    return null;
  end if;

  perform from public.subscriptions where user_id = new.owner_id for update;
  select count(*), sum(pg_column_size(content)) into documents, bytes
  from public.documents
  where owner_id = new.owner_id;
  if documents > 2000 or bytes > 100 * 1024 * 1024 then
    raise exception 'documents_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create function private.check_folders_limit() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform from public.subscriptions where user_id = new.owner_id for update;
  if (select count(*) from public.folders where owner_id = new.owner_id) > 2000 then
    raise exception 'documents_limit' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke execute on function
  private.check_files_limit(), private.check_documents_limit(), private.check_folders_limit()
from public;

create trigger documents_check_limit after insert or update of content on public.documents
  for each row execute function private.check_documents_limit();
create trigger folders_check_limit after insert on public.folders
  for each row execute function private.check_folders_limit();

alter table public.folders
  add constraint folders_name_length check (char_length(name) <= 500);
alter table public.documents
  add constraint documents_title_length check (char_length(title) <= 500),
  add constraint documents_asset_id_length check (char_length(asset_id) <= 200);
alter table public.provider_credentials
  add constraint provider_credentials_ciphertext_length check (char_length(ciphertext) <= 10000);

-- Sign-ups that were never confirmed -------------------------------------------------------------
-- Anyone can register an address that is not theirs. Without the emailed link nothing comes of it,
-- but the password they chose would wait there for the owner of the address.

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

  -- Accounts whose rows could not be created at sign-up.
  select private.ensure_account(users.id)
  from auth.users
  where not exists (select 1 from public.subscriptions where user_id = users.id)
    or not exists (select 1 from public.profiles where profiles.id = users.id);
$$;

-- When a sign-up expires, nobody deleted their account.
drop trigger record_account_deletion on auth.users;
create trigger record_account_deletion after delete on auth.users
  for each row when (old.email_confirmed_at is not null)
  execute function private.record_account_deletion();

-- New tables -------------------------------------------------------------------------------------
-- Supabase opens every new table in `public` to its API roles. From now on a migration has to say
-- who may use it, so that forgetting to is no leak.

alter default privileges in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public
  revoke all on sequences from anon, authenticated, service_role;
