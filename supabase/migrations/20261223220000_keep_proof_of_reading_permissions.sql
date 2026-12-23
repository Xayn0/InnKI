-- Whoever relies on a permission has to be able to show that it was given (GDPR, Article 7(1)).
-- public.reading_permissions holds only the present answer: taking a yes back overwrites it, and then
-- nothing shows that what was read before was allowed. So every answer is written down here as well.
-- See docs/ARCHITECTURE.md section 6. The answers are deleted with the account.

create table admin.reading_answers (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_granted boolean not null,
  text_version integer not null,
  answered_at timestamptz not null
);

comment on table admin.reading_answers is
  'Proof of every answer to the question whether you may read someone''s notes. Whose notes you may read now is in shared_notes.';
comment on column admin.reading_answers.text_version is
  'Which wording was shown: READING_TEXT_VERSION in frontend/src/features/account/lib/readingText.ts.';

create index reading_answers_user_id_idx on admin.reading_answers (user_id, id);

alter table admin.reading_answers enable row level security;

create function private.record_reading_answer() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into admin.reading_answers (user_id, is_granted, text_version, answered_at)
  values (new.user_id, new.is_granted, new.text_version, new.answered_at);

  -- Far more than anyone needs. Without a limit, a single account could fill the database.
  delete from admin.reading_answers
  where id in (
    select id from admin.reading_answers
    where user_id = new.user_id
    order by id desc
    offset 1000
  );
  return null;
exception when others then
  -- A yes that cannot be proven must not count. A no always does.
  if new.is_granted then
    raise;
  end if;
  raise warning 'An answer was not recorded (%)', sqlstate;
  return null;
end;
$$;

revoke execute on function private.record_reading_answer() from public;

create trigger reading_permissions_record_answer
  after insert or update on public.reading_permissions
  for each row execute function private.record_reading_answer();
