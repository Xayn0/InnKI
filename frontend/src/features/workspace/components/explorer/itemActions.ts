/** What the explorer offers for its selection, shared by the context menu and the "More" menu. */
import {
  CircleCheck,
  Columns2,
  FileInput,
  FilePlus2,
  FileUp,
  FolderInput,
  FolderPlus,
  History,
  NotebookPen,
  PencilLine,
  Share,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { exportEntries } from '../../actions/exportActions';
import { createDraft, createFolder, uploadPdfs } from '../../actions/libraryActions';
import { openFiles, pickArchiveFiles, shareItems } from '../../actions/shareActions';
import { pickPdfFiles } from '../../lib/pickPdfFiles';
import type { LibraryItem } from '../../model/library';
import { useEditorStore } from '../../state/editorStore';
import { useExplorerStore } from '../../state/explorerStore';
import { isCompactScreen } from '../../state/panelStore';
import { useUiStore } from '../../state/uiStore';

export interface ItemAction {
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  tone?: 'default' | 'danger';
  /** Draws a separator above the action. */
  startsGroup?: boolean;
  run: () => void;
}

/** With several items, only what makes sense for all of them. */
export function itemActions(items: LibraryItem[]): ItemAction[] {
  const { openDialog } = useUiStore.getState();
  const [item] = items;
  if (!item) return [];
  const isSingle = items.length === 1;
  return [
    ...(isSingle ? singleItemActions(item) : []),
    {
      label: 'Share as file',
      icon: Share,
      run: () => void shareItems(items),
    },
    {
      label: isSingle ? 'Move to…' : `Move ${items.length} items to…`,
      icon: FolderInput,
      run: () => openDialog({ type: 'move', items }),
    },
    ...(canChooseByTouch() ? [startChoosing] : []),
    {
      label: isSingle ? 'Delete' : `Delete ${items.length} items`,
      icon: Trash2,
      shortcut: 'Del',
      tone: 'danger',
      startsGroup: true,
      run: () => openDialog({ type: 'delete', items }),
    },
  ];
}

const startChoosing: ItemAction = {
  label: 'Select',
  icon: CircleCheck,
  run: () => useExplorerStore.getState().startChoosing(),
};

/** With a mouse, Ctrl and the selection rectangle do the same with less effort. */
function canChooseByTouch(): boolean {
  const hasTouch = window.matchMedia('(any-pointer: coarse)').matches;
  return hasTouch && !useExplorerStore.getState().isChoosing;
}

function singleItemActions(item: LibraryItem): ItemAction[] {
  return [
    ...(item.type === 'folder' ? folderActions(item.id) : documentActions(item.id)),
    {
      label: 'Rename',
      icon: PencilLine,
      shortcut: 'F2',
      startsGroup: true,
      run: () => useUiStore.getState().startRenaming({ itemId: item.id, place: 'explorer' }),
    },
  ];
}

function folderActions(folderId: string): ItemAction[] {
  return [
    { label: 'New draft inside', icon: FilePlus2, run: () => void createDraft(folderId) },
    { label: 'New folder inside', icon: FolderPlus, run: () => void createFolder(folderId) },
    {
      label: 'Upload PDF here',
      icon: FileUp,
      run: () => pickPdfFiles((files) => void uploadPdfs(files, folderId)),
    },
    {
      label: 'Import from OneNote here',
      icon: NotebookPen,
      run: () => useUiStore.getState().openDialog({ type: 'import-onenote', folderId }),
    },
    {
      label: 'Open file here',
      icon: FileInput,
      run: () => pickArchiveFiles((files) => void openFiles(files, folderId)),
    },
  ];
}

function documentActions(documentId: string): ItemAction[] {
  const openToTheSide = {
    label: 'Open to the side',
    icon: Columns2,
    run: () => useEditorStore.getState().splitRight(documentId),
  };
  const showHistory = {
    label: 'Version history',
    icon: History,
    run: () => useUiStore.getState().openDialog({ type: 'version-history', documentId }),
  };
  // Narrow screens show one editor group, so there is no side to open it on.
  const side = isCompactScreen() ? [] : [openToTheSide];
  return [...side, ...exportEntries(documentId), showHistory];
}
