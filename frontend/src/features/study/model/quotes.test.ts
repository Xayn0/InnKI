import { describe, expect, it } from 'vitest';
import { DEEP, pickQuote, PLAYFUL, type Outcome } from './quotes';

const deepTexts = new Set([...DEEP.good, ...DEEP.bad].map(({ text }) => text));

/** The same numbers on every run. */
function createRandom(seed = 1): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function show(times: number, outcome: Outcome = 'good'): string[] {
  const random = createRandom();
  const shown: string[] = [];
  for (let index = 0; index < times; index += 1) {
    shown.unshift(pickQuote(outcome, shown.slice(0, 20), random).text);
  }
  return shown;
}

describe('pickQuote', () => {
  it('makes about every fifth one a deep one, and never two in a row', () => {
    const isDeep = show(2000).map((text) => deepTexts.has(text));
    const share = isDeep.filter(Boolean).length / isDeep.length;
    expect(share).toBeGreaterThan(0.17);
    expect(share).toBeLessThan(0.23);
    expect(isDeep.some((deep, index) => deep && isDeep[index + 1])).toBe(false);
  });

  it('does not repeat itself soon', () => {
    const shown = show(500, 'bad');
    const isRepeated = shown.some((text, index) =>
      shown.slice(index + 1, index + 3).includes(text),
    );
    expect(isRepeated).toBe(false);
  });

  it('fits the outcome', () => {
    const allowed = [...PLAYFUL.bad, ...DEEP.bad].map(({ text }) => text);
    expect(show(300, 'bad').every((text) => allowed.includes(text))).toBe(true);
  });
});

it('says where every quote of somebody else is from', () => {
  const all = [...PLAYFUL.good, ...PLAYFUL.bad, ...DEEP.good, ...DEEP.bad];
  expect(all.filter(({ author, source }) => Boolean(author) !== Boolean(source))).toEqual([]);
  expect(new Set(all.map(({ text }) => text)).size).toBe(all.length);
  expect([...DEEP.good, ...DEEP.bad].every(({ author }) => author)).toBe(true);
});
