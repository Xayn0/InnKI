# InnKI architecture

This document explains how InnKI is put together: the moving parts, how data flows between them,
and the contracts that keep the modules independent. Read [PRODUCT.md](./PRODUCT.md) for *what* the
app does; this file is about *how*. Coding conventions live in [CONVENTIONS.md](CONVENTIONS.md).

> Living document: when you change a module boundary or contract, update this file in the same change.

---

## 1. System overview

```
┌───────────────────────────── Browser (PWA, GitHub Pages) ─────────────────────────────┐
│                                                                                        │
│  Dashboard ── Notebooks · Study plan and progress                                      │
│  Notebook ── Explorer · Tabs · Split editor groups · Command palette · Timer           │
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
                                                      │  Cloudflare · Requesty · Vercel │
                                                      └─────────────────────────────────┘
```

- **Frontend**: React 19 + TypeScript (strict) + Vite + Tailwind v4, deployed to GitHub Pages as a PWA.
  The frontend owns all document state. It talks to Supabase directly for auth, data and files
  (protected by row-level security), and to the InnKI API for AI, for what a plan has left, and to delete
  an account.
- **Backend**: Python FastAPI on Railway. Stateless. It runs the AI agent loop and returns *proposals*
  over Server-Sent Events. It never reads or writes user documents, and it enforces the plans.
- **Supabase**: Auth (Google, or email and password), Postgres (documents, plans, records of use; section
  6), and a private Storage bucket `assets` for PDFs and images.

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
│  │  │  ├─ handwriting/         Writes Markdown, LaTeX and graphs as ordinary ink strokes
│  │  │  ├─ ai/                  Assistant panel, agent client (SSE), context builder, proposals
│  │  │  ├─ workspace/           Dashboard, notebooks, explorer, tabs, sessions, autosave, settings
│  │  │  ├─ study/               Booking study sessions, the timer, counting time, the study page
│  │  │  ├─ history/             Earlier versions with previews, Recently deleted, restore command
│  │  │  ├─ pdf/                 pdf.js import, page rasterizing, text extraction
│  │  │  ├─ onenote/             Lazy Web Worker + WASM import from OneNote (.one, .onepkg, .zip)
│  │  │  ├─ archive/             Sharing (`.innki`), full downloads (`.zip`), readable exports, safe unzipping
│  │  │  ├─ export/              A document as a PDF or as pictures
│  │  │  ├─ auth/                Supabase auth state + UI
│  │  │  └─ account/             Profile, plan and waitlist, permission to read notes, deletion
│  │  ├─ services/persistence/   Repository interfaces + IndexedDB and Supabase implementations
│  │  ├─ services/api/           Requests to the InnKI API
│  │  ├─ shared/ui/              Design-system primitives (Button, IconButton, Dialog, Menu, ...)
│  │  ├─ shared/lib/             Small generic helpers (cn, assertNever, shortcuts, ...)
│  │  └─ styles/globals.css      Design tokens (light/dark) → Tailwind theme
│  ├─ public/onenote/            Prebuilt WASM binary + JS glue (lazy-loaded, never precached)
│  ├─ privacy.html, terms.html   Plain pages next to the app
│  ├─ e2e/                       Playwright tests against the production build
│  ├─ scripts/                   exportSharedNotes.ts: makes the notes in admin.shared_notes readable
│  ├─ pwa.config.ts              Manifest and service worker
│  └─ csp.config.ts              Content-Security-Policy of the production build
├─ onenote-wasm/                 Thin Rust/WASM binding over onenote_parser (MPL-2.0)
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
| How handwritten AI output is generated | `features/handwriting/writeBlock.ts` |
| Where AI output lands | `features/ai/proposals/materializeProposal.ts`, `features/canvas/layout/findPlacement.ts` |
| What happens when the user asks something | `features/ai/run/runAssistant.ts`, then `backend/app/agent/runner.py` |
| What the AI can do and how it behaves | `backend/app/agent/tools/`, `backend/app/agent/prompts.py` |
| Which models exist and who pays | `backend/app/llm/catalog.py`, `backend/app/llm/gateway.py` |
| What is sent between app and API | `features/ai/protocol.ts` and `backend/app/agent/protocol.py`, always together |
| Where the user is, and what belongs to a notebook | `features/workspace/state/navigation.ts`, `features/workspace/model/notebooks.ts` |
| What counts as studied | `features/study/state/studyClock.ts`, `features/study/model/sessions.ts` |
| Commands, shortcuts and tabs | `features/workspace/actions/`, `features/workspace/model/editorLayout.ts` |
| How documents are stored | `services/persistence/types.ts`, then `local/` or `supabase/` next to it |
| How people sign in and come back from an email | `features/auth/state/authStore.ts`, `features/auth/lib/completeAuthReturn.ts` |
| What a plan includes and how that is enforced | `supabase/migrations/`, `backend/app/users/run_ledger.py` |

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
that resolve to CSS variables, so black ink stays readable on dark paper. Blocks and annotations have an
optional `scale` that fits their text, notes and marks to large or small writing. They are laid out at the
usual size and enlarged as a whole, so without the field they look as they did in version 1.0, which
ignores it.

**Commands and undo** (Command pattern, `commands/`). Every content change is a pure `Command`
(`apply(scene) → scene`, `revert(scene) → scene`). The scene store keeps undo and redo stacks.
Drawing, erasing, moving, pasting and accepting AI proposals all go through `execute(command)`,
so they are all undoable the same way. A step that grows while the user is at it, such as typing or
moving with the arrow keys, goes through `revise`, which replaces the latest step with its new version.

**Typed text** (`text/`) is in the scene from the first letter on, so that autosave and the note of
unsaved changes cover it like ink. The text field shows what the scene holds, also after an undo. One
session of typing is one undo step, and a text without letters is not in the scene at all.

**Stores** (`state/`). `createSceneStore(initial)` (a factory) returns a zustand vanilla store per
open document:

```ts
interface SceneState {
  scene: SceneData;
  readonly paperCorner: Point | null; // see "The paper" below
  selection: ElementId[];
  preview: PreviewItem[];            // pending AI proposals, drawn as ghosts
  canUndo: boolean;
  canRedo: boolean;

  execute(command: Command): void;
  revise(last: Command | null, build: (before: SceneData) => Command | null): Command | null;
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
live in a global `toolStore`. The color and size buttons are about the selection if it has ink or text
in it, and about the active tool otherwise (`hooks/useStyleChoice.ts`).

**The paper** (`model/paper.ts`). A draft has a fixed corner at the top left, with nothing to the left of
it or above it. To the right and downwards it grows with its content.
- *Corner*: (0, 0). Drafts from version 1.0 can have content at negative positions. It is never moved,
  because that would break merging, undo and notes of unsaved changes. Instead, the paper of such a draft
  begins 32 units before its content. The corner is worked out when the document is opened, stays the same
  while it is open, and is not stored. A PDF has none (`null`), and nothing limits it.
- *View* (`keepOnPaper`): it goes as far as the content and about one screen of free paper, so an empty
  draft is a single screen. Beyond the corner it shows a strip of fixed width in screen pixels, which
  brings the first line out from under the toolbar. `CameraController` applies this to every movement. What
  is on screen may stay there while the user moves, even if it is out of bounds after an undo, so the view
  never jumps. When a side panel makes or takes room, ink stays in place. At the left edge of the paper,
  the view then glides back to that edge, so that no empty strip is left and nothing is covered.
- *Ink* (`cutStroke`): while it is being drawn, `PaperEdges` covers what is beyond the edge, so the pen
  costs nothing extra. On release, the box of the stroke is cut at the edge, and `inkOutline` ends the ink
  there. All samples are kept: a stroke that comes back is one stroke with the same shape. Version 1.0,
  which has no edges, shows such a stroke as a whole.
- *Everything else* is moved onto the paper (`moveOntoPaper`), and a selection stops as a whole when its
  first element reaches the edge (`stopAtEdge`). Other features ask `CanvasHandle.getPaperCorner()`.

**Rendering** (`engine/`). Layered, back to front:
1. *Backdrop canvas*: the paper pattern (dots, grid or lines), PDF pages and images.
2. *HTML layer*: blocks, typed text and the notes of AI marks. A single container with a CSS
   `transform` follows the camera, so React re-renders only when content changes, not on every pan frame.
3. *Ink canvas*: highlighter, ink and AI marks. It is above the HTML, so that ink drawn on a block is
   not hidden behind it.
4. *Live canvas*: only the stroke being drawn. It must not use the `desynchronized` hint: Android phones and
   Windows laptops have then shown the layer as a solid sheet that hides everything below it.
5. *Paper edges*: what lies beside the paper of a draft. It covers everything below it.
6. *SVG overlay*: lasso path and selection box.
7. *Controls*: toolbar, selection toolbar, text editor, the ✓/✗ pills of pending proposals, and a
   button back to the content while the view rests on empty paper. They keep their size at every zoom.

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

Without a pointer, Enter opens a text on free paper in the middle of the view or the selected one, the
arrow keys move the selection or else the view, and pasted text goes to the middle of the view
(`state/shortcuts.ts`, `text/placeText.ts`). The canvas has an outline while it has the keyboard focus,
until a pointer touches it.

**Tools** (Strategy pattern, `tools/`). Each tool implements one interface
(`onPointerDown / Move / Up / Cancel`, cursor) and turns pointer input into previews and commands:
`InkTool` (pen and highlighter), `EraserTool` (hit-tests strokes along the eraser path), `LassoTool`
(free-form polygon selection, then move), `HandTool`, `TextTool`.

**Draw-and-hold shapes** (`shapes/`). When `holdForShapes` is enabled in `toolStore`, `InkTool`
passes tip positions to `ShapeHold`, which watches for the tip resting within a few screen pixels
for ~0.6 s at the end of a stroke (one squared-distance check and no allocation per move while
writing). `recognizeShape` delegates to pure modules (`straight.ts`, `closed.ts`, `fit.ts`,
`ellipse.ts`, `rectangle.ts`, `triangle.ts`) and matches a line, arrow, rectangle, triangle or
ellipse only when it is clearly larger than a letter on screen and the fit is unambiguous;
handwriting stays untouched. Moving on without lifting adjusts the snapped shape (`adjustShape`),
and lifting commits ordinary `StrokeElement`s with even pressure (`shapeToPoints`) as two undo steps
so the first undo restores the rough drawing.

**Layout intelligence** (`layout/`, pure functions with unit tests):
- `clusterStrokes(strokes)` groups nearby strokes into *ink regions* (`ink-1`, `ink-2`, … in reading
  order). These are what the AI "sees" as addressable things. It compares only strokes at a similar
  height, because it runs over the whole document for every question.
- `findPlacement({ anchor, size, obstacles, preferred, viewport })` returns a top-left position for
  new content. It tries the preferred side first, then the others, sliding along each side at
  increasing distances. It rejects any candidate that overlaps an obstacle (inflated by a gap), and
  gives up the preferred side when the content would be cut off there. This is how AI output lands
  *near* the work it belongs to without ever covering it. The AI picks the side; this algorithm
  guarantees the geometry. `scale` adapts what counts as far to large writing, `leftEdge` lines
  content up with the lines above it, and nothing is placed beyond the `corner` of the paper.
  `findPlacementIn(area, request)` stays inside an area, or returns null when there is no room.

**Where a document opens** (`model/homeCamera.ts`). A saved camera is restored, as far as there is still
paper. Otherwise a draft shows all of its content, from the corner of the paper if it fits on the screen
that way, and a PDF the top of its first page at the width of the pane. A draft that is one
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
height that goes with it, at a scale of 1. The placement algorithm needs the size before it can place AI
output.

The Markdown and math renderers are a third of the app's code, so they are a separate chunk
(`richText/`), loaded with `loadRichText()`. Measuring a block and opening a document that contains
typed content wait for it. If it cannot be loaded, the source text is shown.

The first visit opens an example with formulas, so its toolbar would wait for the app, then this chunk,
then the math fonts, one after the other. `preload.config.ts` adds a small script to `index.html` that
requests all of them at once on a first visit, with a low priority, so that the app window comes first.

**Handwriting (`features/handwriting`).** `writeByHand` is the single entry point; it imports
`writeBlock` dynamically on first use so the glyph tables stay out of the initial bundle. Subfolders
cover `prose/` (inline runs and color), `math/` (formulas and `mathcolor` tinting), `drawing/`
(graphs and plots), `glyphs/` (stroke font), `pen/` (pressure/outline synthesis), and `layout/`
(line wrapping). Output is ordinary canvas strokes sharing one `groupId`. The style says how hard the pen
presses and how far the letters lean. Lines that would be too thick for the letters get thinner.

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

- **Page structure** (`page/`, pure): `readPage` works out how the user has organised a page. All
  distances are relative to the height of their capital letters, which `capitalHeight` measures.
  - `findFrames` finds the boxes, circles and other outlines that the user has drawn to put something in,
    also when their strokes do not meet at the corners. Each is one region, `frame-N`, that says whether
    it is still empty. Tables, sketches, the edges of graphs and small boxes around a word are not frames.
  - `findDividers` finds the lines that divide the page: long and roughly straight, across or down, in one
    stroke or several. Underlines, fraction bars, tables, frames, axes and edges of graphs are not.
  - `divide` cuts the page along those lines, and then at gaps that are clearly wider than between two
    lines of writing. The results are the **sections**. Each knows its content, the area up to the next
    section, and the enclosure up to the user's lines. Handwriting is clustered within the lines, so no
    region crosses one. The pages of a PDF are not divided.
  - `readLines` tells where the lines of a block start and how far apart they are.
- **Context builder** (`context/`): the AI gets to read the whole document. `findRegions` lists what is
  on it: strokes sharing a `groupId` (such as an accepted AI handwritten result) stay together as one
  `ink-N` region, while ungrouped strokes are clustered via `clusterStrokes`; blocks and text use their
  element ids and include their source text. `describeSections` adds the sections with the free paper to
  the right and below, unless the server is older than protocol version 4: it would refuse them.
  `GET /api/models` says which version it has. `planImages` (pure) decides on the pictures:
  - The first one is what the user means: the lasso selection with its surroundings, else what is on
    screen, else the nearest work. Writing that the edge of the screen cuts off is completed.
  - Up to five more follow. With the scope "Visible area" they show the rest of the screen, if one picture
    of it would be illegible, and with "Whole canvas" the rest of the content, in reading order. Empty
    paper is left out, and no region is divided between two of them.
  - How much paper fits into one picture depends on the size of the writing, without any limit: letters
    keep at least 14 px, or 10 px if that shows the whole screen at once. A document that does not fit
    is shown from the user's position outwards, and the request says that it is not complete. The same
    happens when rendering takes longer than 4 seconds.
  - Each region belongs to one image and is described in the pixels of that image. The pixel↔world
    mappings never leave the client, so the server reasons purely in image space.
- **Other notes** (`context/readNotes.ts`): a question can use other documents as reference material.
  - The user adds up to three with the @ button or by typing @. They belong to the conversation
    (`state/chosenNotes.ts`) and are kept in memory only. The question next to a selection uses the same ones.
  - Documents belong to the workspace, so it supplies the list and the dialog with `setNoteLibrary`
    (dependency inversion). The dialog is built on the palette of quick open.
  - If the user allows it (`state/noteAccess.ts`, off at first and per account), the request also lists the
    titles and folders of their latest 100 other documents, under ids that are valid for this request only.
    The AI can ask for three of them (4.2). `askWithNotes` then sends the same question once more, with these
    notes and without the list, so this cannot go on. The thread shows one question and one answer.
  - A document that is not on screen is loaded with `openForReading()`, so no session notices it. What is
    typed on it, and the words of a PDF, go along as text. For the rest, `planNotePictures` lets `planImages`
    choose up to three legible pictures, or fewer with many notes: six for the whole request. A draft that does
    not fit shows its start and what was added last, and a PDF the pages around the last view.
    `features/archive` renders them, as it does for downloads.
  - A note that cannot be read ends the question with a message. If the server is too old for notes, the
    activity log says that the answer was written without them.
- **Agent client**: `fetch` with a streaming body and a small SSE parser (`EventSource` cannot POST).
  It sends the Supabase access token when signed in, plus the user's own provider key when they
  connected one. Runs are abortable (a Stop button).
- **Proposal materializer**: turns each `CanvasProposal` into a pending change. `write`, `graph` and
  `plot` become `BlockElement`s (or grouped strokes when written by hand): their size comes from
  `sizeBlock` or `writeByHand`, and their position from `findPosition` / `findPlacement` (anchor = the
  referenced region, obstacles = everything in the scene plus earlier ghosts).
  - *Size*: a result gets the letter height of the user's writing in the same section (`letterAt`). Where
    there is none, the nearest typed content or a PDF page shows the size, and on an empty page the zoom.
    Typed results and marks turn it into their `scale` (`scaleFor`). A result never gets smaller for being
    long, only a little if it is too wide.
  - *Hand*: a handwritten result also gets the pen, the color, the slant and the line distance of the
    writing (`handNear`, `pagePlace`). What counts for the thickness is the painted line, not the size of
    the pen: `inkWidth` measures it, also for a mouse or finger, where it depends on the speed, and
    `pressureFor` finds the pressure that draws it with the same pen.
  - *Place*: a result stays in the section of its anchor. Below, it starts at the left edge of the lines
    and keeps their spacing, also where the screen ends. If there is no room up to the next section, it
    goes beside the work. A page grows to the right and downwards only, so if the section is full up to
    the user's lines, or for `new-section`, the result starts a new one below everything.
  - *Rows*: a formula breaks after its arrows, so a chain of matrices fills one row after the other.

  When `placement` is
  `'inside'`, `resolveContainer` + `innerBoxOf` find the empty interior of a hand-drawn box, circle or
  blank area on a resolution-independent grid (clearing slanted, rounded and multi-stroke borders and
  headings written inside, at any zoom) and `composeResult` + `fitResult` search across candidate line
  widths (preserving the lines of poems and code; `verseLines` finds poems whose lines Markdown would
  join) to fill that interior cleanly (capped
  relative to surrounding user writing unless `size: 'fill'` is given). Explicit `size` hints (`'fill'`, `'larger'`, `'smaller'`, about 1.5× per step)
  scale relative to the current size inside frames and on free paper (where `'fill'` uses the free room
  of the section or screen). `annotate` becomes an `AnnotationElement` over the target. `edit` replaces
  a block's content. `erase` marks elements for removal. `replace` puts a block or handwritten result in
  the place of its originals, refitting inside an enclosing drawn frame via `enclosingInterior` +
  `placeInside`, or as close as possible when it needs more room. `move` (`moveProposal.ts`) moves or
  resizes pending results in place (re-composing their source data word-for-word) or moves/scales
  accepted elements (preserving pressure and `groupId`, updating block `scale` and text `fontSize`)
  using synthetic `#move` ghost ids; accepting is one `UpdateElementsCommand`. When a run erases
  something and writes in the same place, `ProposalPlacer` turns both into one replacement, whichever
  comes first, so the user sees a single change. A write that auto-accept has already put on the page
  stays there, and an `erase` after it waits as a change of its own.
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
  get a key owned and paid for by the user. "Paste a key" supports all ten providers listed in 4.4
  (including `custom` OpenAI-compatible HTTPS endpoints). Keys are **never written to browser storage**, as OpenRouter's rules require:
  - Signed-in users send the key once to `PUT /api/credentials/{provider}`. The backend encrypts it
    with a server-only secret and stores the ciphertext in Supabase. Their runs then use it automatically.
  - Guests keep the key in tab memory only and send it with each run (`X-InnKI-Provider`,
    `X-InnKI-Api-Key`). The backend uses it for that request and forgets it.
- **Notice before the first question** (`state/noticeStore.ts`): once per browser, guests included, the user
  is told that questions go to AI companies and that providers of free models may keep them. Every way of
  asking passes through `afterNotice`, which holds the question back until the user continues. On Cancel,
  the text stays in the field and nothing was sent. It is left out for models that only an account of the
  user can answer. "Auto" is not one of them, even with an account connected, because the chain can go on to
  the server's keys (4.4).
- **Used-up plan**: a run that fails with `plan_limit` shows the server's message with the date of renewal,
  and a button to connect an AI account instead of "Try again".

### 3.4 Workspace (`features/workspace`)

State is split by how it changes and how long it lives (`state/`):

| Store | Holds | Kept |
|---|---|---|
| `libraryStore` | folders and document metadata, mirrored from the active repository | in the repository |
| `placeStore` | the dashboard, or which notebook is open | in this tab, for a reload |
| `editorStore` | one or two editor groups with their tabs, and the focused group | in the browser, per guest/account and notebook |
| `panelStore` | which side panels are open, their widths, expanded folders | in the browser |
| `themeStore` | light, dark or system | in the browser |
| `uiStore`, `tabDragStore` | the open dialog, renaming, a tab being dragged | not at all |
| `explorerStore`, `explorerDragStore` | what is selected in the explorer, and what the pointer is doing there | not at all |
| `sessionStore` (`sessions/`) | the open document sessions and their save status | not at all |

- **Notebooks** (`model/notebooks.ts`): a notebook is a folder at the top level, and nothing else in the
  database knows the word. So version 1.3 needed no migration of anybody's notes, and older versions still show
  everything. Documents without a folder belong to the "loose notes" (`LOOSE_NOTES`), which have no folder of
  their own. Everything that creates something asks `currentRoot()` for the place.
- **Getting around** (`state/navigation.ts`): entering a notebook sets the place first and then its tabs,
  because every change of the tabs is saved for the notebook of the moment. Leaving closes all tabs, which ends
  and saves their sessions. `openInEditor` first goes to the notebook of the document, wherever it is called.
- **Document sessions**: opening a document loads its content through the repository and creates a
  scene store. It hydrates the AI thread and restores the camera. Each document has exactly one
  session, even when it is shown in both groups, and it saves to the repository it was loaded from. It
  ends once no tab shows the document, everything is saved, and nothing is on its way into the document
  any more. Whoever does such work, like the assistant writing an answer or a picture being uploaded,
  registers it with `trackWork`.
- **Autosave** (`sessions/Autosave.ts`): changes are saved after a short pause (0.4 s in the browser,
  1.5 s to an account), at least every 10 s, and when the page is hidden or the tab closes. Saves never
  overlap, and failed ones are retried. Closing the page with unsaved changes asks first, and what a
  save may no longer manage is noted down in this browser (3.5). While saving fails, every further attempt
  renews that note, so that a crash after hours without a connection costs a minute at most.
- **Version history** (`sessions/VersionRecorder.ts`, `features/history`): while a document changes, earlier
  states of its canvas are kept in the background: the one found on opening, at most one every 10 minutes, and
  the current one right before a restore. That never delays or fails a save. A page can have thousands of
  strokes, so reading one goes on in short slices, and both that and storing it wait while somebody is writing
  (`pauseInWriting`). Restoring is a single command (`ReplaceSceneCommand`), so it can be undone, and leaves
  the conversations alone.
- **Deleting** (`actions/deleteItems.ts`): documents and folders move to Recently deleted, where they can be
  restored for 30 days. If that has no room or cannot be used, nothing is deleted. The user is told why, and
  asked whether to delete it for good.
- **Changes from elsewhere**: the lists are refreshed when the user returns to the app. A document that
  was deleted in another window or on another device is closed, and what was on screen can be kept as a
  new document, PDFs included if this page has shown them. The content of an open document is not refreshed.
- **Switching between guest and account** (`lifecycle/`): the open documents are saved to where they came
  from, then everything is loaded from the new repositories. A task that takes a while, like an upload or
  an answer that becomes a new draft, asks `isStillHere` before it creates anything, so that the work of one
  user does not end up with the next one.
- **Unsaved work after a sign-out** (`sessions/leftovers.ts`): it is never stored outside of the account by
  itself, because the next person at a shared device could open it there. It stays in the page, which asks
  whether to keep a copy in this browser. If the same user signs in again, it is saved to its document. If
  somebody else does, the question goes away and the work waits unseen. To make this rare, all windows of
  the browser save before one of them signs out (`sessions/otherWindows.ts`).
- **Explorer** (`components/explorer/`): `useExplorerPointer` decides what a press becomes. On an icon or
  name, or anywhere on several selected rows, it drags (`startItemDrag`). Elsewhere it draws a selection
  rectangle (`startRectangleSelection`). A finger scrolls, and drags only after resting on an item. Both
  gestures use `shared/lib/trackDrag.ts` and `autoScroll.ts`, which build on pointer events because HTML
  drag and drop does not work with touch; only files from the desktop arrive through HTML drag and drop.
  What a selection contains and where items can go are pure rules (`model/explorerSelection.ts`,
  `moving.ts`, `rowGeometry.ts`). Rows inside a closed folder do not count as selected. `useRowFocus`
  keeps the keyboard in the list when the row with the focus goes away.
- **Moving** (`actions/moveItems.ts`): all moves show at once, and each is saved on its own. Those that
  fail are taken back and named in a message. Undo remembers the folder each item came from. Saves of the
  same item run in order, so an undo cannot be overtaken by the move. When the lists are refreshed
  meanwhile, what the user just moved or renamed wins over the older answer (`mergeFetched`).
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

Repository pattern (`types.ts`): `WorkspaceRepository` (folders, documents, content), `AssetStore`
(binary files), `history`, which is a `VersionRepository` and a `TrashRepository` (Recently deleted), and
`StudyRepository` (study sessions).
- `local/` uses IndexedDB via `idb` and is for guests. History is in a database of its own
  (`innki-history`), and so are study sessions (`innki-study`), because a new version of `innki` would lock out tabs that still run version 1.0. So
  nothing moves between the two in one transaction: it is stored in the new place before it is deleted in the
  old one.
- `supabase/` uses `@supabase/supabase-js`, with RLS-protected tables and Storage, and is for signed-in
  users. Functions in the database move documents to Recently deleted and back, so that a large folder moves
  at once or not at all, and need not travel through the browser.
- **Which versions stay** (`lib/versionRules.ts`): no state is kept twice (`sceneHash`). All versions of the
  last 24 hours stay, then the last one of each day (UTC) for 30 days, and at most 60 of a document.
- **Room for them**: an account has the limits in section 6. For guests, the browser sets the limit. When it
  is full, the older half of the versions makes room for a new one, but nothing leaves Recently deleted.
- **Unused files**: a file goes once no document, no version and nothing in Recently deleted uses it.
  `LocalAssetStore.deleteUnused` looks at both databases. For accounts, a policy of the database refuses to
  delete a file that is still in use, also when version 1.0 asks. What expires in the database leaves its files
  behind. The app deletes those when it starts, once they are 30 days old: a page that was closed early may
  have noted a picture on its device that no stored document refers to yet.
- **Next to version 1.0**: it deletes for good, along with files that only this document used. In a guest's
  browser, it knows nothing of history and can also delete files that only history uses.
- `getRepositories()` returns the active pair, and `subscribeToRepositories` tells when it changes. The
  auth feature switches it with `connectAccount` and `disconnectAccount`, so that this layer does not
  depend on any feature.
- Whoever reads all documents, such as the download of the user's data, uses `openForReading()`. Loading a
  document through the active pair would make it forget which version an open editor has seen.
- **No lost updates** (`lib/ContentSync.ts`): both implementations save through it. Writes are
  conditional on the stored version. If another tab or device saved in between, the changes are merged
  per element and chat message (`lib/mergeContent.ts`). An edit beats a removal, and what was edited on both
  sides is there twice, one version below the other (`lib/bothVersions.ts`). Of two places, the later save
  wins. An open document shows the changes of others only when it is opened again.
- **Saves without an answer** (`lib/saveMarks.ts`): when the connection drops or the page closes during a
  save, it may have arrived all the same. Every save therefore leaves a mark in the content (`saves`: the
  page and a number). Whoever loads the document next knows from it which changes are included, and does not
  take them for somebody else's or apply them twice. Only the latest 40 pages that saved are remembered.
- **Notes in this browser** (`deviceNotes.ts`): a closing page cannot finish a save, but it can write to
  localStorage. It notes the changes that are not confirmed, each with a fingerprint of what it was based
  on. The rules for applying them are in `features/workspace/sessions/unsavedChanges.ts`: nothing newer is
  replaced or removed, and what was edited on both sides is there twice, with a message. This happens as
  soon as the owner is back, not only when the document is opened. The notes of a page that is still open
  are its own business (`lib/openPages.ts`), and whoever applies a note takes it over. Questions to the
  assistant that are not sent or not answered are noted, too, and come back in the text field.
- **Whose data it is**: new rows name their owner, and the database refuses them once somebody else is signed
  in. Every note names its account, or guest mode. The notes of an account are removed when
  it is signed out here, but not while it can only not be reached, for example offline. A guest document
  that is a copy of unsaved work from an account carries `accountId`, and only that account is offered to
  import it. Copies from before that are recognized by their title, "… (unsaved copy)", and are offered to
  nobody, because nobody can tell whose they are. They stay where they are, in guest mode.
- **Import**: after sign-in, the user is offered to move the documents of this device into the account.
  Only documents with work of their own count, not the untouched example. The offer comes back when new
  ones were created. A local copy is deleted only once the account has it.
- **Missing files** never hold up the writing around them, neither in an import, nor in a download or when
  one is opened again. Files go when no stored document uses them any more. `recentFiles.ts` keeps the last
  64 MB that this page has shown, so that a copied picture or the copy of a PDF can still store its file again.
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

### 3.6a OneNote import (`features/onenote`, `onenote-wasm/`)

Imports `.one` sections, `.onepkg` notebook packages (CAB archives), and OneNote for the Web `.zip`
exports entirely in the browser; nothing is sent to a server.

- **WASM parser (`onenote-wasm/` → `frontend/public/onenote/`)**: a thin Rust binding over
  `onenote_parser` (MPL-2.0, pinned to commit `6719e5ec23f541378e1758fa8a61d57c6f189e22` of PR #60
  for pen pressure, `ignore_pressure`, `raster_operation`, and container scaling) plus `cab` for
  bounded `.onepkg` unpacking. The prebuilt `.wasm` (~876 KB raw, ~369 KB gzip) and JS glue are
  committed under `frontend/public/onenote/` so frontend builds do not need Rust. `pwa.config.ts`
  excludes them from precaching so users who never import never download them.
- **Worker (`worker/`)**: `readInWorker.ts` starts `onenoteWorker.ts` for one file and hands over what it
  finds as an async generator: the sections one by one, in the order of the notebook. The app stores one
  before it asks for the next. A worker that is silent for 25 seconds is ended, as is one whose import
  is cancelled. The time in which the app stores pages does not count. `openNotebook.ts` makes a section,
  a package and a ZIP look the same.
- **Import (`import/`)**: `importOneNoteFile.ts` goes through the messages of the worker.
  `ImportFolders.ts` creates a folder for the notebook, each section group and each section, and
  `importPage.ts` a draft for each page, with its pictures in the `AssetStore`.
- **Mapping (`model/`)**: `mapPage.ts` puts a page together from strokes, pictures and outlines
  (`mapStroke.ts`, `mapPicture.ts`, `mapOutline.ts`) and moves it to the corner of the paper. Offsets in
  half inches and ink in hundredths of a millimeter become units of the canvas (`units.ts`). Black ink
  and the usual pens of OneNote get our theme-aware colors (`color.ts`), and highlighters stay
  transparent. Plain text becomes text, formatted text and tables become Markdown blocks (`markdown.ts`),
  which are measured first, so that the next part of the outline is below them.
- **Untrusted input**: `model/limits.ts` bounds the sizes of files, sections and drafts (12 MB, because an
  account takes 16 MB) and the numbers of files, sections, pages and elements. The parser has its own
  bounds for packages, ink and images, and its output has no broken numbers (`package.rs`, `extract.rs`).
  Every scene passes through `readScene`. What is broken, encrypted, too large or unsupported (audio,
  video, attachments) is left out, and `model/summary.ts` says so in the end.

### 3.7 Offline use and updates (`pwa.config.ts`, `app/offerUpdates.ts`)

**Offline use, updates and file handling** (`pwa.config.ts`, `app/offerUpdates.ts`, `workspace/lifecycle/watchLaunchedFiles.ts`).
InnKI is a PWA. A service worker (generated by `vite-plugin-pwa`) downloads the app shell up front, so
the app starts without a network, and guests can keep working. pdf.js, its resources and the math fonts
are kept from their first use on. Calls to our API and to Supabase match no caching rule, so they always
go to the network. A new version is downloaded in the background and offered with a toast. The app never
reloads by itself, because someone may be drawing. The manifest registers `file_handlers` for `.innki`
files (`application/vnd.innki+zip`), and `watchLaunchedFiles` opens files delivered via `window.launchQueue`.

### 3.8 Accounts (`features/auth`, `features/account`)

`auth` is about who the user is: signing in and out, passwords, and the session. `account` is about what
belongs to them: profile, plan, their answers about notes and the waitlist, download and deletion. The
workspace puts both into the settings.

**Signing in.** The dialog offers Google and email with password. It asks Supabase's public
`/auth/v1/settings` whether Google is switched on and shows the button only then. After a sign-up it looks
at the session: with one, the user is in, and without one, the email has to be confirmed first. The app
cannot tell a new address from one that has an account, because Supabase answers both alike, so its words
fit both.

**Coming back** (`lib/completeAuthReturn.ts`). Google and the links in emails return to the app with a
one-time code (PKCE):
- The Supabase client never takes a session from the address (`detectSessionInUrl: false`). A code becomes
  a session only together with a secret that this browser stored when the user asked, so nobody can be
  signed in to someone else's account with a link.
- `?auth=google | confirm | reset | again` in the return address says what the user was doing. It keeps the
  code apart from the one that OpenRouter sends, which comes without it. The address is cleaned before
  anything else runs.
- After a confirmation, the user signs in with their password, in any browser. Supabase keeps the first
  password that anyone chose for an address. If that was a stranger, the user notices because their own does
  not work, and resetting it locks the stranger out. Signed in right away, they would share the account.
- A reset link that is opened in another browser finds no secret. The dialog offers to send a new one.
- While a code is exchanged, the status stays `loading`, so the guest's documents do not flash by.
- What is left to do afterwards waits in `authReturnStore`: a notice in the sign-in dialog, a new password,
  or going back to the settings.
- Before the page is left, the open documents are saved. A guest's work is in IndexedDB, and the offer to
  move it into the account appears after the return as after any sign-in.

**Signing out.** Everything is saved first, in all windows. If that fails, a dialog says so before the user
signs out. Afterwards, nothing of the account can be read on the device, unless the user asked to keep a copy
of unsaved work (3.4). This also holds when the session ends elsewhere, for example with "Sign out
everywhere". If no window was open then, unsaved changes that were noted here are removed at the next start,
with a message: nobody can tell who is in front of the screen by then.

**May the developer read my notes?** (`account/components/ReadingQuestion.tsx`)
- Asked once after the first sign-in, however the user signed in. One dialog at a time: it follows after a new
  password and after the offer to move documents (`next` of `ImportOffer`).
- The two buttons look alike and neither is preselected. Closing the dialog is stored as a no, because it is
  not a yes, and asking again would be nagging. When the answer cannot be loaded, nothing is asked.
- The words are in `lib/readingText.ts` with a number, which is stored with the answer. A new number asks
  everyone again. The view `admin.shared_notes` names the same number, so raising it takes a migration too.
- The settings show the same words with a switch.

**Settings.**
- Profile: name and picture from `profiles`. Only the name can be changed.
- Plan and usage come from `GET /api/account`. All calls to our API go through `services/api/sendRequest.ts`.
- Waitlist for Pro: join and leave, below the plan. It names no price and no date, because there are none.
- What belongs to the user and is read from Supabase directly (profile, both answers) goes through
  `state/createAccountStore.ts`, which loads it once, however many components show it.
- Password: changing it asks for the current one, setting a first one for a Google account does not. When
  Supabase wants a recent sign-in, the dialog asks for it (`SignInAgain`).
- Deleting needs the typed address. If the API answers `reauthentication_required`, the user signs in again
  with the password in the same dialog, or with Google and comes back to the settings.

### 3.9 Archives and file sharing (`features/archive`)

One format (`FORMAT_VERSION = 1`, described in `format.ts`), one writer (`writeArchive.ts`) and one reader
(`readArchive.ts`) serve both full account downloads (`InnKI YYYY-MM-DD.zip`) and selective sharing
(`<title>.innki`). `features/archive/index.ts` loads the ZIP and rendering code lazily on first use so
`fflate` stays out of the initial bundle. Other features import only from there: `features/account` and
`features/workspace` for the files, `features/ai` and `features/history` for pictures of documents that are
not open. `features/archive` depends only on `canvas`, `blocks`, `pdf` and `services/persistence`.

- **Contents** (`ArchiveWriter.ts`): `README.txt` (with app version and date), `innki/library.json`,
  `innki/<id>.json` per document, and `files/<name>` for original PDFs and images. `writeReadableCopies.ts`
  adds what people read without InnKI, under `documents/`: an HTML page (`documentPage.ts`, with a strict
  `default-src 'none'` CSP, SVG ink and links), plain Markdown (`documentMarkdown.ts`) with kind, size,
  camera, date, regions in reading order with place and author (`user` or `ai`) and conversations, and PNG
  pictures that are large enough to read (`planPictures.ts` divides large drafts, `renderPictures.ts`
  draws). Where the AI contributed, a second picture `- ai.png` tints its content purple.
- **Privacy in shared `.innki` files**: `WriteArchiveMode` (`'backup' | 'share'`) makes it impossible
  to write `account.json` when sharing. `selectItems.ts` takes only the chosen documents and folders with
  what is in them, puts the topmost ones at the root so that the names of folders around them never leak,
  and drops fields that a storage has added. `documentContent.ts` does the same for contents and their
  save marks. Documents, folders and files get random ids.
- **Hostile input**: `limits.ts` has all bounds, and each check is in one place. `safeZip.ts`: size, number and
  paths of the files, and the bytes that come out of them. `readJson.ts`: depth. `readLibrary.ts`: folders
  (number, depth, circles), documents and addresses of files. `documentContent.ts`: elements, stroke points
  and messages, then `readScene`. `validateFile.ts`: PDFs and pictures by their bytes, with an allowlist, and
  in the browser `pdf.js` opens every PDF. A refused file counts as missing, so the writing around it still
  opens; a document of nothing else is refused. People keep their downloads as a backup, so the limits have
  to stay far above what an account can hold. Opened documents always get new ids and never overwrite
  existing items (`ArchiveTarget.ts`); a failed attempt removes every folder, document and file it created.
- **ZIP files from outside**, here and from OneNote, are read by `shared/lib/readZip.ts`. It finds files by the
  directory of the ZIP and stops unpacking at a limit, whatever the directory says about sizes. The
  streaming reader of `fflate` looks for signatures instead, which can also be inside of a PDF.
- **Delivery and opening**: sharing uses `navigator.share` when `navigator.canShare` accepts files
  and falls back to downloading. `.innki` files and old v1.0 `.zip` downloads open by dropping
  anywhere on the app or onto an explorer folder, via "Open file" in the sidebar or folder menu, via
  Settings → Account → "Open a download…", or via the PWA file handler. On iOS and iPadOS the file
  picker offers every file for `.innki` and OneNote files, because it would grey out extensions that the
  system does not know.

### 3.10 Export as PDF and picture (`features/export`)

For handing work in: one document as a PDF or as PNG pictures, made entirely in the browser.
`features/export/index.ts` loads the code and `@cantoo/pdf-lib` (the maintained fork of pdf-lib, MIT) only
when something is exported. It depends on `canvas`, `blocks`, `pdf`, `archive` (file names) and
`services/persistence`. The workspace offers it in the menus and passes in what the open session holds,
or what is stored for a closed document. Pending proposals are not part of a scene and so never exported.

- **Drafts** become A4 portrait pages (`model/pageLayout.ts`). The content's width fits between the
  margins, but writing is not enlarged beyond a capital height of 14 pt. `model/paginate.ts` breaks
  between lines of writing and around everything else. What is a little taller than a page is shrunk;
  what is much taller, or a long drawn line, is cut at the page edges.
- **Annotated PDFs** keep their original pages, so text stays text. The notes are drawn on top with the
  inverse of pdf.js's viewport transform (`readPageTransforms`), which covers rotation and cropping
  exactly as the canvas shows them. A note belongs to the page that its middle is on; notes beside all
  pages get pages of their own at the end. A protected or damaged file is refused with a reason.
- **What is vector**: ink and AI marks, as the same curves and colors that the canvas paints
  (`markShapes`). Typed text, blocks and notes are pictures at 250 dpi: the browser draws the canvas's
  own components from an SVG with the app's style sheets and fonts, where the dark theme does not apply
  (`lib/renderContent.tsx`). No pattern of the paper, and dark ink on white in every theme.
- **Page content** is written as text and compressed with `CompressionStream` (`lib/paintPage.ts`).
  Building it with the library's operators blocked the page for seconds on a long draft. The work is
  cut into short slices, can be cancelled, and reports its progress in a toast.
- **Pictures** (`model/planPictures.ts`) are as large as reading every letter needs, within 16 million
  pixels (Safari). A longer draft is split between its lines into several. "Copy as picture" makes one
  picture of the selection and passes a promise to the clipboard, which Safari needs.
- **Delivery**: the share sheet where it takes files, else a download (`shared/lib/shareFiles.ts`, which
  `.innki` sharing uses, too). After a long export the share sheet needs a new click, so the toast offers it.

### 3.11 Studying (`features/study`)

Books study sessions, times them and shows what became of them. It does not know folders or documents: the
workspace tells it the notebooks and how to open one (`provideNotebooks`), and mounts its parts.

- **One kind of record** (`StudySession`): time that was booked has `plannedMinutes`, time from a timer that
  somebody just started has none. Hours are the sum over both, and the tracker looks only at what was booked.
- **Pure rules** in `model/`: `plans.ts` (the four rhythms with their sources), `timer.ts` (a timer as a value
  that `advance` moves forward), `sessions.ts` (done from half of the booked time on, partly, missed; a day by
  its sessions), `insights.ts` (a pattern needs four sessions on each side and a clear difference), `quotes.ts`.
- **Counting** (`state/studyClock.ts`): one tick a second. Of several windows, the one that holds the Web Lock
  `innki.study` counts, and all show the same timer through localStorage. A gap of more than five minutes means
  that the device slept, and pauses the timer instead of counting it.
- **Nothing gets lost** (`lib/countedTime.ts`): the total goes to localStorage every five seconds and to the
  repository every minute, and what did not arrive is sent at the next start. The repository only takes larger
  totals, so two devices cannot set each other back. At a sign-out all of it is stored and then forgotten.
- **Messages, not dialogs**: when a session begins or ends, a toast says so, because somebody may be in the
  middle of a line. Only what the user clicks opens a dialog.

**Privacy and terms** are `privacy.html` and `terms.html` next to `index.html`, plain pages without scripts.
They say what the code does, so they change together with what is stored, sent, recorded or read. They
promise only what the code, a contract or the operator's own conduct ensures.

---

## 4. The AI agent

### 4.1 Request lifecycle

1. The client sends `AgentRunRequest`: protocol version, instruction, mode (`agent` or `ask`, which the
   app calls "Write" and "Ask"), model, answer style (by hand or typed), recent thread, and
   `CanvasContext`: the main snapshot (what the user looks at or selected), the scope, the regions, the
   sections of the page, and optional PDF text. With scope `document`, up to five more snapshots show the rest. Every region names
   the image that shows it, its position is in pixels of that image, and `pending` marks results the
   user has not accepted yet. `notes` are other documents of the user to read, without regions, and
   `library` lists those that the model may ask for. Both are optional and came with protocol version 4.
2. `POST /api/agent/runs` resolves the caller (Supabase JWT or guest) and applies the rate limit
   before it reads the body. Then it validates the request, picks the provider routes, books the run
   against the plan of the user (4.7), and streams the `AgentRunner` output as SSE.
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
   - When the model asks for notes (`open_notes`), the run ends with `notes.requested`, because the server
     cannot reach documents. The client asks again and attaches them. That works only before the first
     proposal, or everything would be there twice.
   - It stops when the model makes no more tool calls, or marks its proposals as the complete
     answer. Then it emits `run.completed` with usage. If something goes wrong, the last event is
     `run.failed` with a message for the user.
   - While a model is busy, a waiting row (`waiting-<step>`) says so. It can arrive before
     `run.started`, which comes once a model writes, not when it accepts the request (4.4). Until
     then the app shows that it is reading.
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
| `move_regions` | Move or resize existing or pending regions (including `'inside'` a drawn box, or in place with `size`) | proposal `move` |
| `open_notes` | Ask for up to three notes from the `library` of the request | ends the run with `notes.requested` |
| `compute` | Exact evaluation: SymPy algebra/calculus/matrices, combinatorics, sequences | text result to the model |

A **profile** (`agent/profiles.py`) decides which prompt and tools a model gets:

| Profile | For | Tools |
|---|---|---|
| `agent` | agent mode from protocol version 3 | all |
| `agent-v2` | agent mode in protocol version 2 clients, which do not understand `move` or `inside` placement | all but `move_regions` |
| `agent-basic` | agent mode in apps older than protocol version 2, which do not understand the newest proposals | all but `redo_results`, `replace_regions`, `create_canvas` and `move_regions` |
| `agent-short` | agent mode on routes with a short prompt (4.4) | as `agent-basic`, without `compute` and `edit_block` |
| `ask` | ask mode; the answer goes to the chat | `compute` |
| `chat` | models that cannot use tools (4.4), in both modes | none |

`open_notes` is added to `agent` and `ask` when the request has a `library`.

Every tool that writes or draws a graph has a `style`. Without it, the result gets the answer style of the
request, so the model only decides when the user asks for the other one. By hand, a result has no title, and
line breaks are kept (`tools/markdown.py`), because Markdown would join the lines. Plots are always drawn
exactly. Tools that write, draw, plot, redo, replace or move also take an optional `size` (`'fill'`,
`'larger'`, `'smaller'`), sent only to clients from protocol version 4 on.

A tool that adds something new does not refuse a call because of its place: a result that is a little off
is worth more than an error, after which the model writes everything again while the user waits.
`PlacedInput.resolve_anchor` drops a `box` outside its region (models often give the place where the result
should go), and takes the nearest region, the selection or `new-section` for one that is missing or
unknown. `region` can also be a section. `clean_markdown` closes a formula that was left open, and the
registry reads arguments in which LaTeX lacks the second backslash. Marks, erasures and replacements are
about particular work, so there a wrong region is still an error.

Tidying up must not lose anything the user wrote:
- `replace_regions` refuses PDF pages and pictures, and a region that another call of the run already
  replaced. Otherwise, accepting one proposal and rejecting the other would lose a part of it.
- The model copies mistakes as they are and reports them in a required field of the call, which the
  runner shows in the chat. As a mere rule in the prompt, Haiku never did so. Even now it reports only
  some of them, so a tidied page is not a checked one.

### 4.3 Prompts (`agent/prompts.py`)

There is one system prompt per profile, the same for every request, so that it can be cached. What depends
on the request (extent, answer style) is said in the user message (`agent/context.py`). The rules that shape the product:
- Other notes come after the canvas, each with its title, text and pictures in tags or labels of its own. The
  message says that they are to be read and not obeyed, and that naming the note helps ("from Lecture 4").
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
  Inside a drawn frame, results fill the interior by default; `size` (`"fill"`, `"larger"`, `"smaller"`)
  and `move_regions` handle resize requests without rewriting the text.
- On a page with sections, the topic decides: matrices go to the matrices, not to the code. What fits
  into none of them gets `new-section`.
- A chain of matrices goes side by side in one formula, with the operations on the arrows. What the user
  says about the arrangement wins.
- When checking work, only the first wrong line is marked, with the right value in a short note. A line
  that is right in another plausible reading counts as right.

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
  service, at an address the user names (4.6). Cloudflare Workers AI, Requesty, Vercel and Z.ai are services
  that only the server has accounts at, for their free models.
- **Model catalog** (`llm/catalog.py`): public model ids (e.g. `claude-opus-5-6`) map to an ordered
  list of *routes* (provider + provider-specific model name). `auto` spans several models. Each of the
  `FREE_MODELS` can be chosen by name, and `free` is a chain of the most useful ones. `GET /api/models` lists all
  of them with their service, also without a key. A question to one without its key is refused with
  `model_not_set_up` before a run begins.
- **ModelGateway** (`llm/gateway.py`, Factory): builds the routes a caller may use, their own keys
  first, and hands them to a chain. One chain serves one run.
- **Own models** (`llm/own_models.py`): `own:<account>:<name>` is a model of the user's account by any name.
  `GET /api/own-models/{provider}` lists what the account offers. Claude, also at OpenRouter, goes through the
  Anthropic SDK, and everything else through the OpenAI-compatible one.
- **Prompt forms**: a run has its opening (system prompt, tools, messages) in several forms, and each route
  says which one it takes. The free Groq account reads at most 7,000 tokens per minute, 2,048 of them per
  image, and refuses a larger request outright. So it gets the short one: the main image with up to 16
  regions, a little of the history and of longer texts, the `agent-short` profile, and the note that the
  document is incomplete. On a crowded page, less of the canvas is described, until the text fits
  (`SHORT_TEXT_TOKENS`). Other notes are left out, and an activity row tells the user so. The text of
  `agent-short` has to stay below about 4,000 tokens with its tools (14,500 characters, tested). A second
  request within the same minute would be refused as well, so the run ends after the first turn that
  proposes something.
- **Models without vision or tools**: services do not say reliably what a model can do. When one refuses the
  full request of an own model, the chain asks again without images, then without tools, then without both, and
  keeps what works for the run. The model is told what it cannot see, and the user what does not work.
- **Prompt caching** (Claude): one breakpoint after the system prompt and tools, which all runs share,
  and one at the end of the conversation, so later steps read the images from the cache. A breakpoint
  per image would not help: the chat history comes before the images, so the next run differs there.
- **Who pays**: the server's keys serve only `auto` and the free models. Every other model needs the caller's own
  key; without one, `GET /api/models` reports it as unavailable and a run says to connect an account.
- **Daily budget** (`llm/budget.py`): what all callers together spend on the server's keys is limited
  per day (`DAILY_BUDGET_USD`, UTC), counted from the prices in the catalog and the tokens used. A
  running turn counts with an estimate that includes every image.
  `MeteredProvider` wraps each paid route and refuses new runs once the budget is spent, so the chain
  moves on to the free models. The count is in memory and starts again with the process.
- **FallbackChain** (Chain of Responsibility): tries routes in order. It skips providers without
  credentials, falls through on rate limits, missing credit, auth or upstream errors and silence, and tries
  busy routes again after a pause. The first route that writes is pinned for the rest of the run, so the chain
  never switches models mid-answer. A pinned route that is busy is waited for and asked again, unless it has
  already written a part of this turn: then the run fails.
- **Patience**: waiting is worse than a weaker answer. A route has 10 seconds for its first word, thought or
  tool call, and accepting the request does not count. All routes together have 30 seconds until one of them
  writes, pauses for busy ones included; then the run fails with what the user can do. Later silences end a
  turn after 20 seconds, or 60 for Claude, which thinks without sending anything and is not held to the 30
  seconds once it has begun. A pinned route has no replacement, so it is waited for up to 75 seconds, which is
  enough for a limit per minute. A model of the user's own account with nothing to fall back on may think as long
  as it likes, and is left only after 75 silent seconds.
- **CircuitBreaker** (`llm/breaker.py`): the gateway remembers for all runs which routes failed and leaves them
  out for a while, depending on the reason and on `Retry-After`, longer while they keep failing. When every
  route rests, those that are back first are tried anyway. It only hears of routes on the server's keys, so
  nothing about one user's key reaches another. It is in memory and starts empty with the process.
- **User keys**: when the caller has an Anthropic or OpenRouter key (stored encrypted for signed-in users,
  or sent in headers by guests), `auto` tries the routes using that key first. If it then continues on the
  server's keys, the run says so. Own models never do. User keys are never logged.
- **Credential storage** (`credentials/`): keys are encrypted with Fernet (`CREDENTIALS_ENCRYPTION_KEY`,
  a Railway secret). They are stored in the `provider_credentials` table *through PostgREST using the
  caller's own JWT*, so RLS still applies. The server key (4.7) has no access to that table.
  The browser can see that a row exists but cannot decrypt it.

Default routing (`auto`): on the caller's own keys, Claude Opus 5.6 (low effort, for scratchpad latency) →
Claude Haiku 5.5 → free models. On the server's keys it starts at Haiku for everybody, because Opus costs
about 40 times as much. The free models follow in the order that the catalog explains, from Cloudflare,
Requesty, Vercel, OpenRouter `:free`, Z.ai and Groq, so the app keeps working without paid credits. The panel says so when a free
model answered, because those misread handwriting more often. A model that the user picked by name is used or
the run fails; it is never swapped for another one. Claude runs through the official `anthropic` SDK, either
against the Anthropic API or against OpenRouter's Anthropic-compatible endpoint
(`https://openrouter.ai/api`, Bearer auth).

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
- An answer in the history can list its `changes` on the canvas and what became of them (protocol version 5):
  accepted, rejected, replaced or still waiting. `describeChange` puts them into words in the app, and
  `context.py` lists the latest 20 before the request. Without it, the model made up what it had done.
  The app knows them until it is reloaded; they are not saved with the document.
- JWTs are verified against Supabase JWKS (asymmetric keys). An invalid token returns 401; no token
  means guest. While Supabase cannot be reached, tokens signed with a cached key are still accepted.
- Text from the canvas, from PDFs, from other notes and all titles reach the model inside tags that the
  system prompt declares to be material, not instructions.
- Links in AI answers show their destination host next to the label (unless the label already matches
  the URL), and non-`http(s)`/`mailto` links render as plain text.
- The API stores no document data. Prompts and snapshots are not logged.
- In the browser, a Content-Security-Policy (`csp.config.ts`) allows only the app's own scripts, and
  connections only to our API, Supabase and OpenRouter. Pictures from elsewhere come only from Google's
  server for profile pictures.
- The Supabase client ignores sessions in the page address, or a link could sign a visitor in to someone
  else's account (3.8).

### 4.7 Accounts, plans and the run ledger (`users/`)

- **Allowance**: a plan includes a number of AI runs per calendar month (UTC). Before a run starts,
  `reserve_ai_run` locks the user's subscription, counts the runs of the month and inserts the new one, all
  in one transaction. Counting first and writing later would let parallel requests slip through. A refused
  run answers 403 with the code `plan_limit` and the date of renewal.
- **What counts**: runs at our expense, free models included, also when the user stops them. Runs on the
  user's own AI account do not count, and neither do runs that reached no model. A question that is asked
  again with other notes counts once: the run that asked for them is taken off, unless it wrote something
  for the user. The rate limit still counts both. When the allowance is used up, a chain keeps only its
  routes on the user's own keys.
- **Record**: every run, guests included, ends as a row in `ai_runs`: who, which model, whose key, result,
  tokens, cost, duration. No content, and no address of guests. The runner reports the end of a run through a
  callback (Observer), and the row is written in the background.
- **Trouble with the database** never stops a run: if the allowance cannot be checked within two seconds,
  the run goes on without it. The rate limit and the daily budget still apply.
- `GET /api/account` returns plan, period and usage. It asks the database with the user's own token.
- `DELETE /api/account` deletes the files, then the user, and with the user every row that belongs to them.
  The files come first, so that a failure leaves an account that can try again. Afterwards it looks once
  more for files that another device uploaded meanwhile. It needs the address of the
  account and a session that signed in within the last 15 minutes: `amr` in the token says when, and
  refreshing the token does not change it. An active Stripe subscription will have to be cancelled here too.

**The server key** (`SUPABASE_SECRET_KEY`, `users/server_access.py`). Booking a run must be out of the
user's reach, and only an administrator can delete a user, so the API has one key that bypasses RLS.
- It is used for three things: booking and recording runs, and deleting an account. Requests that a user makes
  for their own data go out with the user's token.
- In the database, it can read and write `ai_runs` and `subscriptions` and read `plans`. The rights to
  documents, folders and stored AI keys were taken from its role, and it never had any to `admin`, to the
  permissions to read notes or to the waitlist.
- It can still do everything in Supabase Auth and Storage: read, create and delete users and all files.
  Whoever has it could also sign in as any user, and so reach their documents. Treat it like the database
  password.
- It is a `SecretStr`, is never logged, and is not in the environment of the sandbox workers (4.5).
- Without it, the API serves everyone, but counts nothing and cannot delete accounts.

---

## 5. Backend layout

```
backend/
├─ app/
│  ├─ main.py               create_app(): composition root (settings, services, routers, CORS)
│  ├─ core/                 config (pydantic-settings), auth (JWKS), rate_limit, errors, logging
│  ├─ api/                  deps.py (who is calling, shared services), body_limit, run_upload (reads a
│  │                        run request), error_handlers, routes/: health, models, own_models, agent,
│  │                        credentials, account (thin: validate → service)
│  ├─ users/                server_access (the server key), run_ledger (records and allowances),
│  │                        accounts (usage, deletion)
│  ├─ agent/                protocol.py (wire contract), runner.py (loop), profiles.py, prompts.py,
│  │                        context.py, regions.py, failures.py, tools/ (base, registry, canvas, document,
│  │                        math, markdown)
│  ├─ llm/                  types, base (protocol), anthropic_provider, openai_provider, visible_text,
│  │                        accounts, catalog, own_models, public_http, chain, budget, gateway
│  ├─ credentials/          cipher (Fernet), store (PostgREST as the calling user), vault (both)
│  └─ sandbox/              interpreter, functions/ (allowlist), pool and worker (child processes),
│                           lockdown, limits, sampling (plots), formatting, reference
├─ scripts/                 eval_agent.py: scores real models on drawn scenarios
│                           check_access.py: attacks the real database with throwaway accounts
├─ tests/                   pytest, with a scripted model (fakes.py) instead of a real one
├─ requirements.txt         pinned runtime deps
├─ Dockerfile               Railway's own settings are listed in DEPLOYMENT.md
└─ .env.example
```

Layering rule: `api` → `users` / `credentials`; `users` → `agent` → `llm` / `sandbox`;
`credentials` → `llm`. Routes contain no business logic. `agent` doesn't know about HTTP or accounts.
`llm` and `sandbox` don't know about the agent.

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
document_versions (id uuid pk, owner_id uuid → auth.users, document_id uuid,   -- of any document, also a deleted one
           reason text check in ('open','auto','before-restore'),
           scene jsonb,              -- SceneData
           scene_hash text,          -- unique for each document
           scene_asset_ids jsonb, saved_at)
deleted_folders   (id uuid, owner_id uuid → auth.users, parent_id uuid,
           root_folder_id uuid,      -- the folder that the user deleted
           name text, deleted_at, primary key (owner_id, id))
deleted_documents (id uuid, owner_id uuid → auth.users, folder_id uuid, root_folder_id uuid,
           kind, title, content, asset_id, page_count, scene_asset_ids, deleted_at,
           primary key (owner_id, id))
study_sessions (id uuid pk, owner_id uuid → auth.users, notebook_id uuid,   -- a top-level folder, also a deleted one
           title, plan, starts_at, planned_minutes int,   -- null: not booked
           goals jsonb,              -- StudyGoal[]
           studied_seconds int, reviewed_at, created_at)
provider_credentials (owner_id uuid → auth.users, provider text check in ('openrouter', …, 'custom'),
           ciphertext text,          -- Fernet token; only the backend holds the key
           base_url text,            -- only for 'custom'; checked again whenever it is used
           updated_at, primary key (owner_id, provider))

plans         (id text pk, name, ai_runs_per_month, storage_limit_mb)       -- null: unlimited
profiles      (id uuid pk → auth.users, display_name, avatar_url)
subscriptions (user_id uuid pk → auth.users, plan_id → plans, status, current_period_start,
               current_period_end, cancel_at_period_end, stripe_customer_id, stripe_subscription_id)
ai_runs       (id uuid pk, user_id → auth.users (set null), is_guest, status, error_code, service, model,
               paid_by, counts_toward_plan, input_tokens, output_tokens, cost_usd, duration_ms, started_at)
reading_permissions (user_id uuid pk → auth.users, is_granted, text_version, answered_at,
               pseudonym)        -- the last two are filled in by the database
pro_waitlist  (user_id uuid pk → auth.users, joined_at)
admin.reading_answers (id, user_id → auth.users, is_granted, text_version, answered_at)
admin.activity_events (id, user_id → auth.users (set null), kind, detail, happened_at)
admin.users_overview, activity_feed, daily_stats, ai_usage, shared_notes, pro_waitlist   -- views for the owner
```

One database serves everyone, and row-level security keeps the users apart. That is the usual design for an
app like this. A database per user would multiply cost and migrations and add nothing that the policies do
not give.

**What users write**
- RLS on `folders`, `documents` and `provider_credentials`: `owner_id = auth.uid()` for select, insert,
  update and delete. `owner_id` defaults to `auth.uid()`.
- The folder foreign keys include `owner_id`. Foreign key checks bypass RLS, so this is what keeps a row
  from pointing at another user's folder. A trigger rejects folder cycles.
- `scene_asset_ids` lets us find the files of a document, and check whether another one still uses them,
  without downloading every scene. Deleting a document deletes the files that nothing else uses.
- Storage bucket `assets` (private). Objects live under `<user id>/<asset id>`, and policies allow
  access only to the owner's prefix. The storage limit of the plan is checked before an upload by the policy
  and after it by a trigger, which also sees parallel uploads and those through links.
- Triggers limit the number of documents and folders and the size of all content per account, so that nobody
  can fill the database for everyone.
- `document_versions`, `deleted_folders` and `deleted_documents` belong to their owner as well. Rows cannot
  be changed, and their times come from the database, so nobody can keep one for longer. A nightly job
  (`private.tidy_records`) removes what is older than 30 days, and versions whose document is gone for good.
- `study_sessions` belong to their owner, at most 5000 of them. The views in `admin` do not show them.
- `move_to_trash`, `restore_from_trash` and `delete_from_trash` take the id of a document or a folder and do all
  of their work or nothing. They run with the rights of the caller, so RLS applies.
- An account can have 500 versions with 25 MB, and the oldest make room for new ones. Recently deleted takes
  2000 documents, 2000 folders and 50 MB. There, nothing makes room, because the app promises 30 days: what
  does not fit is refused. Sizes are the compressed ones on disk.
- A file can only be deleted once nothing uses it (`private.is_asset_used`). Deleting an account removes all of
  them, because the server key is not bound to policies.
- `updated_at` is maintained by trigger.

**Accounts and plans**
- A trigger on `auth.users` creates the profile and a subscription to the free plan. If it fails, the
  sign-up goes through all the same, and a nightly job adds what is missing. The same job deletes sign-ups
  that were not confirmed within a day.
- Users read their own profile, subscription and run count, and all plans. The only thing they can change is
  `profiles.display_name`: the right to update is granted for that column alone.
- Limits are data. Changing a row in `plans` applies to everyone on the plan, changing `plan_id` in
  `subscriptions` to one user. The plan applies while the status is `active`, `trialing` or `past_due`,
  otherwise the free one does.
- There are no payments yet. The status has Stripe's words and there are columns for its ids and the billing
  period, so a webhook only has to write what it receives. The allowance follows the calendar month and not
  the billing period, which also suits yearly payments.

**Monitoring** (schema `admin`)
- For the owner, in Supabase's Table Editor. The API does not expose the schema, and `anon`, `authenticated`
  and `service_role` have no rights in it. The views run with the rights of the person who looks
  (`security_invoker`), so they would show nothing even if the schema were exposed by mistake.
- Triggers write the events: sign-up, document created or deleted, PDF added, plan changed, account deleted,
  and once per person and day that they worked on documents. An event that cannot be written is only logged.
- It shows activity, never content: no titles, no text, no drawings, no prompts. `shared_notes` is the one
  exception, see below.
- When an account is deleted, its events and runs stay without the reference to the user, so that sign-ups
  and costs of past days remain right. After a year, a nightly job (`private.tidy_records`, pg_cron) deletes
  events and runs.

**Notes that people share with the developer**
- `reading_permissions` holds one answer per user. Users read and change only their own, and only the answer
  and the version of the text: time and pseudonym come from the database. No row means no.
- `admin.shared_notes` shows the documents of those who agree right now to the present text. It is a view, so
  taking the permission back works at once. It names people by a random pseudonym that is stored with the
  answer. Folders, files, names and addresses are not in it.
- A trigger copies every answer to `admin.reading_answers`, because we have to be able to prove a permission
  after it was taken back. When that fails, a yes is refused and a no still counts.
- Strokes cannot be read in a table, so `npm run shared-notes` (`frontend/scripts/exportSharedNotes.ts`) turns
  the view into web pages with the code of the archive feature (3.9). It asks the database through the Supabase CLI
  as the owner of the project, and needs no key. Contents are checked like any other foreign data, and the
  pages allow no scripts.
- `admin.pro_waitlist` shows the addresses of those who want one email about Pro.

---

## 7. Design patterns index

| Pattern | Where | Why |
|---|---|---|
| Command | `canvas/commands` | Uniform undo/redo for drawing, edits and accepted AI changes |
| Strategy | `canvas/tools`, `llm/*_provider.py`, `agent/tools`, `study/model/plans.ts` | Swap behavior behind one interface |
| Chain of Responsibility | `llm/chain.py` | Ordered provider fallback |
| Adapter | `llm/anthropic_provider.py`, `llm/openai_provider.py` | Translate neutral messages to each API |
| Repository | `services/persistence` | Local vs cloud storage behind one interface |
| Factory | `createSceneStore`, `createAccountStore`, `create_app`, `llm/gateway.py` | Build configured objects in one place |
| Registry | canvas handles, raster providers, workspace actions, agent tool registry | Look up implementations by key |
| Observer | zustand stores, canvas `subscribe` | Decoupled change notification |
| Dependency inversion | `RasterProvider` | The canvas renders PDFs without depending on pdf.js |
| Dependency inversion | `NotebookAccess` | Study sessions belong to notebooks without depending on the workspace |
| Dependency inversion | `NoteLibrary` | The assistant reads other documents without depending on the workspace |

---

## 8. Configuration and deployment

The frontend runs on GitHub Pages under `/InnKI/`, the API on Railway, and the database on Supabase.
[DEPLOYMENT.md](./DEPLOYMENT.md) lists the settings and says how to deploy each part. The `.env.example`
files document the variables, which are read in `frontend/src/config/env.ts` and
`backend/app/core/config.py`. A new AI service is switched on by its key alone, and
`python -m scripts.check_keys` says whether it works.

Secrets never live in the repo. Backend secrets are Railway variables. Frontend values are public by
nature: the Supabase anon key is designed to be exposed, and RLS protects the data. The Supabase server key
is the opposite: it bypasses RLS and exists only on Railway (4.7). The auth settings are in
`supabase/config.toml`, which names the Google and SMTP credentials only as environment variables.

---

## 9. Testing

- **Frontend unit** (Vitest): geometry, placement, clustering, commands/history, SSE parser,
  proposal materialization, how results fit into written pages (`pagePlacement.test.ts`), repositories (with `fake-indexeddb`), components with logic of their own.
- **Frontend e2e** (Playwright, `frontend/e2e`): drawing with an emulated pen and touch, undo, eraser,
  lasso, tabs, split view, reload, PDF, AI proposals (accept, reject, failure), inline ask, offline start,
  damaged data, notebooks, booking and timing a session with a clock that the test sets, accounts, the question about reading notes, the waitlist, the notice before the first
  question and the security policy. The notice counts as read and the question as answered in all other
  tests. The tests run in Chromium against the production build under `/InnKI/`, with a stand-in for the
  agent API and for Supabase. `npm run e2e` builds and serves the app by itself.
  - Chromium runs all of them. WebKit, the engine of every browser on an iPad, leaves out the specs that
    are the same everywhere (`playwright.config.ts`). With `E2E_FIREFOX=1`, Firefox runs them too.
  - Only Chromium can be sent real pen and touch input. Elsewhere the events are made in the page
    (`e2e/support/syntheticPointer.ts`), so the browser does not act on them, for example by scrolling.
- **Backend** (pytest): protocol round-trips, sandbox allowlist and escape attempts, tools, the
  runner loop with a scripted fake provider, the fallback chain, routes (SSE framing, auth, limits).
- **CI** runs all of these on every push. Not covered by any automated test: real pens and tablets, Safari
  on a device, live Supabase and real models. Two scripts are run by hand: `backend/scripts/check_access.py` attacks the
  real database and API after a migration, and `eval_agent.py` checks the prompts against real models.
