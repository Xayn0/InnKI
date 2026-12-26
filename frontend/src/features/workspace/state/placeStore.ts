import { create } from 'zustand';
import { readTabStorage } from '@/shared/lib/storage';
import { rootFolderOf } from '../model/notebooks';

export type HomeView = 'notebooks' | 'study';

export interface Place {
  notebookId: string | null;
  homeView: HomeView;
  statsScrollToken: number;
}

export const PLACE_KEY = 'innki.place';

export const usePlaceStore = create<Place>(() => parsePlace(readTabStorage(PLACE_KEY)));

export function currentRoot(): string | null {
  const { notebookId } = usePlaceStore.getState();
  return notebookId === null ? null : rootFolderOf(notebookId);
}

export function isInNotebook(): boolean {
  return usePlaceStore.getState().notebookId !== null;
}

export function parsePlace(text: string | null | undefined): Place {
  try {
    const place = JSON.parse(text ?? 'null') as Partial<Place> | null;
    return {
      notebookId: typeof place?.notebookId === 'string' ? place.notebookId : null,
      homeView: place?.homeView === 'study' ? 'study' : 'notebooks',
      statsScrollToken: 0,
    };
  } catch {
    return { notebookId: null, homeView: 'notebooks', statsScrollToken: 0 };
  }
}
