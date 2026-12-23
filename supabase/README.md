# Supabase

InnKI uses the hosted Supabase project `InnKI` (ref `ltivrldmmfhujhuujafb`, eu-central-1) for
accounts, synced documents and files. Guests never touch it. The data model is described in
[docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) section 6.

- `migrations/`: tables, triggers, row-level security, monitoring, and the private `assets` bucket.
- `config.toml`: the auth settings we changed. Settings that are not in the file keep their hosted
  value.
- `templates/`: the emails that Supabase sends in InnKI's name.

## See what is going on

Open the project in the [Supabase dashboard](https://supabase.com/dashboard/project/ltivrldmmfhujhuujafb/editor)
→ **Table Editor** and choose the schema **admin** at the top left, where it says `public`.

| Open | To see |
|---|---|
| `users_overview` | Everyone with an account: email, how they sign in, last seen, plan, documents, storage, AI use and what it cost |
| `activity_feed` | What people did, newest first, in sentences |
| `daily_stats` | Sign-ups, active users, new documents, AI runs and cost for each of the last 90 days |
| `ai_usage` | Which AI models answered in the last 30 days, how often they failed and what they cost |

They are read-only and show activity, never what someone wrote. Days begin at midnight UTC. Entries are
deleted after a year. When someone deletes their account, its entries stay as "A former user".

## Plans

| Plan | AI runs per month | Files |
|---|---|---|
| Free | 100 | 100 MB |
| Pro | 1000 | 1000 MB |

- **Put someone on another plan:** copy their `user_id` from `admin.users_overview`. Open
  `public.subscriptions`, filter by that `user_id`, and change `plan_id` to `pro` or `free`. It applies
  at once.
- **Change the limits of a plan:** edit its row in `public.plans`. An empty limit means unlimited.
- **Add a plan:** add a row to `public.plans`.

All files of all users together have to fit into the storage of the Supabase plan, which is 1 GB on the
free one.

## Commands

Run these from the repository root. The organization contains other projects, so check the target
line that every command prints. It must say `project InnKI`.

```sh
supabase link --project-ref ltivrldmmfhujhuujafb

supabase migration new <name>         # create a migration, then write the SQL
supabase db push --remote --dry-run   # preview
supabase db push --remote             # apply
supabase db advisors --remote         # security and performance checks
(cd backend && python -m scripts.check_access --server <address of the API>)   # attack the result

supabase config diff                  # preview auth settings
supabase config push                  # apply auth settings, see below
```

Never edit a migration that was pushed. Add a new one.

After a schema change, regenerate the TypeScript types:

```sh
supabase gen types --remote --schema public > frontend/src/services/persistence/supabase/database.types.ts
npm --prefix frontend run format
```

## Access rules

- Every table has row-level security. Signed-in users can reach only rows of their own. Signed-out
  visitors have no access to any table.
- Folders, documents and stored AI keys belong to the user, who can change them freely. Of the profile
  they can change only the name. They can read their subscription and the plans, and change neither.
- A new table in `public` is closed: its migration has to grant what each role may do, and to turn on
  row-level security. New functions can be called by everyone until `execute` is revoked from `public`,
  `anon` and `authenticated`, as the existing migrations do.
- Foreign keys to `folders` include `owner_id`, because foreign key checks ignore row-level
  security. Without it, a document could point at another user's folder.
- Files live at `<user id>/<asset id>` in the `assets` bucket. Users can reach only their own
  prefix. A file can be at most 50 MB and must be a PDF, PNG, JPEG, WebP, GIF or AVIF.
- Limits for files: 1000 per account, and the storage of the plan. The policies check them before an
  upload, and the trigger `check_files_limit` again when the file has arrived, because parallel uploads
  and upload links would get past the first check.
- The content of a document can be at most 16 MB as jsonb (`documents_content_size`), about 4,500
  handwritten strokes. The smallest instance needs several seconds to save such a document, so raise this
  limit only together with the size of the instance.
- Limits for everything drawn: 2000 documents, 2000 folders and 100 MB of content per account, compressed
  as on disk (`private.check_documents_limit`). They only keep one account from filling the database and
  do not depend on the plan.
- `provider_credentials.ciphertext` is encrypted by the InnKI API. Its owner can read the
  ciphertext, but only the API holds the key. `base_url` is set for the provider `custom` only. Users
  can change it here without the API, so the API checks it whenever it connects.
- Deleting a user in the dashboard deletes their rows but not their files. Delete the `<user id>/` folder in
  the `assets` bucket as well. "Delete account" in the app does both.

## Sign-in settings

`config.toml` turns on Google, confirmed email addresses and our own mail account. It reads four
credentials from the environment:

| Variable | Where it comes from |
|---|---|
| `SUPABASE_AUTH_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_GOOGLE_SECRET` | [Google Cloud console](https://console.cloud.google.com/auth/clients) → an OAuth client of the type "Web application" with the redirect address `https://ltivrldmmfhujhuujafb.supabase.co/auth/v1/callback` |
| `SUPABASE_AUTH_SMTP_USER` | The Gmail address that sends the emails |
| `SUPABASE_AUTH_SMTP_PASS` | An [app password](https://myaccount.google.com/apppasswords) of that Google account, not its normal password |

To apply the settings, set all four in the shell and push. **Never push without them**: the app would then
offer a sign-in that fails, and nobody could confirm an address.

```sh
supabase config diff    # all four have to show a value, not "env(...)"
supabase config push
```

Then check it with an address outside our Supabase organization: sign up, follow the emailed link, reset the
password, and sign in with Google using the same address. It has to be the same account.

Things to know:

- **Google only lets test users in** until the app is published: Google Cloud console → Google Auth
  Platform → Audience → Publish app.
- **An address can be registered by someone else first.** Supabase then keeps the password of that person,
  even when the owner of the address signs up and confirms it. So the app asks for the password after a
  confirmation instead of signing in right away: the owner's one fails, and resetting it locks the other
  person out. Sign-ups that nobody confirms are deleted after a day.
- **Gmail sends about 500 emails a day**, and `email_sent` allows 30 per hour for all users together.
  With more sign-ups than that, move to a mail service with an address of our own domain.
