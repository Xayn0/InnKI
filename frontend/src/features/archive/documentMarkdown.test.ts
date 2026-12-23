import { describe, expect, it } from 'vitest';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import type { DocumentContent, DocumentMeta } from '@/services/persistence';
import { documentMarkdown, findDocumentRegions } from './documentMarkdown';

const BASE = { createdAt: 0, width: 120, height: 30 };

function doc(overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id: 'd1',
    folderId: null,
    kind: 'draft',
    title: 'Linear algebra',
    createdAt: '2026-12-22T09:00:00Z',
    updatedAt: '2026-12-23T10:00:00Z',
    ...overrides,
  };
}

describe('documentMarkdown', () => {
  it('describes document metadata, regions in reading order with author, and conversations', () => {
    const scene: SceneData = {
      ...createEmptyScene('dots'),
      elements: {
        // Placed lower down, should come after top row in reading order.
        aiBlock: {
          ...BASE,
          id: 'aiBlock',
          author: 'ai',
          type: 'block',
          x: 20,
          y: 200,
          width: 300,
          height: 100,
          data: { kind: 'markdown', title: 'Proof', markdown: 'Hence $\\det(A) = 0$.' },
        },
        userStroke1: {
          ...BASE,
          id: 'userStroke1',
          author: 'user',
          type: 'stroke',
          x: 20,
          y: 20,
          width: 40,
          height: 20,
          tool: 'pen',
          color: 'ink.default',
          size: 3,
          points: [0, 0, 0.5, 40, 20, 0.5],
          simulatePressure: false,
        },
        // Adjacent AI handwriting must stay separate from user handwriting.
        aiStroke1: {
          ...BASE,
          id: 'aiStroke1',
          author: 'ai',
          groupId: 'ai-answer-1',
          type: 'stroke',
          x: 70,
          y: 20,
          width: 50,
          height: 20,
          tool: 'pen',
          color: 'ink.ai',
          size: 3,
          points: [0, 0, 0.5, 50, 20, 0.5],
          simulatePressure: false,
        },
        typed: {
          ...BASE,
          id: 'typed',
          author: 'user',
          type: 'text',
          x: 200,
          y: 20,
          width: 180,
          height: 24,
          text: 'Let $A \\in \\mathbb{R}^{2\\times 2}$',
          fontSize: 18,
          color: 'ink.blue',
        },
        mark: {
          ...BASE,
          id: 'mark',
          author: 'ai',
          type: 'annotation',
          x: 20,
          y: 350,
          width: 60,
          height: 30,
          style: 'circle',
          color: 'ink.ai',
          note: 'Check sign',
        },
      },
      order: ['aiBlock', 'userStroke1', 'aiStroke1', 'typed', 'mark'],
    };

    const content: DocumentContent = {
      scene,
      camera: { x: -40, y: 12.5, zoom: 1.25 },
      thread: [
        { id: 'm1', role: 'user', text: 'Check my proof', createdAt: '2026-12-23T10:01:00Z' },
        {
          id: 'm2',
          role: 'assistant',
          text: 'Sign error on line 2.',
          createdAt: '2026-12-23T10:01:05Z',
        },
        {
          id: 'm3',
          role: 'user',
          text: 'Second thread',
          createdAt: '2026-12-23T11:00:00Z',
          threadId: 't2',
        },
      ],
    };

    const regions = findDocumentRegions(scene);
    expect(regions.map(({ kind, author }) => `${kind}:${author}`)).toEqual([
      'handwriting:user',
      'handwriting:ai',
      'text:user',
      'block (markdown):ai',
      'annotation (circle):ai',
    ]);

    const md = documentMarkdown(doc(), content, scene, {
      appVersion: '1.1',
      exportedAt: '2026-12-23T12:00:00Z',
      fileAddress: () => null,
      pictures: [
        {
          path: 'Linear%20algebra.png',
          aiPath: 'Linear%20algebra%20-%20ai.png',
          bounds: { x: 0, y: 0, width: 400, height: 400 },
        },
      ],
    });

    expect(md).toContain('# Linear algebra');
    expect(md).toContain('- Kind: draft');
    expect(md).toContain('- Camera: x: -40, y: 12.5, zoom: 1.25');
    expect(md).toContain('- Exported: 2026-12-23T12:00:00Z (InnKI 1.1)');
    expect(md).toContain('Linear%20algebra%20-%20ai.png');
    expect(md).toContain('### 1. handwriting');
    expect(md).toContain('- Author: user');
    expect(md).toContain('### 2. handwriting');
    expect(md).toContain('- Author: ai');
    expect(md).toContain('Let $A \\in \\mathbb{R}^{2\\times 2}$');
    expect(md).toContain('Hence $\\det(A) = 0$.');
    expect(md).toContain('Check sign');
    expect(md).toContain('## Conversations');
    expect(md).toContain('### Conversation 1');
    expect(md).toContain('### Conversation 2');
    expect(md).toContain('Sign error on line 2.');
  });

  it('notes PDF kind and page count and empty drafts cleanly', () => {
    const scene = createEmptyScene('blank');
    const md = documentMarkdown(
      doc({ kind: 'pdf', pageCount: 3, assetId: 'pdf-1' }),
      { scene, camera: null, thread: [] },
      scene,
      {
        appVersion: '1.1',
        exportedAt: '2026-12-23T12:00:00Z',
        fileAddress: () => '../files/Sheet.pdf',
        pictures: [],
      },
    );
    expect(md).toContain('- Kind: pdf (3 pages)');
    expect(md).toContain('- Size: empty');
    expect(md).toContain('- Camera: default (fit content)');
    expect(md).toContain('../files/Sheet.pdf');
    expect(md).toContain('Nothing is drawn or written here.');
  });
});
