/**
 * Registry of the workspace's commands. The keyboard handler, the command palette and the
 * shortcuts list in the settings all read it, so a command and its shortcut are defined once.
 */
import {
  ArrowLeftRight,
  Columns2,
  FileDown,
  FileInput,
  FilePlus2,
  FileUp,
  FolderPlus,
  History,
  ImageDown,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  PencilLine,
  Search,
  Settings,
  Share,
  Sun,
  SunMoon,
  TerminalSquare,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { pickPdfFiles } from '../lib/pickPdfFiles';
import { focusedGroup, isSameTab, mergedTabs, type TabRef } from '../model/editorLayout';
import { useEditorStore } from '../state/editorStore';
import { isCompactScreen, usePanelStore } from '../state/panelStore';
import { useThemeStore } from '../state/themeStore';
import { useUiStore } from '../state/uiStore';
import { exportDocumentAsPdf, exportDocumentAsPicture, isDraft } from './exportActions';
import { createDraft, createFolder, uploadPdfs } from './libraryActions';
import { openFiles, pickArchiveFiles, shareDocument } from './shareActions';

export interface WorkspaceAction {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  /** An older shortcut that still works. It is not shown anywhere. */
  shortcutAlias?: string;
  /** False when the action makes no sense right now, e.g. closing a tab when none is open. */
  isAvailable?: () => boolean;
  run: () => void;
}

const ACTIONS = [
  {
    id: 'command-palette',
    label: 'Show all commands',
    icon: TerminalSquare,
    shortcut: 'Mod+K',
    run: () => useUiStore.getState().openDialog({ type: 'command-palette' }),
  },
  {
    id: 'quick-open',
    label: 'Go to document',
    icon: Search,
    shortcut: 'Mod+P',
    run: () => useUiStore.getState().openDialog({ type: 'quick-open' }),
  },
  {
    id: 'new-draft',
    label: 'New draft',
    icon: FilePlus2,
    shortcut: 'Alt+N',
    run: () => void createDraft(),
  },
  { id: 'new-folder', label: 'New folder', icon: FolderPlus, run: () => void createFolder() },
  {
    id: 'upload-pdf',
    label: 'Upload PDF',
    icon: FileUp,
    run: () => pickPdfFiles((files) => void uploadPdfs(files)),
  },
  {
    id: 'import-onenote',
    label: 'Import from OneNote',
    icon: NotebookPen,
    run: () => useUiStore.getState().openDialog({ type: 'import-onenote', folderId: null }),
  },
  {
    id: 'open-file',
    label: 'Open file',
    icon: FileInput,
    run: () => pickArchiveFiles((files) => void openFiles(files)),
  },
  {
    id: 'share-file',
    label: 'Share as file',
    icon: Share,
    isAvailable: hasOpenDocument,
    run: () => withFocusedTab(({ documentId }) => void shareDocument(documentId)),
  },
  {
    id: 'export-pdf',
    label: 'Export as PDF',
    icon: FileDown,
    isAvailable: hasOpenDocument,
    run: () => withFocusedTab(({ documentId }) => void exportDocumentAsPdf(documentId)),
  },
  {
    id: 'export-picture',
    label: 'Export as picture',
    icon: ImageDown,
    isAvailable: hasOpenDraft,
    run: () => withFocusedTab(({ documentId }) => void exportDocumentAsPicture(documentId)),
  },
  {
    id: 'toggle-sidebar',
    label: 'Show or hide sidebar',
    icon: PanelLeft,
    shortcut: 'Mod+B',
    run: () => usePanelStore.getState().togglePanel('sidebar'),
  },
  {
    id: 'toggle-assistant',
    label: 'Show or hide assistant',
    icon: PanelRight,
    shortcut: 'Mod+Alt+B',
    shortcutAlias: 'Mod+J',
    run: () => usePanelStore.getState().togglePanel('assistant'),
  },
  {
    id: 'next-tab',
    label: 'Next tab',
    icon: ArrowLeftRight,
    shortcut: 'Alt+.',
    isAvailable: hasSeveralTabs,
    run: () => activateNeighborTab(1),
  },
  {
    id: 'previous-tab',
    label: 'Previous tab',
    icon: ArrowLeftRight,
    shortcut: 'Alt+,',
    isAvailable: hasSeveralTabs,
    run: () => activateNeighborTab(-1),
  },
  {
    id: 'close-tab',
    label: 'Close tab',
    icon: X,
    shortcut: 'Alt+W',
    isAvailable: hasOpenDocument,
    run: () => withFocusedTab((tab) => useEditorStore.getState().close(tab)),
  },
  {
    id: 'rename',
    label: 'Rename document',
    icon: PencilLine,
    isAvailable: hasOpenDocument,
    run: () =>
      withFocusedTab(({ documentId }) =>
        useUiStore.getState().startRenaming({ itemId: documentId, place: 'tab' }),
      ),
  },
  {
    id: 'version-history',
    label: 'Version history',
    icon: History,
    isAvailable: hasOpenDocument,
    run: () =>
      withFocusedTab(({ documentId }) =>
        useUiStore.getState().openDialog({ type: 'version-history', documentId }),
      ),
  },
  {
    id: 'recently-deleted',
    label: 'Recently deleted',
    icon: Trash2,
    run: () => useUiStore.getState().openDialog({ type: 'recently-deleted' }),
  },
  {
    id: 'split-right',
    label: 'Split right',
    icon: Columns2,
    shortcut: 'Alt+S',
    // Narrow screens show one group, where a split would have no visible effect.
    isAvailable: () => hasOpenDocument() && !isCompactScreen(),
    run: () => withFocusedTab(({ documentId }) => useEditorStore.getState().splitRight(documentId)),
  },
  {
    id: 'theme-light',
    label: 'Use light theme',
    icon: Sun,
    run: () => useThemeStore.getState().setTheme('light'),
  },
  {
    id: 'theme-dark',
    label: 'Use dark theme',
    icon: Moon,
    run: () => useThemeStore.getState().setTheme('dark'),
  },
  {
    id: 'theme-system',
    label: 'Use system theme',
    icon: SunMoon,
    run: () => useThemeStore.getState().setTheme('system'),
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    shortcut: 'Mod+,',
    run: () => useUiStore.getState().openDialog({ type: 'settings', section: 'appearance' }),
  },
] as const satisfies readonly WorkspaceAction[];

export type WorkspaceActionId = (typeof ACTIONS)[number]['id'];

export const WORKSPACE_ACTIONS: readonly WorkspaceAction[] = ACTIONS;

/** For buttons that trigger an action, so that they share its label and shortcut. */
export function getWorkspaceAction(id: WorkspaceActionId): WorkspaceAction {
  const action = WORKSPACE_ACTIONS.find((candidate) => candidate.id === id);
  if (!action) throw new Error(`Unknown workspace action: ${id}`);
  return action;
}

export function isActionAvailable({ isAvailable }: WorkspaceAction): boolean {
  return isAvailable?.() ?? true;
}

function hasOpenDocument(): boolean {
  return focusedGroup(useEditorStore.getState().layout).activeTab !== null;
}

function hasOpenDraft(): boolean {
  const documentId = focusedGroup(useEditorStore.getState().layout).activeTab;
  return documentId !== null && isDraft(documentId);
}

function hasSeveralTabs(): boolean {
  return mergedTabs(useEditorStore.getState().layout).length > 1;
}

function withFocusedTab(run: (tab: TabRef) => void): void {
  const group = focusedGroup(useEditorStore.getState().layout);
  if (group.activeTab) run({ groupId: group.id, documentId: group.activeTab });
}

function activateNeighborTab(offset: 1 | -1): void {
  const tabs = mergedTabs(useEditorStore.getState().layout);
  withFocusedTab((focused) => {
    const current = tabs.findIndex((tab) => isSameTab(tab, focused));
    const next = tabs[(current + offset + tabs.length) % tabs.length];
    if (next) useEditorStore.getState().activate(next);
  });
}
