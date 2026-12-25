# InnKI deployment

Where InnKI runs, how it is configured, and how to deploy, roll back and set it up from scratch.
The reasons behind the split are in [ARCHITECTURE.md](./ARCHITECTURE.md). Commands are for a POSIX
shell (Git Bash on Windows) and run from the repository root unless stated otherwise.

## 1. Where everything runs

| Part | Host | Address or identifier | Deployed by |
|---|---|---|---|
| Frontend | GitHub Pages, repository `Xayn0/InnKI` | <https://xayn0.github.io/InnKI/> | `deploy-pages.yml`, on push to `main` |
| API | Railway project `InnKI`, service `api`, environment `production` | <https://api-production-26fb5788.up.railway.app> | `railway up`, by hand |
| Auth, database, files | Supabase project `InnKI` | `ltivrldmmfhujhuujafb` | `supabase db push --remote`, by hand |

The Railway project id is `f458d71e-29cd-4d4f-bf78-bbcce963ac45`. It is an identifier, not a secret.

> **Shared GitHub Pages origin:** `https://xayn0.github.io/InnKI/` shares the `https://xayn0.github.io`
> origin (including `localStorage`, IndexedDB, and API CORS allowance) with any other GitHub Pages
> site published under the same account. Move InnKI to its own custom domain before inviting broad
> public users whose data matters, and never publish untrusted third-party scripts on sibling Pages sites.

GitHub Actions does the rest:

| Workflow | Runs | What it does |
|---|---|---|
| `ci.yml` | On every push and pull request | Type check, lint, formatting, unit tests, build and end-to-end tests for the frontend; lint, formatting and tests for the backend |
| `deploy-pages.yml` | On every push to `main` | Runs `ci.yml`, and publishes the frontend only if everything passed |
| `access-rules.yml` | When `supabase/` or `backend/` changed | Builds the database from nothing with all migrations, checks its rules (`supabase/tests`) and attacks it with `check_access` |
| `uptime.yml` | Every 15 minutes | Checks the live app, see section 7 |

They need no secrets. Actions are pinned to a commit; update them by hand now and then.

## 2. Configuration

### API (Railway variables; `backend/.env` locally)

| Variable | Production value, or where to find it | Secret |
|---|---|---|
| `APP_ENV` | `production` | no |
| `ALLOWED_ORIGINS` | `https://xayn0.github.io,http://localhost:5173`. Origins only: no path, no trailing slash | no |
| `SUPABASE_URL` | Supabase dashboard → Project Settings → API | no |
| `SUPABASE_ANON_KEY` | Supabase dashboard → Project Settings → API Keys → publishable key | no |
| `SUPABASE_SECRET_KEY` | Supabase dashboard → Project Settings → API Keys → secret key. Bypasses row-level security; what it is for is in ARCHITECTURE.md, section 4.7. Without it, AI runs are neither counted nor limited, and accounts cannot be deleted | **yes** |
| `CREDENTIALS_ENCRYPTION_KEY` | Generated once, see below | **yes** |
| `OPENROUTER_API_KEY` | <https://openrouter.ai/settings/keys> | **yes** |
| `GROQ_API_KEY` | <https://console.groq.com/keys> | **yes** |
| `ANTHROPIC_API_KEY` | <https://platform.claude.com/settings/keys>. Optional, not set in production yet | **yes** |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | <https://dash.cloudflare.com/?to=/:account/ai/workers-ai> → Use REST API. Free, both are needed. Not set in production yet | **yes** (the token) |
| `REQUESTY_API_KEY` | <https://app.requesty.ai/api-keys>. Free model, 200 calls a day, no card. Optional, not set in production yet | **yes** |
| `VERCEL_AI_GATEWAY_API_KEY` | <https://vercel.com/dashboard/ai-gateway>. Free models for 5 dollars a month, which end with the first purchase of credit. Wants a card. Optional, not set in production yet | **yes** |
| `ZAI_API_KEY` | <https://z.ai/manage-apikey/apikey-list>. Free model. Optional, not set in production yet | **yes** |
| `GOOGLE_API_KEY` | <https://aistudio.google.com/apikey>. Free prototyping tier (3 high-quota Flash-Lite/Gemma buckets); trains on prompts, unset or attach billing before public EEA launch | **yes** |
| `NVIDIA_API_KEY` | <https://build.nvidia.com/>. Free prototyping tier (up to 40 requests/min); vision screening can return 503 intermittently | **yes** |
| `DAILY_BUDGET_USD` | Not set, so the default applies: `1.00`. See section 5 | no |

Railway supplies `PORT`; do not set it. The `Dockerfile` sets `CLIENT_IP_HEADER=X-Real-IP`, the
header by which guests are told apart for rate limiting. Railway's edge overwrites it on every
request. Behind any other proxy, check that first, or guests can forge it. Other optional settings
such as rate limits have defaults in `backend/app/core/config.py`.

`CREDENTIALS_ENCRYPTION_KEY` encrypts the AI keys that users save to their account. Generate one with:

```sh
python -c "import base64, os; print(base64.urlsafe_b64encode(os.urandom(32)).decode())"
```

Do not change it in production without a reason. Every saved user key becomes unreadable, and those
users have to connect their AI account again.

### Frontend (GitHub repository variables; `frontend/.env.local` locally)

| Variable | Production value, or where to find it |
|---|---|
| `VITE_API_BASE_URL` | The Railway address from section 1 |
| `VITE_SUPABASE_URL` | Same as `SUPABASE_URL` |
| `VITE_SUPABASE_ANON_KEY` | Same as `SUPABASE_ANON_KEY` |

These values are compiled into the public bundle, which is why they are repository *variables* and
not secrets. Row-level security protects the data. Never put a Supabase secret or service-role key here.

### Supabase

The auth settings are in `supabase/config.toml`: addresses the app may return to, password and session rules,
rate limits, emails and Google. [supabase/README.md](../supabase/README.md) says how to apply them and where
the Google and SMTP credentials come from. Changes made in the dashboard are overwritten by the next push.

The privacy page and the terms name the consequences of the present plans: no backups, one day of logs at
Supabase and a week at Railway. Change them together with a plan.

The project is on the free plan of Supabase. **It makes no backups**, and a project that nobody uses for a week
is paused. The database can hold 500 MB and all files together 1 GB; a full database refuses to save. Sessions
cannot be ended after a fixed time, and passwords are not checked against lists of leaked ones. Move to the paid
plan before inviting people whose work matters. The last two are then switches under Authentication.

### Changing a value

Frontend variables take effect on the next build, so start one after the change:

```sh
gh variable set VITE_API_BASE_URL -R Xayn0/InnKI --body "https://new-address.example"
gh workflow run deploy-pages.yml -R Xayn0/InnKI --ref main
```

For the API, use the Variables tab of the `api` service, or the CLI. Setting a variable redeploys
the service unless you add `--skip-deploys`. `read -rs` keeps a secret off the screen and out of
the shell history:

```sh
read -rs VALUE
printf %s "$VALUE" | railway variable set OPENROUTER_API_KEY --stdin \
  --project f458d71e-29cd-4d4f-bf78-bbcce963ac45 --environment production --service api
unset VALUE
```

`railway variable list` prints secret values. Do not run it in CI or while sharing your screen.

## 3. Deploying

If one release changes several parts, deploy the database first, then the API, then the frontend,
so nothing goes live before what it depends on.

### Database

```sh
supabase link --project-ref ltivrldmmfhujhuujafb   # once per clone
supabase db push --remote --dry-run                # lists the migrations that would run
supabase db push --remote                          # asks first; --yes for scripts
```

Without `--remote`, the CLI works on a local database.

Push a migration only when "Access rules" has passed for it on GitHub. That run starts with an empty
database, so also attack the real one after a migration that touches tables, policies or functions. The
script creates two throwaway accounts, tries to get at data, plans and monitoring it must not reach, and deletes them again:

```sh
cd backend && python -m scripts.check_access --server https://api-production-26fb5788.up.railway.app
```

If the CLI asks for the database password, it can be reset in the Supabase dashboard under
Database → Settings.

### API

```sh
railway up backend --path-as-root --ci \
  --project f458d71e-29cd-4d4f-bf78-bbcce963ac45 --environment production --service api
```

This uploads `backend/` **as it is on disk**, including uncommitted changes, and builds its
`Dockerfile`. Deploy from a clean, up-to-date `main`. Gitignored files such as `.env` are left out,
so never add `--no-gitignore`. `--ci` ends when the build does, so check that the service answers:

```sh
curl --fail https://api-production-26fb5788.up.railway.app/api/health
```

If it does not, read the logs in the Railway dashboard.

Railway switches to the new version once its health check passes, so a deployment causes no outage.
Answers that are being streamed at that moment can be cut off, and the rate limits and the daily
budget start again from zero.

To check the AI itself, let it work on a few drawn sheets, as a guest and at the cost of a few cents at most:

```sh
cd backend && python -m scripts.eval_agent --server https://api-production-26fb5788.up.railway.app \
  --only by-hand,redo
```

How Railway runs the service is set in the service itself (dashboard: `api` → Settings), not in a file
of this repository:

| Setting | Value | Why |
|---|---|---|
| Health check path | `/api/health`, timeout 120 s | Without it, Railway sends traffic to a version that is still starting, and the API answers 502 |
| Region | EU West (`europe-west4-drams3a`), 1 replica | Close to Supabase in Frankfurt. Limits are counted in memory, so more replicas would multiply them |
| Restart policy | On failure, 10 retries | "Always" would be better, but the trial plan does not offer it. Change it after an upgrade |
| Builder | `Dockerfile`, found automatically | |

### Frontend

Push to `main`. The workflow runs all checks first, so the new version is online after about four minutes,
and when a check fails, the old one stays. To start it by hand:

```sh
gh workflow run deploy-pages.yml -R Xayn0/InnKI --ref main
gh run list -R Xayn0/InnKI --workflow deploy-pages.yml --limit 3
```

Started with `--ref <branch>`, it does everything except publishing, which only works from `main`.

InnKI is a PWA, so an open tab or installed app can show the previous version until it is reloaded.

## 4. Rolling back

**Frontend.** Revert the commit on `main` and push. When that is too slow, re-run the last good
deployment. A re-run builds the old commit again, with today's repository variables:

```sh
gh run list -R Xayn0/InnKI --workflow deploy-pages.yml
gh run rerun <run-id> -R Xayn0/InnKI
```

This repeats the checks as well. GitHub allows re-runs for 30 days. Revert the commit as well, or the next push brings the problem back.

**API.** In the Railway dashboard, open the `api` service → Deployments, then choose Rollback in the
menu of the last good deployment. This restores its image *and its variables*, so check any variable
you have changed since. The option disappears once the image is older than the plan's retention
period. In that case deploy the old commit from a temporary checkout:

```sh
git worktree add ../InnKI-rollback <good-commit>
(cd ../InnKI-rollback && railway up backend --path-as-root --ci \
  --project f458d71e-29cd-4d4f-bf78-bbcce963ac45 --environment production --service api)
git worktree remove ../InnKI-rollback
```

**Database.** Migrations only go forward. Write a new migration that undoes the change and push it.
Never edit or delete a migration that has been applied. Before a migration that drops or rewrites
data, take a copy with `supabase db dump --remote --data-only -f <file outside the repository>` (needs Docker).

## 5. AI credits and keys

The API uses whichever providers have a key and skips the rest. When paid models are unavailable it
falls back to free ones, so running out of credit lowers answer quality instead of stopping the app.

How many runs a user has per month is part of their plan, see
[supabase/README.md](../supabase/README.md). Guests have no monthly limit, only the rate limit per address.

These keys only serve "Auto" and the free models, which users can also choose by name. Auto starts at Claude
Haiku, which costs about a fortieth of Opus, and goes on to the free models. For any other model, users
connect their own account.

The model menu lists every free model, also those without a key: "not set up yet", and a question to one says
which service is missing. Locally, restart the API after adding a key to `backend/.env`. **Railway does not read
that file**: set the variable there as well, as shown in section 2, and it restarts by itself. The app needs no
new version for a new key, because it asks for the list whenever the menu is opened. The frontend on GitHub
Pages holds no AI keys.

A model that is full, down, silent or out of credit is left out for a while, so only the first run that
meets the trouble waits for it, and no run waits more than about 30 seconds for an answer to begin. After
adding or changing a key, check it in `backend/` with `python -m scripts.check_keys` (see the script for
what it costs). The more free services have a key, the less often all of them are busy at once:
Cloudflare is the next one worth setting up, and then Requesty.

`DAILY_BUDGET_USD` limits what all users together spend on these keys per day (UTC). After that, Auto
uses free models only. The API counts it in memory, so every restart and deployment starts it again,
and a run that has started is still finished. Treat it as a brake, and **set a hard spending limit on
the key at the provider as well**.

Do not count on the free ones. The free OpenRouter models share their capacity with everyone and can
be unavailable for hours, and the free Groq account allows 200,000 tokens a day for the whole server,
which is about 15 to 30 requests from users. Buying 10 OpenRouter credits, once, enables Claude and
raises the limit for free OpenRouter models from 50 to 1,000 requests a day.

- **Add OpenRouter credit:** <https://openrouter.ai/settings/credits>, signed in to the account that
  owns `OPENROUTER_API_KEY`. No redeploy is needed. A spending limit on the key itself, if there is
  one, is set separately on the keys page.
- **Use an Anthropic key:** create it at <https://platform.claude.com/settings/keys>, add credit under
  Billing, then set `ANTHROPIC_API_KEY` as shown in section 2. For local use, put it in `backend/.env`.
- **Replace a leaked key:** create a new key, set it on Railway, check that the AI still answers,
  then revoke the old key at the provider. The same goes for `SUPABASE_SECRET_KEY`: create a second secret
  key in Supabase, set it, run `check_access`, then delete the first.

Users can also connect their own account in the app: OpenRouter, Anthropic, OpenAI, Google, Groq, NVIDIA,
Mistral, DeepSeek, xAI, or any other service with an OpenAI-compatible API. They pay for that usage. The
addresses are in `backend/app/llm/accounts.py`, and a new service also needs a migration, because the database
checks the names.

## 6. Local setup from a fresh clone

You need Git, Node.js 24 and Python 3.12 or newer. The `gh`, `railway` and `supabase` CLIs are only
needed for deploying.

```sh
git clone https://github.com/Xayn0/InnKI.git
cd InnKI
```

**API**, in one terminal:

```sh
cd backend
python -m venv .venv
source .venv/Scripts/activate      # macOS and Linux: source .venv/bin/activate
python -m pip install -r requirements-dev.txt
cp .env.example .env               # then fill in the values from section 2
python -m uvicorn app.main:app --reload
```

One provider key is enough for the AI to work. Use a new `CREDENTIALS_ENCRYPTION_KEY` locally, not
the production one, unless you need to read keys saved through the live app.

**Frontend**, in a second terminal:

```sh
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open <http://localhost:5173>. Without the Supabase values the app runs in guest mode and keeps
drafts in the browser. With them it uses the **production** Supabase project, because there is no
separate development project.

Before pushing, run the checks CI runs. `npm run e2e` makes a production build and tests it in
Chromium and WebKit, which `npx playwright install chromium webkit` downloads once:

```sh
(cd frontend && npm run typecheck && npm run lint && npm run format:check && npm test && npm run e2e)
(cd backend && python -m ruff check . && python -m ruff format --check . && python -m pytest)
```

The access rules need Docker. With it, `supabase start` and `supabase test db` run them locally; the steps are
in `access-rules.yml`. Without it, push a branch and let GitHub do it.

## 7. When InnKI is down

`uptime.yml` asks every 15 minutes whether the site loads, the API answers and offers a model, and Supabase
lets people sign in and reach the database. When something still fails after about three minutes of retries,
it opens the issue "InnKI is down" and assigns it to the owner, so GitHub sends an email. The issue lists what
fails and is closed by the first check that finds everything working.

| What fails | Look at |
|---|---|
| The site | <https://www.githubstatus.com>, then the last run of `deploy-pages.yml`. Section 4 says how to roll back |
| The API | Railway dashboard: `api` → Deployments, and its logs. A trial without credit stops the service |
| AI models | The provider keys in the Railway variables, section 5 |
| Supabase | <https://status.supabase.com>, then the dashboard: a paused project has to be resumed there |

What the alarm cannot do:

- It does not ask the AI anything, because that costs money. A provider without credit goes unnoticed.
- GitHub starts scheduled workflows late when it is busy, so an outage of a few minutes can be missed.
- **GitHub switches scheduled workflows off when a public repository had no commit for 60 days**, and sends an
  email before. To switch it on again: `gh workflow enable uptime.yml -R Xayn0/InnKI`.

To check right now:

```sh
gh workflow run uptime.yml -R Xayn0/InnKI --ref main
gh run list -R Xayn0/InnKI --workflow uptime.yml --limit 3
```
