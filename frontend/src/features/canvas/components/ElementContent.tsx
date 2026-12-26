import { BlockView } from '@/features/blocks';
import { assertNever } from '@/shared/lib/assert';
import type { AnnotationElement, BlockElement, TextElement } from '../model/types';
import { AnnotationNote } from './AnnotationNote';
import { TextView } from './TextView';

export type ContentElement = BlockElement | TextElement | AnnotationElement;

interface ElementContentProps {
  element: ContentElement;

  onPage: boolean;

  ghost?: boolean;
}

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
