-- Accounts are free, so without limits a single one could fill the project and nobody could save any
-- more. The limits are far above normal use.

-- About 14,000 handwritten strokes, which is dozens of densely written pages.
-- The size is that of the uncompressed jsonb, roughly twice its length as text.
alter table public.documents add constraint documents_content_size
  check (pg_column_size(content) <= 50 * 1024 * 1024);

-- Not exposed through the API, unlike `public`.
create schema private;
grant usage on schema private to authenticated;

-- Whether the caller may store another file. The size of a new file is unknown while the upload is
-- being checked, so the last one can go over the limit by the 50 MB that a file may have.
create function private.has_room_for_files() returns boolean
language sql stable
set search_path = ''
as $$
  select count(*) < 1000
    and coalesce(sum((metadata ->> 'size')::bigint), 0) < 500 * 1024 * 1024
  from storage.objects
  where bucket_id = 'assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text;
$$;

revoke execute on function private.has_room_for_files() from public;
grant execute on function private.has_room_for_files() to authenticated;

alter policy "Owners upload their assets" on storage.objects
  with check (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_room_for_files())
  );

-- Replacing a file with a larger one takes up space as well.
alter policy "Owners replace their assets" on storage.objects
  with check (
    bucket_id = 'assets'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.has_room_for_files())
  );
