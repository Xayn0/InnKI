import { describe, expect, it } from 'vitest';
import { startsMention } from './mention';

describe('startsMention', () => {
  it.each([
    ['the first letter', '', '@', 1],
    ['a new word', 'use ', 'use @', 5],
    ['a word in the middle', 'use  please', 'use @ please', 5],
    ['a new line', 'use\n', 'use\n@', 5],
  ])('takes an @ for the name of a note as %s', (_, before, after, caret) => {
    expect(startsMention(before, after, caret)).toBe(true);
  });

  it.each([
    ['within a word', 'me', 'me@', 3],
    ['when something else is typed after it', '@', '@a', 2],
    ['when the letter behind it is deleted', '@a', '@', 1],
    ['when it is pasted with more text', '', 'a @', 3],
  ])('does not %s', (_, before, after, caret) => {
    expect(startsMention(before, after, caret)).toBe(false);
  });
});
