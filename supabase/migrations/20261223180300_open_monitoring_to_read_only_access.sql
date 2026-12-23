-- Supabase opens the database with this role for team members who may only look, and for
-- `supabase db query --read-only`. It reads every table, but admin.users_overview also calls these.
grant execute on function private.plan_of(uuid), private.files_of(uuid)
  to supabase_read_only_user;
