/** The open tabs and editor groups. All rules live in `model/editorLayout`. */
import { create } from 'zustand';
import * as editorLayout from '../model/editorLayout';
import type { EditorLayout, TabPosition, TabRef } from '../model/editorLayout';

interface EditorState {
  layout: EditorLayout;
  setLayout(layout: EditorLayout): void;
  open(documentId: string): void;
  activate(tab: TabRef): void;
  close(tab: TabRef): void;
  focusGroup(groupId: string): void;
  splitRight(documentId: string): void;
  move(tab: TabRef, position: TabPosition): void;
  moveToOtherGroup(tab: TabRef): void;
  /** Closes the tabs of all documents that are not listed. */
  retain(documentIds: ReadonlySet<string>): void;
}

export const useEditorStore = create<EditorState>()((set) => {
  const change = (update: (layout: EditorLayout) => EditorLayout) =>
    set(({ layout }) => ({ layout: update(layout) }));

  return {
    layout: editorLayout.createEditorLayout(),
    setLayout: (layout) => set({ layout }),
    open: (documentId) => change((layout) => editorLayout.openDocument(layout, documentId)),
    activate: (tab) => change((layout) => editorLayout.activateTab(layout, tab)),
    close: (tab) => change((layout) => editorLayout.closeTab(layout, tab)),
    focusGroup: (groupId) => change((layout) => editorLayout.focusGroup(layout, groupId)),
    splitRight: (documentId) => change((layout) => editorLayout.splitRight(layout, documentId)),
    move: (tab, position) => change((layout) => editorLayout.moveTab(layout, tab, position)),
    moveToOtherGroup: (tab) => change((layout) => editorLayout.moveToOtherGroup(layout, tab)),
    retain: (ids) => change((layout) => editorLayout.retainDocuments(layout, ids)),
  };
});

/** The document the user works on, which the assistant panel follows. */
export const selectFocusedDocumentId = ({ layout }: EditorState): string | null =>
  editorLayout.focusedDocumentId(layout);
