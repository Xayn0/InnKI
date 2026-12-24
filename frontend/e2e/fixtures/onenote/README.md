# OneNote E2E test fixtures

These two small `.one` fixtures are used by `frontend/e2e/onenote.spec.ts` to test real client-side
OneNote parsing in Chromium against the production build:

- `onenote_desktop.one` (34 KB) — from [`msiemens/onenote.rs`](https://github.com/msiemens/onenote.rs)
  (`crates/parser/tests/samples/joplin/onenote_desktop.one`), licensed under **MPL-2.0**. Contains 3
  pages with pressure-sensitive ink strokes, typed text outlines, a table, and an image.
- `ink.one` (42 KB) — from [`laurent22/joplin`](https://github.com/laurent22/joplin/tree/dev/packages/onenote-converter)
  (`packages/onenote-converter/test-data/ink.one`), licensed under **MPL-2.0**. Contains 1 page with
  34 pressure-sensitive ink strokes and an outline.
