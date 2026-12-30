import { describe, expect, it } from 'vitest';

const SOURCE_FILES = import.meta.glob<string>(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!../../**/*.spec.{ts,tsx}'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

const EFFECT_PATTERN = /\buse(Layout)?Effect\b/;

describe('no useEffect rule', () => {
  it('forbids useEffect and useLayoutEffect in production frontend source files', () => {
    const entries = Object.entries(SOURCE_FILES);
    expect(entries.length).toBeGreaterThan(0);

    const offenders = entries
      .filter(([, content]) => EFFECT_PATTERN.test(content))
      .map(([path]) => path);

    expect(offenders).toEqual([]);
  });
});
