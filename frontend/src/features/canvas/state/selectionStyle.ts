import { UpdateElementsCommand } from '../commands/commands';
import { pickElements } from '../model/elements';
import { cutStroke, resizeStroke } from '../model/stroke';
import type { Point, StrokeElement, TextElement } from '../model/types';
import { measureText } from '../text/textMarkup';
import type { SceneState, SceneStore } from './sceneStore';
import { TOOL_CHOICES, type StyledTool, type ToolStyle } from './toolStore';

type StyledElement = StrokeElement | TextElement;

export interface SelectionStyle extends Partial<ToolStyle> {
  tool: StyledTool;
}

export function selectionStyle(state: Pick<SceneState, 'scene' | 'selection'>) {
  const elements = selectedStyled(state);
  const [first] = elements;
  if (!first) return null;
  const isShared = (read: (element: StyledElement) => unknown) =>
    elements.every((element) => read(element) === read(first));
  return {
    tool: isShared(toolOf) ? toolOf(first) : 'pen',
    color: isShared(({ color }) => color) ? first.color : undefined,
    size: isShared(sizeOf) ? sizeOf(first) : undefined,
  } satisfies SelectionStyle;
}

export function styleSelection(
  store: SceneStore,
  tool: StyledTool,
  choice: Partial<ToolStyle>,
): void {
  const { scene, paperCorner, execute } = store.getState();
  const rank = TOOL_CHOICES[tool].sizes.findIndex(({ value }) => value === choice.size);
  const restyled = selectedStyled(store.getState()).flatMap((element) => {
    const { colors, sizes } = TOOL_CHOICES[toolOf(element)];
    const color = colors.find(({ value }) => value === choice.color)?.value ?? element.color;
    const size = sizes[rank]?.value ?? sizeOf(element);
    const isUnchanged = color === element.color && size === sizeOf(element);
    return isUnchanged ? [] : [resize({ ...element, color }, size, paperCorner)];
  });
  if (restyled.length > 0) {
    execute(UpdateElementsCommand.fromScene(scene, restyled, 'Change color or size'));
  }
}

function selectedStyled({
  scene,
  selection,
}: Pick<SceneState, 'scene' | 'selection'>): StyledElement[] {
  return pickElements(scene, selection).filter(
    (element) => element.type === 'stroke' || element.type === 'text',
  );
}

function toolOf(element: StyledElement): StyledTool {
  return element.type === 'text' ? 'text' : element.tool;
}

function sizeOf(element: StyledElement): number {
  return element.type === 'text' ? element.fontSize : element.size;
}

function resize(element: StyledElement, size: number, corner: Point | null): StyledElement {
  if (size === sizeOf(element)) return element;
  if (element.type === 'text') {
    return { ...element, fontSize: size, ...measureText(element.text, size) };
  }
  const resized = resizeStroke(element, size);

  return (corner && cutStroke(resized, corner)) ?? resized;
}
