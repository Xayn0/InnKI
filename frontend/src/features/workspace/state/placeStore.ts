/** Where the user is: on the dashboard, or in one of the notebooks. `state/navigation` changes it. */
import { create } from 'zustand';
import { readTabStorage } from '@/shared/lib/storage';
import { rootFolderOf } from '../model/notebooks';

export type HomeView = 'notebooks' | 'study';

export interface Place {
  /** The open notebook. Null on the dashboard. */
  notebookId: string | null;
  homeView: HomeView;
}

/** Of this tab only: whoever opens the app begins on the dashboard. */
export const PLACE_KEY = 'innki.place';

/** Starts with the place from before a reload, so that the dashboard does not flash by. */
export const usePlaceStore = create<Place>(() => parsePlace(readTabStorage(PLACE_KEY)));

/** Where new documents and folders go when nobody says anything else. */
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
    };
  } catch {
    return { notebookId: null, homeView: 'notebooks' };
  }
}
