/** Starting and finishing the editing of a text element. The editor itself is TextEditor.tsx. */
import { nanoid } from 'nanoid';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import type { Point, TextElement } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import type { ToolStyle } from '../state/toolStore';
import type { ViewStore } from '../state/viewStore';
import { measureText, TEXT_LINE_HEIGHT } from './textMarkup';

export function editText(view: ViewStore, element: TextElement): void {
  view.setState({ editing: { element, isNew: false } });
}

/** Opens an empty text whose first line is centered on the tapped point. */
export function startText(view: ViewStore, at: Point, { color, size }: ToolStyle): void {
  const element: TextElement = {
    id: nanoid(),
    type: 'text',
    author: 'user',
    createdAt: Date.now(),
    x: at.x,
    y: at.y - (size * TEXT_LINE_HEIGHT) / 2,
    width: 0,
    height: size * TEXT_LINE_HEIGHT,
    text: '',
    fontSize: size,
    color,
  };
  view.setState({ editing: { element, isNew: true } });
}

/** Closes the editor and stores the result as one undo step. Empty text is removed. */
export function commitText(store: SceneStore, view: ViewStore, input: string): void {
  const { editing } = view.getState();
  if (!editing) return;
  view.setState({ editing: null });

  const { element, isNew } = editing;
  const { scene, execute } = store.getState();
  const text = input.trimEnd();
  if (text === '') {
    if (!isNew) execute(RemoveElementsCommand.fromScene(scene, [element.id], 'Delete text'));
    return;
  }
  if (text === element.text) return;
  const updated = { ...element, text, ...measureText(text, element.fontSize) };
  execute(
    isNew
      ? new AddElementsCommand([updated], 'Add text')
      : UpdateElementsCommand.fromScene(scene, [updated], 'Edit text'),
  );
}
