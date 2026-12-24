/** Starting, typing and finishing a text element. The editor itself is TextEditor.tsx. */
import { nanoid } from 'nanoid';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import type { Command } from '../commands/Command';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import { moveOntoPaper } from '../model/paper';
import type { Point, SceneData, Size, TextElement } from '../model/types';
import type { SceneStore } from '../state/sceneStore';
import type { ToolStyle } from '../state/toolStore';
import type { ViewStore } from '../state/viewStore';
import { measureText, TEXT_LINE_HEIGHT } from './textMarkup';

export function editText(view: ViewStore, element: TextElement): void {
  view.setState({ editing: { element, step: null } });
}

/** Opens an empty text whose first line is centered on the tapped point. */
export function startText(store: SceneStore, view: ViewStore, at: Point, style: ToolStyle): void {
  const position = { x: at.x, y: at.y - (style.size * TEXT_LINE_HEIGHT) / 2 };
  editText(view, emptyText(moveOntoPaper(position, store.getState().paperCorner), style));
}

/**
 * Puts what has been typed so far into the scene, where it is saved and noted down like ink. Empty
 * text is not kept, nor is blank space at the end. The size may be a guess until the text is
 * finished: measuring a text with formulas at every letter would be felt while typing.
 */
export function typeText(store: SceneStore, view: ViewStore, input: string, size: Size): void {
  const { editing } = view.getState();
  if (!editing) return;
  const step = store
    .getState()
    .revise(editing.step, (before) => changeText(before, editing.element, input.trimEnd(), size));
  view.setState({ editing: { ...editing, step } });
}

/** Closes the editor. Everything typed is in the scene already and only gets its exact size. */
export function finishText(store: SceneStore, view: ViewStore): void {
  const { editing } = view.getState();
  if (!editing) return;
  const typed = store.getState().scene.elements[editing.element.id];
  if (editing.step && typed?.type === 'text') {
    typeText(store, view, typed.text, measureText(typed.text, typed.fontSize));
  }
  view.setState({ editing: null });
}

/** One line high, with its top left corner at the given point. */
export function emptyText({ x, y }: Point, { color, size }: ToolStyle): TextElement {
  return {
    id: nanoid(),
    type: 'text',
    author: 'user',
    createdAt: Date.now(),
    x,
    y,
    width: 0,
    height: size * TEXT_LINE_HEIGHT,
    text: '',
    fontSize: size,
    color,
  };
}

/** What gives the element this text. Null if there is nothing to do. */
function changeText(
  scene: SceneData,
  element: TextElement,
  text: string,
  { width, height }: Size,
): Command | null {
  const current = scene.elements[element.id];
  const isInScene = current?.type === 'text';
  if (text === (isInScene ? current.text : '')) return null;
  if (text === '') return RemoveElementsCommand.fromScene(scene, [element.id], 'Delete text');

  const updated = { ...(isInScene ? current : element), text, width, height };
  return isInScene
    ? UpdateElementsCommand.fromScene(scene, [updated], 'Edit text')
    : new AddElementsCommand([updated], 'Add text');
}
