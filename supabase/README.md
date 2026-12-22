# Supabase

InnKI uses the hosted Supabase project `InnKI` (ref `ltivrldmmfhujhuujafb`, eu-central-1) for
accounts, synced documents and files. Guests never touch it. The data model is described in
[docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) section 6.

- `migrations/`: tables, triggers, row-level security, and the private `assets` bucket.
- `config.toml`: the auth settings we changed. Settings that are not in the file keep their hosted
  value.

## Commands

Run these from the repository root. The organization contains other projects, so check the target
line that every command prints. It must say `project InnKI`.

```sh
supabase link --project-ref ltivrldmmfhujhuujafb

supabase migration new <name>         # create a migration, then write the SQL
supabase db push --remote --dry-run   # preview
supabase db push --remote             # apply
supabase db advisors --remote         # security and performance checks

supabase config diff                  # preview auth settings
supabase config push                  # apply auth settings
```

Never edit a migration that was pushed. Add a new one.

After a schema change, regenerate the TypeScript types:

```sh
supabase gen types --remote --schema public > frontend/src/services/persistence/supabase/database.types.ts
npm --prefix frontend run format
```

## Access rules

- Every table has row-level security. Signed-in users can read and write only rows whose
  `owner_id` is their own user id. Signed-out visitors have no access to any table.
- Foreign keys to `folders` include `owner_id`, because foreign key checks ignore row-level
  security. Without it, a document could point at another user's folder.
- Files live at `<user id>/<asset id>` in the `assets` bucket. Users can reach only their own
  prefix. A file can be at most 50 MB and must be a PDF, PNG, JPEG, WebP, GIF or AVIF.
- `provider_credentials.ciphertext` is encrypted by the InnKI API. Its owner can read the
  ciphertext, but only the API holds the key.
- Deleting a user deletes their rows but not their files. Delete the `<user id>/` prefix in the
  `assets` bucket as well.

## Email confirmation

Confirmation is off for the MVP (`enable_confirmations = false`). Supabase's built-in mailer only
delivers to members of our Supabase organization, so other users would never receive the link and
could not sign in. The consequences are:

- Anyone can create an account with an address they do not own.
- There is no "forgot password" flow, because it also needs working email.

To turn it on:

1. Set up an SMTP provider in the Supabase dashboard under Authentication, Emails, SMTP settings.
2. Set `enable_confirmations = true` in `config.toml` and run `supabase config push`.
3. Create an account with an address outside the organization and follow the emailed link.

The app needs no change. After sign-up it asks the user to open the link whenever Supabase requires
confirmation. The link leads back to the site URL or to `http://localhost:5173`, both of which are
allowed in `config.toml`.
