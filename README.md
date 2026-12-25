# InnKI

InnKI is a free app for studying: a scratchpad with an AI next to it, a timer, and an honest look at whether
you showed up. You write by hand on a page that grows with you, ask for
something, and the answer appears on the paper beside your work. You then accept or reject it.

It is made for tablets with a pen, and also works with a drawing tablet or a mouse.
Try it at <https://xayn0.github.io/InnKI/>. You do not need an account.

![The set S = {1, 2, 3, 4} written by hand. Below it, the assistant proposes a list of all 16 subsets.](docs/images/subsets.png)

![Four handwritten lines of algebra. The assistant has marked the second one and noted the mistake.](docs/images/check-my-work.png)

## What it does

- **Notebooks**: one for each subject, with folders, drafts and PDFs. Only the open one is in sight.
- **Studying**: book a session, set goals, start a timer, and see in green and red whether you kept it.
- **Writing**: pen with pressure, highlighter, eraser, lasso, clean shapes, typed text with math, undo by
  two-finger tap.
- **Asking**: lists, tables, matrices, function plots, graphs, the next step, or a check of your work. A math
  engine computes exact results, so the AI does not have to guess them. A question can use other notes.
- **PDFs**: open a problem sheet, write on it, and ask about it. Two documents fit side by side.
- **In and out**: import from OneNote with real ink, export as PDF or picture, share a note as a file.
- **Going back**: earlier versions and deleted documents can be brought back for 30 days.
- **Offline**: InnKI can be installed as an app. Everything except the AI works without a network.
- **Your data**: guests' documents stay in the browser. With an account, they sync between devices.

## Run it locally

You need Node.js 24 and Python 3.12 or newer.

```sh
# API, on http://localhost:8000
cd backend
python -m venv .venv
source .venv/Scripts/activate      # macOS and Linux: source .venv/bin/activate
python -m pip install -r requirements-dev.txt
cp .env.example .env               # add at least one AI key
python -m uvicorn app.main:app --reload

# App, on http://localhost:5173, in a second terminal
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Without an AI key everything but the assistant works, and without Supabase everyone is a guest.
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) explains all settings and lists the checks to run before pushing.

## How the code is organized

| Folder | Contents |
|---|---|
| [`frontend/`](frontend/) | The app: React, TypeScript, Vite, Tailwind. One folder per feature in `src/features/` |
| [`backend/`](backend/) | The API: FastAPI. Runs the AI and the math engine, and stores no documents |
| [`supabase/`](supabase/README.md) | Database tables, access rules and file storage for accounts |
| [`onenote-wasm/`](onenote-wasm/README.md) | The parser for OneNote files (Rust, compiled to WebAssembly) |
| [`docs/`](docs/) | The documents below |

- [PRODUCT.md](docs/PRODUCT.md): what InnKI should do, and for whom.
- [ARCHITECTURE.md](docs/ARCHITECTURE.md): how it works, and where to start reading for a change.
- [CONVENTIONS.md](docs/CONVENTIONS.md): how the code is written.
- [CHANGELOG.md](CHANGELOG.md): what each version changed.

## Deploy

The app goes to GitHub Pages with every push to `main` that changes `frontend/`. The API (Railway) and the
database (Supabase) are deployed by hand. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) has the commands,
the settings and how to roll back.
