/**
 * Visibility and size of the side panels, and which folders are expanded. Saved in this browser.
 *
 * On wide screens the panels are docked and remember whether they are open. On narrow ones they
 * are drawers: at most one at a time, and closed after a reload. In between, on a tablet in landscape,
 * both are docked but take turns, because together they would leave too little room for writing.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';

export type PanelName = 'sidebar' | 'assistant';

/** Below this width the side panels are drawers and only one editor group is shown. */
const COMPACT_QUERY = '(width < 64rem)';
/** Below this width, Tailwind's `sm`, a drawer leaves no room for the canvas beside it. */
const PHONE_QUERY = '(width < 40rem)';
/** From this window width on, in pixels, both panels fit next to an editor that is split in two. */
const ROOMY_WIDTH = 1280;

export const PANEL_LIMITS: Record<PanelName, { min: number; max: number; initial: number }> = {
  sidebar: { min: 200, max: 400, initial: 248 },
  assistant: { min: 300, max: 560, initial: 352 },
};

/** Of a panel that is shown as a drawer. */
export const DRAWER_WIDTH = 352;

/** Where the divider between two editor groups is, as a share of the window's width. */
export const SPLIT_LIMITS = { min: 0.25, max: 0.75, initial: 0.5 };

interface PanelState {
  docked: Record<PanelName, boolean>;
  widths: Record<PanelName, number>;
  drawer: PanelName | null;
  splitRatio: number;
  expandedFolders: string[];

  /** Opens or closes a panel in whichever form the screen shows it. */
  setPanelOpen(panel: PanelName, open: boolean): void;
  togglePanel(panel: PanelName): void;
  setWidth(panel: PanelName, width: number): void;
  setSplitRatio(ratio: number): void;
  setFolderExpanded(folderId: string, expanded: boolean): void;
}

export const usePanelStore = create<PanelState>()(
  persist(
    (set, get) => ({
      docked: { sidebar: true, assistant: isRoomyScreen() },
      widths: {
        sidebar: PANEL_LIMITS.sidebar.initial,
        assistant: PANEL_LIMITS.assistant.initial,
      },
      drawer: null,
      splitRatio: SPLIT_LIMITS.initial,
      expandedFolders: [],

      setPanelOpen(panel, open) {
        set(({ docked, drawer }) => {
          if (isCompactScreen()) {
            if (open) return { drawer: panel };
            return { drawer: drawer === panel ? null : drawer };
          }
          const others = open && !isRoomyScreen() ? { sidebar: false, assistant: false } : docked;
          return { docked: { ...others, [panel]: open } };
        });
      },

      togglePanel(panel) {
        const { docked, drawer, setPanelOpen } = get();
        setPanelOpen(panel, isCompactScreen() ? drawer !== panel : !docked[panel]);
      },

      setWidth: (panel, width) => set(({ widths }) => ({ widths: { ...widths, [panel]: width } })),
      setSplitRatio: (splitRatio) => set({ splitRatio }),

      setFolderExpanded: (folderId, expanded) =>
        set(({ expandedFolders }) => {
          const others = expandedFolders.filter((id) => id !== folderId);
          return { expandedFolders: expanded ? [...others, folderId] : others };
        }),
    }),
    {
      name: 'innki.panels',
      version: 1,
      storage: quietStorage,
      partialize: ({ docked, widths, splitRatio, expandedFolders }) => ({
        docked,
        widths,
        splitRatio,
        expandedFolders,
      }),
    },
  ),
);

/** On phones the assistant covers the canvas, so it steps aside when there is something to see. */
export function uncoverCanvas(): void {
  if (isPhoneScreen()) usePanelStore.getState().setPanelOpen('assistant', false);
}

/** Whether the panel is visible, docked or as a drawer. */
export function selectIsPanelOpen(panel: PanelName, isCompact: boolean) {
  return ({ docked, drawer }: PanelState) => (isCompact ? drawer === panel : docked[panel]);
}

export function isCompactScreen(): boolean {
  return window.matchMedia(COMPACT_QUERY).matches;
}

function isRoomyScreen(): boolean {
  return window.innerWidth >= ROOMY_WIDTH;
}

function isPhoneScreen(): boolean {
  return window.matchMedia(PHONE_QUERY).matches;
}

export function useIsCompactScreen(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}

export function useIsPhoneScreen(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
