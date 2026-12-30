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
| `shared_notes` | Documents and conversations of the people who allow you to read them right now, see below |
| `pro_waitlist` | Who wants one email when Pro is available, and since when |
| `reading_answers` | Proof: every answer to the question about reading notes, with its time and the version of the text. It is the last resort in a dispute, nothing to look at otherwise |

They are read-only. All but `shared_notes` show activity, never what someone wrote. Days begin at midnight
UTC. Records of activity are deleted after a year. When someone deletes their account, they stay as "A former
user", and `reading_answers` forgets that person.

## Read notes that people share

After the first sign-in, everyone is asked whether the developer may read their notes. `admin.shared_notes`
shows the documents of those who said yes, under a random name instead of their own. When someone takes the
permission back, their documents disappear from it at once.

Handwriting is stored as strokes, which nobody can read in a table. This turns everything in the view into web
pages, with a list in `shared-notes/index.html`. It needs Node.js and the `supabase` CLI, signed in with
`supabase login`:

```sh
cd frontend && npm run shared-notes
```

What the users were told binds you:

- **Read only what is in this view.** `public.documents` holds the documents of everyone, also of those who
  said no. Open one there only if its owner asks for help with it, if the law requires it, or if a fault or
  misuse cannot be dealt with in any other way.
- Use the notes only to find problems and improve InnKI. Do not pass them on, do not train AI with them, and do
  not paste them into an AI service. That includes AI coding agents: do not let one work in this repository
  while the folder `shared-notes/` exists, and never let one query the rows of users. Do not try to find out
  who a person is.
- **Run the command again right before you read,** so that the notes of people who said no in the meantime
  are gone. Each run replaces the folder.
- **Delete the folder `shared-notes/` when you have read it,** and empty the recycle bin. It is not in Git.
  Keep it out of folders that a cloud service copies, such as OneDrive.
- When the question should say something new, change it in `frontend/src/features/account/lib/readingText.ts`,
  raise its number there and in the view (a new migration), and change the privacy page. Everyone is asked
  again.

## Pro waitlist

People can join and leave it in the settings. They were promised one email when Pro is available, and nothing
else. When that day comes, write to the addresses in `admin.pro_waitlist` (in Bcc, so that nobody sees the
others), and then empty the table `public.pro_waitlist`.

## Plans

| Plan | AI runs per month | Files |
|---|---|---|
| Free | Unlimited | 100 MB |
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
- The answer about reading notes and the place on the waitlist can be read and changed only by the user. The
  time and the pseudonym come from the database. The server key of the API has no access to either.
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
- Limits for what is kept for 30 days: 500 earlier versions and 25 MB per account, where the oldest make room
  (`private.thin_document_versions`), and 2000 documents, 2000 folders and 50 MB in Recently deleted, where
  nothing does (`private.check_trash_limit`). What does not fit there is refused, and the app asks whether to
  delete it for good. A completely full account takes 175 MB of the 500 MB that the free Supabase plan has for
  everyone together. When the database fills up, lower these limits or move to a larger plan.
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
- **Replies to these emails reach the Gmail address that sends them.** The privacy page names that as the
  private way to contact the operator, so read them. Copies of what was sent stay in the mailbox.
- **Gmail sends about 500 emails a day**, and `email_sent` allows 30 per hour for all users together.
  With more sign-ups than that, move to a mail service with an address of our own domain.
