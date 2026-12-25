# Changelog

What changes for the people who use InnKI. The version is set in `frontend/package.json` and
`backend/pyproject.toml`, and the settings show it.

## 1.3.0

### New
- **Notebooks.** InnKI opens on a dashboard with one notebook for each subject. Inside of one, you see only what
  belongs to it. Your folders have become notebooks, and drafts without a folder are under "Loose notes".
- **Book a study session.** Say what, when and how long, choose how you want to work, and set goals if you like.
- **A study timer** in the header, with Pomodoro, deep work, on and off, and freestyle. Each says what research
  knows about it.
- **A study page** with your week, a green or red box for every day you booked something, where your hours went,
  and at which time of the day you really show up.
- **Looking back.** After a session, InnKI asks whether you reached your goals, and has a comment.

### Changed
- "Go to document" searches the open notebook. On the dashboard, it searches all of them.
- The example no longer opens by itself. You find it on the empty dashboard.

## 1.2.0

### New
- **Free models by name.** The model menu lists each free model, who runs it and about how far it goes in a day.
  One that is not set up yet says so.

### Fixed
- A box, circle or other outline drawn in several strokes, with gaps at its corners, is now seen as one. "In the
  rectangle" puts the answer in it, and not next to it.
- The assistant knows what it did on the canvas and whether you accepted it. Asked about it, it no longer makes
  up a reason or offers to do what is already done.
- On a page with a lot on it, the last free model refused every question. The assistant gives up less often now
  when the others are busy.
- An answer that needs several steps waits for a service that is back within a minute, instead of breaking off.

## 1.1.0

### New
- **A page with a corner.** A draft begins at the top left and grows to the right and downwards.
- **Version history.** Earlier states of a document are kept for 30 days and can be looked at and restored.
  Deleted documents wait under "Recently deleted" for as long.
- **Other notes in a question.** Type @ to let the assistant read up to three other documents, or allow it to
  look for the right one itself.
- **Import from OneNote** with real ink: `.one`, `.onepkg`, or the ZIP from OneNote on the web.
- **Export** a document as a PDF or a picture. Annotated PDFs keep their pages.
- **Share as file.** A document or folder in one `.innki` file, with its files and conversations, and with a
  readable copy inside.
- **Clean shapes.** Keep the pen still at the end of a rough line, arrow, box, triangle or circle.

### Better
- The assistant sees everything that is on the screen, also when somebody writes large and zoomed out.
- Its answers have the size, thickness, slant and line spacing of the writing around them, stay within the
  section they belong to, and put matrices side by side.
- When a model is busy or silent, the next one is asked at once. "Auto" starts with Claude Haiku.
- Marks, notes and typed answers stay readable at every zoom.

### Fixed
- Several ways in which work could get lost or reach the next person at the same device, for example when a
  browser crashed offline, or when the user changed during an import.

## 1.0.0

The first version in real use: handwriting on an endless canvas, an assistant that writes onto it, PDFs, folders,
tabs, split view, and optional accounts.
