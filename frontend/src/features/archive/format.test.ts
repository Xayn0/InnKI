import { afterEach, describe, expect, it, vi } from 'vitest';

describe('what the file picker offers to open', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function acceptOn(platform: string, maxTouchPoints: number): Promise<string> {
    vi.stubGlobal('navigator', { platform, maxTouchPoints });
    vi.resetModules();
    return (await import('./format')).ARCHIVE_ACCEPT;
  }

  it.each([
    ['an iPad', 'iPad', 5],
    ['an iPad that calls itself a Mac', 'MacIntel', 5],
    ['an iPhone', 'iPhone', 5],
  ])('is everything on %s, which greys out unknown extensions', async (_, platform, touches) => {
    expect(await acceptOn(platform, touches)).toBe('');
  });

  it.each([
    ['a Mac', 'MacIntel', 0],
    ['a Windows tablet', 'Win32', 10],
  ])('is only archives on %s', async (_, platform, touches) => {
    expect((await acceptOn(platform, touches)).split(',')).toContain('.innki');
  });
});
