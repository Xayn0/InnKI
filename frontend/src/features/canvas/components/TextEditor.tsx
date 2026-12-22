import { useStore } from 'zustand';
import { useCanvas } from '../hooks/canvasContext';
import { TextEditorField } from './TextEditorField';

/** Shows an editor in place while a text element is being typed. */
export function TextEditor() {
  const { view } = useCanvas();
  const editing = useStore(view, (state) => state.editing);
  return editing && <TextEditorField key={editing.element.id} element={editing.element} />;
}
