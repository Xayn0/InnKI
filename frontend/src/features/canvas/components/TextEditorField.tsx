import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { useStore } from 'zustand';
import { useRichText } from '@/features/blocks';
import { isOnPage, pdfPages } from '../engine/displayList';
import { inkCssColor } from '../engine/palette';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';
import type { TextElement } from '../model/types';
import { finishText, typeText } from '../text/textEditing';
import { textStyle } from '../text/textMarkup';

interface TextEditorFieldProps {
  /** The text as it was when the editor opened. */
  initial: TextElement;
  /** Gets the keyboard back when the user is done. */
  surface: RefObject<HTMLElement | null>;
}

/**
 * A textarea exactly where the text will be. An invisible copy of the content in the same grid
 * cell gives it its size, so it grows while typing. Every change goes to the scene at once.
 */
export function TextEditorField({ initial, surface }: TextEditorFieldProps) {
  const { store, view, camera } = useCanvas();
  const frameRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const inScene = useStore(store, ({ scene }) => scene.elements[initial.id]);
  const element = inScene?.type === 'text' ? inScene : { ...initial, text: '' };
  const [input, setInput] = useState(initial.text);
  // The scene decides, so that an undo shows here too. It just does not have blank space at the end.
  const text = input.trimEnd() === element.text ? input : element.text;
  const viewport = useStore(view, (state) => state.viewport);
  const openedIn = useRef(viewport);
  // Loads KaTeX while the user types, so that a formula is measured as it will be shown.
  useRichText();

  const { x, y } = element;
  useFollowView(() => {
    const { camera: current } = view.getState();
    const position = worldToScreen(current, { x, y });
    if (frameRef.current) {
      frameRef.current.style.transform = `translate(${position.x}px, ${position.y}px) scale(${current.zoom})`;
    }
  });

  useLayoutEffect(() => {
    const field = fieldRef.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  // Keeps the text in view while it grows, and when the on-screen keyboard opens.
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const isUnchanged = text === initial.text && viewport === openedIn.current;
    if (!frame || isUnchanged) return;
    camera.reveal({ x, y, width: frame.offsetWidth, height: frame.offsetHeight });
  }, [text, viewport, initial, x, y, camera]);

  const type = (value: string) => {
    setInput(value);
    // The size before this letter is close enough while typing, and known without a new layout.
    const { offsetWidth: width = 0, offsetHeight: height = 0 } = frameRef.current ?? {};
    typeText(store, view, value, { width, height });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const isDone =
      event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey));
    if (!isDone) return;
    event.preventDefault();
    surface.current?.focus({ preventScroll: true });
  };

  const onPage = isOnPage(pdfPages(store.getState().scene), element);
  const cell = 'col-start-1 row-start-1';
  return (
    <div
      ref={frameRef}
      className="absolute top-0 left-0 grid origin-top-left"
      style={{ ...textStyle(element.fontSize), color: inkCssColor(element.color, onPage) }}
    >
      {/* The trailing space keeps the last, still empty line visible. */}
      <div aria-hidden className={`invisible min-w-4 ${cell}`}>{`${text} `}</div>
      <textarea
        ref={fieldRef}
        aria-label="Text"
        rows={1}
        value={text}
        spellCheck={false}
        onChange={(event) => type(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => finishText(store, view)}
        className={`size-full resize-none overflow-hidden rounded-sm bg-transparent caret-accent outline-1 outline-offset-4 outline-accent select-text ${cell}`}
      />
    </div>
  );
}
