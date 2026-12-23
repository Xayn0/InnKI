-- Measured on the smallest Supabase instance, which this project uses: saving a 14 MB document takes
-- it several seconds, and one of 46 MB made the database run out of memory and restart. 16 MB is
-- about 4,500 handwritten strokes. On a larger instance the limit can be raised again.
alter table public.documents drop constraint documents_content_size;
alter table public.documents add constraint documents_content_size
  check (pg_column_size(content) <= 16 * 1024 * 1024);
