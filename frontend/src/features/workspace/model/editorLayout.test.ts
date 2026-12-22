import { describe, expect, it } from 'vitest';
import {
  activateTab,
  closeTab,
  createEditorLayout,
  focusedDocumentId,
  mergedTabs,
  moveTab,
  moveToOtherGroup,
  openDocument,
  parseEditorLayout,
  retainDocuments,
  splitRight,
  type EditorLayout,
} from './editorLayout';

const LEFT = 'group-1';
const RIGHT = 'group-2';

/** "a b* | c*": groups separated by "|", the active tab marked with "*". */
function show(layout: EditorLayout): string {
  return layout.groups
    .map(({ tabs, activeTab }) => tabs.map((id) => (id === activeTab ? `${id}*` : id)).join(' '))
    .join(' | ');
}

function open(...documentIds: string[]): EditorLayout {
  return documentIds.reduce(openDocument, createEditorLayout());
}

/** Left: a b*, right: c* (focused). */
function split(): EditorLayout {
  return moveToOtherGroup(open('a', 'b', 'c'), { groupId: LEFT, documentId: 'c' });
}

describe('openDocument', () => {
  it('adds a tab after the active one', () => {
    const layout = activateTab(open('a', 'b'), { groupId: LEFT, documentId: 'a' });
    expect(show(openDocument(layout, 'c'))).toBe('a c* b');
  });

  it('reveals a document that the other group already shows', () => {
    const layout = openDocument(split(), 'a');
    expect(show(layout)).toBe('a* b | c*');
    expect(layout.focusedGroupId).toBe(LEFT);
  });
});

describe('closeTab', () => {
  it('activates the right neighbor, or the left one at the end', () => {
    const middle = activateTab(open('a', 'b', 'c'), { groupId: LEFT, documentId: 'b' });
    expect(show(closeTab(middle, { groupId: LEFT, documentId: 'b' }))).toBe('a c*');
    expect(show(closeTab(open('a', 'b'), { groupId: LEFT, documentId: 'b' }))).toBe('a*');
  });

  it('removes an emptied group and focuses the other one', () => {
    const layout = closeTab(split(), { groupId: RIGHT, documentId: 'c' });
    expect(show(layout)).toBe('a b*');
    expect(focusedDocumentId(layout)).toBe('b');
  });

  it('keeps one empty group after the last tab', () => {
    const layout = closeTab(open('a'), { groupId: LEFT, documentId: 'a' });
    expect(layout).toEqual(createEditorLayout());
  });
});

describe('splitRight', () => {
  it('shows the document in both groups and focuses the new one', () => {
    const layout = splitRight(open('a'), 'a');
    expect(show(layout)).toBe('a* | a*');
    expect(layout.focusedGroupId).toBe(RIGHT);
  });

  it('uses the other group when there is one', () => {
    const layout = activateTab(split(), { groupId: LEFT, documentId: 'a' });
    expect(show(splitRight(layout, 'a'))).toBe('a* b | c a*');
  });
});

describe('moveTab', () => {
  it.each([
    ['a', 3, 'b c a*'],
    ['a', 2, 'b a* c'],
    ['a', 1, 'a* b c'],
    ['c', 0, 'c* a b'],
  ])('reorders %s to position %i', (documentId, index, expected) => {
    const tab = { groupId: LEFT, documentId };
    expect(show(moveTab(open('a', 'b', 'c'), tab, { groupId: LEFT, index }))).toBe(expected);
  });

  it('moves between groups and drops an emptied group', () => {
    const tab = { groupId: RIGHT, documentId: 'c' };
    expect(show(moveTab(split(), tab, { groupId: LEFT, index: 0 }))).toBe('c* a b');
  });

  it('replaces a duplicate in the target group', () => {
    const both = splitRight(open('a', 'b'), 'b');
    const tab = { groupId: RIGHT, documentId: 'b' };
    expect(show(moveTab(both, tab, { groupId: LEFT, index: 0 }))).toBe('b* a');
  });
});

describe('moveToOtherGroup', () => {
  it('does nothing for the only tab', () => {
    const layout = open('a');
    expect(moveToOtherGroup(layout, { groupId: LEFT, documentId: 'a' })).toBe(layout);
  });
});

describe('retainDocuments', () => {
  it('closes the tabs of missing documents', () => {
    expect(show(retainDocuments(split(), new Set(['a'])))).toBe('a*');
  });
});

describe('mergedTabs', () => {
  it('lists every document once, preferring the focused group', () => {
    const layout = splitRight(open('a', 'b'), 'b');
    expect(mergedTabs(layout)).toEqual([
      { groupId: LEFT, documentId: 'a' },
      { groupId: RIGHT, documentId: 'b' },
    ]);
  });
});

describe('parseEditorLayout', () => {
  it('restores a saved layout', () => {
    expect(parseEditorLayout(JSON.stringify(split()))).toEqual(split());
  });

  it.each([null, '', '{', '[]', '{"groups":[],"focusedGroupId":"group-1"}'])(
    'falls back to an empty layout for %j',
    (json) => expect(parseEditorLayout(json)).toEqual(createEditorLayout()),
  );
});
