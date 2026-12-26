import { getCanvas, RemoveElementsCommand } from '@/features/canvas';
import { renameItem } from '../actions/libraryActions';
import { documentItem, uniqueName } from '../model/library';
import type { DocumentSession } from '../sessions/DocumentSession';
import { useLibraryStore } from '../state/libraryStore';
import { EXAMPLE_TITLE, exampleElementIds } from './exampleDraft';

export function clearExample({ documentId, scene: store }: DocumentSession): void {
  const { scene, execute } = store.getState();

  execute(RemoveElementsCommand.fromScene(scene, exampleElementIds(scene), 'Clear example'));

  getCanvas(documentId)?.resetZoom();

  const { documents } = useLibraryStore.getState();
  const draft = documents.find(({ id }) => id === documentId);
  if (draft?.title !== EXAMPLE_TITLE) return;
  const titles = documents.map(({ title }) => title);
  void renameItem(documentItem(draft), uniqueName('Untitled', titles));
}
