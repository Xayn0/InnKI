# Changelog

What changes for the people who use InnKI. The version is set in `frontend/package.json` and
`backend/pyproject.toml`, and the settings show it.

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
