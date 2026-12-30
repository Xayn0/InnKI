import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';

export type PanelName = 'sidebar' | 'assistant';

const COMPACT_QUERY = '(width < 64rem)';

const PHONE_QUERY = '(width < 40rem)';

const ROOMY_WIDTH = 1280;

export const PANEL_LIMITS: Record<PanelName, { min: number; max: number; initial: number }> = {
  sidebar: { min: 200, max: 400, initial: 248 },
  assistant: { min: 300, max: 560, initial: 352 },
};

export const DRAWER_WIDTH = 352;

export const SPLIT_LIMITS = { min: 0.25, max: 0.75, initial: 0.5 };

interface PanelState {
  docked: Record<PanelName, boolean>;
  widths: Record<PanelName, number>;
  drawer: PanelName | null;
  splitRatio: number;
  expandedFolders: string[];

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

export function uncoverCanvas(): void {
  if (isPhoneScreen()) usePanelStore.getState().setPanelOpen('assistant', false);
}

export function selectIsPanelOpen(panel: PanelName, isCompact: boolean) {
  return ({ docked, drawer }: PanelState) => (isCompact ? drawer === panel : docked[panel]);
}

export function isCompactScreen(): boolean {
  return window.matchMedia(COMPACT_QUERY).matches;
}

function isRoomyScreen(): boolean {
  return window.innerWidth >= ROOMY_WIDTH;
}

export function isPhoneScreen(): boolean {
  return window.matchMedia(PHONE_QUERY).matches;
}

export function useIsCompactScreen(): boolean {
  return useMediaQuery(COMPACT_QUERY);
}

export function useIsPhoneScreen(): boolean {
  return useMediaQuery(PHONE_QUERY);
}
