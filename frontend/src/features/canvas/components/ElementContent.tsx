import { BlockView } from '@/features/blocks';
import { assertNever } from '@/shared/lib/assert';
import type { AnnotationElement, BlockElement, TextElement } from '../model/types';
import { AnnotationNote } from './AnnotationNote';
import { TextView } from './TextView';

/** The elements that are shown as HTML. Of an annotation, that is its note. */
export type ContentElement = BlockElement | TextElement | AnnotationElement;

interface ElementContentProps {
  element: ContentElement;
  /** On a white PDF page, where text must be dark in every theme. */
  onPage: boolean;
  /** Part of a pending AI proposal. */
  ghost?: boolean;
}

/** What an element looks like, relative to its position. It needs no canvas around it. */
export function ElementContent({ element, onPage, ghost = false }: ElementContentProps) {
  switch (element.type) {
    case 'block':
      return <BlockView element={element} ghost={ghost} />;
    case 'text':
      return <TextView element={element} onPage={onPage} />;
    case 'annotation':
      return <AnnotationNote annotation={element} onPage={onPage} />;
    default:
      return assertNever(element);
  }
}
