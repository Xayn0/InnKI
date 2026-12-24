import { expect, it } from 'vitest';
import { env } from '@/config/env';
import type { DocumentContent, DocumentMeta } from '@/services/persistence';
import { documentMarkdown, type MarkdownSources } from './documentMarkdown';
import { contentOf, element, image, stroke, text } from './testFixtures';

const DOCUMENT: DocumentMeta = {
  id: 'd1',
  folderId: null,
  kind: 'draft',
  title: 'Linear algebra',
  createdAt: '2026-12-22T09:00:00Z',
  updatedAt: '2026-12-23T10:00:00Z',
};
const SOURCES: MarkdownSources = {
  exportedAt: '2026-12-23T12:00:00Z',
  pictures: [],
  fileAddress: (assetId) => `../files/${assetId}`,
};

it('describes a draft, its regions in reading order and its conversations', () => {
  const proof = { kind: 'markdown', title: 'Proof', markdown: 'Hence:\n\n$x = 0$' } as const;
  const content: DocumentContent = {
    ...contentOf(
      // Not in reading order.
      element('block', 'block', { data: proof, author: 'ai', y: 200 }),
      stroke('user', { width: 40, height: 20 }),
      // Next to the writing of the user, but not the same region.
      stroke('ai-1', { author: 'ai', groupId: 'answer', x: 45, width: 20, height: 20 }),
      stroke('ai-2', { author: 'ai', groupId: 'answer', x: 500, width: 20, height: 20 }),
      element('mark', 'annotation', {
        style: 'circle',
        color: 'ink.ai',
        note: 'Check',
        author: 'ai',
        y: 350,
      }),
      image('picture', 'sheet.png'),
    ),
    camera: { x: -40, y: 12.54, zoom: 1.254 },
    thread: [
      { id: 'm1', role: 'user', text: 'Check it', createdAt: '2026-12-23T10:01:00Z' },
      { id: 'm2', role: 'user', text: 'Other', createdAt: '2026-12-23T10:02:00Z', threadId: 't2' },
      { id: 'm3', role: 'assistant', text: 'Fine', createdAt: '2026-12-23T10:03:00Z' },
    ],
  };
  const pictures = [
    { path: 'a.png', aiPath: 'a%20-%20ai.png', bounds: { x: 0, y: 0, width: 400, height: 400 } },
  ];
  // The circle is a little larger than what it marks.
  expect(documentMarkdown(DOCUMENT, content, { ...SOURCES, pictures })).toBe(`# Linear algebra

- Kind: draft
- Paper: dots
- Size: 538.6 × 416.1 canvas units (x: -18.6, y: 0)
- Camera: x: -40, y: 12.5, zoom: 1.25
- Last changed: 2026-12-23T10:00:00Z
- Exported: 2026-12-23T12:00:00Z (InnKI ${env.appVersion})
- Pictures:
  - Canvas (x: 0, y: 0, 400 × 400 canvas units): [normal](a.png), [AI highlighted](a%20-%20ai.png)

## Regions

### 1. handwriting
- Author: user
- Place: x: 0, y: 0, 40 × 20 canvas units

### 2. handwriting
- Author: ai
- Place: x: 45, y: 0, 475 × 20 canvas units

### 3. image
- Author: user
- Place: x: 0, y: 0, 100 × 50 canvas units
- File: [../files/sheet.png](../files/sheet.png)

### 4. block (markdown)
- Author: ai
- Place: x: 0, y: 200, 100 × 50 canvas units
- Title: Proof

> Hence:
>
> $x = 0$

### 5. annotation (circle)
- Author: ai
- Place: x: 0, y: 350, 100 × 50 canvas units

> Check

## Conversations

### Conversation 1

**User** (2026-12-23T10:01:00Z):

> Check it

**Assistant** (2026-12-23T10:03:00Z):

> Fine

### Conversation 2

**User** (2026-12-23T10:02:00Z):

> Other
`);
});

it('says how many pages a PDF has, and where the original is', () => {
  const pdf: DocumentMeta = { ...DOCUMENT, kind: 'pdf', pageCount: 3, assetId: 'Sheet.pdf' };
  const markdown = documentMarkdown(pdf, contentOf(), SOURCES);
  expect(markdown).toContain('- Kind: pdf (3 pages)');
  expect(markdown).toContain('- Original PDF: [../files/Sheet.pdf](../files/Sheet.pdf)');
});

it('is short for an empty draft', () => {
  const markdown = documentMarkdown(DOCUMENT, contentOf(), SOURCES);
  expect(markdown).toContain('- Size: empty\n- Camera: default (fit content)');
  expect(markdown.endsWith('## Regions\n\nNothing is drawn or written here.\n')).toBe(true);
});

it('numbers the parts of a large canvas, and leaves out highlights that are not there', () => {
  const bounds = { x: 0, y: 0, width: 10, height: 10 };
  const pictures = [
    { path: '1.png', bounds },
    { path: '2.png', bounds },
  ];
  const content = contentOf(text('t', 'Text'));
  const markdown = documentMarkdown(DOCUMENT, content, { ...SOURCES, pictures });
  expect(markdown).toContain('  - Part 2 (x: 0, y: 0, 10 × 10 canvas units): [normal](2.png)\n');
});
