import { useRichText } from '@/features/blocks';
import { cn } from '@/shared/lib/cn';
import { inkCssColor } from '../engine/palette';
import {
  NOTE_FONT_SIZE,
  NOTE_LINE_HEIGHT,
  NOTE_MAX_WIDTH,
  notePosition,
} from '../model/annotation';
import type { AnnotationElement } from '../model/types';
import { renderTextHtml } from '../text/textMarkup';

interface AnnotationNoteProps {
  annotation: AnnotationElement;

  onPage: boolean;
}

export function AnnotationNote({ annotation, onPage }: AnnotationNoteProps) {
  const richText = useRichText();
  const { x, y } = notePosition(annotation);
  const scale = annotation.scale ?? 1;
  return (
    <div
      className={cn(
        'absolute w-max origin-top-left rounded-sm px-1 font-medium',
        onPage ? 'bg-white/85' : 'bg-paper/85',
      )}
      style={{
        left: x,
        top: y,
        maxWidth: NOTE_MAX_WIDTH,
        fontSize: NOTE_FONT_SIZE,
        lineHeight: `${NOTE_LINE_HEIGHT}px`,
        color: inkCssColor(annotation.color, onPage),
        transform: scale === 1 ? undefined : `scale(${scale})`,
      }}

      dangerouslySetInnerHTML={{ __html: renderTextHtml(annotation.note ?? '', richText) }}
    />
  );
}
