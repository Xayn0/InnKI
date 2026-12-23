/**
 * The notes that people let the developer read, as web pages. Handwriting is stored as strokes, which
 * nobody can read in a table. Only scripts/exportSharedNotes.ts uses this; it is not part of the app.
 */
import type { DocumentKind } from '@/services/persistence';
import { escapeHtml } from '@/shared/lib/escapeHtml';
import { documentPage } from './documentPage';
import { PathNames } from './format';
import { readContent } from './readArchive';

/** A row of the view admin.shared_notes. */
export interface SharedNote {
  /** The pseudonym of a user. */
  person: string;
  title: string;
  kind: DocumentKind;
  created_at: string;
  last_changed_at: string;
  /** What someone else has stored, so nothing in it is taken for granted. */
  content: object;
  document_id: string;
}

export interface NotesPage {
  path: string;
  html: string;
}

/** One folder per person, and a list of everything in `index.html`. */
export function sharedNotesPages(notes: SharedNote[]): NotesPage[] {
  const names = new PathNames();
  const pages = notes.map((note) => ({
    note,
    path: names.reserve(`${note.person}/`, note.title, '.html'),
    html: notePage(note),
  }));
  const people = [...new Set(notes.map(({ person }) => person))].sort();
  const sections = people.map((person) => {
    const theirs = pages.filter(({ note }) => note.person === person);
    const items = theirs.map(({ note, path }) => {
      const address = path.split('/').map(encodeURIComponent).join('/');
      const changed = note.last_changed_at.slice(0, 10);
      return `<li><a href="${escapeHtml(address)}">${escapeHtml(note.title)}</a>, ${escapeHtml(changed)}</li>`;
    });
    return `<h2>${escapeHtml(person)}</h2>\n<ul>\n${items.join('\n')}\n</ul>`;
  });
  return [{ path: 'index.html', html: indexPage(sections) }, ...pages];
}

function notePage(note: SharedNote): string {
  const content = readContent(note.content);
  const document = {
    id: note.document_id,
    folderId: null,
    kind: note.kind,
    title: note.title,
    createdAt: note.created_at,
    updatedAt: note.last_changed_at,
  };
  // PDFs and pictures are not part of the permission. An empty frame shows where they are.
  const sources = { fileAddress: () => null, pageImages: new Map<string, string>() };
  return documentPage(document, content, content.scene, sources);
}

function indexPage(sections: string[]): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width">
<title>Shared notes</title>
</head>
<body>
<h1>Shared notes</h1>
<p>For your eyes only: do not pass these pages on, and do not give them to an AI service. Delete the folder after use.</p>
${sections.join('\n')}
</body>
</html>
`;
}
