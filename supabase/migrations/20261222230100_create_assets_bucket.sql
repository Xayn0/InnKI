-- Private bucket for PDFs and pasted images. Objects are stored as `<user id>/<asset id>`, and
-- the policies grant access only to the caller's own prefix.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'assets',
  'assets',
  false,
  50 * 1024 * 1024,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
);

create policy "Owners read their assets" on storage.objects
  for select to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Owners upload their assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Owners replace their assets" on storage.objects
  for update to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Owners delete their assets" on storage.objects
  for delete to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = (select auth.uid())::text);
