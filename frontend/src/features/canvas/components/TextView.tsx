import { useRichText } from '@/features/blocks';
import { inkCssColor } from '../engine/palette';
import type { TextElement } from '../model/types';
import { renderTextHtml, textStyle } from '../text/textMarkup';

interface TextViewProps {
  element: TextElement;
  /** On a white PDF page, where text must be dark in every theme. */
  onPage: boolean;
}

/** Text typed by the user, with inline $math$. */
export function TextView({ element, onPage }: TextViewProps) {
  const richText = useRichText();
  return (
    <div
      style={{ ...textStyle(element.fontSize), color: inkCssColor(element.color, onPage) }}
      // Escaped by renderTextHtml; only KaTeX's own output is markup.
      dangerouslySetInnerHTML={{ __html: renderTextHtml(element.text, richText) }}
    />
  );
}
