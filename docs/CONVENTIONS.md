# InnKI: engineering conventions

InnKI is an AI scratchpad: a pen-first infinite canvas plus an AI assistant that writes onto it.
Read [PRODUCT.md](PRODUCT.md) (what) and [ARCHITECTURE.md](ARCHITECTURE.md) (how, including module
contracts) before changing anything structural.

The bar: code reads as if written by a careful senior engineer. A React or FastAPI developer should
understand any file without a tour. No clever tricks, no dead code.

## Repository
- `frontend/`: React 19, TypeScript (strict), Vite, Tailwind v4, zustand. `npm run dev | build | typecheck | lint | format | test | e2e`.
- `backend/`: FastAPI, Python 3.12+, Pydantic v2. Venv in `backend/.venv`.
  Run with `.venv/Scripts/python -m uvicorn app.main:app --reload` (Windows) or `.venv/bin/...`.
  Tests: `python -m pytest`. Lint: `python -m ruff check . && python -m ruff format --check .`.
- `supabase/`: SQL migrations. `docs/`: product + architecture.

## Frontend rules
- **Feature folders**: `src/features/<feature>/` with `components/`, `state/`, `model/`, `lib/`
  as needed. Import other features only through their `index.ts`. Contract files
  (`features/canvas/model/types.ts` and `geometry.ts`, `features/ai/protocol.ts`) may be imported directly.
- **Components**: function components, named exports, one component per file, `PascalCase.tsx`.
  Hooks are `useThing.ts`. Keep components small: when one exceeds ~150 lines, extract children or a hook.
- **Logic out of components**: geometry, parsing, layout and data transforms are pure functions in
  `.ts` files with a colocated `*.test.ts`.
- **State**: zustand stores in `state/`. Select narrowly (`useStore((s) => s.x)`). No prop drilling
  deeper than two levels. Don't mirror store state in `useState`.
- **Types**: no `any`, no non-null `!` except at true invariants. Model variants as
  discriminated unions and switch exhaustively with `assertNever`.
- **Styling**: Tailwind with the semantic tokens from `styles/globals.css` (`bg-surface`,
  `text-fg-muted`, `border-border`, `bg-ai-soft`, ...). No raw hex colors in components. Compose
  classes with `cn()`. Reuse `shared/ui` primitives before writing new ones.
- **Touch**: every interactive control is at least 40×40 px on coarse pointers
  (`pointer-coarse:` variant) and has an `aria-label` if it is icon-only.
- **Imports**: use the `@/` alias for cross-folder imports, relative for same-folder.
- **Effects**: NO `useEffect` or `useLayoutEffect` anywhere in `frontend/src/`. Use render-time
  derivation, event handlers, store/module subscriptions, `useSyncExternalStore`, or React 19 ref
  callbacks with cleanup functions. Enforced by `.oxlintrc.json` and
  `src/shared/lib/noUseEffect.test.ts`.
- **Comments**: NO comments written by AI anywhere in the codebase (no line comments, block
  comments, JSDoc, Python docstrings, or pragmas). Only the user may write comments. Refactor code
  instead of adding comments or suppression pragmas.

## Backend rules
- **Layers**: `api` (thin routes) → `agent` (domain) → `llm` / `sandbox` (infrastructure). Routes hold
  no business logic. Lower layers never import upper ones.
- **Typing**: full type hints. Pydantic models for every boundary. `ruff` clean.
- **Async**: never block the event loop. CPU work (the sandbox) runs in a child process.
- **DI**: build dependencies once in `create_app()`, expose them via `Depends`. No module-level singletons
  holding config or clients.
- **Errors**: raise domain exceptions; map them to HTTP responses in one place.
- **Secrets**: only from environment (`core/config.py`). Never log API keys, tokens, prompts or snapshots.

## Both
- Patterns we use on purpose (see ARCHITECTURE.md §7): Command, Strategy, Chain of Responsibility,
  Adapter, Repository, Factory, Registry, Observer. Don't introduce new architectural patterns casually.
- The wire protocol is mirrored in `frontend/src/features/ai/protocol.ts` and
  `backend/app/agent/protocol.py`. Change both together.
- Tests accompany logic. A change is done only when typecheck, lint, format and tests pass.
- Never commit secrets: `.env*` and `.secrets/` are gitignored. Use `.env.example` for documentation.
