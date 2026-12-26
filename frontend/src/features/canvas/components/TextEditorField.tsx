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
  initial: TextElement;

  surface: RefObject<HTMLElement | null>;
}

export function TextEditorField({ initial, surface }: TextEditorFieldProps) {
  const { store, view, camera } = useCanvas();
  const frameRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const inScene = useStore(store, ({ scene }) => scene.elements[initial.id]);
  const element = inScene?.type === 'text' ? inScene : { ...initial, text: '' };
  const [input, setInput] = useState(initial.text);

  const text = input.trimEnd() === element.text ? input : element.text;
  const viewport = useStore(view, (state) => state.viewport);
  const openedIn = useRef(viewport);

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

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const isUnchanged = text === initial.text && viewport === openedIn.current;
    if (!frame || isUnchanged) return;
    camera.reveal({ x, y, width: frame.offsetWidth, height: frame.offsetHeight });
  }, [text, viewport, initial, x, y, camera]);

  const type = (value: string) => {
    setInput(value);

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
