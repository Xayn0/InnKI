import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePanelStore } from './panelStore';

function showOn(width: number) {
  vi.stubGlobal('innerWidth', width);
  // Only the queries of panelStore.ts, which are all of the form "(width < 64rem)".
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width < Number.parseFloat(query.split('<')[1] ?? '') * 16,
  }));
}

const open = (panel: 'sidebar' | 'assistant') => usePanelStore.getState().setPanelOpen(panel, true);

beforeEach(() =>
  usePanelStore.setState({ docked: { sidebar: true, assistant: false }, drawer: null }),
);
afterEach(() => vi.unstubAllGlobals());

describe('setPanelOpen', () => {
  it('docks both panels where there is room for them', () => {
    showOn(1366);
    open('assistant');
    expect(usePanelStore.getState().docked).toEqual({ sidebar: true, assistant: true });
  });

  it('lets the panels take turns on a tablet in landscape', () => {
    showOn(1180);
    open('assistant');
    expect(usePanelStore.getState().docked).toEqual({ sidebar: false, assistant: true });
    open('sidebar');
    expect(usePanelStore.getState().docked).toEqual({ sidebar: true, assistant: false });
  });

  it('shows one drawer at a time, and closing one leaves the other alone', () => {
    showOn(820);
    open('sidebar');
    usePanelStore.getState().setPanelOpen('assistant', false);
    expect(usePanelStore.getState().drawer).toBe('sidebar');
    open('assistant');
    expect(usePanelStore.getState().drawer).toBe('assistant');
  });
});
