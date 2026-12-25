/**
 * The notebooks that time can be spent on. They belong to the workspace, which provides them here
 * (Adapter), so that this feature does not depend on it.
 */
import { create } from 'zustand';

export interface Notebook {
  id: string;
  name: string;
}

export interface NotebookAccess {
  /** Those with recent changes first. */
  notebooks: readonly Notebook[];
  /** The one that is open. */
  currentId: string | null;
  /** Whether the user sees the dashboard, which says by itself what is going on. */
  isOnDashboard: boolean;
  /** Null when it failed, which the user has then been told. */
  create(name: string): Promise<Notebook | null>;
  open(id: string): void;
}

export const useNotebookStore = create<NotebookAccess>(() => ({
  notebooks: [],
  currentId: null,
  isOnDashboard: false,
  create: () => Promise.resolve(null),
  open: () => {},
}));

/** Call it at the start and on every change. */
export function provideNotebooks(access: Partial<NotebookAccess>): void {
  useNotebookStore.setState(access);
}

export function notebookName(id: string | null): string | null {
  return useNotebookStore.getState().notebooks.find((notebook) => notebook.id === id)?.name ?? null;
}
