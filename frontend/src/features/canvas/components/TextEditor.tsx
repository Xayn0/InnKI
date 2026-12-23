import type { RefObject } from 'react';
import { useStore } from 'zustand';
import { useCanvas } from '../hooks/canvasContext';
import { TextEditorField } from './TextEditorField';

/** Shows an editor in place while a text element is being typed. */
export function TextEditor({ surface }: { surface: RefObject<HTMLElement | null> }) {
  const { view } = useCanvas();
  const editing = useStore(view, (state) => state.editing);
  if (!editing) return null;
  return <TextEditorField key={editing.element.id} initial={editing.element} surface={surface} />;
}
