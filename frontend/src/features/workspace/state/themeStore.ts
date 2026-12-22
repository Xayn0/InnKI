/**
 * Light, dark or following the system. index.html applies the stored theme before the first
 * paint, using the same key and values; this store takes over from there.
 */
import { create } from 'zustand';
import { readStorage, writeStorage } from '@/shared/lib/storage';

export type Theme = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'innki.theme';

/** Colors of the browser's own bars; the same as `--surface` in styles/globals.css. */
const BROWSER_BAR_COLORS = { light: '#ffffff', dark: '#191919' };

interface ThemeState {
  theme: Theme;
  setTheme(theme: Theme): void;
}

export const useThemeStore = create<ThemeState>()((set) => ({
  theme: readTheme(),
  setTheme(theme) {
    writeStorage(STORAGE_KEY, theme);
    set({ theme });
    applyTheme(theme);
  },
}));

/** Keeps following the system theme while the app runs. Call once at startup. */
export function watchSystemTheme(): void {
  systemDark().addEventListener('change', () => applyTheme(useThemeStore.getState().theme));
}

function applyTheme(theme: Theme): void {
  const dark = theme === 'dark' || (theme === 'system' && systemDark().matches);
  document.documentElement.classList.toggle('dark', dark);
  document
    .querySelector('meta[name=theme-color]')
    ?.setAttribute('content', dark ? BROWSER_BAR_COLORS.dark : BROWSER_BAR_COLORS.light);
}

function readTheme(): Theme {
  const stored = readStorage(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function systemDark(): MediaQueryList {
  return window.matchMedia('(prefers-color-scheme: dark)');
}
