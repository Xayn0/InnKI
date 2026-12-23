-- What belongs to an account: a profile, a plan, and the subscription that connects the two.
-- See docs/ARCHITECTURE.md section 6. Users can read their own rows and change only their name.

create table public.plans (
  id text primary key check (id ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  ai_runs_per_month integer check (ai_runs_per_month >= 0),
  storage_limit_mb integer check (storage_limit_mb >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.plans is
  'The plans and their limits. A change applies at once to everyone on the plan.';
comment on column public.plans.ai_runs_per_month is
  'Requests to the AI at InnKI''s expense per calendar month (UTC). Empty means unlimited.';
comment on column public.plans.storage_limit_mb is
  'Space for PDFs and images per user, in MB. Empty means unlimited.';

insert into public.plans (id, name, ai_runs_per_month, storage_limit_mb) values
  ('free', 'Free', 100, 100),
  ('pro', 'Pro', 1000, 1000);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 100),
  avatar_url text check (avatar_url like 'https://%' and char_length(avatar_url) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'Name and picture of each user. Filled in at the first sign-in with Google.';

create table public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan_id text not null default 'free' references public.plans (id),
  -- The words of Stripe, so that its events can be stored as they are.
  status text not null default 'active' check (
    status in (
      'incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid',
      'paused'
    )
  ),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.subscriptions is
  'The plan of each user. To put someone on another plan, change plan_id in their row.';
comment on column public.subscriptions.status is
  'The plan applies while this is active, trialing or past_due. Otherwise the free one does.';
comment on column public.subscriptions.current_period_start is
  'Billing period. Empty until there are payments. The AI allowance counts per calendar month.';

create index subscriptions_plan_id_idx on public.subscriptions (plan_id);

create trigger plans_set_updated_at before update on public.plans
  for each row execute function public.set_updated_at();
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger subscriptions_set_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Access -----------------------------------------------------------------------------------------

alter table public.plans enable row level security;
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;

-- Supabase grants everything on new tables to its API roles, so take that back first.
revoke all on public.plans, public.profiles, public.subscriptions
  from anon, authenticated, service_role;

grant select on public.plans, public.profiles, public.subscriptions to authenticated;
grant update (display_name) on public.profiles to authenticated;

create policy "Signed-in users see all plans" on public.plans
  for select to authenticated using (true);

create policy "Users see their profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

create policy "Users change their profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Users see their subscription" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- `service_role` stands for the server key of the InnKI API, which bypasses row-level security.
-- It checks allowances (next migration) and has no business with what users wrote.
grant select on public.plans to service_role;
grant select, insert, update on public.subscriptions to service_role;
revoke all on public.folders, public.documents, public.provider_credentials from service_role;

-- New users --------------------------------------------------------------------------------------

create function private.ensure_account(account_id uuid) returns void
language sql
set search_path = ''
as $$
  -- The metadata comes from Google, or from whoever called the sign-up endpoint.
  insert into public.profiles (id, display_name, avatar_url)
  select
    id,
    nullif(btrim(left(btrim(
      coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name')
    ), 100)), ''),
    case
      when raw_user_meta_data ->> 'avatar_url' like 'https://%'
        and char_length(raw_user_meta_data ->> 'avatar_url') <= 500
        then raw_user_meta_data ->> 'avatar_url'
    end
  from auth.users
  where id = account_id
  on conflict do nothing;

  insert into public.subscriptions (user_id)
  select id from auth.users where id = account_id
  on conflict do nothing;
$$;

create function private.create_account() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_account(new.id);
  return null;
exception when others then
  -- A sign-up must never fail because of this. The nightly private.tidy_records() tries again.
  raise warning 'No profile was created for a new user (%)', sqlstate;
  return null;
end;
$$;

revoke execute on function private.ensure_account(uuid), private.create_account() from public;

create trigger create_account after insert on auth.users
  for each row execute function private.create_account();
