import { describe, expect, it } from 'vitest';
import { chatMessage, contentWith, textElement } from '../testFixtures';
import { mergeContent } from './mergeContent';

describe('mergeContent', () => {
  it('keeps additions from both sides, with mine first in paint order', () => {
    const seen = contentWith([textElement('a')]);
    const mine = contentWith([textElement('a'), textElement('mine')]);
    const stored = contentWith([textElement('a'), textElement('theirs')]);

    const { scene } = mergeContent(seen, mine, stored);

    expect(scene.order).toEqual(['a', 'mine', 'theirs']);
    expect(Object.keys(scene.elements).sort()).toEqual(['a', 'mine', 'theirs']);
  });

  it('applies deletions from both sides', () => {
    const seen = contentWith([textElement('a'), textElement('b'), textElement('c')]);
    const mine = contentWith([textElement('b'), textElement('c')]);
    const stored = contentWith([textElement('a'), textElement('b')]);

    const { scene } = mergeContent(seen, mine, stored);

    expect(scene.order).toEqual(['b']);
    expect(Object.keys(scene.elements)).toEqual(['b']);
  });

  it('takes an edit from whichever side made it', () => {
    const seen = contentWith([textElement('a', 'old'), textElement('b', 'old')]);
    const mine = contentWith([textElement('a', 'mine'), textElement('b', 'old')]);
    const stored = contentWith([textElement('a', 'old'), textElement('b', 'theirs')]);

    const { elements } = mergeContent(seen, mine, stored).scene;

    expect(elements).toMatchObject({ a: { text: 'mine' }, b: { text: 'theirs' } });
    expect(Object.keys(elements)).toHaveLength(2);
  });

  it('keeps both versions of what was edited on both sides, theirs below mine', () => {
    const seen = contentWith([textElement('a', 'old')]);
    const mine = contentWith([textElement('a', 'mine')]);
    const stored = contentWith([textElement('a', 'theirs')]);

    const { scene } = mergeContent(seen, mine, stored);

    expect(scene.order.map((id) => scene.elements[id])).toMatchObject([
      { id: 'a', text: 'mine', y: 0 },
      { text: 'theirs', y: 34 },
    ]);
  });

  it('makes no copy of what is only somewhere else', () => {
    const seen = contentWith([textElement('a')]);
    const mine = contentWith([{ ...textElement('a'), x: 50 }]);
    const stored = contentWith([{ ...textElement('a'), x: 90 }]);
    expect(mergeContent(seen, mine, stored).scene.elements).toEqual(mine.scene.elements);
  });

  it('keeps an edit of what the other side has removed', () => {
    const seen = contentWith([textElement('a', 'old'), textElement('b', 'old')]);
    const mine = contentWith([textElement('a', 'mine')]);
    const stored = contentWith([textElement('b', 'theirs')]);

    const { elements } = mergeContent(seen, mine, stored).scene;

    expect(elements).toMatchObject({ a: { text: 'mine' }, b: { text: 'theirs' } });
  });

  it('keeps chat messages of both sides in chronological order', () => {
    const first = chatMessage('first', '2026-01-01T10:00:00.000Z');
    const mine = chatMessage('mine', '2026-01-01T12:00:00.000Z');
    const theirs = chatMessage('theirs', '2026-01-01T11:00:00.000Z');

    const { thread } = mergeContent(
      contentWith([], [first]),
      contentWith([], [first, mine]),
      contentWith([], [first, theirs]),
    );

    expect(thread.map((message) => message.id)).toEqual(['first', 'theirs', 'mine']);
  });
});
