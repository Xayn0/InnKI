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
│  ├─ src/
│  │  ├─ app/                    Composition of the features, one-time setup, app updates
│  │  ├─ config/env.ts           Typed VITE_* config
│  │  ├─ features/
│  │  │  ├─ canvas/              Ink engine: model, commands, store, renderer, input, tools, layout
│  │  │  ├─ blocks/              Rich blocks (Markdown + KaTeX, graph, plot) and measuring them
│  │  │  ├─ ai/                  Assistant panel, agent client (SSE), context builder, proposals
│  │  │  ├─ workspace/           Explorer, tabs, editor groups, sessions, autosave, settings
│  │  │  ├─ pdf/                 pdf.js import, page rasterizing, text extraction
│  │  │  └─ auth/                Supabase auth state + UI
│  │  ├─ services/persistence/   Repository interfaces + IndexedDB and Supabase implementations
│  │  ├─ shared/ui/              Design-system primitives (Button, IconButton, Dialog, Menu, ...)
│  │  ├─ shared/lib/             Small generic helpers (cn, assertNever, shortcuts, ...)
│  │  └─ styles/globals.css      Design tokens (light/dark) → Tailwind theme
│  ├─ e2e/                       Playwright tests against the production build
│  ├─ pwa.config.ts              Manifest and service worker
│  └─ csp.config.ts              Content-Security-Policy of the production build
├─ backend/                      FastAPI app (see §5)
├─ supabase/                     SQL migrations + config (see §6)
├─ docs/                         PRODUCT.md, ARCHITECTURE.md, DEPLOYMENT.md
└─ .github/workflows/            CI + GitHub Pages deploy
```

**Where to start reading**

| To change | Start at |
|---|---|
| How the pen, fingers or a tool behave | `features/canvas/engine/input/`, `features/canvas/tools/` |
| How something is drawn | `features/canvas/engine/Renderer.ts` for ink, `features/blocks/components/` for AI content |
| Where AI output lands | `features/ai/proposals/materializeProposal.ts`, `features/canvas/layout/findPlacement.ts` |
| What happens when the user asks something | `features/ai/run/runAssistant.ts`, then `backend/app/agent/runner.py` |
| What the AI can do and how it behaves | `backend/app/agent/tools/`, `backend/app/agent/prompts.py` |
| Which models exist and who pays | `backend/app/llm/catalog.py`, `backend/app/llm/gateway.py` |
| What is sent between app and API | `features/ai/protocol.ts` and `backend/app/agent/protocol.py`, always together |
| Commands, shortcuts and tabs | `features/workspace/actions/`, `features/workspace/model/editorLayout.ts` |
| How documents are stored | `services/persistence/types.ts`, then `local/` or `supabase/` next to it |

**Feature boundaries.** A feature exposes its public API from `features/<name>/index.ts`. Other
features import only from that index, never from internal files. The exceptions are pure files
without dependencies of their own: `features/canvas/model/types.ts`, `features/canvas/model/geometry.ts`
and `features/ai/protocol.ts`. The blocks and PDF features need the first two, because the canvas
index imports blocks and would close an import cycle.

Composition happens at the edges. The workspace's editor pane mounts a `CanvasView` and passes in AI
components through render props, which keeps the canvas free of any AI imports. `app/App.tsx` puts the
workspace next to the import offer of the auth feature, and `app/boot.ts` connects what has to be
connected once: raster providers, theme, OpenRouter callback and service worker.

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

The camera is view state, not content. It lives in a `viewStore` per mounted view, together with the
gesture in progress, and is never part of undo. Two views of one document therefore share the scene
but look at different places. Tool settings (active tool, pen color and size, finger-drawing toggle)
live in a global `toolStore`.

**Rendering** (`engine/`). Layered, back to front:
1. *Backdrop canvas*: the paper pattern (dots, grid or lines), PDF pages and images.
2. *HTML layer*: blocks, typed text and the notes of AI marks. A single container with a CSS
   `transform` follows the camera, so React re-renders only when content changes, not on every pan frame.
3. *Ink canvas*: highlighter, ink and AI marks. It is above the HTML, so that ink drawn on a block is
   not hidden behind it.
4. *Live canvas*: only the stroke being drawn. It must not use the `desynchronized` hint: Android phones and
   Windows laptops have then shown the layer as a solid sheet that hides everything below it.
5. *SVG overlay*: lasso path and selection box.
6. *Controls*: toolbar, selection toolbar, text editor, and the ✓/✗ pills of pending proposals. They
   keep their size at every zoom.

Strokes become outlines with `perfect-freehand` and are cached as `Path2D` per points array, so moved
and duplicated strokes reuse their path. Redraws are batched to one `requestAnimationFrame`. Panning
scrolls the pixels that are already there and paints only the strip that came into view, an edit
repaints only the area it changed, and pinching a dense page stretches the bitmap and sharpens it
once the fingers rest.

PDF pages and images come from a pluggable `RasterProvider` (dependency inversion): the canvas asks
for a bitmap of an element at a scale, and the PDF feature supplies it. At high zoom, where a bitmap
of the whole page would be too large, the provider adds sharper details of the visible part. The
canvas never imports pdf.js.

**Input** (`engine/input`). A `PointerRouter` classifies every pointer:
- What the user has written is never thrown away. A stroke that the system interrupts
  (`pointercancel`, common on tablets) is kept as far as it got.
- `pen`: draws with the active tool. The eraser end or button erases, also when it is
  pressed in the middle of a stroke. Browsers do not recognize the eraser button of some pens (XP-Pen);
  it shows as a contact without any pressure while the pen still hovers, and is taken for an eraser
  once the pen has shown that it can report pressure. The side button draws a lasso, and so does the right mouse
  button, which is how some drivers report it. A selection can be dragged with any drawing tool.
- `touch`: one finger draws if finger drawing is on, and pans if it is off. The first contact of a pen
  switches it off once; the user can turn it back on. Two fingers pan and pinch-zoom, unless the
  first has already started to write: then the second is the resting hand and is ignored. Two- and
  three-finger taps mean undo and redo, but not within a second of writing. While a pen is near,
  every touch is ignored as a resting hand (palm rejection).
- `mouse`: left button uses the active tool, middle button or space+drag pans, the wheel pans,
  and ctrl/⌘ + wheel or a trackpad pinch zooms.
- Coalesced events (`getCoalescedEvents`) give full-resolution ink. Predicted events are
  not used: in fast handwriting they are wrong at every turn and flicker around the tip.

**Tools** (Strategy pattern, `tools/`). Each tool implements one interface
(`onPointerDown / Move / Up / Cancel`, cursor) and turns pointer input into previews and commands:
`PenTool`, `HighlighterTool`, `EraserTool` (hit-tests strokes along the eraser path), `LassoTool`
(free-form polygon selection, then move), `HandTool`, `TextTool`.

**Layout intelligence** (`layout/`, pure functions with unit tests):
- `clusterStrokes(strokes)` groups nearby strokes into *ink regions* (`ink-1`, `ink-2`, … in reading
  order). These are what the AI "sees" as addressable things. It compares only strokes at a similar
  height, because it runs over the whole document for every question.
- `findPlacement({ anchor, size, obstacles, preferred, viewport })` returns a top-left position for
  new content. It tries the preferred side first, then the others, sliding along each side at
  increasing distances. It rejects any candidate that overlaps an obstacle (inflated by a gap), and
  gives up the preferred side when the content would be cut off there. This is how AI output lands
  *near* the work it belongs to without ever covering it. The AI picks the side; this algorithm
  guarantees the geometry.

**Where a document opens** (`model/homeCamera.ts`). A saved camera is restored. Otherwise a draft shows
all of its content, and a PDF the top of its first page at the width of the pane. A draft that is one
long column, such as a summary by the AI, also starts at its top instead of being zoomed out. A PDF at
page width stays at page width when its pane is resized, for example by opening the assistant.

**Snapshots** (`snapshot/`). `renderSnapshot(region, { maxSidePx })` renders ink, PDF pages and images to
an offscreen canvas, always as dark ink on plain white: legible for the model, whatever the theme.
Blocks become outlines labeled with their id (their text goes to the AI separately), typed text is
drawn as its source. The longest side is capped at 1568 px, a good size for Claude's vision. The
outlines of strokes that were never on screen are computed in short slices, so that the pen keeps working.

**Validation** (`model/validation.ts`). Canvas data from outside the running app, which means the
clipboard and stored documents, is checked element by element. Broken elements are dropped, so that one
of them cannot keep a document from opening. A field added to an element later has to be optional there.

**Public API** (`features/canvas/index.ts`). The main parts are `CanvasView`, `createSceneStore`, the
commands, `findPlacement`, `clusterStrokes`, `registerRasterProvider` and `getCanvas`.

Each mounted `CanvasView` registers a `CanvasHandle` (see `api.ts`) in a small registry keyed by
document id. The AI feature uses it to read the scene, take snapshots, set previews, execute
commands and reveal output. When a document is open in both editor groups, the view used last answers.

### 3.2 Blocks (`features/blocks`)

Renders `BlockElement` data as HTML:
- `markdown`: `react-markdown` + `remark-gfm` (tables) + `remark-math`, with formulas rendered by KaTeX
  directly. (`rehype-katex` bundles an older KaTeX that does not match our stylesheet.) Safe
  `\textcolor{color}{text}` spans (`remarkColorSpans`) pass through the shared allowlist in
  `shared/lib/inkColor.ts` so both typed blocks and handwriting support colored text without enabling
  raw HTML. The text comes from a model, so raw HTML is shown as text and images are never loaded.
- `graph`: SVG node-link diagram with deterministic layouts (circle, layered, grid, force).
- `plot`: SVG line plot of pre-sampled series with axes and labels.

`sizeBlock(data, widthHint)` renders a block offscreen to find a width that fits its content, and the
height that goes with it. The placement algorithm needs the size before it can place AI output.

The Markdown and math renderers are a third of the app's code, so they are a separate chunk
(`richText/`), loaded with `loadRichText()`. Measuring a block and opening a document that contains
typed content wait for it. If it cannot be loaded, the source text is shown.

### 3.3 AI assistant (`features/ai`)

```
User instruction ─▶ buildRunContext ─▶ streamAgentRun (POST + SSE) ─▶ AgentEvents
                      │ focus = selection or viewport     ├─ message.delta → thread
                      │ 1 + up to 5 images (≤1568 px)    ├─ activity      → activity log
                      │ regions: ink clusters, blocks,   └─ proposal      → materialize → preview
                      │          text, PDF pages (pixels)                     │
                      └─ mapping: pixels ↔ world (stays client-side)          ▼
                                                              ✓ accept → execute(AddElements…)
                                                                         or create a document
                                                              ✗ reject → drop the preview
```

- **Context builder** (`context/`): the AI gets to read the whole document. `findRegions` lists what is
  on it: strokes sharing a `groupId` (such as an accepted AI handwritten result) stay together as one
  `ink-N` region, while ungrouped strokes are clustered via `clusterStrokes`; blocks and text use their
  element ids and include their source text. `planImages` (pure) decides on the pictures:
  - The first one is what the user means: the lasso selection with its surroundings, else what is on
    screen, else the nearest work. Writing that the edge of the screen cuts off is completed.
  - Up to five more follow the rest of the content, in reading order. Empty paper is left out, and no
    region is divided between two of them.
  - How much paper fits into one picture depends on the size of the writing, so that every letter keeps
    at least 14 px. A document that does not fit is shown from the user's position outwards, and the
    request says that it is not complete. The same happens when rendering takes longer than 4 seconds.
  - Each region belongs to one image and is described in the pixels of that image. The pixel↔world
    mappings never leave the client, so the server reasons purely in image space.
- **Agent client**: `fetch` with a streaming body and a small SSE parser (`EventSource` cannot POST).
  It sends the Supabase access token when signed in, plus the user's own provider key when they
  connected one. Runs are abortable (a Stop button).
- **Proposal materializer**: turns each `CanvasProposal` into a pending change. `write`, `graph` and
  `plot` become `BlockElement`s (or grouped strokes when written by hand): their size comes from
  `sizeBlock` or `writeByHand`, and their position from `findPosition` / `findPlacement` (anchor = the
  referenced region, obstacles = everything in the scene plus earlier ghosts). When `placement` is
  `'inside'`, `resolveContainer` + `innerBoxOf` find the empty interior of a hand-drawn box, circle or
  blank area and `composeResult` wraps/scales the result to fit inside it. `annotate` becomes an
  `AnnotationElement` over the target. `edit` replaces a block's content. `erase` marks elements for
  removal. `replace` puts a block or handwritten result in the place of its originals, which are often
  handwriting, refitting inside an enclosing drawn frame via `enclosingInterior` + `placeInside`, or
  as close as possible when it needs more room and would cover other work. A button switches between
  the two for comparison, and accepting is one undo step. `move` moves pending
  proposals directly without duplicating them, or moves accepted elements (scaling strokes down
  proportionally if needed to fit `'inside'`, preserving pressure and `groupId`) using synthetic
  `#move` ghost ids so preview rendering never collides with faded originals; accepting is one
  `UpdateElementsCommand`.
- **New documents**: a `document` proposal has no place on the canvas. It waits among the pending changes
  and is shown as a card in the thread. Documents belong to the workspace, so the workspace registers the
  function that creates one with `setDocumentCreator` when the app starts (dependency inversion). It is
  called from the card, from "Accept all" and by auto-accept, also while no panel is open.
- **Runs** (`run/`) belong to a document, not to a component: a run goes on while the panel is closed
  or another tab is in front. A result that lands off screen is brought into view, unless the user is
  writing at that moment; then a toast offers to show it.
- **Pending changes** (`run/pendingChanges.ts`) are kept apart from the scene and drawn as ghosts. They
  are worked out again whenever the scene changes, so a mark follows ink that was moved. Accepting
  executes a command on the canvas (undoable). Accept all is one `BatchCommand`.
- **Stores**: `assistantStore` holds the thread, pending changes and unsent text of each document.
  Preferences (model, mode, auto-accept) are remembered in the browser. Auto-accept covers new content
  and new documents. Edits, replacements and erasures always wait for the user, because a text in a PDF
  could talk the model into them. Of a thread, only the text of finished exchanges is saved with the
  document; pending changes are gone after a reload.
- **Credentials ("bring your own AI")**: "Connect OpenRouter" uses OpenRouter's OAuth PKCE flow to
  get a key owned and paid for by the user. "Paste a key" (OpenRouter or Anthropic) is the manual
  alternative. Keys are **never written to browser storage**, as OpenRouter's rules require:
  - Signed-in users send the key once to `PUT /api/credentials/{provider}`. The backend encrypts it
    with a server-only secret and stores the ciphertext in Supabase. Their runs then use it automatically.
  - Guests keep the key in tab memory only and send it with each run (`X-InnKI-Provider`,
    `X-InnKI-Api-Key`). The backend uses it for that request and forgets it.

### 3.4 Workspace (`features/workspace`)

State is split by how it changes and how long it lives (`state/`):

| Store | Holds | Kept |
|---|---|---|
| `libraryStore` | folders and document metadata, mirrored from the active repository | in the repository |
| `editorStore` | one or two editor groups with their tabs, and the focused group | in the browser, per guest/account |
| `panelStore` | which side panels are open, their widths, expanded folders | in the browser |
| `themeStore` | light, dark or system | in the browser |
| `uiStore`, `tabDragStore` | the open dialog, renaming, a tab being dragged | not at all |
| `sessionStore` (`sessions/`) | the open document sessions and their save status | not at all |

- **Document sessions**: opening a document loads its content through the repository and creates a
  scene store. It hydrates the AI thread and restores the camera. Each document has exactly one
  session, even when it is shown in both groups, and it saves to the repository it was loaded from.
- **Autosave** (`sessions/Autosave.ts`): changes are saved after a short pause (0.4 s in the browser,
  1.5 s to an account), at least every 10 s, and when the page is hidden or the tab closes. Saves never
  overlap, and failed ones are retried. Closing the page with unsaved changes asks first.
- **Changes from elsewhere**: the lists are refreshed when the user returns to the app. A document that
  was deleted in another window or on another device is closed, and what was on screen can be kept as a
  new draft. The content of an open document is not refreshed.
- **Switching between guest and account** (`lifecycle/`): the open documents are saved to where they came
  from, then everything is loaded from the new repositories.
- **Actions** (`actions/workspaceActions.ts`): one registry of commands feeds the keyboard shortcuts, the
  command palette and the list of shortcuts in the settings.
- **Focused group**: in a split, the assistant works on the document that was used last, which a line on
  its tab shows. Only a document and its tab move the focus, not the other buttons in the header.
- **Editor pane**: composes `CanvasView` with AI chrome (`renderPreviewActions` → ✓/✗ pills,
  `onAskAboutSelection` → inline ask popover).
- **Layout**: resizable sidebar | editor groups | AI panel. Below 1280 px, only one of the two panels is
  open at a time. Below 1024 px, they become drawers and one editor group is shown. The canvas makes room
  for the open assistant, except on phones, where the assistant steps aside as soon as a result is on the
  canvas.
- **On-screen keyboard**: the app stays above it. Android makes the page smaller (`interactive-widget` in
  `index.html`). Safari does not, so there `shared/lib/followVisibleViewport.ts` measures the free part of
  the screen, and the layout uses it through `--visible-top` and `--visible-height`.
- **The assistant's documents** (`actions/createProposedDraft.ts`) become drafts in the folder of the
  document the user asked about, one section below the other, written by hand or as blocks according to
  `style` (falling back to a block if handwriting produces no strokes). A draft that the user accepts
  opens in a tab; one that auto-accept creates is announced in a toast, because the user may be writing.

### 3.5 Persistence (`services/persistence`)

Repository pattern (`types.ts`): `WorkspaceRepository` (folders, documents, content) and `AssetStore`
(binary files).
- `Local*` implementations use IndexedDB via `idb` and are used for guests.
- `Supabase*` implementations use `@supabase/supabase-js`, with RLS-protected tables and Storage,
  and are used when signed in.
- `getRepositories()` returns the active pair, and `subscribeToRepositories` tells when it changes. The
  auth feature switches it with `connectAccount` and `disconnectAccount`, so that this layer does not
  depend on any feature.
- **No lost updates** (`lib/ContentSync.ts`): both implementations save through it. Writes are
  conditional on the stored version. If another tab or device saved in between, the changes are merged
  per element and chat message (`lib/mergeContent.ts`); where both changed the same one, the later save
  wins.
- **Import**: after sign-in, the user is offered to move the documents of this device into the account.
  Only documents with work of their own count, not the untouched example. The offer comes back when new
  ones were created. A local copy is deleted only once the account has it.
- **Limits**: signed-in users need a connection to open a document that is not open yet, because cloud
  documents are not cached on the device. How much an account can store is limited in the database, see
  [supabase/README.md](../supabase/README.md).

### 3.6 PDF (`features/pdf`)

`importPdf(file, assets)` reads the page sizes with pdf.js, stores the file in the `AssetStore`, and
returns a scene of locked `pdf-page` elements stacked vertically, from which the workspace creates the
document. A file that cannot be read is refused with a reason and never stored.

A `RasterProvider` renders pages on demand at the current zoom and decodes `image` assets. It returns
the best bitmap it has at once and renders a sharper one in the background. Bitmaps are kept in a cache
with a fixed memory budget, and renders of pages that scrolled away are cancelled. pdf.js is loaded on
first use and parses and paints in workers, so a complex page never blocks the pen.

`extractPdfText(scene, worldRect)` gives the AI the text of the pages in view. For formulas the AI
relies on the image, because extracted math loses its layout.

### 3.7 Offline use and updates (`pwa.config.ts`, `app/offerUpdates.ts`)

InnKI is a PWA. A service worker (generated by `vite-plugin-pwa`) downloads the app shell up front, so
the app starts without a network, and guests can keep working. pdf.js, its resources and the math fonts
are kept from their first use on. Calls to our API and to Supabase match no caching rule, so they always
go to the network. A new version is downloaded in the background and offered with a toast. The app never
reloads by itself, because someone may be drawing.

---

## 4. The AI agent

### 4.1 Request lifecycle

1. The client sends `AgentRunRequest`: protocol version, instruction, mode (`agent` or `ask`, which the
   app calls "Write" and "Ask"), model, answer style (by hand or typed), recent thread, and
   `CanvasContext`: the main snapshot (what the user looks at or selected), the scope, the regions, and
   optional PDF text. With scope `document`, up to five more snapshots show the rest. Every region names
   the image that shows it, its position is in pixels of that image, and `pending` marks results the
   user has not accepted yet.
2. `POST /api/agent/runs` resolves the caller (Supabase JWT or guest) and applies the rate limit
   before it reads the body. Then it validates the request, picks the provider routes, and streams the
   `AgentRunner` output as SSE.
3. `AgentRunner` runs a bounded tool-use loop:
   - It calls the model with the system prompt, the multimodal user message (numbered images, the
     regions of each, instruction) and the tool specs of the profile (4.2).
   - It streams text deltas as `message.delta`.
   - For each tool call, it validates the arguments (Pydantic). Invalid calls get an error result,
     so the model can repair them. Valid calls are executed:
     - Canvas tools (`write_on_canvas`, `draw_graph`, `plot_function`, `annotate`, `edit_block`,
       `erase`, `redo_results`, `replace_regions`, `create_canvas`, `move_regions`) emit a `proposal`
       event and tell the model that it was proposed.
     - `compute` runs exact math in the sandbox and returns the result to the model.
     - Each execution emits `activity` events, which become the progress rows in the panel.
   - It stops when the model makes no more tool calls, or marks its proposals as the complete
     answer. Then it emits `run.completed` with usage. If something goes wrong, the last event is
     `run.failed` with a message for the user.
   - While a model is busy, a waiting row (`waiting-<step>`) says so. It can arrive before
     `run.started`.
   - `RunLimits` bounds a run. After 8 steps or 5 minutes it fails with a message, and what it already
     did is kept. Beyond 12 tool calls in one turn, or 20 seconds of calculating in total, further
     calls get an error result and the model finishes with what it has.
4. The client materializes proposals into ghosts. The user accepts or rejects them.

### 4.2 Tools exposed to the model

| Tool | Purpose | Result |
|---|---|---|
| `write_on_canvas` | Markdown + LaTeX block (lists, tables, derivations) next to an anchor | proposal `write` |
| `draw_graph` | Node-link diagram (nodes, edges, directed, layout) | proposal `graph` |
| `plot_function` | Sampled plot of expressions in x over a range (sampled by the sandbox) | proposal `plot` |
| `annotate` | Circle, underline, arrow, highlight, check or cross on a region, with a short note | proposal `annotate` |
| `edit_block` | Replace the content of an existing block, and its title if a new one is given | proposal `edit` |
| `erase` | Remove regions: when asked, or a pending result that is made anew | proposal `erase` |
| `redo_results` | Put a new version in the place of a pending result | proposal `replace` |
| `replace_regions` | Put a clean version in the place of what the user wrote. One call per coherent piece | proposal `replace` |
| `create_canvas` | A new draft with a title and sections, next to the current one | proposal `document` |
| `move_regions` | Move existing or pending regions to a new spot (including `'inside'` a drawn box) | proposal `move` |
| `compute` | Exact evaluation: SymPy algebra/calculus/matrices, combinatorics, sequences | text result to the model |

A **profile** (`agent/profiles.py`) decides which prompt and tools a model gets:

| Profile | For | Tools |
|---|---|---|
| `agent` | agent mode from protocol version 3 | all |
| `agent-v2` | agent mode in protocol version 2 clients, which do not understand `move` or `inside` placement | all but `move_regions` |
| `agent-basic` | agent mode in apps older than protocol version 2, which do not understand the newest proposals, and on routes with a short prompt (4.4) | all but `redo_results`, `replace_regions`, `create_canvas` and `move_regions` |
| `ask` | ask mode; the answer goes to the chat | `compute` |
| `chat` | models that cannot use tools (4.4), in both modes | none |

Every tool that writes or draws a graph has a `style`. Without it, the result gets the answer style of the
request, so the model only decides when the user asks for the other one. By hand, a result has no title, and
line breaks are kept (`tools/markdown.py`), because Markdown would join the lines. Plots are always drawn
exactly.

Tidying up must not lose anything the user wrote:
- `replace_regions` refuses PDF pages and pictures, and a region that another call of the run already
  replaced. Otherwise, accepting one proposal and rejecting the other would lose a part of it.
- The model copies mistakes as they are and reports them in a required field of the call, which the
  runner shows in the chat. As a mere rule in the prompt, Haiku never did so. Even now it reports only
  some of them, so a tidied page is not a checked one.

### 4.3 Prompts (`agent/prompts.py`)

There is one system prompt per profile, the same for every request, so that it can be cached. What depends
on the request (extent, answer style) is said in the user message (`agent/context.py`). The rules that shape the product:
- "This", "here" and "the screen" are the main image. The others are the rest of the document, used for
  requests about all of it and when the answer is not on the screen.
- By default the model sees only the visible area. If a request needs more, it does what it can and names
  the switch that shows it the rest, by the words in the app ("Visible area" and "Whole canvas", or "This
  page" and "Whole PDF"). Otherwise it does not mention it. A document too long to show completely is
  declared incomplete.
- The model can write by hand, and never says that it cannot. By hand it writes what a person would put on
  paper: short lines, no headings or bullets, a table only when the result is one.
- "No, as ...", "redo" or "shorter" changes the pending results in their place and never adds a second set.
- In a PDF, wording and numbers come from the extracted text; formulas, figures and handwriting from the image.
- The title of a block says what was read, for example "Subsets of S = {1, 2, 3, 4}", so that a
  misreading shows at a glance.
- Results that cannot be verified at a glance go through `compute`. The model never guesses.
- Results go on the canvas and are not repeated in the chat. Questions and summaries are answered in the
  chat, unless the user wants a summary on the canvas or on a new one.
- A result belongs to a region and a side of it. The model picks both; the client works out the position.
- When checking work, only the first wrong line is marked, with the right value in a short note.

After changing a prompt or a tool description, run `python -m scripts.eval_agent` in `backend/`. It lets
a real model work on drawn scenarios and scores the results, so it uses AI quota. With `--server`, it
sends them to a running API as a guest would.

### 4.4 Providers and fallback (`llm/`)

- `LLMProvider` protocol (Strategy, `llm/base.py`): `stream(request)` yields text deltas and started tool
  calls, then the finished turn (text, tool calls, usage). The neutral message types are in
  `llm/types.py`, and adapters translate them (Adapter pattern):
  - `AnthropicProvider`: the official `anthropic` SDK, against the Anthropic API or an
    Anthropic-compatible endpoint.
  - `OpenAICompatibleProvider`: the `openai` SDK, against any OpenAI-compatible endpoint. A request holds
    only the fields that every service knows, and an answer that does not follow the protocol is a failed
    call. Thoughts that a model writes into its answer (`<think>`) are left out.
- **Services** (`llm/accounts.py`): the accounts users can bring, each with its address. `custom` is any other
  service, at an address the user names (4.6).
- **Model catalog** (`llm/catalog.py`): public model ids (e.g. `claude-opus-5-6`) map to an ordered
  list of *routes* (provider + provider-specific model name). `auto` maps to the best available model.
- **ModelGateway** (`llm/gateway.py`, Factory): builds the routes a caller may use, their own keys
  first, and hands them to a chain. One chain serves one run.
- **Own models** (`llm/own_models.py`): `own:<account>:<name>` is a model of the user's account by any name.
  `GET /api/own-models/{provider}` lists what the account offers. Claude, also at OpenRouter, goes through the
  Anthropic SDK, and everything else through the OpenAI-compatible one.
- **Prompt forms**: a run has its opening (system prompt, tools, messages) in several forms, and each route
  says which one it takes. The free Groq account reads at most 7,000 tokens per minute, 2,048 of them
  per image, so it gets the short one: the main image with its regions, the `agent-basic` profile, and
  the note that the document is incomplete. The text of `agent-basic` therefore has to stay below about
  4,500 tokens with its tools.
- **Models without vision or tools**: services do not say reliably what a model can do. When one refuses the
  full request of an own model, the chain asks again without images, then without tools, then without both, and
  keeps what works for the run. The model is told what it cannot see, and the user what does not work.
- **Prompt caching** (Claude): one breakpoint after the system prompt and tools, which all runs share,
  and one at the end of the conversation, so later steps read the images from the cache. A breakpoint
  per image would not help: the chat history comes before the images, so the next run differs there.
- **Who pays**: the server's keys serve only `auto` and `free`. Every other model needs the caller's own
  key; without one, `GET /api/models` reports it as unavailable and a run says to connect an account.
- **Daily budget** (`llm/budget.py`): what all callers together spend on the server's keys is limited
  per day (`DAILY_BUDGET_USD`, UTC), counted from the prices in the catalog and the tokens used. A
  running turn counts with an estimate that includes every image.
  `MeteredProvider` wraps each paid route and refuses new runs once the budget is spent, so the chain
  moves on to the free models. The count is in memory and starts again with the process.
- **FallbackChain** (Chain of Responsibility): tries routes in order. It skips providers without
  credentials, falls through on rate limits, missing credit, auth or upstream errors, and tries busy
  routes again after a pause. The route that answers is pinned for the rest of the run, so the chain never
  switches models mid-answer. A pinned route that is busy is waited for and asked again, unless it has
  already written a part of this turn: then the run fails.
- **User keys**: when the caller has an Anthropic or OpenRouter key (stored encrypted for signed-in users,
  or sent in headers by guests), `auto` tries the routes using that key first. If it then continues on the
  server's keys, the run says so. Own models never do. User keys are never logged.
- **Credential storage** (`credentials/`): keys are encrypted with Fernet (`CREDENTIALS_ENCRYPTION_KEY`,
  a Railway secret). They are stored in the `provider_credentials` table *through PostgREST using the
  caller's own JWT*, so RLS still applies and the backend needs no Supabase service-role key.
  The browser can see that a row exists but cannot decrypt it.

Default routing (`auto`): Claude Opus 5.6 (low effort, for scratchpad latency) → Claude Haiku 5.5 → free
vision models (OpenRouter `:free`, Groq) so the app keeps working without paid credits. For guests, the
server's keys start at Haiku, because Opus costs about 40 times as much. The panel says so when a free
model answered, because those misread handwriting more often. A model that the user picked by name is
used or the run fails; it is never swapped for another one. Claude runs through the
official `anthropic` SDK, either against the Anthropic API or against OpenRouter's Anthropic-compatible
endpoint (`https://openrouter.ai/api`, Bearer auth).

### 4.5 Compute sandbox (`sandbox/`)

The model can't run arbitrary Python on our server. `compute` accepts one *expression* in a
Python/SymPy subset:
- The source is parsed with `ast` and evaluated by our own tree-walking interpreter, never with
  `eval`. Only an allowlist of node types passes: literals, names, calls to allowlisted functions,
  arithmetic, comparisons, comprehensions, lambdas, subscripts. **Attribute access is banned**, which
  closes the dunder escape routes.
- There are no strings that SymPy could parse as code. Quoted text is a symbol (`'A'`), a number (`'3'`)
  or a label that can only be displayed.
- Names resolve only against a curated namespace: SymPy functions (`simplify`, `expand`, `factor`,
  `solve`, `diff`, `integrate`, `limit`, `series`, `Matrix`, `det`, `inverse`, `rref`, `eigenvals`,
  …), safe builtins (`range`, `len`, `sum`, `sorted`, …) and helpers (`powerset`, `combinations`,
  `permutations`, `cartesian`, `iterate`, `compose`).
- Evaluation runs in one of two pre-warmed child processes with a wall-clock timeout and, on Linux, a
  memory limit of 400 MB each, which fits the 1 GB of the production service. They get no API keys in
  their environment, and on Linux the API process hides its own from them (`PR_SET_DUMPABLE`). An audit
  hook refuses generated code, sockets, subprocesses and all files except the Python files of the
  libraries and the app, and keeps its rules where code in the worker cannot replace them. The output is
  a plain string plus LaTeX. A result that is too large is an error, never a shortened list.

### 4.6 Security and limits

- **Addresses that users name** (`llm/public_http.py`): "custom" services could be used to make our server
  call into a private network (SSRF). Only https is allowed. The name is looked up once per connection, every
  address behind it has to be public, and the connection goes to exactly the address that was checked, so a
  name that changes its address does not help. TLS verifies the name. Redirects and proxies are not followed,
  compressed answers are refused, and size and time are limited. Errors never quote an answer, and a private
  name looks the same as one that does not exist.
- CORS allows only the app's origins.
- Rate limiting (token bucket) per user id, or per IP for guests. Limits are configurable. A refused
  request is never parsed.
- Only a run request may be large (12 MB for all images together). At most 8 are read at a time, each
  within 45 seconds, and one with a huge number of JSON values is refused before parsing
  (`api/run_upload.py`). Snapshots are capped in number, pixels and bytes.
- Of the chat history, the latest 60,000 characters are used. Older turns are dropped.
- JWTs are verified against Supabase JWKS (asymmetric keys). An invalid token returns 401; no token
  means guest. While Supabase cannot be reached, tokens signed with a cached key are still accepted.
- Text from the canvas, from PDFs and the document title reach the model inside tags that the system
  prompt declares to be material, not instructions.
- The API stores no document data. Prompts and snapshots are not logged.
- In the browser, a Content-Security-Policy (`csp.config.ts`) allows only the app's own scripts, and
  connections only to our API, Supabase and OpenRouter. The Supabase client ignores sessions in the page
  address, or a link could sign a visitor in to someone else's account (`auth/lib/supabaseClient.ts`).

---

## 5. Backend layout

```
backend/
├─ app/
│  ├─ main.py               create_app(): composition root (settings, services, routers, CORS)
│  ├─ core/                 config (pydantic-settings), auth (JWKS), rate_limit, errors, logging
│  ├─ api/                  deps.py (who is calling, shared services), body_limit, run_upload (reads a
│  │                        run request), error_handlers, routes/: health, models, own_models, agent,
│  │                        credentials (thin: validate → service)
│  ├─ agent/                protocol.py (wire contract), runner.py (loop), profiles.py, prompts.py,
│  │                        context.py, regions.py, failures.py, tools/ (base, registry, canvas, document,
│  │                        math, markdown)
│  ├─ llm/                  types, base (protocol), anthropic_provider, openai_provider, visible_text,
│  │                        accounts, catalog, own_models, public_http, chain, budget, gateway
│  ├─ credentials/          cipher (Fernet), store (PostgREST as the calling user), vault (both)
│  └─ sandbox/              interpreter, functions/ (allowlist), pool and worker (child processes),
│                           lockdown, limits, sampling (plots), formatting, reference
├─ scripts/                 eval_agent.py: scores real models on drawn scenarios
├─ tests/                   pytest, with a scripted model (fakes.py) instead of a real one
├─ requirements.txt         pinned runtime deps
├─ Dockerfile               Railway's own settings are listed in DEPLOYMENT.md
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
           scene_asset_ids jsonb,    -- generated from content: the files used in the scene
           asset_id text, page_count int, created_at, updated_at)
provider_credentials (owner_id uuid → auth.users, provider text check in ('openrouter', …, 'custom'),
           ciphertext text,          -- Fernet token; only the backend holds the key
           base_url text,            -- only for 'custom'; checked again whenever it is used
           updated_at, primary key (owner_id, provider))
```

- RLS on all tables: `owner_id = auth.uid()` for select, insert, update and delete. `owner_id`
  defaults to `auth.uid()`.
- The folder foreign keys include `owner_id`. Foreign key checks bypass RLS, so this is what keeps a row
  from pointing at another user's folder. A trigger rejects folder cycles.
- `scene_asset_ids` lets us find the files of a document, and check whether another one still uses them,
  without downloading every scene. Deleting a document deletes the files that nothing else uses.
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
| Factory | `createSceneStore`, `create_app`, `llm/gateway.py` | Build configured objects in one place |
| Registry | canvas handles, raster providers, workspace actions, agent tool registry | Look up implementations by key |
| Observer | zustand stores, canvas `subscribe` | Decoupled change notification |
| Dependency inversion | `RasterProvider` | The canvas renders PDFs without depending on pdf.js |

---

## 8. Configuration and deployment

The frontend runs on GitHub Pages under `/InnKI/`, the API on Railway, and the database on Supabase.
[DEPLOYMENT.md](./DEPLOYMENT.md) lists the settings and says how to deploy each part. The `.env.example`
files document the variables, which are read in `frontend/src/config/env.ts` and
`backend/app/core/config.py`.

Secrets never live in the repo. Backend secrets are Railway variables. Frontend values are public by
nature: the Supabase anon key is designed to be exposed, and RLS protects the data.

---

## 9. Testing

- **Frontend unit** (Vitest): geometry, placement, clustering, commands/history, SSE parser,
  proposal materialization, repositories (with `fake-indexeddb`), components with logic of their own.
- **Frontend e2e** (Playwright, `frontend/e2e`): drawing with an emulated pen and touch, undo, eraser,
  lasso, tabs, split view, reload, PDF, AI proposals (accept, reject, failure), inline ask, offline
  start, damaged data and the security policy. The tests run in Chromium against the production build under `/InnKI/`, with a stubbed agent
  API and without an account. `npm run e2e` builds and serves the app by itself.
- **Backend** (pytest): protocol round-trips, sandbox allowlist and escape attempts, tools, the
  runner loop with a scripted fake provider, the fallback chain, routes (SSE framing, auth, limits).
- **CI** runs all of these on every push. Not covered by any automated test: real pens and tablets, Safari,
  live Supabase and real models. `backend/scripts/eval_agent.py` checks the prompts against real models by
  hand.
