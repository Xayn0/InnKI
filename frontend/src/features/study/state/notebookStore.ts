import { create } from 'zustand';

export interface Notebook {
  id: string;
  name: string;
}

export interface NotebookAccess {
  notebooks: readonly Notebook[];

  currentId: string | null;

  isOnDashboard: boolean;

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

export function provideNotebooks(access: Partial<NotebookAccess>): void {
  useNotebookStore.setState(access);
}

export function notebookName(id: string | null): string | null {
  return useNotebookStore.getState().notebooks.find((notebook) => notebook.id === id)?.name ?? null;
}
