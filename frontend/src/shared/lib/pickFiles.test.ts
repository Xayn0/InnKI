import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptUnknownExtensions } from './pickFiles';

describe('a file picker for extensions that iOS does not know', () => {
  afterEach(() => vi.unstubAllGlobals());

  function acceptOn(platform: string, maxTouchPoints: number): string {
    vi.stubGlobal('navigator', { platform, maxTouchPoints });
    return acceptUnknownExtensions('.innki,.zip');
  }

  it.each([
    ['an iPad', 'iPad', 5],
    ['an iPad that calls itself a Mac', 'MacIntel', 5],
    ['an iPhone', 'iPhone', 5],
  ])('offers every file on %s, which would grey them out', (_, platform, touches) => {
    expect(acceptOn(platform, touches)).toBe('');
  });

  it.each([
    ['a Mac', 'MacIntel', 0],
    ['a Windows tablet', 'Win32', 10],
  ])('keeps its filter on %s', (_, platform, touches) => {
    expect(acceptOn(platform, touches)).toBe('.innki,.zip');
  });
});
