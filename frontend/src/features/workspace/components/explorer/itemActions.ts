/** What the explorer offers for an item, shared by its context menu and its "More" menu. */
import {
  Columns2,
  FilePlus2,
  FileUp,
  FolderInput,
  FolderPlus,
  PencilLine,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { createDraft, createFolder, uploadPdfs } from '../../actions/libraryActions';
import { pickPdfFiles } from '../../lib/pickPdfFiles';
import type { LibraryItem } from '../../model/library';
import { useEditorStore } from '../../state/editorStore';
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

export function itemActions(item: LibraryItem): ItemAction[] {
  const { openDialog, startRenaming } = useUiStore.getState();
  return [
    ...(item.type === 'folder' ? folderActions(item.id) : documentActions(item.id)),
    {
      label: 'Rename',
      icon: PencilLine,
      shortcut: 'F2',
      startsGroup: item.type === 'folder' || !isCompactScreen(),
      run: () => startRenaming({ itemId: item.id, place: 'explorer' }),
    },
    { label: 'Move to…', icon: FolderInput, run: () => openDialog({ type: 'move', item }) },
    {
      label: 'Delete',
      icon: Trash2,
      shortcut: 'Del',
      tone: 'danger',
      startsGroup: true,
      run: () => openDialog({ type: 'delete', item }),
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
  ];
}

function documentActions(documentId: string): ItemAction[] {
  // Narrow screens show one editor group, so there is no side to open it on.
  if (isCompactScreen()) return [];
  return [
    {
      label: 'Open to the side',
      icon: Columns2,
      run: () => useEditorStore.getState().splitRight(documentId),
    },
  ];
}
