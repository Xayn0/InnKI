import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { useRichText } from '@/features/blocks';
import { isOnPage, pdfPages } from '../engine/displayList';
import { inkCssColor } from '../engine/palette';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';
import type { TextElement } from '../model/types';
import { commitText } from '../text/textEditing';
import { textStyle } from '../text/textMarkup';

/**
 * A textarea exactly where the text will be. An invisible copy of the content in the same grid
 * cell gives it its size, so it grows while typing. Leaving the field saves.
 */
export function TextEditorField({ element }: { element: TextElement }) {
  const { store, view, camera } = useCanvas();
  const frameRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(element.text);
  const viewport = useStore(view, (state) => state.viewport);
  const openedIn = useRef(viewport);
  // Loads KaTeX while the user types, so that a formula is measured as it will be shown.
  useRichText();

  useFollowView(() => {
    const { camera: current } = view.getState();
    const { x, y } = worldToScreen(current, element);
    if (frameRef.current) {
      frameRef.current.style.transform = `translate(${x}px, ${y}px) scale(${current.zoom})`;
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
    const isUnchanged = text === element.text && viewport === openedIn.current;
    if (!frame || isUnchanged) return;
    camera.reveal({ ...element, width: frame.offsetWidth, height: frame.offsetHeight });
  }, [text, viewport, element, camera]);

  const handleKeyDown = (event: KeyboardEvent) => {
    const isDone =
      event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey));
    if (!isDone) return;
    event.preventDefault();
    fieldRef.current?.blur();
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
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => commitText(store, view, text)}
        className={`size-full resize-none overflow-hidden rounded-sm bg-transparent caret-accent outline-1 outline-offset-4 outline-accent select-text ${cell}`}
      />
    </div>
  );
}
