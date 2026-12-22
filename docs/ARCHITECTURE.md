# InnKI architecture

This document explains how InnKI is put together: the moving parts, how data flows between them,
and the contracts that keep the modules independent. Read [PRODUCT.md](./PRODUCT.md) for *what* the
app does; this file is about *how*. Coding conventions live in [CLAUDE.md](../CLAUDE.md).

> Living document: when you change a module boundary or contract, update this file in the same change.

---

## 1. System overview

```
┌───────────────────────────── Browser (PWA, GitHub Pages) ─────────────────────────────┐
│                                                                                        │
│  Workspace shell ── Explorer · Tabs · Split editor groups · Command palette            │
│        │                                                                               │
│        ├── Canvas (per open document)          AI assistant panel                      │
│        │     scene store + undo history  ◀──── proposals → ghost previews → accept     │
│        │     renderer · input · tools          context builder → snapshot + regions    │
│        │                                              │                                │
│        └── Persistence (Repository pattern)           │ POST /api/agent/runs (SSE)     │
│              Local: IndexedDB (guests)                │                                │
│              Cloud: Supabase (signed in) ─────┐       │                                │
└───────────────────────────────────────────────┼───────┼────────────────────────────────┘
                                                │       │
                         ┌──────────────────────▼─┐   ┌─▼──────────────────────────────┐
                         │ Supabase               │   │ InnKI API (FastAPI, Railway)    │
                         │ Auth · Postgres (RLS)  │   │ AgentRunner (tool-use loop)     │
                         │ Storage (PDF assets)   │   │ Tools: canvas proposals,        │
                         └────────────────────────┘   │        compute (SymPy sandbox)  │
                                    ▲  JWT (JWKS)     │ LLM providers + fallback chain  │
                                    └─────────────────│  Anthropic · OpenRouter · Groq  │
                                                      └─────────────────────────────────┘
```

- **Frontend**: React 19 + TypeScript (strict) + Vite + Tailwind v4, deployed to GitHub Pages as a PWA.
  The frontend owns all document state. It talks to Supabase directly for auth, data and files
  (protected by row-level security), and to the InnKI API only for AI.
- **Backend**: Python FastAPI on Railway. Stateless. It runs the AI agent loop and returns *proposals*
  over Server-Sent Events. It never reads or writes user documents.
- **Supabase**: Auth (email/password), Postgres tables `folders` and `documents` (RLS: owner only),
  and a private Storage bucket `assets` for PDFs and images.

Why this split? The canvas is a real-time, local-first editor, so its state must live in the browser.
The AI needs secrets (API keys), a math engine and a controlled tool loop, so it lives on a server.
CRUD needs no custom server code: Supabase RLS already enforces "users only see their own rows".

---

## 2. Repository layout

```
InnKI/
├─ frontend/                     React app
│  └─ src/
│     ├─ app/                    App shell composition, providers, global keyboard shortcuts
│     ├─ config/env.ts           Typed VITE_* config
│     ├─ features/
│     │  ├─ canvas/              Ink engine: model, commands, store, renderer, input, tools, layout
│     │  ├─ blocks/              Renderers for rich blocks (Markdown+KaTeX, graph, plot) + measuring
│     │  ├─ ai/                  Assistant panel, agent client (SSE), context builder, proposals
│     │  ├─ workspace/           Explorer, tabs, editor groups, document sessions, autosave
│     │  ├─ pdf/                 pdf.js import, page rasterizing, text extraction
│     │  └─ auth/                Supabase auth state + UI
│     ├─ services/persistence/   Repository interfaces + IndexedDB and Supabase implementations
│     ├─ shared/ui/              Design-system primitives (Button, IconButton, Dialog, Menu, ...)
│     ├─ shared/lib/             Small generic helpers (cn, assertNever, debounce, ...)
│     └─ styles/globals.css      Design tokens (light/dark) → Tailwind theme
├─ backend/                      FastAPI app (see §5)
├─ supabase/                     SQL migrations + config (see §6)
├─ docs/                         PRODUCT.md, ARCHITECTURE.md
└─ .github/workflows/            CI + GitHub Pages deploy
```

**Feature boundaries.** A feature exposes its public API from `features/<name>/index.ts`. Other
features import only from that index, never from internal files. The two exceptions are pure
contract files that any feature may import directly: `features/canvas/model/types.ts` and
`features/ai/protocol.ts`. Composition happens at the edges: the workspace's editor pane mounts
a `CanvasView` and passes in AI components through render props. This keeps the canvas free of
any AI imports.

---

## 3. Frontend

### 3.1 Canvas engine (`features/canvas`)

The canvas is a small, purpose-built engine rather than a third-party whiteboard library, for four
reasons: ink quality must match native apps, AI output must render as real HTML (KaTeX, tables),
pending-proposal previews need first-class support, and no third-party licensing should constrain
distribution.

**Scene model** (`model/types.ts`). A `SceneData` holds `elements` (by id) and `order` (paint order).
Element types: `stroke`, `text`, `block` (rich AI content), `annotation` (AI marks such as circles or
ticks), `pdf-page`, `image`. Everything is JSON. Stroke points are flat `[x, y, pressure, …]` arrays
relative to the element origin. Colors are theme-aware palette keys (`ink.default`, `ink.blue`, …)
that resolve to CSS variables, so black ink stays readable on dark paper.

**Commands and undo** (Command pattern, `commands/`). Every content change is a pure `Command`
(`apply(scene) → scene`, `revert(scene) → scene`). The scene store keeps undo and redo stacks.
Drawing, erasing, moving, pasting and accepting AI proposals all go through `execute(command)`,
so they are all undoable the same way.

**Stores** (`state/`). `createSceneStore(initial)` (a factory) returns a zustand vanilla store per
open document:

```ts
interface SceneState {
  scene: SceneData;
  selection: ElementId[];
  preview: PreviewItem[];            // pending AI proposals, drawn as ghosts
  canUndo: boolean;
  canRedo: boolean;
  execute(command: Command): void;
  undo(): void;
  redo(): void;
  setSelection(ids: ElementId[]): void;
  setPreview(items: PreviewItem[]): void;
}
type SceneStore = StoreApi<SceneState>;
```

The camera is view state, not content. It lives in the canvas view and is never part of undo.
Tool settings (active tool, pen color and size, finger-drawing toggle) live in a global `toolStore`.

**Rendering** (`engine/`). Layered, back to front:
1. *Paper canvas*: background pattern (dots, grid or lines) aligned to the camera.
2. *Scene canvas* (Canvas 2D): PDF pages and images, then highlighter strokes, then ink strokes,
   then annotations. Strokes are turned into outlines with `perfect-freehand` and cached as `Path2D`
   per element. Elements outside the viewport are skipped. Redraws are batched to one
   `requestAnimationFrame`.
3. *Live ink canvas*: only the stroke being drawn, on a `desynchronized` low-latency context.
4. *HTML layer*: blocks, text and preview chrome (the ✓/✗ pills). A single container with a CSS
   `transform` follows the camera, so React re-renders only when content changes, not on every pan frame.
5. *SVG overlay*: lasso path, selection box and handles.

PDF pages and images come from a pluggable `RasterProvider` (dependency inversion): the canvas asks
for a bitmap of an element at a scale, and the PDF feature supplies it. The canvas never imports pdf.js.

**Input** (`engine/input`). A `PointerRouter` classifies every pointer:
- `pen`: draws with the active tool. The eraser end or barrel button (`buttons & 32`) switches to the eraser.
- `touch`: if a pen has been seen ("pen mode", palm rejection) or finger drawing is off, one or two
  fingers pan and pinch-zoom. Otherwise one finger draws. Two- and three-finger taps mean undo and redo.
- `mouse`: left button uses the active tool, middle button or space+drag pans, the wheel pans,
  and ctrl/⌘ + wheel or a trackpad pinch zooms.
- Coalesced events (`getCoalescedEvents`) give full-resolution ink; predicted events reduce latency.

**Tools** (Strategy pattern, `tools/`). Each tool implements one interface
(`onPointerDown / Move / Up / Cancel`, cursor) and turns pointer input into previews and commands:
`PenTool`, `HighlighterTool`, `EraserTool` (hit-tests strokes along the eraser path), `LassoTool`
(free-form polygon selection, then move), `HandTool`, `TextTool`.

**Layout intelligence** (`layout/`, pure functions with unit tests):
- `clusterStrokes(strokes)` groups nearby strokes into *ink regions* (`ink-1`, `ink-2`, … in reading
  order). These are what the AI "sees" as addressable things.
- `findPlacement({ anchor, size, obstacles, preferred, viewport })` returns a top-left position for
  new content. It tries the preferred side first, then the others, sliding along each side at
  increasing distances. It rejects any candidate that overlaps an obstacle (inflated by a gap) and
  prefers positions inside the viewport. This is how AI output lands *near* the work it belongs to
  without ever covering it. The AI picks the side; this algorithm guarantees the geometry.

**Snapshots** (`snapshot/`). `renderSnapshot(region, { maxSidePx })` renders paper, ink, PDF pages
and images to an offscreen canvas, and draws blocks as labeled outlines (their text goes to the AI
separately). The longest side is capped at 1568 px, a good size for Claude's vision.

**Public API** (`features/canvas/index.ts`):

```ts
CanvasView                     // props: documentId, store, initialCamera, onCameraChange,
                               //        renderPreviewActions(proposalId), onAskAboutSelection(screenRect)
createSceneStore, SceneStore, SceneState
AddElementsCommand             // new AddElementsCommand(elements, label?)
RemoveElementsCommand          // RemoveElementsCommand.fromScene(scene, ids, label?)
UpdateElementsCommand          // UpdateElementsCommand.fromScene(scene, updatedElements, label?)
BatchCommand                   // new BatchCommand(commands, label)
findPlacement, PlacementRequest
clusterStrokes, InkCluster     // { id: 'ink-N', elementIds, bounds }
registerRasterProvider, RasterProvider
...model/types, ...model/geometry, ...api (CanvasHandle, PreviewItem, CanvasSnapshot, getCanvas)
```

Each mounted `CanvasView` registers a `CanvasHandle` (see `api.ts`) in a small registry keyed by
document id. The AI feature uses it to read the scene, take snapshots, set previews, execute
commands and reveal output.

### 3.2 Blocks (`features/blocks`)

Renders `BlockElement` data as HTML:
- `markdown`: `react-markdown` + `remark-gfm` (tables) + `remark-math` / `rehype-katex` (math).
- `graph`: SVG node-link diagram with deterministic layouts (circle, layered, grid, force).
- `plot`: SVG line plot of pre-sampled series with axes and labels.

`measureBlock(data, width)` renders a block offscreen to learn its height, which the placement
algorithm needs before it can place AI output. Public API: `BlockView({ element, ghost? })`,
`measureBlock`, `BLOCK_WIDTHS` (`narrow` 280, `medium` 420, `wide` 640 world units).

### 3.3 AI assistant (`features/ai`)

```
User instruction ─▶ buildCanvasContext ─▶ streamAgentRun (POST + SSE) ─▶ AgentEvents
                      │ focus = selection or viewport     ├─ message.delta → thread
                      │ snapshot (≤1568 px)              ├─ activity      → activity log
                      │ regions: ink clusters, blocks,   └─ proposal      → materialize → preview
                      │          text, PDF pages (pixels)                     │
                      └─ mapping: pixels ↔ world (stays client-side)          ▼
                                                              ✓ accept → execute(AddElements…)
                                                              ✗ reject → drop the preview
```

- **Context builder**: picks the focus (lasso selection, padded, else the viewport), takes a
  snapshot, and lists regions in *snapshot pixel* coordinates. Ink clusters get ids `ink-N`;
  blocks and text use their element ids and include their source text. The pixel↔world mapping
  never leaves the client, so the server reasons purely in image space.
- **Agent client**: `fetch` with a streaming body and a small SSE parser (`EventSource` cannot POST).
  It sends the Supabase access token when signed in, plus the user's own provider key when they
  connected one. Runs are abortable (a Stop button).
- **Proposal materializer**: turns each `CanvasProposal` into `PreviewItem` elements. `write`,
  `graph` and `plot` become `BlockElement`s: their width comes from the width hint, their height
  from `measureBlock`, and their position from `findPlacement` (anchor = the referenced region,
  obstacles = everything in the scene plus earlier previews). `annotate` becomes an
  `AnnotationElement` over the target. `edit` replaces a block's content. `erase` marks elements
  for removal.
- **Assistant store**: threads per document, run state, pending proposals, auto-accept setting.
  Accepting executes a command on the canvas (undoable). Accept all is one `BatchCommand`.
- **Credentials ("bring your own AI")**: "Connect OpenRouter" uses OpenRouter's OAuth PKCE flow to
  get a key owned and paid for by the user. "Paste a key" (OpenRouter or Anthropic) is the manual
  alternative. Keys are **never written to browser storage**, as OpenRouter's rules require:
  - Signed-in users send the key once to `PUT /api/credentials/{provider}`. The backend encrypts it
    with a server-only secret and stores the ciphertext in Supabase. Their runs then use it automatically.
  - Guests keep the key in tab memory only and send it with each run (`X-InnKI-Provider`,
    `X-InnKI-Api-Key`). The backend uses it for that request and forgets it.

### 3.4 Workspace (`features/workspace`)

- `workspaceStore`: folders, document metadata, editor groups (`[{ id, tabs: docId[], activeTab }]`,
  1 or 2 groups), the focused group, sidebar and AI panel visibility.
- **Document sessions**: opening a document loads its content through the repository and creates a
  scene store. It hydrates the AI thread and restores the camera. Changes are autosaved, debounced
  (~1.5 s) and flushed on tab close or page hide. Each document has exactly one session, even when
  it is shown in both groups.
- **Editor pane**: composes `CanvasView` with AI chrome (`renderPreviewActions` → ✓/✗ pills,
  `onAskAboutSelection` → inline ask popover).
- Layout: resizable sidebar | editor groups | AI panel. Below ~1024 px wide, the sidebar and AI
  panel become overlay drawers.

### 3.5 Persistence (`services/persistence`)

Repository pattern (`types.ts`): `WorkspaceRepository` (folders, documents, content) and `AssetStore`
(binary files).
- `Local*` implementations use IndexedDB via `idb` and are used for guests.
- `Supabase*` implementations use `@supabase/supabase-js`, with RLS-protected tables and Storage,
  and are used when signed in.
- `getRepositories()` returns the active pair for the current auth state. On first sign-in, the user
  is offered a one-shot import of local documents.

### 3.6 PDF (`features/pdf`)

`importPdf(file)` stores the file in the `AssetStore`, reads the page sizes with pdf.js, and creates
a document whose scene contains locked `pdf-page` elements stacked vertically. A `RasterProvider`
renders pages on demand at the current zoom (cached, cancelled when offscreen) and decodes `image`
assets. `extractPdfText(scene, worldRect)` gives the AI the text of the pages in view.

---

## 4. The AI agent

### 4.1 Request lifecycle

1. The client sends `AgentRunRequest`: instruction, mode (`agent` or `ask`), model, recent thread,
   and `CanvasContext` (snapshot + regions + optional PDF text).
2. `POST /api/agent/runs` validates the request, resolves the caller (Supabase JWT or guest),
   applies rate limits, picks the provider route, and streams the `AgentRunner` output as SSE.
3. `AgentRunner` runs a bounded tool-use loop (max ~8 steps):
   - It calls the model with the system prompt, the multimodal user message (snapshot image +
     region list + instruction) and the tool specs for the mode.
   - It streams text deltas as `message.delta`.
   - For each tool call, it validates the arguments (Pydantic). Invalid calls get an error result,
     so the model can repair them. Valid calls are executed:
     - Canvas tools (`write_on_canvas`, `draw_graph`, `plot_function`, `annotate`, `edit_block`,
       `erase`) emit a `proposal` event and tell the model "proposed, pending user approval".
     - `compute` runs exact math in the sandbox and returns the result to the model.
     - Each execution emits `activity` events, which become the progress rows in the panel.
   - It stops when the model stops calling tools, then emits `run.completed` with usage.
4. The client materializes proposals into ghosts. The user accepts or rejects them.

### 4.2 Tools exposed to the model

| Tool | Purpose | Result |
|---|---|---|
| `write_on_canvas` | Markdown + LaTeX block (lists, tables, derivations) next to an anchor | proposal `write` |
| `draw_graph` | Node-link diagram (nodes, edges, directed, layout) | proposal `graph` |
| `plot_function` | Sampled plot of expressions in x over a range (sampled by the sandbox) | proposal `plot` |
| `annotate` | Circle, underline, arrow, highlight, check or cross on a region, with a short note | proposal `annotate` |
| `edit_block` | Replace the content of an existing block | proposal `edit` |
| `erase` | Remove regions (only when asked) | proposal `erase` |
| `compute` | Exact evaluation: SymPy algebra/calculus/matrices, combinatorics, sequences | text result to the model |

In `ask` mode only `compute` is available, and the answer goes to the chat.

### 4.3 Prompting principles (`agent/prompts.py`)

- Read the handwriting carefully. Restate the interpretation in the block title
  (e.g. "Subsets of S = {1, 2, 3, 4}"), so misreads are visible at a glance.
- Use `compute` for anything exact beyond trivial arithmetic: enumerations, symbolic
  simplification, matrix operations, sequences.
- Write on the canvas, not in the chat. In agent mode, the chat reply is one short sentence unless
  the user asked a question. Questions get chat answers.
- Format for paper: KaTeX math, tables for matrices and value tables, compact lists. No filler prose.
- Anchor to the region the result belongs to. Choose the side by shape: tall results go `right`,
  wide tables go `below`. Never place output over existing content (the client guarantees this,
  but the model should still pick sensibly).
- One block per distinct result. Prefer `edit_block` over writing a duplicate block.

### 4.4 Providers and fallback (`llm/`)

- `LLMProvider` protocol (Strategy): `stream(model, system, messages, tools, max_tokens)` → text
  deltas plus a final turn (text, tool calls, usage). Provider-neutral message types live in
  `llm/types.py`. Adapters translate them (Adapter pattern):
  - `AnthropicProvider`: the official `anthropic` SDK, against the Anthropic API or an
    Anthropic-compatible endpoint.
  - `OpenAICompatibleProvider`: the `openai` SDK, against any OpenAI-compatible endpoint
    (OpenRouter, Groq, …).
- **Model catalog** (`llm/catalog.py`): public model ids (e.g. `claude-opus-5-5`) map to an ordered
  list of *routes* (provider + provider-specific model name). `auto` maps to the best available model.
- **FallbackChain** (Chain of Responsibility): tries routes in order. It skips providers without
  credentials, and falls through on rate limits, missing credit, auth or upstream errors that
  happen *before* any output was streamed. Once streaming has started, an error fails the run;
  the chain never silently switches models mid-answer.
- **User keys**: when the caller has a key (stored encrypted for signed-in users, or sent in
  headers by guests), routes using that key are tried first. User keys are never logged.
- **Credential storage** (`credentials/`): keys are encrypted with Fernet (`CREDENTIALS_ENCRYPTION_KEY`,
  a Railway secret). They are stored in the `provider_credentials` table *through PostgREST using the
  caller's own JWT*, so RLS still applies and the backend needs no Supabase service-role key.
  The browser can see that a row exists but cannot decrypt it.

Default routing: Claude Opus 5.6 (low effort, for scratchpad latency) → Claude Haiku 5.5 → free
vision models (OpenRouter `:free`, Groq) so the app keeps working without paid credits. Claude
runs through the official `anthropic` SDK, either against the Anthropic API or against OpenRouter's
Anthropic-compatible endpoint (`https://openrouter.ai/api`, Bearer auth).

### 4.5 Compute sandbox (`sandbox/`)

The model can't run arbitrary Python on our server. `compute` accepts one *expression* in a
Python/SymPy subset:
- The source is parsed with `ast`. Only an allowlist of node types passes: literals, names, calls
  to allowlisted functions, arithmetic, comparisons, comprehensions, lambdas, subscripts. **Attribute
  access is banned**, which closes the dunder escape routes.
- Names resolve only against a curated namespace: SymPy functions (`simplify`, `expand`, `factor`,
  `solve`, `diff`, `integrate`, `limit`, `series`, `Matrix`, `det`, `inverse`, `rref`, `eigenvals`,
  …), safe builtins (`range`, `len`, `sum`, `sorted`, …) and helpers (`powerset`, `combinations`,
  `permutations`, `cartesian`, `iterate`, `compose`).
- Evaluation runs in a child process with a wall-clock timeout and a memory limit. The output is a
  plain string plus LaTeX, size-capped.

### 4.6 Security and limits

- CORS allows only the app's origins.
- Request bodies are size-capped, and snapshots are capped in pixels and bytes.
- Rate limiting (token bucket) per user id, or per IP for guests. Limits are configurable.
- JWTs are verified against Supabase JWKS (asymmetric keys). An invalid token returns 401; no token
  means guest.
- No document data is stored server-side. Prompts and snapshots are not logged.

---

## 5. Backend layout

```
backend/
├─ app/
│  ├─ main.py               create_app(): composition root (settings, providers, routers, CORS)
│  ├─ core/                 config (pydantic-settings), auth (JWKS), rate_limit, errors, logging
│  ├─ api/                  deps.py + routes/: health, models, agent (thin: validate → service)
│  ├─ agent/                protocol.py (wire contract), runner.py (loop), prompts.py, context.py,
│  │                        tools/ (base, registry, canvas, compute)
│  ├─ llm/                  types, base (protocol), anthropic_provider, openai_provider, chain, catalog
│  ├─ credentials/          Fernet encryption + Supabase PostgREST store (as the calling user)
│  └─ sandbox/              evaluator (AST allowlist), runner (child process, timeout, memory)
├─ tests/                   pytest: protocol, sandbox, tools, runner (fake provider), routes
├─ requirements.txt         pinned runtime deps
├─ Dockerfile / railway.json
└─ .env.example
```

Layering rule: `api` → `agent` → `llm` / `sandbox`. Routes contain no business logic. `agent` doesn't
know about HTTP. `llm` and `sandbox` don't know about the agent.

---

## 6. Data model (Supabase)

```sql
folders   (id uuid pk, owner_id uuid → auth.users, parent_id uuid → folders (cascade),
           name text, created_at, updated_at)
documents (id uuid pk, owner_id uuid → auth.users, folder_id uuid → folders (cascade),
           kind text check (kind in ('draft','pdf')), title text,
           content jsonb,            -- DocumentContent: { scene, camera, thread }
           asset_id text, page_count int, created_at, updated_at)
provider_credentials (owner_id uuid → auth.users, provider text check in ('openrouter','anthropic'),
           ciphertext text,          -- Fernet token; only the backend holds the key
           updated_at, primary key (owner_id, provider))
```

- RLS on all tables: `owner_id = auth.uid()` for select, insert, update and delete. `owner_id`
  defaults to `auth.uid()`.
- Storage bucket `assets` (private). Objects live under `<user id>/<asset id>`, and policies allow
  access only to the owner's prefix.
- `updated_at` is maintained by trigger.

---

## 7. Design patterns index

| Pattern | Where | Why |
|---|---|---|
| Command | `canvas/commands` | Uniform undo/redo for drawing, edits and accepted AI changes |
| Strategy | `canvas/tools`, `llm/*_provider.py`, `agent/tools` | Swap behavior behind one interface |
| Chain of Responsibility | `llm/chain.py` | Ordered provider fallback |
| Adapter | `llm/anthropic_provider.py`, `llm/openai_provider.py` | Translate neutral messages to each API |
| Repository | `services/persistence` | Local vs cloud storage behind one interface |
| Factory | `createSceneStore`, `create_app`, provider construction | Build configured objects in one place |
| Registry | canvas handles, raster providers, agent tool registry | Look up implementations by key |
| Observer | zustand stores, canvas `subscribe` | Decoupled change notification |
| Dependency inversion | `RasterProvider` | The canvas renders PDFs without depending on pdf.js |

---

## 8. Configuration and deployment

| Piece | Where | Config |
|---|---|---|
| Frontend | GitHub Pages (Actions), base path `/InnKI/` | `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| Backend | Railway (Dockerfile), `uvicorn --host 0.0.0.0 --port $PORT` | `ALLOWED_ORIGINS`, `SUPABASE_URL`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, rate limits |
| Database | Supabase project `InnKI` (eu-central-1) | migrations in `supabase/migrations` |

Secrets never live in the repo. Backend secrets are Railway variables; frontend values are public
by nature (the Supabase anon key is designed to be exposed and is protected by RLS).

## 9. Testing

- **Frontend unit** (Vitest): geometry, placement, clustering, commands/history, SSE parser,
  proposal materialization, repositories (with `fake-indexeddb`).
- **Frontend e2e** (Playwright): draw with emulated pen and touch, lasso, undo, tabs/split,
  PDF open, an AI run against a stubbed backend, accept/reject.
- **Backend** (pytest): protocol round-trips, sandbox allowlist and escape attempts, tools, the
  runner loop with a scripted fake provider, the fallback chain, routes (SSE framing, auth, limits).
