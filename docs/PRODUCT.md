# InnKI: product spec

> **Inn** (the river) + **KI** (*Künstliche Intelligenz*). A smart scratchpad for thinking on paper.

## What it is

InnKI replaces the stack of scrap paper next to you while you solve a Codeforces problem, grind
linear algebra or try to make sense of a proof. You write with a pen (iPad, Android tablet,
Surface, Wacom/XP-Pen drawing tablet) or a mouse, and an AI assistant sits next to the page,
the way a coding assistant sits next to the editor in VS Code.

It is **not** a notebook. Notes apps are for organized, finished notes. InnKI is for the messy
middle: drafts, attempts, erasing, trying again.

### The core loop

1. You scribble: `S = {1, 2, 3, 4}`.
2. You ask, by typing in the AI panel or by lassoing the scribble and tapping ✨:
   *"give me all subsets of S"*.
3. The AI reads your handwriting from an image of the canvas, computes the answer (with a real
   math engine when exact computation matters), and **writes the result on the canvas**, right
   next to your work. It never covers your work and never lands far away.
4. The result appears as a **pending change** (violet ghost with ✓ / ✗), like the inline diffs a
   coding agent proposes. Accept it, reject it, or turn on
   auto-accept for new content.
5. The chat panel stays quiet. The AI only writes paragraphs in the chat when you ask it a question.

More examples the AI must handle well:
- Draw a graph and ask for its **adjacency list / adjacency matrix**: it gets a table next to the drawing.
- Write `f_n(x) = …` and ask to **compute f₁ … f₇**: it gets a clean table of results.
- **"Check my work"**: the AI circles the wrong step and adds a one-line note next to it.
- **"Plot this"**: it gets a function plot next to the formula.
- **"Draw this adjacency list as a graph"**: it gets a node-link diagram.
- **"Why is step 3 valid?"**: the AI answers in the chat (a question, so the chat is right).

## Users and devices

- **Tablets first**: iPad + Apple Pencil, Android tablets with styluses, Surface. The whole UI must
  work with touch only, with large targets on coarse pointers.
- **Drawing tablets on a PC** (Wacom, XP-Pen, Huion over USB): pen pressure via Pointer Events.
- Laptop with mouse and trackpad: fully usable, including typed text.
- Installable as a **PWA** ("Add to Home Screen"), with a fast, offline-capable app shell.

## Functional scope (MVP)

### Ink canvas
- Infinite canvas. Pan with a finger, two fingers, middle mouse, space+drag or the hand tool.
  Zoom with pinch, ctrl/⌘ + wheel, trackpad pinch or +/−. Zoom range 10%–800%.
- **Pen**: pressure-sensitive, smoothed, low latency (coalesced pointer events).
  Theme-aware colors (black ink turns light on dark paper), 3 sizes.
- **Highlighter**: translucent, drawn under the ink.
- **Eraser**: stroke eraser. The pen's eraser button (while held) and its eraser end switch to it.
- **Pen buttons work as in OneNote**: one erases, the other one draws a lasso. The selection can
  then be dragged with the tip alone.
- **Ink is never lost**: only the user can remove what they wrote. Interrupted strokes, a resting
  hand must not delete anything.
- **Lasso**: free-form selection, then move, delete, duplicate, copy, or ✨ Ask AI about the selection.
- **Text**: tap to type (keyboard users).
- **Palm rejection**: once a pen is detected, touch pans and zooms instead of drawing. A
  "draw with finger" toggle covers stylus-less tablets.
- **Undo / redo**: buttons, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, **two-finger tap = undo**,
  three-finger tap = redo.
- Paper: blank, dots (default), grid, lines.
- Paste images (e.g. a screenshot of the problem statement).

### Workspace (VS Code-style, Notion-calm)
- **Explorer sidebar**: folders, drafts and PDFs. New draft, new folder, upload PDF, rename,
  delete, move to folder. Collapsible; on tablets it becomes a drawer.
- **Tabs**: every opened document is a tab. Switch without closing anything.
- **Split view**: open two documents side by side, e.g. a PDF on the left and a draft on the right.
- **Quick open** (Ctrl+P) and a command palette (Ctrl+K).
- Light and dark theme.

### PDFs
- Open a PDF in a tab. Pages render crisply at any zoom.
- Ink directly on the pages (annotate a problem sheet). The AI sees the pages you are looking at,
  both as an image and as extracted text.

### AI assistant
- Right-side panel (a sheet on tablets) with a thread per document, an activity log
  ("Reading your handwriting…", "Computing 2⁴ subsets…"), and pending-change controls
  (Accept all / Reject all).
- **Agent mode** (default): may write on the canvas. **Ask mode**: chat only.
- **Context chip**: "Selection" (lassoed items) or "Visible area".
- Quick actions: *Compute*, *Check my work*, *Next step*, *Explain*.
- Inline ask: lasso, then ✨, then a small prompt next to the selection.
- Model picker: **Auto** (the best model available), plus specific models.
- **Bring your own AI**: "Connect OpenRouter" (OAuth) or paste an API key. Users then pay for their
  own usage. A guest's key stays in the open tab; an account stores it encrypted.

### Accounts
- **Guest mode** needs no sign-up. Drafts are saved locally in the browser (IndexedDB).
- **Sign in** (email + password via Supabase) to sync drafts and PDFs across devices.
  Offer to import local drafts on first sign-in.

## Non-goals for the MVP
Real-time collaboration, handwriting-to-text conversion of whole pages, shape recognition,
an AI that sees other documents, native apps.

## Quality bar
- Ink must feel as good as a native notes app: no lag, smooth curves, pressure visible.
- The AI's output must be *correct* (exact math is computed, not guessed), *well placed* and
  *well formatted* (KaTeX math, real tables).
- The code must read as if written by a careful senior engineer. See [ARCHITECTURE.md](./ARCHITECTURE.md)
  and [CLAUDE.md](../CLAUDE.md).
