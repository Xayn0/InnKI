# InnKI: product spec

> **Inn** (the river) + **KI** (*Künstliche Intelligenz*). A smart scratchpad for thinking on paper.

## What it is

InnKI replaces the stack of scrap paper next to you while you solve a Codeforces problem, grind
linear algebra or try to make sense of a proof. You write with a pen (iPad, Android tablet,
Surface, Wacom/XP-Pen drawing tablet) or a mouse, and an AI assistant sits next to the page,
the way a coding assistant sits next to the editor in VS Code.

It is not made for organized, finished notes. InnKI is for the messy middle: drafts, attempts, erasing,
trying again. Since version 1.3 it also helps with getting to the desk in the first place: it books study
sessions, times them and shows honestly what became of them.

### The core loop

1. You scribble: `S = {1, 2, 3, 4}`.
2. You ask, by typing in the AI panel or by lassoing the scribble and tapping ✨:
   *"give me all subsets of S"*.
3. The AI reads your handwriting: what is on screen, or the whole canvas if you say so. It computes
   the answer (with a real math engine when exact computation matters), and **writes the result on
   the canvas** by hand, as you would, or typed if you prefer, right next to your work. It never covers
   your work and never lands far away.
   It fits into the page: the size of your letters, the thickness of your lines, the same left edge and
   line spacing, and in the section it belongs to. Inside a hand-drawn box or circle, results fill the
   interior with a comfortable margin, and you can ask to make them larger, smaller, or fill the space. If
   you divide the page with lines or gaps, matrices go to the matrices and not to the code, nothing crosses
   a line, and a new topic starts below the last one.
4. The result appears as a **pending change** (a dashed ghost with ✓ / ✗), like the inline diffs a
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
- **"Summarize my notes"**: a summary of the whole canvas in the chat.
- **"Put a summary on a new canvas"**: a new draft with titled sections, next to the current one. You read
  it before it is created.
- **"Clean up my notes"**: typeset text and formulas take the place of the handwriting. You can switch
  between the two before you accept, and one undo brings the handwriting back.

## Users and devices

- **Tablets first**: iPad + Apple Pencil, Android tablets with styluses, Surface. The whole UI must
  work with touch only, with large targets on coarse pointers.
- **Drawing tablets on a PC** (Wacom, XP-Pen, Huion over USB): pen pressure via Pointer Events.
- **Phones**, with a finger: writing starts at once in an open draft, and from there to a result on the
  canvas it takes two taps. The box to ask in stays above the on-screen keyboard.
- Laptop with mouse and trackpad: fully usable, including typed text.
- Installable as a **PWA** ("Add to Home Screen"), with a fast, offline-capable app shell.

## Functional scope (MVP)

### Ink canvas
- **Paper without an end**: a draft has a fixed corner at the top left, like a sheet in OneNote, and grows
  to the right and downwards with what is on it. A new draft is one screen, and there is always about one
  more screen of free paper after the last line. Ink ends at the top and left edge, and whatever is moved,
  pasted or typed stops there. Drafts from before keep everything where it was.
- Pan with a finger, two fingers, middle mouse, space+drag or the hand tool.
  Zoom with pinch, ctrl/⌘ + wheel, trackpad pinch or +/−. Zoom range 10%–800%.
- **Pen**: pressure-sensitive, smoothed, low latency (coalesced pointer events).
  Theme-aware colors (black ink turns light on dark paper), 3 sizes.
- **Highlighter**: translucent, drawn under the ink.
- **Draw and hold**: draw a rough line, arrow, rectangle, triangle or ellipse with the pen or
  highlighter and hold at the end to straighten it into ordinary ink; drag before lifting to adjust
  its size or angle, and undo once to return to the rough drawing. Can be turned off in Settings →
  Pen and touch.
- **Eraser**: stroke eraser. The pen's eraser button (while held) and its eraser end switch to it.
- **Pen buttons work as in OneNote**: one erases, the other one draws a lasso. The selection can
  then be dragged with the tip alone.
- **Ink is never lost**: only the user can remove what they wrote. Interrupted strokes, a resting
  hand must not delete anything.
- **Lasso**: free-form selection, then move, delete, duplicate, copy, or ✨ Ask AI about the selection.
  Picking a color or size changes what is selected and keeps it selected.
- **Text**: tap to type. It is saved while it is typed, and one undo takes back all of it.
- **Keyboard only**: T and Enter place a text on free paper, Enter opens the selected one, and the arrow
  keys move the selection, or the view if nothing is selected (Shift: farther). An outline shows when the
  canvas has the focus.
- **Palm rejection**: once a pen is detected, touch pans and zooms instead of drawing. A
  "draw with finger" toggle covers stylus-less tablets.
- **Undo / redo**: buttons, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, **two-finger tap = undo**,
  three-finger tap = redo.
- Paper: blank, dots (default), grid, lines.
- Paste images (e.g. a screenshot of the problem statement) and plain text. Both appear where the user is
  looking, selected and ready to be moved.
- **Never lost**: when only empty paper is on screen, a small button leads back to the notes.
- **Pen test** in the settings: a box to write in that shows whether the pen arrives as a pen, with its
  pressure and buttons, so that a problem with a tablet driver can be seen at once.

### Dashboard and notebooks
- **The app opens on the dashboard**, never in the middle of old notes. It shows the notebooks, one for each
  subject. Somebody new sees one large plus and little else.
- **A notebook is like a project in a code editor**: open one, and the explorer, tabs, search and "Upload PDF"
  are only about that one. Each remembers its own tabs. "All notebooks" (Alt+H) and the back button lead out.
- Notebooks can be renamed, shared as a file and deleted as a whole. Something can be moved to another one with
  "Move to…". Notes from before that were in no folder are the **loose notes**, which can be put into a new
  notebook with one tap.
- A tab that is only reloaded, as tablets do by themselves, comes back to the notebook it was in.

### Studying
- **Book a study session**: what, in which notebook (a new one unless you choose), when, how long, how, and if
  you like up to five goals. Two sessions cannot overlap. A booked one can be changed or cancelled until it
  begins.
- **Four ways to study**: Pomodoro (25/5), deep work (90/20), on and off (50/10) and freestyle, which counts up.
  Each says in a sentence what is known about it and links to the source. We make no claim that a study does not
  make: none shows that one of them suits a subject better.
- **The timer** is in the header of the dashboard and of every notebook, with or without a booking. A soft bell,
  which can be turned off, marks the breaks. It pauses itself when the device slept.
- **What counts**: the work of a timer, also in the background, without its breaks. Without a timer, a booked
  session counts while InnKI is on the screen.
- **Looking back**: after a session with goals, InnKI asks about one after the other, with room for a note, and
  then says something: mostly a joke, about every fifth time something to think about. It never interrupts
  writing, but waits in a message and on the dashboard. Jokes are about the session, never about the person.
- **The study page** shows as little as possible. The week lists what is booked, without the empty hours. The
  tracker has one box per day: green if at least half of what was booked was studied, half green for less, a red
  dot if nothing, and gray if nothing was booked. Then where the time went, and at which time of the day booked
  sessions are kept, with one sentence of advice only when the difference is clear.
- InnKI cannot remind anybody while it is closed. It does not pretend to.

### Workspace (as calm as Claude Code)
- **Quiet look**: warm neutrals that lie close together, soft surfaces instead of lines and shadows,
  one accent color. The AI has no color or badge of its own.
- **Two side panels** with a matching button in each upper corner: the explorer on the left (Ctrl+B), the
  assistant on the right (Ctrl+Alt+B). The buttons stay where they are whether a panel is open or not.
  A dot on the right one says that an answer is on its way or changes are waiting.
- **Little moves** when a panel opens or closes: it slides over the canvas, what you wrote stays in its
  place on the screen, and only tabs and toolbar glide along. At the left edge of a draft, the page glides
  along, too, and stays next to the panel. A PDF page stays in the middle.
- **Explorer sidebar**: folders, drafts and PDFs. New draft, new folder, upload PDF, open file, rename,
  share as file, delete, move to folder. Collapsible; on tablets it becomes a drawer.
- **Several items at once**, as in any file manager: Ctrl or Shift and a click, Ctrl+A, Shift and the arrow
  keys, or a rectangle drawn from an empty place. Drag them into a folder, or use the menu to share, move or
  delete them together. Several selected rows can be grabbed anywhere, a single one by its icon or name.
  A closed folder stays closed when something is dropped on it. A moved selection can be put back with
  Undo or Ctrl+Z. With a finger, hold an item and move
  on to drag it, or choose "Select" in its menu and tap the others. PDFs from the desktop can be dropped
  on a folder, and `.innki` files (or downloaded `.zip` backups) can be dropped anywhere on the app or
  onto a folder.
- **Sharing as a file** (`.innki`): share any document, folder or multi-selection from the explorer menu
  (or the open document from the command palette). On devices that support sharing files, InnKI opens the
  system share sheet; otherwise it downloads `<name>.innki`. Shared files hold the chosen documents,
  folders, PDFs, pictures, ink, typed text, blocks and AI conversations — never any account data or
  unselected titles — plus plain Markdown, HTML and PNG pictures (with AI content tinted separately) so
  people and AI agents can read them without InnKI. Installed PWAs register for `.innki` files.
- **Export to hand in**: "Export as PDF" and "Export as picture" in the menu of a document (explorer,
  tab, canvas menu, command palette). A draft becomes A4 pages that break between lines; an annotated PDF
  keeps its pages, with selectable text, and gets the notes on top. A picture is a PNG on white of the
  draft or the selection, split if it is too long, and a selection can also be copied as a picture.
  Always dark ink on white, without the paper pattern. Long exports show progress and can be cancelled.
- **Tabs**: every opened document is a tab. Switch without closing anything.
- **Split view**: open two documents side by side, e.g. a PDF on the left and a draft on the right.
- **Quick open** (Ctrl+P) for the open notebook, or for all of them on the dashboard, and a command palette
  (Ctrl+K).
- **Version history**: earlier states of a canvas or annotated PDF are kept automatically while you
  work (for up to 30 days). Open it from the document menu, tab menu or command palette to preview
  earlier states, restore one as a single undo step (keeping the AI conversation as it is), or open
  it as a new draft.
- **Recently deleted**: deleted documents and folders wait at the bottom of the explorer for 30 days,
  from where they can be restored completely (to their original folder, or to the top level if that
  folder is gone) or deleted permanently. Nothing has to leave earlier to make room. When something does not
  fit, InnKI says so and asks before it deletes that for good.
- Light and dark theme.

### PDFs
- Open a PDF in a tab. Pages render crisply at any zoom.
- Ink directly on the pages (annotate a problem sheet). The AI sees the pages you are looking at,
  both as an image and as extracted text.
- Ask about a PDF exactly like about a canvas. The suggestions and the wording are about its pages.

### Import from OneNote
- Import `.one` sections, `.onepkg` notebooks (Windows export), or `.zip` notebook exports (OneNote
  for the web, personal accounts) from the explorer menu, the command palette, or by dropping them
  onto the app. Everything runs locally in the browser; nothing is sent to a server.
- Sections become folders and pages become editable drafts with real pressure-sensitive handwriting,
  highlighters, typed text, Markdown tables, and pictures. Unsupported items (such as audio
  recordings or password-protected sections) are left out and named in a summary at the end.

### AI assistant
- Right-side panel (a sheet on tablets) built around **conversations**. It shows the open one as a quiet
  transcript, with an activity log ("Reading your handwriting…", "Computing 2⁴ subsets…") and
  pending-change controls (Accept all / Reject all). Its title leads to the earlier conversations about
  the document, to continue or delete them.
- **Write** (default): may write on the canvas. **Ask**: chat only.
- **What the AI looks at**: "Visible area" (default), which is everything on the screen at any zoom, or
  "Whole canvas", and always the selection when something is lassoed. Of a document that is too long to show completely, it gets the part around what
  is on screen.
- **Other notes**: a question about one document can use others, as in "solve this with the method from my
  lecture notes". The @ button next to "Visible area", or typing @, opens a list to search. Up to three notes
  stay with the conversation until they are removed. With "Look into my other notes when it helps" (off at
  first), the AI sees the titles of the latest documents and opens up to three by itself. It only reads them,
  and names the note where that helps. Nothing is sent before the user asks something. There is no search for a
  topic in handwriting yet, because handwriting has no text.
- **How results look**: "Handwriting" (default) or "Typed".
- Quick actions: *Summarize*, *Clean up*, *Compute*, *Check my work*, *Next step*, *Explain*.
- **New drafts** by the AI appear in the thread as a card to read, with Create and Discard. With
  auto-accept they are created right away, and a notice says where. Cleaning up never happens without
  asking, because it removes handwriting.
- Inline ask: lasso, then ✨, then a small prompt next to the selection.
- Model picker: **Auto**, plus specific models. With the user's own account, Auto starts at the best Claude;
  otherwise InnKI pays for Claude Haiku and goes on to free models when that is not available, because there
  is no money for AI. Waiting is bad: a model that does not answer is left for the next, and after about 30
  seconds the app says what the user can do. The free models can be chosen by name as well, each with who runs it
  and how far its allowance goes. Those that have no key yet are listed too, and a question to one says so.
- **Before the very first question** in a browser, a short notice says that questions go to AI companies, that
  providers of free models may keep them, and to leave out what is confidential. It is not shown when only the
  user's own AI account can answer.
- **Bring your own AI**: "Connect OpenRouter" (OAuth) or paste an API key. Users then pay for their
  own usage. A guest's key stays in the open tab; an account stores it encrypted.

### Accounts
- **Guest mode** needs no sign-up. Drafts are saved locally in the browser (IndexedDB).
- **Sign in** with Google, or with email and password, to sync drafts and PDFs across devices.
  Offer to import local drafts on first sign-in.
- Email addresses are confirmed, and a forgotten password is replaced through a link in an email.
- **Plans** limit the AI answers per month and the space for files. The settings show what is used. At the
  limit, the assistant says when it renews and offers to connect an AI account of one's own. There are no
  payments, so nothing in the app names a price or offers an upgrade. Instead, there is a **waitlist for
  Pro**: join or leave it in the settings, and get one email when Pro is available. No promises about dates
  or features.
- **May the developer read my notes?** is asked once after the first sign-in, with two equal answers. The app
  works the same either way, and the answer can be changed in the settings at any time. Uploaded files are
  never included, and the developer sees a random name instead of the person.
- **The user's data is theirs**: they can download everything in one file that is readable without InnKI and
  can be opened again, sign out on all devices, and delete the account with all that belongs to it.
- A privacy page and terms say in plain words what is stored, where, and what the operator can see. They
  promise nothing that InnKI cannot ensure: it is an early test version without backups, for people from 16.

## Non-goals for the MVP
Real-time collaboration, automatic handwriting recognition while writing,
native apps.

## Quality bar
- Ink must feel as good as a native notes app: no lag, smooth curves, pressure visible.
- The AI's output must be *correct* (exact math is computed, not guessed), *well placed* and
  *well formatted* (KaTeX math, real tables).
- The code must read as if written by a careful senior engineer. See [ARCHITECTURE.md](./ARCHITECTURE.md)
  and [CONVENTIONS.md](CONVENTIONS.md).
