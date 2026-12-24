import { expect, it } from 'vitest';
import { createEmptyScene } from '@/features/canvas';
import { sharedNotesPages, type SharedNote } from './sharedNotes';

const BASE = { author: 'user', createdAt: 0, x: 0, y: 0, width: 100, height: 40 };

function note(person: string, title: string, elements: object[] = []): SharedNote {
  const scene = {
    ...createEmptyScene(),
    elements: Object.fromEntries(elements.map((element, index) => [`e${index}`, element])),
  };
  const thread = [{ id: 'm', role: 'user', text: 'Why <b>?', createdAt: '2026-12-23T00:00:00Z' }];
  return {
    person,
    title,
    kind: 'draft',
    created_at: '2026-12-22 10:00:00+00',
    last_changed_at: '2026-12-23 10:00:00+00',
    content: { scene, camera: null, thread },
    document_id: title,
  };
}

it('makes a page per document, in a folder per person, and a list of them', () => {
  const [index, ...pages] = sharedNotesPages([
    note('Person b', 'Sets'),
    note('Person a', '<Graphs>'),
    note('Person b', 'Sets'),
  ]);
  expect(pages.map(({ path }) => path)).toEqual([
    'Person b/Sets.html',
    'Person a/Graphs.html',
    'Person b/Sets (2).html',
  ]);
  expect(index?.path).toBe('index.html');
  expect(index?.html).toContain('<a href="Person%20b/Sets%20(2).html">Sets</a>, 2026-12-23');
  expect(index?.html).toContain('&lt;Graphs&gt;');
});

it('shows handwriting and conversations, but neither pictures nor broken parts', () => {
  const [, page] = sharedNotesPages([
    note('Person a', 'Sets', [
      {
        ...BASE,
        id: 'e0',
        type: 'stroke',
        tool: 'pen',
        color: 'ink.blue',
        size: 4,
        points: [0, 0, 0.5, 50, 20, 0.5],
        simulatePressure: false,
      },
      { ...BASE, id: 'e1', type: 'image', assetId: 'secret-file' },
      { ...BASE, id: 'e2', type: 'text', text: 5 },
    ]),
  ]);
  expect(page?.html).toContain('<path ');
  expect(page?.html).toContain('Why &lt;b&gt;?');
  expect(page?.html).not.toContain('secret-file');
});
