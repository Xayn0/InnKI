import { describe, expect, it } from 'vitest';
import { cssColorOf, parseColorToken } from './inkColor';

describe('inkColor', () => {
  it('maps theme-aware palette keys and aliases', () => {
    expect(parseColorToken('red')).toBe('ink.red');
    expect(parseColorToken('  BLUE  ')).toBe('ink.blue');
    expect(parseColorToken('black')).toBe('ink.default');
    expect(parseColorToken('default')).toBe('ink.default');
    expect(parseColorToken('ink.green')).toBe('ink.green');
    expect(parseColorToken('ink.ai')).toBe('ink.ai');
    expect(parseColorToken('orange')).toBe('ink.orange');
  });

  it('accepts valid 3- and 6-digit hex colors, CSS named colors, and friendly aliases', () => {
    expect(parseColorToken('#AbC')).toBe('#abc');
    expect(parseColorToken('#E6194B')).toBe('#e6194b');
    expect(parseColorToken('Coral')).toBe('coral');
    expect(parseColorToken('rebeccapurple')).toBe('rebeccapurple');
    expect(parseColorToken('amber')).toBe('#f59e0b');
    expect(parseColorToken('sky')).toBe('#0ea5e9');
    expect(parseColorToken('emerald')).toBe('#10b981');
  });

  it('rejects unsafe or unknown color values', () => {
    expect(parseColorToken('')).toBeNull();
    expect(parseColorToken('red; background:url(https://evil.example)')).toBeNull();
    expect(parseColorToken('expression(alert(1))')).toBeNull();
    expect(parseColorToken('rgb(1, 2, 3)')).toBeNull();
    expect(parseColorToken('#12345')).toBeNull();
    expect(parseColorToken('unknowncolor')).toBeNull();
    expect(parseColorToken('constructor')).toBeNull();
    expect(parseColorToken('valueOf')).toBeNull();
    expect(parseColorToken('valueof')).toBeNull();
    expect(parseColorToken('__proto__')).toBeNull();
  });

  it('resolves palette keys to CSS variables and leaves validated CSS colors intact', () => {
    expect(cssColorOf('ink.red')).toBe('var(--ink-red, var(--ink-default))');
    expect(cssColorOf('ink.default')).toBe('var(--ink-default, var(--ink-default))');
    expect(cssColorOf('#e6194b')).toBe('#e6194b');
    expect(cssColorOf('purple')).toBe('purple');
  });
});
